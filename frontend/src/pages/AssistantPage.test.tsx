// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'

import App from '../App'
import { errorBody, fakeApi, json, type Call } from '../test/fakeApi'
import { stubMatchMedia } from '../test/matchMedia'

const ASK = '/api/v1/assistant/ask'

const GROUNDED = {
  answer: 'Tell us within 7 days [1]. If the car is stolen, tell the police within 24 hours [2, 1].',
  grounded: true,
  citations: [
    { document_title: 'Northwind DriveSafe Motor Policy', page_number: 4, excerpt: 'Notify us within 7 days.', score: 0.71 },
    { document_title: 'Northwind DriveSafe Motor Policy', page_number: 5, excerpt: 'Theft: report to police within 24 hours.', score: 0.66 },
  ],
}
const NOT_FOUND = { answer: "I couldn't find that in the policy documents.", grounded: false, citations: [] }

// Three paragraphs, as the backend returns them: separated by line breaks.
const THREE_PARAGRAPHS = {
  ...GROUNDED,
  answer: 'Tell us within 7 days [1].\n\nIf the car is stolen, tell the police within 24 hours [2].\nKeep the crime number.',
}

function renderAt(path: string) {
  window.history.pushState({}, '', path)
  return render(<App />)
}

/** Answers each question from `responses` in order. */
function answering(...responses: Array<(call: Call) => Response>) {
  let n = 0
  return (call: Call) => (call.path === ASK ? responses[n++]?.(call) : undefined)
}

