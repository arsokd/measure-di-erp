# Security & Code Audit — K-30 ERP (Measure DI)

## ROUND 2 — 2026-12-17 (before full-team daily use)
Mode: review only. Nothing on the live app or live data was changed. Rules
were tested on a LOCAL emulator copy (`fde/tools/rules.test.js`).
Severity: S1 critical / S2 major / S3 minor / S4 cosmetic.

### Rules test result: 13 PASS, 6 FAIL
PASS: logged-out visitor blocked; unknown collection blocked (even admin);
staff can't create a record in someone else's name, edit/delete a
colleague's lead, delete own lead, read a colleague's payroll, edit Master
Data or Knowledge Centre content, alter audit history, touch a colleague's
login session or user record; staff CAN create own lead and tick own
induction item.

### Findings
1. **S1 — Any staff member can make themselves Super Admin.** The
   `users/{uid}` rule lets a person write their OWN user record with no
   limit on which fields, and the app itself (`auth-guard.js` "self-heal")
   copies `userRole`, `employeeId` and the approval flags from the
   browser's own storage into that record. Anyone who opens the browser's
   developer tools on a laptop can set themselves to `super_admin`,
   Director, Finance Head, or take another employee's ID. Proven on the
   emulator: self-promote → delete a colleague's lead → read their payroll
   all ALLOWED. Worse: the password-reset Cloud Function trusts that same
   record, so a self-promoted user could reset the Director's password
   (account takeover). Not exploited as far as we know (needs deliberate
   tampering), but must be closed before wider use.
   **Fix plan:** rules allow a self-write only when role / flags /
   employeeId stay the same as the admin-written employee record (or are
   unchanged); role changes only by Admin. Then retest + demo + OK + live
   rules deploy (Cloud Shell).
2. **S2 — Every signed-in user can read every employee's PAN and bank
   account number** (`employees` read = any signed-in user; the screen
   hides them, the database does not). DPDP concern. Fix: move PAN/bank/
   salary fields into an admin-only collection (needs care: several pages
   read employees).
3. **S2 — Approvals are enforced only on screen.** A staff member can
   change the status of their OWN quotation/order/invoice to "Approved"
   directly in the database (e.g. skip the >15% discount approval). Proven
   on the emulator. Fix: rules check that only approvers may set approval
   statuses/fields.
4. **S2 — Credit notes / write-offs (AR adjustments) don't reach other
   devices.** `arAdjustments` is saved to the database but is missing from
   the live-sync list, so another person's screen never pulls it: the
   amount a customer owes can differ by device. Fix: add to
   `initRealtimeSyncAll` (one line) + test.
5. **S2 — PG/BG Receivables tab shows 5 made-up sample records on the
   live app** (e.g. "Adani Finance") and "Release" is saved only on that
   one device (`saveCollection`, local only). Breaks the "never seed fake
   records when the database is on" rule. Fix: no samples when online;
   save with `saveRecord` + sync.
6. **S3 — `/api/sheet-sync` accepts posts from anyone** (no login check)
   and forwards them to the Google Sheet webhook if one is configured.
   Fix: require the login token like the other functions.
7. **S3 — Telegram webhook** checks the sender's Telegram user ID but not
   Telegram's secret header. Fix: set a secret token on setWebhook and
   check it.
8. **S3 — Known issues in add-on packages**: website build has 7
   (1 critical `websocket-driver`, 2 high `ws` / `dompurify`, 4 moderate);
   Cloud Functions 1 high (`websocket-driver`). Mostly server-side denial-
   of-service bugs in helper libraries, not the pages users open. Fix:
   `npm audit fix` (safe kind) + rebuild + full test run.
9. **Design note (unchanged from Round 1):** all sales records are
   readable by every signed-in employee; file attachments likewise. The
   Leads list hides others' leads on screen (owner rule 2026-12-11) but
   the database does not. Confirm this is acceptable.

### Pass
- **Secrets:** full git history scanned for private keys, API keys
  (OpenAI/Brevo/Telegram/GitHub/AWS patterns), `.env`, service-account
  JSON, `.pem` — none found.
- **Rules vs code:** every collection the code reads/writes has its own
  rule; deny-by-default catch-all works.
- **Cloud Functions:** 6 of 8 verify the login token; password reset and
  legacy-password cleanup also require Admin (but see finding 1).
Date: 2026-11-22 | Mode: TEST ONLY (no live writes/edits/deletes performed)

