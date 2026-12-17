# Safety Net — Backups, Restore Drill, Rollback, Billing (FDE Round 2)

Prepared 2026-12-17. Live project: `measure-di-erp-e79e9`
(https://measure-di-k30-erp.web.app). All commands are run by the owner in
**Google Cloud Shell**, signed in as **measuredichennai@gmail.com** (the
account that owns the Firebase project). Claude cannot run these: this
cloud session has no Google login, by design.

Status column: fill in date + result as each part is done.

| Part | What | Status |
|---|---|---|
| A | Daily + weekly automatic backups switched on | DONE 2026-12-17 - daily (7d) + weekly SUN (14w) on live, both listed |
| B | First backup confirmed to exist (next day) | Pending - 0 items on 2026-12-17 (expected), check 2026-12-18 |
| C | Restore drill (backup restored into a COPY, counts compared) | Not yet |
| D | Rollback drill (go back to the previous version of the site) | Not yet |
| E | Billing: e-mandate / prepay + budget alerts | PART 2026-12-17 - budgets existed (live ₹500, demo ₹100, alerts 50/90/100% actual, email to billing admins); owner added forecast alert on live. Prepay (~₹1,000 by UPI via Transactions → Make a payment) still to do - owner will pay later |

---

## A. Switch on automatic backups (5 minutes, once)

What it does: Google copies the whole database every day (kept 7 days) and
every Sunday (kept 14 weeks). The live app is not touched or slowed down.
Cost: a few rupees a month at today's data size (backup storage is charged
per GB per month; our data is well under 1 GB). Check the exact figure on
the billing page after the first month.

1. Open https://console.cloud.google.com/ → top bar project picker →
   choose **measure-di-erp-e79e9** → click the **Cloud Shell** icon (>_).
2. Paste these two lines, one at a time, press Enter after each:

```bash
gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d --project=measure-di-erp-e79e9
```

```bash
gcloud firestore backups schedules create --database='(default)' --recurrence=weekly --day-of-week=SUN --retention=14w --project=measure-di-erp-e79e9
```

3. Check both schedules are there:

```bash
gcloud firestore backups schedules list --database='(default)' --project=measure-di-erp-e79e9
```

Expected: two entries, one "daily" (retention 604800s = 7 days) and one
"weekly". If it says the API is not enabled, answer **y** to enable it.

## B. Confirm the first backup (next day, 1 minute)

```bash
gcloud firestore backups list --project=measure-di-erp-e79e9
```

Expected: at least one backup with state **READY**. Note its full name
(`projects/.../locations/.../backups/...`) for part C.

## C. Restore drill (about 15 minutes, once now, then every 6 months)

A backup that has never been restored is not proven. This restores the
backup into a SEPARATE database called `restore-drill` inside the same
project. **The live database `(default)` is never touched.**

1. Get the code and the one helper it needs (Cloud Shell):

```bash
cd ~ && (git -C measure-di-erp pull || git clone https://github.com/arsokd/measure-di-erp.git) && cd ~/measure-di-erp && npm install --no-save firebase-admin
```

2. Restore (replace BACKUP_NAME with the full name from part B):

```bash
gcloud firestore databases restore --source-backup=BACKUP_NAME --destination-database=restore-drill --project=measure-di-erp-e79e9
```

Wait until it finishes (a few minutes; the console's Firestore page shows
the new `restore-drill` database).

3. Count records in live and in the copy (read-only, costs a few paise):

```bash
node fde/tools/count-collections.mjs
```

```bash
node fde/tools/count-collections.mjs restore-drill
```

4. Compare. The copy should match live as of the backup time (live may be
   a little higher, from entries made since). Send Claude a screenshot of
   both outputs.
5. Delete the drill copy (it costs storage). This deletes ONLY the copy
   named `restore-drill` — read the name twice before pressing Enter:

```bash
gcloud firestore databases delete --database=restore-drill --project=measure-di-erp-e79e9
```

**If a real disaster ever happens** (records wrongly deleted/overwritten):
do NOT restore over live in a panic. Restore the newest good backup into a
copy exactly as above, then ask Claude to copy back only the damaged
records. Write down the time the damage happened.

## D. Rollback — going back to the previous version of the website

Three layers can be rolled back separately:

| Layer | How to go back | Time |
|---|---|---|
| Website (pages, buttons) | Firebase console → Hosting → release history → on the previous release: ⋮ → **Rollback**. OR ask Claude to `git revert` the bad commit and push `main` (auto-deploys in ~3 min). | 1 min / 5 min |
| Security rules | Ask Claude for the previous `firestore.rules`; in Cloud Shell: `git pull` then `firebase deploy --only firestore:rules --project measure-di-erp-e79e9` | 5 min |
| Cloud Functions (email, password reset) | Cloud Shell: `git checkout <known-good commit, e.g. 48912fa>` then `firebase deploy --only functions --project measure-di-erp-e79e9`, then `git checkout main` | 10 min |

Known-good point: commit `48912fa` = the live code as of this
review (`git checkout 48912fa`). The owner can add a tag on GitHub (Releases).

**Rollback drill (on the DEMO site, safe):** Netlify → site
measuredi-k30-erp-demo → Deploys → click an older deploy → **Publish
deploy** → open the demo site and see the older version → back in Deploys,
click the newest deploy → Publish deploy → turn **auto publishing** back on
(Netlify locks it when you publish an older deploy). Record the date here.

**Data is NOT rolled back by a site rollback** — records saved stay saved.
Wrong data is fixed from the backups (part C), never by a site rollback.

## E. Billing — so Google never switches features off (owner, 15 minutes)

On 7 Dec 2026 Google's monthly auto-charge failed on the Indian card (RBI
e-mandate rule), the billing account went "past due" and file uploads
stopped. With the whole team on the app, that would stop uploads, emails
and password resets for everyone at once.

1. https://console.cloud.google.com/billing → account **Firebase Payment**.
2. Payment method: set up the card's **e-mandate** if offered, or pay ahead
   ("Make a payment") so the balance covers 3+ months. Put a calendar
   reminder to check the balance on the 1st of each month.
3. **Budgets & alerts** → Create budget → this billing account → amount
   ₹2,000/month → alert at 25% (₹500), 50% (₹1,000), 100% (₹2,000) → email
   to the owner. Note: alerts only WARN; they never stop the app.
4. Optional: Billing profile → add GSTIN for a tax invoice.