async function askQuestion(question = 'How soon must I report an accident?') {
  const user = userEvent.setup()
  const box = await screen.findByLabelText('Your question')
  await user.clear(box)
  await user.type(box, question)
  await user.click(screen.getByRole('button', { name: 'Ask' }))
  return user
}

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('answers', () => {
  it('renders a grounded answer whose markers link to the matching numbered sources', async () => {
    const api = fakeApi('customer', answering(() => json(200, GROUNDED)))
    renderAt('/assistant')
    await askQuestion()

    const answer = await screen.findByTestId('answer')
    expect(answer.textContent).toBe(
      'Tell us within 7 days [1]. If the car is stolen, tell the police within 24 hours [2, 1].',
    )
    const markers = within(answer).getAllByRole('link')
    expect(markers.map((m) => m.textContent)).toEqual(['1', '2', '1'])
    expect(markers[1].getAttribute('aria-label')).toBe('Source 2: Northwind DriveSafe Motor Policy, page 5')

    // One numbered chip per source, each controlling its excerpt.
    const chips = within(screen.getByTestId('sources')).getAllByRole('button')
    expect(chips.map((c) => c.textContent)).toEqual([
      '1Northwind DriveSafe Motor Policy, p.4',
      '2Northwind DriveSafe Motor Policy, p.5',
    ])
    expect(
      within(screen.getByTestId('sources')).getByRole('button', { name: 'Source 2: Northwind DriveSafe Motor Policy, page 5' }),
    ).toBe(chips[1])
    const sources = screen.getAllByTestId('source')
    expect(sources.map((s) => s.querySelector('figcaption')?.textContent)).toEqual([
      'Northwind DriveSafe Motor Policy · page 4',
      'Northwind DriveSafe Motor Policy · page 5',
    ])
    expect(chips.map((c) => c.getAttribute('aria-controls'))).toEqual(sources.map((s) => s.id))
    // Each marker points at the source with the same number.
    expect(markers[0].getAttribute('href')).toBe(`#${sources[0].id}`)
    expect(markers[1].getAttribute('href')).toBe(`#${sources[1].id}`)
    expect(within(sources[1]).getByText('Theft: report to police within 24 hours.')).toBeTruthy()

    expect(api.asks()[0].body).toEqual({ question: 'How soon must I report an accident?' })
    expect(screen.getByRole('status').textContent).toBe('Answer ready, with 2 sources.')
    // Focus moves to the new answer, and the box is cleared for the next question.
    expect(document.activeElement?.tagName).toBe('ARTICLE')
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('')
  })

  it('opens the excerpt a marker points to', async () => {
    fakeApi('customer', answering(() => json(200, GROUNDED)))
    renderAt('/assistant')
    const user = await askQuestion()

    const marker = within(await screen.findByTestId('answer')).getAllByRole('link')[1]
    const excerpt = screen.getAllByTestId('source')[1]
    expect(excerpt.hidden).toBe(true)
    await user.click(marker)
    expect(excerpt.hidden).toBe(false)
    expect(screen.getByRole('button', { name: /^Source 2:/ }).getAttribute('aria-expanded')).toBe('true')
    // Focus moves to the excerpt, so keyboard users land on what they asked for.
    expect(document.activeElement).toBe(excerpt)
    // The other source stays closed.
    expect(screen.getAllByTestId('source')[0].hidden).toBe(true)
  })

  it('shows a calm not-found state with no sources', async () => {
    fakeApi('customer', answering(() => json(200, NOT_FOUND)))
    renderAt('/assistant')
    await askQuestion('What is the capital of France?')

    const notFound = await screen.findByTestId('not-found')
    expect(within(notFound).getByRole('heading', { level: 3, name: 'I couldn’t find this in the policies' })).toBeTruthy()
    expect(notFound.textContent).toContain('None of the four sample policies covers this')
    expect(screen.queryByTestId('source')).toBeNull()
    expect(screen.queryByText('Sources')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status').textContent).toBe('The policy documents do not cover that question.')
  })

  it('keeps earlier answers, in the order asked', async () => {
    fakeApi('customer', answering(() => json(200, NOT_FOUND), () => json(200, GROUNDED)))
    renderAt('/assistant')
    await askQuestion('First question?')
    await screen.findByTestId('not-found')
    await askQuestion('Second question?')
    await screen.findByTestId('answer')

    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Question: First question?', 'Question: Second question?'])
  })
})

describe('errors', () => {
  it('says when to try again after a 429, from Retry-After', async () => {
    fakeApi(
      'customer',
      answering(() =>
        json(429, errorBody('too_many_requests', 'Too many questions. Please try again later.'), {
          'Retry-After': '661',
        }),
      ),
    )
    renderAt('/assistant')
    await askQuestion()

    const card = await screen.findByRole('article')
    const limited = await within(card).findByTestId('rate-limited')
    expect(within(limited).getByRole('heading', { level: 3 }).textContent).toBe('Try again in about 12 minutes')
    expect(limited.textContent).toContain('Your question is saved below.')
    expect(screen.getByRole('status').textContent).toBe(
      'You have reached the question limit. Try again in about 12 minutes.',
    )
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    // The question is kept in the box, ready to send when the limit lifts.
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe(
      'How soon must I report an accident?',
    )
  })

  it('shows a 503 as temporarily unavailable, with a retry that asks the same question', async () => {
    const api = fakeApi(
      'customer',
      answering(
        () => json(503, errorBody('service_unavailable', 'GenerateContent failed: upstream 503')),
        () => json(200, GROUNDED),
      ),
    )
    renderAt('/assistant')
    const user = await askQuestion('Is flood covered?')

    const card = await screen.findByRole('article')
    await within(card).findByText('The assistant is temporarily unavailable.')
    expect(screen.queryByText(/upstream/)).toBeNull()
    await user.click(within(card).getByRole('button', { name: 'Try again' }))

    await screen.findByTestId('answer')
    expect(within(card).queryByText('The assistant is temporarily unavailable.')).toBeNull()
    expect(api.asks().map((c) => c.body)).toEqual([{ question: 'Is flood covered?' }, { question: 'Is flood covered?' }])
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })

  it('shows a 422 next to the question box, not as an answer', async () => {
    fakeApi(
      'customer',
      answering(() =>
        json(
          422,
          errorBody('validation_error', 'Request validation failed', [
            { field: 'body.question', message: 'String should have at least 3 characters', type: 'string_too_short' },
          ]),
        ),
      ),
    )
    renderAt('/assistant')
    await askQuestion('abc')

    const box = screen.getByLabelText('Your question')
    await waitFor(() => expect(box.getAttribute('aria-invalid')).toBe('true'))
    const description = box
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent)
    expect(description).toEqual([
      'Questions need at least 3 characters.',
      '3 / 500 characters · 3 to 500',
      'Ctrl+Enter or ⌘+Enter to send',
    ])
    expect(screen.queryByRole('article')).toBeNull()
    expect(document.activeElement).toBe(box)
    expect(screen.queryByText(/String should/)).toBeNull()
  })

  it('refreshes once on a 401 and retries the question once', async () => {
    let asked = 0
    const api = fakeApi('customer', (call) => {
      if (call.path === '/api/v1/auth/refresh') {
        return json(200, { access_token: 'access-2', refresh_token: 'refresh-2', token_type: 'bearer' })
      }
      if (call.path === ASK) {
        asked += 1
        return call.authorization === 'Bearer access-2'
          ? json(200, GROUNDED)
          : json(401, errorBody('unauthorized', 'Invalid or expired token'))
      }
    })
    renderAt('/assistant')
    await askQuestion()

    await screen.findByTestId('answer')
    expect(asked).toBe(2)
    expect(api.calls.filter((c) => c.path === '/api/v1/auth/refresh')).toHaveLength(1)
    expect(api.asks().map((c) => c.authorization)).toEqual(['Bearer access-1', 'Bearer access-2'])
  })

  it('signs out when the refresh is rejected', async () => {
    const api = fakeApi('customer', (call) => {
      if (call.path === '/api/v1/auth/refresh') return json(401, errorBody('unauthorized', 'Invalid refresh token'))
      if (call.path === ASK) return json(401, errorBody('unauthorized', 'Invalid or expired token'))
    })
    renderAt('/assistant')
    await askQuestion()

    expect(await screen.findByText('Your session has expired. Sign in again to continue.')).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
    expect(api.asks()).toHaveLength(1)
    expect(window.localStorage.getItem('claimlens.access_token')).toBeNull()
  })
})

