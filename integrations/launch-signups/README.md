# PickPath double-opt-in newsletter receiver

This is the source for the **existing** bound Google Apps Script attached to the private PickPath Shopping signup spreadsheet. Committing it to GitHub **does not deploy it** or send emails.

## What the upgrade does

- Preserves the existing **Launch Signups** and **Consent Log** tabs and all original columns A:H, including both existing pending signup records.
- Appends six private columns I:N: confirmation-token SHA-256 hash, token expiration, verification email sent timestamp, verified timestamp, welcome email timestamp, and unsubscribe-token SHA-256 hash. Tokens are generated per address, expire after seven days for verification, and raw tokens are never stored in the spreadsheet.
- New subscriptions send an email verification link. The link opens a confirmation page; subscribers must click **Confirm subscription** before they become **Subscribed** and receive the welcome email.
- The welcome email links to PickPath on Google Play and includes the business mailing address and an unsubscribe link. The unsubscribe link also requires an explicit button click, to avoid automated email security scanners changing subscription status just by opening links.
- A confirmation email may be resent only after 24 hours. The receiver also checks MailApp quota and caps verification messages to 60/day. Google account quotas still apply.
- Replies go to **info@pickpathshopping.com**, with sender display name **PickPath Shopping**. Actual From address is the Google account that owns the Apps Script deployment, not necessarily info@.
- Existing v1 consent wording (2026-11-07-v1) remains accepted. The receiver also supports version **2026-12-01-v2** for general marketing news, feature updates, shopping tips and release information. The current live website form **still uses v1** until the backend is activated and tested.

## Activate on your existing Google Sheet (do not create a new sheet)

1. Open your private PickPath Google Sheet. Choose **Extensions → Apps Script**.
2. Replace the existing Code.gs with this repository's entire [Code.gs](./Code.gs) and save.
3. In the function dropdown choose **setupPickPathSignups** and click **Run**. Approve the Google permissions, including sending email. Check that the original subscriber rows are intact and that columns I through N were added.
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
