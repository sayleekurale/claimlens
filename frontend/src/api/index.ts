import { API_BASE_URL } from '../config'
import { createApiClient, localStorageTokenStore } from './client'

export const api = createApiClient({ baseUrl: API_BASE_URL, tokens: localStorageTokenStore() })
export { ApiError } from './client'