describe('question box', () => {
  it('counts characters and only allows 3 to 500 after trimming', async () => {
    const api = fakeApi('customer')
    renderAt('/assistant')
    const user = userEvent.setup()
    const box = await screen.findByLabelText('Your question')
    const ask = screen.getByRole('button', { name: 'Ask' }) as HTMLButtonElement

    await user.type(box, '  ab  ')
    expect(screen.getByTestId('char-count').textContent).toBe('2 / 500 characters')
    expect(ask.disabled).toBe(true)

    await user.type(box, 'c')
    expect(screen.getByTestId('char-count').textContent).toBe('5 / 500 characters')
    expect(ask.disabled).toBe(false)

    await user.clear(box)
    await user.click(box)
    await user.paste('x'.repeat(501))
    expect(screen.getByTestId('char-count').textContent).toBe('1 characters over the 500-character limit')
    expect(box.getAttribute('aria-invalid')).toBe('true')
    expect(ask.disabled).toBe(true)
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(api.asks()).toHaveLength(0)
  })

  it('fills the box from an example without sending it', async () => {
    const api = fakeApi('customer')
    renderAt('/assistant')
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'When does flood cover start on a new home insurance policy?' }))

    const box = screen.getByLabelText('Your question') as HTMLTextAreaElement
    expect(box.value).toBe('When does flood cover start on a new home insurance policy?')
    expect(document.activeElement).toBe(box)
    expect(api.asks()).toHaveLength(0)
  })

  it('sends with Ctrl+Enter and blocks a second question while one is in flight', async () => {
    let release: (r: Response) => void = () => {}
    const api = fakeApi('customer', (call) =>
      call.path === ASK ? new Promise<Response>((resolve) => (release = resolve)) : undefined,
    )
    renderAt('/assistant')
    const user = userEvent.setup()
    const box = await screen.findByLabelText('Your question')
    await user.type(box, 'Is theft covered?')
    await user.keyboard('{Control>}{Enter}{/Control}')

    await waitFor(() => expect(api.asks()).toHaveLength(1))
    const ask = screen.getByRole('button', { name: 'Asking…' }) as HTMLButtonElement
    expect(ask.disabled).toBe(true)
    expect(box.hasAttribute('readonly')).toBe(true)
    await user.keyboard('{Meta>}{Enter}{/Meta}')
    expect(api.asks()).toHaveLength(1)

    release(json(200, GROUNDED))
    await screen.findByTestId('answer')
  })
})

