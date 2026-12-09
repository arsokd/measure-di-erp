# CLAUDE.md

Read this first, every session, before touching anything in this repo.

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

## Hosting — currently split across two providers mid-migration

- **Netlify (today's real production)**: `main` branch →
  `https://measuredi-k30-erp.netlify.app`. **Auto-publish is locked** on
  this site by the owner's choice — pushing to `main` does NOT deploy by
  itself; production only updates when the owner manually clicks "Trigger
  deploy" in the Netlify dashboard (or asks you to walk them through it).
  Always remind them this step is still needed after a push.
- **Netlify (safe testing copy)**: `demo` branch →
  `https://measuredi-k30-erp-demo.netlify.app`, **auto-deploys** within
  ~1-2 minutes of a push — this is the staging environment HANDOFF.md says
  doesn't exist yet; it does now. Uses its own, entirely separate Firebase
  project (`measure-di-erp-demo` — see `js/firebase-init.js` on the `demo`
  branch, deliberately different from `main`'s) so demo data/testing can
  never touch real production data.
- **Firebase (migration target, in progress)**: same real Firestore
  project as `main` already uses (`measure-di-erp-e79e9`) — Hosting +
  Cloud Functions have been deployed and verified working at
  `https://measure-di-k30-erp.web.app`, but this is **not yet the address
  anyone actually uses day to day**. See `PROGRESS.md` for exactly which
  secrets/features are fully wired up vs. still on placeholders.

**Standard workflow for a change**: commit to `main`, push, then
`git checkout demo && git cherry-pick <sha> --no-edit && git push origin
demo && git checkout main` to carry it to the demo site too, verify it
live on demo, *then* remind the owner to manually publish production.

## Build step (corrects an outdated note in HANDOFF.md)

There **is** a real build step now: `npm run build` runs `vite build` +
`copy-assets.js`, bundling every page into `dist/`. Netlify's own build
command (`netlify.toml`) already runs this; when testing a Firebase deploy
locally/with the owner, `npm run build` must be run manually first. Don't
trust HANDOFF.md's "no build step, static files served directly" line —
that's stale.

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

See `PROGRESS.md` for exactly which pages have this filter and which
don't (a few are deliberately excluded — single-employee views, and one
page whose underlying targets aren't split per-company yet).

## Git / deploy discipline

- Commits go straight to `main` — no PR/review workflow, the owner's
  explicit preference. Be deliberate about what you push.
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
