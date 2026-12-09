# PROGRESS.md

Living status log for this project. **Read this at the start of every
session** (see `CLAUDE.md`), and **update it** — add a dated entry, or
edit a section below — whenever you finish something, discover something
important, or leave something mid-flight. This is the one thing that
carries forward between sessions; nothing else does.

Owner is non-technical. Keep entries in plain language, not just commit
hashes.

---

## Done

### Production bug: SERVICE_ACCOUNT_KEY secret corrupted since Dec 7
Discovered 2026-12-09 while doing the real send test for Gmail-native-
sending. `SERVICE_ACCOUNT_KEY` (Firebase Functions secret,
`measure-di-erp-e79e9` project) had only ONE version, created
12/7/26, and its entire value was a single stray `{` character —
broken since creation, not something this session caused. This secret
is read by `functions/send-gmail.js`, `functions/get-gmail-thread.js`,
`functions/reset-password.js`, `functions/change-own-password.js`,
`functions/cleanup-legacy-passwords.js`, `functions/send-email.js`
(Brevo), and `functions/telegram-webhook.js` — so password reset,
Telegram bot, and Brevo-fallback email sending may have been silently
broken this whole time too. Matches `PROGRESS.md`'s own earlier note
that the full live click-through test was never actually confirmed
done. **FIXED (2026-12-09)**: that service account already had the max 10
keys allowed, so deleted the oldest (Aug 8, 2026) to make room,
generated a fresh key, uploaded it as `SERVICE_ACCOUNT_KEY` version 2
via Secret Manager's file-upload button (verified valid JSON via Cloud
Shell: `type: service_account`, `client_email:
firebase-adminsdk-fbsvc@measure-di-erp-e79e9...`), then redeployed ALL
8 functions (`firebase deploy --only functions`) so every function
picks up the corrected secret, not just the two Gmail ones. All 8
deployed successfully: changeOwnPassword, cleanupLegacyPasswords,
getGmailThread, resetPassword, sendEmail, sendGmail, sheetSync,
telegramWebhook.
**Still needed**: a real test of password reset / change password /
Telegram bot to confirm this fix actually restored them (we only
directly confirmed the fix via the quotation-send-email flow) — worth
doing before telling the team everything's fine on Firebase.

### Trilingual in-app User Guide
Comprehensive, English/Tamil/Hindi, screenshot-rich, covers all ~30 app
screens plus both dashboards and Data Center (`user-guide.html` +
`js/user-guide.js`). **Standing commitment**: keep this in sync with
future app changes — don't wait to be asked.

### Production bug: localStorage quota exhaustion
Real bug, reported by the owner via screenshots: some employees' Chrome
(long-lived profiles, never cleared) filled up the browser's local
scratchpad, and several unguarded `localStorage.setItem` calls then threw
*uncaught*, silently breaking login/session-sync for that one
browser. Fixed across `login.html`, `auth-guard.js`, `js/seed-data.js`
(all writes now wrapped in try/catch). Added an in-memory cache layer in
`js/store.js` (`getCollection`/`saveCollection`) so fresh Firestore data
stays usable even when the local write itself fails.

### Production bug: stale/₹0 numbers on page load
Separate, deeper bug: most pages compute their headline numbers
synchronously at load, before Firestore's real-time listeners have
delivered anything — nothing previously re-rendered once real data
arrived. Fixed generically: `window.RevOpsStore.onAnySync` (`js/store.js`,
inside `subscribeRealtimeSync`), a debounced hook a page points at its own
render function. Wired into Dashboard, Leads, Roadmap Dashboard.
**Other pages share this same architectural gap and have not been
wired up** — extend the same way if a similar "stuck empty/stale" report
comes in elsewhere.

### Storage janitor (prevents the quota bug recurring)
`RevOpsStore.runStorageJanitor()`, run once per page load right before
Firestore listeners start (`js/seed-data.js`). If local storage is
getting full: trims `auditLogs` first, then clears any other
collection's local copy that has nothing of its own still waiting to
sync (never touches auth/session keys or anything with real unsynced
work). Cleared data refetches itself fresh via the listeners that start
right after.

### Smaller fixes
- Master Data page's misleading "Master Data Admin" notice corrected to
  say Super Admin/Admin (the actual rule).
- AMC Quotations: editing an existing quote no longer resets its status
  back to "Approved" (was overwriting a real approval state on every
  edit).
- Payroll Period dropdown: was 4 hardcoded options, now generates the
  real last-12-calendar-months.
- Roadmap Dashboard menu link: confirmed it already existed (under the
  "Performance" dropdown) — no fix needed, was a documentation gap in an
  earlier version of the user guide, now corrected there.

### Multi-company: Measure DI vs. Aditya Technologies
Employees now carry their own `companyId` (Employees page) — defaults to
Measure DI for everyone who existed before this. A Company filter (All
Companies / Measure DI / Aditya), shared across pages, is live on:
**Executive Dashboard, Roadmap Dashboard (14-Point Review), Productivity
Dashboard, K-30 Rollup, Commitments, Training Log, KRA Targets,
Reviews.**

