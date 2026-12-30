# CLAUDE.md

Read this first, every session, before touching anything in this repo.

## Start-of-chat and end-of-chat routine (owner's standing request, 2026-12-10)

- **Start**: `.claude/hooks/session-start.sh` runs automatically at every
  session start, resume and `/clear`, and feeds `PROGRESS.md` into your
  context. Read it, then open your first reply with 2-3 plain-language
  lines on where things stand and the next step.
- **End**: whenever the owner signals the chat is ending ("done", "bye",
  "going to bed", "closing", or mentions `/clear`), **ask before
  anything else**: "Shall I update PROGRESS.md and CLAUDE.md first?" —
  or point them to **`/wrapup`** (`.claude/commands/wrapup.md`), which
  does the update + commit + push and then confirms it's safe to clear.
  `/clear` itself runs instantly and you never see it coming, so this
  reminder has to happen *before* they type it.
- **Keep the hook's output short** (well under 2KB). Hook output longer
  than that is cut down to a 2KB preview, so don't make it paste whole
  files — it points you at PROGRESS.md and you Read it yourself.
- **In this chat-based routine, "update both md files" means**: dated,
  plain-language status in PROGRESS.md; only durable lessons/rules in
  CLAUDE.md; commit + push to `main` (docs-only — no Netlify deploy or
  `demo` cherry-pick needed).

## What this is

**K-30 ERP / Measure DI RevOps** — a production ERP + Revenue Operations
app, real data, used daily by the real team at **Measure DI** (and a
second, related legal entity, **Aditya Technologies** — see "Multi-company"
below). The owner, **the user you're talking to**, is a non-technical
business consultant, not a developer. Explain things in plain language,
confirm before anything risky, and never assume they'll independently catch
a subtle regression — they're relying on you to have actually checked.

Three more files complete this picture — read them in this order before
starting non-trivial work:
1. **`PROGRESS.md`** — current status: what's done, what's mid-flight, what's
   explicitly pending, and why. **Update it whenever you finish or discover
   something worth the next session knowing** — this is the one piece of
   continuity across sessions, since each new chat starts with no memory of
   prior ones.
2. **`HANDOFF.md`** — the architecture deep-dive: data layer, auth, where
   things live, the recurring bug pattern, rollback steps, security lessons
   already learned the hard way. Still accurate as of this writing.
3. **`FIREBASE_MIGRATION_CHECKLIST.md`** — the Netlify→Firebase migration
   plan and current step-by-step status (see "Hosting" below for where that
   stands right now).

## Hosting — Firebase is live production, Netlify only for the demo copy

> **UPDATE 2026-12-10 (owner): the team uses the FIREBASE address
> (`https://measure-di-k30-erp.web.app`) as the real app — Netlify
> production is no longer used.** Since 2026-12-10 Firebase Hosting
> **AUTO-DEPLOYS**: every push to `main` (except docs-only: `*.md`,
> `.claude/**`) runs `.github/workflows/firebase-deploy.yml`, which builds
> and runs `firebase deploy --only hosting` (~3 min), signing in keylessly
> via Workload Identity Federation (pool `github`, provider `github-repo`,
> SA `github-deployer@measure-di-erp-e79e9`, only `arsokd/measure-di-erp`
> `refs/heads/main` accepted; created by `scripts/setup-github-deploy.sh`).
> Cloud Functions are NOT auto-deployed — those still need a manual
> `firebase deploy --only functions` from Cloud Shell. Check a run with
> `gh api repos/arsokd/measure-di-erp/actions/runs?head_sha=<sha>`, then
> `curl https://measure-di-k30-erp.web.app/...` (host allowed here).
> First run after setup failed "Failed to authenticate" (IAM propagation);
> a re-run passed — if it recurs, re-run once before debugging.
> **Consequence: pushing to `main` = live for the team immediately.** New
> routine (owner-agreed): put changes on `demo` first, owner checks the
> Netlify demo site, push to `main` only after their OK. The separate
> CI workflow (`ci.yml`) is GREEN since 2026-12-10 (keep it that way:
> run the suite on the claude/ branch before asking for the OK); it does
> NOT gate the deploy.
> The notes below about Netlify being production are historical.

- **Netlify old production (RETIRED from use, 2026-12-10)**: `main` →
  `https://measuredi-k30-erp.netlify.app`, auto-publish locked, frozen
  at an old commit. The team no longer uses it - don't remind the owner
  to "Trigger deploy" any more; teardown only on their explicit yes.
