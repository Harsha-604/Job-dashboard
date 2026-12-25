# Security model

This is a single-user dashboard. API requests require a signed, HTTP-only session cookie issued after the password in `DASHBOARD_PASSWORD` is checked. Sessions expire after seven days. State-changing requests also require a same-origin request in production.

Gmail uses read-only OAuth. Refresh tokens are stored as AES-256-GCM ciphertext with a unique 96-bit IV and authentication tag. `TOKEN_ENCRYPTION_KEY` must be a base64-encoded 32-byte key and must stay outside the repository.

## Required production configuration

Set `DASHBOARD_PASSWORD`, `SESSION_SECRET`, and `TOKEN_ENCRYPTION_KEY` in the hosting provider's secret store. Use HTTPS and set the production Google OAuth redirect URI to the deployed callback URL. Do not commit `.env.local`, `data/`, or generated secrets.

## Known limitations

The current JSON store uses atomic temporary-file replacement but is intended for one personal instance. A hosted multi-instance deployment should migrate to SQLite or Postgres with transactions and a shared rate-limit/sync lock. Rotate Gmail authorizations if a refresh token or encryption key may have been exposed.
