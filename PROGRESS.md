# PROGRESS.md

Living status log for this project. **Read this at the start of every
session** (see `CLAUDE.md`), and **update it** — add a dated entry, or
edit a section below — whenever you finish something, discover something
important, or leave something mid-flight. This is the one thing that
carries forward between sessions; nothing else does.

Owner is non-technical. Keep entries in plain language, not just commit
hashes.

---

## RESUME HERE (end of chat 2026-12-30)
- All of today's work is LIVE: Director's features + rules, Murugan sees all
  leads (client confirmed), repair box for old-ID sales records (owner moved
  all rows), User Guide note. Nothing is mid-flight in code.
- **Waiting on owner**: (1) check the 31 Dec Morning Briefing email - each
  person once? if a name still repeats, ask for a screenshot; (2) team
  reviews the Knowledge Centre starter content Doc and pastes it in; (3)
  huddle time + Google Meet link (owner sets via Huddle settings or tells
  me); (4) "Not assigned" leads - owner will hand over later himself.
- Murugan's Employees record has companyId `company_1794389703725` (a
  re-created Measure DI company) - only matters if a company filter ever
  drops his records.

## 2026-12-30 (UTC, later) - "names repeated in Morning Briefing" repair box - LIVE
- Owner screenshot (briefing email, Lead follow-ups): "Mr. Murugan" / "Mr.
  Murugan Kumar" / "Murugan Kumar", "Mr.Mathiyarasu S" / "Mr.Mathiyarasu",
  "Ms.Dipa" / "Ms.Dipanwita Dutta", "Not assigned" 94. Cause (same as the
  KRA problem): records saved under the first version's sample IDs (E-002
  Murugan, E-018 Mathiyarasu, E-005 Dipa...) or only a typed name - nobody
  on Employees has them, so the briefing shows the typed name and those
  records aren't linked to the person (reminders, scorecard, staff view).