- **Netlify (safe testing copy)**: `demo` branch →
  `https://measuredi-k30-erp-demo.netlify.app`, **auto-deploys** within
  ~1-2 minutes of a push — this is the staging environment HANDOFF.md says
  doesn't exist yet; it does now. Uses its own, entirely separate Firebase
  project (`measure-di-erp-demo` — see `js/firebase-init.js` on the `demo`
  branch, deliberately different from `main`'s) so demo data/testing can
  never touch real production data.
- **Firebase (LIVE production)**: `https://measure-di-k30-erp.web.app`,
  real Firestore project `measure-di-erp-e79e9`. Hosting auto-deploys
  from `main` (see the update above); Functions are manual. See
  `PROGRESS.md` for which secrets/features are fully verified (Gmail send
  and admin password reset still need a real-user test).

## Tests and the privacy plugin (learned 2026-12-10)

- `scripts/regression-test.js` stubs the Firebase SDK (`/firebasejs/`)
  for every test page, so tests run in the app's offline/local mode and
  never touch live Firestore (they used to - refused by rules, but 15s
  stalls made them flaky). `REAL_FIREBASE=1` opts out. `ONLY="a|b"`
  runs only tests whose name contains a or b (also a CI "Run workflow"
  input). Add a test for every new feature - CI must stay green.
- `getCollection()` returns the live cached objects (`_memCache`): in a
  test, copy values (`Object.assign({}, rec)`) before mutating further,
  and clear `_memCache[col]` too if you remove a localStorage key.
- The `cc-plugin-privacy` plugin refuses ANY Bash command that names
  `regression-test.js`, `PROGRESS.md` or other files holding real
  email addresses (or scripts that write them). Use Read/Edit/Grep on
  those files, reproduce bugs with your own scratchpad Playwright
  scripts (generic test emails only), and run the real suite on GitHub
  by pushing to the `claude/` branch (CI runs on every branch).

**Standard workflow for a change (since 2026-12-10)**: commit locally,
cherry-pick to `demo` and push it there first, verify live on the demo
site, get the owner's OK, *then* push to `main` — which auto-publishes
the real Firebase app. Don't push code to `main` before that OK.

## Build step (corrects an outdated note in HANDOFF.md)

There **is** a real build step now: `npm run build` runs `vite build` +
`copy-assets.js`, bundling every page into `dist/`. Netlify's own build
command (`netlify.toml`) already runs this; when testing a Firebase deploy
locally/with the owner, `npm run build` must be run manually first. Don't
trust HANDOFF.md's "no build step, static files served directly" line —
that's stale.

## Google account roles (hard-won 2026-12-09 — don't re-derive this)

Three Google accounts are in play, with genuinely different, non-
overlapping access. Mixing these up wastes a lot of time:

- **`info@measuredi.com`** — the real **Google Workspace Super Admin**
  for the `measuredi.com` domain. This is the ONLY account that can open
  Workspace Admin (`admin.google.com`) → Security → API Controls →
  Domain-wide Delegation. Neither of the other two accounts below has
  this access at all (confirmed: both get a plain 403).
- **`measuredichennai@gmail.com`** — owns and fully controls the
  **Firebase/Google Cloud side**: the `measure-di-erp-e79e9` project
  (real production Firestore/Functions/Hosting) and `measure-di-erp-
  demo` (the demo site's separate project), plus has its own Cloud
  **organization** (`measuredichennai-org` — note there are confusingly
  TWO different orgs with this exact same display name, different IDs;
  the project-picker "ALL" tab is needed to tell them apart, "RECENT"
  isn't enough). Use this account for anything in Cloud Console/Secret
  Manager/Cloud Shell for `measure-di-erp-e79e9`.
- **`ars.okd@gmail.com`** — the developer's own account. Owns the
  GitHub repo (`arsokd/measure-di-erp`) and has day-to-day admin login
  access to the K-30 ERP app itself, but is just a personal Gmail
  account with no special Workspace or Cloud Console access of its own.
  **Important implication**: this is also the account the app logs
  Firebase-Auth sessions in as by default ("Developer (ars.okd)") — so
  testing the real-Gmail-send feature while logged in as this user will
  ALWAYS fail (domain-wide delegation can only impersonate real
  `@measuredi.com` mailboxes). To test it, do a **real login** (login
  page, email + password) as a real `@measuredi.com` employee — or,
  simplest, have that employee run the test from their own login.
  **Do NOT use the app's "Switch Session User" feature for this** (an
  earlier version of this file said to — that was wrong, corrected
  2026-12-10): see "Switch Session User is display-only" below.

## "Switch Session User" is display-only (found 2026-12-10)

`switchActiveUserSession()` in `auth-guard.js` only rewrites
`employeeId` / `userName` / `userEmail` / `userRole` in localStorage
and reloads — it never signs in to Firebase Auth again. Every Cloud
Function / Netlify function that acts "as the user" (e.g.
`send-gmail.js` picks the mailbox from `decodedToken.email`) reads the
**verified Firebase Auth ID token**, so it still sees the real login
(`ars.okd@gmail.com`), whatever the switcher shows. That's correct
security, not a bug. Use the switcher only for checking what a page
*looks like* to another role/employee; anything server-side needs a
real login as that person. Also remember the app enforces **one
active session per person** (`activeSessions/{uid}` in Firestore,
shared by Netlify `main` and Firebase since they use the same
project): logging in as a real employee anywhere signs *their* own
session out.

## Who sees which leads (owner decision 2026-12-11)

Leads list visibility (`canViewAllTeamLeads()` in `js/leads.js`):
Super Admin role OR Director flag OR the per-person "Can View All
Leads" tick → every lead; everyone else → own + assigned only. Super
Admins (owner-confirmed 2026-12-27): Developer, Director Ravichandran,
Murugan, Anitha, Subhashini, Dipa - check with the owner before making
anyone else Super Admin, since it now also
means "sees all leads". If the owner says "leads are missing", check
this rule and the shared Company/FY filters before suspecting data loss.
Visibility has TWO layers: what the page shows (`canViewAllTeamLeads`)
and what the device DOWNLOADS (`subscribeRealtimeSync` in js/store.js:
role Staff = own + handed-over only, unless `seesAllLeads` = tick or
Director). A new visibility rule must change both (found 2026-12-30,
Murugan: tick on, still only own leads).
Other sales pages (Quotations, Orders...) only restrict role "staff".

## Revenue = Orders + AMC Orders (owner decision 2026-12-11)

- AMC revenue counts EVERYWHERE revenue is added up. Any page that sums
  booked revenue must read `RevOpsStore.getRevenueOrders()` (normal
  `orders` + `amcOrders` turned into order-shaped lines: vertical
  'Service and Parts', `serviceLine:'AMC'`, `isAmcOrder:true`, dated by
  `startDate`, value = `amount` before GST, credited to `employeeId` or
  the `bookedBy` name) - never `getCollection('orders')` alone. Those
  lines are copies: never edit/save them. Used by Executive Dashboard,
  AOP page, K-30 Rollup, My Scorecard, Monthly Plan actuals,
  `getWonOrderShareByCompany`, Roadmap Key Scorecards.
- **Revenue is recognised at ORDER, never at invoice** (owner 2026-12-25,
  Measure DI team): month = PO date (`getOrderDate`), value = `orderValue`
  before GST, only Booked/Won (`isOrderWon`) so a cancelled order drops
  out of past months too. Use `RevOpsStore.getBookedRevenueOrders(
  companyId)` + `getOrderRevenueValue(o)`. Never sum invoice `grandTotal`
  and call it revenue - invoices are only for collections/overdue/DSO/GST.
- Service & Spares is split Parts / Service / AMC via
  `RevOpsStore.getServiceLine(order)`; Parts/Service come from the Order
  form's required "Parts or Service?" (`serviceLine`, Service and Parts
  vertical only). Older orders = 'Unmarked' (shown in a yellow note).
- Lead / follow-up / service-ticket / revenue-split scorecard numbers are
  computed ONCE in `js/store.js` (`getLeadScorecardMetrics`,
  `getServiceTicketScorecardMetrics`, `getServiceRevenueSplit`, each
  taking the page's own `inPeriod(dateStr)`) and shared by the Executive
  Dashboard and the Roadmap 14-Point dashboard - add new metrics the same
  way so the two pages can't disagree. Owner rules baked in: "Order
  Received" = Won; follow-ups = lead's + its quotations'; leads with zero
  logged follow-ups are left out of the averages.
- Follow-up entries (`logFollowUp`) are dated `loggedAt`, not `timestamp`.
- Executive Dashboard period filter: when a date range exists it alone
  decides (the FY filter used to wipe the comparison period, so trend
  badges always said "New"); FY check is only the fallback.

## Sales Funnel card (owner decision 2026-12-19)

- Executive Dashboard has ONE "Sales Funnel" card, tabs Open Pipeline /
  Conversion (replaced two funnels that disagreed). All its numbers come
  from `RevOpsStore.getSalesFunnelMetrics(leads, {orders, quotations})`;
  never re-compute funnel numbers in the page. Open pipeline = Contacted..
  Negotiation ONLY; Order Received + Won = "booked" (never pipeline
  value). Weighted forecast weights 10/30/50/80%.
- Leads carry `stageEnteredFor/stageEnteredAt/stageDates/wonDate/
  lostAtStage`, set by `_stampLeadStage` (saveRecord for 'leads'). Code
  that changes a lead's stage IN PLACE on the cached object (like
  `advanceLeadStage`, mark-lost) must call `_stampLeadStage(lead, null,
  oldStage)` itself - saveRecord can't see the old stage then. Never
  invent dates for old leads.

## Numbers, years and FY dropdowns (learned 2026-12-26)

- **A new numbered record (quote/lead/invoice...) must be created with
  `RevOpsStore.createNumberedRecord(col, rec, {numberField, prefix,
  startAt, idFor, replaceId})`** - it claims the id in a Firestore
  transaction, so two people saving at once never share or overwrite a
  number (plain `saveRecord` = `set(merge)` silently overwrote). Offline it
  saves `...-OFF-xxxx` + `numberProvisional`; `confirmProvisionalNumbers`
  fixes clashes on reconnect. Quotations use it since `3248a8c` (live).
- **Never type a year into code.** Numbers: `docNumberYear()` (calendar,
  LD/QT/REC/TKT/ADJ) / `docNumberFinancialYear()` (INV/PI). FY of a date:
  `getFinancialYear()`; today: `KFY.currentFy()` (js/fy-options.js).
- **FY dropdowns**: a page with a typed-in FY `<select>` must load
  `js/fy-options.js` (right after error-monitor.js, NOT deferred) - it adds
  new years and selects the current FY. The regression suite fails a page
  that has `value="2026-27"` options without it. Test year changes with
  Playwright `page.clock.install({time: ...})` before `goto`.
- `regression-test.js` is an ES module: use the file's own `fs`/`path`/
  `REPO_ROOT` imports, never `require` inside a test.

## Lead dates and the funnel picture (learned 2026-12-25)

- **Read a lead's created date ONLY with `RevOpsStore.getLeadDateKey(lead)`**
  ('YYYY-MM-DD' or ''; handles DD/MM, DD-MM, DD.MM, ISO, Firestore
  Timestamps). Never feed a lead date to `getFinancialYear()` to filter:
  it returns the CURRENT FY for a blank/unreadable date, which once counted
  ~240 undated leads as this year (card 206 vs funnel 448). An undated lead
  is counted in NO period and listed in the funnel's yellow note; the Leads
  page tags it "No created date" (never shows today's date for it).
- Undated leads get dates only via Master Data -> "Fix Missing Lead Dates"
  (owner rule: earliest real trace in 1 Apr-31 Oct 2026, else 01/04/2026),
  saved with `createdDateEstimated:true` + `createdDateEstimateSource` and
  shown "(est.)". Never invent dates elsewhere, never present them as real.
- Sales Funnel is ONE continuous 6-level funnel, a different colour per
  level, fixed shape (never value-proportional); Order Received + Won are
  its bottom levels marked "Booked - not part of the open pipeline" (owner
  2026-12-25). Don't go back to separate boxes.

## Morning Briefing / "AI agents" (owner decision 2026-12-23)

- Owner wanted AI agents but at ZERO running cost; agreed plan: built-in,
  rule-based `briefing.html` first (no AI, no new bill), paid Claude only
  later if the client asks for free-form questions. Users: Mr.
  Ravichandran (Director), Mr. Murugan (Sales Head), Mrs. Anitha
  (TECHNICAL HEAD), owner as developer. ONE page, 12 sections; each
  person's own sections come first (`ORDER` in js/briefing.js; "My
  sections first" dropdown). A new section = a key in `getMorningBriefing`
  + a renderer `R.<key>` + a place in every `ORDER` list + `TITLES`.
- Office start for "late" = **9:30** (owner 2026-12-23,
  `RevOpsStore.BRIEFING_OFFICE_START`). "Yesterday" = last working day
  (Mon-Sat team, so Monday = Saturday + Sunday).
- "My approvals waiting" REUSES `getApprovalSections()` (same list as the
  Approvals page) - never count approvals separately. Expense statuses are
  matched as plain strings, so it works on `main` even without
  tour-report.js.
- Every briefing number comes from `RevOpsStore.getMorningBriefing({
  companyId })` (js/store.js), which REUSES the shared helpers (revenue
  orders, AOP targets, funnel, follow-up due rules, ticket metrics,
  `getOverdueInvoices`). Add new briefing items there - a future daily
  email or AI connector must call the same function, never re-compute.
- If the owner says briefing numbers look low/odd: first ask whether past
  data (old orders/invoices) has been uploaded - on 2026-12-29 FY booked =
  this month and "Not assigned" were simply missing history, not a bug.
  Orders only count with status "Booked", a PO date and a salesperson.
- The email always also goes to the owner (`EXTRA_TO`, not an employee -
  don't add them as a fake employee) and is CC'd to measuredichennai@gmail.com.
- The page is READ-ONLY (copy text / open WhatsApp / links only). Keep it
  that way: never save, approve or send from the briefing.
- Daily briefing EMAIL (owner chose it over Telegram/WhatsApp, 2026-12-23):
  `dailyBriefingEmail`, 10:30 am Mon-Sat IST. It must NEVER re-calculate:
  `functions/briefing-core.js` runs js/store.js itself in a `vm` sandbox
  (functions predeploy copies it in) and only renders email HTML (inline
  styles - email apps ignore classes). If you add a section: add it to
  `R` + `ORDER` in BOTH js/briefing.js and functions/briefing-core.js.
  Collections are found automatically (`collectionsNeeded`). Recipients =
  Employees `briefingEmail` tick. Functions are NOT auto-deployed - the
  owner runs the deploy from Cloud Shell after every change to functions/
  or to the briefing logic in store.js (the email uses the store.js copied
  at deploy time).

## Deleting specific live records (owner request 2026-12-24)

- I can't touch live Firestore from here. Two routes: (1) the app's own
  tools - Quotations list Delete (Admin, per revision row; set Company
  filter to All for ADI records) and Master Data -> "Delete Leads by
  Number" (preview + type DELETE); both use `deleteRecord`. (2) Cloud
  Shell `fde/tools/delete-dummy-records.mjs --quotes "..." --leads "..."`
  (preview; `--apply` deletes; all revisions; near-matches + linked
  orders/invoices/AMC/other quotations REPORTED, never deleted; audit
  entry). It lives on the claude branch only: owner fetches it with
  `git fetch origin <claude-branch> && git show FETCH_HEAD:fde/tools/
  delete-dummy-records.mjs > delete-dummy.mjs` inside ~/measure-di-erp
  (so firebase-admin resolves), then `rm` it. Pushing a non-doc file to
  `main` without the owner's explicit OK is refused - don't try.
- Before `--apply`, show the owner the customer names from the preview
  (and flag "Sent to Customer" / names that look like real clients).
- Quote numbers are max + 1 per prefix: deleting the highest number means
  it gets reused by the next quotation - tell the owner.
- Old bulk-uploaded leads have plain numbers ("187") and ids `lea_...`;
  newer ones `LD-2026-xxxx` / `lead_...`.
- Cloud Shell link for the owner:
  `https://console.cloud.google.com/?project=measure-di-erp-e79e9&cloudshell=true`
  (account measuredichennai@gmail.com). Local emulator test works with
  `npx firebase-tools@13 emulators:exec --only firestore --project demo-test`.

## KRAs / DWM are linked by EXACT Employee ID (found 2026-12-24)

DWM fills today's plan from `kraTargets` whose `employeeId` equals the
person's own ID (`ensureTodayRegularDwmActivities`) - no name fallback.
Live KRAs were the seed starter KRAs under sample IDs (E-002 Murugan,
E-004 Subhashini, E-005 Dipa...) while real staff are AT-xxx, so DWM said
"No KRAs assigned yet" and Punch In was blocked. If a person reports an
empty DWM though "they have KRAs", compare the ID on the DWM page with the
ID on the KRA rows first. Fix = KRA page's Admin "not linked" box
(`getOrphanKraGroups` / `relinkKrasToEmployee`). Never auto-move by name:
suggestions need a FULL name match (`_namesFullyOverlap`). Any other
collection keyed by an employee ID can have the same old-ID problem.
Sales records had it too (2026-12-30): Leads page Admin box
(`getOrphanSalesOwnerGroups` / `relinkSalesOwnerGroup`, `SALES_OWNER_FIELDS`
= leads owner + hand-over, quotations, orders, AMC orders). If names repeat
in the briefing or a person "misses" leads, check this box first.

## Employee private details + quotation approval rules (live 2026-12-27)

- PAN/bank/IFSC/PF/CTC/salary-advance/loan live in `employeePrivate/
  {firestoreSafeId(emp.id)}` (Admin/Super Admin read all, others only their
  own), NEVER in `employees` (readable by every login; rules refuse new
  private keys there and saveRecord strips them). Read them with
  `RevOpsStore.withEmployeePrivate(emp)`, save with `saveEmployeePrivate`.
- Rules: only approvers (leadership/admin or the approver ticks on the
  users record) may set a quotation to Approved/Sent or write sign-off
  fields. Approver ticks must be on users/{uid}, not only on Employees -
  `fde/tools/check-user-records.mjs` reports mismatches before a deploy.

## Payroll rules (owner decisions 2026-12-27, live)

Payroll never assumes a salary (no Monthly CTC = left out + named in a
yellow note); present = a day with a Punch In (`punchInTime`, status
Punched In/Completed, or approved correction) in the CHOSEN month; working
days Mon-Sat; unpunched working days are "Not marked", NOT deducted (there
are no leave records). Real attendance statuses are 'Punched In',
'Completed', 'Pending Correction' - never 'Present'/'Leave'. A dropdown
filled only "if empty" must check for REAL options: tom-select adds a blank
one (Payroll's month list stayed empty for months because of it).

## Leads, staff access, re-approval, offline copy (owner decisions, live 2026-12-27)

- **Staff role** can't open Executive Dashboard, Payments, Master Data
  (`checkAuth` lists; links marked `data-hide-for-staff` are hidden).
  Managers keep access - the accounts login is a Manager.
- **Lead numbers** use `createNumberedRecord('leads', ..., {startFromHighest:
  true, idFor: n => 'lead_' + n})`: staff download only some leads, so the
  next number is looked up in the DATABASE, never only on the device.
- **Duplicate leads**: a NEW lead is refused when an OPEN lead (not Won/
  Order Received/Lost/Trashed) in the SAME vertical has the same mobile
  (last 10 digits) or same customer name + site (names normalised).
  Staff blocked, Admin may override. Leads carry `dupKeys` (set in
  saveRecord, queried with array-contains-any); `backfillLeadDupKeys` runs
  once a day on an Admin device. Change the matching rule only in
  `leadDupKeys` (js/store.js).
- **Staff leads listener** = own (`employeeId`) + handed over
  (`assignedToEmployeeId`), two listeners via `_listenToQuery(col, query,
  cb, inScope)`. Any collection with two listeners MUST pass `inScope`, or
  one listener's first-snapshot prune deletes the other's records.
- **Edited Approved/Sent quotation -> Pending Approval** (unless a Primary
  Approver edits). Non-approvers may NOT clear sign-off fields (rules), so
  they stay as history; approving again overwrites them.
- **Firestore offline copy** (`enablePersistence` at the end of
  js/firebase-init.js). Never call `db.settings()` after it (throws), and
  never clear it on logout (would lose queued offline saves). Emulator
  check: `fde/tools/offline-copy.test.cjs`.
- **Test gotcha**: `newPage()` signs in with a Super Admin sample's EMAIL,
  and checkAuth heals the role from it - a test of another role must also
  set a neutral `userEmail`.
- Routine library maintenance = `npm audit fix` only (app + functions),
  build, tests. Don't bump Playwright (must match the installed browser).

## Bulk fixes from the browser + "same person twice" (learned 2026-12-30)

- A page action that changes MANY records must not loop `saveRecord`
  (full record, 15s timeout each - hundreds at once show "saved locally").
  Send only the changed fields with `db.collection(c).doc(id).update(...)`,
  a few at a time, wait for each, show progress, put refused ones back and
  report the reason (see `relinkSalesOwnerGroup`).
- A name shown twice in the briefing/dashboards is usually records with an
  old ID or only a typed name, NOT two Employees records. Check first with
  Cloud Shell `fde/tools/merge-employees.mjs --find <name>` (claude branch,
  read-only) before building any merge. The owner's "they're the same
  person" doesn't mean two records exist.

## Saving data: saveRecord, never saveCollection (found 2026-12-11)

- `RevOpsStore.saveCollection()` is LOCAL ONLY (this browser). Any user
  save must go through `saveRecord(col, rec)`, and every collection a page
  saves must be in `initRealtimeSyncAll`'s list, or other devices never
  see it - and a listener's first snapshot PRUNES local records missing
  from Firestore (unless flagged `_syncFailed`). The AMC module and
  Service Leads had this bug for months (fixed `0c2b035`, with a one-time
  per-browser upload of old local records). Firestore ids can't contain
  "/" - use `RevOpsStore.firestoreSafeId()`.
- **Employee IDs can contain "/"** (Aditya staff, e.g. "AT/017"). Never use
  an Employee ID (or anything built from it) raw as a Firestore doc id -
  `.doc()` THROWS synchronously, which once broke Send Client after the
  email went out (2026-12-22). Use `firestoreSafeId()`; bulk sync loops
  must skip such ids, never throw.
- **Never call `syncAllToFirestore()` from a page action** (it re-uploads
  this device's copy of EVERY collection: stale copies overwrite newer
  data and resurrect deleted records) and never "delete" by filtering +
  saveCollection - use `deleteRecord`. Found 2026-12-22 (quotations).
- **Test with real-world data**: long customer names (table width at
  ~1600px), several product lines, IDs with "/", already-sent records.
  Tidy samples hid 3 faults the team hit on 2026-12-22.
- **Admin-SDK data fixes on live**: read collections in small pages
  (`orderBy(documentId()).limit(25)`), retry a timed-out page smaller,
  flush writes per section, print progress, and make a re-run able to
  finish a half-done job (it must not decide "nothing to do" from a
  record the first run already changed). `quotations` holds attached
  files inside records and timed out at 300s on 2026-12-22.
- Never seed fake sample records when Firebase is available
  (`isFirebaseAvailable()`), only in offline mode.

## Demo data (since 2026-12-11)

`demo-data.html` + `js/demo-data-fill.js` live ONLY on the `demo` branch
(do NOT cherry-pick to main). Admin clicks "Fill demo data" → `demofill_*`
records covering every dashboard. When a new dashboard metric is added,
extend the generator so the demo isn't empty for it. The demo Firestore
re-reads every document on every page load - keep the generated volume
modest (~5k records).
If the owner reports EMPTY demo cards (follow-ups, tickets, Parts/
Service = 0), first check whether Fill has actually been run (sign it
hasn't: the Dashboard's yellow "not yet marked Parts or Service" note is
still there - Fill marks those old orders). Demo Firestore can't be read
from here (rules 403), so ask the owner rather than editing the
generator. Fill needs the demo project on Blaze first (free read quota).
To SHOW the owner a demo-only page (not on this branch): `git worktree add
--detach <scratchpad>/demo-wt origin/demo`, `python3 -m http.server` in it,
then Playwright with `/firebasejs/` routed to an empty script and
`userRole=super_admin`, `employeeId`, `userEmail` set in localStorage
(addInitScript); screenshot at deviceScaleFactor 2 and send with
SendUserFile. Offline mode shows yellow "Saved locally / waiting to
upload" banners - tell the owner they're preview-only.

## Bulk upload templates (learned 2026-12-11)

- Templates live in `getPrescribedCsvTemplate()` (`js/store.js`); the
  Data Center menu is in `auth-guard.js`; a new collection also needs
  `CSV_TEMPLATE_KEY_BY_COLLECTION` (+ `CSV_NUMERIC_FIELDS` for numbers).
  When a feature adds a field a dashboard reads, add it to the template too.
- Company on non-sales-chain collections: `BULK_COMPANY_EXTRA_COLLECTIONS`
  in `resolveBulkRecordCompany`. Per-collection clean-up after upload (ids,
  date formats, names from employeeId): `normalizeBulkRecordExtras()`.
- A legend `values` list makes the uploaded value a STRING (it is matched
  as text). For number columns use a note-only legend entry (`note`, no
  `values`), which prints as a `# column — note` line.
- Store dates in the same format the page itself saves (e.g. service
  tickets: `createdDate` DD/MM/YYYY, `resolvedDate` YYYY-MM-DD).

## Company letterhead on everything sent out (owner's standing rule 2026-12-14)

Every outgoing document and client email - quotations, tax invoices,
payment receipts, AR adjustment memos, payment reminders, service-ticket
and invoice/quotation emails - shows the letterhead of the RECORD'S OWN
company, read from `RevOpsStore.getCompanyLetterhead(companyId)` (alias
of `getQuotationLetterhead`, `QUOTATION_LETTERHEADS` in `js/store.js`):
- Measure DI Technologies - murugan@measuredi.com - +91 89398 21707 -
  "1st floor 12th Avenue, Corporate office, 20/1, Vaigai Colony,
  Mettuppalayam, Ashok Nagar, Chennai, Tamil Nadu 600083" -
  GSTIN 33AAOCM5612M1Z6 - `/img/logo-measuredi.jpg`
- Aditya Technologies - murugan@adityaweighing.com - +91 89398 21707 -
  "No.20, 1, 12th Avenue, Vaigai Colony, Ashok Nagar, Chennai, Tamil
  Nadu 600083" - GSTIN 33ABEPR5421P1ZD - `/img/logo-aditya.jpg`
Write "12th Avenue", never "12th Ave". NEVER hard-code a company name,
address, email or phone in a page or email again (the old Guindy / Plot
No. 42 / +91 98406 29928 / measuredichennai contact lines are gone from
client-facing output). New documents/emails must use the helper; pass
`companyId` to `BrevoMailer.sendEmail` so the default HTML wrapper
brands correctly. Kept on purpose: internal CC `measuredichennai@
gmail.com`, legal trade name in "Account Name" / "For <COMPANY>"
signature lines, GSTIN/CIN.

Bank accounts too: `bankDetailsMaster` records carry `companyId` (none =
Measure DI) + `isDefault`. Use `getCompanyBankAccounts/getCompanyBankLine/
resolveBankLineForCompany/populateCompanyBankSelect` (`js/store.js`) -
never show one company's account on the other's document, never
hard-code an account number.

## Covering-letter quotations (LIVE since 2026-12-29)

Verticals 'Service and Parts', 'Onboard', 'Projects' (`QuoteCover.
coverVerticalOf`) go out as ONE complete PDF built in the browser by
`js/quotation-cover.js` (`window.QuoteCover`, pdf-lib from jsDelivr +
html2canvas page images): cover, About us, letter with enclosed-docs index,
attached PDF/JPG/PNG pages (quotation's + its Lead's own), price, terms,
signature. Every other vertical keeps the old printout. Owner rules:
- **One sender everywhere**: letterhead top line, "Prepared By" and the
  signature ALL show the Quote Owner's own email + mobile (Employees) -
  a deliberate EXCEPTION to the company-letterhead rule. Logo, address,
  GSTIN still from `getCompanyLetterhead`. Email domain follows the
  QUOTATION's company (measuredi.com <-> adityaweighing.com, same name).
- Total BEFORE GST + "GST 18% extra" (not the grand total).
- Terms: per-vertical defaults (`defaultTermsText`), editable per quote in
  the "Terms on the letter" box, saved as `coverTerms` ("Label: value"
  lines, "- " = bullet). New quote fields: `subjectLine`,
  `contactDesignation`.
- Word/Excel can't be merged (no converter - owner chose "save as PDF in
  Word" + a yellow warning `#quote-cover-word-warning` over a Cloud Run
  LibreOffice converter). They go as separate attachments.
- NEVER skip a PDF/photo silently: if one can't be downloaded/read, Send
  stops and asks (`mergeFailed`). Downloads retry 3x. Browser download needs
  the Storage bucket CORS setting (see "Storage downloads" below).
- Send uploads the complete PDF to Storage and attaches it by URL (keeps the
  function's POST small) + the separate copies (dropped if over 20 MB when
  already inside the PDF).
- Text in the PDF is an image (not selectable). html2canvas draws list
  markers badly - bullets/numbers are inserted as text (`.clq-b`).
- Owner cares about the LIVE app only for briefing + quotation attachments
  (demo Storage bucket doesn't even exist) - don't spend effort on demo.

## Offline working (since 2026-12-14)

- `public/sw.js` is NETWORK-FIRST on purpose (the app changes daily):
  fresh from the server whenever online, kept copy only when offline or
  >7s slow. Never switch it to cache-first. Bump `CACHE` name only if the
  cache must be wiped. `/sw.js` has a no-cache header (firebase.json,
  netlify.toml). It skips non-GET, `/api/`, `/.netlify/`, `/__/` and any
  host not in `CDN_HOSTS` (Firestore/Auth have their own offline logic).
- `pwa-register.js` does NOT register it for test browsers
  (`navigator.webdriver`) - a service worker bypasses Playwright's
  Firebase stub. A test can force it with `localStorage.forceServiceWorker
  = '1'`; locally `/sw.js` only exists in `dist/` (`npm run build`).
- `saveRecord` offline: saved on the device at once + `_syncFailed`, the
  SDK still queues it, `retryFailedSyncs` uploads on reconnect, badge
  `#pending-upload-badge` ("Offline · N waiting to upload").
- `_syncFailed` is a DEVICE-ONLY note: always send `_firestorePayload(rec)`
  (strips it) to Firestore; snapshots delete it from remote data. It used
  to be uploaded on retry, leaving records "stuck" on other devices.
- In the regression suite (no database) the app's sample records are all
  `_syncFailed` - count only your own records in offline tests.

## Tour Report, Knowledge Centre, Morning Huddle (since 2026-12-16)

- **Tour Report** lives ON the expense record (`exp.tourReport`), logic in
  `js/tour-report.js` (`window.TourReport`). Travelling claims carry
  `tripType` Outstation/Local; Outstation without a report gets status
  'Tour Report Pending' (`TourReport.statusFor`) and is NOT routed to the
  manager; saving the report releases it (`releasedStatus`). Any new code
  that sets a travel claim's status must go through `statusFor`, and lists
  that filter by status must know 'Tour Report Pending'.
- **Knowledge Centre** (`knowledge-centre.html`, `js/knowledge-centre.js`,
  `window.KC`): collections `knowledgeCentre` (content + the settings
  record `kc_settings_huddle`) and `knowledgeAcks` (induction "read"
  ticks). Owner rules: content by Measure DI team only (Admin/Super Admin
  edit), NO PRICES (save refused by `KC._looksLikePrice`), EN/TA/HI with
  English required and fallback to English. "Complaint redressal" = FAQ
  content on objection handling/negotiation, not Service Tickets.
- **Morning Huddle** = reminder only (`checkHuddleReminder` in
  auth-guard.js): never block punch-in/out or DWM. Time/Meet link/on-off
  from `kc_settings_huddle` (default 09:15, window -45/+15 min, Mon-Sat).
  Skipped in test browsers unless `localStorage.forceHuddleReminder='1'`.
- **A new Firestore collection = a rules change the owner must deploy by
  hand in Cloud Shell, for BOTH projects** (`--project measure-di-erp-demo`
  and `--project measure-di-erp-e79e9`; rules are deny-by-default and not
  auto-deployed). Always tell them, demo first, production with the
  `main` push. Prefer storing on an existing record when it fits (as the
  Tour Report does) to avoid a rules change.

## Service Ticket equipment lists (owner decision 2026-12-21)

Raise Ticket's Equipment Model = EVERY active product in Master Data →
Products (`productsMaster`, `buildTicketModelList` in
`js/service-tickets.js`), never only the customer's installed machines -
tickets are raised for machines sold years ago. Installed models
(clientEquipmentMaster / orders / past tickets) come first with "★
installed here". Never invent a placeholder serial (old `EQ-9000-NEW`
made unrelated tickets look like repeat defects): unregistered serials
are typed in (`__type_serial__` option → prompt). In tests, stub
`window.prompt` inside the page - `newPage()` already handles dialogs,
a second `page.on('dialog')` crashes the suite.

## Write-ups for the owner (2026-12-21)

When the owner asks for a summary/one-pager of changes, build it from
PROGRESS.md + `git log origin/main --since=...` (skip Docs/PROGRESS
commits), in plain business language, as a Claude Doc (create_from_type
with the Docs type, then the Claude Docs connector) so they can download
PDF/Word. Record its link in PROGRESS.md.

## Reminder popups (since 2026-12-14)

Follow-ups Due, Commitments Due and Assigned Service Tickets share one
rhythm in `auth-guard.js`: shown at `REMINDER_SLOTS` (10:00, 14:00,
17:30); "Remind me later" = `snoozeReminder(kind)` until the next slot;
phones (<768px) get a slim bar (`buildReminderBar`) stacked 7.5rem /
11rem / 14.5rem above the bottom menu (tickets render last so they stack
on top). A new reminder type should reuse these helpers, not invent its
own dismiss logic.

## Billing, Brevo and dates - lessons from 2026-12-15

- **Storage "quota-exceeded" on a near-empty bucket = BILLING, not space.**
  The Storage SDK turns HTTP 402 into `storage/quota-exceeded`. Cause was
  Google's monthly auto-charge failing on the owner's Indian card (no RBI
  e-mandate) → billing account "past due" → Storage blocked, though
  Firebase still showed "Blaze". Check console.cloud.google.com/billing
  (account "Firebase Payment") → Overview banner + Transactions ("Monthly
  charge failed"). Fix = "Make a payment" (manual, OTP); service resumed
  within hours. Functions (Gmail send, password reset) depend on the same
  billing - suspect it if several server features fail at once.
- **Budgets, backups, spend caps (set up 2026-12-17)**: budgets already
  exist under Billing → Budgets & caps (live ₹500/month incl. a forecast
  alert, demo ₹100; emails go to the billing admin = measuredichennai
  inbox). Live costs only ~₹50-100/month, so the agreed card fix is to
  PREPAY by UPI (Transactions → Make a payment), not fight the e-mandate.
  NEVER enable a "spend cap" - it pauses services = app down for the team.
  Firestore backups on live: daily (7d) + weekly SUN (14w), created with
  `gcloud firestore backups schedules create` - check before re-creating
  (`schedules list`), duplicates double the storage. Runbook + status
  table: `fde/10-safety-net.md`.
- **Brevo "unrecognised IP address" = Brevo's Authorized IPs blocking.**
  Cloud Functions' Google IPs change, so never just authorise one IP:
  Brevo → Settings → Security → Authorized IPs → "API keys" must stay
  **Deactivated** (turned off by owner 2026-12-15; SMTP keys also off).
- **Which route sent an email? Read the SENDER line, never trust "it
  arrived"** (learned 2026-12-18). Gmail route = the person's own
  `@measuredi.com` mailbox (and it's in their Sent folder); Brevo backup =
  `...@<id>.brevosend.com` / "Measure DI Systems & Services". The app
  falls back to Brevo SILENTLY - the error popup only appears when BOTH
  fail - so a broken Gmail route can hide for weeks (it did: the Gmail API
  was never enabled in `measure-di-erp-e79e9` until 2026-12-18). Ask the
  owner for a screenshot of the sender line when confirming Gmail works.
- **Brevo refuses the WHOLE email if one CC/BCC address is invalid**
  ("email is not valid in cc"). All CC/BCC go through
  `BrevoMailer.cleanEmailList` (js/email-service.js) in both routes; never
  build an email address by guessing from a person's name - read
  `employees[].email`.
- **Record dates are often DD/MM/YYYY** (e.g. quotations `createdDate`):
  never `new Date(str)` on them (Invalid Date → random sort order). Use
  `RevOpsStore._parseAnyDate()`; quotation lists sort with
  `RevOpsStore.compareQuotationsNewestFirst` (owner: always newest first).
- **Letterhead lookup** goes through `_letterheadKeyForCompany`: id, else
  GSTIN, else number code (MDI/ADI) - a company record re-created in
  Master Data gets a new id (`company_<timestamp>`), which used to blank
  the logo/email/phone. Such a duplicate also breaks company filters.
  Bank accounts match the same way (`_companyMatchKey`, since 2026-12-16 -
  an account on one Measure DI record was invisible to the other). Any NEW
  "is this record this company's?" check should use `_companyMatchKey`,
  never compare raw `companyId` strings. Since 2026-12-17 the NAME is the
  last fallback (contains "measuredi" or "aditya", not both): a duplicate
  with no GSTIN/code still broke the bank dropdown the day after the
  GSTIN fix. When a "fixed" bug comes back, reproduce the data variants
  (duplicate WITH and WITHOUT GSTIN/code) in a scratch Playwright run.
- **Values inside inline handlers: always `${jsArg(v)}`** (js/store.js,
  since 2026-12-17), written WITHOUT quotes around it:
  `onclick="openX(${jsArg(name)})"`. Never `onclick="fn('${escapeHtml(
  name)}')"` - the browser decodes `&#39;` back to `'` before running the
  handler, so "D'Souza" broke 69 buttons ("SyntaxError: missing ) after
  argument list"). Tests that find buttons by onclick text must expect
  double quotes (`fn("id")`) - read `getAttribute('onclick')`, not innerHTML.
- **Security rules (since 2026-12-17)**: only an Admin creates users/{uid}
  or changes its role/employeeId/approval flags; a login with no users
  record is NOT `signedIn()`. Never reintroduce a browser-side write of
  those fields. Emulator test: `fde/tools/rules.test.js` (every line PASS;
  OPEN = known S2 still to fix). Before a rules deploy that could lock
  people out, the owner runs `fde/tools/check-user-records.mjs`.
- **Searchable dropdowns (tom-select) hide an option whose value is ''**
  and just say "No results found" - so a "nothing here" message placed
  as an empty option is invisible. Put such messages in a note under the
  box (see `populateCompanyBankSelect`'s `<selectId>-none-note`).
- **Publishing one fix while `demo` holds unapproved features**: cherry-pick
  just that commit onto a fresh `origin/main` worktree and push (done
  2026-12-16 for the bank fix); never push the whole claude branch. Use a
  NEW worktree folder name each time - a deleted scratchpad worktree stays
  "registered" (`git worktree prune` first, or pick another path).
  Such a cherry-pick usually conflicts in the regression-test file (demo-
  only tests sit next to yours): keep only your own test + list entry, and
  resolve with Read/Edit (the privacy plugin blocks Bash naming that file).
- **This chat branch's docs can lag `main`**: `git fetch origin main` and
  edit PROGRESS/CLAUDE on top of `origin/main`, never copy an older
  branch copy over it.

## Storage downloads in the browser need bucket CORS (learned 2026-12-29)

Code that `fetch()`es an attachment's Storage download URL in the browser
(e.g. `js/quotation-cover.js` merging PDFs) only works if the bucket has a
CORS config allowing the app's origins (set by the owner in Cloud Shell,
`gcloud storage buckets update gs://<bucket> --cors-file=cors.json`, BOTH
projects). Don't "verify" CORS with curl on a non-existent object: error
replies carry `Access-Control-Allow-Origin: *` even when real files are
blocked. Email sending is unaffected (the function fetches server-side).

## Checking the live Firebase site with curl

`firebase.json` rewrites every unknown path to `/index.html`, so a missing
file still answers **200**. Check the CONTENT (grep for a known string),
never just the status code, when confirming something is or isn't live.

## Secrets gotchas (found 2026-12-09)

- **Service account keys cap at 10 per account.** Hit this on
  `firebase-adminsdk-fbsvc@measure-di-erp-e79e9` — had to delete an old
  unused key before a new one could be created.
- **Always upload secret values as a file**, never paste/type them into
  Secret Manager's text box. `SERVICE_ACCOUNT_KEY` was discovered
  corrupted (its entire value was a single stray `{` character) since
  the day it was created — almost certainly a copy-paste mishap that
  broke password reset, the Telegram bot, and Brevo email silently for
  weeks. Use Secret Manager's "Upload file" option every time instead.
- **`js/_shared/gmail-client.js` and `netlify/functions/_shared/gmail-
  client.js` (two separate copies, Firebase and Netlify) check
  `GMAIL_CREDENTIALS_KEY` (old encrypted-bundle approach) BEFORE
  `GMAIL_SERVICE_ACCOUNT_KEY` (current plain-JSON approach).** If
  `GMAIL_CREDENTIALS_KEY` holds any non-empty value — even an old
  placeholder — the code always tries that path first and never reaches
  `GMAIL_SERVICE_ACCOUNT_KEY`, no matter how correct the latter is. Fix:
  don't inject `GMAIL_CREDENTIALS_KEY` into a function/environment at
  all if you want it to use `GMAIL_SERVICE_ACCOUNT_KEY`.
- **Firebase and Netlify secrets are two completely separate systems.**
  A secret fixed in Firebase's Secret Manager has zero effect on
  Netlify's env vars (set in the Netlify dashboard) — both sides need
  the same fix applied independently. See `PROGRESS.md`'s Gmail-native-
  sending section for exactly what's mirrored vs. not, as of the last
  session.

## Multi-company: Measure DI vs. Aditya Technologies

Two real legal entities, same underlying team: `companyMaster` has
`company_measuredi` and `company_aditya`. Sales records (Leads,
Quotations, Orders, Invoices, AMC*) carry their own `companyId` directly;
a record with none is treated as Measure DI (the original default, before
this existed). **Employees now carry their own `companyId` too** (set on
the Employees page, defaults to Measure DI for everyone existing before
this feature) — this is what lets non-sales pages (attendance, DWM, KRA,
commitments, reviews, training log) be scoped by company as well, via a
lookup on the employee rather than a field on the record itself.

Shared filtering lives in `js/store.js`:
- `getSelectedCompany()` / `setSelectedCompany(id)` — persisted
  (localStorage), shared across every filtered page, same pattern as other
  cross-page state.
- `filterRecordsByCompany(records, companyId)` — records with their own
  `companyId`.
- `filterRecordsByEmployeeCompany(records, companyId, employeeIdField)` —
  records scoped via an `employeeId` lookup instead.
- `filterRecordsByAnyAttendeeCompany(records, companyId, attendeeIdsField)`
  — records listing several employees at once (e.g. a Training Log
  session's attendees); kept if ANY attendee matches, never silently
  dropped for being mixed.
- `populateCompanySelect(selectId)` — fills the standard "All Companies /
  Measure DI / Aditya" dropdown markup every filtered page uses.
- `readCompanyFilter(selectId)` — used by the Leads/Quotations/Orders/
  Invoices lists (`<lead|quote|order|invoice>-company-filter`, since
  2026-12-10): fills the dropdown on first use (marker attribute, since
  tom-select puts a placeholder option in) and returns the dropdown's
  value. Approval deep links (`?approveId=`) set the dropdown to All
  without saving; the Quotations pending-approvals banner and the
  Follow-ups Due popup are deliberately NOT company-filtered.

See `PROGRESS.md` for exactly which pages have this filter and which
don't (a few are deliberately excluded — single-employee views).

**AOP targets per company (since 2026-12-10)**: the FY's benchmark record
in `aopTargets` carries `companySplit: {company_measuredi: {total,
verticals}, company_aditya: {...}}`. ALWAYS read targets through
`RevOpsStore.getAopTargets(fy, companyId)` (used by AOP page, Executive
Dashboard, K-30 Rollup, My Scorecard) - never hard-code target numbers in
a page again (the Dashboard did, and silently disagreed with the AOP
page). A company with no split returns `splitSet:false` → show "Not set",
never the group number. `getWonOrderShareByCompany(fy)` gives the
"last year's share" suggestion.

## Git / deploy discipline

- No PR/review workflow (the owner's explicit preference) — but since
  `main` now auto-publishes the live app, CODE goes demo first and to
  `main` only after the owner's OK. Docs-only commits (`*.md`) can go
  straight to `main` (they don't trigger a deploy).
- Always end commit messages and PR bodies with the attribution lines
  your system prompt specifies for this session — don't invent your own.
- Never force-push, never `git reset --hard` on a branch with anyone
  else's unpushed work, prefer `git revert` to undo a bad commit on `main`.
- Treat `js/store.js`, `auth-guard.js`, anything under `expenses-*`, and
  approval routing as higher-stakes than an isolated new page — this is
  live, daily-used production software for a real team.

## Working with the owner

- They will often paste a **screenshot** of their own screen (terminal,
  browser, a cloud console) and ask "guide me from here" — they are
  non-technical and often juggling multiple unfamiliar admin consoles
  (Netlify, Firebase, Google Workspace, Brevo, Hostinger) at once. Give
  ONE step at a time where it's fiddly (terminal commands, multi-click
  console navigation), wait for their result, and never assume a
  previous step actually succeeded — verify from what they show you.
- Never ask them to paste a real secret/credential into chat. If a value
  needs to move from one place to another, walk them through doing it
  entirely on their own machine (e.g. Notepad + a CLI flag that reads
  from a file), the same way `firebase functions:secrets:set --data-file`
  was used during the Firebase migration when interactive paste into a
  masked terminal prompt wasn't working reliably for them.
- They've asked you to personally keep the in-app User Guide
  (`user-guide.html`, English/Tamil/Hindi) in sync as the app changes —
  treat that as a standing commitment, not a one-time task.
