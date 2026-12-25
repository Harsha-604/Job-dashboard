# Security model

This is a single-user dashboard. API requests require a signed, HTTP-only session cookie issued after the password in `DASHBOARD_PASSWORD` is checked. Sessions expire after seven days. State-changing requests also require a same-origin request in production.

Gmail uses read-only OAuth. Refresh tokens are stored as AES-256-GCM ciphertext with a unique 96-bit IV and authentication tag. `TOKEN_ENCRYPTION_KEY` must be a base64-encoded 32-byte key and must stay outside the repository.

The complete `data/jobs.json` store is also encrypted with AES-256-GCM using a separate `DATA_ENCRYPTION_KEY`. The file contains only an authenticated ciphertext envelope (`JDB1:iv:tag:ciphertext`). On first read after this setting is configured, an existing plaintext JSON file is parsed, encrypted to a verified temporary file, atomically swapped into place, and the plaintext source is removed. If parsing, encryption, verification, or authentication fails, the original file is left untouched and the request fails safely.

## Required production configuration

Set `DASHBOARD_PASSWORD`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, and the separate `DATA_ENCRYPTION_KEY` in the hosting provider's secret store. Use HTTPS and set the production Google OAuth redirect URI to the deployed callback URL. Do not commit `.env.local`, `data/`, or generated secrets.

## Known limitations

The current JSON store uses atomic temporary-file replacement but is intended for one personal instance. A hosted multi-instance deployment should migrate to SQLite or Postgres with transactions and a shared rate-limit/sync lock. Rotate Gmail authorizations if a refresh token or encryption key may have been exposed.