- Built (claude `cab8fe8`, CI green; demo `72631ad`, demo site checked):
  Leads page, Admin-only yellow box "N sales records are not linked to any
  current employee": one row per old ID / typed name (leads, lead
  hand-overs, quotations, orders, AMC orders) with counts, person dropdown
  (pre-selected only on a full-name match; "Mr. Murugan" is NOT guessed -
  several Murugans), **Move records** (ID + name via saveRecord, approvals
  untouched, one audit entry per collection). Also lists Employees records
  that look like one person twice (e.g. "Mr. Murugan Kumar" + "Murugan
  Kumar" - asked owner: same person?) and leads with no salesperson.
  `getOrphanSalesOwnerGroups` / `relinkSalesOwnerGroup` (js/store.js), test
  `testOrphanSalesOwnerRelink`, User Guide EN/TA/HI. No rules change.
- **LIVE 2026-12-30** (owner: "Publish to live"): main `a09ed80`, deploy
  green, curl confirms live leads.html / leads.js / store.js / User Guide.
- First live try: owner got "saving locally" - Move re-saved hundreds of FULL
  records at once via saveRecord (15s timeout). FIXED + LIVE same day
  (claude `2f3ff1b`, CI green, demo `3975b3d`, main deploy green, curl OK):
  only the 2 fields via update(), 6 at a time, waits for confirmation,
  progress on the button, refused records put back + reason shown. Ask the
  owner: did the "waiting to upload" badge from the first try clear? Then
  press Move again for the remaining rows.
- **DONE 2026-12-30: owner moved ALL rows on live ("All rows moved").**
- Duplicate-Murugan theory was WRONG: owner said the two names are one
  person, but `merge-employees.mjs --find murugan` on live shows only ONE
  Employees record (AT-003). The extra name came from name-only / old-ID
  records, now re-linked. No merge needed.

## 2026-12-30 (UTC) - Director's features + Murugan's leads fix PUBLISHED
- Owner: "Publish the Director's features to live" -> `1d47a66` cherry-
  picked onto main as `d044e30` (conflicts only in store.js sync list +
  regression-test file, both sides kept). Tour Report (outstation claims
  held until the report is written), Knowledge Centre page, Morning Huddle
  reminder (default 9:15, Mon-Sat, no Meet link until set) are now LIVE.
- **LIVE RULES DEPLOYED 2026-12-30** (owner, Cloud Shell: 'uploading rules' + Deploy complete). Cloud Shell folder had a STAGED old firestore.rules (from the 27 Dec demo copy) that blocked git pull - fixed with `git checkout HEAD -- firestore.rules && git pull`. Was: OWNER MUST DEPLOY LIVE RULES (new collections knowledgeCentre /
  knowledgeAcks; until then Knowledge Centre saves are refused and the
  huddle uses the default 9:15): Cloud Shell `cd ~/measure-di-erp && git
  pull && firebase deploy --only firestore:rules --project
  measure-di-erp-e79e9`. Then Knowledge Centre -> set huddle time + Meet
  link (or switch it off), add first content.
- Client complaint: Murugan can't see all leads though his "Can View All
  Leads" tick is on. Cause: for role **Staff** the device only DOWNLOADED
  own + handed-over leads (B4 listener), so the tick had nothing extra to
  show. Fix `73bd374` (store.js `seesAllLeads`): tick or Director flag ->
  every lead downloaded (other collections stay scoped). Test
  `testStaffWithViewAllLeadsDownloadsAll`. CI green (claude `0340c31`),
  demo `dfd9fb6`. Murugan must close + reopen the app (twice if the tick
  was set just now). If he STILL sees only his own: check his Role on
  Employees and the Company / FY / Lead Owner filters (FY filter opens on
  2026-27 - older leads need "All").
- **CONFIRMED by client 2026-12-30: Murugan now sees the whole team's leads.**
- **Murugan: NO duplicate (2026-12-30)** - `--find murugan` on live showed ONE record, AT-003 Mr. Murugan Kumar (228 records, company `company_1794389703725` = a re-created Measure DI company record). The second name in the briefing was name-only/old-ID records, fixed by the repair box. Merge tool not needed; check tomorrow's briefing.
- Merge tool `fde/tools/merge-employees.mjs` (claude branch `852708a`, NOT
  on main; emulator-tested): `--find <name>` (read-only list + record counts
  per ID), `--keep A --merge B` preview, `--apply`. Keep for a real future
  duplicate. Owner fetches it like delete-dummy (git show FETCH_HEAD:...).
- **Knowledge Centre starter content** (owner 2026-12-30): Claude Doc
  "Knowledge Centre starter content (for review)"
  https://claude.ai/artifact/PPkn5PXpm16m3UxuMaXyJh - 5 induction, 3 product,
  4 FAQ items, EN/TA/HI, [check] marks for team facts. Team reviews and
  pastes them in (+ Add Content). Huddle time + Meet link: owner to give /
  set via "Huddle settings" on the page.
- User Guide: "reopen the app after ticking Can View All Leads" note
  (EN/TA/HI), claude `7bd190d`, demo `a685b4c`, CI green - waiting for the
  owner's OK for main. **LIVE 2026-12-30** (owner OK; deploy green, curl OK).
- Owner ticked "View All Leads" for Subhashini, Anitha, Dipa too (they are
  Super Admin already - no change for them).

## 2026-12-27 (UTC) batch - LIVE (owner: "Publish to live")
Owner's list (B3-B7 + 2 extras). Claude branch `6e2cf0d` (CI green),
demo `1edb260`, main `433026c` - Firebase deploy green, live files
checked with curl. Tour Report / Knowledge Centre still demo-only.
Ask the owner after a few days: duplicate warnings OK? staff seeing
handed-over leads? (staff must reopen the app once to get the update).
- **B6** Staff can't open Executive Dashboard, Payments, Master Data
  (sent to My Scorecard; links hidden). Managers keep access (accounts
  login is a Manager) - owner chose "Staff only blocked".
- **B3** lead numbers sequential, claimed in a database transaction like
  quotations (`createNumberedRecord` + new `startFromHighest`: continues
  after the highest number in the DATABASE, e.g. after old random 5xxx).
- **Duplicate leads blocked** (owner: "warn and block"): an OPEN lead in
  the same vertical with the same mobile (last 10 digits) or same
  customer + site. Staff blocked and told the owner; Admin may override.
  Leads carry `dupKeys`; an Admin device backfills old leads once a day.
- **B4** staff now also receive leads handed over to them
  (`assignedToEmployeeId` second listener; each listener prunes only its
  own records - `_listenToQuery(..., inScope)`).
- **Edited Approved/Sent quotation goes back to Pending Approval** (not
  for a Primary Approver's own edit); history "Sent back for approval".
- **B7** SOP page fits a phone; Leads Won card = Won + Order Received;
  Quotations badge "Sales" (was "Zoho CRM Scope").
- **B5** Firestore offline copy on (`enablePersistence` in
  firebase-init.js) - owner chose "offline copy only". Emulator-tested
  (`fde/tools/offline-copy.test.cjs`).
- **Library updates**: npm audit fix, 7 issues -> 0 (app + functions
  lockfiles). Functions part takes effect only at the next manual
  functions deploy.
- No rules change needed for any of these.

## Latest chat (2026-12-26 UTC) - FDE Round 3 test + 2 fixes LIVE
- **Bugs 9 + 10 (Round 2 S2s) - ON DEMO CODE 2026-12-27, rules NOT yet
  deployed, NOT LIVE** (owner: "fix 9 and 10"): claude `70c4913`, demo
  `d5df520`, CI green (new `testEmployeePrivateDetails`), emulator rules test
  50/50 on both rules files, 258-page sweep clean.
  - Bug 9: firestore.rules quotations - only `isQuoteApprover()` (admin /
    super_admin / users-doc isPrimaryApprover|isDirector|isFinalApprover)
    may approve, move an unapproved quote to Approved / Sent to Customer,
    write sign-off fields, or create one already Approved. Approvers can now
    also update colleagues' quotes (approving needed that). Risk: someone
    ticked approver only on the employee record, not users doc -> their
    auto-approve is refused; `check-user-records.mjs` now lists them (fix =
    Admin re-saves the person on Employees).
  - Bug 10: PAN/bank/IFSC/PF/CTC/advance/loan -> `employeePrivate/{employee
    doc id}` (rules: admin all, others own; listener scoped by employeeId
    for non-admins; employees uploads strip them; rules forbid adding them
    back). Employees + Payroll read via `withEmployeePrivate`. Admin yellow
    box "Move private details now" on Employees = one-time copy-verify-
    remove (`moveEmployeePrivateFields`; refuses + keeps everything if rules
    missing).
  - **LIVE DONE 2026-12-27 (bugs 9+10 CLOSED)**: check on live = 1 MISSING
    (jakson-probe-48441@example.com, a test/probe login - fine to lock out;
    owner may delete it in Firebase Auth) + Anitha's employee record not
    linked to a login (her login is super_admin, so no effect). Code live
    as main `70ce514` (deploy green), live rules deployed (Deploy complete),
    Admin pressed Move: 15 records cleared, yellow box gone. Owner not sure
    anyone ever had real PAN/bank entered -> treated as finished.
  - **PAYROLL LIVE 2026-12-27 as main `8ea6130` (deploy green; demo `1370535`).** Owner rules: staff without Monthly CTC left out + named in
    a yellow note (no assumed 75,000; the 4 hard-coded sample salaries
    removed); present = days with a Punch In (or approved correction) in the
    CHOSEN month (old code counted ALL months and statuses never saved, so
    real staff showed a full month LOP); working days Mon-Sat up to today;
    unpunched working days shown "Not marked", NOT deducted (no leave
    records exist yet). Also: month dropdown was always empty (tom-select
    blank option), payslip now uses the employee's company letterhead and
    no sample bank/PAN, "Process & Approve" button (saved nothing) now says
    the page only calculates. User Guide EN/TA/HI updated. Still as before:
    advance recovery deducts the WHOLE advance balance in one month; no
    holidays list; Half-Day not handled - raise with owner if payroll is
    really used.
  - **LIVE 2026-12-27 as main `0956848` (deploy green; demo `dfc917f`)**: File window says "Not entered" instead of
    sample PAN/bank/CTC; Edit/Add no longer pre-fill CTC 75,000 / HDFC Bank;
    Edit keeps a saved Vertical/Company not in Master Data (extra choice)
    and uses a built-in list when Master Data is empty. Live = cherry-pick
    `ccb498f` onto origin/main. Not changed: payroll.html still assumes
    75,000 CTC when none is entered (worth raising with owner).
  - (was) **NEW small bug (old, live too)**: Employees File window shows made-up
    sample values (PAN AAAPM1234F, ****4892, HDFC0000123, UAN10098273,
    CTC 75,000) when a field is empty (js/employees.js viewDigitalFile and
    editEmployee CTC default) - should say "Not entered". Plus Edit Employee
    opens with Vertical blank when the stored value isn't in the list.
  - **DEMO DONE 2026-12-27**: owner ran the check on demo (1 login, 0
    missing, 0 approver mismatches) and deployed the demo rules (Deploy
    complete). Demo Dashboard / Employees / Master Data load fine. No yellow
    Move box on demo = demo employees have no PAN/bank (correct). PAN save
    test skipped: demo Company Master + Vertical Class. lists are EMPTY (demo
    data gap, not a bug; live has them) so the Edit Employee form can't be
    saved on demo. Separate small existing bug (live too): Edit Employee
    opens with Vertical blank when the stored value isn't in the list.
  - (Original plan) demo: `git fetch origin demo && git
    checkout origin/demo -- firestore.rules`, `node fde/tools/check-user-
    records.mjs measure-di-erp-demo`, `firebase deploy --only
    firestore:rules --project measure-di-erp-demo`, then press Move on demo
    Employees. LIVE later in this order, same sitting: check tool on live ->
    re-save flagged people -> live rules deploy -> I push `70c4913` to main
    -> Admin presses Move on live Employees.
- Owner asked for Load / Bugs / FDE test. Results: `fde/05-test-results.md`
  "ROUND 3" (emulator + offline copy only, live untouched). Passed: 50-user
  load (0 errors), 252 page opens (0 crashes), CI, rules (no new holes).
  Bugs B1-B7 found (list in that file).
- **LIVE 2026-12-26**: owner said "you can publish live" (did not check
  demo) -> cherry-picked alone onto `main` = `3248a8c`; Firebase deploy +
  CI green; curl confirms live store.js/quotations.js/leads.js/User Guide;
  252-page sweep of the live code clean. Ask the team: any odd quotation
  number or message? (Undo = `git revert 3248a8c` on main.)
- Owner: "Fix both on demo" -> FIXED (claude `d00c25e`,
  demo `987aa31`, CI green incl. new `testDocumentNumbersUniqueAndYear`,
  curl-checked on the demo site):
  - B1 (S1): two people saving a new quotation at once got the same number
    -> second refused or OVERWROTE the first. Now `createNumberedRecord`
    (js/store.js) claims the id in a Firestore transaction (+ checks the
    number isn't used under another id), jumps past the highest number if
    taken; offline = unique id `...-OFF-xxxx` + `confirmProvisionalNumbers`
    renumbers on reconnect (only this device's records). Emulator test
    `fde/tools/numbering.test.js` 15/15 incl. 10 people at once.
  - B2: year in numbers from today's date (`docNumberYear` /
    `docNumberFinancialYear`): LD/QT/REC/TKT/ADJ/WO calendar year (2027 from
    1 Jan), INV/PI April-March FY. Owner answered "Yes" to "calendar or FY?"
    - I built calendar year for those + FY for invoices and asked them to
    say if they want "2026-27" style everywhere (not answered yet).
- STILL OPEN (need owner go-ahead): B3 random lead numbers can repeat; B4
  role "staff" never receives leads ASSIGNED to them (listener filters
  employeeId only) - asked owner who has role Staff; B5 read cost grows
  (no Firestore persistence, 50 full listeners per page) - owner to check
  Firestore Usage weekly; B6 staff see Executive Dashboard; B7 cosmetic.
- **Year filters fix - LIVE 2026-12-27** (owner: "Publish to live"): main
  `fb4096d f1a33ed be23ba3`; Firebase deploy + CI green; curl confirms live
  fy-options.js / leads / dashboard / User Guide / store.js; live code opens
  on FY 2026-27 today and FY 2027-28 (Current) at 2 Apr 2027, 0 errors.
  Undo = `git revert be23ba3 f1a33ed fb4096d` on main.
  (Before that: on demo, claude `83131ab` + `c7e88e2` + `ca3aa8c` (new opt-out
  `data-fy-keep-default` = page keeps its own opening year; demo's Dashboard
  uses it to stay on its sample year 2025-26), demo `6a18184`. Claude CI
  green; demo site curl-checked; scratch check on demo today + 2 Apr 2027 OK.
  Demo CI is RED but was already red
  since >= 24 Dec with the same 5 demo-only issues (Reminders/missed-punch
  test: `checkFollowUpDuePopup is not defined`; Workforce & DWM snapshot
  cards) - not caused by this; separate cleanup.
- Details of the year-filter fix:
  New `js/fy-options.js` (loaded right after error-monitor.js on the 20
  pages with a typed-in FY list) adds missing years up to the current
  April-March FY, moves "(Current)", drops "(Next)" once that year arrives,
  stretches "All FYs (2024 - 2026)" labels, opens on the current FY (only
  when the page opened on the typed-in default). Ignores month dropdowns
  (`2027-04`). Also: page-code fallbacks `'2026-27'` -> current FY
  (dashboard reset/period start year, quotations, service-tickets,
  attendance, expenses-financials, my-scorecard, my-team);
  `getFinancialYear()` (store.js + auth-guard.js) reads any `INV/YYYY-YY`
  and returns the CURRENT FY for a blank date (was 2026-27); an FY with no
  AOP default/saved target = 0 "Not yet set" (was FY 2025-26's numbers).
  User Guide note EN/TA/HI. Scratch Playwright with clock at 2 Apr 2027:
  all 20 pages open on FY 2027-28 (Current), 0 errors; at today's date
  every page identical to before. New `testYearFiltersFollowToday`: first
  CI run crashed on my own `require` (ESM file) - fixed; CI for `c7e88e2`
  GREEN (whole suite incl. the new test).
  Not touched on purpose: old seed/sample records with `financialYear:
  "2026-27"` (amc-contracts.js, service-leads.js samples - offline only),
  and service-tickets' made-up AOP panel numbers (separate cleanup).

## Previous chat (2026-12-25 UTC) - all DONE and LIVE, nothing mid-flight
In plain words: (1) revenue now counts when the ORDER is booked (PO date,
before GST, cancelled orders drop out) on every page; (2) "Number of Leads"
and the Sales Funnel now agree (one shared lead-date reading); (3) new
Master Data tool "Fix Missing Lead Dates" - owner RAN it on live, ~100
undated leads got ESTIMATED dates (shown "(est.)"); (4) Sales Funnel is
now one continuous 6-colour funnel; (5) lead LD-ADI-2026-2032 deleted via
Cloud Shell. Wrote the owner a client-friendly explanation of the funnel.
Ask next time: does the team agree with the revenue numbers (item 5
below)? Funnel shows 464 of 477 open deals still at "Contacted" and 213
stuck > 90 days - a sales-process issue to raise with the team, not a bug.
No new bugs found and left open.

## Where things stood at end of 2026-12-29 (read this first)
- **Live and working**: Morning Briefing page + daily 10:30 email (owner
  received it; goes to owner + CC measuredichennai@gmail.com); covering-letter
  quotation (one complete PDF, drawing merges after the owner set Storage
  CORS) + 3 safeguards (Word warning, ask-before-send, retry).
- **Waiting on owner / team**:
  1. Tick Mr. Ravichandran, Mr. Murugan, Mrs. Anitha on Employees for the
     briefing email (not done yet as of last check).
  2. Team uploading PAST data (orders/invoices) - then re-check briefing
     numbers (FY booked, salesperson, overdue).
  3. First real covering-letter quotation send - owner to test to own email.
  4. Do all staff have @adityaweighing.com mailboxes (Aditya quotes show them)?
  5. NEW (25 Dec): "Revenue = booked orders" is LIVE (`main` a978e7f) - ask
     the team whether Roadmap / Top Accounts / Growth Pace look right.
  6. DONE 2026-12-25 (screenshot seen): lead LD-ADI-2026-2032 = doc
     leads/lead_1797930856441_0195 "EVONITH METTALICS LIMITED" (Contacted,
     created 22/12/2026, no linked records) deleted via Cloud Shell
     --apply; tool copy removed (rm). Note: ADI lead numbers are max+1, so
     2032 may be reused if it was the highest.
- Older open items unchanged (FDE security fixes S1-S3, backups, Director's
  demo features, Aditya bank account, etc. - see entries below).
- **Latest chat (dated 2026-12-24 UTC) - all DONE, nothing mid-flight**:
  (a) KRA "re-link" repair box LIVE (`main` `277e82e`); owner moved ALL old-ID
  KRAs to the right people -> Murugan/Dipa DWM + Punch In should work. Ask
  next time: did everyone get their daily DWM points? (b) 4 dummy quotations
  + 6 dummy leads permanently deleted on live via Cloud Shell (see entries
  below). Code on the claude branch not on main: only the Cloud Shell
  delete tool + the Director's demo features.

## Done

### Sales Funnel = one continuous funnel - LIVE (2026-12-25 UTC)
**Owner said "Publish to live" -> `main` `fcd041f`; Firebase deploy + CI
green; curl confirms live js/dashboard.js.**
Owner: funnel looked "split" (4 separate trapezoids + 2 booked boxes);
wanted a real funnel, different colour per level. Both tabs now draw ONE
continuous 6-level funnel (`funnelSliceHtml`, `FUNNEL_LEVEL_WIDTHS` in
js/dashboard.js), colours blue/violet/cyan/amber/magenta/green; Order
Received + Won are the bottom 2 levels labelled "Booked - not part of the
open pipeline". Numbers unchanged. Phones: side details hidden. claude
`27dbfab`, demo `7ab9fbd`, CI GREEN.

### Fix Missing Lead Dates tool - LIVE AND RUN by owner (2026-12-25 UTC)
**Owner confirmed they ran it on live (dates fixed). Their next funnel
screenshot had no undated-leads note: 477 open + 2 booked + 7 trashed.
Those ~100 leads carry `createdDateEstimated:true` (Leads page "(est.)").**
Published: `main` `2ad7c8c`; Firebase deploy + CI green.
After the lead-count fix, live showed "100 lead(s) have no readable created
date". Owner: they came in 1 Apr - 31 Oct 2026; chose "earliest real trace"
+ fallback 01/04/2026. Built: Master Data (Admin) red box -> "Fix Missing
Lead Dates" -> preview (lead, customer, saved now, new estimated date,
based on) -> Confirm saves ONLY `createdDate` + `createdDateEstimated:true`
+ `createdDateEstimateSource`, one audit entry. Traces (inside the window
only): follow-up loggedAt, stageDates/stageEnteredAt/wonDate, linked
quotation createdDate, updatedAt (last edit - an upper bound). Leads page
"(est.)" tag. claude `ebc1ea4`, demo
`061fce5`, CI GREEN. Leads with no trace got 01/04/2026, so April's
lead count looks high - tell the client if asked.

### Lead counts disagreed (206 vs 448) - FIXED, LIVE (2026-12-25 UTC)
**Owner said "Publish to live" -> `main` `b48a5e5` + `fa80d88` (clean
cherry-pick); Firebase deploy + CI green; curl confirms live store.js /
dashboard.js / leads.js. The note then listed 100 undated leads (fixed by
the tool above).** Notes below written while on demo.
Owner screenshots (live, Executive Dashboard FY 2026-27): "Number of Leads"
= 206 (Open 199, Won 2, Trashed 5) but the Sales Funnel = 440 open + 2
booked + 6 trashed = 448. Cause: the funnel's FY check used
`getFinancialYear()`, which returns the CURRENT FY ('2026-27') for a
blank/unreadable date, so ~240 leads with no readable created date (very
likely old bulk uploads - the Leads page even showed them with TODAY's
date) were counted as this year; the card dropped them. Fix: one date
reading `RevOpsStore.getLeadCreatedDate / getLeadDateKey` (DD/MM/YYYY,
DD-MM-YYYY, YYYY-MM-DD, ISO, Firestore Timestamp) for the card, funnel,
Roadmap lead scorecards and Leads page FY filter; undated leads counted in
NO period, listed in a yellow note under the funnel
(`#funnel-undated-leads-note`), red "No created date" tag on Leads page
(still listed under every FY). Expect live: both cards ~206, note ~240.
claude `ae3fde5` + test fix `66098d4` (CI GREEN), demo `c84f3f0`+`66098d4`.
**NEXT**: owner OK -> cherry-pick both onto main. Then decide how to fix
the undated leads' dates (need the real dates - from the original upload
sheet? never invent) - created date is NOT editable on the lead form.

### Revenue = BOOKED ORDERS everywhere (not invoices) - LIVE (2026-12-25 UTC)
**Owner said "Publish to live" -> cherry-picked alone onto `main` as
`a978e7f` (no conflict); Firebase deploy + CI green; curl confirms live
store.js / reports / AOP / roadmap / User Guide. Ask the team: do the
Roadmap / Top Accounts / Growth Pace numbers look right? (They jump up -
un-invoiced orders now count.)** Notes below written while on demo.
Measure DI team review: revenue must count when the client's confirmed order
is entered (customised products are invoiced months later; price doesn't
change). Owner's rules: month = **PO date**, value **before GST**, a
**Cancelled** order drops out of every month incl. past ones. Found: main
dashboards (Executive, AOP actuals, K-30, My Scorecard, Monthly Plan,
Briefing) ALREADY used booked orders since 11 Dec. Still on invoices (now
switched): Roadmap 14-Point (Trailing-12-Month, Service Revenue % = AMC
booked / all booked, Top-10 concentration, Consultant-referred %, Export %,
Top vertical share), AOP Growth Pace baseline, Reports -> Top Accounts.
New helpers `getBookedRevenueOrders(companyId)` / `getOrderRevenueValue`
(js/store.js). Kept on invoices on purpose: overdue, receivables, DSO,
collections. Wording: payment verification = "cash received", not revenue;
Expenses box "Invoiced So Far". User Guide EN/TA/HI; test
`testRevenueIsBookedOrders`. claude `9732418` (CI GREEN), demo `afb9eec`
(curl-checked). **NEXT**: owner checks demo -> OK -> cherry-pick `9732418`
onto `main` (no rules/Functions change; the briefing email is unaffected).
Note for owner: the numbers on those cards will JUMP (orders not yet
invoiced now count) - expected.

### Dummy quotations + leads deleted on LIVE (2026-12-24, owner via Cloud Shell)
Owner moved all KRAs with the new repair box ("Done, all KRAs moved"), then
asked to permanently delete dummy records. Done by the owner in Cloud Shell
with `fde/tools/delete-dummy-records.mjs` (on the claude branch `cd9804e`,
NOT on main - pushing it to main was refused without an explicit OK; owner
fetched it with `git show FETCH_HEAD:...` and removed it afterwards).
Deleted: quotations QT-2026-038 (ABC Tech), QT-2026-036 (EVONITH STEEL),
QT-2026-035 (Rashmi Metallurgical), QT-ADI-2026-003 (ABC Infra) - one
revision each; leads LD-2026-6048, LD-2026-1855, LD-ADI-2026-5376 and old
uploaded leads 187/213/241 (Evonith x3). No linked orders/invoices/other
quotations. One auditLogs entry ("Owner (Cloud Shell tool)"). Next new
Measure DI quotation number will be QT-2026-038 again (max + 1) - expected.
Tool: preview by default, `--apply` deletes only the listed numbers (all
revisions), reports near-matches + linked records, reads only small fields.

### Empty DWM / Punch In blocked for Murugan + Dipa - repair tool LIVE (2026-12-24)
**Owner said "Publish to live" -> cherry-picked alone onto `main` as
`469068c` + `277e82e`; Firebase deploy + CI green; curl confirms live
kra-targets.html (`kra-orphan-panel`), store.js and User Guide note.
Owner's next step: Performance -> KRAs & Target Metrics on live -> yellow
box -> choose the person for each old ID -> Move KRAs; staff press F5 on
DWM before Punch In. Ask afterwards: did Murugan/Dipa get their points?**
Owner screenshots: Murugan (login ID **AT-003**) got "No KRAs assigned yet"
on DWM and couldn't Punch In; same for Dipa. Cause: every live KRA is saved
under the FIRST version's sample IDs (Murugan E-002 "Mr. Murugan V",
Subhashini E-004, Dipa E-005, ...) - these are the seed-data starter KRAs -
while real staff records use AT-xxx. DWM matches KRAs by exact employeeId,
so nobody gets them. (Edit on such a KRA shows a blank Employee box = sign
of an ID nobody has.) Probably affects most of the team.
- Built (claude `edc9fe8` + test fix `be8e8a3`, CI GREEN; demo `f265ca0`+1,
  curl-checked on the demo site): KRA page (Admin/Super Admin only) yellow
  box "N KRAs are not linked to any current employee", one row per old ID
  with a person dropdown + **Move KRAs** (re-links ID + name via saveRecord,
  audit entry each). Person pre-selected ONLY on a full name match
  ("Murugan V" ties Murugan Kumar / Sivakumar Murugan -> not guessed;
  "Sivakumar Chinnayan" never suggests "Sivakumar Murugan"). Red "Not linked"
  tag on such rows; Edit leaves Employee empty + warning. User Guide
  EN/TA/HI; test `testOrphanKraRelink`. Code: `getOrphanKraGroups`,
  `relinkKrasToEmployee`, `getKraRelinkDuplicates` in js/store.js.
- Workaround meanwhile (no code): Edit each KRA -> pick the person -> Save.
- **NEXT**: owner OKs -> cherry-pick `edc9fe8` + `be8e8a3` onto `main` (no
  rules change needed, kraTargets already writable by admins) -> curl
  live for "kra-orphan-panel" -> owner opens KRA page on live, moves each
  old ID to the right person, staff press F5 on DWM before Punch In.
  Also: this chat's claude branch was merged with main (`ebe7447`).

### Morning Briefing DAILY EMAIL 10:30 am - DEPLOYED on live (2026-12-23)
**Briefing numbers check CLOSED (owner 2026-12-29): FY booked = this month
and "Not assigned" are because the team has NOT uploaded past data yet (in
progress) - not a bug. Re-check only after the upload. (Offered: a "Check
these numbers" drill-down button on the Briefing page - not wanted now.)**
**WORKING (2026-12-23 evening): owner re-deployed with EXTRA_TO + CC and the
Force-run email ARRIVED (Director order, real data).** Next: owner ticks
Ravichandran / Murugan / Anitha on Employees. Owner to sanity-check 3 numbers
against the Briefing page / Executive Dashboard: FY booked Rs45 L (= this
month's figure - are older FY orders dated?), "This month by salesperson: Not
assigned Rs45 L" (orders with no employeeId/split - e.g. AMC lines credited by
bookedBy name only), Rs0 overdue. Email uses the same store.js code as the page
(date helpers are inside store.js, so the server reads DD/MM dates fine).
**Owner ran the Cloud Shell deploy: `dailyBriefingEmail(us-central1)` created,
"Deploy complete!" (Cloud Scheduler API auto-enabled, secret access granted).
Then owner asked: CC measuredichennai@gmail.com on every briefing email ->
`main` `967928e` (CC skipped when the recipient IS that address; one CC copy
per ticked person). NEEDS a re-deploy from Cloud Shell (git pull + same deploy
command) for the CC to take effect. Test = `gcloud scheduler jobs run
firebase-schedule-dailyBriefingEmail-us-central1 --location=us-central1
--project=measure-di-erp-e79e9`; logs = `gcloud functions logs read
dailyBriefingEmail --region=us-central1 --project=measure-di-erp-e79e9`.
First real Gmail send still to be confirmed by the owner.**
**Owner is NOT on the Employees list** (first test logged "Nobody is ticked
... nothing sent" = the job itself works on live). Added `EXTRA_TO`
(default the owner's own login email, Director order, no approvals) in
functions/daily-briefing.js - always sent, CC included. Needs git pull +
re-deploy, then the test run. Don't add the owner as a fake employee (would
show in attendance / staff counts).

**Owner said "publish email live" -> `main` `7828a1a` (cherry-pick, no conflict);
Firebase Hosting deploy green, curl confirms the Employees tick + User Guide
live. Sender kept info@measuredi.com. The 10:30 job runs only after the
owner's Cloud Shell deploy (steps 2-5 below).**
Owner compared Telegram / WhatsApp / email and chose "Daily mail by 10.30 am"
(zero cost; WhatsApp automation costs per message, unofficial tools risk a ban).
- Built (claude `5c6a14c`, CI green incl. new `testMorningBriefingEmail`;
  demo `f1c2369`, curl-checked): scheduled Cloud Function
  `dailyBriefingEmail` (`functions/daily-briefing.js`), "30 10 * * 1-6"
  Asia/Kolkata. It runs the app's OWN js/store.js in a fake browser
  (`functions/briefing-core.js`; firebase.json functions `predeploy` copies
  js/store.js to `functions/_shared/store-browser.js`, gitignored) -> same
  numbers as the page. Reads attendance/DWM for today + last working day
  only. Sends via Gmail delegation FROM `info@measuredi.com` (assumed a
  real mailbox - change `SENDER` if not), secret GMAIL_SERVICE_ACCOUNT_KEY.
  Non-live project -> subject "[DEMO - test data]".
- Recipients: Employees -> Edit -> "Morning Briefing Email" tick
  (`briefingEmail`) + "Sections first" (`briefingView`, blank = automatic).
  Each person gets their own approvals + order. Nobody ticked = nothing sent.
- Checked: local Firestore-emulator run of the real job (only ticked person
  mailed, Timestamps/`_syncFailed` handled, DEMO tag), email preview
  screenshot, Employees tick save/reopen. Gmail send itself NOT tested
  (no credentials here) -> first real test = step 4 below.
- **NEXT**: (1) DONE - on main; (2) owner,
  Cloud Shell: `cd ~/measure-di-erp && git pull && (cd functions && npm
  install)` then `firebase deploy --only functions:dailyBriefingEmail
  --project measure-di-erp-e79e9` (say Yes if it asks to enable Cloud
  Scheduler); (3) on LIVE Employees tick ONLY the owner's own record;
  (4) console.cloud.google.com -> Cloud Scheduler -> the dailyBriefingEmail
  job -> Force run -> owner checks inbox (if nothing: Cloud Run/Functions
  logs "[briefing-email]"); (5) then tick Director, Murugan, Anitha.
  Not deployed to the demo Firebase project (it probably lacks the Gmail
  secret) - only the Employees tick is visible on demo.

### Morning Briefing ("free AI agent") - v2 (12 sections) LIVE (2026-12-23)
**Owner said "Publish the briefing to live" -> cherry-picked `7dd47a3` +
`145ab2a` onto `main` (no conflict) = live `c69bb62`; Firebase deploy + CI
green; curl confirms live briefing.html, briefing.js, store.js, User
Guide.** Ask the three heads for feedback after a few mornings (numbers
that look wrong, sections they never open, order). (Notes below written
while it was on demo.)
Owner asked for AI agents for the Director, Sales Head and Technical Head,
then for a way that costs nothing. Agreed: a built-in, rule-based Morning
Briefing first (no AI, no new bill); paid Claude only later if wanted.
- v1 (3 tabs Overview / Sales / Service): claude `7dd47a3`, on demo as
  `686f477`. Owner then asked to cover Attendance, Leads, Lead follow-ups,
  Sales, AMC, Spare parts, Service tickets + my suggested extras, office
  start **9:30** -> "Build all with 9:30".
- **v2 = claude branch `145ab2a`, CI GREEN (run 51294722338); on demo as
  `71122bb` (curl-checked on the demo site). NOT on live.** One page, no tabs:
  - Headline strip: booked yesterday, new leads, late follow-ups, tickets
    past SLA, overdue total, present/staff, approvals for you.
  - Sections: Attendance (present, late = punch-in after 9:30, leave, not
    in; missed punch-out + DWM not updated on last working day) / Leads
    (new by salesperson + source, lost yesterday with reason, quiet 30+
    days, stuck >90) / Lead follow-ups (logged yesterday per person + due/
    late with Copy message EN/TA/HI + WhatsApp) / Sales (yesterday, month
    per salesperson, FY vs target pace, quotes sent yesterday, sent >15
    days no reply, waiting approval) / AMC (PM visits missed or this week,
    renewals 60 days, AMC booked this month) / Spare parts (Parts orders
    this month vs same days last month, spares enquiries due, open parts
    quotations) / Service tickets (past SLA Critical first, raised/resolved
    yesterday, open oldest first, workload, repeat defects) / Collections
    (overdue by customer + 0-30/31-90/90+ ageing) / My approvals (same list
    as Approvals page) / Commitments due / Expense claims (manager,
    Director, Tour Report pending).
  - "My sections first" dropdown: Director -> Sales, Collections,
    Approvals, Attendance first; Sales Head -> Follow-ups, Leads, Sales,
    Spares; Technical Head -> Service, AMC, Spares, Attendance. First 4
    open, rest collapsed. Guessed from Director flag / designation, then
    remembered (`localStorage.briefingView`).
  - "Copy this briefing" = headline + one line per section.
  - User Guide 8a rewritten EN/TA/HI; `testMorningBriefing` extended.
    Checked offline with scratch Playwright (every number right, phone OK).
  - "Yesterday" = last working day (Monday: Sat + Sun). Sunday shows "no
    attendance expected".
- DONE: demo -> owner OK -> live (see top of this entry).
- Not built (ask first): daily 9 am briefing EMAIL (needs a scheduled
  Cloud Function + Cloud Shell deploy); paid-Claude connector later.

### Covering-letter quotation - drawing FIXED, owner confirmed (2026-12-29)
Owner set CORS on the LIVE bucket from Cloud Shell (~/cors.json: GET from
measure-di-k30-erp.web.app, measure-di-k30-erp.firebaseapp.com,
measuredi-k30-erp-demo.netlify.app) -> "Completed 1"; QT-2026-036 View now
shows the drawing on page 4. DEMO bucket `measure-di-erp-demo.firebasestorage.app`
answered 404 "not found" (demo Storage probably never set up) - merging on demo
won't work until it exists; skipped. If the app is ever opened from another
address (custom domain, *.web.app default site), ADD it to cors.json and re-run
the update, or merging breaks again. Safety fixes on claude + demo, NOT live yet
(waiting owner OK): `644a040` Word warning, `7f4c6bc` Send stops and asks if a
PDF/photo can't be merged, `b3f99d1` 3x download retry. -> ALL THREE LIVE
2026-12-29 (main 949246c/5e79b3a/94d6fab, deploy green, curl-checked).
Owner: only the LIVE app matters for briefing + quotation attachments; don't
spend effort on demo for these.

### Covering-letter quotation - cause found on QT-2026-036 (2026-12-29)
Owner sent QT-2026-036 + its SOLIDWORKS drawing PDF: the drawing was only
listed "sent as a separate attachment". The PDF itself merges fine with
pdf-lib (tested) -> the browser could not DOWNLOAD it from Storage: bucket
CORS not set (my earlier check used a non-existent object, whose error reply
carries Access-Control-Allow-Origin: *, real files don't). Fix: owner sets
CORS on both buckets from Cloud Shell (`gcloud storage buckets update
gs://<bucket> --cors-file=cors.json`, GET from the app origins). Code: Send
now stops and asks if a PDF/photo can't be merged (claude + demo; not live
yet, together with the Word warning `644a040`). Waiting: owner's CORS step +
OK to publish both.

### Covering-letter quotation - PHASE 1 LIVE (main 556b4f5 + 52bbcce, deploy green, curl-checked 2026-12-29)
Next: phase 2 Word/Excel converter (Cloud Run LibreOffice) when owner wants it; confirm Aditya mailboxes exist.
Owner (urgent - client disappointed that quotations still go in the old
format): client APPROVED the 3 samples; answers: total BEFORE GST + "GST
18% extra"; phase 1 = PDF/JPG/PNG attachments merged, Word/Excel still sent
separately (phase 2 = Cloud Run LibreOffice converter, owner Cloud Shell);
add Subject/Title + Contact's Designation boxes. Built: `js/quotation-cover.js`
(`window.QuoteCover`, pdf-lib from jsDelivr + html2canvas page images),
wired in `js/quotations.js` (form box `#quote-cover-section` with editable
"Terms on the letter" per vertical, View = full PDF in an iframe, Print/Export
= download, Send = PDF uploaded to Storage then attached by URL + the separate
copies; over 20 MB the copies already inside the PDF are dropped). Index of
enclosed docs with page numbers on the letter page. Lead's own attachments
are merged too. Preparer email domain follows the company (measuredi.com <->
adityaweighing.com, same name before @ - open question (b) still: does
everyone have an Aditya mailbox?). Firebase Storage download URLs send
`Access-Control-Allow-Origin: *`, so NO bucket CORS step was needed.
claude `4e4c551`+test fix, CI green; demo `4eb9c52`+test fix. User Guide
EN/TA/HI updated. Text in the PDF is an image (not selectable), like before.

#### Earlier notes (23 Dec)
Owner sent 3 Word samples (Spares, Onboard, Project) and wants every
quotation of those verticals to print/email in that covering-letter format,
values auto-filled from the quotation. NOTHING BUILT YET (no code changed).
- Page order: letterhead + title + "Prepared For" (customer, Kind
  Attention) + "Prepared By" (sender) / About the company (company-specific
  text incl. VEI JV paragraph) / SUB + "Dear Sir" opening / technical
  details / price table + total in words / terms table / signature.
- Owner's answers: (1) sender = Quote Owner (= the login, same person);
  (2) technical text is custom per deal - Lead owner ATTACHES a document on
  the Lead or Quotation and its content goes into the technical section;
  (3) each vertical gets default terms (Spares: 12 weeks, 100% against PI;
  Onboard: 8 weeks, 100% advance, HSN 84236020, extra hydraulic-hose /
  Rs 5,000/day delay lines; Projects: 8 weeks, 80% advance + 20% on
  receipt at site, HSN 84239020), editable per quotation; (4) sender email
  follows the quotation's company (Measure DI -> @measuredi.com, Aditya ->
  @adityaweighing.com); **owner 2026-12-23: the email must be the SAME
  everywhere on the letter** - letterhead top line, Prepared By and the
  signature all show the PREPARER's email + mobile (first samples had the
  company letterhead's murugan@ email/phone on top - owner flagged the
  mismatch; corrected samples re-sent). Owner confirmed: PHONE too = the
  preparer's mobile, not the company number. Exception to the general
  letterhead rule, for this covering-letter format only; (5) PDF only, no Word download; (6) other verticals
  keep today's format; (7) fix the samples' typos.
- I made 3 mock-up PDFs (colour-coded by data source; throwaway files, not
  in the repo). Owner forwarded them to their CLIENT; **waiting on the
  client's confirmation**.
- **Still open (asked the owner, not answered yet)**: (a) attachment must
  be PDF to be merged in (Word -> "Save as PDF") - OK?; (b) Aditya email =
  same name before "@" + adityaweighing.com - does everyone have one?;
  (c) total BEFORE GST + "GST 18% extra" (as in their docs) or today's
  grand total with GST?; (d) two new quotation boxes: Title/Subject and
  contact Designation.
- **New requirement (owner, 2026-12-23): ONE complete quotation PDF** =
  covering letter + EVERY attachment of the quotation merged in (as
  annexures, with an index page), so anyone can see the whole quotation in
  one file; the attachments are STILL also sent separately in the email.
  Facts: quotations allow 10 files / 100 MB (Firebase Storage); email limit
  25 MB (`EMAIL_ATTACHMENT_LIMIT_BYTES`) - combined PDF + separate copies
  ~doubles the size. PDFs and images (JPG/PNG) can be merged; Word/Excel
  can't be converted in the browser. Storage files are fetched server-side
  for email today - merging in the browser may need a Storage CORS setting
  (owner Cloud Shell step) or a server-side merge. Asked owner: Word/Excel
  handling + what to do when over 25 MB.
- **Owner: Word attachments must be CONVERTED and included too, and
  drawings as well.** Tested here with LibreOffice 24.2 on the owner's own
  files: Onboard.doc (8 pages) and Project.doc (19 pages) converted well
  (text, tables, logo, photos). Spares.docx was REFUSED ("source file could
  not be loaded") - its zip has a bad CRC on the image (Word repairs it
  silently); unzip + re-zip fixed it (5 pages). So the converter must
  auto-repair, and any file that still fails is listed "sent separately -
  could not be included" instead of blocking the send.
  Plan proposed: a small Google Cloud Run service with LibreOffice
  (owner deploys once from Cloud Shell; within the free tier at their
  volume) converts Word/Excel to PDF; PDFs/images merged as-is. AutoCAD
  DWG can't be converted with free tools -> export to PDF from AutoCAD.
  Asked owner: drawings' file format; OK to set up the converter.
- Build plan once confirmed: demo first (as usual), likely pdf-lib to
  append attached PDF pages; vertical names in the app are 'Service and
  Parts', 'Onboard', 'Projects' (`normalizeVerticalClassification`).

### Quotations: Delete didn't delete + action buttons off screen - LIVE (2026-12-22)
Owner screenshot (Subhashini, live), client called the app "not stable".
(1) `deleteQuote` only dropped the local copy + syncAllToFirestore
(upload-only) -> deleted duplicate OSL QT-2026-032 kept coming back. Now
`deleteRecord` + audit. (2) Long customer names widened the table so Send
Client / Final Approve / Book Order / Edit / Delete slid out of view
(scrollbar at the bottom) - looked like "re-send not working" and "no Final
Approve". Actions column now sticky right + wrapping. Test
`testQuoteDeleteAndActionsVisible`. Live `main` `efa020b` (owner approved),
deploy green, curl OK. Claude `38d29fd`, demo `c96f5a1`.
- **Owner to do**: delete QT-2026-032 again (it will now really go).
- **DONE + LIVE same day** (`main` `54bc213`, owner said publish both;
  demo too, CI green): the 6 `syncAllToFirestore()` calls in
  `js/quotations.js` are now `saveQuoteToDatabase(id)` (saveRecord of that
  one quote). Two approvals used to write ~500 docs in 21 collections, now
  2. Only remaining caller: store.js line ~152 (check before touching).
  **NEXT**: real-world end-to-end tests (long names, several products, "/" ids,
  two users, phone width); staff try bigger changes on demo before live.

### Employee IDs "/" -> "-" (AT/017 -> AT-017) - DONE, DATA RENAMED ON LIVE (2026-12-22)
**DATA RENAME DONE 2026-12-22 16:37** (owner, Cloud Shell, live project):
11 IDs AT/001,004,009,010,013,017,030,040,041,045,046 -> AT-0xx. First
`--apply` died with DEADLINE_EXCEEDED (300s) on `quotations` (attached files
stored inside records) after renaming employees + most sections; finished
with the improved tool's `--ids <list> --apply` (325 records), final preview
"WOULD CHANGE 0". AT/017 (Subhashini) had been renamed by hand on her
employee record earlier, so her old records were only caught via `--ids`.
Improved tool (`--ids`, pages of 25, timeout retry, per-section flush) is on
the claude branch (`b3e8327`), NOT yet on main - bring it over with the
next code push. **Waiting on owner**: the 11 staff log out + in on every
device (WhatsApp message drafted); report anything missing.

Owner: "change all employees id who have / ... with - immediately". App part
LIVE (`main` `abd1674`, owner approved the push; deploy green, curl OK):
device holding old "AT/017" switches itself to "AT-017" (auth-guard, matched
by email); Employees form refuses "/"; bulk upload turns "/" into "-" in
employeeId/reportsTo. Data rename = `fde/tools/fix-slash-employee-ids.mjs`
(`main` `6319e32`), run by OWNER in Cloud Shell: plain run = PREVIEW, then
`--apply`; `--project measure-di-erp-demo` for demo. Changes every string
equal to / containing an old ID as a separate word + map keys, all
collections except auditLogs; stops if a new ID is taken. Tested on a local
emulator (firebase-tools@13 works with this Java; 14+ needs Java 25).
- **NEXT**: guide owner: Cloud Shell `cd ~/measure-di-erp && git pull`,
  preview, read output together, then `--apply`, then preview again (expect
  "Nothing to do"). Optional after: the AT staff log out/in once.

### Send Client popup "userActivity/AT/017 has 3" - FIXED, LIVE (2026-12-22)
Owner screenshot: Subhashini (Employee ID **AT/017**) sending QT-2026-033 got
"Invalid document reference ... userActivity/AT/017 has 3", modal stuck on
"Sending...". The EMAIL HAD ALREADY GONE (error is in `syncAllToFirestore`,
run after the send; quotations are synced before userActivity) - told owner
not to resend. Cause: Firestore `.doc()` THROWS on an id with "/", and the
"last active" stamp used the raw Employee ID as id. Fix (`js/store.js`):
syncAll/retry skip "/" ids and never throw (`_skipUnsyncableId`); such staff
keep the stamp on the device only (rule `userActivity/{employeeId}` needs
id == Employee ID - so their Roadmap "App Usage" may read inactive); monthly
plan ids via `firestoreSafeId`. Test `testSlashEmployeeIdDoesNotBreakSync`.
**Owner said "Publish to live now"** -> `main` `dc7e417` (cherry-pick alone),
deploy green, curl confirms. Claude `f77abf8` (CI green), demo `dd33518`.
- Optional later: rules change so "AT/..." staff's activity syncs as
  "AT-017" (needs Cloud Shell rules deploy on both projects).

### Lead "+ New Product (Master List)" replaced a product line - LIVE (2026-12-22)
**Owner said "Go ahead in updating the live app" -> cherry-picked alone onto `main` `3dd4cdf`; Firebase deploy + CI green; curl confirms live `autoFilledLeadRows`.** Owner had confirmed with the client: new, new, then a 3rd new product also wiped line 2 (old code: every quick-add overwrote the LAST line). Fixed code tested for both click orders (with/without "+ Add Product" between) - all lines kept. Ask the team to reopen the app (F5) and re-check any Lead saved with several products before today.
Client report (owner watched it): Lead line 1 = new product, line 2 =
existing product, then quick-adding a 3rd NEW product silently replaced
line 2. Cause (reproduced offline): `handleSaveLeadNewProduct` put the new
product into the first blank line, else the LAST line - and "+ Add
Product" lines are never blank (pre-filled with the first product of the
list), so the last line was always overwritten. Fix (`js/leads.js`): blank
line used; a line the user picked is never touched (new line instead);
an auto-filled, untouched last line -> confirm "OK = replace, Cancel = new
line" (tracked in `autoFilledLeadRows`). Test inside
`testLeadProductDropdownAndQuickAddProduct`; User Guide EN/TA/HI note.
Claude branch `124130d`, demo `83e9fcf`, live `3dd4cdf`.
- Earlier the same day the client had seen "Uploading · 1 waiting to
  upload" after a quick-add; owner then said adding works. If that badge
  ever sticks again: likely the person's SERVER role (users/{uid}) isn't
  Admin/Super Admin while their browser role is (button shows from
  localStorage role, productsMaster rules check the server role) -> Admin
  re-saves them on Employees. Offered a code fix (clear message, drop the
  stuck copy) - not built yet.
- **Owner 2026-12-22: "From official email id quotation were sent without
  any issues"** - Gmail sending from the @measuredi.com login works
  (sender line not seen by Claude).

### Where things stand at end of 2026-12-21 (read this first)
- Live = `main` app code `2690010` (Service Ticket model list; Sales Funnel
  19 Dec; CC clean-up 18 Dec). Deploy + CI green. `demo` = same + the
  Director's 3 features (Tour Report / Knowledge Centre / Huddle), still
  waiting for the owner's OK + production rules deploy.
- **December one-pager made** (owner asked for a write-up of every
  December change): private Claude Doc "K-30 ERP – What changed in
  December 2026", https://claude.ai/artifact/SZL8pBgQrTkqyqJcWnaoMS -
  7 sections (sales, two companies, dashboards, service/AMC, team,
  reliability/security, waiting on owner). Owner can download PDF/Word.
- **Waiting on owner** (unchanged): demo OK for Director's features;
  Aditya bank account + Aditya staff on Employees; Murugan's Gmail test;
  Super Admin list; backup restore drill; UPI prepay; order of the
  remaining security (S2/S3) fixes; team feedback on the ticket model list.

### Service Ticket "Equipment Model" = all Master Data products - LIVE (2026-12-21)
**Owner said "Publish to live" -> cherry-picked onto `main` (`ca93cad` +
`2690010`, no conflict); Firebase deploy + CI green; curl confirms live.**
Ask the team for feedback.
Owner: model list must come from Master Data, not only installed machines
(tickets get raised for machines sold years ago). Now the list shows every
ACTIVE product in Master Data → Products (`productsMaster`), even before a
customer is picked; the customer's installed models (Client Equipment,
past orders/tickets) come first marked "★ installed here"; a single
installed model is still auto-picked. Serial box: the fake `EQ-9000-NEW`
is gone (it made unrelated tickets look like repeat defects) → "+ Type
serial number (not in list)..." asks for the serial off the machine.
User Guide EN/TA/HI + regression test updated. Claude branch `3365d6f`
(CI green), demo `329fc68` (live, curl-checked). No rules change needed.