**Deliberately not filtered, with reasons** (don't "fix" these without
re-reading why first):
- **DWM, My Scorecard** — single-employee views switched via their own
  picker, not team aggregates; a Company filter would only narrow that
  picker, not change any shown number.
- **AOP Targets** — the targets themselves are ONE blended number per
  financial year, not split per company. Filtering only the "actual"
  side against an unsplit target would show a misleading percentage.
  Needs a decision first: should targets themselves be split per company?

**Still to do**: the owner needs to go into the Employees page and
reassign whichever staff actually belong to Aditya (everyone currently
defaults to Measure DI).

### Firebase migration — Hosting + Functions
All 8 server-side jobs (password reset, Brevo email, Gmail send/read,
Google Sheet mirror, Telegram bot) converted to Firebase Cloud Functions
v2, deployed and live. Hosting deployed to a proper named site:
`https://measure-di-k30-erp.web.app` (not the raw `measure-di-erp-e79e9`
project-id address). Node runtime bumped to 22 (20 was decommissioned by
Google).

**Secrets status** (`firebase functions:secrets:set ... --project
measure-di-erp-e79e9`):
| Secret | Status |
|---|---|
| `SERVICE_ACCOUNT_KEY` | ✅ real value set |
| `BREVO_API_KEY` | ✅ real value set (fresh key generated in Brevo, not copied from Netlify — Netlify had it masked) |
| `BREVO_SENDER_EMAIL` | ✅ real value set |
| `GOOGLE_SHEET_WEBHOOK_URL` | ✅ real value set |
| `GMAIL_CREDENTIALS_KEY` | ⚠️ placeholder (`not-configured-yet`) — see below |
| `TELEGRAM_BOT_TOKEN` | ⚠️ placeholder — deferred, owner said "later" |
| `TELEGRAM_ALLOWED_USER_IDS` | ⚠️ placeholder — same |

