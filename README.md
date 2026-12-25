# Applied — job mail dashboard

A local dashboard that brings job application messages from multiple Gmail accounts into one list. Mailbox connections and application records are stored in `data/jobs.json` on this computer.

## Start the dashboard

1. Install Node.js 20 or newer.
2. In this folder, run `npm install`.
3. Copy `.env.example` to `.env.local`, set a private `DASHBOARD_PASSWORD`, generate a `SESSION_SECRET` of at least 32 characters, generate a base64 `TOKEN_ENCRYPTION_KEY` from 32 random bytes, and add the Google OAuth client ID and secret.
4. Run `npm run dev` and open [http://localhost:3000](http://localhost:3000).
5. Choose **Add Gmail account** for each inbox, then **Sync inboxes**.

## One-time Gmail setup

Google requires an OAuth application before the dashboard can read mail. In Google Cloud Console, create or select a project, enable the Gmail API, and create an OAuth client ID for a **Web application**. Add this authorized redirect URI exactly:

`http://localhost:3000/api/gmail/callback`

Put the client ID and secret in `.env.local`. During Google’s OAuth consent setup, add the Gmail addresses you will connect as test users if the app is in Testing mode. Work or school Google Workspace administrators can restrict third-party OAuth apps.

The dashboard requests read-only Gmail access. It does not send, delete, archive, or label email. It checks connected inboxes when the dashboard is open and then every 15 minutes; **Sync inboxes** runs a scan immediately. A new application row requires an explicit submission signal, such as a confirmation from an employer or job platform, or an application email you sent. A reply can update a tracked application when its thread matches, or when company and role both match. General recruiting mail and job alerts do not create rows. Each scan checks up to 20 messages per connected account and continues older pages during initial backfill.

## Security

API routes require the dashboard session. Refresh tokens are encrypted with AES-256-GCM before they are written to `data/jobs.json`; existing plaintext tokens are migrated on the next successful sync after `TOKEN_ENCRYPTION_KEY` is configured. See [SECURITY.md](SECURITY.md) for the security model and deployment limitations.

## Notes

- Mailbox refresh tokens and application records are stored locally in `data/jobs.json`; keep this folder private and back it up if needed.
- Disconnecting a mailbox also removes applications imported from that mailbox.
- Sync scans up to 100 matching messages from the last two years per connected account.