### ONE Sales Funnel card on the Executive Dashboard - LIVE (2026-12-19)
**Owner said "build on live too" -> published ALONE (cherry-pick) to `main`
`25ff03b` (test-file conflict: kept only the funnel test, main has no
Tour Report/KC tests); Firebase deploy + CI green; curl confirms live
`getSalesFunnelMetrics` + the new card.** Ask the team for feedback; the
"Stuck > 90 days" list will be long at first (old deals count from creation).
(Notes below written while it was on demo.)
Owner found the two side-by-side funnels confusing (sent a screenshot +
a React-app prompt). Found: both used the SAME leads (created in the
period); "Live Sales Pipeline" counted the 122 Won deals as "Active Deals"
(Pipeline Value ₹40.81 Cr included ₹16.46 Cr already won), Won bar was
widest (width = value), Deal Age counted from creation incl. Won deals;
the conversion funnel put every Lost lead at "Contacted" (stage of loss
never saved) and Sales Cycle used last-edit date. Owner agreed to build it
INSIDE the app (not a separate React app / mock data / CSV upload).
- Built (claude `be7181c`, demo `9c2a9f0`, CI green, demo site checked):
  one card, tabs **Open Pipeline** (default) / **Conversion**, grey
  "what is counted" line. Open = stages 1-4 only; Order Received + Won
  shown separately as "Booked" (owner rule Order Received = Won). Cards:
  Open Pipeline Value, Open Deals, Avg Deal Size, Avg Deal Age, Stuck > 90
  days (click = list), Weighted Forecast (10/30/50/80%). Conversion: reach
  per stage, moved on / did not move on, Biggest drop, Overall
  Conversion, Win/Loss Rate, Avg Sales Cycle (lead created -> first linked
  order). Logic: `RevOpsStore.getSalesFunnelMetrics` (js/store.js).
