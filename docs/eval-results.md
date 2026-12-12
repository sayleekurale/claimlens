# Policy assistant evaluation

- Date: 2026-12-12
- Embedding model: `gemini-embedding-001` (768 dimensions, L2-normalised)
- Answer model: `gemini-3.5-flash-lite`
- top-k: 5; similarity threshold: 0.6
- Questions: `backend/data/eval_questions.json` (10); run time 12s
- Command: `uv run python -m scripts.eval_assistant --output ../docs/eval-results.md`

## Summary

- Passed: 10/10 (100%)
- Retrieval hit rate (expected document in top-5): 8/8 (100%)
- Answer correctness (grounded and every expected fact present): 8/8 (100%)
- Correct-refusal rate (unanswerable refused): 2/2 (100%)
- False refusals (answerable refused): 0/8 (0%)
- LLM calls: 10 of 10 questions

## Per question

| Result | Question | Best similarity | Right document in top-k | Answer |
|---|---|---|---|---|
| PASS | `health-pre-existing`: How long is the waiting period for pre-existing conditions under the health policy? | 0.7325 | yes | Under the Northwind CarePlus Health Insurance Policy, the waiting period for any pre-existing condition declared on the proposal form is 36 months [1]. |
| PASS | `health-cataract`: What is the most the health policy pays for cataract surgery? | 0.6873 | yes | Under the Northwind CarePlus Health Insurance Policy, the most the policy will pay for cataract surgery is $2,000 per eye, per Policy Year [1]. |
| PASS | `motor-deductible-large-engine`: What is the compulsory deductible for a car with an engine bigger than 1,500cc? | 0.7167 | yes | The compulsory deductible is $400 for an insured vehicle with an engine capacity above 1,500cc, according to the Northwind DriveSafe Private Car Insurance Policy [1]. |
| PASS | `motor-theft-police`: My car was stolen. How quickly do I have to report it to the police? | 0.6817 | yes | If your car is stolen, you must report the theft to the police within 24 hours of discovering it, according to the Northwind DriveSafe Private Car Insurance Policy [1]. |
| PASS | `home-flood-waiting`: When does flood cover start on a new home insurance policy? | 0.7510 | yes | Cover for flood starts 14 days after the start date of your first policy with us, according to the Northwind HomeShield Homeowners Insurance Policy [1]. This waiting period does not apply when you renew, or when you move to this policy from another insurer's home policy without a break in cover and that policy covered flood [2, 1]. |
| PASS | `home-valuable-limit`: What is the limit for a single valuable item that is not listed in the home policy schedule? | 0.7200 | yes | Under the Northwind HomeShield Homeowners Insurance Policy, the limit for any single Valuable that is not listed in the Policy Schedule is $5,000 [1]. |
| PASS | `life-suicide`: What does the term life policy pay if the life assured dies by suicide in the first year? | 0.7369 | yes | Under the Northwind LifeSecure Term Life Insurance Policy, if the life assured dies by suicide within 12 months of the policy start date or revival, the policy will not pay the death benefit [1, 2]. Instead, the nominee will be paid 80% of the total premiums paid up to the date of death, and the policy will end [1]. |
| PASS | `life-revival`: How long do I have to revive a lapsed term life policy? | 0.7053 | yes | You may revive a lapsed policy within 5 years from the due date of the first unpaid premium under the Northwind LifeSecure Term Life Insurance Policy [1]. |
| PASS | `absent-life-premium-rate`: What is the annual premium for a $500,000 term life policy for a 35-year-old non-smoker? | 0.6146 | n/a | I couldn't find that in the policy documents. |
| PASS | `absent-home-alarm-discount`: Do I get a premium discount on the home policy for installing a monitored burglar alarm? | 0.6055 | n/a | I couldn't find that in the policy documents. |

## Citations returned

- `health-pre-existing`: Northwind CarePlus Health Insurance Policy p.2
- `health-cataract`: Northwind CarePlus Health Insurance Policy p.3
- `motor-deductible-large-engine`: Northwind DriveSafe Private Car Insurance Policy p.3
- `motor-theft-police`: Northwind DriveSafe Private Car Insurance Policy p.4
- `home-flood-waiting`: Northwind HomeShield Homeowners Insurance Policy p.2, Northwind HomeShield Homeowners Insurance Policy p.2
- `home-valuable-limit`: Northwind HomeShield Homeowners Insurance Policy p.2
- `life-suicide`: Northwind LifeSecure Term Life Insurance Policy p.2, Northwind LifeSecure Term Life Insurance Policy p.2
- `life-revival`: Northwind LifeSecure Term Life Insurance Policy p.3
- `absent-life-premium-rate`: none (not found)
- `absent-home-alarm-discount`: none (not found)

## Earlier run that did not finish

The first run used `gemini-3.8-flash` as the answer model, on the same questions, retrieval and
threshold. It completed 9 of the 10 questions, and all 9 passed (8 answers, 1 refusal). Many
calls were first answered 503 and recovered on retry. The 10th question then got 429 on all six
attempts, and the run stopped with `provider failure: rate_limited`. The quota details on the
error identified `GenerateRequestsPerDayPerProjectPerModel-FreeTier`, with a limit of 20 requests
per day. The answer model was switched to `gemini-3.5-flash-lite` for that reason (see
docs/decisions.md), and the run above is the first complete run with it.
