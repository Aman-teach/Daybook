# Daybook

A mobile-first personal activity journal built with Next.js, PostgreSQL, and an OAuth-protected MCP server.

## Run

Use Node 24 or newer. Run `npm ci`, `npm run build`, then `npm start`. The default address is http://localhost:3000. For development, run `npm run dev`.

A single-process installation uses embedded PostgreSQL (PGlite) in `.data/`. Set `JOURNAL_DATA` to choose a persistent volume, or set `DATABASE_URL` for a PostgreSQL service. Tables are created on startup. Set `PUBLIC_ORIGIN` to the canonical HTTPS origin behind your reverse proxy when hosting. Forward the app and all OAuth and MCP routes to the same server. Back up the database or volume.

## Journal access

The first visit creates a private journal and stores its access session in an HTTP-only cookie. In Settings, create and securely save a private journal key to regain access after clearing cookies or to open the journal on another device. Anyone with that key can access the journal. Creating a new key rotates it. Markdown export includes all entries.

## Connect an AI client

Use Settings → AI connections to copy the MCP URL. Open your journal in the browser used for OAuth, add the URL to a Streamable HTTP client supporting OAuth dynamic client registration and PKCE, and approve activity logging. A remote client needs a reachable HTTPS origin. The owner-only Cloud preview may require interactive platform authentication and is intended for reviewing the web app.

The only tool is `log_activity`. It accepts required `text` and `request_id`, optional ISO 8601 `occurred_at` with offset, and optional `mood` (Low, Uneasy, Okay, Good, Great). Reuse the request ID when retrying. Its description includes the owner's time zone. Grants expire after 30 days and can be revoked from Settings.

## Verify

Run `npm run build && npm test` with Chromium available at `/usr/bin/chromium` or set `CHROMIUM_PATH`. The integration test starts a temporary database and server on port 3417, uses a phone-sized browser and the official MCP SDK client, and tests history, editing, privacy, export, retry handling and revocation.

## Android and AI permissions

Open the HTTPS app in Chrome on Android and use **Install app** or **Add to Home screen** from Chrome's menu. Daybook opens in a standalone window after installation. Use **Settings → Your data** to open your existing journal with its private journal key when switching devices.

For ongoing use and AI access, host the existing Node server on an always-on HTTPS host with a persistent PostgreSQL database or volume. Set `PUBLIC_ORIGIN` to that HTTPS origin. An AI client needs network access to the same origin's `/mcp` endpoint and support for Streamable HTTP, OAuth, and dynamic client registration. The private Cloud preview is for testing.

When connecting, select permissions independently. Existing connections retain their add-only access until reauthorized. Revoke access in **Settings → AI connections**.

| Permission | Tools |
| --- | --- |
| Add activities | `log_activity` |
| Read entries, moods, and statistics | `list_activities`, `get_activity_stats` |
| Edit entries and moods | `update_activity` |
| Permanently delete entries | `delete_activity` |

List and stats accept inclusive `from` and `through` dates in the journal time zone. Stats include total check-ins, rated check-ins, mood counts and percentages, and daily counts. Updates use entry IDs and accept `mood: null` to clear a mood. Deletion uses a specific entry ID and requires `confirm: true`.
