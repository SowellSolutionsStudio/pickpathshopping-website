/**
 * PickPath Shopping news and marketing signup receiver, Google Apps Script.
 *
 * Install this as a script BOUND to your private PickPath signup spreadsheet.
 *
 * Run setupPickPathSignups once. Then deploy as Web app:
 *   Execute as: Me
 *   Who has access: Anyone
 *
 * The sheet is NOT shared publicly. The web app is a public write endpoint.
 * Never put subscriber emails or secret keys in the website repository.
 */

const PICKPATH = Object.freeze({
  signupTab: 'Launch Signups',
  auditTab: 'Consent Log',
  consentVersion: '2026-11-07-v1',
  consentText:
    'I agree to receive marketing emails from Sowell Solutions LLC ' +
    '(Sowell Solutions Studio) about PickPath Shopping, including launch ' +
    'announcements and occasional product updates. I can unsubscribe at ' +
    'any time using the link in each marketing email.',
  newsConsentVersion: '2026-12-01-v2',
  newsConsentText:
    'I agree to receive occasional marketing emails from Sowell Solutions LLC ' +
    '(Sowell Solutions Studio) about PickPath Shopping, including product news, ' +
    'new features, shopping tips, and Android/iPhone release updates. ' +
    'I can unsubscribe at any time using the link in each marketing email.',
  headings: [
    'Email', 'Submitted At UTC', 'Status', 'Consent', 'Consent Version',
    'Consent Text', 'Website', 'Last Request UTC'
  ],
  auditHeadings: [
    'Submitted At UTC', 'Email', 'Action', 'Consent Version',
    'Consent Text', 'Website'
  ],
  allowedSites: [
    'https://sowellsolutionsstudio.github.io',
    'https://pickpathshopping.com',
    'https://www.pickpathshopping.com'
  ],
  previewReturn: 'https://sowellsolutionsstudio.github.io/pickpathshopping-website/',
  liveReturn: 'https://pickpathshopping.com/',
  webAppUrl: 'https://script.google.com/macros/s/AKfycbwe_TGmwyWOcVIMUKmUR5383a-vbyUsf3jMcmv1ejSH3upw9HkjxZfm3RiAGZ_0wnws/exec',
  confirmPageUrl: 'https://pickpathshopping.com/confirm/',
  unsubscribePageUrl: 'https://pickpathshopping.com/unsubscribe/',
  playUrl: 'https://play.google.com/store/apps/details?id=com.pickpathshopping.app',
  supportEmail: 'info@pickpathshopping.com',
  senderEmail: 'marketing@pickpathshopping.com',
  logoUrl: 'https://pickpathshopping.com/assets/brand.png',
  privacyUrl: 'https://pickpathshopping.com/privacy/',
  termsUrl: 'https://pickpathshopping.com/terms/',
  supportUrl: 'https://pickpathshopping.com/support/',
  // Verify this LLC business mailing address before activating welcome mail.
  businessAddress: 'Sowell Solutions LLC, 1968 S. Coast Hwy #531, Laguna Beach, CA 92651',
  extraHeadings: [
    'Confirmation Token Hash', 'Confirmation Expires UTC',
    'Confirmation Sent UTC', 'Verified At UTC',
    'Welcome Sent UTC', 'Unsubscribe Token Hash',
    'Persistent Unsubscribe Token Hash'
  ],
  tokenLifetimeMs: 7 * 24 * 60 * 60 * 1000,
  resendIntervalMs: 24 * 60 * 60 * 1000,
  maxDailyVerificationEmails: 60
});

/**
 * One-time/upgrade setup. Preserve the original eight subscriber columns and
 * six Consent Log columns. All private verification data uses I:O.
 * Column N holds legacy unsubscribe links; O holds persistent unsubscribe links.
 * Does NOT send any email automatically to previous signups.
 */