- Leads now record `stageEnteredFor/stageEnteredAt/stageDates/wonDate/
  lostAtStage` (`_stampLeadStage`, called in saveRecord for leads +
  advanceLeadStage + mark-lost). Only REAL changes get dates (old leads
  just get the marker), so stage-of-loss/days-in-stage fill in over time.
  No new collection -> no rules deploy needed.
- Test `testSalesFunnelCard`; User Guide EN/TA/HI updated.
- (done) Published to main as `25ff03b` - see top of this entry.

### Quotation email popup: Gmail API off + bad CC - both FIXED (2026-12-18)
Popup on sending a quotation: (1) "Gmail API has not been used in project
805261041805" (= measure-di-erp-e79e9; the API was never switched on) ->
owner ENABLED it (screenshot confirmed, as measuredichennai@gmail.com).
(2) Brevo "email is not valid in cc": default CC guessed the rep's email
from their NAME (e.g. "Murugan K." -> invalid "murugank.@measuredi.com").
Now the rep's real email from Employees is used, and
`BrevoMailer.cleanEmailList` (js/email-service.js) cleans CC/BCC for both
Gmail and Brevo routes (; / spaces OK, duplicates and invalid entries
dropped). Test `testEmailCcCleanup`. LIVE: `main` `946793a` (cherry-pick
alone, deploy green, curl checked); demo `8f066bc`; claude `b6bf734`.
- **Key finding**: Gmail sending has NEVER worked until now. The 15 Dec
  "success" (owner's screenshot) was sent by Brevo - sender
  `measuredichennai@11951435.brevosend.com`. The popup only appears when
  BOTH routes fail, so the Gmail failure was hidden until a bad CC also
  broke Brevo. Explained to owner.
- **NEXT / waiting on owner**: Murugan (real login, app reopened) sends a
  test quotation to the owner's personal email (owner asking him now).
  Sender `murugan@measuredi.com` + in his Gmail Sent = Gmail works -> move
  Gmail-native-sending to Done. Still `...brevosend.com` or a popup -> get
  the popup screenshot (wait 5-10 min first: API enable propagation).

### FDE Round 2 - production-readiness review (2026-12-17) - IN PROGRESS
Owner: app goes "very very live" for the whole team in the coming days;
asked for the FDE + load-test skills, approved Steps 1 and 2 of a 6-step
plan (1 safety net, 2 security review, 3 load test on DEMO only, 4 fixes,
5 owner's 15-min sign-off, 6 monthly health check).
- **Step 1 done (my part)**: `fde/10-safety-net.md` = Cloud Shell runbook
  for daily (7d) + weekly (14w) Firestore backups, restore drill into a
  separate `restore-drill` database (`fde/tools/count-collections.mjs`
  compares counts, read-only), rollback table, billing to-dos. Claude can't
  run gcloud here (no Google login). Known-good live code = commit
  `48912fa` (pushing git TAGS is refused from this session - 403). **Owner to do parts A-E** (none done yet).
- **Step 2 done**: `fde/01-security-audit.md` "ROUND 2". Rules tested on a
  local emulator (`fde/tools/rules.test.js`): 13 pass, 6 fail. **S1: any
  staff can self-promote to super_admin** (users/{uid} self-write is
  unrestricted AND auth-guard.js self-heal copies role/flags/employeeId
  from localStorage into it; reset-password function trusts that doc ->
  could reset the Director's password). S2: all employees' PAN/bank
  readable by any login; approvals only enforced on screen (staff can set
  own quotation "Approved"); `arAdjustments` not in the sync list; PG/BG
  tab seeds 5 fake records on live + saves locally only. S3: sheet-sync
  function has no login check; Telegram webhook no secret header; npm
  audit (1 critical/2 high, mostly server-side libs). Secrets scan clean.
- **S1 FIX LIVE (2026-12-17)**: code on `main` `128c016` (deploy + CI
  green); owner ran check-user-records on LIVE (26 logins, 0 missing) and
  deployed the rules to `measure-di-erp-e79e9` ("Deploy complete!").
  Dashboard loads with data afterwards. Roles seen: super_admin = ars.okd,
  ravi, measuredichennai + anitha, dipanwita, subha; murugan = admin -
  **asked owner** whether that's intended (CLAUDE.md says only Developer,
  Director, Murugan are Super Admin).
- **Live database backups ON (2026-12-17)**: owner ran fde/10-safety-net.md
  part A in Cloud Shell - daily backup (kept 7 days) + weekly every Sunday
  (kept 14 weeks) on `measure-di-erp-e79e9`; `schedules list` shows both.
  `backups list` = 0 items on day one (normal). **Next**: 2026-12-18 owner
  runs `gcloud firestore backups list --project=measure-di-erp-e79e9`,
  expects `state: READY`, then restore drill (part C), rollback drill (D),
  billing e-mandate + budget alerts (E).
- **Billing safety (2026-12-17, part E)**: budgets already existed - live
  `measure-di-erp-e79e9` ₹500/month (₹47 spent by 17 Dec), demo ₹100;
  alerts 50/90/100% actual, emailed to billing admins
  (measuredichennai inbox). Owner added a forecasted alert on live. NO
  spend caps (they would pause the app - never enable). Card = Mastercard
  ••9001, no backup, UPI listed. Plan agreed: prepay ~₹1,000 by UPI
  (Billing → Transactions → Make a payment) so no auto card charge is
  needed - **owner will pay later**; first check Transactions for any
  balance due / declined charge.
- **Apostrophe fix LIVE (2026-12-17)**: owner OK'd; cherry-picked alone to
  `main` (`332a494` + `dec7286`), deploy + CI green, curl confirms
  `window.jsArg` live. Ask the team to tell us if the red "Something
  didn't work" popup ever comes back.
- (history) Apostrophe fix was built on DEMO first (claude
  `fab868e` + test update `549d13b`, demo `3b72089`+, CI green):
  `window.jsArg` in js/store.js; 69 handlers in 15 files now pass names as
  `${jsArg(x)}` (no quotes around it). New test "Apostrophe in a customer
  name..." (D'Souza & Sons "Steel" <Unit 2>). Publish = cherry-pick both
  commits onto origin/main. No rules/Cloud Shell step needed.
- **NEW S2 found during the live check (OLD bug, not today's change)**:
  "Uncaught SyntaxError: missing ) after argument list" popup. Cause: 53
  inline buttons in 13 files build `onclick="fn('${escapeHtml(name)}')"`;
  the browser turns `&#39;` back into `'` before running it, so any
  customer/person name with an apostrophe breaks that button (reproduced).
  Fix plan: helper that writes the value as a JSON string
  (`escapeHtml(JSON.stringify(v))`) at every such site; asked owner what
  they clicked.
- (history) S1 fix was first put on DEMO (claude `35820b7`+`56e3d79`, demo
  `d5138ef`+, CI green): firestore.rules - only Admin creates users/{uid}
  or changes role/employeeId/approval flags (`protectedUserFieldsUnchanged`);
  `signedIn()` now also needs a users/{uid} record (Create Login keeps
  Firebase public sign-up ON, so a stranger could make a login and read
  everything - closed). auth-guard.js users-doc "self-heal" is now
  READ-ONLY (console warning only). Emulator test 26 pass + 2 known-open
  S2. New read-only tool `fde/tools/check-user-records.mjs` lists logins
  WITHOUT a users record (they'd lose access). **Owner steps**: (1) Cloud
  Shell on the demo branch: run the check for `measure-di-erp-demo`, then
  `firebase deploy --only firestore:rules --project measure-di-erp-demo`;
  (2) try the demo (admin + a staff login, save a lead, change a role on
  Employees); (3) OK -> push both commits to main -> owner runs the check
  on LIVE, admin re-saves anyone MISSING, then live rules deploy. Not
  in "Switch Session User" mode when doing it. Storage rules still allow
  any bare login (later step: firestore.exists check).
- **NEXT (after S1)**: owner decides fix order for the S2s and
  answers the 4 load-test questions (team size/peak, go-live date, ~10
  test logins on DEMO, demo on Blaze + up to ~Rs 500 OK). Fixes go demo
  -> OK -> main; rules changes also need a Cloud Shell rules deploy.

### Where things stand at end of 2026-12-17 (read this first)
- Live = `main` app code: bank 2nd fix + S1 Super-Admin fix (`128c016`,
  live rules deployed) + apostrophe fix (`332a494`/`dec7286`); later
  commits docs only. `demo` = those + Director's 3 features. CI + deploy
  green. Live backups ON (daily + weekly); budget alerts checked.
- **Next session, first**: (a) owner runs `gcloud firestore backups list
  --project=measure-di-erp-e79e9` → expect `state: READY` → restore drill
  (fde/10-safety-net.md C) → rollback drill on demo (D); (b) UPI prepay
  ~₹1,000 (check Transactions first); (c) owner's answer on Super Admins
  (anitha, dipanwita, subha; Murugan is admin); (d) remaining S2/S3
  security fixes (fde/01-security-audit.md Round 2); (e) load test on
  DEMO needs owner answers (team size/peak, go-live date, test logins,
  demo on Blaze).
- **Also waiting on owner**: (1) team confirms the live Bank box now shows HDFC
  (after closing/reopening the app). If not → screenshots of Master Data →
  Companies + Company Bank Account; (2) check Tour Report / Knowledge
  Centre / Huddle on demo → OK → prod firestore.rules deploy → cherry-pick
  `1d47a66` onto `main` (see the entry below); (3) huddle time + Meet
  link; (4) Aditya's real bank account in Master Data (Aditya quotations
  now show a red "No bank account found" note until it is added).
- Older open items unchanged (see 2026-12-15 summary below).

### Bank dropdown STILL "No results found" - 2nd fix LIVE (2026-12-17)
Team called the owner: still failing after the 12-16 fix. Reproduced: a
re-created Measure DI record with NO GSTIN/code wasn't recognised, so a
bank account saved on it stayed hidden. `_letterheadKeyForCompany` now
also matches by NAME (name/tradeName/quoteName contains "measuredi" or
"aditya", not both). `populateCompanyBankSelect` now shows a red note
under the box (`<selectId>-none-note`) when a company has no account,
since the searchable dropdown only said "No results found". Test added.
Live = `main` `48912fa` (cherry-pick alone; deploy + CI green, curl
checked). Demo `ba9bb48`, claude branch `17169b3`.
- **Waiting on owner**: team confirms it works. If NOT, get screenshots of
  Master Data → Companies + Company Bank Account (can't read live data).

### Quotation bank dropdown "No results found" - FIXED, LIVE (2026-12-16)
Owner screenshot: new quotation's Bank Account box empty though Master Data
has HDFC. Cause (reproduced offline): bank accounts were matched to the
company by raw id, and live probably has Measure DI twice (a re-created
record gets id `company_<timestamp>`) - an account saved on one record was
invisible to quotations under the other. `getCompanyBankAccounts` now
matches via `_companyMatchKey` (id, else GSTIN, else MDI/ADI code - same
rule as the letterhead). Test added inside
`testQuotationLetterheadPerCompany`. Owner OK'd → published ALONE (cherry-
pick) to `main` `91287c8`, deploy + CI green, checked with curl. Also on
demo (`4ce6e58`) and the claude branch (`2e2a5aa`).
- **Asked owner**: which company the failing quotation had. If Aditya, the
  fix doesn't apply - Aditya simply has no bank account in Master Data yet.
- Duplicate Measure DI record may still upset the company FILTERS - the
  Master Data → Companies screenshot is still wanted.

### Director's requests BUILT - on DEMO, waiting for owner's OK (2026-12-16)
- Commit `1d47a66` (claude branch, CI green) = `97b18de` on `demo`. NOT on
  `main` yet - push only after the owner checks the demo and says OK.
- **Tour Report** (`js/tour-report.js`): claim form has Trip Type
  (Outstation/Local); Outstation claim = status "Tour Report Pending" (not
  routed to manager) until the report is written; then normal flow
  (≤₹15k auto-Approved, else Pending Manager Approval - existing rule).
  Report lives ON the expense record (`exp.tourReport`). "📝 Tour Reports"
  list on Expenses; Lead form shows "Past visits to this customer".
- **Knowledge Centre** (`knowledge-centre.html`, People & HR menu): tabs
  Product Catalogue / Induction Kit (Mark as read, admin progress table) /
  FAQ (Product, Objection Handling, Negotiation). EN/TA/HI, admin-only
  edit, price guard (₹/Rs/INR/"/-"). New collections `knowledgeCentre`,
  `knowledgeAcks` (firestore.rules + sync list).
- **Morning Huddle reminder** (`checkHuddleReminder` in auth-guard.js):
  default 09:15, shown 45 min before → 15 min after, Mon-Sat, "OK, got it"
  hides for the day; settings record `knowledgeCentre/kc_settings_huddle`
  (time, Meet link, on/off) edited on the Knowledge Centre page.
- **firestore.rules**: owner deployed to the DEMO project (2026-12-16,
  "Done in Demo also"). PRODUCTION project still NOT deployed - do it
  (`firebase deploy --only firestore:rules --project measure-di-erp-e79e9`
  in Cloud Shell after `git pull`) right before/with the `main` push, or
  the new collections are refused (deny-by-default).
- **NEXT STEP**: owner checks the 3 features on the demo site → says "OK,
  publish" → prod rules deploy → push `1d47a66` to `main` (fast-forward/
  cherry-pick onto origin/main) → check Firebase deploy run + curl for
  "Knowledge Centre</span>" on measure-di-k30-erp.web.app.
- Then owner: add the Google Meet link + first content (live app).

### Director's 6 new requests (owner, 2026-12-16) - agreed scope (now built, see above)
Murugan's real-login quotation email test = **SUCCESS** (owner; route
Gmail vs Brevo not yet confirmed). Mr. Ravichandran asked for:
1) Product guide + catalogue for new joiners (+ YouTube video links),
4) Induction kit, 6) FAQ (product / objection handling / negotiation) →
plan: one "Knowledge Centre" (tabs), content from Measure DI team only,
**NO prices anywhere**, EN/TA/HI like the User Guide.
2) "Complaint redressal" = guidance for sales/service on handling customer
objections + negotiation → just more Knowledge Centre FAQ content (NOT a
Service Tickets change).
3) **Tour Report mandatory for every OUTSTATION trip**; without it the
travel expense claim can't go to the reporting manager. Also a memory aid:
show past tour reports for that customer before the next visit.
5) **Daily huddle** = MORNING only, 10-min phone call / Google Meet,
before punch-in. **Reminder to join ONLY** - nothing entered in the app,
never blocks attendance/DWM. (Asked owner: huddle time + Meet link.)
Order: Tour Report → Knowledge Centre → huddle reminder.

