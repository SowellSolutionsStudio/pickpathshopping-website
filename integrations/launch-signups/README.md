# PickPath double-opt-in newsletter receiver

This is the source for the **existing** bound Google Apps Script attached to the private PickPath Shopping signup spreadsheet. Committing it to GitHub **does not deploy it** or send emails.

## What the upgrade does

- Preserves the existing **Launch Signups** and **Consent Log** tabs and all original columns A:H, including both existing pending signup records.
- Preserves the existing six private columns I:N and adds one new persistent unsubscribe-hash column O. Original fields include: confirmation-token SHA-256 hash, token expiration, verification email sent timestamp, verified timestamp, welcome email timestamp, and unsubscribe-token SHA-256 hash. Tokens are generated per address, expire after seven days for verification, and raw tokens are never stored in the spreadsheet.
- New subscriptions send an email verification link. The link opens a confirmation page; subscribers must click **Confirm subscription** before they become **Subscribed** and receive the welcome email.
- The welcome email links to PickPath on Google Play and includes the business mailing address and an unsubscribe link. The unsubscribe link also requires an explicit button click, to avoid automated email security scanners changing subscription status just by opening links.
- A confirmation email may be resent only after 24 hours. The receiver also checks MailApp quota and caps verification messages to 60/day. Google account quotas still apply.
- Replies go to **info@pickpathshopping.com**, with sender display name **PickPath Shopping**. Actual From address is the Google account that owns the Apps Script deployment, not necessarily info@.
- Existing v1 consent wording (2026-11-07-v1) remains accepted. The receiver also supports version **2026-12-01-v2** for general marketing news, feature updates, shopping tips and release information. The current live website form **still uses v1** until the backend is activated and tested.

## Persistent unsubscribe links (December 2026 fix)

Previous behavior replaced the verification email's unsubscribe token when the welcome email was sent. As a result, clicking the earlier email's unsubscribe link after confirming could show an invalid-link error. **This was a real bug.**

The receiver now generates a stable, unpredictable unsubscribe token per email address using a secret HMAC key stored only in Apps Script Script Properties. Both verification and welcome emails use the same link. The private spreadsheet receives one new header: **column O: Persistent Unsubscribe Token Hash**. Raw unsubscribe tokens and the HMAC key are never stored in the sheet or GitHub.

**Column N remains untouched for legacy messages**, so previously issued welcome-email unsubscribe links continue working. Both N and O are accepted. A successful unsubscribe clears both hashes and immediately marks the row `Unsubscribed`. Previously overwritten unsubscribe links cannot be reconstructed, but every newly generated link remains functional after confirmation.

### Upgrade instructions

1. Replace the **entire** existing bound `Code.gs` with the new version from GitHub, then **Save**.
2. Select **setupPickPathSignups** and click **Run**. This is idempotent, preserves A:N and historical consent logs, creates the HMAC secret in private Script Properties and adds column O. Do not manually edit the hashes or subscriber statuses.
3. Update the **existing Web app deployment** via Deploy → Manage deployments → Edit → New version → Deploy. Keep the same `/exec` URL.
4. Test with a **new address you control**. Confirm the email, then use the **unsubscribe link in the original verification email** after receiving the welcome email. It must still work. Column C should become `Unsubscribed`, and the Consent Log should have an Unsubscribed entry.
5. For any already-issued unsub link reporting an error, try the link from the most recent welcome email. If it also fails, use `info@pickpathshopping.com` for manual opt-out. Do not invite the two pending original subscribers until we verify this fix and DMARC.

## Branded sender and email template (December 2026)

The HTML verification and welcome emails now use the actual PickPath logo hosted at `https://pickpathshopping.com/assets/brand.png`, the green/coral brand colors, and links to the website, Privacy Policy, Terms of Service, Help, and unsubscribe. Both HTML and plain-text parts include opt-out links and the legal business mailing address. Unverified recipients may click **Unsubscribe / stop these emails**, which opens an explicit confirmation page and removes them from pending invitations. The email will not confirm or unsubscribe automatically when scanned by a mail security service.

### Critical: use the marketing sender, not the personal Google address

Google Apps Script's `MailApp.sendEmail` cannot select a custom **From** address. This source now uses `GmailApp.sendEmail` with verified Gmail send-as identity `marketing@pickpathshopping.com`. It will **refuse to send** if the owner of the existing Apps Script Web app has not verified that address in their own Gmail sending identities. It never silently falls back to the personal Gmail From address.