function setupPickPathSignups() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Open this project from the private signup Google Sheet.');
  const signup = ensureSheet_(spreadsheet, PICKPATH.signupTab, PICKPATH.headings);
  ensureSheet_(spreadsheet, PICKPATH.auditTab, PICKPATH.auditHeadings);
  ensureSignupColumns_(signup);
  getOrCreateUnsubscribeSecret_();
  PropertiesService.getScriptProperties().setProperty('PICKPATH_SPREADSHEET_ID', spreadsheet.getId());
  console.log('PASS: existing subscriber rows preserved and verification columns I:N available.');
}

/** Public GET pages are read-only. Mail link scanners must never verify or unsubscribe. */
function doGet(e) {
  const p = e && e.parameter ? e.parameter : {};
  const action = String(p.action || '');
  const token = String(p.token || '');
  if ((action === 'confirm' || action === 'unsubscribe') && validToken_(token)) {
    return actionForm_(action, token);
  }
  return htmlPage_('PickPath signup receiver', 'PickPath signup receiver is ready.',
    'This endpoint does not display subscriber information.', '', false);
}

/** Browser form posts plus explicit button confirmation/unsubscription. */
function doPost(e) {
  const p = e && e.parameter ? e.parameter : {};
  if (p.action === 'confirm' || p.action === 'unsubscribe') {
    return processTokenAction_(String(p.action), String(p.token || ''), p.channel === 'website');
  }
  return receiveSignup_(p);
}