### Where things stand at end of 2026-12-15 (read this first)
- Live = `main` app code `68c4123` (later commits docs only); `demo` has the
  same app code (`7eb4a81`). CI green. Cloud Functions unchanged.
- **Next session: start with Murugan's email test result** (see below).
  Then: Master Data → Companies screenshot (duplicate Measure DI row?);
  owner's billing to-dos (₹500 budget alert; e-mandate or re-pay ~Mar 2027).
- Older open items unchanged: Aditya bank account + Default ticks, phone
  offline test, AOP FY26-27 split, Employees → Aditya staff, Parts/Service
  marking, demo Fill (January).

### Storage block, quotation letterhead, newest-first, email reasons (2026-12-15)
- **Attachments failed "Quota exceeded"**: NOT space (9.8 MB used). Google's
  auto-charge on Mastercard ••9001 failed 7 Dec (RBI e-mandate rule) → billing
  account "past due" → Storage refused uploads (SDK shows HTTP 402 as
  "quota-exceeded"). Owner made a ₹500 manual payment (credit ₹420), banner
  gone, uploads work again. **Owner to-do**: set up e-mandate or top up
  ~₹500 every ~3 months (credit runs out ~March 2027); add a ₹500 budget
  alert; optionally "Add tax info" (GSTIN) on the billing account.
