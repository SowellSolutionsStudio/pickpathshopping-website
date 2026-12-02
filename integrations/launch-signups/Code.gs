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
  playUrl: 'https://play.google.com/store/apps/details?id=com.pickpathshopping.app',
  supportEmail: 'info@pickpathshopping.com',
  // Verify this LLC business mailing address before activating welcome mail.
  businessAddress: 'Sowell Solutions LLC, 1968 S. Coast Hwy #531, Laguna Beach, CA 92651',
  extraHeadings: [
    'Confirmation Token Hash', 'Confirmation Expires UTC',
    'Confirmation Sent UTC', 'Verified At UTC',
    'Welcome Sent UTC', 'Unsubscribe Token Hash'
  ],
  tokenLifetimeMs: 7 * 24 * 60 * 60 * 1000,
  resendIntervalMs: 24 * 60 * 60 * 1000,
  maxDailyVerificationEmails: 60
});

/**
 * One-time/upgrade setup. Preserve the original eight subscriber columns and
 * six Consent Log columns. All new private data is appended to I:N.
 * Does NOT send any email automatically to previous signups.
 */
function setupPickPathSignups() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Open this project from the private signup Google Sheet.');
  const signup = ensureSheet_(spreadsheet, PICKPATH.signupTab, PICKPATH.headings);
  ensureSheet_(spreadsheet, PICKPATH.auditTab, PICKPATH.auditHeadings);
  ensureSignupColumns_(signup);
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
    return processTokenAction_(String(p.action), String(p.token || ''));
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
        if (wasUnsubscribed) sheet.getRange(row, 9, 1, 6).clearContent();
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
  const url = PICKPATH.webAppUrl + '?action=confirm&token=' + token;
  MailApp.sendEmail({
    to: email, name: 'PickPath Shopping', replyTo: PICKPATH.supportEmail,
    subject: 'Confirm your PickPath Shopping updates',
    body: 'You requested PickPath Shopping news and product updates.\n\n' +
      'Open this link and press Confirm Subscription to verify your email:\n' + url +
      '\n\nIf this was not you, ignore this message.\nPickPath Shopping / Sowell Solutions LLC',
    htmlBody: emailFrame_('Confirm your email',
      'You requested PickPath Shopping news and updates. Confirm that this is your email before we send you anything else.',
      'Confirm subscription', url,
      'If you did not request these updates, you can safely ignore this message.')
  });
  sheet.getRange(row, 11).setValue(now);
  props.setProperty(dailyProperty, String(todayCount + 1));
  audit_(tables.audit, sheet, row, 'Verification email sent', now);
  SpreadsheetApp.flush();
  return true;
}

/** POST-only token action. Never change account state on GET requests. */
function processTokenAction_(action, token) {
  if (!validToken_(token)) {
    return htmlPage_('Link unavailable', 'This link is not valid.',
      'Return to pickpathshopping.com to subscribe again.', '', false);
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const tables = tables_();
    const column = action === 'confirm' ? 9 : 14;
    const row = findByColumn_(tables.sheet, column, tokenHash_(token));
    if (row < 0) {
      return htmlPage_('Link unavailable', 'This link has expired or was already used.',
        'You can subscribe again at pickpathshopping.com.', '', false);
    }
    if (action === 'unsubscribe') {
      tables.sheet.getRange(row, 3).setValue('Unsubscribed');
      tables.sheet.getRange(row, 14).clearContent();
      tables.sheet.getRange(row, 9, 1, 2).clearContent();
      audit_(tables.audit, tables.sheet, row, 'Unsubscribed', new Date().toISOString());
      SpreadsheetApp.flush();
      return htmlPage_('Unsubscribed', 'You have been unsubscribed.',
        'You will not receive further PickPath marketing updates.', '', true);
    }
    if (String(tables.sheet.getRange(row, 3).getValue()) !== 'Pending email verification') {
      return htmlPage_('Link unavailable', 'This link has already been used.',
        'You can request a new one by subscribing again.', '', false);
    }
    const expires = Date.parse(String(tables.sheet.getRange(row, 10).getValue() || ''));
    if (!Number.isFinite(expires) || expires <= Date.now()) {
      return htmlPage_('Expired confirmation', 'Your confirmation link has expired.',
        'Return to pickpathshopping.com and submit the signup form again.', '', false);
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
      return htmlPage_('Email confirmed', 'Your PickPath subscription is confirmed!',
        'Your welcome email is delayed. You can download the Android app now.', '', true);
    }
    return htmlPage_('Email confirmed', 'Welcome to PickPath!',
      'Your email is verified and your welcome message is on its way.', '', true);
  } catch (err) {
    console.error('PickPath email verification request failed: ' + String(err));
    return htmlPage_('Unable to complete request', 'Something went wrong.',
      'Please try again or contact info@pickpathshopping.com.', '', false);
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
  const token = makeToken_();
  const url = PICKPATH.webAppUrl + '?action=unsubscribe&token=' + token;
  sheet.getRange(row, 14).setValue(tokenHash_(token));
  SpreadsheetApp.flush();
  const footer = '\n\nSowell Solutions LLC\n' + PICKPATH.businessAddress +
    '\nUnsubscribe: ' + url;
  MailApp.sendEmail({
    to: email, name: 'PickPath Shopping', replyTo: PICKPATH.supportEmail,
    subject: 'Welcome to PickPath Shopping! 🛒',
    body: 'Welcome to PickPath Shopping!\n\n' +
      'Your email is confirmed. PickPath helps you build grocery lists, learn your stores, and shop with less backtracking.' +
      '\n\nGet PickPath free for Android:\n' + PICKPATH.playUrl +
      '\n\nMore app news and tips to come. Reply to this email with feedback anytime.' + footer,
    htmlBody: emailFrame_('Welcome to PickPath!',
      'Thanks for joining us. PickPath learns the stores you already shop and helps you spend less time wandering.',
      'Get PickPath on Google Play', PICKPATH.playUrl,
      'Expect occasional product news, feature updates and shopping tips.<br>' +
      'Sowell Solutions LLC · ' + escapeHtml_(PICKPATH.businessAddress) +
      '<br><a href="' + url + '">Unsubscribe from PickPath emails</a>')
  });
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
  if (actual.some((v, i) => v !== PICKPATH.extraHeadings[i])) {
    throw new Error('Verification columns I:N contain unexpected data; nothing overwritten.');
  }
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

function emailFrame_(heading, text, button, url, footerHtml) {
  return '<div style="background:#f4f8eb;padding:32px 16px;font-family:Arial,sans-serif">' +
    '<div style="max-width:560px;margin:auto;background:#fffefa;border-radius:22px;padding:32px;' +
    'color:#153b32"><p style="color:#005a3e;font-weight:800;font-size:20px">PickPath Shopping</p>' +
    '<h1 style="font-size:30px;line-height:1.2">' + escapeHtml_(heading) + '</h1>' +
    '<p style="font-size:16px;line-height:1.6">' + escapeHtml_(text) + '</p>' +
    '<p><a href="' + url + '" style="display:inline-block;background:#f65742;color:#fff;' +
    'border-radius:12px;padding:15px 20px;text-decoration:none;font-weight:700">' +
    escapeHtml_(button) + '</a></p><p style="color:#5c7368;font-size:13px;line-height:1.6">' +
    footerHtml + '</p></div></div>';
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