function receiveSignup_(p) {
  const site = String(p.siteOrigin || '').trim();
  const returnUrl = site === PICKPATH.allowedSites[0] ? PICKPATH.previewReturn : PICKPATH.liveReturn;
  if (PICKPATH.allowedSites.indexOf(site) === -1) {
    return resultPage_(false, 'We could not process this request.', returnUrl, true);
  }
  if (String(p.companyWebsite || '').trim()) {
    return resultPage_(true, 'Thanks for your interest in PickPath!', returnUrl, true);
  }
  const email = String(p.email || '').trim().toLowerCase();
  const version = String(p.consentVersion || '');
  const consentText = consentTextForVersion_(version);
  if (String(p.marketingConsent || '') !== 'yes' || !consentText) {
    return resultPage_(false, 'Please agree to receive PickPath updates before signing up.', returnUrl, true);
  }
  if (!validEmail_(email)) {
    return resultPage_(false, 'Please enter a valid email address.', returnUrl, true);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const tables = tables_();
    const sheet = tables.sheet;
    const now = new Date().toISOString();
    let row = findByColumn_(sheet, 1, email);
    let alreadySubscribed = false;
    if (row < 0) {
      sheet.appendRow([email, now, 'Pending email verification', 'Yes',
        version, consentText, site, now]);
      row = sheet.getLastRow();
    } else {
      alreadySubscribed = String(sheet.getRange(row, 3).getValue()) === 'Subscribed';
      if (!alreadySubscribed) {
        // A deliberate new opt-in after unsubscribing requires fresh verification.
        const wasUnsubscribed = String(sheet.getRange(row, 3).getValue()) === 'Unsubscribed';
        sheet.getRange(row, 3, 1, 6).setValues([[
          'Pending email verification', 'Yes', version,
          consentText, site, now
        ]]);
        if (wasUnsubscribed) sheet.getRange(row, 9, 1, 7).clearContent();
      } else {
        sheet.getRange(row, 8).setValue(now);
      }
    }
    audit_(tables.audit, sheet, row, alreadySubscribed ? 'Repeated subscribed signup' : 'Signup requested', now);
    if (!alreadySubscribed) {
      try {
        sendConfirmation_(tables, row, now);
      } catch (err) {
        console.error('Verification email delivery failed: ' + String(err));
        return resultPage_(false,
          'Your request was saved, but the confirmation email could not be sent right now. Please try again later.',
          returnUrl, true);
      }
    }
    return resultPage_(true,
      'Please check your inbox for a PickPath verification email. If you are already subscribed, no further action is needed.',
      returnUrl, true);
  } catch (err) {
    console.error('PickPath signup failed: ' + String(err));
    return resultPage_(false,
      'We could not save your request. Please try again or email info@pickpathshopping.com.',
      returnUrl, true);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Run this ONCE from Apps Script after deploying to invite original pending
 * subscribers (including the two pre-existing signups). No batch marketing.
 * Does not resend to rows which already received a verification email.
 */
function sendPendingConfirmations() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let sent = 0;
  try {
    const tables = tables_();
    for (let row = 2; row <= tables.sheet.getLastRow() && sent < 25; row++) {
      if (String(tables.sheet.getRange(row, 3).getValue()) !== 'Pending email verification') continue;
      if (String(tables.sheet.getRange(row, 4).getValue()) !== 'Yes') continue;
      if (String(tables.sheet.getRange(row, 11).getValue())) continue;
      const email = String(tables.sheet.getRange(row, 1).getValue()).trim().toLowerCase();
      if (!validEmail_(email)) continue;
      if (sendConfirmation_(tables, row, new Date().toISOString())) sent++;
    }
    console.log('Verification invitations sent: ' + sent);
  } finally {
    lock.releaseLock();
  }
  return sent;
}

/** Admin-only recovery, if a verified welcome email hit a mail quota/error. */
function sendPendingWelcomeEmails() {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let sent = 0;
  try {
    const tables = tables_();
    for (let row = 2; row <= tables.sheet.getLastRow() && sent < 25; row++) {
      if (String(tables.sheet.getRange(row, 3).getValue()) !== 'Subscribed') continue;
      if (String(tables.sheet.getRange(row, 13).getValue())) continue;
      if (sendWelcome_(tables, row)) sent++;
    }
    console.log('Pending welcome messages sent: ' + sent);
  } finally {
    lock.releaseLock();
  }
  return sent;
}

/** Issues one expiring token and sends one verification email per 24h/address. */
function sendConfirmation_(tables, row, now) {
  const sheet = tables.sheet;
  if (String(sheet.getRange(row, 3).getValue()) !== 'Pending email verification') return false;
  const prior = String(sheet.getRange(row, 11).getValue() || '');
  if (prior && Date.now() - Date.parse(prior) < PICKPATH.resendIntervalMs) return false;
  const email = String(sheet.getRange(row, 1).getValue()).trim().toLowerCase();
  if (!validEmail_(email)) return false;
  const dailyProperty = 'PICKPATH_SENT_' + now.slice(0, 10);
  const props = PropertiesService.getScriptProperties();
  const todayCount = Number(props.getProperty(dailyProperty) || 0);
  if (todayCount >= PICKPATH.maxDailyVerificationEmails) {
    throw new Error('Verification mail safety limit reached for today.');
  }
  requireMailQuota_(5);
  const token = makeToken_();
  const expires = new Date(Date.parse(now) + PICKPATH.tokenLifetimeMs).toISOString();
  sheet.getRange(row, 9, 1, 2).setValues([[tokenHash_(token), expires]]);
  SpreadsheetApp.flush();
  const url = PICKPATH.confirmPageUrl + '?token=' + token;
  // Give even unverified recipients a way to stop these emails.
  // GET only opens the unsubscribe form; the user must explicitly POST to unsubscribe.
  const unsubscribeToken = persistentUnsubscribeToken_(email);
  const unsubscribeUrl = PICKPATH.unsubscribePageUrl + '?token=' + unsubscribeToken;
  sheet.getRange(row, 15).setValue(tokenHash_(unsubscribeToken));
  SpreadsheetApp.flush();
  sendPickPathEmail_(
    email,
    'Confirm your PickPath Shopping updates',
    'You requested PickPath Shopping news and product updates.\n\n' +
      'Open this link and press Confirm Subscription to verify your email:\n' + url +
      '\n\nIf this was not you, do not confirm. You can stop further requests below.' +
      emailTextFooter_(unsubscribeUrl),
    emailFrame_(
      'One quick step.',
      'Confirm your email to receive occasional PickPath updates, shopping tips, and new feature news.',
      'Confirm my email',
      url,
      'Did not request these updates? You can ignore this message or use the link below to stop future emails.',
      unsubscribeUrl,
      'CONFIRM YOUR EMAIL'
    )
  );
  sheet.getRange(row, 11).setValue(now);
  props.setProperty(dailyProperty, String(todayCount + 1));
  audit_(tables.audit, sheet, row, 'Verification email sent', now);
  SpreadsheetApp.flush();
  return true;
}

/**
 * One verified business action, with two presentations:
 * - Original Apps Script HTML form (backward compatibility for old emails).
 * - JSON result for a Cloudflare Worker acting on behalf of our own website.
 * Both mutate only on POST, and both use the same hashed, one-time tokens.
 */
function processTokenAction_(action, token, websiteMode) {
  function respond(ok, title, message, code) {
    if (websiteMode) {
      return ContentService.createTextOutput(JSON.stringify({
        ok: ok, title: title, message: message, code: code
      })).setMimeType(ContentService.MimeType.JSON);
    }
    return htmlPage_(title, title, message, '', ok);
  }
  if (!validToken_(token)) {
    return respond(false, 'Link unavailable', 'This link is not valid. Please request a new email.', 'invalid');
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const tables = tables_();
    const hash = tokenHash_(token);
    // N preserves unsubscribe links from already-sent emails. O contains the
    // durable token shared by verification and welcome emails going forward.
    const row = action === 'confirm'
      ? findByColumn_(tables.sheet, 9, hash)
      : (findByColumn_(tables.sheet, 14, hash) >= 0
          ? findByColumn_(tables.sheet, 14, hash)
          : findByColumn_(tables.sheet, 15, hash));
    if (row < 0) {
      return action === 'unsubscribe'
        ? respond(false, 'Unable to verify this unsubscribe link',
            'This unsubscribe link is no longer recognized. Please email info@pickpathshopping.com and we will stop marketing messages for your address.',
            'used_or_missing')
        : respond(false, 'Link unavailable',
            'This confirmation link has expired or was already used. You can subscribe again on our website.',
            'used_or_missing');
    }
    if (action === 'unsubscribe') {
      tables.sheet.getRange(row, 3).setValue('Unsubscribed');
      tables.sheet.getRange(row, 14, 1, 2).clearContent();
      tables.sheet.getRange(row, 9, 1, 2).clearContent();
      audit_(tables.audit, tables.sheet, row, 'Unsubscribed', new Date().toISOString());
      SpreadsheetApp.flush();
      return respond(true, 'You are unsubscribed',
        'You will not receive further PickPath marketing updates.', 'unsubscribed');
    }
    if (String(tables.sheet.getRange(row, 3).getValue()) !== 'Pending email verification') {
      return respond(false, 'Link unavailable', 'This link has already been used.', 'already_used');
    }
    const expires = Date.parse(String(tables.sheet.getRange(row, 10).getValue() || ''));
    if (!Number.isFinite(expires) || expires <= Date.now()) {
      return respond(false, 'Confirmation expired',
        'Your link has expired. Please enter your address again on the PickPath website.',
        'expired');
    }
    const now = new Date().toISOString();
    tables.sheet.getRange(row, 3).setValue('Subscribed');
    tables.sheet.getRange(row, 12).setValue(now);
    tables.sheet.getRange(row, 9, 1, 2).clearContent();
    audit_(tables.audit, tables.sheet, row, 'Email verified and subscribed', now);
    SpreadsheetApp.flush();
    try {
      sendWelcome_(tables, row);
    } catch (err) {
      console.error('Welcome email is pending: ' + String(err));
      return respond(true, 'Email confirmed',
        'Your email is verified. Your welcome email has been delayed, but you can download PickPath now.',
        'welcome_pending');
    }
    return respond(true, 'Welcome to PickPath!',
      'Your email is verified and your welcome message is on its way.', 'confirmed');
  } catch (err) {
    console.error('PickPath email verification request failed: ' + String(err));
    return respond(false, 'Unable to complete request',
      'Please try again, or contact info@pickpathshopping.com.', 'server_error');
  } finally {
    lock.releaseLock();
  }
}

/** Sends marketing welcome only to a confirmed, non-unsubscribed account. */
function sendWelcome_(tables, row) {
  const sheet = tables.sheet;
  if (String(sheet.getRange(row, 3).getValue()) !== 'Subscribed' ||
      !String(sheet.getRange(row, 12).getValue()) ||
      String(sheet.getRange(row, 13).getValue())) return false;
  const email = String(sheet.getRange(row, 1).getValue()).trim().toLowerCase();
  if (!validEmail_(email)) return false;
  requireMailQuota_(0);
  const token = persistentUnsubscribeToken_(email);
  const url = PICKPATH.unsubscribePageUrl + '?token=' + token;
  sheet.getRange(row, 15).setValue(tokenHash_(token));
  SpreadsheetApp.flush();
  sendPickPathEmail_(
    email,
    'Welcome to PickPath Shopping! 🛒',
    'Welcome to PickPath Shopping!\n\n' +
      'Your email is confirmed. PickPath helps you build grocery lists, learn your favorite stores, and shop with less backtracking.' +
      '\n\nGet PickPath free for Android:\n' + PICKPATH.playUrl +
      '\n\nThanks for joining us. We will share product news, shopping tips, and future release updates.' +
      emailTextFooter_(url),
    emailFrame_(
      'Welcome to PickPath!',
      'You are officially on the list. PickPath helps you spend less time wandering the grocery store and more time getting on with your day. Android is available now, and our iPhone version is on the way.',
      'Get PickPath on Google Play',
      PICKPATH.playUrl,
      'Expect occasional feature updates, shopping tips, and PickPath news. No noisy inbox surprises.',
      url,
      'YOU ARE ALL SET'
    )
  );
  const now = new Date().toISOString();
  sheet.getRange(row, 13).setValue(now);
  audit_(tables.audit, sheet, row, 'Welcome email sent', now);
  SpreadsheetApp.flush();
  return true;
}

function tables_() {
  const id = PropertiesService.getScriptProperties().getProperty('PICKPATH_SPREADSHEET_ID');
  if (!id) throw new Error('Run setupPickPathSignups once from the linked spreadsheet.');
  const db = SpreadsheetApp.openById(id);
  const sheet = db.getSheetByName(PICKPATH.signupTab);
  const audit = db.getSheetByName(PICKPATH.auditTab);
  if (!sheet || !audit) throw new Error('Original subscriber tabs are missing.');
  ensureSignupColumns_(sheet);
  return {sheet: sheet, audit: audit};
}

function ensureSignupColumns_(sheet) {
  const firstEight = sheet.getRange(1, 1, 1, PICKPATH.headings.length).getValues()[0];
  if (firstEight.some((v, i) => v !== PICKPATH.headings[i])) {
    throw new Error('Existing subscriber columns A:H do not match expected headers.');
  }
  const total = PICKPATH.headings.length + PICKPATH.extraHeadings.length;
  if (sheet.getMaxColumns() < total) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), total - sheet.getMaxColumns());
  }
  const range = sheet.getRange(1, 9, 1, PICKPATH.extraHeadings.length);
  const actual = range.getValues()[0];
  if (actual.every(v => !v)) {
    range.setValues([PICKPATH.extraHeadings]);
    return;
  }
  // Safe in-place upgrade from the original six headers I:N.
  // Never replace or reinterpret legacy columns or their subscriber values.
  if (actual.slice(0, 6).some((v, i) => v !== PICKPATH.extraHeadings[i])) {
    throw new Error('Verification columns I:N contain unexpected data; nothing overwritten.');
  }
  if (actual[6] && actual[6] !== PICKPATH.extraHeadings[6]) {
    throw new Error('Column O contains unexpected data; nothing overwritten.');
  }
  if (!actual[6]) sheet.getRange(1, 15).setValue(PICKPATH.extraHeadings[6]);
}

