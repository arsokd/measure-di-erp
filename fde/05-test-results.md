# Test Results — K-30 ERP (Measure DI), TEST ONLY engagement
Date: 2026-11-22

## 1. Full automated regression suite
`node scripts/regression-test.js` — 70+ scenario checks, run against a local copy of the app (not the live site).
**Result: ALL PASSED.** No failures. Full log kept with this session.

## 2. Firestore security rules — tested on the local Firebase Emulator (no live data touched)
13/13 scenarios passed, including:
- Owner can edit own record; a stranger cannot edit someone else's lead; an assignee handed a lead by its owner CAN edit it.
- Nobody but Admin/Super Admin can DELETE a lead — not even its own creator.
- A staff member can read their own payroll, never a colleague's.
- Only Admin/Super Admin can edit Master Data (Products, Clients, etc.) — a Manager cannot.
- A staff member cannot create a record while pretending to be a different employee (impersonation blocked).
- A completely unknown/mistyped collection name is blocked for everyone, including Admin (fail-closed works).
- A logged-out visitor cannot read anything.

## 3. Firebase Storage security rules — tested on the local Storage Emulator
3/3 scenarios passed: signed-in users can upload/download attachments; logged-out visitors are blocked from both.

## 4. Indian-conditions spot checks
- 360px-wide phone screen on the Leads page: no sideways scrolling. Pass.
- Tamil and Hindi text entered as a customer/contact name: saved correctly, displayed correctly, and found correctly by a partial-text search. Pass.

## 5. Accessibility scan (axe) — Dashboard, Leads, Quotations pages
- A handful of filter dropdowns have no label a screen reader can announce (Dashboard: 5, Leads: 4, Quotations: 3).
- Some light gray text on light backgrounds falls short of the recommended contrast ratio (Leads: 6 places, Quotations: 24 places) — may be harder to read for older users or in bright sunlight on a phone.

## 6. Manual checks (see 01-security-audit.md for full detail)
- Secrets handling: Pass.
- Employee page access: Pass (verified live in a browser — a "staff" account is actually redirected away, confirmed with a real test, not just by reading the code).
- GST tax type (CGST+SGST vs IGST) is a manual tick-box, not auto-set from the client's stored state — flagged as the one tax-accuracy risk worth fixing.
- No format check on GSTIN entry.
- PAN shown unmasked on the (Admin-only) Employee Digital File screen, while the bank account number right next to it is masked.
- No privacy notice/consent text in the app (DPDP Act compliance paperwork gap, not a functional bug).