describe('routing and access', () => {
  it('sends a customer to the assistant after login, with no analytics requests', async () => {
    const api = fakeApi('customer', (call) =>
      call.path === '/api/v1/auth/login'
        ? json(200, { access_token: 'access-1', refresh_token: 'refresh-1', token_type: 'bearer' })
        : undefined,
    )
    window.localStorage.clear()
    renderAt('/login')
    const user = userEvent.setup()

    await user.type(screen.getByLabelText('Email'), 'customer@example.test')
    await user.type(screen.getByLabelText('Password'), 'a-password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Policy assistant' })).toBeTruthy()
    expect(window.location.pathname).toBe('/assistant')
    expect(api.analytics()).toHaveLength(0)
  })

  it('keeps customers off the dashboard without requesting analytics', async () => {
    const api = fakeApi('customer')
    renderAt('/')

    expect(await screen.findByRole('heading', { level: 1, name: 'Policy assistant' })).toBeTruthy()
    expect(window.location.pathname).toBe('/assistant')
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(screen.queryByText('Claims overview')).toBeNull()
    expect(api.analytics()).toHaveLength(0)
  })

  it.each(['admin', 'analyst', 'viewer'] as const)('shows %s both pages in the header, marking the current one', async (role) => {
    fakeApi(role)
    renderAt('/assistant')
    const user = userEvent.setup()

    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const dashboard = within(nav).getByRole('link', { name: 'Dashboard' })
    const assistant = within(nav).getByRole('link', { name: 'Assistant' })
    expect(assistant.getAttribute('aria-current')).toBe('page')
    expect(dashboard.getAttribute('aria-current')).toBeNull()

    await user.click(dashboard)
    expect(await screen.findByRole('heading', { level: 1, name: 'Claims overview' })).toBeTruthy()
    // Each page renders its own header, so look the links up again.
    const navOnDashboard = screen.getByRole('navigation', { name: 'Main' })
    expect(within(navOnDashboard).getByRole('link', { name: 'Dashboard' }).getAttribute('aria-current')).toBe('page')
    expect(within(navOnDashboard).getByRole('link', { name: 'Assistant' }).getAttribute('aria-current')).toBeNull()
  })

  it('sends signed-out visitors to the login page', async () => {
    window.localStorage.clear()
    renderAt('/assistant')
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(window.location.pathname).toBe('/login')
  })
})

describe('reveal', () => {
  it('fades the paragraphs in one after another, then the sources', async () => {
    stubMatchMedia({ reducedMotion: false })
    fakeApi('customer', answering(() => json(200, THREE_PARAGRAPHS)))
    renderAt('/assistant')
    await askQuestion()

    const answer = await screen.findByTestId('answer')
    const paragraphs = [...answer.querySelectorAll('p')]
    expect(paragraphs.map((p) => p.textContent)).toEqual([
      'Tell us within 7 days [1].',
      'If the car is stolen, tell the police within 24 hours [2].',
      'Keep the crime number.',
    ])
    // Each step waits one beat longer than the last; the sources come after the final paragraph.
    expect(paragraphs.map((p) => [p.className, p.style.animationDelay])).toEqual([
      ['cl-step', '0ms'],
      ['cl-step', '160ms'],
      ['cl-step', '320ms'],
    ])
    const sources = screen.getByTestId('sources')
    expect(sources.classList.contains('cl-step')).toBe(true)
    expect(sources.style.animationDelay).toBe('480ms')
  })

  it('with reduced motion, shows the whole answer at once with one short fade', async () => {
    stubMatchMedia({ reducedMotion: true })
    fakeApi('customer', answering(() => json(200, THREE_PARAGRAPHS)))
    renderAt('/assistant')
    await askQuestion()

    const answer = await screen.findByTestId('answer')
    const steps = [...answer.querySelectorAll('p'), screen.getByTestId('sources')]
    for (const step of steps) {
      expect(step.classList.contains('cl-fade')).toBe(true)
      expect(step.classList.contains('cl-step')).toBe(false)
      expect(step.style.animationDelay).toBe('')
    }
  })
})

describe('sources', () => {
  it('expands and collapses each excerpt from its chip, independently', async () => {
    fakeApi('customer', answering(() => json(200, GROUNDED)))
    renderAt('/assistant')
    const user = await askQuestion()

    await screen.findByTestId('answer')
    const first = screen.getByRole('button', { name: 'Source 1: Northwind DriveSafe Motor Policy, page 4' })
    const second = screen.getByRole('button', { name: 'Source 2: Northwind DriveSafe Motor Policy, page 5' })
    const [excerpt1, excerpt2] = screen.getAllByTestId('source')
    expect([first.getAttribute('aria-expanded'), second.getAttribute('aria-expanded')]).toEqual(['false', 'false'])
    expect([excerpt1.hidden, excerpt2.hidden]).toEqual([true, true])

    await user.click(first)
    expect(first.getAttribute('aria-expanded')).toBe('true')
    expect([excerpt1.hidden, excerpt2.hidden]).toEqual([false, true])
    expect(within(excerpt1).getByText('Notify us within 7 days.')).toBeTruthy()

    await user.click(second)
    expect([excerpt1.hidden, excerpt2.hidden]).toEqual([false, false])

    await user.click(first)
    expect(first.getAttribute('aria-expanded')).toBe('false')
    expect([excerpt1.hidden, excerpt2.hidden]).toEqual([true, false])
  })
})

