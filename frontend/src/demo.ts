/**
 * The public demo login (role viewer: the dashboard and the assistant, no changes).
 * The password is published on purpose; the account is created by the backend seed script
 * from SEED_DEMO_PASSWORD, which must be set to this same value.
 */
export const DEMO_ACCOUNT = {
  email: 'demo.viewer@example.com',
  password: 'ClaimLens-Demo-2026',
} as const