## Not tested this round
Live Firebase plan/usage/rules were not read (this sandbox cannot reach Firebase's servers at all; the consultant chose to skip this for now rather than widen network access or share screenshots). Load/stress testing was not run this round.

---

# ROUND 3 - Load, bugs and FDE re-test (2026-12-26)
Mode: TEST ONLY. Tested the LIVE code (`main` `4ec3ea9`) on a copy on the
test machine: pages in offline mode (Firebase stubbed), rules + load on a
LOCAL Firestore emulator. No live data read or changed. Severity S1-S4.

## Results at a glance
| Check | Result |
|---|---|
| Automated regression suite (CI) on the live commit | PASS (green) |
| Security rules, 28 checks on emulator | 25 PASS, 2 known-open S2, 1 N/A (Knowledge Centre is demo-only) |
| Secrets scan (code + history) | PASS - only the old ENCRYPTED Gmail bundle, no keys |
| npm audit | 1 critical + 2 high in root, 1 high in functions - server/build libraries, fix available (same as Round 2) |
| 42 pages x 3 roles x laptop + phone (252 page opens) | 0 crashes, 0 console errors, none slower than 5 s |
| Phone layout (360 px) | 1 page spills sideways: sop.html (104 px) - S4 |
| Load: 50 users, 450 saves/reads in 10 s (emulator) | 0 failures, median 14 ms, 95% 58 ms, every record stored once |
| Two people saving a NEW quotation in the same second | FAIL - see B1 |

## Bugs found
- **B1 - S1 (data loss): same quotation number for two people.** The next
  number = highest number on THIS device + 1, and the number is also the
  database id (`QT-2026-040-R1`). Two salespeople saving within a second
  or two (or one of them offline - offline saving is on since 14 Dec) both
  get 040. Proven on the emulator: staff + staff -> the second save is
  REFUSED (it never reaches the shared database); staff + Admin/Super Admin
  -> the first quotation is OVERWRITTEN by the second (customer + items
  replaced). Same pattern, lower risk (one person usually raises them):
  invoices/proforma, receipts, tickets, adjustments (duplicate NUMBER,
  separate records - a GST problem for invoices). Fix: take the number
  from a counter document inside a Firestore transaction, and use a
  random id for new records (never the number).
- **B2 - S2 (urgent, dates): year typed into document numbers.** Leads
  `LD-2026-`, quotations `QT-2026-`, receipts `REC-2026-`, tickets
  `TKT-2026-`, adjustments `ADJ/WO-2026-` - from **1 Jan 2027** new
  numbers will still say 2026 (6 days away). Invoices/proforma
  `INV/2026-27/` keep that label after **1 Apr 2027** - GST needs a
  separate series per financial year. Owner decides: calendar year or FY
  for LD/QT/REC/TKT? Fix: build the year from today's date.
- **B3 - S2: lead numbers are random 4 digits** (`LD-2026-` + 1000-9999),
  never checked for repeats. With a few hundred leads a repeat is
  near-certain in time (each new lead repeats an existing number with chance = leads so far / 9,000, e.g. 300 leads -> about 1 in 30).
  Records stay separate (own id), but two leads show the same number and
  "Delete Leads by Number" would pick up both. Fix: sequential via the
  same counter as B1, or check before saving.
- **B4 - S2 (found by reading code): role "staff" never receives leads
  ASSIGNED to them.** The database listener for staff downloads only
  `employeeId == own` (js/store.js `subscribeRealtimeSync`), so a lead
  handed over with `assignedToEmployeeId` never reaches their screen, even
  though the Leads page rule says "own + assigned". Managers/admins not
  affected. To confirm: which real people have role "staff"?
- **B5 - S2 (cost, grows every day): every page open re-reads the whole
  database for admins/managers.** 50 collections are listened to in full
  on EVERY page load and the app keeps no offline copy between pages
  (Firestore persistence is off). Attendance and DWM grow by ~100 records
  per working day. Rough guide: 10,000 records x 8 heavy users x 40 page
  opens a day = 3.2 million reads/day (~Rs 150/day, ~Rs 4,500/month);
  live spend was ~Rs 50/month in mid-Dec, so today it is small, but it
  rises with every month of data. Next step: owner reads Firebase console
  -> Firestore -> Usage (reads per day) once a week; fix = turn on
  Firestore's offline cache (only changes are re-read) and load only the
  last ~90 days of attendance/DWM. Test on demo first.
- **B6 - S3 (business decision): staff can open the Executive Dashboard**
  (company revenue, targets), Payments and Master Data (read-only). Ask
  the owner if staff should see company totals.
- **B7 - S4:** sop.html wider than a phone screen; Leads page "WON -
  Invoiced and closed" label (revenue is now counted at order);
  Quotations page subtitle still says "ZOHO CRM SCOPE".

## Still open from Round 2 (unchanged)
Staff can set their own quotation to Approved directly in the database
(S2); any login can read every employee's PAN/bank (S2); npm audit items;
backup restore drill not yet done.

## Not tested this round
Real Google servers' speed (emulator only - the real service handles far
more than 50 users; cost, not speed, is the limit); live usage numbers;
real Android phones (emulated 360 px only); emails/WhatsApp/PDF send.

Tools: `fde/tools/load.test.js` (load + quotation race, emulator only),
`fde/tools/rules.test.js`.
