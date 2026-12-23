// Daily Morning Briefing EMAIL at 10:30 am IST, Monday to Saturday
// (owner request 2026-12-23).
//
// Who gets it: everyone ticked "Morning Briefing email" on the Employees
// page (employees.briefingEmail === true, active, with an email). Each
// person gets their OWN version: their section order (briefingView or the
// same guess as the page) and their own approvals waiting.
// Numbers: the app's own RevOpsStore.getMorningBriefing() - see
// briefing-core.js. Sent through Gmail (domain-wide delegation) from
// SENDER below, the same way quotation emails are sent.
//
// Deploy (Cloud Functions are NOT auto-deployed): from Cloud Shell,
//   firebase deploy --only functions:dailyBriefingEmail --project <project>
// Every email is CC'd to CC below (measuredichennai@gmail.com).
// firebase.json's functions "predeploy" step copies js/store.js here first.
// Test without waiting for 10:30: Google Cloud console -> Cloud Scheduler ->
// the "dailyBriefingEmail" job -> Force run.
process.env.TZ = 'Asia/Kolkata'; // "today", "yesterday", 9:30 late - all Indian time

import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getImpersonatedAccessToken, base64UrlEncode } from './_shared/gmail-client.js';
import { createStore, pickRecipients, viewFor, renderEmail } from './briefing-core.js';

// A real @measuredi.com mailbox (domain-wide delegation only works for
// those). Change here if the owner wants another sender.
const SENDER = process.env.BRIEFING_SENDER_EMAIL || 'info@measuredi.com';
const SENDER_NAME = 'K-30 Morning Briefing';
// Every briefing email is also copied (CC) to the company's internal
// inbox (owner 2026-12-23). Comma-separated; override with BRIEFING_CC.
const CC = (process.env.BRIEFING_CC || 'measuredichennai@gmail.com')
  .split(',').map((x) => x.trim()).filter(Boolean);
// People who are NOT on the Employees list but always get the briefing
// (owner 2026-12-23: the owner/developer). Director order, no personal
// approvals. Comma-separated; override with BRIEFING_EXTRA_TO.
const EXTRA_TO = (process.env.BRIEFING_EXTRA_TO || 'ars.okd@gmail.com')
  .split(',').map((x) => x.trim()).filter(Boolean);
const LIVE_PROJECT = 'measure-di-erp-e79e9';

function projectId() {
  if (process.env.GCLOUD_PROJECT) return process.env.GCLOUD_PROJECT;
  try { return JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || ''; } catch (e) { return ''; }
}

// Firestore Timestamps -> ISO text, the way the browser app sees dates.
function plain(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') {
    if (typeof value.toDate === 'function') { try { return value.toDate().toISOString(); } catch (e) { /* fall through */ } }
    const out = {};
    Object.keys(value).forEach((k) => { out[k] = plain(value[k]); });
    return out;
  }
  return value;
}

function dmy(d) {
  const p = (n) => (n < 10 ? '0' : '') + n;
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
}

async function loadCollections(db, names) {
  // Attendance and DWM grow every day and the briefing only needs today and
  // the last working day - read just those days (saves thousands of reads).
  const today = new Date();
  let last = new Date(today.getTime() - 86400000);
  if (last.getDay() === 0) last = new Date(last.getTime() - 86400000);
  const recentDays = [dmy(today), dmy(last)];
  const data = {};
  for (const name of names) {
    let query = db.collection(name);
    if (name === 'attendance' || name === 'dwmActivities') query = query.where('date', 'in', recentDays);
    const snap = await query.get();
    data[name] = snap.docs.map((doc) => {
      const rec = plain(doc.data());
      rec.id = doc.id;
      delete rec._syncFailed;
      return rec;
    });
  }
  return data;
}

// RFC 2047 says one encoded chunk should stay short (<= 75 characters), so
// a long subject with ₹ / emoji is sent as several chunks, never splitting
// a character.
function encodeSubject(subject) {
  if (/^[\x00-\x7F]*$/.test(subject)) return subject;
  const chunks = [];
  let cur = '';
  for (const ch of Array.from(subject)) {
    if (Buffer.byteLength(cur + ch, 'utf-8') > 42) { chunks.push(cur); cur = ''; }
    cur += ch;
  }
  if (cur) chunks.push(cur);
  return chunks.map((c) => '=?UTF-8?B?' + Buffer.from(c, 'utf-8').toString('base64') + '?=').join('\r\n ');
}

function buildMime(to, subject, html, text) {
  const boundary = 'briefing_' + Date.now().toString(36);
  const b64 = (s) => Buffer.from(s, 'utf-8').toString('base64').replace(/(.{76})/g, '$1\r\n');
  return [
    'From: "' + SENDER_NAME + '" <' + SENDER + '>',
    'To: ' + to,
    ...(function () {
      const cc = CC.filter((x) => x.toLowerCase() !== String(to).toLowerCase());
      return cc.length ? ['Cc: ' + cc.join(', ')] : [];
    }()),
    'Subject: ' + encodeSubject(subject),
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    b64(text),
    '--' + boundary,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    b64(html),
    '--' + boundary + '--',
    ''
  ].join('\r\n');
}

async function sendOne(token, to, mail) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: base64UrlEncode(buildMime(to, mail.subject, mail.html, mail.text)) })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error('Gmail refused the email to ' + to + ' (HTTP ' + res.status + '): ' + body.slice(0, 300));
  }
}

export async function runDailyBriefing() {
  const app = getApps().length ? getApps()[0] : initializeApp();
  const db = getFirestore(app);
  const isDemo = projectId() !== LIVE_PROJECT;

  const st = createStore();
  const names = st.collectionsNeeded();
  const data = await loadCollections(db, names);
  const recipients = pickRecipients(data.employees);
  EXTRA_TO.forEach((email, i) => {
    if (recipients.some((r) => String(r.email).trim().toLowerCase() === email.toLowerCase())) return;
    recipients.push({ employeeId: 'extra-' + (i + 1), fullName: '', email: email, briefingView: 'director', role: 'admin' });
  });
  if (!recipients.length) {
    console.log('[briefing-email] Nobody is ticked "Morning Briefing email" on the Employees page - nothing sent.');
    return { sent: 0, failed: 0 };
  }
  st.loadData(data);

  const token = await getImpersonatedAccessToken(SENDER);
  let sent = 0, failed = 0;
  for (const person of recipients) {
    try {
      const briefing = st.briefingFor(person, 'All');
      const mail = renderEmail(briefing, { view: viewFor(person), name: person.fullName, isDemo, companyLabel: 'All Companies' });
      await sendOne(token, String(person.email).trim(), mail);
      sent++;
      console.log('[briefing-email] sent to ' + person.employeeId);
    } catch (err) {
      failed++;
      console.error('[briefing-email] FAILED for ' + person.employeeId + ': ' + (err && err.message ? err.message : err));
    }
  }
  console.log('[briefing-email] done: ' + sent + ' sent, ' + failed + ' failed, project ' + projectId());
  if (failed && !sent) throw new Error('Morning Briefing email failed for everyone - see the log lines above.');
  return { sent, failed };
}

export const dailyBriefingEmail = onSchedule(
  {
    schedule: '30 10 * * 1-6',
    timeZone: 'Asia/Kolkata',
    secrets: ['GMAIL_SERVICE_ACCOUNT_KEY'],
    memory: '1GiB',
    timeoutSeconds: 300,
    retryCount: 0
  },
  async () => { await runDailyBriefing(); }
);