function findByColumn_(sheet, col, target) {
  const count = sheet.getLastRow() - 1;
  if (count <= 0) return -1;
  const values = sheet.getRange(2, col, count, 1).getValues();
  const index = values.findIndex(r => String(r[0] || '').trim().toLowerCase() === target.toLowerCase());
  return index < 0 ? -1 : index + 2;
}

function audit_(audit, sheet, row, action, now) {
  audit.appendRow([now, sheet.getRange(row, 1).getValue(), action,
    sheet.getRange(row, 5).getValue(), sheet.getRange(row, 6).getValue(),
    sheet.getRange(row, 7).getValue()]);
}

function makeToken_() {
  // Two independently generated UUIDv4 values yield an unpredictable 256-bit-format bearer token.
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase();
}
function validToken_(token) { return /^[0-9a-f]{64}$/.test(token); }
/**
 * All newly sent messages for one address contain the same unsubscribe token.
 * Derive it from a private, random script property (never store it in GitHub).
 * Existing one-off tokens in column N remain accepted until used.
 */
function getOrCreateUnsubscribeSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('PICKPATH_UNSUBSCRIBE_SECRET_V1');
  if (!secret) {
    secret = makeToken_();
    props.setProperty('PICKPATH_UNSUBSCRIBE_SECRET_V1', secret);
  }
  return secret;
}
function persistentUnsubscribeToken_(email) {
  const digest = Utilities.computeHmacSha256Signature(
    String(email).trim().toLowerCase(), getOrCreateUnsubscribeSecret_());
  return digest.map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function tokenHash_(token) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function requireMailQuota_(reserve) {
  if (MailApp.getRemainingDailyQuota() <= reserve) throw new Error('Email quota exhausted.');
}
function escapeHtml_(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** A plain GET shows a button; only the button's POST changes subscription status. */
function actionForm_(action, token) {
  const isConfirm = action === 'confirm';
  const button = isConfirm ? 'Confirm subscription' : 'Unsubscribe';
  const title = isConfirm ? 'Confirm your email' : 'Unsubscribe from PickPath emails';
  const form = '<form method="POST" target="_top" action="' + PICKPATH.webAppUrl + '">' +
    '<input type="hidden" name="action" value="' + action + '">' +
    '<input type="hidden" name="token" value="' + token + '">' +
    '<button type="submit">' + button + '</button></form>';
  return htmlPage_(title, title,
    isConfirm ? 'Press the button to verify your email address and receive the PickPath welcome email.' :
      'Press the button to stop future PickPath marketing messages.',
    form, false);
}

function htmlPage_(pageTitle, heading, message, actionHtml, success) {
  const safeTitle = escapeHtml_(pageTitle);
  const html = '<!doctype html><html lang="en"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><base target="_top">' +
    '<meta name="referrer" content="no-referrer"><title>' + safeTitle + '</title>' +
    '<style>body{font:17px system-ui,sans-serif;background:#f3f8ec;color:#173d30;margin:0;' +
    'min-height:100vh;display:grid;place-items:center}main{max-width:520px;margin:18px;' +
    'padding:40px 32px;background:white;border-radius:24px;box-shadow:0 15px 50px #003c2517}' +
    'h1{line-height:1.1}p{line-height:1.65;color:#49685c}button,a.go{background:#005a3e;color:white;' +
    'padding:15px 20px;border:0;border-radius:12px;font:700 16px system-ui;cursor:pointer;' +
    'display:inline-block;text-decoration:none}button:focus-visible{outline:3px solid #ffba08}' +
    '</style></head><body><main><p style="font-weight:800;color:#005a3e">PickPath Shopping</p>' +
    '<h1>' + escapeHtml_(heading) + '</h1><p>' + escapeHtml_(message) + '</p>' +
    actionHtml + '<p><a href="' + PICKPATH.liveReturn +
    '">Back to PickPathShopping.com</a></p></main></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle(safeTitle);
}

/**
 * Check sender identity before deploying the new version.
 * Apps Script executes as the owner of the existing Web app; GmailApp may only
 * set a From value when that address is the owner's verified send-as alias.
 * If marketing@ is already the primary account, omit GmailApp's "from" option.
 */
function checkPickPathSender() {
  const sender = marketingSenderOptions_();
  console.log('PASS: PickPath outgoing email identity is ' + PICKPATH.senderEmail +
    (sender.from ? ' (verified send-as alias)' : ' (primary account)'));
  return true;
}

function marketingSenderOptions_() {
  const email = PICKPATH.senderEmail.toLowerCase();
  const primary = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (primary === email) return {};
  const aliases = GmailApp.getAliases().map(alias => alias.toLowerCase());
  if (!aliases.includes(email)) {
    throw new Error('marketing@pickpathshopping.com is not an available verified ' +
      'Gmail send-as alias for this Apps Script owner. Add/verify it in Gmail ' +
      'Settings > Accounts and Import > Send mail as, then run checkPickPathSender.');
  }
  return {from: PICKPATH.senderEmail};
}

function sendPickPathEmail_(email, subject, textBody, htmlBody) {
  const sender = marketingSenderOptions_(); // Fail closed; never fall back to personal From.
  GmailApp.sendEmail(email, subject, textBody, {
    name: 'PickPath Shopping',
    replyTo: PICKPATH.senderEmail,
    htmlBody: htmlBody,
    ...sender
  });
}

function emailTextFooter_(unsubscribeUrl) {
  return '\n\nPickPath Shopping: ' + PICKPATH.liveReturn +
    '\nPrivacy Policy: ' + PICKPATH.privacyUrl +
    '\nTerms of Service: ' + PICKPATH.termsUrl +
    '\nHelp and support: ' + PICKPATH.supportUrl +
    '\nStop PickPath emails: ' + unsubscribeUrl +
    '\n\n' + PICKPATH.businessAddress;
}

/** Email-client-friendly table layout with accessible image fallback and real brand links. */
function emailFrame_(heading, message, button, actionUrl, note, unsubscribeUrl, eyebrow) {
  const top = '<!doctype html><html lang="en"><head>' +
    '<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light"></head><body style="margin:0;padding:0;">';
  const main = '<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" ' +
    'style="background:#f3f7ee;font-family:Arial,Helvetica,sans-serif;">' +
    '<tr><td align="center" style="padding:36px 14px 42px">' +
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" ' +
    'style="max-width:560px;border-collapse:separate;background:#fffefa;' +
    'border:1px solid #e0e9dd;border-radius:24px;overflow:hidden;">' +
    '<tr><td style="background:#005a3e;padding:26px 32px;">' +
    '<a href="' + PICKPATH.liveReturn + '" style="text-decoration:none;color:white;">' +
    '<img src="' + PICKPATH.logoUrl + '" alt="PickPath Shopping" width="52" height="52" ' +
    'style="display:inline-block;vertical-align:middle;border:0;border-radius:14px;' +
    'background:#ffffff;margin-right:12px;">' +
    '<span style="font-size:22px;line-height:52px;font-weight:800;color:#ffffff;' +
    'vertical-align:middle;">PickPath Shopping</span></a></td></tr>' +
    '<tr><td style="padding:36px 32px 27px;">' +
    '<p style="margin:0 0 13px;color:#dc5944;font-size:11px;font-weight:800;' +
    'letter-spacing:2px;">' + escapeHtml_(eyebrow) + '</p>' +
    '<h1 style="font-size:33px;line-height:1.13;letter-spacing:-.8px;' +
    'margin:0 0 19px;color:#153b32;">' + escapeHtml_(heading) + '</h1>' +
    '<p style="font-size:16px;line-height:1.7;color:#49685c;margin:0 0 26px;">' +
    escapeHtml_(message) + '</p>' +
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td ' +
    'style="background:#f65742;border-radius:12px;">' +
    '<a href="' + actionUrl + '" style="display:inline-block;background:#f65742;' +
    'padding:16px 24px;color:#ffffff;text-decoration:none;border-radius:12px;' +
    'font-size:15px;font-weight:800;">' + escapeHtml_(button) + '</a>' +
    '</td></tr></table>' +
    '<p style="font-size:13px;line-height:1.6;color:#6b8076;margin:25px 0 0;">' +
    escapeHtml_(note) + '</p></td></tr>' +
    '<tr><td style="background:#f5f8f0;padding:24px 32px;border-top:1px solid #e1e9de;">' +
    '<p style="margin:0 0 15px;color:#1d503e;font-size:13px;font-weight:700;">' +
    '<a href="' + PICKPATH.liveReturn + '" style="color:#005a3e;">Website</a>' +
    '&nbsp;&nbsp;·&nbsp;&nbsp;<a href="' + PICKPATH.privacyUrl +
    '" style="color:#005a3e;">Privacy</a>' +
    '&nbsp;&nbsp;·&nbsp;&nbsp;<a href="' + PICKPATH.termsUrl +
    '" style="color:#005a3e;">Terms</a>' +
    '&nbsp;&nbsp;·&nbsp;&nbsp;<a href="' + PICKPATH.supportUrl +
    '" style="color:#005a3e;">Help</a></p>' +
    '<p style="margin:0 0 10px;font-size:12px;line-height:1.65;color:#607469;">' +
    'Sent by Sowell Solutions LLC<br>' + escapeHtml_(PICKPATH.businessAddress) + '</p>' +
    '<p style="margin:0;font-size:12px;line-height:1.7;">' +
    '<a href="' + unsubscribeUrl + '" style="color:#386b5b;text-decoration:underline;">' +
    'Unsubscribe / stop these emails</a>' +
    '&nbsp;&nbsp;·&nbsp;&nbsp;<a href="mailto:' + PICKPATH.supportEmail +
    '" style="color:#386b5b;text-decoration:underline;">Contact us</a></p>' +
    '</td></tr></table></td></tr></table>';
  return top + main + '</body></html>';
}

function consentTextForVersion_(version) {
  if (version === PICKPATH.consentVersion) return PICKPATH.consentText;
  if (version === PICKPATH.newsConsentVersion) return PICKPATH.newsConsentText;
  return null;
}

function validEmail_(email) {
  // Practical validation for collection, not proof of email ownership.
  return email.length <= 254 &&
    /^[a-z0-9][a-z0-9._%+\-]{0,63}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email);
}

function ensureSheet_(spreadsheet, name, headers) {
  let sheet = spreadsheet.getSheetByName(name);
  if (!sheet) sheet = spreadsheet.insertSheet(name);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground('#005a3e')
      .setFontColor('#ffffff')
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 270);
    if (headers.length >= 6) sheet.setColumnWidth(6, 350);
  } else {
    const actual = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
    if (actual.some((value, i) => value !== headers[i])) {
      throw new Error('Existing "' + name +
        '" headers do not match. No existing rows were altered.');
    }
  }
  return sheet;
}