describe('states', () => {
  it('starts with the example questions, which go once a question is asked', async () => {
    fakeApi('customer', answering(() => json(200, GROUNDED)))
    renderAt('/assistant')

    expect(await screen.findByRole('heading', { level: 2, name: 'Ask about your policies' })).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Example questions' })).getAllByRole('button')).toHaveLength(4)
    await askQuestion()
    await screen.findByTestId('answer')
    expect(screen.queryByRole('list', { name: 'Example questions' })).toBeNull()
  })

  it('shows "Reading the policies…" while the answer is on its way', async () => {
    let release: (r: Response) => void = () => {}
    fakeApi('customer', (call) => (call.path === ASK ? new Promise<Response>((resolve) => (release = resolve)) : undefined))
    renderAt('/assistant')
    await askQuestion()

    const card = await screen.findByRole('article')
    expect(within(card).getByText('Reading the policies…')).toBeTruthy()
    expect(card.getAttribute('aria-busy')).toBe('true')
    release(json(200, GROUNDED))
    await within(card).findByTestId('answer')
    expect(within(card).queryByText('Reading the policies…')).toBeNull()
  })

  it('after a not-found answer, offers questions the policies answer, which fill the box without sending', async () => {
    const api = fakeApi('customer', answering(() => json(200, NOT_FOUND)))
    renderAt('/assistant')
    const user = await askQuestion('Will you cover a cancelled holiday?')

    const notFound = await screen.findByTestId('not-found')
    const offered = within(within(notFound).getByRole('list', { name: 'Questions the policies answer' })).getAllByRole('button')
    expect(offered.map((b) => b.textContent)).toEqual([
      'How many days do I have to tell you about a car accident?',
      'How long is the waiting period for pre-existing conditions under the health policy?',
      'When does flood cover start on a new home insurance policy?',
    ])
    await user.click(offered[2])
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe(
      'When does flood cover start on a new home insurance policy?',
    )
    expect(api.asks()).toHaveLength(1)
  })

  it('without a readable Retry-After, says to try again later and still keeps the question', async () => {
    fakeApi('customer', answering(() => json(429, errorBody('too_many_requests', 'Too many questions.'))))
    renderAt('/assistant')
    await askQuestion('What is the excess on my home policy?')

    const limited = await screen.findByTestId('rate-limited')
    expect(within(limited).getByRole('heading', { level: 3 }).textContent).toBe('Try again later')
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe(
      'What is the excess on my home policy?',
    )
  })

  it('shows a network failure calmly, with the question kept and a retry', async () => {
    let first = true
    const api = fakeApi('customer', (call) => {
      if (call.path !== ASK) return undefined
      if (first) {
        first = false
        throw new TypeError('Failed to fetch')
      }
      return json(200, GROUNDED)
    })
    renderAt('/assistant')
    const user = await askQuestion('Is theft covered?')

    const failed = await screen.findByTestId('failed')
    expect(within(failed).getByRole('heading', { level: 3 }).textContent).toBe('That didn’t go through')
    expect(failed.textContent).toContain('Could not reach the assistant. Check your connection and try again.')
    expect((screen.getByLabelText('Your question') as HTMLTextAreaElement).value).toBe('Is theft covered?')

    await user.click(within(failed).getByRole('button', { name: 'Try again' }))
    await screen.findByTestId('answer')
    expect(api.asks()).toHaveLength(2)
  })

  it('says the insurer is fictional and this is not advice, and to check the cited page', async () => {
    fakeApi('customer')
    renderAt('/assistant')

    await screen.findByRole('heading', { level: 1, name: 'Policy assistant' })
    const text = document.body.textContent ?? ''
    expect(text).toContain('Northwind Assurance, a fictional insurer')
    expect(text).toContain('This is a demonstration, not insurance or legal advice.')
    expect(text).toContain('Check the cited page before you act.')
  })
})