1. Open the Gmail account that owns the existing **Apps Script deployment**. Under **Settings → See all settings → Accounts and Import → Send mail as**, confirm **marketing@pickpathshopping.com** appears and is verified. The screenshot of a sender configured in another account does not establish its availability to the deployment owner.
2. Copy the updated full [Code.gs](./Code.gs) to the bound PickPath Apps Script project and **Save**.
3. From the function dropdown run **checkPickPathSender**. Approve the new Gmail access permission if Google requests it. This checks for `marketing@pickpathshopping.com` as the owner's primary address or an available `GmailApp.getAliases()` send-as alias. It does **not send email or modify subscribers**.
4. **Only after a PASS**: select **Deploy → Manage deployments → Edit → New version → Deploy**, preserving the existing `/exec` URL and Execute-as-Me setting.
5. Test with a new email address you control. The verification and welcome emails should show **From: PickPath Shopping <marketing@pickpathshopping.com>**, Reply-To the same address, logo in the email body, and functioning links. Test the verification-email unsubscribe on a disposable test address, or the welcome unsubscribe on a confirmed address.
6. For testing an existing account already marked Subscribed and Welcome Sent, **do not reset real subscriber status** just to receive the welcome again. Use a new email address you control.

**Sender avatar:** The round Gmail sender photo is not controlled by HTML and may continue to reflect the sending Google Account or a contact photo. For a separate brand sender avatar, use a real company-owned Google sending identity with a branded account profile image. Universal authenticated logo display can require BIMI and a certificate; do not change a personal Google Account's profile picture just to make one email look branded.

**Future compatibility:** Google has announced changes to third-party **Send mail as** support starting January 2027. Google Workspace aliases and other Google-hosted identities are treated differently from third-party accounts. If marketing@ is hosted outside Google, plan a verified domain transactional email provider rather than relying on a personal Gmail external alias indefinitely. See [Gmail Help](https://support.google.com/mail/answer/22370).

## Activate on your existing Google Sheet (do not create a new sheet)

1. Open your private PickPath Google Sheet. Choose **Extensions → Apps Script**.
2. Replace the existing Code.gs with this repository's entire [Code.gs](./Code.gs) and save. With the branded sender update, **run checkPickPathSender and require PASS before deploying**. GmailApp will request Gmail authorization.
3. In the function dropdown choose **setupPickPathSignups** and click **Run**. You may skip rerunning setup if it completed before; it is safe/idempotent. Approve the Google permissions, including sending email. Check that the original subscriber rows are intact and that columns I through N were added.
4. Go to **Deploy → Manage deployments**. Select the **existing** Web app, choose **Edit**, select **New version** and click **Deploy**. Keep **Execute as Me** and **Who has access: Anyone**. Reuse the exact existing /exec URL.
5. **Test with an email address you control** from https://pickpathshopping.com/#download. Open the verification email, click its confirmation button, and check that you receive the welcome email and Google Play link. Test the unsubscribe link and its button, then verify the spreadsheet status shows **Unsubscribed**.
6. Only after that test passes, select the function **sendPendingConfirmations** in the Apps Script editor and click **Run** once. That sends verification invitations to the original two pending, consented signup addresses. It does not send marketing until those addresses confirm.
7. If an already verified address does not receive the welcome message due to a sending error or daily quota, manually run **sendPendingWelcomeEmails**. This only sends to rows marked Subscribed without a welcome timestamp.

**Before enabling the welcome email:** confirm that the LLC mailing address coded into Code.gs, **1968 S. Coast Hwy #531, Laguna Beach, CA 92651**, remains the correct business correspondence address. Outgoing marketing email must have a legitimate mailing address and a working unsubscribe mechanism.

**Don't prematurely update the website to consent v2:** the currently deployed receiver does not understand v2 yet. After deployment and self-testing we can update the website checkbox and hidden consentVersion together. The original two users keep their historical v1 consent scope.

## Design and privacy safeguards

- Public GET endpoints and email-client link previews **never** change subscribers. Confirmation/unsubscribe requires explicit POST.
- Verification tokens are stored as hashes, are single-use, and expire after 7 days. Unsubscribe tokens can be used until canceled or replaced.
- Email sending is performed inside the Apps Script project with **MailApp**, under the existing deployment owner's Google permissions.
- Subscriber emails and tokens must never be added to the public GitHub repository.
- The endpoint remains an internet-accessible signup form. The siteOrigin field is not a cryptographic authentication method; daily caps, honeypot and per-address rate limits are abuse mitigation, not a guarantee of protection.
- Pending email verification is not proof of permission to send marketing. Only Subscribed rows with verified timestamps are eligible for welcome emails.
- Use Google Apps Script Executions logs and the subscriber/audit sheets to investigate failed sends; never publish those records.

## Automated tests

Run **node --test tests/email-optin.test.mjs** using Node.js 24. These tests use only in-memory simulated spreadsheets and fake MailApp calls. They do not contact Google, send real email, or change the live sheet.