## Secrets (Pass)
- No real API keys, passwords, or private keys found committed in git history.
- The Gmail sending credential is stored **encrypted** (AES-256-GCM) in the repo (`gmail-credentials.encrypted.json`) — this is safe, it is meaningless without the small decryption key, which lives only in Netlify's environment variables, never in GitHub.
- The unencrypted version of that file is in `.gitignore` and was never committed.
- The Firebase web `apiKey` visible in `js/firebase-init.js` is not a secret by design (Google's own docs confirm this) — real protection comes from the security rules, which were checked below.

## Firestore Security Rules (Pass, with one design note)
- Every collection used by the app has its own explicit rule; the catch-all at the bottom denies everything not explicitly listed (fail-closed), confirmed correct on the emulator.
- Tested directly on the Firebase Emulator (not the live project) with 13 real scenarios: owner-can-edit-own-record, stranger-cannot-edit-another's-record, assignee-can-edit, nobody-but-admin-can-delete, salary/payroll is private to its own owner, Master Data is admin-only, a staff member cannot impersonate another employee's ID when creating a record, and an unknown/mistyped collection is blocked for everyone including Admin. **All 13 passed.**
- **Design note (not a bug):** Leads, Quotations, Orders, Invoices, Payments and similar day-to-day records are readable by *any* signed-in employee, not just their owner/manager — this is clearly a deliberate, documented decision in the rules file ("Governs UPDATE only... by explicit decision"), not an accident. Worth re-confirming with the business that full visibility across the sales team is still wanted, since it means a junior telecaller can see every other salesperson's leads and quotation values.

## Firebase Storage Rules (Pass)
- Tested on the emulator: signed-in users can upload/download attachments; logged-out visitors are blocked from both. Matches the same "any signed-in employee" model as Firestore, consistently and intentionally.

## Authentication (Pass)
- No public self-sign-up exists anywhere in the app — only an Admin (via "My Team → Create Login") can create a new login. `login.html` only signs people in.
- Page-level role gates were spot-checked (e.g. `employees.html`) and confirmed to actually redirect unauthorized roles away (not just hide a menu button) — verified live in a browser, not just by reading the code.

## Data Privacy (DPDP Act, India) — 2 findings
1. **PAN number is shown in full, unmasked**, on the Employee "Digital File" view (`js/employees.js`, the `dos-pan` field), while the bank account number right next to it on the same screen IS correctly masked to its last 4 digits. This page is already restricted to Admin/Super Admin roles only, so the exposure is limited to trusted HR staff — but it's an inconsistency worth fixing, since PAN is sensitive personal data under India's DPDP Act. *(Severity: S4 — cosmetic/consistency, low real risk since only admins can see it.)*
2. **No privacy notice or consent page exists** anywhere in the app for the personal data it collects (PAN, bank details, salary, mobile numbers). Not a bug, but a compliance gap worth closing with the client's CA/lawyer before any new employee or customer data is loaded. *(Severity: S4 — compliance paperwork, not a functional defect.)*

## Code Health
- ~~`npm audit`: 19 known issues in open-source packages used by the project...~~ **FIXED (2026-11-22):** ran `npm audit fix` (the safe, non-breaking kind — it only tightens version ranges already allowed by the project's own `package.json`, nothing was force-upgraded). This cleared 17 of the 19 issues, including all the "high"/"critical" ones in Vite. Confirmed the site still builds correctly and the full 70-test suite still passes afterward. The remaining 2 (both "moderate", in the `express`/`qs` packages used only by the local developer tool, not the live site) need a bigger version jump that could change behavior — left alone deliberately rather than risk breaking something for a low-urgency, dev-only issue.
- No passwords, PAN numbers, or other personal data are printed to the browser console anywhere in the app.

## GST / Finance correctness — 2 findings, both FIXED (2026-11-22)
- ~~Invoices correctly split tax into CGST+SGST (same state) vs IGST (different state) — but which one applies is a manual tick-box the staff member sets by hand, not calculated automatically from the client's registered state.~~ **FIXED:** the Inter-State tick-box on Invoices now auto-sets itself from the Customer GSTIN's own state code (first 2 digits) vs. the billing company's GSTIN, the moment the GSTIN field is filled in (typed, or carried over from a Quotation/PO) or the billing company is changed. It still shows as an ordinary, editable tick-box — a person can override it by hand for a genuine edge case — but the forgetting-to-tick-it mistake is now closed for the normal case. Verified directly: same-state GSTIN leaves it unticked, different-state GSTIN auto-ticks it, and a manual override afterwards still sticks.
- ~~No format check exists on GSTIN numbers entered for a client.~~ **FIXED:** a shared GSTIN-format check (the standard 15-character pattern) now blocks saving, with a clear message, wherever a GSTIN is typed in — Master Data's Client and Company records, and the Invoice form's own Customer GSTIN field. A blank GSTIN (for an unregistered small customer) is still allowed, unchanged. Verified directly: a garbage GSTIN is rejected with the message shown to the user, a valid one saves normally, and a blank one still saves fine.
