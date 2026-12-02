# First-party PickPath email verification

## What we're building

Marketing email links will open first-party pages:
- \`https://pickpathshopping.com/confirm/?token=...\`
- \`https://pickpathshopping.com/unsubscribe/?token=...\`

These are regular GitHub Pages files in \`confirm/index.html\` and \`unsubscribe/index.html\`. The page merely displays a confirmation button on GET; it does **not** spend the token until the subscriber clicks.

The button posts JSON to \`https://api.pickpathshopping.com/api/subscription-action\`. A tiny Cloudflare Worker installed on a **dedicated API subdomain** sends a server-to-server POST to the existing public Google Apps Script deployment. The Apps Script uses its existing spreadsheet, one-time SHA-256 hashed tokens, consent/audit log, and welcome-email sender. For the Worker, Apps Script returns JSON using ContentService. Google redirects ContentService responses to \`script.googleusercontent.com\`, so the Worker deliberately follows the redirect server-side.

**Why a Worker?** GitHub Pages has no secure server-side functions. Calling Apps Script directly in subscribers' browsers can redirect multi-account Gmail users to \`/u/N/\` and a Google Drive error. The Cloudflare Worker connects the static website to Apps Script without exposing the Google page or requiring subscribers to log in.

## Important rollout order

**Do not merge this PR or send subscriber invitations until both the API Worker and updated Apps Script are deployed and tested.**

1. We already created `pickpath-email-confirm` in Cloudflare. It currently contains the initial Worker implementation. Replace its code with the **updated** [cloudflare/subscription-worker.mjs](subscription-worker.mjs) and deploy. The updated code handles `api.pickpathshopping.com` and cross-origin browser requests safely.
2. On that Worker's **Domains** tab, click **+ Add Domain**, not **+ Add Route**. Enter `api.pickpathshopping.com` as a Worker **Custom Domain**. Cloudflare automatically manages this subdomain's DNS record and TLS certificate. Do **not** change the four DNS-only GitHub Pages apex A records or the DNS-only `www` CNAME.
3. Verify a GET to `https://api.pickpathshopping.com/api/subscription-action` returns a 405 JSON response. This checks the Worker connection, not the Apps Script.
4. In the existing Google Sheet, replace the bound Apps Script `Code.gs` with this feature branch's source. Deploy a **new version of the existing** web app (same `/exec` URL). The updated script supports JSON responses for `channel=website` while preserving the original confirmation links and subscriber rows.
5. Test with a fresh token you own through the new customer-facing page, after deployment to a live test location or merging the static pages. A successful token action must update the Google Sheet and send the welcome email. Check expired, replayed and unsubscribe links. Don't share tokens publicly.
6. Once the API and Apps Script are both working, merge the first-party pages into website `main`. Test from a normal browser with multiple Google accounts signed in.
7. Independently check Gmail authentication: DKIM and DMARC should pass for `marketing@pickpathshopping.com` before any subscriber campaign. Only after all tests pass run `sendPendingConfirmations` for the two original rows.

**Important:** The Worker is isolated at its own Custom Domain. GitHub Pages continues serving `pickpathshopping.com` without any DNS proxy changes.

## Privacy and error behavior

- Confirmation tokens remain in the email links but are removed from the browser's address bar as soon as the first-party page loads. The page includes **no analytics or tracking** and sets \`noindex\` and \`Referrer-Policy: no-referrer\`.
- The Worker accepts CORS OPTIONS preflight without changing state, and POSTs with a 64-character lowercase-hex one-time token, a known action, and the correct site Origin. No personal email addresses or tokens are persisted in Cloudflare storage.
- The Worker uses a fixed Google backend URL and returns a limited JSON result to the browser. Errors never get reported as successful confirmations.
- Google Apps Script supports both HTML POST (old emails) and first-party JSON POST (new site). No old subscriber information is deleted. Token and row verification remain protected by the script lock.
- Keep the full domain's DKIM and DMARC alignment tests separate from the website-routing test. A correct website confirmation flow does not in itself resolve Gmail spam warnings.

## Automated tests

From the repository root run:

\`\`\`bash
node --test tests/*.test.mjs
\`\`\`

The tests use fake in-memory Google Sheets and mock mail, and mock the Cloudflare Worker fetch. They neither send emails nor change production subscriber records. A live end-to-end test still requires the two deployments above.

### Hosting separation

Cloudflare's dedicated Worker Custom Domain is preferred because the existing PickPath GitHub Pages DNS records are DNS-only. The new Worker code accepts browser requests from `https://pickpathshopping.com` via an explicit CORS preflight and only returns JSON to that origin. Avoid attaching a Worker route to the main site or making its apex DNS records proxied for this feature.
