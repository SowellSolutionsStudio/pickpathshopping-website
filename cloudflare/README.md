# First-party PickPath email verification

## What we're building

Marketing email links will open first-party pages:
- \`https://pickpathshopping.com/confirm/?token=...\`
- \`https://pickpathshopping.com/unsubscribe/?token=...\`

These are regular GitHub Pages files in \`confirm/index.html\` and \`unsubscribe/index.html\`. The page merely displays a confirmation button on GET; it does **not** spend the token until the subscriber clicks.

The button posts JSON to \`https://pickpathshopping.com/api/subscription-action\`. A tiny Cloudflare Worker installed on **just that path** sends a server-to-server POST to the existing public Google Apps Script deployment. The Apps Script uses its existing spreadsheet, one-time SHA-256 hashed tokens, consent/audit log, and welcome-email sender. For the Worker, Apps Script returns JSON using ContentService. Google redirects ContentService responses to \`script.googleusercontent.com\`, so the Worker deliberately follows the redirect server-side.

**Why a Worker?** GitHub Pages has no secure server-side functions. Calling Apps Script directly in subscribers' browsers can redirect multi-account Gmail users to \`/u/N/\` and a Google Drive error. The Cloudflare Worker connects the static website to Apps Script without exposing the Google page or requiring subscribers to log in.

## Important rollout order

**Do not merge the website change or send new subscriber invitations until BOTH Google Apps Script and the Cloudflare Worker are deployed and tested.**

1. In Google Sheets → Extensions → Apps Script, replace the existing bound \`Code.gs\` with the [feature version](../integrations/launch-signups/Code.gs), save, then **Deploy → Manage deployments → Edit → New version → Deploy**. Preserve the existing /exec URL, owner and Anyone access. No sheet migration is needed.
2. Go to Cloudflare → **Workers & Pages** → create a new Worker named \`pickpath-email-confirm\`, leave it on the Free plan, paste the source in [cloudflare/subscription-worker.mjs](../cloudflare/subscription-worker.mjs), and deploy.
3. Attach **only the route** \`pickpathshopping.com/api/subscription-action\` to that Worker under its Domains & Routes settings. Do **not** use \`pickpathshopping.com/*\`, which would intercept the whole website. Cloudflare Routes require the apex website DNS record to be **Proxied** (orange cloud), not DNS-only. If it's DNS-only, evaluate the existing GitHub Pages TLS/redirect setup before switching the proxy.
4. Verify a GET to \`https://pickpathshopping.com/api/subscription-action\` returns an HTTP 405 JSON response, not a GitHub Pages 404. This confirms routing, not the backend.
5. Test the Worker POST with a **fresh test token you control**, preferably through our local test page before the links are public. Confirm Apps Script responds with JSON \`{ok:true,code:"confirmed"}\` and the Sheet marks the test address Subscribed. Never paste a raw token into chat or Github, and never use a real subscriber's token for developer testing.
6. Only after the Worker is validated and Apps Script backend returns JSON correctly, merge the first-party confirmation feature branch into main. GitHub Pages will then serve the two pages. New mail links will lead to the site, while previously sent Google-hosted links retain backward compatibility.
7. Run a fresh signup, verification and unsubscribe test in an ordinary browser **while multiple Google accounts are signed in**, then inspect the Gmail authentication headers (DKIM/DMARC) separately.
8. After all checks pass, invite the two existing pending subscribers with \`sendPendingConfirmations\`. Do **not** run it before the new pages and email authentication pass.

## Privacy and error behavior

- Confirmation tokens remain in the email links but are removed from the browser's address bar as soon as the first-party page loads. The page includes **no analytics or tracking** and sets \`noindex\` and \`Referrer-Policy: no-referrer\`.
- The Worker only accepts POSTs with a 64-character lowercase-hex one-time token, a known action, and the correct site Origin. No personal email addresses or tokens are persisted in Cloudflare storage.
- The Worker uses a fixed Google backend URL and returns a limited JSON result to the browser. Errors never get reported as successful confirmations.
- Google Apps Script supports both HTML POST (old emails) and first-party JSON POST (new site). No old subscriber information is deleted. Token and row verification remain protected by the script lock.
- Keep the full domain's DKIM and DMARC alignment tests separate from the website-routing test. A correct website confirmation flow does not in itself resolve Gmail spam warnings.

## Automated tests

From the repository root run:

\`\`\`bash
node --test tests/*.test.mjs
\`\`\`

The tests use fake in-memory Google Sheets and mock mail, and mock the Cloudflare Worker fetch. They neither send emails nor change production subscriber records. A live end-to-end test still requires the two deployments above.

### Alternatives

If the apex website isn't proxied by Cloudflare and changing that would be risky, route the Worker under a **dedicated proxied subdomain** with a matching first-party path and narrowly scoped worker URL. This needs a coordinated client URL change; do not use a broken API URL on the live site.