function resultPage_(success, message, destination, showReturn) {
  // message and destination are selected from known constants in this script.
  const heading = success ? 'Thanks for joining us!' : 'Almost there';
  const bg = success ? '#005a3e' : '#9d412d';
  const link = showReturn
    ? '<p><a href="' + destination +
      '" target="_top" rel="noopener">Back to PickPath Shopping</a></p>'
    : '';
  const page = '<!doctype html><html lang="en"><head>' +
    '<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>PickPath Shopping</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;' +
    'font-family:system-ui,sans-serif;background:#fff9eb;color:#153b32}' +
    'main{max-width:520px;padding:52px 32px;text-align:center}' +
    '.symbol{display:inline-grid;place-items:center;width:88px;height:88px;' +
    'border-radius:30px;background:' + bg + ';color:white;font-size:44px}' +
    'h1{font-size:clamp(2rem,6vw,3rem);line-height:1.1}' +
    'p{font-size:1.08rem;line-height:1.65}a{display:inline-block;' +
    'padding:13px 20px;background:#005a3e;color:white;border-radius:13px;' +
    'font-weight:700;text-decoration:none;margin-top:18px}</style></head>' +
    '<body><main><div class="symbol">' + (success ? '&#10003;' : '!') +
    '</div><h1>' + heading + '</h1><p>' + message + '</p>' +
    link + '</main></body></html>';
  return HtmlService.createHtmlOutput(page)
    .setTitle('PickPath Shopping | News and Updates');
}