Placeholders exist only so `firebase deploy` doesn't fail outright
(these 3 functions declare the secrets in code and deploy would error if
the secret didn't exist at all) — the features themselves don't work
yet with placeholder values.

**Gmail-native-sending — blocked, next steps when resumed**: the owner's
client requires outbound mail to go through real Gmail (Google
Workspace), not just Brevo. `js/_shared/gmail-client.js`'s code already
falls back to Brevo automatically on failure, so email sending itself
works fine right now — this is specifically about the "send as my own
real Gmail" feature.
- Confirmed `measuredi.com`'s MX record really does point to
  `SMTP.GOOGLE.COM` — it genuinely is on Google Workspace (Hostinger is
  only the domain/DNS registrar, not the mail host).
- Found the authorized service account in Google Workspace Admin →
  Security → API Controls → Domain-wide Delegation: name starts
  `erp-mail-sender@measure-di-e...` (truncated in the UI), Client ID
  `101281830344607303520`, scopes `gmail.send` + `gmail.readonly` (exact
  match for what the code needs).
- **It is NOT in the `measure-di-erp-e79e9` Google Cloud project** (that
  project's Service Accounts list was checked directly — only 3 unrelated
  accounts there). It lives in some *other* Google Cloud project not yet
  identified.
- **RESOLVED (2026-12-09)**: full email found via Workspace Admin →
  Security → API Controls → Domain-wide Delegation (had to sign in as
  `info@measuredi.com` — this is the account with actual Super Admin
  rights; neither `ars.okd@gmail.com` nor `measuredichennai@gmail.com`
  has it, despite the latter owning the Firebase/Cloud side of things).
  Full email: **`erp-mail-sender@measure-di-erp-mail.iam.gserviceaccount.com`**
  → so the Google Cloud **project ID is `measure-di-erp-mail`** — a
  project not visible to `measuredichennai@gmail.com` (checked all 6 of
  its projects, all empty of this account), so it's presumably under
  `info@measuredi.com`'s own Google Cloud access instead.
- **DEAD END on the original account**: tried all 3 known Google accounts
  (`ars.okd@gmail.com`, `measuredichennai@gmail.com`, `info@measuredi.com`)
  against the `measure-di-erp-mail` project directly — all 3 get "You need
  additional access," meaning none of them administers it. It's owned by
  some unidentified 4th account/party. Abandoned rather than chased further.
- **NEW PATH TAKEN instead (2026-12-09), fully working**: created a brand
  new service account **`erp-gmail-sender@measure-di-erp-e79e9.iam.gserviceaccount.com`**
  (Unique ID / OAuth Client ID `105488182021142025564`) directly inside
  the real, owner-controlled `measure-di-erp-e79e9` project (via
  `measuredichennai@gmail.com`). Downloaded its JSON key. Registered it for
  domain-wide delegation in Workspace Admin (signed in as `info@measuredi.com`
  — confirmed this is the actual Super Admin account; neither
  `ars.okd@gmail.com` nor `measuredichennai@gmail.com` has Workspace Super
  Admin rights) with the same two scopes the old orphaned account had:
  `gmail.send` + `gmail.readonly`. Confirmed live in the Domain-wide
  Delegation table.
- **DONE (2026-12-09)**: created the brand-new `GMAIL_SERVICE_ACCOUNT_KEY`
  secret in Secret Manager (`measure-di-erp-e79e9` project) — it didn't
  exist before, only the old placeholder `GMAIL_CREDENTIALS_KEY` did —
  and uploaded the new service account's JSON key as its value.
- **DONE (2026-12-09)**: found the Cloud Functions' `secrets: [...]`
  arrays in `functions/send-gmail.js` and `functions/get-gmail-thread.js`
  only listed `SERVICE_ACCOUNT_KEY` + `GMAIL_CREDENTIALS_KEY` — missing
  `GMAIL_SERVICE_ACCOUNT_KEY` entirely, so `gmail-client.js`'s fallback
  check for it would never have actually received a value at runtime.
  Added it to both, committed, pushed to `main` (commit `e9056bc`).
- **DONE (2026-12-09)**: deployed both functions via Google Cloud Shell
  (owner had no local `firebase` CLI set up, so used the free in-browser
  terminal at console.cloud.google.com instead — cloned the repo there,
  `npm install` in `functions/`, `firebase login --no-localhost`, then
  `firebase deploy --only functions:sendGmail,functions:getGmailThread
  --project measure-di-erp-e79e9`). **Deploy succeeded** — Firebase
  automatically granted the Cloud Functions runtime service account
  (`805261041805-compute@developer.gserviceaccount.com`) the
  `secretmanager.secretAccessor` role on the new secret, no manual IAM
  step needed. Function URLs confirmed live:
  - `https://sendgmail-7mwepjrtxa-uc.a.run.app`
  - `https://getgmailthread-7mwepjrtxa-uc.a.run.app`
- **Next step (not yet done)**: a real end-to-end send test through the
  actual app UI — confirm an email genuinely goes out via real Gmail
  (not the Brevo fallback) using the new service account. Then this
  whole Gmail-native-sending item can move to "Done" above.
- The old, inaccessible `erp-mail-sender@measure-di-erp-mail` entry in
  Domain-wide Delegation can stay (harmless, unused) or be removed later
  once the send test confirms the new path works — don't remove it yet.
- Full investigation trail (which accounts were tried, why the original
  service account's project is unreachable) is preserved above in case
  the owner wants to revisit finding that 4th/unknown account later.
- **Simpler path than originally planned**: don't bother re-encrypting a
  new blob for `GMAIL_CREDENTIALS_KEY` — `gmail-client.js` already has a
  plain fallback: set `GMAIL_SERVICE_ACCOUNT_KEY` (not
  `GMAIL_CREDENTIALS_KEY`) to the full raw downloaded JSON directly, no
  encryption step needed at all.
- This was paused mid-session (owner said "head is swinging") after
  several rounds of hunting across Hostinger/Google Admin/Google Cloud
  Console tabs — pick it up gently, one step at a time, same as the rest
  of this migration.

**Telegram bot — deferred, next steps when resumed**: don't regenerate
the bot's token from BotFather (would immediately break the bot on
Netlify too, since a Telegram bot only has one valid token at a time).
Instead, look up the *original* token in the owner's own Telegram chat
history with `@BotFather` (it's shown in full, in plain text, in the
message from when the bot was first created — that chat history never
expires). Once found, set it the same safe way as the other secrets
(Notepad → save as file → `--data-file`), then — only once genuinely
ready to cut over, not before — point the bot's webhook at the new
Firebase address.

**Not yet done**:
- Full live click-through test of the new Firebase address as the real
  admin user (login, Dashboard numbers, password reset, send an email,
  browse a few pages) — this was asked for twice but never explicitly
  confirmed as completed before other work took priority. Worth
  double-checking before telling the wider team to switch.
- A real custom domain on Firebase Hosting (optional, nice-to-have).
- Retiring Netlify (intentionally last, no rush).

---

## ⚠️ Deploy status — read this before assuming anything is live

- **`demo` branch / demo Netlify site**: fully up to date through the
  Company filter rollout (commit `25cc068`) — auto-deploys within
  minutes of every push, always current.
- **`main` branch (GitHub)**: fully up to date through `25cc068` too —
  every commit described above is pushed.
- **Production Netlify site** (`measuredi-k30-erp.netlify.app`, manual
  publish only): the owner last manually published after the
  **storage-janitor fix** (commit `09771f8`). Everything after that —
  the Firebase Node-runtime fix, the Firebase hosting rename, and the
  **entire multi-company Company filter rollout** — is on GitHub/demo
  but has **not yet been manually published to production**. Remind the
  owner this is still pending next time this comes up.

---

## Pending / parked (lower priority, not recently re-raised)

- "Prep tomorrow's client dry-run (Lead→Quote→Order→Invoice)" — from an
  earlier phase of this engagement, unclear if still relevant; ask
  before acting on it.
- FY2026-27 bulk data backfill, Stage B/C (Stage A/templates done).

---

## How to add an entry

Append a short dated note under **Done** (move it up from Pending if
relevant) when you finish something real. Keep the "Deploy status"
section above accurate — it's the thing most likely to cause a mistake
if it drifts out of date.