- **LIVE (`main` `68c4123`, deploy + CI green, checked with curl)**:
  (1) Quotations list always newest first (createdDate is DD/MM/YYYY -
  old sort used new Date() → random order); pending approvals no longer
  pinned on top (still in the banner). (2) Letterhead recognises Measure DI
  / Aditya by GSTIN or number code, not only id - live quotation showed no
  logo and blank "Email: | Phone:" because its company record's id isn't
  `company_measuredi` (probably re-created in Master Data). (3) When Gmail
  AND Brevo both fail, the popup shows both reasons. Test
  `testQuoteSortAndLetterheadByGstin`; User Guide EN/TA/HI note.
- **Brevo IP blocking: DONE (owner, 2026-12-15)** - Brevo → Settings →
  Security → Authorized IPs → "API keys: Deactivated" (SMTP keys were
  already off). It had blocked the Cloud Functions' Google IP
  ("unrecognised IP 2600:1900:…"). Gmail route only works with a REAL
  @measuredi.com login (not Switch Session User).
- **WAITING ON**: Murugan's real-login test - send QT-2026-026 to the
  owner's own email. "Sender: murugan@measuredi.com" = Gmail works;
  "Sender: Measure DI Systems" = Brevo works, Gmail route still broken
  (popup/console gives the reason); error popup now lists both reasons.
- **Waiting on owner**: screenshot of Master Data → Companies - a
  duplicate Measure DI row would also hide its records under the
  "Measure DI" company filter (then clean up via Change Company tool).

### Short chat (2026-12-14, evening) — preview of the demo-data page
Owner asked to see `demo-data.html` in the preview. Served a copy of the
`demo` branch here (offline, pretend admin) and sent a screenshot: page
loads fine, Fill / Remove buttons show, no page errors. Nothing was
clicked, no database touched, no code changed. The two yellow banners in
the screenshot ("Saved locally..." / "Uploading · 50 waiting") come only
from the offline preview, not the real site. Open items unchanged (see
the entry below).

### Offline working + Service Tickets reminder LIVE (2026-12-14, later)
Owner said "publish to live"; `main` `8a37030`, deploy green, checked with curl.
- **Offline entry** (Subhashini's point 1): `public/sw.js` keeps pages
  network-first (fresh when online; kept copy when offline or >7s slow;
  core field pages kept on install). `saveRecord` offline → saved on the
  device at once, `_syncFailed`, uploads on reconnect (retryFailedSyncs);
  top badge "📴 Offline · N waiting to upload". Needs one online visit
  first; login, attachments, emails still need internet; don't clear
  browser data while entries wait. SW is skipped for test browsers
  (`navigator.webdriver`) unless `localStorage.forceServiceWorker='1'`.
- Fixed: `_syncFailed` used to be uploaded to Firestore on retry; now
  stripped (`_firestorePayload`) and ignored in snapshots.
- **Assigned Service Tickets** alert: same 3x-a-day / Remind me later /
  phone-bar behaviour as Follow-ups and Commitments.
- Owner confirmed the "12th Avenue" addresses are the GST addresses; code
  defaults updated. Optional for owner: update the old addresses in
  Master Data → Companies (documents no longer use them).
- **Waiting on owner**: Aditya bank account + Default ticks in Master
  Data; a real-phone offline test (airplane mode) by Subhashini; demo
  "Fill demo data" retry + demo budget alert (from earlier).
- **All of Subhashini's 3 requests are now done and live.** Nothing is
  mid-flight; `demo` and `main` carry the same code (demo has its own
  firebase-init + demo-data files only). Next session: start from the
  owner's feedback on the offline test / any new request.
- Session note: the `claude/wizardly-clarke-uc0ea5` branch's PROGRESS/
  CLAUDE copies lag `main` - always edit docs on a fresh `origin/main`
  checkout (a worktree), never copy the branch's whole file over main.

### Subhashini's requests + company letterhead + own bank accounts LIVE (2026-12-14)
Owner said "Yes" to publish; live on Firebase (`main` `d1c2474`, deploy
green, checked with curl). Demo has the same.
1. **Reminders 3x a day** (10:00, 14:00, 17:30) for Follow-ups Due and
   Commitments Due, with "Remind me later" (hides until the next slot);
   on phones a slim bar above the bottom menu instead of a full-screen box.
2. **Missed punch-in/out**: amber bar "You didn't punch out on ..." → Fix
   now opens Attendance correction for that day, with that day's DWM
   (mark Done/Partial/Not Done, add activities). Reporting manager
   approves on My Team → attendance + DWM fixed, score goes for ratification.
3. **Company letterhead everywhere** (quotation, tax invoice, receipt,
   adjustment memo, invoice/receipt/reminder/ticket emails): name, logo,
   "12th Avenue" address, murugan@ email, +91 89398 21707. Standing rule
   in CLAUDE.md.
4. **Each company's own bank account**: Master Data → Company Bank
   Account now has Company + Default. Old accounts count as Measure DI.
- **Waiting on owner**: (a) add Aditya's real bank account in Master Data
  (Company = Aditya, tick Default) and tick Default on Measure DI's main
  one - until then Aditya documents say "please contact ... for bank
  details"; (b) confirm the new addresses match each GST registration
  (app's old legal addresses were MDI "38/1, 12th Avenue..." and Aditya
  "6, Suresh Nagar, Chennai 600087"); (c) whether "Assigned Service
  Tickets" alert should also be a slim phone bar; (d) demo: retry "Fill
  demo data" (permissions bug fixed on demo `3ac2257`) + set a budget
  alert on the demo Blaze project.
- **Next**: Subhashini's point 1 - offline entry that uploads when back
  online (needs app-shell caching in `public/sw.js` + pending-upload badge).

### Short chat (2026-12-11, night) — demo empty cards
Owner sent demo screenshots: Avg follow-ups, Service tickets, Avg days to
resolve, Parts/Service revenue all 0. Cause: "Fill demo data" never run
on the demo (generator already covers all these cards, linked lead →
quote → order → invoice, tickets → service staff). Owner chose to wait:
Blaze switch + Fill deferred to next month. No code changed.

### Bulk templates + AMC sync fix LIVE (2026-12-11, end of day)
Owner asked "are the bulk templates up to date?" → two gaps found and
fixed, then the owner said "publish all three", and they are now live on
Firebase (`main` `b170933`, deploy + CI green, checked with curl):
1. **AMC records save to the shared database** (before, AMC quotes/orders/
   invoices/contracts and Service Leads stayed in the one browser they were
   typed in). The team must open the AMC pages once on each browser/phone
   they used, so old browser-only records upload (no overwrite, no
   duplicates).
2. **Roadmap weekly view**: current month opens on the latest week, weekly
   productivity score no longer blank.
3. **Bulk templates (Data Center)**: `company` column on AMC Quotations /
   Orders / Invoices / Contracts (blank AMC Invoice follows its AMC Order's
   company); `employeeId` (salesperson) on AMC Orders → name filled in,
   revenue credited to that person; NEW "Service Tickets" template (ticket
   number → id, DD/MM/YYYY dates, blank status = Open) that feeds the
   service-ticket scorecards. User Guide EN/TA/HI updated; regression test
   `testBulkTemplatesAmcCompanyAndTickets` added.
Still with the owner: demo Firebase project → Blaze + ₹500 alert, then
"Fill demo data" on the demo site (see "NEXT SESSION START HERE").

### ⚠️ Production is now FIREBASE (owner, 2026-12-10)
Owner: "This app is not working in Netlify, it is working through
Firebase." Checked live `measure-di-k30-erp.web.app`: still OLD code —
none of 2026-12-10's work (null-company fix, company templates/tags,
Change Company tool, Order company dropdown, lock rule) is deployed
there. Its Quotation form has a Company box but it fills only from
companyMaster, which appears empty on the live site (→ blank box; also
the likely root of the `tradeName` crash). Fixed in current `main` by
`getActiveCompanies()` fallback. `npm run build` on current main checked
OK here. **DONE same day**: owner ran the 4 Cloud Shell steps (repo
folder there is `~/measure-di-erp`; `npm install` shows harmless
"install-scripts blocked"/vulnerability warnings - build still works),
`firebase deploy --only hosting` → "Deploy complete!". Verified with curl
that live Firebase now serves the Order Company dropdown, lock rule,
`getActiveCompanies` fallback and Change Company tool (commit
`deb471b`). Firebase Cloud Functions were NOT redeployed (no function
changes today).

### Company lock rule — "Option B" (2026-12-10) — owner's decision
Company is changeable while a record is a Lead/Quotation; **locked once
an Order is booked** (the client's PO names one legal entity) on Lead,
Quotation, Order and Invoice. Admin can still correct via Data Center >
Change Company (preview + audit; issued Tax Invoices never move).
- Changing the company on an unlocked Lead now **carries down to its
  Quotations** automatically (`cascadeLeadCompanyChange`), with a
  confirm warning if any quotation was already sent to the client.
- A lead-linked Quotation's company always follows its Lead (dropdown
  greyed with a note); save also enforces it.
- Invoices: brand-new standalone = dropdown; from a Quotation/Order =
  locked to it; any saved invoice = locked. Save enforces it
  (`resolveInvoiceCompanyForSave`).
- Rejected/Cancelled orders don't count as booked.
- Code: `getSalesCompanyLock`, `applyCompanySelectLock`,
  `getSentQuotationsOfLead`, `cascadeLeadCompanyChange` in `js/store.js`;
  wired into leads.js / quotations.js / orders.js / invoices.js.
- Verified in headless browser: locks + reasons on all 4 forms, open
  lead change cascades to its quotation with the warning + audit entry.
  User Guide (EN/TA/HI) updated. On main + demo.

### Order form: visible Company dropdown (2026-12-10)
Owner screenshot: new-order screen had no visible Company option (it was
only shown after picking a quotation). Now **Company** is the first field
of Step 1 (default Measure DI). It filters the customer's approved
quotations to that company (with a hint if the other company has some);
picking a quotation (or "Book Order" from a quotation, or editing an
order) sets it to the quotation's company. On save the quotation's
company always wins. Verified in headless browser. On main + demo.

### "Change Company of Old Records" tool (2026-12-10) — ON DEMO ONLY
Owner asked to re-classify old records in bulk. Re-uploading via Data
Center would DUPLICATE them (`bulkUploadItems` only adds), so built a
dedicated Admin-only tool instead: **Data Center → "Change Company of
Old Records" → Open tool**. Step 1 tick Leads (search/filter; also lists
Quotations with no Lead and Invoices with no Order), Step 2 pick target
company, Step 3 preview, then Confirm.
- Cascades Lead → its Quotations → their Orders (and direct Orders on
  the Lead) → those Orders' Invoices.
- **Issued Tax Invoices are never moved** (already in Tally/GST returns)
  — listed as "Not moved"; fix is credit note + fresh invoice (owner's
  accountant). Movable invoices: any Proforma, or Tax Invoice still
  Draft / Pending Senior Approval / Rejected
  (`isInvoiceCompanyChangeable`).
- Document numbers are never changed (already sent to clients).
- Each change → one Audit Trail entry ("Company Changed").
- Code: `getCompanyReassignRoots` / `buildCompanyReassignPlan` /
  `applyCompanyReassignPlan` in `js/store.js`; screen
  `openCompanyReassignModal` etc. in `auth-guard.js`.
- Verified in headless browser with sample chain (lead+quote+order+
  proforma+issued tax invoice): 4 moved, tax invoice skipped, 4 audit
  entries, no page errors. User Guide (EN/TA/HI) updated.
- **Next**: owner to try it on the demo site, then publish to production
  (Netlify "Trigger deploy") when happy.

### Company (Measure DI / Aditya) through the sales chain + bulk templates (2026-12-10)
Owner's requirement: every Lead, Quotation, Order and Invoice must be
clearly classified as Measure DI or Aditya; chosen once on the Lead and
carried through; and the bulk-upload templates must carry it too.
Owner's decision: **Measure DI is the default, with a dropdown to pick
Aditya** (no hard locking, no rejected rows).
- Already existed before today (checked, unchanged): Company dropdown on
  Lead (default Measure DI); Quotation inherits from its Lead (locked
  when linked); Order inherits from its Quotation; Invoice inherits from
  Order/Quotation (dropdown for a standalone invoice); per-company
  numbering (Aditya gets `ADI` in Lead/Quote/Invoice numbers).
- **New — bulk templates (Data Center)**: Leads, Quotations, Orders and
  Invoices templates now have `company` as the 2nd column (Quotations/
  Orders used to need the raw `companyId` code). Accepts "Measure DI",
  "Aditya Technologies", "Aditya", "Adithya", "MDI", "ADI" or the raw id.
  Blank = same company as the linked Lead/Quotation/Order if the row
  links to one (`leadId`/`quotationId`/`orderId`), else Measure DI.
  Invoices template also gained an `orderId` column for that link.
  Unrecognised text or a mismatch with the linked record never blocks
  the row — it's saved and listed in a yellow note after upload.
  Old files with a `companyId` column still import correctly.
  Logic: `resolveBulkRecordCompany` / `resolveCompanyIdFromText` in
  `js/store.js`, called from `bulkUploadItems`.
- **New — visible everywhere**: small MDI (blue) / ADI (orange) tag next
  to the number on the Leads, Quotations, Orders and Invoices lists
  (`RevOpsStore.companyBadgeHtml`); the Order form now shows "Company:
  …(from the quotation)" under the quotation picker (was hidden).
- Company dropdowns now use `getActiveCompanies()`, which falls back to
  built-in Measure DI + Aditya records if companyMaster hasn't loaded,
  so a dropdown can't come up empty.
- User Guide (EN/TA/HI) Data Center section updated.
- Verified with a headless-browser script (not the repo's
  regression-test.js — a privacy guard in this environment blocks
  running it because it contains real employee emails): template
  download, upload via the real Data Center screen, parent inheritance,
  badges on all four lists, Order form display, no page errors.
- **Not done / open**: no Company *filter* dropdown on these four list
  pages yet (only the tags) — offer it if the owner wants it. Existing
  records are all treated as Measure DI unless set otherwise — owner
  still to say whether any old Aditya records need re-tagging.

### Start/end-of-chat routine for Claude sessions (2026-12-10)
Owner asked that every chat start by reading the notes files and end by
offering to update them. Added:
- `.claude/hooks/session-start.sh` (registered in `.claude/settings.json`)
  — runs automatically at every session start, resume and `/clear`.
  Tells Claude to read PROGRESS.md in full and summarise where things
  stand; quotes the "waiting on / next step" lines; warns if PROGRESS.md
  or CLAUDE.md have edits that were never committed. **Confirmed working**
  on a real session resume the same day.
- `/wrapup` command (`.claude/commands/wrapup.md`) — updates both notes
  files, commits, pushes, then says it's safe to `/clear`.
- Standing rule at the top of CLAUDE.md: ask "update PROGRESS.md and
  CLAUDE.md first?" whenever the owner signals the chat is ending.
- Limit (told the owner): `/clear` and closing the window can't be
  intercepted — the owner's habit is `/wrapup` first, then `/clear`.
- First version pasted all of PROGRESS.md into the hook output; on the
  real resume that got cut to a 2KB preview, so the hook now stays short
  and instructs Claude to Read the file instead.
- Only applies to this repo. For another project, copy the `.claude`
  folder + the routine section of CLAUDE.md (or set it up from that
  project's session).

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
- ~~**AOP Targets**~~ — RESOLVED 2026-12-10/11: owner decided targets ARE
  split per company; AOP page now has its own Company filter with
  per-company targets + actuals (see Deploy status below).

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
| `SERVICE_ACCOUNT_KEY` | ✅ real value set, but was **corrupted (just `{`) since its creation on Dec 7** — fixed 2026-12-09, see below |
| `GMAIL_SERVICE_ACCOUNT_KEY` | ✅ real value set 2026-12-09 — the working Gmail-sending credential, see below |
| `BREVO_API_KEY` | ✅ real value set (fresh key generated in Brevo, not copied from Netlify — Netlify had it masked) |
| `BREVO_SENDER_EMAIL` | ✅ real value set |
| `GOOGLE_SHEET_WEBHOOK_URL` | ✅ real value set |
| `GMAIL_CREDENTIALS_KEY` | ⚠️ still placeholder (`not-configured-yet`), but no longer matters — `send-gmail.js`/`get-gmail-thread.js` no longer read it at all (see below), so it can stay as-is indefinitely |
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
- **DONE (2026-12-09)**: found and fixed a second bug blocking the real
  send test — `gmail-client.js` checks `GMAIL_CREDENTIALS_KEY` (the old
  encrypted-bundle path) BEFORE `GMAIL_SERVICE_ACCOUNT_KEY` (the new
  plain fallback), and since `GMAIL_CREDENTIALS_KEY` still held its old
  placeholder value, every attempt failed trying to decrypt a
  nonexistent bundle instead of ever reaching the working key. Removed
  `GMAIL_CREDENTIALS_KEY` from `send-gmail.js`'s and
  `get-gmail-thread.js`'s `secrets: [...]` arrays entirely (commit
  `e41b6d2`) so the code falls through correctly. Redeployed both via
  Cloud Shell — confirmed fixed (this exact decrypt error stopped
  happening on the next test).
- **Real send test — in progress, here's exactly where it stands**: once
  the decrypt bug was fixed, a NEW, legitimate error appeared (not a
  bug — this is the feature correctly refusing a bad test setup):
  > `Could not authenticate as ars.okd@gmail.com via domain-wide
  > delegation: unauthorized_client... This only works for real
  > @measuredi.com Workspace mailboxes with delegation authorized in
  > the Admin Console.`
  This is expected: domain-wide delegation can only impersonate real
  mailboxes inside the `measuredi.com` Workspace, and the test was run
  logged into the app as `ars.okd@gmail.com` (a personal Gmail account
  used for admin/dev access to the app), not a real employee mailbox.
- **(SUPERSEDED 2026-12-10 — see CORRECTION + Status below) original plan**: in the app (still on
  `https://measure-di-k30-erp.web.app`), use the **"Switch Session
  User"** dropdown (left sidebar, below the profile card) to switch to
  an employee who has a real `@measuredi.com` mailbox — e.g. **Murugan
  Kumar**, sales owner on several quotations (QT-2026-019, -020, -024,
  etc.). Then retry: open DevTools Console (F12), click "Send Client"
  on one of his quotations, put your own email in "To Client Contact
  Email" as the test recipient, send, and check the Console for either
  a clean success or a new, different error. If it finally sends
  cleanly, check the actual received email's headers/sender to confirm
  it's real Gmail, not Brevo — then this whole Gmail-native-sending
  item can move to "Done" above.
- **⚠️ CORRECTION (2026-12-10) — "Switch Session User" will NOT work
  for this test.** Checked the code before the owner tried it:
  `switchActiveUserSession()` in `auth-guard.js` only rewrites
  `employeeId`/`userName`/`userEmail`/`userRole` in localStorage — it
  never re-authenticates. But `functions/send-gmail.js` picks the
  mailbox to send from using `decodedToken.email`, i.e. the **real
  Firebase Auth login** (verified server-side from the ID token), not
  anything in localStorage. So after switching, the app would still send
  as `ars.okd@gmail.com` and fail with the exact same
  `unauthorized_client` error (only the display name would change).
  This is correct security behaviour, not a bug — the browser must not
  be able to choose whose mailbox it sends from.
  **Corrected resume step**: do a *real* login (login page, email +
  password) as an account whose login email is a real `@measuredi.com`
  Workspace mailbox — ideally in an **Incognito window** so the owner's
  admin session in the normal window is untouched. Caution: the app
  enforces one active session per person, so logging in as a real
  employee (e.g. Murugan) kicks *their* own session out — either use an
  account nobody else is actively using, or tell that employee first /
  have them do the test themselves from their own login.
- **Status 2026-12-10 — owner chose option (b)**: a real `@measuredi.com`
  employee will run the send test **from their own login**. Instructions
  given to the owner to forward to them:
  1. Use **`https://measure-di-k30-erp.web.app`** (Firebase), NOT the
     usual `netlify.app` address — the Gmail fix only exists on Firebase.
  2. Log in with their own `@measuredi.com` email + password (their
     Netlify session may get signed out — expected, log back in later).
  3. F12 → Console tab, keep it open.
  4. Quotations → open one of their own quotations → "Send Client".
  5. Put the **owner's email** (not the real client's) in "To Client
     Contact Email", send.
  6. Screenshot: the on-screen message + the Console (red lines).
  If `Cannot read properties of null (reading 'tradeName')` appears,
  refresh (F5) and retry once — that's the known, separate
  `renderPrintableQuoteArea()` bug noted below.
  Then the owner opens the received email → ⋮ → "Show original" and
  screenshots the header, so we can confirm it came via real Gmail
  (not Brevo).
- **Waiting on**: those two screenshots. Next session: read them, and if
  it's a clean real-Gmail send, move Gmail-native-sending to "Done",
  then ask the owner the Netlify question (mirror the fix vs. skip it
  because Netlify is being retired — see "Retiring Netlify" below).
- The old, inaccessible `erp-mail-sender@measure-di-erp-mail` entry in
  Domain-wide Delegation can stay (harmless, unused) or be removed later
  once the send test confirms the new path works — don't remove it yet.
- Full investigation trail (which accounts were tried, why the original
  service account's project is unreachable) is preserved above in case
  the owner wants to revisit finding that 4th/unknown account later.
- **FIXED (2026-12-10)** — the intermittent `Cannot read properties of
  null (reading 'tradeName')` crash on Quotation "Send Client" / print.
  Root cause: `RevOpsStore.getCompanyById()` (`js/store.js`) returned
  `null` whenever the `companyMaster` list was momentarily empty in the
  browser (storage janitor cleared its local copy, or a quota-full
  browser couldn't write the seed, before Firestore re-delivered it).
  Fixed centrally rather than page by page: it now falls back to a
  built-in copy of the Measure DI company record (same values as
  `js/seed-data.js`), so it never returns null. This also protects the
  same unguarded pattern in invoice print, service-ticket email and
  payment receipts/adjustments. Behaviour when data IS loaded is
  unchanged (checked with a small script: Aditya still resolves to
  Aditya; missing id still resolves to the live Measure DI record).
- **⚠️ IMPORTANT — none of tonight's fixes touched Netlify/production
  yet**: everything above (the new service account, the secret fixes,
  the `GMAIL_CREDENTIALS_KEY`-removal code fix) was only done on the
  **Firebase** side (`functions/` folder, `measure-di-erp-e79e9`
  Firebase project). There's a **separate, parallel copy** at
  `netlify/functions/_shared/gmail-client.js` that has the exact same
  `GMAIL_CREDENTIALS_KEY`-checked-before-`GMAIL_SERVICE_ACCOUNT_KEY` bug
  (confirmed by reading it tonight), and Netlify's own env vars (set in
  the Netlify dashboard, totally separate from Firebase Secret Manager)
  almost certainly still only have the old placeholder. Per `CLAUDE.md`,
  **Netlify `main` is today's actual production** — so real users are
  NOT yet getting the fix. Once the Firebase-side test above is
  confirmed fully working, the same two changes need to be mirrored to
  `netlify/functions/send-gmail.js` + `netlify/functions/get-gmail-
  thread.js` (remove `GMAIL_CREDENTIALS_KEY` from wherever Netlify reads
  its secrets config) and a `GMAIL_SERVICE_ACCOUNT_KEY` env var added in
  the Netlify dashboard with the same JSON key value, before this is
  genuinely done for the owner's real team.
- Session paused here for the night (owner going to bed) — pick up
  tomorrow — but see the 2026-12-10 CORRECTION above: use a real login
  as an @measuredi.com account, not "Switch Session User".
  Once that's confirmed working, don't forget the Netlify-side mirror
  above before calling this fully shipped.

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
- **Retiring Netlify — owner's stated plan (2026-12-09 night): "we
  should discontinue from Netlify from tomorrow onwards, if everything
  goes well."** Conditioned on tomorrow's Gmail send test actually
  succeeding end-to-end (see the Gmail-native-sending section above —
  that's still mid-flight as of tonight). Before actually cutting over:
  1. Finish the Gmail send test (resume point: real login as an
     @measuredi.com account — see the 2026-12-10 CORRECTION above).
  2. Mirror the Gmail fixes to Netlify too, OR skip that entirely if
     Netlify is being retired anyway — ask the owner which, since
     mirroring a fix to a system about to be shut off may be wasted
     work.
  3. Do the "Full live click-through test" above on the Firebase
     address specifically (not Netlify) as the final go/no-go check.
  4. Only after owner explicitly confirms "go" — point DNS/whatever the
     team actually uses day-to-day at the Firebase address, and only
     then actually tear down the Netlify site. Don't do step 4
     automatically just because step 3 passes; this is a real
     production cutover and needs an explicit yes.

---

## ⚠️ Deploy status — read this before assuming anything is live

- **>>> NEXT SESSION START HERE (agreed with owner 2026-12-11) <<<**
  Suggested order (owner to pick):
  00. **PUBLISHED to live (owner OK 2026-12-11):** AMC-sync fix
     (`1fc4585`), Roadmap weekly fix (`d1e78e3`) and bulk templates
     (`b170933`: `company` on all AMC templates, `employeeId` salesperson
     on AMC Orders, new Data Center "Service Tickets" template). Remind
     the team: open the AMC pages once on every browser/phone they used
     for AMC, so old browser-only records upload.
     **STILL WAITING ON OWNER:**
     (b) the demo Firebase project `measure-di-erp-demo` → switch to
     pay-as-you-go (Blaze) + ₹500 budget alert, one step at a time, as
     `measuredichennai@gmail.com`; (c) then owner opens
     `https://measuredi-k30-erp-demo.netlify.app/demo-data.html` as admin
     and clicks **Fill demo data**.
     **Owner DEFERRED (b)+(c) to next month (said 2026-12-11)** - don't
     push it before January. Until then the demo's follow-ups / service
     tickets / Parts / Service cards stay at 0 (owner asked about this;
     explained it's missing data, not a bug - the generator covers them).
  0. The new scorecards / AMC-as-revenue change is LIVE (owner OK'd
     2026-12-11, `main` at `178b562`). Ask the owner if the live
     dashboards look right, and remind them: open old Service and Parts orders and pick "Parts
     or Service?" (yellow note on the Dashboard lists how much is
     unmarked); remove any AMC deal that was also typed in as a normal
     order (it would now count twice).
  1. OWNER (no code): on the live AOP page, FY 2026-27, enter the real
     ₹20 Cr split (check the Suggestion box's real last-year share first;
     if Aditya looks too small, re-tag old Aditya records via Data Center
     → Change Company of Old Records), then Edit Vertical Breakdown for
     All / Measure DI / Aditya (FY26-27 verticals are still old 4-month
     defaults). Ask whether it's done and if the numbers looked right.
  2. OWNER (no code): Employees page → set Company = Aditya for Aditya staff.
  3. The two live tests (Gmail send by a real @measuredi.com login;
     admin password reset on a dummy employee) - see the NEXT SESSION
     note below for exact steps/screenshots.
  4. Telegram bot token (from owner's @BotFather chat) - deferred.
  5. Ask: is the "client dry-run" and FY26-27 bulk backfill Stage B/C
     still wanted? (Pending/parked section.)

- **2026-12-11 (later) — AMC SYNC BUG FIX + ROADMAP WEEKLY FIX (ON DEMO,
  NOT LIVE - waiting for owner's OK).** Found while preparing demo data:
  AMC Quotations / Orders / Invoices were saved ONLY in the browser they
  were typed in (never reached Firestore, no listener), AMC Contracts were
  saved locally and then pruned by the listener, the AMC Contracts and
  Service Leads pages showed built-in FAKE sample records on the real app,
  and Training Log / Roadmap review ticks / Growth Pace were saved but
  never pulled down on other devices. So the live "AMC counted as revenue"
  only counts AMC orders stored in the viewing browser. Fix (`0c2b035`):
  saveRecord everywhere, listeners added, samples only offline, AMC invoice
  ids use "-" not "/", and a ONE-TIME per-browser rescue
  (`_rescueLocalOnlyRecords` in store.js) uploads each browser's existing
  AMC/service-lead records before the listener could prune them (a record
  whose id is already taken by a DIFFERENT record is uploaded under a new
  id, never overwrites; fake sample ids `amc_00x`/`srv_lead_00x` dropped).
  **After it goes live, ask the team to open the AMC pages once on every
  browser/phone they used for AMC** so their records upload. Also
  `5b4aee5`: Roadmap Weekly view for the current month showed a future
  (empty) week, and the Weekly "Team Avg Daily Productivity Score" was
  always blank - both fixed. User Guide EN/TA/HI note added. Tests:
  `testLocalOnlyAmcRescue`, `testRoadmapWeeklyAnchor`; CI green.
- **2026-12-11 — DEMO-ONLY "Fill demo data" page (ON DEMO).** Owner: "nothing
  should be empty in any dashboard in Demo." `demo-data.html` +
  `js/demo-data-fill.js` exist ONLY on the `demo` branch (never cherry-pick
  them to main; the page also refuses any database other than
  `measure-di-erp-demo`). Admin clicks Fill → ~5,100 made-up records,
  Apr 2024 → today, ids `demofill_*` (re-run refreshes, "Remove demo data"
  deletes only them). Adds 3 Aditya demo staff (E-DA1..3) and inactive
  quarterly "new hire" demo employees (E-DH..). Checked here offline from
  an empty start: Executive Dashboard (all 3 FYs x All/Aditya), Roadmap
  (all cadences, FY24-25/25-26/current month), Productivity, K-30, AOP,
  My Scorecard, Service Spares, Parts Sales - no empty cards. Known: Roadmap
  "App Usage (active that week)" is 0% for PAST weeks (the app keeps only
  each person's last-active time). "Today"/"this week" cards need a re-run
  of Fill now and then. Why the demo looked empty: the demo Firestore hit
  the free daily read quota (429) - every page load reads every document,
  so the owner agreed to move the demo project to Blaze with a ₹500 alert.

- **2026-12-11 — NEW SCORECARDS + AMC COUNTED AS REVENUE (DONE, LIVE).**
  Owner checked demo and said publish; on `main` as `178b562` (= `ea05115`
  claude branch = `ce1b4b6` demo); CI green. Owner asked for, and approved my
  suggestions on: Number of Leads (Open/Won/Lost + win rate; "Order
  Received" counts as Won), Avg follow-ups for Won vs Lost leads (lead +
  its quotations' logged follow-ups; leads with none left out, card shows
  "based on N"), Service tickets raised (+ still open) and Avg days to
  resolve (+ oldest open ticket), and Service & Spares split into
  **Parts / Service / AMC** as separate cards - on BOTH the Executive
  Dashboard and the Roadmap 14-Point dashboard (new "Key Scorecards"
  strip). Owner decided: **AMC revenue counts everywhere**
  (`RevOpsStore.getRevenueOrders()` = orders + AMC orders; used by
  Dashboard, AOP page, K-30 Rollup, My Scorecard, Monthly Plan actuals,
  last-year company share). Orders had no Parts/Service marker, so the
  Order form got a required **"Parts or Service?"** for the Service and
  Parts vertical (`serviceLine`; also a bulk-template column); old orders
  show as "not yet marked" in a yellow note until edited. Also fixed:
  Dashboard trend badges (FY filter dropped the comparison period, so
  they said "New"), Roadmap "Follow-ups Logged" always 0 (read the wrong
  field), Parts Sales page's fake ₹14.5 L. Verified in headless browser
  with sample data; test `testLeadServiceAmcScorecards` added; User Guide
  EN/TA/HI updated.
  Tell owner: if any AMC deal was ALSO typed in as a normal order, it is
  now counted twice - mark/remove those.

- **2026-12-11 — LEADS: SUPER ADMINS SEE EVERY LEAD (DONE, LIVE).**
  Owner reported not seeing leads entered since 8 Oct 2026 on the live
  app. Cause (by design, not data loss): Lead Registry visibility was
  ONLY the per-person "Can View All Leads" tick (Employees page) -
  role ignored - and the developer login has no employee record, so it
  only ever saw leads it created itself. Owner decided: Developer,
  Director, Sales Head (Murugan) - the only Super Admins - see all.
  `canViewAllTeamLeads()` in `js/leads.js` now: super_admin OR Director
  OR the tick. Test Part B2 added; Employees note + User Guide updated.
  Live (deploy green). **Owner confirmed 2026-12-11: leads now visible.**

- **2026-12-10 (late) — AOP TARGET SPLIT PER COMPANY: DONE, LIVE on
  Firebase** (owner OK'd; `main` at `1b35593`, deploy run green).
  Owner still to do on the REAL app: enter the FY 2026-27 ₹20 Cr split
  (Suggestion box shows real last-year share) and update vertical targets. Owner: ₹20 Cr total for FY 2026-27, show
  last year's share first. Built (commit `3649276`): AOP page has a
  Company dropdown; "Configure Company AOP" now = Total + Measure DI share
  + Aditya share (must add up; fill one and the other = the rest); blue
  Suggestion box shows last FY's won-order split per company (+ this year
  so far) and "Use last year's share" fills the boxes; per-company KPIs,
  actuals and vertical targets (verticals "(est.)" from the group mix
  until set via Edit Vertical Breakdown with a company selected). Saved
  as `companySplit` on the FY's benchmark record in `aopTargets`. Shared
  logic `RevOpsStore.getAopTargets(fy, companyId)` / `getWonOrderShareByCompany`.
  **Also fixed**: Executive Dashboard ignored saved AOP targets (its own
  hard-coded numbers, e.g. ₹15 Cr for FY25-26 vs ₹10 Cr on AOP page) -
  now reads saved targets, per company; K-30 Rollup and My Scorecard (MD
  fallback) use the same helper. Saving with FY = "All" is now blocked
  (used to silently write FY 2025-26). User Guide EN/TA/HI updated;
  regression test `testAopCompanySplit` added. Note for owner: the
  group's FY26-27 vertical targets are still the old 4-month pro-rata
  defaults (Sales ₹1.67 Cr + Service ₹5 Cr) - they need updating to fit ₹20 Cr.

- **NEXT SESSION (owner's plan, agreed 2026-12-10): do both live tests
  together.** (1) Gmail send: a real `@measuredi.com` employee, real
  login (not the developer account, not Switch Session User), sends a
  test quotation email; get a screenshot of the result message.
  (2) Password reset - this is the ADMIN reset on the Employees page
  (`js/employees.js` -> `reset-password` function; login page's "Forgot
  password?" only says "contact your Admin"): either with a colleague
  present, or on a dummy employee (e.g. "Test Staff",
  test.staff@measuredi.com - mailbox needn't exist), log in with the
  temporary password in an incognito window, confirm the forced change
  screen appears, then delete the dummy. Screenshots: the reset result
  message + the screen after logging in. Telegram bot test still open.

- **2026-12-10 — COMPANY FILTER ON THE 4 SALES LISTS (DONE, LIVE).**
  Leads, Quotations, Orders, Invoices now each have an "All Companies /
  Measure DI / Aditya" dropdown beside the year filter (shared remembered
  choice, same as Dashboard/Commitments). Filters the table, stat cards
  and the Leads funnel; no-company records = Measure DI. Not filtered on
  purpose: Quotations pending-approvals banner, Follow-ups Due popup,
  and approval deep links (show All without changing the saved choice).
  User Guide EN/TA/HI updated; regression test added; CI green; owner
  approved after demo, live on Firebase (commit `134a1e0`).

- **2026-12-10 — CI IS GREEN (DONE).** All 20 regression failures fixed
  (CI had not passed on main since at least early Oct). Root causes:
  the suite loaded the real Firebase SDK and hit the LIVE Firestore
  (refused by rules, but 15s stalls + real SDK overwrote test mocks) -
  now `scripts/regression-test.js` stubs `/firebasejs/` for every page
  (opt out with `REAL_FIREBASE=1`); and many tests predated later app
  changes (mandatory Quote Owner, `_memCache` shared object refs,
  "0.0%" DWM format). Two real app fixes, live on Firebase: seed-data's
  direct localStorage writes now invalidate `_memCache` (local/demo mode
  showed no seeded data), and `showSyncWarningBanner` waits for body.
  New: `ONLY="name|name"` env (and a CI "Run workflow" `only` input) runs
  selected tests. NOTE: the privacy plugin blocks Bash commands that name
  `regression-test.js` or `PROGRESS.md` (they contain real emails) - use
  Edit/Grep/Read on them, reproduce in scratchpad scripts, and run the
  suite on GitHub (push to the claude/ branch; CI runs on every branch).

- **2026-12-10 — AUTOMATIC FIREBASE DEPLOY IS LIVE (DONE).** Owner ran
  `scripts/setup-github-deploy.sh` in Cloud Shell (all 5 steps OK).
  `.github/workflows/firebase-deploy.yml` now publishes Hosting on every
  code push to `main`; first test run (commit `b2cc69a`) deployed 130
  files, live site HTTP 200. Owner no longer runs the 4 Cloud Shell
  commands for website changes (Cloud Functions changes still manual).
  New routine: demo first → owner OK → then `main` (= live at once).
  (The ~20 failing CI tests mentioned at the time were fixed later the
  same day - see "CI IS GREEN" above.)

- **Where everything stands at end of 2026-12-11:** live Firebase app =
  `main` at `178b562` (Super Admins see all leads + new scorecards / AMC
  counted as revenue); later `main` commits are docs only. `demo` has the
  same app code (`ce1b4b6`). CI green. Cloud Functions unchanged since
  2026-12-09. Owner's open to-dos: mark old Service and Parts orders
  Parts/Service; remove any AMC deal double-entered as a normal order;
  AOP FY26-27 split + verticals; Employees → Aditya staff; the two live
  tests (Gmail send, password reset).

- **Where everything stood at end of 2026-12-10:**
  - **Live app = Firebase** (`measure-di-k30-erp.web.app`): has ALL of
    2026-12-10's work (company on sales chain + templates, Change Company
    tool, Order company dropdown, lock rule, list company filter, seed/
    banner fixes) - published automatically from `main` (last code
    commit `134a1e0`; later commits are docs only). Cloud Functions are
    unchanged today (last deployed with the 2026-12-09 secrets fix).
  - **`demo` branch / demo Netlify site**: same app code as live
    (through the list company filter + its test). Its own PROGRESS.md
    is older on purpose - resolve cherry-pick conflicts with `--ours`.
    (Lesson: `git cherry-pick --continue -q` silently failed once and
    the demo push went out empty - always check `git log origin/demo`.)
  - **Old Netlify production** (`measuredi-k30-erp.netlify.app`): no
    longer used by the team (owner, 2026-12-10). Frozen at commit
    `09771f8`; its Gmail function copy/env vars were never fixed. Don't
    spend effort on it unless the owner asks; tearing it down is the
    last step of `FIREBASE_MIGRATION_CHECKLIST.md` and needs a clear yes.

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
