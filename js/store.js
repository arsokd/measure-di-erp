// js/store.js - Measure DI RevOps Global Store & Real-time Synchronization Engine

window.RevOpsStore = window.RevOpsStore || {};

// A value to pass to a function inside an inline on*="..." handler, e.g.
//   `<button onclick="openX(${jsArg(customerName)})">`   (NO quotes around it)
// Gives a complete JS string literal, HTML-escaped for the attribute. Never
// write onclick="fn('${escapeHtml(name)}')": the browser turns &#39; back
// into ' BEFORE running the handler, so a name like "D'Souza" broke the
// button with "SyntaxError: missing ) after argument list" (69 places
// fixed 2026-12-17).
window.jsArg = function(v) {
  return JSON.stringify(v === null || v === undefined ? '' : String(v))
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

Object.assign(window.RevOpsStore, {
  isFirebaseAvailable: function() {
    return typeof window.db !== 'undefined' && window.db !== null && typeof window.db.collection === 'function';
  },

  // Guards a real Firestore write/delete against hanging forever. The
  // Firestore JS SDK's own promise doesn't necessarily reject just because
  // the network is unreachable or stuck - it's designed to queue writes
  // offline until connectivity returns - so a caller awaiting it directly
  // (saveRecord/deleteRecord below) can be left waiting indefinitely with
  // no way to ever reach their existing .catch() path. Racing it against a
  // timeout that rejects loses nothing permanent: the real local
  // save/delete has already happened by the time this is called, and
  // retryFailedSyncs() already exists to pick up exactly this situation
  // (_syncFailed) on its own schedule, so treating a hang the same as any
  // other write failure - mark it failed, warn, move on - is safe.
  _FIRESTORE_WRITE_TIMEOUT_MS: 15000,
  _withFirestoreTimeout: function(promise) {
    var ms = this._FIRESTORE_WRITE_TIMEOUT_MS;
    return new Promise(function(resolve, reject) {
      var timer = setTimeout(function() {
        reject(new Error('Firestore call timed out after ' + ms + 'ms'));
      }, ms);
      promise.then(function(v) {
        clearTimeout(timer);
        resolve(v);
      }, function(err) {
        clearTimeout(timer);
        reject(err);
      });
    });
  },

  isFirebaseStorageAvailable: function() {
    return typeof window.storage !== 'undefined' && window.storage !== null && typeof window.storage.ref === 'function';
  },

  // Uploads a real File to Firebase Storage and resolves with the shape
  // every attachment list/renderer in this app expects - {name, size,
  // type, url, uploadedAt}. Used instead of embedding the file as base64
  // straight onto a Lead/Quotation/Order/Invoice's own Firestore document,
  // which hard-caps at 1 MiB and silently fails to save past roughly
  // 700 KB of attachments (the exact bug this replaces). colName is the
  // collection this attachment belongs to (e.g. 'quotations'), purely to
  // keep the Storage bucket organized by record type - the resulting URL
  // works regardless of which record ends up referencing it.
  uploadAttachmentToStorage: function(file, colName) {
    if (!this.isFirebaseStorageAvailable()) {
      return Promise.reject(new Error('File storage is not available right now - please refresh the page and try again.'));
    }
    var path = 'attachments/' + colName + '/' + Date.now() + '_' + Math.random().toString(36).substr(2, 8) + '_' + file.name;
    var ref = window.storage.ref().child(path);
    return ref.put(file).then(function(snapshot) {
      return snapshot.ref.getDownloadURL();
    }).then(function(url) {
      return { name: file.name, size: file.size, type: file.type || 'application/octet-stream', url: url, uploadedAt: new Date().toISOString() };
    });
  },

  // The real ceiling for a single outgoing email's combined attachments -
  // matches Gmail's own well-documented per-message sending limit, so a
  // quote/invoice that fits under this reliably sends rather than
  // bouncing partway through. Enforced client-side (an early, clear
  // alert instead of a cryptic failure) and again server-side in
  // netlify/functions/send-gmail.js and send-email.js as a backstop.
  EMAIL_ATTACHMENT_LIMIT_BYTES: 25 * 1024 * 1024,

  // A softer, earlier threshold than the hard 25 MB ceiling above - past
  // this, the send still goes through, but the sender gets a clear
  // "you're getting close to the limit" warning (with a chance to cancel
  // and trim a file) instead of finding out only if/when they eventually
  // cross 25 MB. Also matches the Brevo fallback path's lower 20 MB cap
  // (see netlify/functions/send-email.js), so it's the point past which
  // a Gmail outage would actually risk the send failing on the backup
  // path too.
  EMAIL_ATTACHMENT_WARN_BYTES: 20 * 1024 * 1024,

  // Normalizes any attachment shape this app has ever produced into a
  // lightweight reference ready to hand to the email-sending functions -
  // a Storage-backed attachment keeps just its URL (.url), an older
  // record still holding its file inline as base64 keeps that inline
  // value (.dataUrl on Leads/Quotations/Orders, .data on Invoices).
  // Deliberately does NOT fetch Storage-backed files into base64 here:
  // that used to happen in the browser, but it meant the full attachment
  // bytes had to travel through the POST body to the Netlify Function
  // that sends the email - and Netlify Functions cap inbound request
  // bodies at ~6 MB regardless of this app's own 100 MB Storage cap, so
  // anything much bigger than a few MB would silently fail to send even
  // though it uploaded fine. The function itself now fetches the file
  // server-side instead, where that limit doesn't apply.
  buildAttachmentRefForEmail: function(att) {
    var inline = att.dataUrl || att.data;
    if (inline) return { name: att.name, type: att.type || 'application/octet-stream', data: inline };
    if (att.url) return { name: att.name, type: att.type || 'application/octet-stream', url: att.url, size: att.size || 0 };
    return { name: att.name, type: att.type || 'application/octet-stream', data: '' };
  },

  // Combined byte size of a set of email attachment refs (as produced by
  // buildAttachmentRefForEmail), used to warn before attempting to send
  // rather than failing partway through a Gmail/Brevo call. Storage-backed
  // refs carry a real .size; legacy inline ones predate that, so their
  // size is estimated from the base64 payload length (len * 3/4).
  totalAttachmentBytes: function(attachments) {
    return (attachments || []).reduce(function(sum, att) {
      if (typeof att.size === 'number' && att.size > 0) return sum + att.size;
      var inline = att.dataUrl || att.data;
      if (inline) {
        var b64 = inline.split(',')[1] || inline;
        return sum + Math.floor(b64.length * 0.75);
      }
      return sum;
    }, 0);
  },

  reseedAllData: function() {
    console.log("Force re-seeding complete RevOps dataset...");
    var collections = ['employees', 'kraTargets', 'aopTargets', 'orders', 'dwmActivities', 'attendance', 'leads', 'payments', 'reviews', 'expenses', 'projectsMaster', 'clientsMaster', 'sparePartsMaster', 'productsMaster', 'bankDetailsMaster', 'clientEquipmentMaster', 'amcContracts', 'auditLogs', 'expenseSplits', 'travelPolicyMaster', 'travelApprovals', 'budgets', 'serviceTickets', 'quotations', 'invoices', 'commitments', 'monthlyPlans', 'userActivity'];
    collections.forEach(function(c) { localStorage.removeItem(c); });
    localStorage.removeItem('revops_seeded_v17');
    localStorage.removeItem('revops_seeded_v18');
    localStorage.removeItem('revops_seeded_v19');
    localStorage.removeItem('revops_seeded_v21');
    localStorage.removeItem('revops_seeded_v24');
    localStorage.removeItem('revops_seeded_v25');
    localStorage.removeItem('revops_seeded_v26');
    localStorage.removeItem('revops_seeded_v27');
    localStorage.removeItem('revops_seeded_v28');
    if (window.RevOpsStore.initSeedData) {
      window.RevOpsStore.initSeedData();
    }
    if (window.RevOpsStore.isFirebaseAvailable()) {
      window.RevOpsStore.syncAllToFirestore();
    }
    alert("Success! Re-seeded RevOps data across all collections.");
    window.location.reload();
  },

  // Parses a "YYYY-MM-DD" date (the native format of <input type="date">)
  // in local time - used by the follow-up system's date comparisons.
  _parseCutoffDate: function(cutoffDateStr) {
    var parts = String(cutoffDateStr || '').split('-');
    if (parts.length !== 3) return null;
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return isNaN(d.getTime()) ? null : d;
  },

  // Dry-run for the targeted "Delete Leads by Number" tool - looks up each
  // pasted lead number (trimmed, case-insensitive) against the leads
  // collection and reports what it would match, without deleting anything.
  // Returns { results: [{ input, matched, lead }] } - lead is null when
  // nothing matches that input. A number matching more than one lead
  // (shouldn't normally happen) reports all of them under one input entry.
  previewLeadsByNumber: function(leadNumbers) {
    var leads = this.getCollection('leads') || [];
    var results = (leadNumbers || []).map(function(raw) {
      var input = String(raw || '').trim();
      if (!input) return null;
      var needle = input.toLowerCase();
      var matches = leads.filter(function(l) { return String(l.leadNumber || '').trim().toLowerCase() === needle; });
      return { input: input, matched: matches.length > 0, leads: matches };
    }).filter(Boolean);
    return { results: results };
  },

  // Permanently deletes the specific leads whose leadNumber matches one of
  // the pasted leadNumbers (case-insensitive) - local storage, Firestore,
  // and the Google Sheet mirror, via the same deleteRecord() primitive used
  // everywhere else. Unmatched inputs are silently skipped (the UI already
  // shows them as "not found" in the preview before this runs).
  // onProgress(index, total) is called before each matched lead is deleted.
  // Returns a promise resolving to { deletedCount, deletedLeadNumbers, notFound }.
  deleteLeadsByNumber: function(leadNumbers, onProgress) {
    var self = this;
    var preview = this.previewLeadsByNumber(leadNumbers);
    var toDelete = [];
    var notFound = [];
    preview.results.forEach(function(r) {
      if (r.matched) { r.leads.forEach(function(l) { toDelete.push(l); }); }
      else notFound.push(r.input);
    });

    var deletedLeadNumbers = [];
    var chain = Promise.resolve();
    toDelete.forEach(function(lead, idx) {
      chain = chain.then(function() {
        if (typeof onProgress === 'function') onProgress(idx + 1, toDelete.length);
        return self.deleteRecord('leads', lead.id).then(function() {
          deletedLeadNumbers.push(lead.leadNumber);
        });
      });
    });

    return chain.then(function() {
      if (self.logAudit) {
        self.logAudit(
          'Leads',
          deletedLeadNumbers.join(', ') || 'N/A',
          'DELETE',
          'Permanently deleted ' + deletedLeadNumbers.length + ' lead(s) by lead number: ' + (deletedLeadNumbers.join(', ') || 'none') + '.',
          null,
          { deletedLeadNumbers: deletedLeadNumbers, notFound: notFound }
        );
      }
      return { deletedCount: deletedLeadNumbers.length, deletedLeadNumbers: deletedLeadNumbers, notFound: notFound };
    });
  },

  // Marks whether a record's most recent attempt to write to Firestore
  // failed. Read by _pruneStaleLocalRecordsNotInRemoteSnapshot so a
  // record that's only local because its write genuinely failed is
  // never confused with one that's only local because it was deleted
  // from Firestore while this browser was offline - those used to look
  // identical to the self-heal reconciliation (both "absent from the
  // first confirmed snapshot"), so a write failure quietly got "fixed"
  // by deleting the very record that failed to save, with no trace left
  // anywhere. No-ops if the record's been removed locally since the
  // write started (e.g. deleted while the write was in flight).
  _setSyncFailedFlag: function(colName, docId, failed) {
    var items = this.getCollection(colName) || [];
    var idx = items.findIndex(function(it) { return it.id === docId || it.docId === docId; });
    if (idx < 0) return;
    if (!!items[idx]._syncFailed === !!failed) return;
    items[idx]._syncFailed = failed;
    this.saveCollection(colName, items);
    this.refreshPendingUploadBadge();
  },

  // _syncFailed is this device's own "waiting to upload" note - it must
  // never travel to Firestore (it used to: a retried record arrived on
  // every other device still marked as failed).
  _firestorePayload: function(rec) {
    var copy = Object.assign({}, rec);
    delete copy._syncFailed;
    return copy;
  },

  OFFLINE_SAVE_MESSAGE: "No internet - saved on this device. It will upload by itself when you're back online.",

  isOffline: function() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  },

  // Every record on this device still waiting to reach the server.
  countPendingUploads: function() {
    if (typeof localStorage === 'undefined') return 0;
    var self = this, n = 0;
    Object.keys(localStorage).forEach(function(key) {
      if (self._AUTH_AND_PREF_KEYS && self._AUTH_AND_PREF_KEYS.indexOf(key) !== -1) return;
      var items = self._memCache && self._memCache[key];
      if (!items) {
        var raw = localStorage.getItem(key);
        if (!raw || raw.charAt(0) !== '[' || raw.indexOf('"_syncFailed":true') === -1) return;
        try { items = JSON.parse(raw); } catch (e) { return; }
      }
      if (!Array.isArray(items)) return;
      items.forEach(function(it) { if (it && it._syncFailed === true) n++; });
    });
    return n;
  },

  // Small pill at the top of every page: "Offline" and/or "N waiting to
  // upload". Tapping it retries now. Hidden when online with nothing
  // waiting.
  refreshPendingUploadBadge: function() {
    if (typeof document === 'undefined') return;
    var self = this;
    clearTimeout(this._badgeTimer);
    this._badgeTimer = setTimeout(function() {
      if (!document.body) return;
      var pending = self.countPendingUploads();
      var offline = self.isOffline();
      var el = document.getElementById('pending-upload-badge');
      if (!offline && pending === 0) { if (el) el.remove(); return; }
      if (!el) {
        el = document.createElement('button');
        el.id = 'pending-upload-badge';
        el.type = 'button';
        el.onclick = function() { if (!self.isOffline()) self.retryFailedSyncs(true); };
        document.body.appendChild(el);
      }
      el.className = 'fixed top-2 left-1/2 -translate-x-1/2 z-[60] px-3 py-1 rounded-full shadow-lg text-[11px] font-bold border cursor-pointer ' +
        (offline ? 'bg-slate-800 text-white border-slate-600' : 'bg-amber-400 text-slate-900 border-amber-500');
      el.title = offline ? 'Your work is saved on this device and uploads automatically when the internet is back.' : 'Tap to upload now';
      el.innerText = (offline ? '📴 Offline' : '⏳ Uploading') + (pending ? ' · ' + pending + ' waiting to upload' : ' · entries are saved on this device');
    }, 250);
  },

  // Sweeping, unscoped push of every local record in every listed
  // collection to Firestore - quotations.js's main save/send/approve
  // flows call this after every change rather than writing just the one
  // record that changed (the master-data CSV importer used to do the
  // same and had the identical silent-data-loss bug - see
  // testBulkUploadSyncsToFirestore). Unlike that importer, this one
  // still isn't scoped/batched/awaited - fixing that would mean
  // restructuring seven separate call sites in quotations.js - but a
  // failed write here is no longer invisible: it's flagged via
  // _setSyncFailedFlag (so the self-heal reconciliation below leaves it
  // alone instead of deleting it on the next page load) and surfaced
  // with the same warning banner saveRecord() already shows elsewhere
  // in the app, instead of only a console.warn nobody will ever see.
  syncAllToFirestore: function() {
    if (!window.db) return;
    console.log("Syncing data to Firebase Firestore...");
    var self = this;
    var collections = ['employees', 'kraTargets', 'aopTargets', 'orders', 'dwmActivities', 'attendance', 'leads', 'payments', 'reviews', 'expenses', 'projectsMaster', 'clientsMaster', 'sparePartsMaster', 'productsMaster', 'bankDetailsMaster', 'clientEquipmentMaster', 'amcContracts', 'auditLogs', 'expenseSplits', 'travelPolicyMaster', 'travelApprovals', 'budgets', 'serviceTickets', 'quotations', 'invoices', 'commitments', 'monthlyPlans', 'userActivity'];
    collections.forEach(function(colName) {
      var items = window.RevOpsStore.getCollection(colName) || [];
      items.forEach(function(item) {
        var docId = item.id || (colName + '_' + Math.random().toString(36).substr(2, 9));
        // A "/" in an id (e.g. Employee ID "AT/017") is not a valid Firestore
        // document id and makes .doc() THROW - that used to abort this whole
        // loop AND the quotation "Send Client" flow after the email had
        // already gone out (2026-12-22). Skip such a record, never throw.
        if (String(docId).indexOf('/') !== -1) { self._skipUnsyncableId(colName, docId); return; }
        try {
          window.db.collection(colName).doc(docId).set(self._firestorePayload(item), { merge: true }).then(function() {
            self._setSyncFailedFlag(colName, docId, false);
          }).catch(function(err) {
            console.error("Firestore sync error for " + colName + "/" + docId + ":", err);
            self._setSyncFailedFlag(colName, docId, true);
            self.showSyncWarningBanner();
          });
        } catch (eDoc) {
          console.error("Firestore sync skipped for " + colName + "/" + docId + ":", eDoc);
        }
      });
    });
  },

  // Universal Audit Trail Logger (Strictly Director & Super Admin viewable)
  logAudit: function(module, docId, action, summary, oldValue, newValue) {
    try {
      var empId = (typeof localStorage !== 'undefined') ? (localStorage.getItem('employeeId') || 'E-001') : 'E-001';
      var empName = (typeof localStorage !== 'undefined') ? (localStorage.getItem('userName') || 'System User') : 'System User';
      var empRole = (typeof localStorage !== 'undefined') ? (localStorage.getItem('userRole') || 'super_admin') : 'super_admin';
      
      var auditEntry = {
        id: 'audit_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        timestamp: new Date().toISOString(),
        formattedDate: getFormattedToday() + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        employeeId: empId,
        employeeName: empName,
        employeeRole: empRole,
        module: module || 'General',
        docId: docId || 'N/A',
        action: action || 'UPDATE', // CREATE, UPDATE, DELETE, APPROVE, REJECT, DISPATCH
        summary: summary || (action + ' on ' + module + ' (' + docId + ')'),
        oldValue: (oldValue !== undefined && oldValue !== null) ? (typeof oldValue === 'object' ? JSON.stringify(oldValue) : String(oldValue)) : null,
        newValue: (newValue !== undefined && newValue !== null) ? (typeof newValue === 'object' ? JSON.stringify(newValue) : String(newValue)) : null
      };

      var logs = this.getCollection('auditLogs') || [];
      logs.unshift(auditEntry);
      // Keep latest 2000 log entries
      if (logs.length > 2000) logs = logs.slice(0, 2000);
      this.saveCollection('auditLogs', logs);

      if (this.isFirebaseAvailable()) {
        window.db.collection('auditLogs').doc(auditEntry.id).set(auditEntry).catch(function(err) {
          console.warn("Firestore audit log error:", err);
        });
      }
      return auditEntry;
    } catch(e) {
      console.warn("logAudit error:", e);
      return null;
    }
  },

  // In-memory cache, kept in sync with every saveCollection() call
  // regardless of whether the localStorage write underneath it actually
  // succeeds. Without this, a browser whose local storage is already full
  // (quota exceeded) would silently freeze: the live Firestore listener
  // (subscribeRealtimeSync) keeps merging in new/changed records correctly
  // in its own memory and calls saveCollection() with the fresh data, but
  // every page's render function re-reads via getCollection() - which, with
  // only localStorage to fall back on, would keep returning whatever stale
  // snapshot was last successfully cached before the quota filled up. That
  // is why this showed up as "I can see the new record on my phone/in
  // Incognito/on another laptop, just not in this one Chrome" - every one
  // of those has its own, not-yet-full local storage. Firestore itself was
  // never behind; only this one render path was reading a frozen copy.
  _memCache: {},

  getCollection: function(colName) {
    if (Object.prototype.hasOwnProperty.call(this._memCache, colName)) {
      return this._memCache[colName];
    }
    try {
      var raw = localStorage.getItem(colName);
      var parsed = raw ? JSON.parse(raw) : [];
      this._memCache[colName] = parsed;
      return parsed;
    } catch(e) {
      return [];
    }
  },

  saveCollection: function(colName, items) {
    this._memCache[colName] = items;
    try {
      localStorage.setItem(colName, JSON.stringify(items));
      return true;
    } catch(e) {
      console.error("localStorage.setItem failed for " + colName + ":", e);
      return false;
    }
  },

  setCollection: function(colName, items) {
    return this.saveCollection(colName, items);
  },

  // Only ever acted on by runStorageJanitor below - never treats this as
  // "leftover local storage from an old session", so a real unsynced
  // record (e.g. saved while offline) is never silently discarded.
  _AUTH_AND_PREF_KEYS: ['userRole', 'userName', 'userEmail', 'employeeId', 'sessionToken',
    'guideLang', 'isPrimaryApprover', 'isDirector', 'isFinalApprover', 'isFinanceHead', 'canViewAllLeads'],

  // How full this browser's local scratchpad copy is, in bytes, across
  // everything this app has stored under its own site (every browser
  // enforces its own per-site ceiling here, typically a few MB).
  _estimateLocalStorageBytes: function() {
    var total = 0;
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var key = localStorage.key(i);
        var val = key !== null ? localStorage.getItem(key) : null;
        if (key) total += key.length + (val ? val.length : 0);
      }
    } catch (e) { /* storage inaccessible - nothing to measure */ }
    return total;
  },

  // Real admin laptops that have been running this app for a long time -
  // never once having their browser's site data cleared - can quietly fill
  // up that few-MB local scratchpad over months, purely from ordinary daily
  // use (this is what happened on the affected client laptops: their local
  // copy had simply had longer to grow than a newer/just-cleared browser).
  // Nothing here is ever lost - every byte in this scratchpad is only ever
  // a LOCAL SHORTCUT COPY of data Firestore already has in full - so it is
  // always safe to clear the oldest/least-needed parts of it: the real-time
  // listeners (subscribeRealtimeSync, started right after this runs) refetch
  // a complete, fresh copy of anything cleared, and the onAnySync hook
  // (above) makes sure every page correctly redraws once that fresh copy
  // lands, just like it already does for a brand-new device or Incognito
  // window. Runs once per page load, right before those listeners start.
  _STORAGE_JANITOR_THRESHOLD_BYTES: 4 * 1024 * 1024,
  runStorageJanitor: function() {
    try {
      var usedBytes = this._estimateLocalStorageBytes();
      if (usedBytes < this._STORAGE_JANITOR_THRESHOLD_BYTES) return;
      console.warn('RevOpsStore: local scratchpad at ~' + Math.round(usedBytes / 1024) +
        'KB - trimming it (nothing is deleted from the cloud; this only clears this browser\'s local shortcut copy, which refills automatically).');

      // 1. auditLogs is the single heaviest collection by design - every
      // entry stores a full before/after snapshot of whatever it logged -
      // and it is a trail, not something any report depends on having in
      // full locally (Firestore keeps every entry regardless). Shrink its
      // local copy first, before touching anything else.
      var logs = this.getCollection('auditLogs') || [];
      if (logs.length > 300) {
        this.saveCollection('auditLogs', logs.slice(0, 300));
      }

      usedBytes = this._estimateLocalStorageBytes();
      if (usedBytes < this._STORAGE_JANITOR_THRESHOLD_BYTES) return;

      // 2. Still too full - clear the local shortcut copy of every other
      // collection that has nothing of its own waiting to reach Firestore
      // (no _syncFailed item). A collection with pending unsynced work is
      // left completely untouched, so that work is never at risk.
      var self = this;
      var allKeys = [];
      try { for (var i = 0; i < localStorage.length; i++) allKeys.push(localStorage.key(i)); } catch (e) {}

      allKeys.forEach(function(key) {
        if (!key || key === 'auditLogs' || self._AUTH_AND_PREF_KEYS.indexOf(key) !== -1) return;
        var items = self.getCollection(key);
        if (!Array.isArray(items)) return; // not one of our managed collections - never touch it
        var hasPending = items.some(function(it) { return it && it._syncFailed === true; });
        if (hasPending) return;
        try { localStorage.removeItem(key); } catch (e) {}
        delete self._memCache[key];
      });

      console.warn('RevOpsStore: scratchpad cleanup done - cleared collections will refill automatically from the cloud in a moment.');
    } catch (e) {
      console.warn('RevOpsStore: storage janitor failed (non-fatal, nothing was lost):', e);
    }
  },

  showSyncWarningBanner: function(msg) {
    var message = msg || "Saved locally, but couldn't reach the server - retrying automatically";
    // Can be reached while the page is still loading (e.g. a seeding step
    // in <head>) - there's no <body> to attach to yet, so show it once
    // there is instead of throwing and aborting the caller.
    if (!document.body) {
      var self = this;
      document.addEventListener('DOMContentLoaded', function() { self.showSyncWarningBanner(msg); }, { once: true });
      return;
    }
    var banner = document.getElementById('sync-warning-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'sync-warning-banner';
      // top-32 on mobile clears both the shared auth-guard header and a
      // page's own second header bar (e.g. the company branding row) that
      // sit stacked above it there; md:top-16 is the original desktop
      // position, below the single desktop header.
      banner.className = 'fixed top-32 left-3 right-3 md:top-16 md:left-auto md:right-4 z-50 p-4 rounded-xl bg-amber-500/90 border border-amber-400 text-slate-900 text-xs font-bold shadow-2xl flex items-center space-x-2 transition-all duration-300';
      banner.innerHTML = '<svg class="w-4 h-4 text-slate-900 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg><span id="sync-warning-banner-text">' + message + '</span>';
      document.body.appendChild(banner);
    } else {
      var textEl = document.getElementById('sync-warning-banner-text');
      if (textEl) textEl.innerText = message;
      banner.classList.remove('hidden');
    }
    setTimeout(function() {
      if (banner) banner.classList.add('hidden');
    }, 4000);
  },

  // Green confirmation shown once a record that previously failed to
  // sync (see retryFailedSyncs below) actually makes it to Firestore -
  // reuses the same banner element/slot as showSyncWarningBanner so the
  // two never stack, just recolored. Deliberately not shown on an
  // ordinary first-time successful save (that would be noisy); only the
  // recovery path below triggers it.
  showSyncRecoveredBanner: function() {
    var banner = document.getElementById('sync-warning-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'sync-warning-banner';
      document.body.appendChild(banner);
    }
    banner.className = 'fixed top-32 left-3 right-3 md:top-16 md:left-auto md:right-4 z-50 p-4 rounded-xl bg-emerald-500/90 border border-emerald-400 text-white text-xs font-bold shadow-2xl flex items-center space-x-2 transition-all duration-300';
    banner.innerHTML = '<svg class="w-4 h-4 text-white shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg><span id="sync-warning-banner-text">All caught up - your data has synced</span>';
    banner.classList.remove('hidden');
    setTimeout(function() {
      if (banner) banner.classList.add('hidden');
    }, 4000);
  },

  // Finds every record in every collection whose last Firestore write
  // failed (_syncFailed, set by _setSyncFailedFlag) and retries it,
  // without anyone needing to notice the warning banner and manually
  // reopen/re-save that exact record. Scans every key actually present
  // in localStorage rather than a hardcoded collection list, so a newly
  // added collection is covered automatically; a non-collection key (not
  // a JSON array) is just skipped, not an error. Safe to call
  // repeatedly/concurrently - a record that's already synced has
  // _syncFailed cleared, so it's simply not picked up on the next pass.
  retryFailedSyncs: function() {
    if (!this.isFirebaseAvailable()) return;
    if (typeof localStorage === 'undefined') return;
    if (this.isOffline()) { this.refreshPendingUploadBadge(); return; }
    var self = this;
    this._retryInFlight = this._retryInFlight || {};
    Object.keys(localStorage).forEach(function(colName) {
      var items;
      try {
        items = JSON.parse(localStorage.getItem(colName));
      } catch (e) {
        return;
      }
      if (!Array.isArray(items)) return;
      items.forEach(function(item) {
        if (!item || typeof item !== 'object' || !item._syncFailed) return;
        var docId = item.id || item.docId;
        if (!docId) return;
        if (String(docId).indexOf('/') !== -1) { self._skipUnsyncableId(colName, docId); return; }
        var flightKey = colName + '/' + docId;
        if (self._retryInFlight[flightKey]) return;
        self._retryInFlight[flightKey] = true;
        var setPromise;
        try {
          setPromise = window.db.collection(colName).doc(docId).set(self._firestorePayload(item), { merge: true });
        } catch (eDoc) {
          delete self._retryInFlight[flightKey];
          console.warn("Retry sync skipped for " + colName + "/" + docId + ":", eDoc);
          return;
        }
        self._withFirestoreTimeout(setPromise).then(function() {
          delete self._retryInFlight[flightKey];
          self._setSyncFailedFlag(colName, docId, false);
          self.showSyncRecoveredBanner();
        }).catch(function(err) {
          delete self._retryInFlight[flightKey];
          console.warn("Retry sync still failing for " + colName + "/" + docId + ":", err);
        });
      });
    });
  },

  // Best-effort mirror of every save/delete into the connected Google Sheet
  // (via the /api/sheet-sync Netlify Function proxy). Fire-and-forget: this
  // must never block, delay, or fail a real Firestore/localStorage save, so
  // all errors are swallowed and only logged.
  // ISO 8601 UTC strings (e.g. punchInTime, createdAt) read fine in JS but
  // show the raw "T"/"Z" separators when viewed as plain text in a Sheet
  // cell; GPS fields (e.g. punchInLocation) are a {latitude, longitude, ...}
  // object that would otherwise get JSON-stringified into an unreadable
  // blob. Both are reshaped into plain, Sheet/copy-paste-friendly text
  // here - this only affects what's mirrored to the Sheet, never the real
  // record saved to Firestore/localStorage.
  _ISO_DATETIME_RE: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
  _formatValueForSheet: function(val) {
    if (typeof val === 'string' && this._ISO_DATETIME_RE.test(val)) {
      return this._formatIsoAsIst(val);
    }
    if (val && typeof val === 'object' && typeof val.latitude === 'number' && typeof val.longitude === 'number') {
      return val.latitude + ',' + val.longitude;
    }
    return val;
  },

  // The app's own screens already show correct local times (they call
  // toLocaleTimeString() in the user's browser, which is IST for every
  // field employee), but the Google Sheet mirror has no browser to lean
  // on - a raw new Date().toISOString() value is always UTC, so without
  // this it looked like a normal timestamp while actually running ~5.5
  // hours behind. Shift the instant by the fixed IST offset (+5:30, no
  // DST in India) and read it back with the UTC getters, which is the
  // standard way to render a fixed-offset wall-clock time regardless of
  // what timezone this function itself happens to run in.
  _formatIsoAsIst: function(isoStr) {
    var d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    var ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
    var pad = function(n) { return String(n).padStart(2, '0'); };
    return ist.getUTCFullYear() + '-' + pad(ist.getUTCMonth() + 1) + '-' + pad(ist.getUTCDate()) + ' ' +
      pad(ist.getUTCHours()) + ':' + pad(ist.getUTCMinutes()) + ':' + pad(ist.getUTCSeconds());
  },

  syncToGoogleSheet: function(colName, action, record) {
    try {
      if (!record || typeof fetch !== 'function') return;
      var MAX_FIELD_LEN = 1500;
      var slim = {};
      for (var key in record) {
        if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
        var val = this._formatValueForSheet(record[key]);
        if (typeof val === 'string' && val.length > MAX_FIELD_LEN) continue;
        slim[key] = val;
      }
      fetch('/api/sheet-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection: colName, action: action, record: slim })
      }).catch(function(err) {
        console.warn('Google Sheet sync failed (non-blocking):', err);
      });
    } catch (e) {
      console.warn('Google Sheet sync skipped due to error:', e);
    }
  },

  // Resolves the full family of records belonging to the same deal as the
  // given record - the Lead it started as, every Quotation raised against
  // that Lead, every Order booked against one of those Quotations (or
  // directly against the Lead), and every Invoice raised against one of
  // those Orders. Scoped to ONE Lead's own lineage, not a customer's
  // entire history across unrelated leads.
  _resolveDealChainIds: function(colName, record) {
    if (!record) return { leadId: null, quoteIds: [], orderIds: [], invoiceIds: [] };
    var quotes = this.getCollection('quotations') || [];
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];

    var leadId = null;
    if (colName === 'leads') {
      leadId = record.id;
    } else if (colName === 'quotations') {
      leadId = record.leadId || null;
    } else if (colName === 'orders') {
      if (record.leadId) {
        leadId = record.leadId;
      } else if (record.quotationId) {
        var q = quotes.find(function(x) { return x.id === record.quotationId; });
        leadId = q ? (q.leadId || null) : null;
      }
    } else if (colName === 'invoices') {
      var ord = orders.find(function(x) { return x.id === record.orderId; });
      if (ord) {
        if (ord.leadId) {
          leadId = ord.leadId;
        } else if (ord.quotationId) {
          var q2 = quotes.find(function(x) { return x.id === ord.quotationId; });
          leadId = q2 ? (q2.leadId || null) : null;
        }
      }
    }

    if (!leadId) return { leadId: null, quoteIds: [], orderIds: [], invoiceIds: [] };

    var quoteIds = quotes.filter(function(q) { return q.leadId === leadId; }).map(function(q) { return q.id; });
    var orderIds = orders.filter(function(o) { return o.leadId === leadId || quoteIds.indexOf(o.quotationId) !== -1; }).map(function(o) { return o.id; });
    var invoiceIds = invoices.filter(function(i) { return orderIds.indexOf(i.orderId) !== -1; }).map(function(i) { return i.id; });

    return { leadId: leadId, quoteIds: quoteIds, orderIds: orderIds, invoiceIds: invoiceIds };
  },

  // Merges attachments from every stage of the same deal (Lead ->
  // Quotation(s) -> Order(s) -> Invoice(s)) into one list, so a document
  // attached at any stage is visible at every other stage of that same
  // deal instead of only where it was originally uploaded. Each entry is
  // tagged with which stage it actually lives on (_stage/_stageRef) so
  // the UI can label it and only offer removal for the current record's
  // own attachments. A record with no resolvable chain (e.g. not yet
  // linked to a Lead) just falls back to its own attachments.
  getDealChainAttachments: function(colName, record) {
    if (!record) return [];
    var chain = this._resolveDealChainIds(colName, record);
    if (!chain.leadId) return record.attachments || [];

    var leads = this.getCollection('leads') || [];
    var quotes = this.getCollection('quotations') || [];
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];

    var lead = leads.find(function(l) { return l.id === chain.leadId; });
    var all = [];
    function addFrom(rec, stageLabel, ref) {
      if (!rec || !Array.isArray(rec.attachments)) return;
      rec.attachments.forEach(function(a) {
        var copy = {};
        for (var k in a) { copy[k] = a[k]; }
        copy._stage = stageLabel;
        copy._stageRef = ref;
        copy._stageRecordId = rec.id;
        all.push(copy);
      });
    }
    addFrom(lead, 'Lead', lead && (lead.leadNumber || lead.id));
    quotes.filter(function(q) { return chain.quoteIds.indexOf(q.id) !== -1; }).forEach(function(q) {
      addFrom(q, 'Quotation', q.quoteNumber || q.id);
    });
    orders.filter(function(o) { return chain.orderIds.indexOf(o.id) !== -1; }).forEach(function(o) {
      addFrom(o, 'Order', o.poNumber || o.id);
    });
    invoices.filter(function(i) { return chain.invoiceIds.indexOf(i.id) !== -1; }).forEach(function(i) {
      addFrom(i, 'Invoice', i.invoiceNumber || i.id);
    });

    // De-dup in case the exact same file somehow ended up saved at two
    // stages (e.g. copy-pasted rather than cross-referenced).
    var seen = {};
    return all.filter(function(a) {
      var key = (a.name || '') + '|' + (a.size || '') + '|' + a._stage;
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    });
  },

  // Scopes a Quotation/Order/Invoice Primary Approval item to the specific
  // approver(s) actually responsible for its vertical, instead of every
  // Primary-Approver-flagged employee company-wide seeing every item. An
  // approver's own employees.approvalVerticals (set on the Employees page)
  // lists which verticals they handle - empty/unset means unrestricted
  // (sees everything, the safe default for anyone not yet explicitly
  // scoped). If nobody's approvalVerticals actually matches an item (a
  // typo'd vertical, or a vertical with no assigned approver), it falls
  // back to visible-to-everyone rather than silently getting stuck with
  // no one able to approve it.
  _isApprovalVisibleToMe: function(itemVertical, employees) {
    var myEmpId = (typeof localStorage !== 'undefined') ? localStorage.getItem('employeeId') : null;
    var me = (employees || []).find(function(e) { return e.employeeId === myEmpId; });
    if (!me) return true;

    function matches(verticals) {
      if (!verticals || !verticals.length) return false;
      if (!itemVertical) return false;
      return verticals.some(function(v) { return itemVertical.indexOf(v) !== -1; });
    }

    var myVerticals = me.approvalVerticals || [];
    if (!myVerticals.length) return true; // unrestricted approver sees everything
    if (matches(myVerticals)) return true; // it's in my own assigned scope

    // I'm restricted and this isn't mine - defer to whichever restricted
    // approver DOES match. Only fall back to showing it to me if nobody
    // else with an explicit vertical assignment matches either.
    var someoneElseMatches = (employees || []).some(function(e) {
      if (e.employeeId === myEmpId || !e.isPrimaryApprover) return false;
      return matches(e.approvalVerticals || []);
    });
    return !someoneElseMatches;
  },

  // Every pending-approval situation the Approvals hub (approvals.html)
  // shows, in one shared place - used both by that page and by the
  // "pending approvals" popup (auth-guard.js), so the two can never drift
  // out of sync with each other. hasApprovalAuthority() is defined
  // globally in auth-guard.js.
  getApprovalSections: function() {
    var self = this;
    var quotes = this.getCollection('quotations') || [];
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];
    var payments = this.getCollection('payments') || [];
    var arAdjustments = this.getCollection('arAdjustments') || [];
    var travelApprovals = this.getCollection('travelApprovals') || [];
    var expenses = this.getCollection('expenses') || [];
    var employeesForReporting = this.getCollection('employees') || [];

    var sections = [];

    var myEmpIdForReporting = (typeof localStorage !== 'undefined') ? localStorage.getItem('employeeId') : null;
    var iAmSomeonesManager = employeesForReporting.some(function(e) { return e.reportsTo === myEmpIdForReporting; });
    if (iAmSomeonesManager || window.hasApprovalAuthority('isDirector')) {
      sections.push({
        key: 'travel-claim-manager',
        title: 'Travel Expense Claims — Reporting Manager Approval',
        icon: '🧳',
        items: expenses.filter(function(e) {
          if (e.category !== 'Travelling' || e.status !== 'Pending Manager Approval') return false;
          if (myEmpIdForReporting && myEmpIdForReporting === e.employeeId) return false;
          if (window.hasApprovalAuthority('isDirector')) return true;
          var traveler = employeesForReporting.find(function(emp) { return emp.employeeId === e.employeeId; });
          return !!(traveler && traveler.reportsTo && myEmpIdForReporting === traveler.reportsTo);
        }),
        rowFn: function(e) {
          return { ref: e.voucherNo || e.id, customer: e.clientName || e.payee, amount: e.amount, by: e.payee, date: e.date, link: 'expenses.html?claimApproveId=' + encodeURIComponent(e.id) };
        }
      });
    }

    if (window.hasApprovalAuthority('isPrimaryApprover')) {
      sections.push({
        key: 'quote-primary', title: 'Quotations — Primary Approval', icon: '📑',
        items: quotes.filter(function(q) { return q.status === 'Pending Approval' && self._isApprovalVisibleToMe(q.vertical, employeesForReporting); }),
        rowFn: function(q) { return { ref: q.quoteNumber || q.id, customer: q.customerName, amount: q.grandTotal, by: q.employeeName, date: q.createdDate, link: 'quotations.html?approveId=' + encodeURIComponent(q.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isFinalApprover')) {
      sections.push({
        key: 'quote-ratify', title: 'Quotations — Final Approval', icon: '✅',
        items: quotes.filter(function(q) { return q.status === 'Approved' && q.directorRatificationStatus === 'Pending'; }),
        rowFn: function(q) { return { ref: q.quoteNumber || q.id, customer: q.customerName, amount: q.grandTotal, by: q.primaryApprovedBy, date: q.primaryApprovedAt, link: 'quotations.html?approveId=' + encodeURIComponent(q.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isPrimaryApprover')) {
      sections.push({
        key: 'order-primary', title: 'Orders — Primary Approval', icon: '📦',
        items: orders.filter(function(o) { return o.status === 'Pending Primary Approval' && self._isApprovalVisibleToMe(o.vertical, employeesForReporting); }),
        rowFn: function(o) { return { ref: o.poNumber || o.id, customer: o.customerName, amount: o.orderValue || o.value, by: o.employeeName, date: o.createdDate, link: 'orders.html?approveId=' + encodeURIComponent(o.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isFinalApprover')) {
      sections.push({
        key: 'order-ratify', title: 'Orders — Final Approval', icon: '✅',
        items: orders.filter(function(o) { return o.status === 'Booked' && o.directorRatificationStatus === 'Pending'; }),
        rowFn: function(o) { return { ref: o.poNumber || o.id, customer: o.customerName, amount: o.orderValue || o.value, by: o.primaryApprovedBy, date: o.primaryApprovedAt, link: 'orders.html?approveId=' + encodeURIComponent(o.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isPrimaryApprover')) {
      sections.push({
        key: 'invoice-primary', title: 'Invoices — Primary Approval', icon: '🧾',
        items: invoices.filter(function(i) { return i.status === 'Pending Senior Approval' && self._isApprovalVisibleToMe(i.vertical, employeesForReporting); }),
        rowFn: function(i) { return { ref: i.invoiceNumber || i.id, customer: i.customerName, amount: i.grandTotal, by: i.employeeName, date: i.invoiceDate, link: 'invoices.html?approveId=' + encodeURIComponent(i.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isFinalApprover')) {
      sections.push({
        key: 'invoice-ratify', title: 'Invoices — Final Approval', icon: '✅',
        items: invoices.filter(function(i) { return (i.status === 'Approved' || i.status === 'Issued') && i.directorRatificationStatus === 'Pending'; }),
        rowFn: function(i) { return { ref: i.invoiceNumber || i.id, customer: i.customerName, amount: i.grandTotal, by: i.approvalInfo ? i.approvalInfo.approvedBy : '', date: i.invoiceDate, link: 'invoices.html?approveId=' + encodeURIComponent(i.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isPrimaryApprover')) {
      sections.push({
        key: 'travel-primary', title: 'Travel Pre-Approvals — Reporting Manager Approval', icon: '✈️',
        items: travelApprovals.filter(function(t) { return t.status === 'Pending Manager Approval'; }),
        rowFn: function(t) { return { ref: t.id, customer: t.places, amount: t.estimatedBudget, by: t.employeeName, date: t.appliedDate, link: 'expenses.html?tab=travel-app&approveId=' + encodeURIComponent(t.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isFinalApprover')) {
      sections.push({
        key: 'travel-ratify', title: 'Travel Pre-Approvals — Director Approval', icon: '✅',
        items: travelApprovals.filter(function(t) { return t.status === 'Pending Director Approval'; }),
        rowFn: function(t) { return { ref: t.id, customer: t.places, amount: t.estimatedBudget, by: t.managerApprovedBy || t.employeeName, date: t.startDate, link: 'expenses.html?tab=travel-app&approveId=' + encodeURIComponent(t.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isFinanceHead')) {
      sections.push({
        key: 'payment-verify', title: 'Payments — Finance Verification', icon: '💳',
        items: payments.filter(function(p) { return p.status === 'Pending Finance Verification'; }),
        rowFn: function(p) { return { ref: p.receiptNumber || p.id, customer: p.customerName, amount: p.amount, by: p.employeeName, date: p.paymentDate, link: 'payments.html?approveId=' + encodeURIComponent(p.id) }; }
      });
    }

    if (window.hasApprovalAuthority('isPrimaryApprover') || window.hasApprovalAuthority('isFinanceHead') || window.hasApprovalAuthority('isDirector')) {
      sections.push({
        key: 'writeoff-signoff', title: 'Payment Write-Offs / Goodwill — Your Sign-Off', icon: '⚖️',
        items: arAdjustments.filter(function(adj) {
          if (adj.status !== 'Pending Director Approval') return false;
          return (window.hasApprovalAuthority('isPrimaryApprover') && !adj.primaryApproverSignoff) ||
                 (window.hasApprovalAuthority('isFinanceHead') && !adj.financeHeadSignoff) ||
                 (window.hasApprovalAuthority('isDirector') && !adj.directorSignoff);
        }),
        rowFn: function(adj) { return { ref: adj.adjustmentNumber || adj.refNumber || adj.id, customer: adj.customerName, amount: adj.adjustmentAmount, by: adj.requestedBy, date: adj.requestedDate, link: 'payments.html?action=adjustments&approveId=' + encodeURIComponent(adj.id) }; }
      });
    }

    return sections;
  },

  // Resolves to every active employee holding a given approval-authority
  // flag, as {email, name} pairs - used to pick who gets notified by
  // email when something newly needs their approval.
  _employeesWithFlag: function(employees, flag) {
    return (employees || [])
      .filter(function(e) { return e && e[flag] === true && e.isActive !== false && e.email; })
      .map(function(e) { return { email: e.email, name: e.fullName }; });
  },

  // A travel expense claim/bill routes to the claimant's actual Reporting
  // Manager specifically (see getApprovalSections above), not a flag -
  // falls back to notifying the Director(s) if the claimant has no
  // reportsTo set, so a claim never silently notifies nobody.
  _reportingManagerOf: function(employees, employeeId) {
    var emp = (employees || []).find(function(e) { return e.employeeId === employeeId; });
    if (emp && emp.reportsTo) {
      var mgr = employees.find(function(e) { return e.employeeId === emp.reportsTo; });
      if (mgr && mgr.email) return [{ email: mgr.email, name: mgr.fullName }];
    }
    return this._employeesWithFlag(employees, 'isDirector');
  },

  // One entry per approval stage shown in getApprovalSections above -
  // matches(oldRecord, newRecord) detects the record *newly* entering
  // that stage (oldRecord is null for a brand-new record), so a plain
  // re-save that leaves the status unchanged never re-notifies anyone.
  APPROVAL_NOTIFICATION_RULES: [
    {
      collection: 'quotations',
      matches: function(o, n) { return n.status === 'Pending Approval' && (!o || o.status !== 'Pending Approval'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isPrimaryApprover'); },
      subject: function(n) { return 'Approval needed: Quotation ' + (n.quoteNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Quotation ' + (n.quoteNumber || n.id) + ' for ' + (n.customerName || '') + ' (' + (window.formatINR ? window.formatINR(n.grandTotal) : n.grandTotal) + '), raised by ' + (n.employeeName || '') + ', is awaiting your Primary Approval.'; },
      link: function(n) { return 'quotations.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'quotations',
      matches: function(o, n) { return n.status === 'Approved' && n.directorRatificationStatus === 'Pending' && !(o && o.status === 'Approved' && o.directorRatificationStatus === 'Pending'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isFinalApprover'); },
      subject: function(n) { return 'Final approval needed: Quotation ' + (n.quoteNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Quotation ' + (n.quoteNumber || n.id) + ' for ' + (n.customerName || '') + ' (' + (window.formatINR ? window.formatINR(n.grandTotal) : n.grandTotal) + ') has cleared Primary Approval and is awaiting your Final Approval.'; },
      link: function(n) { return 'quotations.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'orders',
      matches: function(o, n) { return n.status === 'Pending Primary Approval' && (!o || o.status !== 'Pending Primary Approval'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isPrimaryApprover'); },
      subject: function(n) { return 'Approval needed: Order ' + (n.poNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Order ' + (n.poNumber || n.id) + ' for ' + (n.customerName || '') + ' (' + (window.formatINR ? window.formatINR(n.orderValue || n.value) : (n.orderValue || n.value)) + '), raised by ' + (n.employeeName || '') + ', is awaiting your Primary Approval.'; },
      link: function(n) { return 'orders.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'orders',
      matches: function(o, n) { return n.status === 'Booked' && n.directorRatificationStatus === 'Pending' && !(o && o.status === 'Booked' && o.directorRatificationStatus === 'Pending'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isFinalApprover'); },
      subject: function(n) { return 'Final approval needed: Order ' + (n.poNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Order ' + (n.poNumber || n.id) + ' for ' + (n.customerName || '') + ' has cleared Primary Approval and is awaiting your Final Approval.'; },
      link: function(n) { return 'orders.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'invoices',
      matches: function(o, n) { return n.status === 'Pending Senior Approval' && (!o || o.status !== 'Pending Senior Approval'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isPrimaryApprover'); },
      subject: function(n) { return 'Approval needed: Invoice ' + (n.invoiceNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Invoice ' + (n.invoiceNumber || n.id) + ' for ' + (n.customerName || '') + ' (' + (window.formatINR ? window.formatINR(n.grandTotal) : n.grandTotal) + '), raised by ' + (n.employeeName || '') + ', is awaiting your Primary Approval.'; },
      link: function(n) { return 'invoices.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'invoices',
      matches: function(o, n) { return (n.status === 'Approved' || n.status === 'Issued') && n.directorRatificationStatus === 'Pending' && !(o && (o.status === 'Approved' || o.status === 'Issued') && o.directorRatificationStatus === 'Pending'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isFinalApprover'); },
      subject: function(n) { return 'Final approval needed: Invoice ' + (n.invoiceNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Invoice ' + (n.invoiceNumber || n.id) + ' for ' + (n.customerName || '') + ' has cleared Primary Approval and is awaiting your Final Approval.'; },
      link: function(n) { return 'invoices.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'travelApprovals',
      matches: function(o, n) { return n.status === 'Pending Manager Approval' && (!o || o.status !== 'Pending Manager Approval'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isPrimaryApprover'); },
      subject: function(n) { return 'Approval needed: Travel Pre-Approval - ' + (n.places || n.id); },
      summary: function(n) { return 'A travel pre-approval request for ' + (n.places || '') + ' by ' + (n.employeeName || '') + ' is awaiting your Reporting Manager Approval.'; },
      link: function(n) { return 'expenses.html?tab=travel-app&approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'travelApprovals',
      matches: function(o, n) { return n.status === 'Pending Director Approval' && (!o || o.status !== 'Pending Director Approval'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isFinalApprover'); },
      subject: function(n) { return 'Final approval needed: Travel Pre-Approval - ' + (n.places || n.id); },
      summary: function(n) { return 'A travel pre-approval request for ' + (n.places || '') + ' by ' + (n.employeeName || '') + ' has cleared Manager Approval and is awaiting your Director Approval.'; },
      link: function(n) { return 'expenses.html?tab=travel-app&approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'payments',
      matches: function(o, n) { return n.status === 'Pending Finance Verification' && (!o || o.status !== 'Pending Finance Verification'); },
      recipients: function(n, emps, self) { return self._employeesWithFlag(emps, 'isFinanceHead'); },
      subject: function(n) { return 'Verification needed: Payment ' + (n.receiptNumber || n.id) + ' - ' + (n.customerName || ''); },
      summary: function(n) { return 'Payment ' + (n.receiptNumber || n.id) + ' for ' + (n.customerName || '') + ' (' + (window.formatINR ? window.formatINR(n.amount) : n.amount) + ') is awaiting your Finance Verification.'; },
      link: function(n) { return 'payments.html?approveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'expenses',
      matches: function(o, n) { return n.category === 'Travelling' && n.status === 'Pending Manager Approval' && (!o || o.status !== 'Pending Manager Approval'); },
      recipients: function(n, emps, self) { return self._reportingManagerOf(emps, n.employeeId); },
      subject: function(n) { return 'Approval needed: Travel Expense Claim - ' + (n.voucherNo || n.id); },
      summary: function(n) { return 'A travel expense claim (' + (n.voucherNo || n.id) + ') from ' + (n.payee || '') + ' for ' + (window.formatINR ? window.formatINR(n.amount) : n.amount) + ' is awaiting your approval as their Reporting Manager.'; },
      link: function(n) { return 'expenses.html?claimApproveId=' + encodeURIComponent(n.id); }
    },
    {
      collection: 'arAdjustments',
      matches: function(o, n) { return n.status === 'Pending Director Approval' && (!o || o.status !== 'Pending Director Approval'); },
      recipients: function(n, emps, self) {
        var a = self._employeesWithFlag(emps, 'isPrimaryApprover');
        var b = self._employeesWithFlag(emps, 'isFinanceHead');
        var c = self._employeesWithFlag(emps, 'isDirector');
        var seen = {};
        return a.concat(b, c).filter(function(r) { if (seen[r.email]) return false; seen[r.email] = true; return true; });
      },
      subject: function(n) { return 'Sign-off needed: Payment Write-Off/Goodwill - ' + (n.adjustmentNumber || n.refNumber || n.id); },
      summary: function(n) { return 'A payment write-off/goodwill adjustment (' + (n.adjustmentNumber || n.refNumber || n.id) + ') for ' + (n.customerName || '') + ' (' + (window.formatINR ? window.formatINR(n.adjustmentAmount) : n.adjustmentAmount) + ') is awaiting your sign-off.'; },
      link: function(n) { return 'payments.html?action=adjustments&approveId=' + encodeURIComponent(n.id); }
    }
  ],

  // Fire-and-forget: never blocks or fails the real save. Sends one email
  // per matching rule per recipient, from the current signed-in user's
  // own mailbox (Gmail-first, Brevo fallback - see email-service.js),
  // whenever a record newly enters a stage listed in
  // APPROVAL_NOTIFICATION_RULES above.
  notifyApproversIfNeeded: function(colName, oldRecord, newRecord) {
    try {
      if (!newRecord || !window.BrevoMailer || typeof window.hasApprovalAuthority !== 'function') return;
      var self = this;
      var employees = this.getCollection('employees') || [];
      var rules = this.APPROVAL_NOTIFICATION_RULES.filter(function(r) { return r.collection === colName; });
      rules.forEach(function(rule) {
        if (!rule.matches(oldRecord, newRecord)) return;
        var recipients = rule.recipients(newRecord, employees, self) || [];
        recipients.forEach(function(rec) {
          if (!rec || !rec.email) return;
          var body = rule.summary(newRecord) + '\n\nReview it here: ' + (typeof window !== 'undefined' ? window.location.origin : '') + '/' + rule.link(newRecord);
          window.BrevoMailer.sendViaGmailWithFallback({
            to: rec.email,
            toName: rec.name || '',
            subject: rule.subject(newRecord),
            textContent: body
          }).catch(function(err) {
            console.warn('Approval notification email failed (' + colName + '/' + newRecord.id + ' -> ' + rec.email + '):', err);
          });
        });
      });
    } catch (e) {
      console.warn('notifyApproversIfNeeded error:', e);
    }
  },

  saveRecord: function(colName, record) {
    if (!record || typeof record !== 'object') return Promise.resolve({ record: null, synced: false });
    var sanitized = this.sanitizeRecord(record);
    // PAN / bank / salary never go up inside an 'employees' record any more
    // (that list is readable by every login) - they live in employeePrivate.
    if (colName === 'employees') {
      sanitized = Object.assign({}, sanitized);
      this.EMPLOYEE_PRIVATE_FIELDS.forEach(function(k) { delete sanitized[k]; });
    }
    if (!sanitized.id) {
      sanitized.id = colName.substring(0, 3) + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    }

    var items = this.getCollection(colName);
    var index = items.findIndex(function(it) { return it.id === sanitized.id || it.docId === sanitized.id; });
    var oldRecordForNotify = index >= 0 ? items[index] : null;
    if (colName === 'leads') {
      this._stampLeadStage(sanitized, oldRecordForNotify);
      var leadView = Object.assign({}, oldRecordForNotify || {}, sanitized);
      if (leadView.customerName || leadView.contactPhone) sanitized.dupKeys = this.leadDupKeys(leadView);
    }
    if (index >= 0) {
      items[index] = Object.assign({}, items[index], sanitized);
    } else {
      items.push(sanitized);
    }
    var savedRecord = index >= 0 ? items[index] : sanitized;
    this.saveCollection(colName, items);
    this.syncToGoogleSheet(colName, index >= 0 ? 'update' : 'create', sanitized);
    this.notifyApproversIfNeeded(colName, oldRecordForNotify, savedRecord);

    // No internet (owner 2026-12-14, Subhashini's request): keep the save
    // on this device, mark it "waiting to upload" right away instead of
    // making the person wait for a 15s timeout, and still hand it to the
    // Firestore SDK (which sends it by itself once the connection is back
    // if this page is still open). retryFailedSyncs uploads it otherwise.
    if (this.isOffline()) {
      var selfOff = this;
      this._setSyncFailedFlag(colName, sanitized.id, true);
      this.showSyncWarningBanner(this.OFFLINE_SAVE_MESSAGE);
      if (this.isFirebaseAvailable()) {
        try {
          window.db.collection(colName).doc(sanitized.id).set(this._firestorePayload(sanitized), { merge: true })
            .then(function() { selfOff._setSyncFailedFlag(colName, sanitized.id, false); })
            .catch(function() {});
        } catch (eOff) {}
      }
      return Promise.resolve({ record: sanitized, synced: false, offline: true });
    }

    if (this.isFirebaseAvailable()) {
      try {
        var self = this;
        return this._withFirestoreTimeout(window.db.collection(colName).doc(sanitized.id).set(this._firestorePayload(sanitized), { merge: true }))
          .then(function() {
            self._setSyncFailedFlag(colName, sanitized.id, false);
            return { record: sanitized, synced: true };
          })
          .catch(function(err) {
            console.error("Firestore saveRecord error for " + colName + "/" + sanitized.id + ":", err);
            self._setSyncFailedFlag(colName, sanitized.id, true);
            self.showSyncWarningBanner();
            return { record: sanitized, synced: false };
          });
      } catch (e) {
        console.error("Exception in saveRecord for " + colName + ":", e);
        this._setSyncFailedFlag(colName, sanitized.id, true);
        this.showSyncWarningBanner();
        return Promise.resolve({ record: sanitized, synced: false });
      }
    }
    this._setSyncFailedFlag(colName, sanitized.id, true);
    this.showSyncWarningBanner();
    return Promise.resolve({ record: sanitized, synced: false });
  },

  // Saves a NEW record whose number is also its database id (quotations:
  // "QT-2027-040" -> id "QT-2027-040-R1") without ever overwriting someone
  // else's record (FDE Round 3, 2026-12-26). The number used to be "highest
  // number on THIS device + 1": two people saving in the same second both
  // got 040 - the second save was refused (staff) or OVERWROTE the first
  // quotation (admin). Now the id is claimed inside a Firestore
  // transaction: if it is already taken (or the number is in use under any
  // other id) the next number is tried. Offline (no transaction possible)
  // the record gets an id nobody else can have (number + "-OFF-xxxx") and
  // `numberProvisional: true`; `confirmProvisionalNumbers` re-checks the
  // number once back online.
  //   opts.numberField  e.g. 'quoteNumber'
  //   opts.prefix       e.g. 'QT-2027-'   (number = prefix + 3 digits)
  //   opts.startAt      first number to try (local highest + 1)
  //   opts.idFor(number) -> document id
  //   opts.replaceId    id of a local placeholder copy to replace (optional)
  // Resolves { record, number, synced, provisional }.
  createNumberedRecord: function(colName, record, opts) {
    var self = this;
    var pad = function(n) { return opts.prefix + String(n).padStart(3, '0'); };
    var putLocal = function(rec) {
      var items = self.getCollection(colName).filter(function(it) {
        return it.id !== rec.id && (!opts.replaceId || it.id !== opts.replaceId);
      });
      items.push(rec);
      self.saveCollection(colName, items);
    };
    var saveProvisional = function(n) {
      var number = pad(n);
      var rec = Object.assign({}, record);
      rec[opts.numberField] = number;
      rec.id = opts.idFor(number) + '-OFF-' + Math.random().toString(36).substr(2, 4).toUpperCase();
      rec.numberProvisional = true;
      self._provisionalIds(colName, rec.id, true);
      if (opts.replaceId) putLocal(self.sanitizeRecord(rec));
      return self.saveRecord(colName, rec).then(function(res) {
        return { record: res.record || rec, number: number, synced: !!res.synced, provisional: true };
      });
    };
    if (!this.isFirebaseAvailable()) {
      var localRec = Object.assign({}, record);
      localRec[opts.numberField] = pad(opts.startAt);
      localRec.id = opts.idFor(localRec[opts.numberField]);
      if (opts.replaceId) putLocal(self.sanitizeRecord(localRec));
      return this.saveRecord(colName, localRec).then(function(res) {
        return { record: res.record || localRec, number: localRec[opts.numberField], synced: false, provisional: false };
      });
    }
    if (this.isOffline() || typeof window.db.runTransaction !== 'function') return saveProvisional(opts.startAt);

    var tries = 0;
    var attempt = function(n) {
      var number = pad(n);
      var rec = Object.assign({}, record);
      rec[opts.numberField] = number;
      rec.id = opts.idFor(number);
      delete rec.numberProvisional;
      var sanitized = self.sanitizeRecord(rec);
      var ref = window.db.collection(colName).doc(sanitized.id);
      var usedElsewhere = window.db.collection(colName).where(opts.numberField, '==', number).limit(1).get()
        .then(function(snap) { return !snap.empty; });
      return self._withFirestoreTimeout(usedElsewhere.then(function(used) {
        if (used) return false;
        return window.db.runTransaction(function(t) {
          return t.get(ref).then(function(doc) {
            if (doc.exists) return false;
            t.set(ref, self._firestorePayload(sanitized));
            return true;
          });
        });
      })).then(function(claimed) {
        if (!claimed) {
          tries++;
          if (tries > 50) throw new Error('No free number found after 50 tries');
          // Jump straight past the highest number already in the database
          // (many people saving at once would otherwise step 1 by 1).
          return window.db.collection(colName).where(opts.numberField, '>=', opts.prefix)
            .where(opts.numberField, '<', opts.prefix + '\uf8ff').get()
            .then(function(snap) {
              var max = n;
              snap.docs.forEach(function(d) {
                var k = parseInt(String(d.data()[opts.numberField] || '').slice(opts.prefix.length), 10);
                if (!isNaN(k) && k > max) max = k;
              });
              return attempt(max + 1);
            }, function() { return attempt(n + 1); });
        }
        putLocal(sanitized);
        self._setSyncFailedFlag(colName, sanitized.id, false);
        self.syncToGoogleSheet(colName, 'create', sanitized);
        self.notifyApproversIfNeeded(colName, null, sanitized);
        return { record: sanitized, number: number, synced: true, provisional: false };
      });
    };
    // startFromHighest: this device may only see some of the records (staff
    // download only their own leads), so first look up the highest number
    // in the database and continue after it - never fill an old gap.
    var firstTry = !opts.startFromHighest ? Promise.resolve(opts.startAt) :
      self._withFirestoreTimeout(window.db.collection(colName).where(opts.numberField, '>=', opts.prefix)
        .where(opts.numberField, '<', opts.prefix + '\uf8ff').get()).then(function(snap) {
          var max = opts.startAt - 1;
          snap.docs.forEach(function(d) {
            var k = parseInt(String(d.data()[opts.numberField] || '').slice(opts.prefix.length), 10);
            if (!isNaN(k) && k > max) max = k;
          });
          return max + 1;
        }, function() { return opts.startAt; });
    return firstTry.then(function(n) { return attempt(n); }).catch(function(err) {
      console.warn('createNumberedRecord: could not reserve a number online, saving with a provisional number:', err);
      return saveProvisional(opts.startAt + tries);
    });
  },

  // Back online: a record saved offline with a provisional number keeps
  // its id; only its NUMBER is changed if someone else took that number
  // meanwhile (owner may update own record). Returns the list of changes.
  // Ids of records THIS device saved with a provisional number (only this
  // device may renumber them - never touch a colleague's record).
  _provisionalIds: function(colName, id, add) {
    var key = 'provisionalNumberIds_' + colName, list = [];
    try { list = JSON.parse(localStorage.getItem(key) || '[]') || []; } catch (e) { list = []; }
    if (id) {
      list = list.filter(function(x) { return x !== id; });
      if (add) list.push(id);
      try { localStorage.setItem(key, JSON.stringify(list)); } catch (e2) {}
    }
    return list;
  },

  confirmProvisionalNumbers: function(colName, numberField, prefixOf) {
    var self = this;
    if (!this.isFirebaseAvailable() || this.isOffline()) return Promise.resolve([]);
    var myIds = this._provisionalIds(colName);
    if (!myIds.length) return Promise.resolve([]);
    var mine = this.getCollection(colName).filter(function(r) { return myIds.indexOf(r.id) !== -1 && r.numberProvisional && !r._syncFailed; });
    var changes = [];
    return mine.reduce(function(p, rec) {
      return p.then(function() {
        return window.db.collection(colName).where(numberField, '==', rec[numberField]).get().then(function(snap) {
          var others = snap.docs.filter(function(d) { return d.id !== rec.id; });
          self._provisionalIds(colName, rec.id, false);
          if (!others.length) {
            var keep = Object.assign({}, rec, { numberProvisional: false });
            return self.saveRecord(colName, keep);
          }
          var prefix = prefixOf(rec[numberField]);
          var all = self.getCollection(colName).map(function(r) { return r[numberField] || ''; });
          return window.db.collection(colName).where(numberField, '>=', prefix).where(numberField, '<', prefix + '\uf8ff').get().then(function(s2) {
            s2.docs.forEach(function(d) { all.push(d.data()[numberField] || ''); });
            var max = 0;
            all.forEach(function(num) {
              if (num.indexOf(prefix) === 0) { var k = parseInt(num.slice(prefix.length), 10); if (!isNaN(k) && k > max) max = k; }
            });
            var newNumber = prefix + String(max + 1).padStart(3, '0');
            changes.push({ id: rec.id, from: rec[numberField], to: newNumber });
            var upd = Object.assign({}, rec, { numberProvisional: false });
            upd[numberField] = newNumber;
            if (self.logAudit) self.logAudit(colName, rec.id, 'UPDATE', 'Number ' + rec[numberField] + ' was already used by someone else while this was saved offline - renumbered to ' + newNumber);
            return self.saveRecord(colName, upd);
          });
        });
      });
    }, Promise.resolve()).then(function() { return changes; }, function(err) {
      console.warn('confirmProvisionalNumbers failed (will retry next visit):', err);
      return changes;
    });
  },

  deleteRecord: function(colName, id) {
    var items = this.getCollection(colName);
    var filtered = items.filter(function(it) {
      return it.id !== id && it.docId !== id;
    });
    this.saveCollection(colName, filtered);
    this.syncToGoogleSheet(colName, 'delete', { id: id });

    if (this.isFirebaseAvailable()) {
      try {
        var self = this;
        return this._withFirestoreTimeout(window.db.collection(colName).doc(id).delete())
          .then(function() {
            return { id: id, synced: true };
          })
          .catch(function(err) {
            console.error("Firestore deleteRecord error for " + colName + "/" + id + ":", err);
            self.showSyncWarningBanner();
            return { id: id, synced: false };
          });
      } catch (e) {
        console.error("Exception in deleteRecord for " + colName + ":", e);
        this.showSyncWarningBanner();
        return Promise.resolve({ id: id, synced: false });
      }
    }
    this.showSyncWarningBanner();
    return Promise.resolve({ id: id, synced: false });
  },

  addItem: function(colName, item) {
    if (!item.id) {
      item.id = colName.substring(0, 3) + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
    }
    this.saveRecord(colName, item);
    return item;
  },

  updateItem: function(colName, id, updates) {
    var items = this.getCollection(colName);
    var target = null;
    for (var i = 0; i < items.length; i++) {
      if (items[i].id === id || items[i].docId === id) {
        target = items[i];
        break;
      }
    }
    if (!target) target = { id: id };
    for (var key in updates) {
      target[key] = updates[key];
    }
    this.saveRecord(colName, target);
  },

  deleteItem: function(colName, id) {
    this.deleteRecord(colName, id);
  },

  // True when this page is running inside a known iOS "in-app browser"
  // (opened from a link inside WhatsApp/Instagram/Facebook/Messenger/Line,
  // not real Safari or a Home-Screen-installed PWA) - these embedded
  // WebViews commonly block navigator.geolocation outright regardless of
  // anything this app does, even though every other feature (which needs
  // no device permission) works fine in them. This is the single most
  // common real-world cause of "GPS doesn't work on my iPhone, everything
  // else does" - no retry/timeout tuning can work around it, only opening
  // the same link in real Safari can.
  _isLikelyIosInAppBrowser: function(userAgent) {
    var ua = String(userAgent || '');
    if (!/iPhone|iPad|iPod/i.test(ua)) return false;
    return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|WhatsApp|Twitter|TikTok/i.test(ua);
  },

  // Shared live-GPS capture used by both the Attendance page's own GPS
  // retry control and the DWM "Start/Finish My Day" punch buttons. The
  // inline rose error banner (#gps-error-alert/#gps-error-message) only
  // exists on attendance.html, so it's simply skipped when absent — the
  // caller still gets the error reason via the callback either way.
  //
  // iOS Safari routinely takes longer than Android Chrome to get a
  // high-accuracy GPS fix (especially indoors, where it falls back to
  // slower WiFi-based positioning) and can time out on a single short
  // attempt that would have succeeded on a second, lower-accuracy try. On
  // a genuine timeout or "position unavailable" (but NOT a flat permission
  // denial, which no retry fixes), this automatically retries once with
  // enableHighAccuracy off and a longer timeout before giving up.
  captureLiveGpsLocation: function(callback) {
    var self = this;
    var errAlert = document.getElementById('gps-error-alert');
    var errMsg = document.getElementById('gps-error-message');
    if (errAlert) errAlert.classList.add('hidden');

    if (this._isLikelyIosInAppBrowser(navigator.userAgent)) {
      var inAppTxt = "This link was opened inside another app's built-in browser, which blocks location access on iPhone even though the rest of the app works. Tap the ••• or share icon and choose \"Open in Safari\" (or \"Open in Browser\"), then try Punch In/Out again from there.";
      if (errAlert && errMsg) { errAlert.classList.remove('hidden'); errMsg.innerText = inAppTxt; }
      callback(null, inAppTxt);
      return;
    }

    if (!navigator.geolocation) {
      if (errAlert && errMsg) {
        errAlert.classList.remove('hidden');
        errMsg.innerText = "Geolocation / GPS is not supported by your device or browser. Attendance cannot be marked without location verification.";
      }
      callback(null, "Geolocation unsupported");
      return;
    }

    var isIos = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');

    function describeError(error) {
      switch(error.code) {
        case error.PERMISSION_DENIED:
          return isIos
            ? "Location access permission was denied. Attendance CANNOT be marked when GPS is denied.\n\nOn iPhone: open Settings -> Privacy & Security -> Location Services -> Safari Websites (or this app's name if you added it to your Home Screen) -> set to \"Allow\" or \"Ask Next Time\", then come back and try again."
            : "Location access permission was denied by user/browser. Attendance CANNOT be marked when GPS is denied. Please allow location access in browser/device settings.";
        case error.POSITION_UNAVAILABLE:
          return "GPS / Location Services are turned off or inactive on your device. Attendance CANNOT be marked. Please turn ON GPS on your mobile/computer and try again.";
        case error.TIMEOUT:
          return "GPS request timed out. Please ensure location services are turned ON, move near a window if indoors, and retry.";
        default:
          return "Could not detect live GPS location (" + (error.message || 'GPS inactive') + "). Attendance cannot be marked without location verification.";
      }
    }

    function toLocationObj(position) {
      var lat = position.coords.latitude;
      var lng = position.coords.longitude;
      var acc = Math.round(position.coords.accuracy || 0);
      return {
        latitude: lat,
        longitude: lng,
        accuracy: acc,
        timestamp: new Date().toISOString(),
        formattedLocation: "Lat: " + lat.toFixed(5) + ", Lng: " + lng.toFixed(5) + " (±" + acc + "m)",
        googleMapsUrl: "https://www.google.com/maps?q=" + lat + "," + lng
      };
    }

    function fail(error) {
      var txt = describeError(error);
      if (errAlert && errMsg) {
        errAlert.classList.remove('hidden');
        errMsg.innerText = txt;
      }
      callback(null, txt);
    }

    // A flat permission denial can never be fixed by retrying with
    // different options - only a settings change can, so that one case
    // skips straight to the (iOS-aware) error message instead of wasting
    // another ~15s on a second attempt that's guaranteed to fail the
    // same way.
    navigator.geolocation.getCurrentPosition(
      function(position) { callback(toLocationObj(position), null); },
      function(firstError) {
        if (firstError.code === firstError.PERMISSION_DENIED) {
          fail(firstError);
          return;
        }
        navigator.geolocation.getCurrentPosition(
          function(position) { callback(toLocationObj(position), null); },
          function(secondError) { fail(secondError); },
          { enableHighAccuracy: false, timeout: 15000, maximumAge: 0 }
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  },

  // Records today's Punch In. Called from the DWM page once the employee
  // confirms their morning plan is complete — the confirmation click IS
  // the punch-in moment, since DWM has no other single "planning done"
  // event to hang the timestamp on. Still re-checks the plan-exists rule
  // server-side (not just via a disabled button) so a stale UI can't
  // create a bad record.
  recordPunchIn: function(empId, empName, locationObj) {
    var today = getFormattedToday();
    var attendance = this.getCollection('attendance') || [];
    var existing = attendance.find(function(a) { return a.employeeId === empId && a.date === today; });
    if (existing) {
      return { success: false, reason: 'already-punched-in', record: existing };
    }

    var dwmActivities = this.getCollection('dwmActivities') || [];
    var todayDwm = dwmActivities.filter(function(a) { return a.employeeId === empId && a.date === today; });
    var tickedDwm = todayDwm.filter(function(a) { return a.isTicked !== false; });
    if (tickedDwm.length === 0) {
      return { success: false, reason: 'no-plan' };
    }

    // Locks in the ticked plan at the moment of Punch In: these rows can
    // never be deleted or unticked afterwards (mid-day additions still
    // can be, while still Pending - see deleteDwmActivity in dwm.js).
    var self = this;
    tickedDwm.forEach(function(a) {
      if (!a.lockedPlan) self.updateItem('dwmActivities', a.id, { lockedPlan: true });
    });

    var nowIso = new Date().toISOString();
    var newAtt = {
      employeeId: empId,
      employeeName: empName,
      date: today,
      punchInTime: nowIso,
      punchInLocation: locationObj,
      punchOutTime: null,
      punchOutLocation: null,
      workedHours: null,
      dwmPlanCount: tickedDwm.length,
      dwmAccomplishedCount: 0,
      status: 'Punched In'
    };
    this.addItem('attendance', newAtt);
    return { success: true, record: newAtt };
  },

  // Records today's Punch Out. Called from the DWM page once the employee
  // confirms every planned activity's accomplishment has been updated —
  // mirrors recordPunchIn's "the confirmation IS the timestamp" approach.
  recordPunchOut: function(empId, locationObj) {
    var today = getFormattedToday();
    var attendance = this.getCollection('attendance') || [];
    var todayAtt = attendance.find(function(a) { return a.employeeId === empId && a.date === today; });
    if (!todayAtt || todayAtt.status !== 'Punched In') {
      return { success: false, reason: 'not-punched-in' };
    }

    var dwmActivities = this.getCollection('dwmActivities') || [];
    var todayDwm = dwmActivities.filter(function(a) { return a.employeeId === empId && a.date === today; });
    var tickedDwm = todayDwm.filter(function(a) { return a.isTicked !== false; });
    var pendingCount = tickedDwm.filter(function(a) { return !a.accomplishmentStatus || a.accomplishmentStatus === 'Pending'; }).length;
    if (pendingCount > 0) {
      return { success: false, reason: 'pending-dwm', pendingCount: pendingCount, total: tickedDwm.length };
    }

    var accomplishedCount = tickedDwm.filter(function(a) { return a.accomplishmentStatus && a.accomplishmentStatus !== 'Pending'; }).length;
    var punchInTime = new Date(todayAtt.punchInTime);
    var punchOutTime = new Date();
    var diffMs = punchOutTime - punchInTime;
    var computedHours = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;
    if (computedHours <= 0) computedHours = 8.0;

    // Today's Daily Productivity Score, computed the instant the day is
    // confirmed complete - the same calculateDailyProductivity() the DWM
    // page itself shows, so what the employee saw live and what gets
    // ratified are always the identical number. It starts life Pending -
    // see ratifyDailyScore/rejectDailyScore/modifyDailyScore below - and
    // only counts toward anything (weekly/monthly reviews) once a
    // reporting manager has actually ratified or modified it.
    var autoScoreStats = this.calculateDailyProductivity(tickedDwm, 8.0);

    this.updateItem('attendance', todayAtt.id, {
      punchOutTime: punchOutTime.toISOString(),
      punchOutLocation: locationObj,
      workedHours: computedHours,
      dwmAccomplishedCount: accomplishedCount,
      status: 'Completed',
      autoScore: autoScoreStats.score,
      scoreRatificationStatus: 'Pending',
      finalScore: null,
      scoreRatifiedBy: null,
      scoreRatifiedByName: null,
      scoreRatifiedAt: null,
      scoreRatificationRemarks: null
    });

    return { success: true, workedHours: computedHours, punchOutTime: punchOutTime, autoScore: autoScoreStats.score };
  },

  // Reporting-manager action: accepts the system-computed Daily
  // Productivity Score exactly as-is. finalScore (what weekly/monthly
  // reviews actually average) becomes the autoScore.
  ratifyDailyScore: function(attId, reviewerEmpId, reviewerName, remarks) {
    var attendance = this.getCollection('attendance') || [];
    var att = attendance.find(function(a) { return a.id === attId; });
    if (!att || att.scoreRatificationStatus !== 'Pending') {
      return { success: false, reason: 'not-pending' };
    }

    this.updateItem('attendance', attId, {
      scoreRatificationStatus: 'Ratified',
      finalScore: att.autoScore,
      scoreRatifiedBy: reviewerEmpId,
      scoreRatifiedByName: reviewerName,
      scoreRatifiedAt: new Date().toISOString(),
      scoreRatificationRemarks: (remarks || '').trim()
    });

    if (this.logAudit) {
      this.logAudit('Attendance', att.employeeId + '::' + att.date, 'UPDATE', (reviewerName || reviewerEmpId) + ' ratified ' + (att.employeeName || att.employeeId) + "'s Daily Productivity Score (" + att.autoScore + "%) for " + att.date, att, { finalScore: att.autoScore });
    }
    return { success: true };
  },

  // Reporting-manager action: overrides the system-computed score with
  // their own number, with a mandatory justification (e.g. the DWM data
  // doesn't reflect a field situation they know about). finalScore
  // becomes the manager's number, not the autoScore.
  modifyDailyScore: function(attId, reviewerEmpId, reviewerName, newScore, justification) {
    justification = (justification || '').trim();
    if (!justification) return { success: false, reason: 'no-justification' };
    var scoreNum = Number(newScore);
    if (isNaN(scoreNum) || scoreNum < 0 || scoreNum > 100) return { success: false, reason: 'invalid-score' };

    var attendance = this.getCollection('attendance') || [];
    var att = attendance.find(function(a) { return a.id === attId; });
    if (!att || att.scoreRatificationStatus !== 'Pending') {
      return { success: false, reason: 'not-pending' };
    }

    this.updateItem('attendance', attId, {
      scoreRatificationStatus: 'Modified',
      finalScore: Math.round(scoreNum),
      scoreRatifiedBy: reviewerEmpId,
      scoreRatifiedByName: reviewerName,
      scoreRatifiedAt: new Date().toISOString(),
      scoreRatificationRemarks: justification
    });

    if (this.logAudit) {
      this.logAudit('Attendance', att.employeeId + '::' + att.date, 'UPDATE', (reviewerName || reviewerEmpId) + ' modified ' + (att.employeeName || att.employeeId) + "'s Daily Productivity Score for " + att.date + ' from ' + att.autoScore + '% to ' + Math.round(scoreNum) + '%: ' + justification, att, { finalScore: Math.round(scoreNum) });
    }
    return { success: true };
  },

  // Reporting-manager action: disputes the day's score entirely, with a
  // mandatory justification. No finalScore is set - a Rejected day is
  // excluded from weekly/monthly review averages (computeRatifiedScoreAverage
  // below) rather than counted as 0%, until someone resolves it (the
  // employee/manager can discuss and the manager can later re-ratify via
  // the Employee Directory if needed - rejection here is a flag, not a
  // dead end).
  rejectDailyScore: function(attId, reviewerEmpId, reviewerName, justification) {
    justification = (justification || '').trim();
    if (!justification) return { success: false, reason: 'no-justification' };

    var attendance = this.getCollection('attendance') || [];
    var att = attendance.find(function(a) { return a.id === attId; });
    if (!att || att.scoreRatificationStatus !== 'Pending') {
      return { success: false, reason: 'not-pending' };
    }

    this.updateItem('attendance', attId, {
      scoreRatificationStatus: 'Rejected',
      scoreRatifiedBy: reviewerEmpId,
      scoreRatifiedByName: reviewerName,
      scoreRatifiedAt: new Date().toISOString(),
      scoreRatificationRemarks: justification
    });

    if (this.logAudit) {
      this.logAudit('Attendance', att.employeeId + '::' + att.date, 'UPDATE', (reviewerName || reviewerEmpId) + ' rejected ' + (att.employeeName || att.employeeId) + "'s Daily Productivity Score for " + att.date + ': ' + justification, att, null);
    }
    return { success: true };
  },

  // Averages finalScore across an employee's attendance records in
  // [startDate, endDate] (DD/MM/YYYY, inclusive, string-compared the same
  // way as every other date range in this app) - only Ratified or
  // Modified days count; still-Pending or Rejected days are excluded
  // rather than silently scored 0%, so a manager who hasn't caught up on
  // ratifications yet doesn't drag down the team's weekly/monthly review
  // numbers. Used by reviews.html to drive the review's score snapshot.
  computeRatifiedScoreAverage: function(empId, startDate, endDate, attendance) {
    var self = this;
    var startC = this._appDateToComparable(startDate);
    var endC = this._appDateToComparable(endDate);
    var scored = (attendance || []).filter(function(a) {
      if (a.employeeId !== empId) return false;
      if (typeof a.finalScore !== 'number') return false;
      var dC = self._appDateToComparable(a.date);
      if (!dC) return false;
      if (startC && dC < startC) return false;
      if (endC && dC > endC) return false;
      return true;
    });
    if (scored.length === 0) return { avgScore: 0, daysScored: 0 };
    var sum = 0;
    scored.forEach(function(a) { sum += a.finalScore; });
    return { avgScore: Math.round(sum / scored.length), daysScored: scored.length };
  },

  // DD/MM/YYYY -> a lexicographically-comparable YYYYMMDD string.
  _appDateToComparable: function(dateStr) {
    var p = (dateStr || '').split('/');
    if (p.length < 3) return null;
    return p[2] + p[1].padStart(2, '0') + p[0].padStart(2, '0');
  },

  // True only if dateStr is strictly before todayStr (both DD/MM/YYYY) -
  // attendance corrections are for a genuinely missed PAST day; today
  // always goes through the normal DWM-driven Punch In/Out flow instead.
  _isPastAppDate: function(dateStr, todayStr) {
    var d = this._appDateToComparable(dateStr);
    var t = this._appDateToComparable(todayStr);
    if (!d || !t) return false;
    return d < t;
  },

  // Combines a DD/MM/YYYY date with an "HH:MM" clock time (local time,
  // same as every other time input in this app) into an ISO datetime
  // string, so a requested correction time is stored the same shape as a
  // real captured punchInTime/punchOutTime.
  _combineDateAndTimeToIso: function(dateStr, hhmm) {
    var dp = (dateStr || '').split('/');
    var tp = (hhmm || '').split(':');
    if (dp.length < 3 || tp.length < 2) return null;
    var d = new Date(parseInt(dp[2], 10), parseInt(dp[1], 10) - 1, parseInt(dp[0], 10), parseInt(tp[0], 10), parseInt(tp[1], 10), 0, 0);
    return isNaN(d.getTime()) ? null : d.toISOString();
  },

  // Employee-initiated request to fill in a missed Punch In and/or Punch
  // Out for a genuinely past day - creates a Pending-review attendance
  // record (if none exists for that day) or layers the request onto an
  // existing incomplete one (e.g. punched in but never managed to punch
  // out). The requested times never take effect on their own - they only
  // become the real punchInTime/punchOutTime once a reporting manager
  // calls approveAttendanceCorrection below. Rejected by design for
  // today (today always goes through the normal DWM punch flow) and for
  // a day that's already fully Completed (nothing missing to correct).
  //
  // Optional `dwm` (added 2026-12-14, owner's request for Subhashini): the
  // DWM work of that day, entered the next day together with the missed
  // punch - { updates: [{id, accomplishmentStatus}] } for activities that
  // were already planned that day (e.g. punched in, forgot to punch out),
  // and { newItems: [{description, hours, status}] } for work not yet
  // logged. Like the times, nothing touches dwmActivities until the
  // reporting manager approves (see approveAttendanceCorrection).
  DWM_CORRECTION_STATUSES: ['Done', 'Partial', 'Not Done'],
  requestAttendanceCorrection: function(empId, empName, date, requestedPunchIn, requestedPunchOut, reason, dwm) {
    reason = (reason || '').trim();
    if (!reason) return { success: false, reason: 'no-reason' };
    if (!requestedPunchIn && !requestedPunchOut) return { success: false, reason: 'no-times' };

    var today = getFormattedToday();
    if (!this._isPastAppDate(date, today)) {
      return { success: false, reason: 'not-past-date' };
    }

    var attendance = this.getCollection('attendance') || [];
    var existing = attendance.find(function(a) { return a.employeeId === empId && a.date === date; });
    if (existing && existing.status === 'Completed') {
      return { success: false, reason: 'already-complete' };
    }
    if (existing && existing.correctionStatus === 'Pending') {
      return { success: false, reason: 'already-pending' };
    }

    var updates = {
      employeeId: empId,
      employeeName: empName,
      date: date,
      status: existing ? existing.status : 'Pending Correction',
      correctionStatus: 'Pending',
      requestedPunchInTime: requestedPunchIn ? this._combineDateAndTimeToIso(date, requestedPunchIn) : ((existing && existing.punchInTime) || null),
      requestedPunchOutTime: requestedPunchOut ? this._combineDateAndTimeToIso(date, requestedPunchOut) : ((existing && existing.punchOutTime) || null),
      correctionReason: reason,
      requestedDwmUpdates: [],
      requestedDwmNew: [],
      correctionRequestedAt: new Date().toISOString(),
      correctionReviewedBy: null,
      correctionReviewedByName: null,
      correctionReviewedAt: null,
      correctionReviewRemarks: null
    };

    var allowed = this.DWM_CORRECTION_STATUSES;
    if (dwm && Array.isArray(dwm.updates)) {
      var dayActs = (this.getCollection('dwmActivities') || []).filter(function(a) { return a.employeeId === empId && a.date === date; });
      updates.requestedDwmUpdates = dwm.updates.filter(function(u) {
        return u && allowed.indexOf(u.accomplishmentStatus) !== -1 && dayActs.some(function(a) { return a.id === u.id; });
      }).map(function(u) { return { id: u.id, accomplishmentStatus: u.accomplishmentStatus }; });
    }
    if (dwm && Array.isArray(dwm.newItems)) {
      updates.requestedDwmNew = dwm.newItems.filter(function(n) {
        return n && String(n.description || '').trim();
      }).map(function(n) {
        var h = Math.round((Number(n.hours) || 0) * 10) / 10;
        return {
          description: String(n.description).trim(),
          hours: h > 0 && h <= 24 ? h : 1,
          status: allowed.indexOf(n.status) !== -1 ? n.status : 'Done'
        };
      });
    }

    if (existing) {
      this.updateItem('attendance', existing.id, updates);
    } else {
      updates.punchInTime = null;
      updates.punchOutTime = null;
      updates.workedHours = null;
      updates.dwmPlanCount = 0;
      updates.dwmAccomplishedCount = 0;
      this.addItem('attendance', updates);
    }

    if (this.logAudit) {
      this.logAudit('Attendance', empId + '::' + date, 'CREATE', (empName || empId) + ' requested an attendance correction for ' + date + ': ' + reason, null, updates);
    }

    return { success: true };
  },

  // Reporting-manager action: approves a Pending correction request,
  // applying the requested time(s) as the real punchInTime/punchOutTime
  // and recomputing workedHours once both sides are present. This is the
  // ONLY path a correction request can actually change real attendance
  // data - a still-Pending request never does.
  approveAttendanceCorrection: function(attId, reviewerEmpId, reviewerName, remarks) {
    var attendance = this.getCollection('attendance') || [];
    var att = attendance.find(function(a) { return a.id === attId; });
    if (!att || att.correctionStatus !== 'Pending') {
      return { success: false, reason: 'not-pending' };
    }

    var punchInTime = att.requestedPunchInTime || att.punchInTime;
    var punchOutTime = att.requestedPunchOutTime || att.punchOutTime;

    var updates = {
      punchInTime: punchInTime,
      punchOutTime: punchOutTime,
      correctionStatus: 'Approved',
      correctionReviewedBy: reviewerEmpId,
      correctionReviewedByName: reviewerName,
      correctionReviewedAt: new Date().toISOString(),
      correctionReviewRemarks: (remarks || '').trim()
    };

    // Back-dated DWM entered with the request: applied only now, on
    // approval. Statuses go onto that day's already-planned activities;
    // new work becomes new dwmActivities rows for that date.
    var self = this;
    var nowIso = new Date().toISOString();
    var approvalMark = { backdatedViaCorrection: true, correctionApprovedBy: reviewerEmpId, correctionApprovedByName: reviewerName, correctionApprovedAt: nowIso };
    (att.requestedDwmUpdates || []).forEach(function(u) {
      self.updateItem('dwmActivities', u.id, Object.assign({ accomplishmentStatus: u.accomplishmentStatus, accomplishedAt: nowIso }, approvalMark));
    });
    (att.requestedDwmNew || []).forEach(function(n) {
      self.addItem('dwmActivities', Object.assign({
        employeeId: att.employeeId,
        employeeName: att.employeeName,
        date: att.date,
        activityDescription: n.description,
        category: 'Standard KRA Activity',
        isSpecialAssignment: false,
        isAutoGenerated: false,
        isTicked: true,
        lockedPlan: true,
        userEditedTime: true,
        hoursSpent: n.hours,
        startTime: '',
        endTime: '',
        linkedKraId: '',
        linkedKra: '',
        linkedKpi: '',
        linkedAopLine: '',
        planStatus: 'Planned',
        accomplishmentStatus: n.status,
        accomplishmentPercent: null,
        accomplishmentRemarks: '',
        planChangedByManager: false,
        plannedAt: nowIso,
        accomplishedAt: nowIso
      }, approvalMark));
    });
    var dayDwm = (this.getCollection('dwmActivities') || []).filter(function(a) { return a.employeeId === att.employeeId && a.date === att.date && a.isTicked !== false; });
    if (dayDwm.length) {
      updates.dwmPlanCount = dayDwm.length;
      updates.dwmAccomplishedCount = dayDwm.filter(function(a) { return a.accomplishmentStatus && a.accomplishmentStatus !== 'Pending'; }).length;
    }

    if (punchInTime && punchOutTime) {
      var diffMs = new Date(punchOutTime) - new Date(punchInTime);
      var hours = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;
      updates.workedHours = hours > 0 ? hours : 8.0;
      updates.status = 'Completed';
      // Same day score a normal Punch Out produces, still waiting for the
      // manager's separate score ratification (unless one already exists).
      if (dayDwm.length && !att.scoreRatificationStatus) {
        updates.autoScore = this.calculateDailyProductivity(dayDwm, 8.0).score;
        updates.scoreRatificationStatus = 'Pending';
        updates.finalScore = null;
      }
    } else if (punchInTime) {
      updates.status = 'Punched In';
    }

    this.updateItem('attendance', attId, updates);
    if (this.logAudit) {
      this.logAudit('Attendance', att.employeeId + '::' + att.date, 'UPDATE', (reviewerName || reviewerEmpId) + ' approved ' + (att.employeeName || att.employeeId) + "'s attendance correction for " + att.date, att, updates);
    }
    return { success: true };
  },

  // Past days (last `lookbackDays`, never today) that still need a
  // correction, for the next-morning "you missed a punch" reminder:
  //  - 'no-punch-out': punched in but never punched out;
  //  - 'no-attendance': the last working day before today (Sunday skipped)
  //    has no attendance at all - only for someone who uses attendance
  //    (has at least one record), since it may also be leave/holiday.
  // A day with a correction already Pending is never listed.
  getMissedPunchDays: function(empId, lookbackDays) {
    if (!empId) return [];
    lookbackDays = lookbackDays || 7;
    var attendance = (this.getCollection('attendance') || []).filter(function(a) { return a.employeeId === empId; });
    if (!attendance.length) return [];
    function fmt(d) { return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); }
    var out = [];
    var base = new Date();
    var lastWorkingChecked = false;
    for (var i = 1; i <= lookbackDays; i++) {
      var d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
      var ds = fmt(d);
      var rec = attendance.find(function(a) { return a.date === ds; });
      if (rec) {
        if (rec.correctionStatus === 'Pending') { lastWorkingChecked = lastWorkingChecked || d.getDay() !== 0; continue; }
        if (rec.punchInTime && !rec.punchOutTime && rec.status !== 'Completed') out.push({ date: ds, kind: 'no-punch-out', attId: rec.id });
      } else if (!lastWorkingChecked && d.getDay() !== 0) {
        out.push({ date: ds, kind: 'no-attendance' });
      }
      if (d.getDay() !== 0) lastWorkingChecked = true;
    }
    return out;
  },

  // Reporting-manager action: rejects a Pending correction request. The
  // real attendance record is left exactly as it was (still missing
  // whatever it was missing) - a remark explaining why is mandatory so
  // the employee knows what to fix and resubmit.
  rejectAttendanceCorrection: function(attId, reviewerEmpId, reviewerName, remarks) {
    remarks = (remarks || '').trim();
    if (!remarks) return { success: false, reason: 'no-remarks' };

    var attendance = this.getCollection('attendance') || [];
    var att = attendance.find(function(a) { return a.id === attId; });
    if (!att || att.correctionStatus !== 'Pending') {
      return { success: false, reason: 'not-pending' };
    }

    this.updateItem('attendance', attId, {
      correctionStatus: 'Rejected',
      correctionReviewedBy: reviewerEmpId,
      correctionReviewedByName: reviewerName,
      correctionReviewedAt: new Date().toISOString(),
      correctionReviewRemarks: remarks
    });

    if (this.logAudit) {
      this.logAudit('Attendance', att.employeeId + '::' + att.date, 'UPDATE', (reviewerName || reviewerEmpId) + ' rejected ' + (att.employeeName || att.employeeId) + "'s attendance correction for " + att.date + ': ' + remarks, att, null);
    }
    return { success: true };
  },

  // Special Assignment = work entirely outside the employee's KRA/KPI
  // purview for a specific, named time block (a training, a non-client
  // meeting, travel, etc.), as opposed to Regular DWM which is their
  // prescribed day-to-day KRA work. Chosen per standard HR/field-service
  // time-tracking practice: training, internal meetings, travel and
  // reactive/unplanned work (a client emergency call-out) are each
  // tracked as distinct "exception time" categories, separate from
  // routine KPI-linked work - plus an open "Other" for anything that
  // doesn't fit, so nothing is ever unloggable.
  SPECIAL_ASSIGNMENT_CATEGORIES: [
    'Training / Workshop',
    'Internal Meeting / Review',
    'Exhibition / Trade Show / Event',
    'Business Travel (Domestic)',
    'Business Travel (Overseas)',
    'Client Emergency / Unplanned Support Call',
    'Management-Directed Assignment',
    'Other'
  ],

  // Auto-populates today's "Regular DWM" rows for an employee from their
  // active KRAs' Daily Control text - the whole point being the employee
  // never has to manually create/describe this part of their day; it's
  // already defined once on the KRA (by their manager/admin) and just
  // shows up every working day. Idempotent: only creates a row for a KRA
  // that doesn't already have one today, so calling this repeatedly (every
  // DWM page load) never duplicates rows or disturbs ones already in
  // progress.
  // A KRA's Daily Control text sometimes bundles several distinct daily
  // actions into one cell (e.g. a 7-point list: customer visits, lead
  // follow-up, digital marketing, review meetings, ...). Importing that as
  // one DWM line would give it a single Done/Partial/Not Done status
  // covering all 7 things at once, hiding from the manager exactly which
  // of them actually happened. This splits on a leading numbered
  // ("1.", "2)") or lettered/bulleted list marker at the start of a line;
  // text with no such markers returns as a single one-item list, same as
  // before. Pure text parsing, used both by CSV import and by manual
  // entry on the KRA Targets page, so the splitting behaves identically
  // either way.
  splitDailyControlIntoPoints: function(text) {
    if (!text || typeof text !== 'string') return [];
    var lines = text.split(/\r?\n/);
    var listMarker = /^\s*(?:[0-9]+[.)]|[-*•])\s+/;
    var hasMarkers = lines.some(function(l) { return listMarker.test(l); });

    if (!hasMarkers) {
      var single = text.replace(/\s+/g, ' ').trim();
      return single ? [single] : [];
    }

    var points = [];
    var current = '';
    lines.forEach(function(line) {
      if (listMarker.test(line)) {
        if (current.trim()) points.push(current.replace(/\s+/g, ' ').trim());
        current = line.replace(listMarker, '');
      } else {
        current += ' ' + line;
      }
    });
    if (current.trim()) points.push(current.replace(/\s+/g, ' ').trim());
    return points.filter(function(p) { return p.length > 0; });
  },

  ensureTodayRegularDwmActivities: function(empId, empName) {
    var today = getFormattedToday();
    var currentFy = (typeof getCurrentFinancialYear === 'function') ? getCurrentFinancialYear() : null;
    var self = this;
    var kras = (this.getCollection('kraTargets') || []).filter(function(k) {
      if (k.employeeId !== empId) return false;
      if (currentFy && k.financialYear && k.financialYear !== currentFy) return false;
      var points = (k.dailyControlPoints && k.dailyControlPoints.length > 0) ? k.dailyControlPoints : self.splitDailyControlIntoPoints(k.dailyControl);
      return points.length > 0;
    });
    if (kras.length === 0) return;

    var todayActs = (this.getCollection('dwmActivities') || []).filter(function(a) {
      return a.employeeId === empId && a.date === today;
    });
    var existingKeys = {};
    todayActs.forEach(function(a) {
      if (a.isAutoGenerated && a.linkedKraId) existingKeys[a.linkedKraId + '::' + (a.dwmPointIndex || 0)] = true;
    });

    kras.forEach(function(k) {
      var points = (k.dailyControlPoints && k.dailyControlPoints.length > 0) ? k.dailyControlPoints : self.splitDailyControlIntoPoints(k.dailyControl);
      var kpi = k.kpi || k.targetMetric || '';
      points.forEach(function(point, idx) {
        if (existingKeys[k.id + '::' + idx]) return;
        self.addItem('dwmActivities', {
          employeeId: empId,
          employeeName: empName,
          date: today,
          activityDescription: point,
          category: 'Standard KRA Activity',
          isSpecialAssignment: false,
          isAutoGenerated: true,
          // Ticked (included in today's plan) by default - the whole point
          // of auto-fill is nothing to type - but the employee can untick
          // a point that genuinely doesn't apply today, before Punch In.
          isTicked: true,
          lockedPlan: false,
          userEditedTime: false,
          hoursSpent: 0,
          startTime: '',
          endTime: '',
          linkedKraId: k.id,
          linkedKra: k.kraName,
          linkedKpi: kpi,
          linkedAopLine: k.aopLine || '',
          dwmPointIndex: idx,
          planStatus: 'Planned',
          accomplishmentStatus: 'Pending',
          accomplishmentPercent: null,
          accomplishmentRemarks: '',
          planChangedByManager: false,
          plannedAt: new Date().toISOString(),
          accomplishedAt: null
        });
      });
    });

    this.recomputeRegularDwmHoursForDay(empId, today);
  },

  // Converts an "HH:MM" clock string to minutes-since-midnight, and back.
  // Used only to lay out the Regular DWM shift-time pre-fill below.
  _hhmmToMinutes: function(hhmm) {
    var parts = (hhmm || this.DWM_STANDARD_SHIFT_START).split(':');
    return (Number(parts[0]) * 60) + Number(parts[1] || 0);
  },
  _minutesToHHMM: function(mins) {
    mins = ((Math.round(mins) % 1440) + 1440) % 1440;
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  },

  // Default clock time the shift-time pre-fill starts laying out Regular
  // DWM activities from. Purely a starting point for the auto-fill below -
  // every row stays freely editable until Punch In.
  DWM_STANDARD_SHIFT_START: '09:00',

  // Regular DWM rows (KRA auto-fill + extra KRA activities) are laid out as
  // one continuous chain through the standard shift, starting at
  // DWM_STANDARD_SHIFT_START: each row's Start Time is always wherever the
  // previous row's End Time landed - never independently chosen - so
  // editing one row's End Time (which is all the employee can edit; Start
  // is computed) automatically pushes every row after it later or earlier
  // in lockstep. A row with no manual edit yet gets an equal share of
  // whatever's left of the 8-hour day after Special Assignments (fixed,
  // independent time blocks - never part of this chain) and every
  // manually-set row's own duration are subtracted; a manually-edited row
  // keeps its own duration (not evenly split) but still slots into the
  // chain at the right position. Called whenever a Special Assignment or
  // an extra KRA activity is added/edited/deleted/ticked/unticked/retimed,
  // so the chain always reflects the day's current shape.
  // An unticked row (excluded from today's plan) is reset to 0 hours / no
  // time, since it isn't part of the day being scheduled.
  recomputeRegularDwmHoursForDay: function(empId, date, standardHours) {
    standardHours = standardHours || 8.0;
    var allActs = this.getCollection('dwmActivities') || [];
    var todayActs = allActs.filter(function(a) { return a.employeeId === empId && a.date === date; });

    var specialHours = 0;
    var regularActs = [];
    var untickedActs = [];
    todayActs.forEach(function(a) {
      if (a.isTicked === false) {
        untickedActs.push(a);
        return;
      }
      if (a.isSpecialAssignment) {
        specialHours += Number(a.hoursSpent) || 0;
      } else {
        regularActs.push(a);
      }
    });

    var self = this;
    untickedActs.forEach(function(a) {
      if (a.isSpecialAssignment) return;
      var updates = {};
      if (a.hoursSpent) updates.hoursSpent = 0;
      if (a.startTime) updates.startTime = '';
      if (a.endTime) updates.endTime = '';
      if (Object.keys(updates).length > 0) self.updateItem('dwmActivities', a.id, updates);
    });

    if (regularActs.length === 0) return;

    var manualActs = regularActs.filter(function(a) { return a.userEditedTime; });
    var autoCount = regularActs.length - manualActs.length;

    var manualHours = 0;
    manualActs.forEach(function(a) { manualHours += Number(a.hoursSpent) || 0; });

    var remaining = Math.max(0, standardHours - specialHours - manualHours);
    var perItem = autoCount > 0 ? Math.round((remaining / autoCount) * 100) / 100 : 0;

    var cursorMinutes = this._hhmmToMinutes(this.DWM_STANDARD_SHIFT_START);
    regularActs.forEach(function(a) {
      var itemHours = a.userEditedTime ? (Number(a.hoursSpent) || 0) : perItem;
      var durMinutes = Math.round(itemHours * 60);
      var startTime = self._minutesToHHMM(cursorMinutes);
      var endTime = self._minutesToHHMM(cursorMinutes + durMinutes);
      cursorMinutes += durMinutes;

      var updates = {};
      if (a.hoursSpent !== itemHours) updates.hoursSpent = itemHours;
      if (a.startTime !== startTime) updates.startTime = startTime;
      if (a.endTime !== endTime) updates.endTime = endTime;
      if (Object.keys(updates).length > 0) self.updateItem('dwmActivities', a.id, updates);
    });
  },

  // Clears today's ENTIRE plan before Punch In: unticks every Regular DWM
  // point (they stay visible, just excluded - they're auto-filled from
  // KRAs so there's nothing to "delete") and deletes every extra KRA
  // activity / Special Assignment the employee added for today, since
  // those exist only because they were explicitly added. A full reset
  // back to a blank slate, used by the "Reset Plan" button - only ever
  // callable before Punch In (the DWM page itself enforces that; this
  // function has no opinion on punch state, same as every other mutator
  // here).
  resetTodayDwmPlan: function(empId, date) {
    var self = this;
    var todayActs = (this.getCollection('dwmActivities') || []).filter(function(a) {
      return a.employeeId === empId && a.date === date;
    });
    todayActs.forEach(function(a) {
      if (a.isAutoGenerated) {
        if (a.isTicked !== false) self.updateItem('dwmActivities', a.id, { isTicked: false, hoursSpent: 0, startTime: '', endTime: '', userEditedTime: false });
      } else {
        self.deleteItem('dwmActivities', a.id);
      }
    });
  },

  // Number of working days (everything except Sunday) from the 1st of the
  // given month up to and including uptoDay. Shared by every attendance/
  // DWM compliance % calculation so "a working day" means the same thing
  // everywhere in the app.
  computeWorkingDaysElapsedInMonth: function(year, month, uptoDay) {
    var count = 0;
    for (var d = 1; d <= uptoDay; d++) {
      var dt = new Date(year, month - 1, d);
      if (dt.getDay() !== 0) count++;
    }
    return count || 1;
  },

  // Attendance compliance % for a set of employees, for the month
  // containing refDate (defaults to today). Averages each employee's own
  // Completed-attendance-day count against the elapsed working days this
  // month, then expresses that as a %. An employee (or a whole group)
  // with zero logged attendance this month correctly scores 0% - this
  // must NEVER fall back to "assume full compliance" just because other
  // employees elsewhere in the shared attendance collection have records;
  // that false-confidence shortcut was already identified and removed
  // from the equivalent DWM compliance calculation, but survived here
  // unnoticed until now.
  computeAttendanceCompliance: function(empIds, attendance, refDate) {
    refDate = refDate || new Date();
    var curM = refDate.getMonth() + 1;
    var curY = refDate.getFullYear();
    var mStr = (curM < 10 ? '0' + curM : curM) + '/' + curY;
    var workingDaysElapsed = this.computeWorkingDaysElapsedInMonth(curY, curM, refDate.getDate());

    var idSet = {};
    (empIds || []).forEach(function(id) { idSet[id] = true; });

    var completedByEmp = {};
    (attendance || []).forEach(function(att) {
      if (!att || !idSet[att.employeeId] || att.status !== 'Completed') return;
      if (!att.date || (att.date.indexOf(mStr) === -1 && att.date.indexOf('/' + curM + '/' + curY) === -1)) return;
      completedByEmp[att.employeeId] = (completedByEmp[att.employeeId] || 0) + 1;
    });

    var empCount = (empIds || []).length || 1;
    var totalCompletedDays = 0;
    Object.keys(completedByEmp).forEach(function(k) { totalCompletedDays += completedByEmp[k]; });
    var avgCompletedDays = Math.round(totalCompletedDays / empCount);
    var pct = Math.min(100, Math.round((avgCompletedDays / workingDaysElapsed) * 100));

    return { pct: pct, avgCompletedDays: avgCompletedDays, workingDaysElapsed: workingDaysElapsed };
  },

  // DWM compliance % for a set of employees, for the month containing
  // refDate - the % of elapsed calendar days this month on which at least
  // one of their DWM activities was actually updated off Pending. Same
  // "zero logged means zero %, never a false fallback" rule as above.
  computeDwmCompliance: function(empIds, dwmActivities, refDate) {
    refDate = refDate || new Date();
    var curM = refDate.getMonth() + 1;
    var curY = refDate.getFullYear();
    var mStr = (curM < 10 ? '0' + curM : curM) + '/' + curY;
    var elapsedDaysThisMonth = refDate.getDate();

    var idSet = {};
    (empIds || []).forEach(function(id) { idSet[id] = true; });

    var dwmDatesMap = {};
    (dwmActivities || []).forEach(function(a) {
      if (!a || !idSet[a.employeeId] || a.isTicked === false) return;
      if (!a.date || (a.date.indexOf(mStr) === -1 && a.date.indexOf('/' + curM + '/' + curY) === -1)) return;
      if (a.accomplishmentStatus && a.accomplishmentStatus !== 'Pending') {
        dwmDatesMap[a.date] = true;
      }
    });

    var dwmDaysCount = Object.keys(dwmDatesMap).length;
    var pct = Math.min(100, Math.round((dwmDaysCount / elapsedDaysThisMonth) * 100));

    return { pct: pct, dwmDaysCount: dwmDaysCount, elapsedDaysThisMonth: elapsedDaysThisMonth };
  },

  // Shared by getProductivityForMonth and the K-30 Rollup Report: works
  // out the right "as of" reference point for a 'YYYY-MM' month - today,
  // if that month is still in progress, or the month's real last day
  // otherwise - so a past month is never short-changed and the current
  // month is never projected forward past today.
  _refDateForYearMonth: function(yearMonth) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || ''));
    if (!m) return null;
    var year = parseInt(m[1], 10), month = parseInt(m[2], 10);
    var today = new Date();
    var isCurrentMonth = (year === today.getFullYear() && month === (today.getMonth() + 1));
    var lastDayOfMonth = new Date(year, month, 0).getDate();
    var refDate = isCurrentMonth ? today : new Date(year, month - 1, lastDayOfMonth);
    var endDay = isCurrentMonth ? today.getDate() : lastDayOfMonth;
    var monthPad = String(month).padStart(2, '0');
    return {
      refDate: refDate,
      startDateDDMMYYYY: '01/' + monthPad + '/' + year,
      endDateDDMMYYYY: String(endDay).padStart(2, '0') + '/' + monthPad + '/' + year
    };
  },

  // Productivity Dashboard (A-7, 24-Nov K-30 review). Deliberately NOT a
  // new invented metric - "productivity" here is exactly the two numbers
  // this app already computes and already has a manager-ratification
  // workflow for: the Daily Productivity Score (computeRatifiedScoreAverage
  // - Ratified/Modified days only, same as reviews.html's snapshot) and
  // DWM Compliance % (computeDwmCompliance - same as the Dashboard/
  // Scorecard). yearMonth is 'YYYY-MM'. A month still in progress is
  // capped at today, never projected forward to the month's end.
  getProductivityForMonth: function(employeeId, yearMonth, attendance, dwmActivities) {
    var range = this._refDateForYearMonth(yearMonth);
    if (!range) return { avgScore: 0, daysScored: 0, dwmPct: 0, dwmDaysCount: 0, elapsedDays: 0, overallPct: 0 };

    var scoreResult = this.computeRatifiedScoreAverage(employeeId, range.startDateDDMMYYYY, range.endDateDDMMYYYY, attendance);
    var dwmResult = this.computeDwmCompliance([employeeId], dwmActivities, range.refDate);
    var overallPct = scoreResult.daysScored > 0 ? Math.round((scoreResult.avgScore + dwmResult.pct) / 2) : dwmResult.pct;

    return {
      avgScore: scoreResult.avgScore,
      daysScored: scoreResult.daysScored,
      dwmPct: dwmResult.pct,
      dwmDaysCount: dwmResult.dwmDaysCount,
      elapsedDays: dwmResult.elapsedDaysThisMonth,
      overallPct: overallPct
    };
  },

  // Computes a Special Assignment's duration in decimal hours from
  // "HH:MM" 24-hour start/end time strings (what a native <input
  // type="time"> gives back). Returns null if the range is invalid (end
  // not after start) so the caller can reject it instead of silently
  // saving a zero/negative-duration entry.
  computeTimeRangeHours: function(startTime, endTime) {
    if (!startTime || !endTime) return null;
    var startParts = startTime.split(':');
    var endParts = endTime.split(':');
    if (startParts.length < 2 || endParts.length < 2) return null;
    var startMinutes = (Number(startParts[0]) * 60) + Number(startParts[1]);
    var endMinutes = (Number(endParts[0]) * 60) + Number(endParts[1]);
    if (isNaN(startMinutes) || isNaN(endMinutes) || endMinutes <= startMinutes) return null;
    return Math.round(((endMinutes - startMinutes) / 60) * 100) / 100;
  },

  // Generates a blank KRA-KPI-DWM CSV template pre-filled with ONE
  // specific employee's own ID/name/vertical on every row, so whoever
  // fills it in (their manager, HR) never has to type their name - the
  // single biggest source of a failed match on re-upload. Same column
  // shape importKraKpiDwmFromCsv() expects, so the filled-in file can be
  // uploaded straight back through either the dossier's upload button or
  // the KRA Targets page's bulk importer with no reformatting.
  generateEmployeeKraTemplate: function(empId) {
    var employees = this.getCollection('employees') || [];
    var emp = employees.find(function(e) { return e.employeeId === empId; });
    var empName = emp ? emp.fullName : empId;
    var vertical = emp ? (emp.vertical || '') : '';

    function csvField(v) {
      var s = String(v === undefined || v === null ? '' : v);
      return (s.indexOf(',') !== -1 || s.indexOf('"') !== -1) ? ('"' + s.replace(/"/g, '""') + '"') : s;
    }

    var headers = ['Employee ID *', 'Employee Name', 'Vertical / Business Line *', 'Sub-Vertical / Revenue Pattern', 'KRA (Key Result Area) *', 'KPI (how measured) *', 'Unit *', 'Data Source *', 'Weight %', 'Type', 'Lead / Lag', "Rolls Up To (Manager's KRA/KPI)", 'Annual / AOP Target *', 'Half-Yearly Target', 'Quarterly Target', 'Monthly Target', 'Weekly Target', 'Daily / DWM Control (what to check daily)', 'Remarks'].join(',');

    var blankRow = [empId, empName, vertical, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''].map(csvField).join(',');

    var rows = [headers];
    for (var i = 0; i < 5; i++) rows.push(blankRow);
    rows.push('# HOW TO FILL: one row per KRA for ' + empName + ' - Employee ID/Name/Vertical are already filled in, leave them as-is. Fill in KRA, KPI, Annual Target and Daily/DWM Control for each KRA; leave extra rows blank if not needed, or copy a row for more. Daily/DWM Control is what ' + empName + ' should do every day for that KRA - write "1. ... 2. ..." if there is more than one daily action, and each number becomes its own trackable line in DWM.');

    return {
      filename: 'kra_dwm_template_' + empId.replace(/[^a-zA-Z0-9-]/g, '_') + '.csv',
      content: rows.join('\n') + '\n'
    };
  },

  // Strips honorifics/punctuation and collapses whitespace so "Mr.
  // Ravichandran" and "Ravichandran Ramanathan" compare on the same
  // footing.
  _normalizeNameForMatch: function(name) {
    return String(name || '')
      .toLowerCase()
      .replace(/\b(mr|mrs|ms|miss|dr)\.?\b/g, '')
      .replace(/[^a-z\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  },

  // Standard edit-distance (insert/delete/substitute) between two
  // strings - used to catch single-letter spelling variants between two
  // independently-maintained name lists (e.g. "Balaram" vs "Balram",
  // "Mathiarasu" vs "Mathiyarasu") that a plain prefix check misses.
  _levenshteinDistance: function(a, b) {
    var m = a.length, n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    var prev = [];
    for (var j = 0; j <= n; j++) prev[j] = j;
    for (var i = 1; i <= m; i++) {
      var curr = [i];
      for (var j2 = 1; j2 <= n; j2++) {
        var cost = a[i - 1] === b[j2 - 1] ? 0 : 1;
        curr[j2] = Math.min(prev[j2] + 1, curr[j2 - 1] + 1, prev[j2 - 1] + cost);
      }
      prev = curr;
    }
    return prev[n];
  },

  // Matches a free-text name (e.g. from an external HR spreadsheet) against
  // the live employees collection. Exact token match handles "Murugan
  // Kumar" vs "Mr. Murugan V"; a same-prefix check (>=4 chars) catches
  // nickname/short-form cases like "Dipanwita Dutta" vs "Ms. Dipa"; an
  // edit-distance check catches single-letter spelling variants like
  // "Balaram" vs "Balram". Deliberately conservative: a tie between two
  // different employees is reported as ambiguous rather than guessed, and
  // a name with no plausible match is reported as unmatched - this
  // function never silently assigns one person's data to another.
  matchEmployeeByName: function(csvName, employees) {
    var norm = this._normalizeNameForMatch(csvName);
    var csvTokens = norm.split(' ').filter(function(t) { return t.length >= 3; });
    if (csvTokens.length === 0) return { match: null, reason: 'empty-name' };

    var self = this;
    function tokensOverlap(a, b) {
      if (a === b) return true;
      var minLen = Math.min(a.length, b.length);
      if (minLen >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) return true;
      if (minLen >= 6) {
        var maxAllowedDist = minLen >= 9 ? 2 : 1;
        if (self._levenshteinDistance(a, b) <= maxAllowedDist) return true;
      }
      return false;
    }
    var scored = (employees || []).map(function(e) {
      var empTokens = self._normalizeNameForMatch(e.fullName || '').split(' ').filter(function(t) { return t.length >= 3; });
      var overlap = csvTokens.filter(function(ct) {
        return empTokens.some(function(et) { return tokensOverlap(ct, et); });
      }).length;
      return { emp: e, overlap: overlap };
    }).filter(function(s) { return s.overlap > 0; });

    scored.sort(function(a, b) { return b.overlap - a.overlap; });

    if (scored.length === 0) return { match: null, reason: 'no-match' };
    if (scored.length > 1 && scored[0].overlap === scored[1].overlap) {
      return { match: null, reason: 'ambiguous', candidates: scored.filter(function(s) { return s.overlap === scored[0].overlap; }).map(function(s) { return s.emp.fullName + ' (' + s.emp.employeeId + ')'; }) };
    }
    return { match: scored[0].emp, reason: 'matched' };
  },

  // KRAs whose employeeId belongs to NO current employee ("orphans").
  // Found on live 2026-12-24: the starter KRAs were written under the
  // early sample IDs (E-002 Murugan, E-004 Subhashini...) while the real
  // staff records use AT-xxx IDs, so DWM (exact employeeId match) found no
  // KRAs and Punch In stayed blocked. Grouped by the old ID, each with a
  // suggested real employee (matchEmployeeByName - conservative: a tie is
  // returned as candidates, never guessed). Returns [] while the employee
  // list hasn't loaded, so nothing is ever flagged by mistake.
  getOrphanKraGroups: function() {
    var employees = this.getCollection('employees') || [];
    if (employees.length === 0) return [];
    var known = {};
    employees.forEach(function(e) { if (e && e.employeeId) known[e.employeeId] = true; });
    var groups = {};
    var order = [];
    (this.getCollection('kraTargets') || []).forEach(function(k) {
      if (!k || k.employeeId === 'E-001') return; // Business Head: excluded from KRAs everywhere
      var oldId = k.employeeId || '';
      if (oldId && known[oldId]) return;
      if (!groups[oldId]) { groups[oldId] = { oldId: oldId, oldName: '', kras: [] }; order.push(oldId); }
      groups[oldId].kras.push(k);
      if (!groups[oldId].oldName && k.employeeName) groups[oldId].oldName = k.employeeName;
    });
    var self = this;
    return order.map(function(id) {
      var g = groups[id];
      var m = g.oldName ? self.matchEmployeeByName(g.oldName, employees) : { match: null, reason: 'empty-name' };
      // Stricter than the CSV importer: a single shared word is not enough
      // ("Sivakumar Chinnayan" must NOT suggest "Sivakumar Murugan"). Every
      // word of one of the two names must match the other; otherwise it is
      // only listed as "Possible".
      if (m.match && !self._namesFullyOverlap(g.oldName, m.match.fullName || '')) {
        m = { match: null, candidates: [m.match.fullName + ' (' + m.match.employeeId + ')'] };
      }
      g.suggestedEmployeeId = m.match ? m.match.employeeId : '';
      g.candidates = m.candidates || [];
      return g;
    });
  },

  // True when every word (3+ letters) of the shorter-worded name matches a
  // word of the other (same rule as matchEmployeeByName: equal, 4+ letter
  // prefix, or a one/two-letter spelling slip). "Ms. Dipa" ~ "Dipa Dutta"
  // yes; "Sivakumar Chinnayan" ~ "Sivakumar Murugan" no.
  _namesFullyOverlap: function(a, b) {
    var self = this;
    function toks(n) { return self._normalizeNameForMatch(n || '').split(' ').filter(function(t) { return t.length >= 3; }); }
    function same(x, y) {
      if (x === y) return true;
      var minLen = Math.min(x.length, y.length);
      if (minLen >= 4 && (x.indexOf(y) === 0 || y.indexOf(x) === 0)) return true;
      if (minLen >= 6 && self._levenshteinDistance(x, y) <= (minLen >= 9 ? 2 : 1)) return true;
      return false;
    }
    var ta = toks(a), tb = toks(b);
    if (!ta.length || !tb.length) return false;
    function allIn(p, q) { return p.every(function(x) { return q.some(function(y) { return same(x, y); }); }); }
    return allIn(ta, tb) || allIn(tb, ta);
  },

  // Moves every KRA saved under oldEmpId to newEmpId (id + name), saved to
  // the shared database (updateItem -> saveRecord), one audit entry each.
  // Returns {moved, duplicates:[kraName...]} - duplicates = KRA names the
  // target person already had in the same FY (still moved; the caller
  // warns before calling). Today's DWM fills itself on the person's next
  // DWM page load (ensureTodayRegularDwmActivities).
  relinkKrasToEmployee: function(oldEmpId, newEmpId) {
    var employees = this.getCollection('employees') || [];
    var target = employees.find(function(e) { return e.employeeId === newEmpId; });
    if (!target || !newEmpId || newEmpId === oldEmpId) return { moved: 0, duplicates: [] };
    var all = this.getCollection('kraTargets') || [];
    var toMove = all.filter(function(k) { return (k.employeeId || '') === (oldEmpId || ''); });
    var duplicates = this.getKraRelinkDuplicates(oldEmpId, newEmpId);
    var self = this;
    toMove.forEach(function(k) {
      var oldName = k.employeeName || oldEmpId;
      self.updateItem('kraTargets', k.id, { employeeId: newEmpId, employeeName: target.fullName || newEmpId });
      if (self.logAudit) {
        try {
          self.logAudit('KRA Targets', k.id, 'KRA Re-linked',
            'KRA "' + (k.kraName || '') + '" moved from ' + oldName + ' (' + (oldEmpId || 'no ID') + ') to ' + (target.fullName || '') + ' (' + newEmpId + ')',
            oldEmpId, newEmpId);
        } catch (e) { /* audit is best-effort */ }
      }
    });
    return { moved: toMove.length, duplicates: duplicates };
  },

  // KRA names that newEmpId already has (same FY) among oldEmpId's KRAs -
  // moving them would give that person the same daily points twice.
  getKraRelinkDuplicates: function(oldEmpId, newEmpId) {
    var all = this.getCollection('kraTargets') || [];
    function key(k) { return String(k.kraName || '').trim().toLowerCase() + '::' + (k.financialYear || ''); }
    var existing = {};
    all.forEach(function(k) { if (k.employeeId === newEmpId) existing[key(k)] = true; });
    return all.filter(function(k) { return (k.employeeId || '') === (oldEmpId || '') && existing[key(k)]; })
      .map(function(k) { return k.kraName || ''; });
  },

  // ---- Sales records under an old / unknown salesperson (2026-12-30) ----
  // Same problem as the KRAs above, on the sales chain: the Morning
  // Briefing showed one person as 2-3 rows ("Mr. Murugan" / "Mr. Murugan
  // Kumar", "Mr.Mathiyarasu" / "Mr.Mathiyarasu S") because many records are
  // saved under the first version's sample IDs (E-002, E-018...) - or only
  // a typed name, no ID - that match nobody on today's Employees list. Such
  // records are not linked to the real person anywhere (reminders,
  // scorecards, the Staff "my leads" view). Admin repair box on the Leads
  // page: one row per old ID / typed name, the admin picks the person,
  // "Move records" re-links them all. Never moved by name automatically.
  SALES_OWNER_FIELDS: [
    { col: 'leads', idField: 'employeeId', nameField: 'employeeName', label: 'lead', numberField: 'leadNumber' },
    { col: 'leads', idField: 'assignedToEmployeeId', nameField: 'assignedToName', label: 'lead hand-over', numberField: 'leadNumber', idOnly: true },
    { col: 'quotations', idField: 'employeeId', nameField: 'employeeName', label: 'quotation', numberField: 'quoteNumber' },
    { col: 'orders', idField: 'employeeId', nameField: 'employeeName', label: 'order', numberField: 'orderId' },
    { col: 'amcOrders', idField: 'employeeId', nameField: 'bookedBy', label: 'AMC order', numberField: 'orderNumber' }
  ],

  // Which repair group a record's owner belongs to: 'id:<old ID>' for an ID
  // nobody has, 'name:<normalised name>' for a typed name with no ID (that
  // isn't exactly an employee's name - AMC orders are credited by that), ''
  // when the record is properly linked or has no salesperson at all.
  _salesOwnerGroupKey: function(rec, f, known, exactNames) {
    var id = String(rec[f.idField] || '').trim();
    if (id) return known[id] ? '' : 'id:' + id;
    if (f.idOnly) return '';
    var name = String(rec[f.nameField] || '').trim();
    if (!name || /^(sales team|sales department|-)$/i.test(name)) return '';
    if (exactNames[name.toLowerCase()]) return '';
    var norm = this._normalizeNameForMatch(name);
    return norm ? 'name:' + norm : '';
  },

  getOrphanSalesOwnerGroups: function() {
    var employees = this.getCollection('employees') || [];
    var out = { groups: [], unassigned: { leads: [], quotations: 0, orders: 0, amcOrders: 0 }, possibleDuplicateEmployees: [] };
    if (employees.length === 0) return out;
    var known = {}, exactNames = {};
    employees.forEach(function(e) {
      if (e && e.employeeId) known[e.employeeId] = true;
      if (e && e.fullName) exactNames[String(e.fullName).trim().toLowerCase()] = true;
    });
    var self = this, groups = {}, order = [], ownersInUse = {};
    this.SALES_OWNER_FIELDS.forEach(function(f) {
      (self.getCollection(f.col) || []).forEach(function(rec) {
        if (!rec) return;
        var id = String(rec[f.idField] || '').trim();
        if (id && known[id]) ownersInUse[id] = true;
        var key = self._salesOwnerGroupKey(rec, f, known, exactNames);
        if (!key) {
          if (!f.idOnly && !id && !String(rec[f.nameField] || '').trim()) {
            if (f.col === 'leads') out.unassigned.leads.push(rec);
            else out.unassigned[f.col] = (out.unassigned[f.col] || 0) + 1;
          }
          return;
        }
        var g = groups[key];
        if (!g) {
          g = groups[key] = { key: key, oldId: key.indexOf('id:') === 0 ? key.slice(3) : '', names: [], counts: {}, total: 0 };
          order.push(key);
        }
        var nm = String(rec[f.nameField] || '').trim();
        if (nm && g.names.indexOf(nm) === -1) g.names.push(nm);
        g.counts[f.label] = (g.counts[f.label] || 0) + 1;
        g.total++;
      });
    });
    out.groups = order.map(function(k) {
      var g = groups[k];
      g.oldName = g.names[0] || '';
      var m = g.oldName ? self.matchEmployeeByName(g.oldName, employees) : { match: null };
      // Same strict rule as the KRA box: suggest only when every word of one
      // name matches the other; otherwise just "Possible".
      if (m.match && !self._namesFullyOverlap(g.oldName, m.match.fullName || '')) {
        m = { match: null, candidates: [m.match.fullName + ' (' + m.match.employeeId + ')'] };
      }
      g.suggestedEmployeeId = m.match ? m.match.employeeId : '';
      g.candidates = m.candidates || [];
      return g;
    }).sort(function(a, b) { return b.total - a.total; });
    // Two Employees records that look like the same person, both holding
    // sales records (e.g. "Mr. Murugan Kumar" + "Murugan Kumar") - only
    // reported for the admin to check; never merged by the app.
    var owners = employees.filter(function(e) { return e && e.employeeId && ownersInUse[e.employeeId]; });
    for (var i = 0; i < owners.length; i++) {
      for (var j = i + 1; j < owners.length; j++) {
        if (self._namesFullyOverlap(owners[i].fullName || '', owners[j].fullName || '')) {
          out.possibleDuplicateEmployees.push([owners[i], owners[j]]);
        }
      }
    }
    return out;
  },

  // Re-links every sales record of one repair group (see above) to
  // newEmpId. Changes ONLY the ID + name fields: on this device at once,
  // then in the database with a small update() per record, a few at a time,
  // waiting for each confirmation (no 15s timeout race - the first version
  // sent hundreds of full records at once through saveRecord and the owner
  // saw "saved locally", 2026-12-30). A record the database refuses is put
  // back as it was on this device and reported. Needs internet. One audit
  // entry per collection. Resolves {moved, failed, byLabel, error, offline}.
  relinkSalesOwnerGroup: function(groupKey, newEmpId, onProgress) {
    var employees = this.getCollection('employees') || [];
    var target = employees.find(function(e) { return e.employeeId === newEmpId; });
    var res = { moved: 0, failed: 0, byLabel: {}, error: '' };
    if (!target || !groupKey) return Promise.resolve(res);
    if (this.isFirebaseAvailable() && this.isOffline()) { res.offline = true; return Promise.resolve(res); }
    var known = {}, exactNames = {};
    employees.forEach(function(e) {
      if (e && e.employeeId) known[e.employeeId] = true;
      if (e && e.fullName) exactNames[String(e.fullName).trim().toLowerCase()] = true;
    });
    var self = this, newName = target.fullName || newEmpId;
    // 1. Work out every change first (a lead can be in the group twice:
    //    as owner and as hand-over), then apply them all on this device.
    var jobs = [], byRecord = {};
    this.SALES_OWNER_FIELDS.forEach(function(f) {
      (self.getCollection(f.col) || []).forEach(function(rec) {
        if (!rec || !rec.id || self._salesOwnerGroupKey(rec, f, known, exactNames) !== groupKey) return;
        var k = f.col + '/' + rec.id;
        var job = byRecord[k];
        if (!job) { job = byRecord[k] = { col: f.col, rec: rec, upd: {}, old: {}, labels: [] }; jobs.push(job); }
        job.upd[f.idField] = newEmpId;
        job.upd[f.nameField] = newName;
        job.old[f.idField] = rec[f.idField] === undefined ? null : rec[f.idField];
        job.old[f.nameField] = rec[f.nameField] === undefined ? null : rec[f.nameField];
        job.labels.push({ label: f.label, ref: rec[f.numberField] || rec.id });
      });
    });
    var touched = {};
    jobs.forEach(function(j) { Object.assign(j.rec, j.upd); touched[j.col] = true; });
    Object.keys(touched).forEach(function(col) { self.saveCollection(col, self.getCollection(col)); });

    // 2. Database: only the changed fields, 6 at a time.
    var useDb = this.isFirebaseAvailable();
    var done = [], failedJobs = [], next = 0;
    function one(j) {
      if (!useDb) { done.push(j); return Promise.resolve(); }
      var p;
      // A record that never reached the database (waiting to upload) goes
      // up whole; everything else gets a small update of the two fields.
      if (j.rec._syncFailed) p = self.saveRecord(j.col, j.rec).then(function(r) { if (!r.synced) throw new Error('not uploaded'); });
      else {
        try { p = window.db.collection(j.col).doc(j.rec.id).update(j.upd); }
        catch (e) { p = Promise.reject(e); }
      }
      return p.then(function() { done.push(j); }, function(err) {
        failedJobs.push(j);
        if (!res.error) res.error = (err && (err.code || err.message)) || 'unknown error';
        console.error('Salesperson re-link failed for ' + j.col + '/' + j.rec.id + ':', err);
      }).then(function() { if (onProgress) onProgress(done.length + failedJobs.length, jobs.length); });
    }
    function worker() {
      if (next >= jobs.length) return Promise.resolve();
      var j = jobs[next++];
      return one(j).then(worker);
    }
    var pool = [];
    for (var w = 0; w < 6; w++) pool.push(worker());
    return Promise.all(pool).then(function() {
      // Refused records go back to how they were on this device.
      failedJobs.forEach(function(j) {
        Object.keys(j.old).forEach(function(k) { if (j.old[k] === null) delete j.rec[k]; else j.rec[k] = j.old[k]; });
      });
      if (failedJobs.length) Object.keys(touched).forEach(function(col) { self.saveCollection(col, self.getCollection(col)); });
      var refsByCol = {};
      done.forEach(function(j) {
        j.labels.forEach(function(l) {
          res.byLabel[l.label] = (res.byLabel[l.label] || 0) + 1;
          (refsByCol[j.col] = refsByCol[j.col] || []).push(l.ref);
        });
      });
      res.moved = done.length;
      res.failed = failedJobs.length;
      Object.keys(refsByCol).forEach(function(col) {
        var refs = refsByCol[col];
        if (!self.logAudit) return;
        try {
          self.logAudit('Data Repair', col, 'Salesperson Re-linked',
            refs.length + ' ' + col + ' entr' + (refs.length === 1 ? 'y' : 'ies') + ' moved from ' + groupKey.replace(/^(id|name):/, '') + ' to ' + newName + ' (' + newEmpId + '): ' +
            refs.slice(0, 60).join(', ') + (refs.length > 60 ? ' ...' : ''),
            groupKey, newEmpId);
        } catch (e) { /* audit is best-effort */ }
      });
      return res;
    });
  },

  // Bulk-imports an "Employee Role & Target Input Form" style KRA-KPI-DWM
  // CSV (Employee Name, KRA, KPI, Unit, Data Source, Weight %, Type,
  // Lead/Lag, Rolls Up To, Annual/Half-Yearly/Quarterly/Monthly/Weekly
  // Target, Daily/DWM Control, Remarks). Matches rows to existing
  // employees by name (never by whatever ID scheme the source sheet
  // uses, which may not match this app's employeeId at all), splits a
  // multi-point Daily Control cell into individually-trackable DWM
  // points, and upserts by (employeeId, kraName, financialYear) so
  // re-uploading an updated version of the same sheet updates existing
  // KRAs instead of duplicating them. Returns a full report rather than
  // silently applying anything uncertain - the caller decides what to do
  // with unmatched/ambiguous rows.
  importKraKpiDwmFromCsv: function(csvText) {
    var self = this;
    var rows = this.parseCSVRows(csvText);
    var result = { imported: 0, updated: 0, matched: [], unmatched: [], ambiguous: [], skippedRows: 0 };
    if (rows.length < 2) return result;

    var headers = rows[0].map(function(h) { return h.trim(); });
    function colIdx(fragment) {
      var frag = fragment.toLowerCase();
      for (var i = 0; i < headers.length; i++) {
        if (headers[i].toLowerCase().indexOf(frag) !== -1) return i;
      }
      return -1;
    }

    var idx = {
      employeeName: colIdx('Employee Name'),
      vertical: colIdx('Vertical / Business Line'),
      subVertical: colIdx('Sub-Vertical'),
      kraName: colIdx('KRA'),
      kpi: colIdx('KPI'),
      unit: colIdx('Unit'),
      dataSource: colIdx('Data Source'),
      weight: colIdx('Weight'),
      type: colIdx('Type'),
      leadLag: colIdx('Lead / Lag'),
      rollsUpTo: colIdx('Rolls Up To'),
      annualTarget: colIdx('Annual'),
      halfYearlyTarget: colIdx('Half-Yearly'),
      quarterlyTarget: colIdx('Quarterly'),
      monthlyTarget: colIdx('Monthly'),
      weeklyTarget: colIdx('Weekly'),
      dailyControl: colIdx('Daily'),
      remarks: colIdx('Remarks')
    };

    var employees = this.getCollection('employees') || [];
    var currentFy = (typeof getCurrentFinancialYear === 'function') ? getCurrentFinancialYear() : '2026-27';
    var existingKras = this.getCollection('kraTargets') || [];

    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var kraName = idx.kraName >= 0 ? (row[idx.kraName] || '').trim() : '';
      var csvEmpName = idx.employeeName >= 0 ? (row[idx.employeeName] || '').trim() : '';
      if (!kraName || !csvEmpName) { result.skippedRows++; continue; }

      var matchResult = this.matchEmployeeByName(csvEmpName, employees);
      if (!matchResult.match) {
        if (matchResult.reason === 'ambiguous') {
          result.ambiguous.push({ csvName: csvEmpName, kraName: kraName, candidates: matchResult.candidates });
        } else {
          result.unmatched.push({ csvName: csvEmpName, kraName: kraName });
        }
        continue;
      }

      var emp = matchResult.match;
      var dailyControlRaw = idx.dailyControl >= 0 ? (row[idx.dailyControl] || '').trim() : '';
      var points = self.splitDailyControlIntoPoints(dailyControlRaw);
      var kpiVal = idx.kpi >= 0 ? (row[idx.kpi] || '').trim() : '';
      var annualTargetVal = idx.annualTarget >= 0 ? (Number(row[idx.annualTarget]) || 0) : 0;
      var verticalVal = idx.vertical >= 0 ? (row[idx.vertical] || '').trim() : '';

      var record = {
        employeeId: emp.employeeId,
        employeeName: emp.fullName,
        financialYear: currentFy,
        kraName: kraName,
        kpi: kpiVal,
        targetMetric: kpiVal,
        unit: idx.unit >= 0 ? (row[idx.unit] || '').trim() : '',
        dataSource: idx.dataSource >= 0 ? (row[idx.dataSource] || '').trim() : '',
        weight: idx.weight >= 0 ? (Number(row[idx.weight]) || 0) : 0,
        type: idx.type >= 0 ? (row[idx.type] || '').trim() : '',
        leadLag: idx.leadLag >= 0 ? (row[idx.leadLag] || '').trim() : '',
        rollsUpTo: idx.rollsUpTo >= 0 ? (row[idx.rollsUpTo] || '').trim() : '',
        annualTarget: annualTargetVal,
        targetValue: annualTargetVal,
        halfYearlyTarget: idx.halfYearlyTarget >= 0 ? (Number(row[idx.halfYearlyTarget]) || 0) : 0,
        quarterlyTarget: idx.quarterlyTarget >= 0 ? (Number(row[idx.quarterlyTarget]) || 0) : 0,
        monthlyTarget: idx.monthlyTarget >= 0 ? (Number(row[idx.monthlyTarget]) || 0) : 0,
        weeklyTarget: idx.weeklyTarget >= 0 ? (Number(row[idx.weeklyTarget]) || 0) : 0,
        aopLine: verticalVal,
        vertical: verticalVal,
        subVertical: idx.subVertical >= 0 ? (row[idx.subVertical] || '').trim() : '',
        dailyControl: dailyControlRaw,
        dailyControlPoints: points,
        remarks: idx.remarks >= 0 ? (row[idx.remarks] || '').trim() : ''
      };

      var existing = existingKras.find(function(k) {
        return k.employeeId === emp.employeeId && k.kraName === kraName && (k.financialYear || currentFy) === currentFy;
      });

      if (existing) {
        self.updateItem('kraTargets', existing.id, record);
        result.updated++;
      } else {
        var saved = self.addItem('kraTargets', record);
        existingKras.push(saved);
        result.imported++;
      }
      result.matched.push({ csvName: csvEmpName, matchedTo: emp.fullName, employeeId: emp.employeeId, kraName: kraName, pointCount: points.length });
    }

    return result;
  },

  // Pure reconciliation step used by subscribeRealtimeSync for the
  // 'employees' collection (see the call site there for why employees
  // specifically). Kept as its own function so it's directly testable
  // without mocking a full Firestore onSnapshot listener.
  _pruneEmployeesNotInRemoteSnapshot: function(localItems, remoteIds) {
    return (localItems || []).filter(function(it) { return remoteIds.indexOf(it.id) !== -1; });
  },

  // General-purpose version of the above, used by subscribeRealtimeSync's
  // one-time first-snapshot reconciliation for every collection besides
  // employees (see the call site). Matches on docId as well as id since
  // the ongoing docChanges patch logic above does the same.
  _pruneStaleLocalRecordsNotInRemoteSnapshot: function(localItems, remoteIds) {
    return (localItems || []).filter(function(it) {
      // A record flagged _syncFailed is local-only because its own
      // write to Firestore failed (see _setSyncFailedFlag) - not
      // provably because it was deleted remotely while this browser was
      // offline. Those two cases looked identical here before (both:
      // "absent from the first confirmed snapshot"), so a write that
      // simply failed got silently deleted on the next page load as if
      // it had never existed - see the quotation-disappearing bug this
      // flag exists to fix. Keep it until a write for it actually
      // succeeds (which clears the flag) or someone explicitly deletes
      // it through the app.
      return remoteIds.indexOf(it.id) !== -1 || remoteIds.indexOf(it.docId) !== -1 || it._syncFailed === true;
    });
  },

  subscribeRealtimeSync: function(colName, onDataUpdated) {
    if (!this.isFirebaseAvailable()) return null;
    try {
      var userRole = (typeof localStorage !== 'undefined') ? localStorage.getItem('userRole') : null;
      var empId = (typeof localStorage !== 'undefined') ? localStorage.getItem('employeeId') : null;

      var query = window.db.collection(colName);

      var staffScopedCols = ['attendance', 'dwmActivities', 'leads', 'orders', 'expenses', 'reviews', 'travelApprovals'];
      // "Can View All Leads" tick (Employees page) or Director (2026-12-30):
      // a Staff-role person with it must DOWNLOAD every lead, not only their
      // own - the Leads page honoured the tick but had nothing else to show
      // (owner: Murugan ticked, still saw only his own leads). Rules already
      // let every login read leads, so this opens nothing new.
      var seesAllLeads = colName === 'leads' && typeof localStorage !== 'undefined' &&
        (localStorage.getItem('canViewAllLeads') === 'true' || localStorage.getItem('isDirector') === 'true');
      if (userRole === 'staff' && empId && !seesAllLeads && staffScopedCols.indexOf(colName) !== -1) {
        query = query.where('employeeId', '==', empId);
      }
      // Private HR details: only Admin / Super Admin may read everyone's;
      // anyone else asks for their own record only (security rules refuse
      // a query that could return a colleague's).
      if (colName === 'employeePrivate' && userRole !== 'admin' && userRole !== 'super_admin') {
        if (!empId) return null;
        query = query.where('employeeId', '==', empId);
      }

      // Leads for role Staff (B4, 2026-12-28): their own leads AND leads a
      // manager handed over to them (assignedToEmployeeId) - two queries.
      // Each listener only ever prunes / removes records in ITS OWN scope,
      // so the two never delete each other's leads.
      if (userRole === 'staff' && empId && colName === 'leads' && !seesAllLeads) {
        var u1 = this._listenToQuery(colName, query, onDataUpdated, function(it) { return it && it.employeeId === empId; });
        var u2 = this._listenToQuery(colName, window.db.collection(colName).where('assignedToEmployeeId', '==', empId), onDataUpdated,
          function(it) { return it && it.assignedToEmployeeId === empId && it.employeeId !== empId; });
        return function() { try { u1(); } catch (e1) {} try { u2(); } catch (e2) {} };
      }
      return this._listenToQuery(colName, query, onDataUpdated, null);
    } catch(e) {
      console.warn("Failed to subscribe to real-time Firestore updates for " + colName + ":", e);
      return null;
    }
  },

  // One Firestore listener feeding the local copy of colName. inScope (or
  // null = everything) limits which LOCAL records this listener may prune or
  // remove - needed when two listeners share one collection (staff leads).
  _listenToQuery: function(colName, query, onDataUpdated, inScope) {
    {
      var hasReconciledOnce = false;
      return query.onSnapshot(function(snapshot) {
        var localItems = window.RevOpsStore.getCollection(colName) || [];

        snapshot.docChanges().forEach(function(change) {
          var data = change.doc.data();
          data.id = change.doc.id;
          delete data._syncFailed; // a device-only note (old uploads may carry it)
          var idx = localItems.findIndex(function(it) {
            return it.id === data.id || it.docId === data.id;
          });
          if (change.type === 'added' || change.type === 'modified') {
            if (idx >= 0) {
              localItems[idx] = Object.assign({}, localItems[idx], data);
              // Private details removed from the database record (moved to
              // employeePrivate) must not linger in this device's copy.
              if (colName === 'employees') {
                window.RevOpsStore.EMPLOYEE_PRIVATE_FIELDS.forEach(function(k) { if (!(k in data)) delete localItems[idx][k]; });
              }
            } else {
              localItems.push(data);
            }
          } else if (change.type === 'removed') {
            if (idx >= 0 && (!inScope || inScope(localItems[idx]))) {
              localItems.splice(idx, 1);
            }
          }
        });

        // Employees is centrally admin-managed - never something a field
        // user creates while briefly offline - so once Firestore has
        // delivered a real (not merely cached) snapshot, it's fully
        // authoritative here, on every snapshot (not just the first). A
        // stale local-only record (most commonly the hardcoded
        // defaultEmployees demo seed in seed-data.js, written straight to
        // localStorage on a device that predates this one ever connecting
        // to Firestore, e.g. "Developer (ars.okd)" plus the old starter
        // roster) has no Firestore doc to ever trigger a "removed"
        // docChange above, so without this it sits duplicated alongside
        // the real synced employee forever. Every other collection gets
        // the same treatment below, just limited to this listener's first
        // confirmed snapshot only (see that branch for why).
        if (colName === 'employees' && !snapshot.metadata.fromCache) {
          var remoteIds = snapshot.docs.map(function(doc) { return doc.id; });
          localItems = window.RevOpsStore._pruneEmployeesNotInRemoteSnapshot(localItems, remoteIds);
        } else if (!hasReconciledOnce && !snapshot.metadata.fromCache) {
          // One-time reconciliation the first time THIS listener (i.e. this
          // page load/tab) gets a confirmed, server-backed snapshot -
          // drops any record that exists only in this browser's old local
          // cache from a past session (e.g. a lead permanently deleted via
          // Master Data while this browser was closed) but no longer
          // exists in Firestore. docChanges() alone can never catch this:
          // a brand-new listener's first batch only reports "added" for
          // what currently exists, with zero signal for something that
          // was already gone before the listener started watching - the
          // exact bug the employees-only fix above was written for,
          // generalized here to every collection. Limited to once per
          // listener lifetime (not every snapshot) so a record this same
          // session creates while briefly offline is never at risk of
          // being pruned mid-session - by the time a later snapshot is
          // confirmed non-cache, that record is already included in it.
          var remoteIds2 = snapshot.docs.map(function(doc) { return doc.id; });
          if (inScope) {
            var outside = localItems.filter(function(it) { return !inScope(it); });
            var inside = localItems.filter(function(it) { return inScope(it); });
            localItems = outside.concat(window.RevOpsStore._pruneStaleLocalRecordsNotInRemoteSnapshot(inside, remoteIds2));
          } else {
            localItems = window.RevOpsStore._pruneStaleLocalRecordsNotInRemoteSnapshot(localItems, remoteIds2);
          }
        }
        if (!snapshot.metadata.fromCache) hasReconciledOnce = true;

        window.RevOpsStore.saveCollection(colName, localItems);
        if (typeof onDataUpdated === 'function') onDataUpdated(localItems);

        // Most pages (e.g. the Executive Dashboard) compute their headline
        // numbers ONCE, synchronously, right at page load - before any of
        // these ~40 Firestore listeners have had time to actually deliver
        // their first real snapshot (that always takes at least one
        // network round trip). Nothing previously re-ran that calculation
        // once the real data did arrive, so the page was permanently stuck
        // showing whatever (possibly empty/stale) data happened to be
        // cached at that exact instant - this is what made a real admin's
        // Dashboard show ₹0 revenue on a real production account, not a
        // quota-exhausted demo. A page opts in with one line:
        // `window.RevOpsStore.onAnySync = renderDashboardData;` Debounced
        // so ~40 near-simultaneous snapshots settle into one real re-render.
        if (typeof window.RevOpsStore.onAnySync === 'function') {
          clearTimeout(window.RevOpsStore._onAnySyncTimer);
          window.RevOpsStore._onAnySyncTimer = setTimeout(function() {
            try { window.RevOpsStore.onAnySync(); } catch (eRerender) { console.warn('onAnySync re-render failed:', eRerender); }
          }, 400);
        }
      }, function(err) {
        console.warn("Firestore snapshot listener error for " + colName + ":", err.message || err);
      });
    }
  },

  initSync: function() {
    this.initRealtimeSyncAll();
  },

  // ============ ONE-TIME RESCUE of browser-only records (2026-12-11) ============
  // Until 2026-12-11 the AMC Quotations / Orders / Invoices / Contracts and
  // Service Leads screens saved only into the browser they were used on
  // (saveCollection), so each such record exists in exactly one browser.
  // Now that these collections sync, the listener's first snapshot would
  // prune them as "not in Firestore". So, once per browser per collection,
  // every local record (except the screens' built-in fake sample records)
  // is flagged _syncFailed (the prune keeps those) and uploaded; a
  // successful upload clears the flag. A record whose id is already taken
  // in Firestore by a DIFFERENT record (two browsers both numbered their
  // own AMC-ORD-2026-001) is uploaded under a new id instead of
  // overwriting the other. Ids containing "/" (AMC invoice numbers) are
  // stored under a "-" version - Firestore ids can't contain "/".
  LOCAL_ONLY_LEGACY_COLLECTIONS: ['amcQuotations', 'amcOrders', 'amcInvoices', 'amcContracts', 'serviceLeads'],
  // Only the AMC Contracts / Service Leads screens ever put their fake
  // samples into a database-connected browser, and those ids can't clash
  // with real ones (real ones carry a timestamp). The AMC Quote/Order/
  // Invoice samples were only ever created offline, and their ids
  // (AMC-ORD-2026-001...) are exactly what a REAL first record gets - so
  // they must NOT be listed here.
  LOCAL_ONLY_SAMPLE_IDS: ['amc_001', 'amc_002', 'amc_003', 'amc_004',
    'srv_lead_001', 'srv_lead_002', 'srv_lead_003', 'srv_lead_004', 'srv_lead_005', 'srv_lead_006', 'srv_lead_007'],

  // ============ PRIVATE EMPLOYEE DETAILS (FDE Round 3, 2026-12-27) ============
  // The 'employees' list is read by every page and every login, so private
  // details (PAN, bank account, PF, salary, advance/loan balances) are kept
  // in 'employeePrivate/{same id as the employee record}' instead, which
  // only Admins (and each person for their own record) can open.
  EMPLOYEE_PRIVATE_FIELDS: ['bankName', 'accountNumber', 'ifscCode', 'panNumber', 'pfNumber',
    'monthlyCtc', 'salaryAdvanceBalance', 'employeeLoanBalance'],

  // The private record for an employee (or null).
  getEmployeePrivate: function(emp) {
    if (!emp) return null;
    var list = this.getCollection('employeePrivate') || [];
    var safeId = this.firestoreSafeId(emp.id || '');
    return list.find(function(p) { return p.id === emp.id || (safeId && p.id === safeId); }) ||
      list.find(function(p) { return emp.employeeId && p.employeeId === emp.employeeId; }) || null;
  },

  // A copy of the employee with the private details filled in: from
  // employeePrivate, else (old records, offline sample data) the record's
  // own fields. Never save the result back as an 'employees' record.
  withEmployeePrivate: function(emp) {
    if (!emp) return emp;
    var out = Object.assign({}, emp);
    var priv = this.getEmployeePrivate(emp);
    if (priv) this.EMPLOYEE_PRIVATE_FIELDS.forEach(function(k) { if (priv[k] !== undefined) out[k] = priv[k]; });
    return out;
  },

  hasLegacyPrivateFields: function(emp) {
    return !!emp && this.EMPLOYEE_PRIVATE_FIELDS.some(function(k) {
      return emp[k] !== undefined && emp[k] !== null && emp[k] !== '';
    });
  },

  saveEmployeePrivate: function(emp, fields) {
    if (!emp || !emp.id) return Promise.resolve({ synced: false });
    var rec = { id: this.firestoreSafeId(emp.id), employeeId: emp.employeeId || '' };
    this.EMPLOYEE_PRIVATE_FIELDS.forEach(function(k) { if (fields && fields[k] !== undefined) rec[k] = fields[k]; });
    return this.saveRecord('employeePrivate', rec);
  },

  // Admin one-time move: reads the employee records straight from the
  // database, copies their private details into employeePrivate, and only
  // after that copy is confirmed removes them from the open employee record.
  // Resolves { moved, skipped, failed: [names], rulesMissing }.
  moveEmployeePrivateFields: function() {
    var self = this;
    if (!this.isFirebaseAvailable() || this.isOffline()) return Promise.resolve({ offline: true, moved: 0, failed: [] });
    var keys = this.EMPLOYEE_PRIVATE_FIELDS;
    var FV = window.firebase && window.firebase.firestore && window.firebase.firestore.FieldValue;
    if (!FV) return Promise.resolve({ offline: true, moved: 0, failed: [] });
    var result = { moved: 0, skipped: 0, failed: [], rulesMissing: false };
    return window.db.collection('employees').get().then(function(snap) {
      var chain = Promise.resolve();
      snap.docs.forEach(function(doc) {
        chain = chain.then(function() {
          if (result.rulesMissing) return;
          var data = doc.data() || {};
          var priv = {};
          var removals = {};
          var any = false;
          keys.forEach(function(k) {
            if (data[k] !== undefined) { removals[k] = FV.delete(); if (data[k] !== null && data[k] !== '') { priv[k] = data[k]; } any = true; }
          });
          if (!any) { result.skipped++; return; }
          var existing = (self.getCollection('employeePrivate') || []).find(function(p) { return p.id === self.firestoreSafeId(doc.id); }) || {};
          var rec = Object.assign({}, priv, { employeeId: data.employeeId || '' });
          // A value already saved in employeePrivate (e.g. typed in after
          // this update) wins over the old copy.
          keys.forEach(function(k) { if (existing[k] !== undefined && existing[k] !== '') rec[k] = existing[k]; });
          var privRef = window.db.collection('employeePrivate').doc(self.firestoreSafeId(doc.id));
          return self._withFirestoreTimeout(privRef.set(rec, { merge: true }))
            .then(function() { return self._withFirestoreTimeout(privRef.get()); })
            .then(function(check) {
              if (!check.exists) throw new Error('private copy not found after saving');
              return self._withFirestoreTimeout(doc.ref.update(removals));
            })
            .then(function() {
              result.moved++;
              var list = self.getCollection('employeePrivate') || [];
              var i = list.findIndex(function(p) { return p.id === privRef.id; });
              var localRec = Object.assign({ id: privRef.id }, rec);
              if (i >= 0) list[i] = Object.assign({}, list[i], localRec); else list.push(localRec);
              self.saveCollection('employeePrivate', list);
              var emps = self.getCollection('employees') || [];
              emps.forEach(function(e) { if (e.id === doc.id || e.docId === doc.id) keys.forEach(function(k) { delete e[k]; }); });
              self.saveCollection('employees', emps);
            })
            .catch(function(err) {
              if (err && err.code === 'permission-denied') result.rulesMissing = true;
              result.failed.push(data.fullName || data.employeeId || doc.id);
            });
        });
      });
      return chain;
    }).then(function() {
      if (self.logAudit) self.logAudit('Employee', 'employeePrivate', 'UPDATE', 'Moved private details (PAN, bank, salary) of ' + result.moved + ' employee(s) to protected storage', null, { moved: result.moved, failed: result.failed.length });
      return result;
    });
  },

  // ===== Duplicate-lead check (owner 2026-12-28) =====
  // A NEW lead is refused when an OPEN lead (not Won / Order Received /
  // Lost / Trashed) already has, in the SAME vertical:
  //   - the same contact mobile (last 10 digits), or
  //   - the same customer name AND the same site/plant (names compared
  //     without "Pvt Ltd", "Limited", punctuation, case).
  // Every lead carries dupKeys (set by saveRecord) so the check can ask the
  // database for matches without downloading everyone's leads.
  LEAD_CLOSED_STAGES: ['Won', 'Order Received', 'Lost', 'Trashed'],

  _normLeadText: function(v) {
    return String(v || '').toLowerCase()
      .replace(/\bm\/s\.?\s*/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\b(pvt|private|ltd|limited|llp|co|company|the|india|inc|corp|corporation)\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  },

  _leadPhones: function(lead) {
    var out = [];
    var add = function(p) {
      var d = String(p || '').replace(/\D/g, '');
      if (d.length >= 10) { d = d.slice(-10); if (out.indexOf(d) === -1) out.push(d); }
    };
    add(lead && lead.contactPhone);
    ((lead && lead.contacts) || []).forEach(function(c) { add(c && c.phone); });
    return out;
  },

  leadDupKeys: function(lead) {
    if (!lead) return [];
    var v = this._normLeadText(lead.vertical);
    var keys = this._leadPhones(lead).map(function(p) { return 'm:' + p + '|' + v; });
    var name = this._normLeadText(lead.customerName);
    if (name) keys.push('c:' + name + '|' + this._normLeadText(lead.siteOrPlantName) + '|' + v);
    return keys.slice(0, 10);
  },

  isLeadOpen: function(lead) {
    var st = lead && (lead.status || lead.stage);
    return this.LEAD_CLOSED_STAGES.indexOf(st) === -1;
  },

  // Resolves to the OPEN leads that duplicate `lead` (never itself). Looks in
  // this device's copy AND (online) the whole database.
  // Same check on this device's copy only - instant (used offline).
  findDuplicateLeadsLocal: function(lead) {
    var self = this;
    var keys = this.leadDupKeys(lead);
    if (!keys.length) return [];
    return (this.getCollection('leads') || []).filter(function(l) {
      if (!l || l.id === lead.id || !self.isLeadOpen(l)) return false;
      var lk = l.dupKeys && l.dupKeys.length ? l.dupKeys : self.leadDupKeys(l);
      return lk.some(function(k) { return keys.indexOf(k) !== -1; });
    });
  },

  findDuplicateLeads: function(lead) {
    var self = this;
    var keys = this.leadDupKeys(lead);
    if (!keys.length) return Promise.resolve([]);
    var found = {};
    var consider = function(l) {
      if (!l || l.id === lead.id || !self.isLeadOpen(l)) return;
      var lk = l.dupKeys && l.dupKeys.length ? l.dupKeys : self.leadDupKeys(l);
      if (lk.some(function(k) { return keys.indexOf(k) !== -1; })) found[l.id] = l;
    };
    (this.getCollection('leads') || []).forEach(consider);
    var finish = function() { return Object.keys(found).map(function(k) { return found[k]; }); };
    if (!this.isFirebaseAvailable() || this.isOffline()) return Promise.resolve(finish());
    return this._withFirestoreTimeout(window.db.collection('leads').where('dupKeys', 'array-contains-any', keys).get())
      .then(function(snap) {
        snap.docs.forEach(function(d) { var x = d.data(); x.id = d.id; consider(x); });
        return finish();
      }, function(err) {
        console.warn('Duplicate-lead check could not reach the database (checked this device only):', err);
        return finish();
      });
  },

  // Admin device, once a day: gives every lead that has none its dupKeys,
  // so the check also finds OLD leads. Only adds that one field.
  backfillLeadDupKeys: function() {
    var self = this;
    var role = localStorage.getItem('userRole');
    if (role !== 'admin' && role !== 'super_admin') return Promise.resolve(0);
    if (!this.isFirebaseAvailable() || this.isOffline()) return Promise.resolve(0);
    var today = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem('leadDupKeysBackfill') === today) return Promise.resolve(0);
    var todo = (this.getCollection('leads') || []).filter(function(l) {
      if (!l || !l.id || l._syncFailed || /-NEW$/.test(l.id)) return false;
      var want = self.leadDupKeys(l);
      return JSON.stringify(want) !== JSON.stringify(l.dupKeys || []);
    });
    var done = 0;
    var chunks = [];
    for (var i = 0; i < todo.length; i += 200) chunks.push(todo.slice(i, i + 200));
    return chunks.reduce(function(p, chunk) {
      return p.then(function() {
        var batch = window.db.batch();
        chunk.forEach(function(l) { batch.update(window.db.collection('leads').doc(l.id), { dupKeys: self.leadDupKeys(l) }); });
        return batch.commit().then(function() {
          chunk.forEach(function(l) { l.dupKeys = self.leadDupKeys(l); });
          done += chunk.length;
        });
      });
    }, Promise.resolve()).then(function() {
      if (done) self.saveCollection('leads', self.getCollection('leads'));
      localStorage.setItem('leadDupKeysBackfill', today);
      return done;
    }).catch(function(err) {
      console.warn('Lead duplicate-key backfill stopped:', err);
      return done;
    });
  },

  firestoreSafeId: function(id) {
    return String(id || '').replace(/\//g, '-');
  },

  // A local record whose id holds "/" can never be uploaded (Firestore
  // reads "/" as a path separator). userActivity is only a "last active"
  // timestamp kept on the device for such staff (see touchUserActivity), so
  // it must not sit in "waiting to upload" forever; anything else is just
  // skipped (logged) so it can't break a sync loop.
  _skipUnsyncableId: function(colName, docId) {
    if (colName === 'userActivity') { this._setSyncFailedFlag(colName, docId, false); return; }
    console.warn('Not uploaded - id contains "/": ' + colName + '/' + docId);
  },

  _rescueLocalOnlyRecords: function(colName) {
    var self = this;
    var flagKey = 'localOnlyRescued_' + colName;
    try { if (localStorage.getItem(flagKey) === 'done') return; } catch (e) { return; }
    if (!window.db) return;
    var items = this.getCollection(colName) || [];
    var samples = this.LOCAL_ONLY_SAMPLE_IDS;
    // The screens' own built-in fake sample records (fixed ids) are
    // never uploaded to the real database.
    var sampleMatch = function(it) { return samples.indexOf(it.id) !== -1; };
    var toUpload = [];
    var kept = [];
    items.forEach(function(it) {
      if (!it || !it.id) return;
      if (sampleMatch(it)) return; // fake sample: drop, never upload
      // A copy: the listener may merge a clashing remote record into the
      // live cached object before the upload check below has run.
      it = Object.assign({}, it, { id: self.firestoreSafeId(it.id) });
      it._syncFailed = true;
      kept.push(it);
      toUpload.push(it);
    });
    this.saveCollection(colName, kept);
    if (toUpload.length === 0) {
      try { localStorage.setItem(flagKey, 'done'); } catch (e) {}
      return;
    }
    var keyFields = function(r) { return JSON.stringify([r.customerName || '', r.amount || r.annualValue || r.estimatedValue || r.grandTotal || 0, r.startDate || r.invoiceDate || r.createdDate || '']); };
    var jobs = toUpload.map(function(rec) {
      var ref = window.db.collection(colName).doc(rec.id);
      return ref.get().then(function(snap) {
        var target = rec;
        if (snap.exists && keyFields(snap.data()) !== keyFields(rec)) {
          var newId = rec.id + '-' + Math.random().toString(36).substr(2, 4);
          var list = self.getCollection(colName) || [];
          var idx = list.findIndex(function(x) { return x.id === rec.id && keyFields(x) === keyFields(rec); });
          target = Object.assign({}, rec, { id: newId });
          if (idx >= 0) { list[idx] = target; self.saveCollection(colName, list); }
        } else if (snap.exists) {
          self._setSyncFailedFlag(colName, rec.id, false); // same record already there
          return true;
        }
        var clean = self.sanitizeRecord(target);
        delete clean._syncFailed;
        return window.db.collection(colName).doc(target.id).set(clean, { merge: true }).then(function() {
          self._setSyncFailedFlag(colName, target.id, false);
          // On a clash the id rec.id now belongs to the OTHER (remote)
          // record locally too - it needs no flag.
          if (target.id !== rec.id) self._setSyncFailedFlag(colName, rec.id, false);
          return true;
        });
      }).catch(function(err) {
        console.warn('Could not upload local ' + colName + ' record ' + rec.id + ':', err);
        return false;
      });
    });
    Promise.all(jobs).then(function(results) {
      if (results.every(Boolean)) {
        try { localStorage.setItem(flagKey, 'done'); } catch (e) {}
        console.log('✅ Uploaded ' + results.length + ' browser-only ' + colName + ' record(s) to Firestore.');
      }
    });
  },

  initRealtimeSyncAll: function() {
    if (!this.isFirebaseAvailable()) return;
    // Every Master Data lookup list (Master Data hub tabs) belongs here too:
    // saveRecord() always pushes a local Master Data edit up to Firestore,
    // but without a listener in this allowlist no OTHER device ever pulls
    // that change back down, so two devices on the same account silently
    // diverge forever (e.g. one shows 3 HSN codes, another shows 5) - each
    // only ever sees whatever it personally added.
    var collections = ['employees', 'kraTargets', 'aopTargets', 'orders', 'dwmActivities', 'attendance', 'leads', 'payments', 'reviews', 'expenses', 'projectsMaster', 'clientsMaster', 'sparePartsMaster', 'expenseSplits', 'travelPolicyMaster', 'travelApprovals', 'budgets', 'serviceTickets', 'quotations', 'invoices', 'productsMaster', 'clientEquipmentMaster', 'amcContracts', 'bankDetailsMaster', 'companyMaster', 'leadSourceMaster', 'industryVerticalMaster', 'projectSectorMaster', 'verticalClassificationMaster', 'currencyMaster', 'hsnCodeMaster', 'sparePartCategoryMaster', 'complaintCategoryMaster', 'slaResponseTierMaster', 'amcContractTierMaster', 'pmVisitFrequencyMaster', 'amcInvoicingMilestoneMaster', 'amcContractDurationMaster', 'componentsMaster', 'productBomLines', 'commitments', 'monthlyPlans', 'userActivity',
      // Added 2026-12-11: these were saved/read only in each browser (AMC
      // module, Service Leads) or saved to Firestore but never pulled down
      // on other devices (Training Log, Roadmap review ticks, Growth Pace).
      'amcQuotations', 'amcOrders', 'amcInvoices', 'serviceLeads', 'trainingLog', 'roadmapReviewChecklist', 'growthPaceSettings',
      // Added 2026-12-16: Knowledge Centre content + huddle settings, and who
      // has read which induction item (firestore.rules has both).
      'knowledgeCentre', 'knowledgeAcks',
      // Added 2026-12-27: PAN / bank / salary moved out of 'employees'
      // (readable by everyone) - Admins get all, others only their own.
      'employeePrivate'];
    var self = this;
    collections.forEach(function(colName) {
      try {
        // Upload this browser's local-only records BEFORE the listener's
        // first snapshot would otherwise prune them as "deleted remotely".
        if (self.LOCAL_ONLY_LEGACY_COLLECTIONS.indexOf(colName) !== -1) self._rescueLocalOnlyRecords(colName);
        self.subscribeRealtimeSync(colName);
      } catch (e) {
        console.warn("Error initializing sync for " + colName + ":", e);
      }
    });
    console.log("⚡ Real-time Firestore sync active for concurrent user sessions.");
  },

  // Converts an approved Proforma Invoice into a Commercial Tax Invoice with senior workflow and lineage
  convertProformaToTaxInvoice: function(proformaId, raisedByEmpId, raisedByName, userRole) {
    var invoices = this.getCollection('invoices') || [];
    var pi = invoices.find(function(it) { return it.id === proformaId; });
    if (!pi) {
      throw new Error("Proforma Invoice not found.");
    }

    var newTaxInvNumber = this.generateNextInvoiceNumber(false, pi.companyId);
    // Same as raising a fresh invoice — no auto-approve shortcut for any
    // role. The Primary Approver must sign off before this can be sent.
    var status = 'Pending Senior Approval';
    var approvalInfo = null;

    var newTaxInvoice = {
      id: 'inv_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
      invoiceNumber: newTaxInvNumber,
      invoiceType: 'Tax Invoice',
      convertedFromProformaId: pi.id,
      convertedFromProformaNo: pi.invoiceNumber,
      customerName: pi.customerName,
      customerGstin: pi.customerGstin || '',
      customerEmail: pi.customerEmail || '',
      contactPerson: pi.contactPerson || '',
      vertical: pi.vertical || 'Sales',
      poRef: pi.poRef || ('Ref PI ' + pi.invoiceNumber),
      invoiceDate: getFormattedToday(),
      dueDate: pi.dueDate || getFormattedToday(),
      milestoneTag: pi.milestoneTag || 'Converted from Proforma',
      bankDetails: pi.bankDetails || 'HDFC Bank - Current A/c No: 50200049283719, IFSC: HDFC0000123',
      terms: pi.terms || 'Payment within 30 days of commercial tax invoice.',
      isInterstate: !!pi.isInterstate,
      items: JSON.parse(JSON.stringify(pi.items || [])),
      taxableValue: Number(pi.taxableValue) || 0,
      taxAmount: Number(pi.taxAmount) || 0,
      grandTotal: Number(pi.grandTotal) || 0,
      paidAmount: Number(pi.paidAmount) || 0,
      tdsDeducted: Number(pi.tdsDeducted) || 0,
      balanceDue: Number(pi.balanceDue) !== undefined ? Number(pi.balanceDue) : Number(pi.grandTotal),
      status: status,
      approvalInfo: approvalInfo,
      employeeId: raisedByEmpId || pi.employeeId,
      employeeName: raisedByName || pi.employeeName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // Update Proforma Invoice state
    pi.taxInvoiceConvertedId = newTaxInvoice.id;
    pi.taxInvoiceConvertedNo = newTaxInvoice.invoiceNumber;
    pi.status = 'Approved';
    pi.updatedAt = new Date().toISOString();

    this.saveRecord('invoices', pi);
    this.saveRecord('invoices', newTaxInvoice);

    return newTaxInvoice;
  },

  // Calculate Daily Work Management productivity with Special Assignments (Full day training/meeting = 100%)
  calculateDailyProductivity: function(param1, param2) {
    var activities = [];
    var standardHours = 8.0;

    if (Array.isArray(param1)) {
      activities = param1;
      standardHours = Number(param2) || 8.0;
    } else if (typeof param1 === 'string' || typeof param1 === 'number') {
      var empId = String(param1);
      var dateStr = param2 || (typeof getFormattedToday === 'function' ? getFormattedToday() : 'Today');
      var allActs = this.getCollection('dwmActivities') || [];
      activities = allActs.filter(function(a) {
        return a.employeeId === empId && (!dateStr || dateStr === 'Today' || a.date === dateStr);
      });
      standardHours = 8.0;
    } else if (param1 && typeof param1 === 'object' && param1.activities) {
      activities = Array.isArray(param1.activities) ? param1.activities : [];
      standardHours = Number(param1.standardHours) || 8.0;
    }

    // An unticked activity (shown in Section A but excluded from today's
    // confirmed plan) was never part of the day's committed work - it
    // never appears in Section B and nobody ever updates its status, so
    // counting it here would permanently drag down scores/compliance with
    // activities that were deliberately left out. Only records predating
    // this field (isTicked undefined) are kept, for backward compatibility.
    activities = (activities || []).filter(function(a) { return a && a.isTicked !== false; });

    if (!activities || activities.length === 0) {
      return {
        score: 0,
        productivityScore: 0,
        totalActivities: 0,
        completedActivities: 0,
        totalHoursLogged: 0,
        productiveHours: 0,
        specialAssignmentHours: 0,
        hasSpecialAssignment: false,
        specialAssignmentType: null,
        standardHours: standardHours,
        summary: "No activities planned"
      };
    }

    var totalLogged = 0;
    var productiveHours = 0;
    var specialAssignmentHours = 0;
    var hasSpecialAssignment = false;
    var specialAssignmentType = null;
    var completedCount = 0;

    activities.forEach(function(act) {
      var duration = Number(act.hoursSpent) || Number(act.durationHours) || (Number(act.durationMinutes) ? Number(act.durationMinutes) / 60 : 0);
      if (!duration || duration <= 0) duration = 1.0;
      totalLogged += duration;

      var isSpecial = act.isSpecialAssignment || 
                      (act.specialAssignmentType && act.specialAssignmentType !== 'General KRA Task') ||
                      act.category === 'Special Assignment' || 
                      act.category === 'Full Day Training' || 
                      act.category === 'Full Day Meeting' || 
                      act.category === 'Client Emergency Call';

      var status = (act.accomplishmentStatus || act.status || '').toLowerCase();
      var isCompleted = status === 'done' || status === 'completed' || status === 'attended' || status === 'approved';
      var isPartial = status === 'partial' || status === 'in progress';

      // Credit percentages must match the DWM accomplishment dropdown's
      // own labels exactly (Done 100% / Not Done 0%). An activity still
      // sitting at "Pending" (never updated) earns no credit either - same
      // as Not Done - since nothing was actually confirmed yet. This
      // applies equally to Special Assignments now: a still-Pending
      // "Training 2-5pm" entry used to count as fully productive the
      // instant it was logged, before anyone confirmed it actually
      // happened - the same false-confidence problem the day-level 100%
      // shortcut had, just one level down.
      // Partial no longer assumes a fixed 70% - the employee types the
      // actual % done, which is what gets credited here. A Partial record
      // saved before this field existed (accomplishmentPercent missing)
      // falls back to the old fixed 70% so historical scores don't shift.
      if (isSpecial) {
        hasSpecialAssignment = true;
        specialAssignmentType = act.specialAssignmentType || act.category || 'Special Assignment';
        specialAssignmentHours += duration;
      }
      if (isCompleted) {
        productiveHours += duration;
        completedCount++;
      } else if (isPartial) {
        var pct = act.accomplishmentPercent;
        var fraction = (typeof pct === 'number' && !isNaN(pct) && pct >= 0 && pct <= 100) ? (pct / 100) : 0.7;
        productiveHours += (duration * fraction);
      }
    });

    // A Special Assignment's own hours are credited the same tiered way
    // as regular KRA work once confirmed (Done/Partial/Not Done), but it
    // no longer makes the ENTIRE day auto-score 100% regardless of what
    // else happened. That shortcut made sense back when a special
    // assignment was always assumed to consume the whole 8-hour day; now
    // that they carry their own explicit time range and can coexist with
    // Regular DWM on the same day, crediting the whole day from one short
    // Special Assignment would hide genuinely poor KRA performance from
    // the reporting manager - exactly the "clear idea of output" this
    // model exists to protect.
    var score = 0;
    if (standardHours > 0) {
      score = Math.min(100, Math.round((productiveHours / standardHours) * 100));
    } else if (activities.length > 0) {
      score = Math.min(100, Math.round((completedCount / activities.length) * 100));
    }

    var summaryText = hasSpecialAssignment ?
      (completedCount + " of " + activities.length + " tasks completed, incl. " + specialAssignmentType + " (" + Math.round(specialAssignmentHours * 10)/10 + " hrs) (" + score + "%)") :
      (completedCount + " of " + activities.length + " tasks completed (" + score + "%)");

    return {
      score: score,
      productivityScore: score,
      totalActivities: activities.length,
      completedActivities: completedCount,
      totalHoursLogged: Math.round(totalLogged * 10) / 10,
      productiveHours: Math.round(productiveHours * 10) / 10,
      specialAssignmentHours: Math.round(specialAssignmentHours * 10) / 10,
      hasSpecialAssignment: hasSpecialAssignment,
      specialAssignmentType: specialAssignmentType,
      standardHours: standardHours,
      summary: summaryText
    };
  },

  // Returns prescribed CSV format template and sample rows for bulk upload
  // Returns prescribed CSV format template, sample rows, and - for every
  // field validated against a live Master Data list or a fixed in-app
  // set of values - the "# ALLOWED VALUES" legend lines to prepend, so
  // every bulk-upload surface (the Data Center "Download Template"
  // button, which covers far more collections than Master Data's own
  // per-tab upload does) gives the same guidance. Built once per call
  // (not cached) so the legend always reflects whatever's configured in
  // Master Data right now.
  getPrescribedCsvTemplate: function(masterType) {
    var self = this;
    var templates = {
      clients: {
        filename: "measure_di_clients_master_template.csv",
        headers: "clientCode,clientName,gstin,contactPerson,email,phone,address,city,state,vertical,creditPeriodDays",
        legendFields: [{ column: 'vertical', collectionName: 'verticalClassificationMaster' }],
        sampleRows: [
          "CL-001,JSW Steel Limited,29AAACJ1011A1Z2,Mr. Raghunath Verma,r.verma@jsw.in,9840112233,Toranagallu Slag Yard,Ballari,Karnataka,Projects,30",
          "CL-002,Tata Steel Limited,20AAACT2702H1ZQ,Mr. Amitav Sen,amitav.sen@tatasteel.com,9840223344,Jamshedpur Steel Works,Jamshedpur,Jharkhand,Projects,45",
          "CL-003,UltraTech Cement Ltd,27AAACU0147L1ZF,Mr. Suresh Pillai,suresh.p@ultratech.adityabirla.com,9840334455,Awarpur Cement Works,Chandrapur,Maharashtra,Service and Parts,30",
          "CL-004,Bharat Heavy Electricals (BHEL),33AAACB1234A1Z5,Mr. K. Natarajan,natarajan@bhel.in,9840445566,Boiler Plant HPBP,Trichy,Tamil Nadu,Projects,60",
          "CL-005,Saint-Gobain India,33AAACS1234C1Z8,Mr. Ramesh Krishnan,ramesh.k@saint-gobain.com,9840556677,World Glass Complex,Sriperumbudur,Tamil Nadu,Onboard,30"
        ]
      },
      projects: {
        filename: "measure_di_projects_master_template.csv",
        headers: "projectCode,projectName,clientName,vertical,projectValue,startDate,targetCompletionDate,projectManagerName,status,budgetINR",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          // Not yet enforced by a dropdown anywhere in the app today, but
          // listed here since these are the values every other project
          // record actually uses - typing a 6th, different word would
          // still "work" (nothing rejects it) but would make this
          // project an outlier no report/filter can group correctly.
          { column: 'status', values: ['Planning', 'In Execution', 'Completed', 'On Hold', 'Cancelled'], strict: false }
        ],
        sampleRows: [
          "PRJ-2026-01,JSW Slag Yard Dynamic Crane Scale Automation,JSW Steel Limited,Projects,4500000,01/04/2026,30/09/2026,Mr. Murugan V,In Execution,3800000",
          "PRJ-2026-02,Tata Steel Pellet Plant 200T In-Motion Rail Weigher,Tata Steel Limited,Projects,8500000,15/04/2026,15/11/2026,Mrs. Anitha,In Execution,7200000",
          "PRJ-2026-03,UltraTech Raw Mill Automated Laser Profiling,UltraTech Cement Ltd,Projects,3200000,01/05/2026,31/10/2026,Mr. Ravichandran,Planning,2600000",
          "PRJ-2026-04,BHEL Turbine Component CMM Metrology Lab,Bharat Heavy Electricals (BHEL),Projects,9800000,10/05/2026,31/12/2026,Mrs. Subhashini,Planning,8500000",
          "PRJ-2026-05,Saint-Gobain High-Speed Float Glass Optical Scanner,Saint-Gobain India,Projects,2700000,01/06/2026,30/11/2026,Mr. Murugan V,Planning,2200000"
        ]
      },
      employees: {
        filename: "measure_di_employees_master_template.csv",
        // primaryAopTarget added (5-Dec demo-data review) - the Executive
        // Dashboard's Team Leaderboard and every %-achieved figure derive
        // an employee's annual target from this one field (getEmployeeTarget
        // in store.js) when no Amount-type KRA Target row exists for them.
        // Without it, a bulk-imported employee's target is always 0, so
        // their revenue "% achieved" reads 0% forever no matter how much
        // they've actually booked - achievement and the money itself
        // visibly disagreeing on the same dashboard. Leave it blank (not
        // 0) for a role this metric genuinely doesn't apply to (e.g. a
        // production/technical role with no revenue KRA) rather than
        // giving it a real target it was never going to hit.
        headers: "employeeId,fullName,designation,vertical,reportsTo,reportsToName,email,mobile,role,workArrangement,dateOfJoining,isActive,primaryAopTarget",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          // Exact match required, case-sensitive - this is the same value
          // every permission check (firestore.rules, every checkAuth(['admin',...])
          // call) tests against, so a typo here doesn't just look wrong,
          // it silently grants the wrong access.
          { column: 'role', values: ['super_admin', 'admin', 'manager', 'staff'] },
          { column: 'workArrangement', values: ['Head Office', 'Site / On-Field', 'Hybrid'], strict: false }
        ],
        sampleRows: [
          "E-006,Senthil Nathan,Senior Field Commissioning Engineer,Projects,E-003,Mrs. Anitha,senthil@measuredi.com,9840667788,staff,Site / On-Field,01/06/2021,true,52440000",
          "E-007,Deepa Radhakrishnan,Inside Sales & Quotations Engineer,Onboard,E-002,Mr. Murugan V,deepa@measuredi.com,9840778899,staff,Head Office,15/07/2021,true,68180000",
          "E-008,Karthik Subramanian,Territory Service Executive,Service and Parts,E-002,Mr. Murugan V,karthik@measuredi.com,9840889900,staff,Hybrid,01/08/2022,true,12530000",
          "E-009,Manoj Kumar,Embedded Hardware & Firmware Engineer,Projects,E-003,Mrs. Anitha,manoj@measuredi.com,9840990011,staff,Head Office,10/01/2023,true,",
          "E-010,Venkatesh Babu,Lead Metrology Specialist,Crane,E-003,Mrs. Anitha,venkatesh@measuredi.com,9840001122,manager,Head Office,01/03/2023,true,12570000"
        ]
      },
      spareParts: {
        filename: "measure_di_spare_parts_master_template.csv",
        headers: "partNumber,partName,vertical,category,compatibleModel,hsnCode,unitPrice,gstPercent,uom,stockQty,minReorderLevel,leadTimeDays",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'gstPercent', values: ['18', '12', '5', '0'] }
        ],
        sampleRows: [
          "SP-LC-50T,High Precision 50-Ton Shear Beam Load Cell,Service and Parts,Load Cells,Crane Scales CS-50T,90318000,45000,18,Nos,24,5,7",
          "SP-ENC-1000,Optical Rotary Encoder 1000 PPR Stainless Steel,Service and Parts,Sensors & Encoders,In-Motion Rail Weighers,90319000,18500,18,Nos,40,10,5",
          "SP-DISP-7S,Industrial High-Brightness 6-Digit LED Display Indicator,Service and Parts,Displays & Terminals,All Measure DI Weighers,85285900,28000,18,Nos,18,4,10",
          "SP-JB-04IP,IP68 Stainless Steel 4-Channel Analog Junction Box,Service and Parts,Junction Boxes,Weighbridges & Hoppers,85369090,6500,18,Nos,55,15,3",
          "SP-LAS-SCAN,High-Speed Multi-Line Laser Surface Profiler Head,Service and Parts,Optical Metrology,Laser Scanners LS-200,90314900,145000,18,Sets,8,2,21",
          "SP-CAL-20T,Certified Class M1 20-Ton Heavy Calibration Test Block,Service and Parts,Calibration Standards,Crane & Weighbridge,90319000,85000,18,Nos,6,1,14"
        ]
      },
      leads: {
        filename: "measure_di_leads_crm_template.csv",
        // Matches the real field names leads.js itself writes on every
        // lead record (see handleSaveLead's newLead object), so an
        // imported row behaves identically to one entered by hand -
        // including showing up correctly on the funnel, dashboard, and
        // per-rep filters. "stage" uses the current pipeline wording
        // (Contacted/Qualified/.../Won, or Trashed/Lost/Postponed) - the
        // older 8-stage wording this template used before the pipeline
        // rewrite is no longer recognized anywhere in the app.
        // siteOrPlantName/targetCluster/referredBy (₹100 Cr Roadmap Focus
        // Points 3/4/7) added right where handleSaveLead itself writes
        // them - a bulk-imported Lead needs these explicitly, since a CSV
        // row has no source Lead for the app's own carry-through logic to
        // copy them from the way a normal Quotation/Order save does.
        headers: "leadNumber,company,customerName,leadSource,industry,projectSector,vertical,siteOrPlantName,targetCluster,referredBy,productName,hsnCode,currency,estimatedValue,expectedValue,targetDate,stage,contactPerson,contactPhone,contactEmail,notes,employeeId,employeeName,createdDate,createdAt",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default) - except a row linked to an existing Lead/Quotation/Order: there blank means the same company as that record.' },
          { column: 'leadSource', collectionName: 'leadSourceMaster' },
          { column: 'industry', collectionName: 'projectSectorMaster' },
          { column: 'projectSector', collectionName: 'projectSectorMaster' },
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'currency', collectionName: 'currencyMaster', valueField: 'code' },
          { column: 'stage', values: self.LEAD_PIPELINE_STAGES.concat(self.LEAD_EXIT_STAGES) }
        ],
        sampleRows: [
          "LD-2026-1001,Measure DI,JSW Steel Limited,Existing Client,Projects,Steel,Projects,Toranagallu Slag Yard,Karnataka - Bellary Cluster,,Dynamic In-Motion Train Weigher (IMW-500),90318000,INR,4500000,4500000,2026-06-30,Quoted,Mr. Raghunath Verma,9840112233,r.verma@jsw.in,Follow-up after site visit,E-002,Mr. Murugan V,15/04/2026,2026-04-15T10:30:00.000Z",
          "LD-ADI-2026-1002,Aditya Technologies,Ambuja Cements,Tender / E-Procurement Portal,Projects,Cement,Projects,,,Mr. Suresh Iyer (Independent Consultant),Wireless Crane Scale 50T (CS-50W),84238900,INR,2400000,2400000,2026-07-15,Qualified,Ms. Priya Nair,9840556677,priya.nair@ambuja.com,,E-004,Mrs. Subhashini,02/05/2026,2026-05-02T09:00:00.000Z"
        ]
      },
      orders: {
        filename: "measure_di_orders_template.csv",
        // industry (A-6, 24-Nov K-30 review) - same Project Sector /
        // Origin list Leads/Quotations already use, so revenue-by-
        // industry reporting stays consistent across the whole deal
        // chain for a bulk-imported order too.
        // siteOrPlantName/targetCluster/referredBy (₹100 Cr Roadmap) -
        // same reasoning as the Leads template above: live Orders carry
        // these through automatically from their source Quotation/Lead,
        // but a bulk-imported row has no source record for that
        // carry-through to run against, so they're explicit columns here.
        // employeeId/status added (5-Dec demo-data review) - isOrderWon()
        // and getOrderContributions() are the single source of truth every
        // revenue widget (Executive Dashboard's Booked/Vertical-Donut/
        // Team-Leaderboard, AOP rollups, scorecards) reads, and BOTH
        // require these two fields. Without them a bulk-imported order's
        // ₹ value is invisible everywhere except the Orders list itself -
        // not wrong, just silently uncounted, which looks identical to
        // "no revenue" on every chart. A historical backfill row being
        // entered at all means it's a confirmed booking, so status
        // defaults to 'Booked'.
        headers: "orderId,company,customerName,vertical,industry,siteOrPlantName,targetCluster,referredBy,quotationId,leadId,poNumber,poDate,orderValue,gstPercent,advancePercent,employeeId,status,serviceLine",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'industry', collectionName: 'projectSectorMaster' },
          { column: 'gstPercent', values: ['18', '12', '5', '0'] },
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default) - except a row linked to an existing Lead/Quotation/Order: there blank means the same company as that record.' },
          { column: 'status', values: ['Booked', 'Won'] },
          { column: 'serviceLine', values: ['Parts', 'Service'], note: 'Only for vertical "Service and Parts": is this a spare-parts sale or service work? Leave blank for other verticals. (AMC contracts are booked on the AMC Orders page, not here.)' }
        ],
        sampleRows: [
          "ORD-2026-99,Measure DI,JSW Steel Limited,Projects,Steel,Toranagallu Slag Yard,Karnataka - Bellary Cluster,,,,PO-JSW-99812,02/08/2026,1500000,18,30,E-004,Booked,"
        ]
      },
      invoices: {
        filename: "measure_di_invoices_template.csv",
        // invoiceDate added - every time-based report (K-30 Rollup,
        // trailing-12-month revenue, the ₹100 Cr Roadmap Dashboard) reads
        // this field, and a bulk-imported row with it left out doesn't
        // get "today" by default - it gets no date at all, which quietly
        // drops that invoice out of every date-filtered report instead
        // of just mis-dating it.
        headers: "invoiceNumber,company,invoiceType,customerName,customerGstin,vertical,invoiceDate,taxableValue,taxAmount,grandTotal,status,dueDate,orderId",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default) - except a row linked to an existing Lead/Quotation/Order: there blank means the same company as that record.' },
          { column: 'invoiceType', values: ['Tax Invoice', 'Proforma Invoice'] },
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'status', values: ['Pending Senior Approval', 'Approved', 'Issued', 'Cancelled'] }
        ],
        sampleRows: [
          "INV/2026-27/088,Measure DI,Tax Invoice,Tata Steel Limited,20AAACT2702H1ZQ,Projects,31/08/2026,500000,90000,590000,Approved,30/09/2026,"
        ]
      },
      quotations: {
        filename: "measure_di_quotations_template.csv",
        // Header-level fields only - a quotation's line items are a
        // nested list (description/qty/rate/tax per row) that can't be
        // flattened into one CSV row sensibly, so a bulk-imported
        // quotation is created with its commercial header set and its
        // line items are then added by opening it in the app, the same
        // as any quotation that needs a correction.
        // industry (A-6, 24-Nov K-30 review) - same Project Sector /
        // Origin list Leads/Orders already use.
        // siteOrPlantName/targetCluster/referredBy (₹100 Cr Roadmap) -
        // same reasoning as Leads/Orders above.
        // createdDate added - same reasoning as Invoices' invoiceDate
        // above: without it, a bulk-imported Quotation gets no date at
        // all, not "today", which drops it out of every date-filtered
        // report silently.
        headers: "quoteNumber,company,leadId,customerName,contactPerson,email,mobile,address,vertical,industry,siteOrPlantName,targetCluster,referredBy,employeeId,createdDate,validityDays,deliveryLeadTime,advancePercent,overallDiscountPercent,termsAndConditions",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'industry', collectionName: 'projectSectorMaster' },
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default) - except a row linked to an existing Lead/Quotation/Order: there blank means the same company as that record.' }
        ],
        sampleRows: [
          "QT-2026-004,Measure DI,,Sundaram Fasteners Ltd,Mr. S. K. Raman,sk.raman@sfl.co.in,9884512345,\"Plot 14, Ambattur Industrial Estate, Chennai\",Projects,Steel,Ambattur Plant,Tamil Nadu - Chennai Cluster,,E-002,15/08/2026,30,3-4 Weeks from advance PO,50,10,\"1. 50% advance along with Purchase Order. 2. Balance 50% before dispatch.\""
        ]
      },
      dwmActivities: {
        filename: "measure_di_dwm_activity_log_template.csv",
        // accomplishmentStatus added (5-Dec demo-data review) -
        // computeDwmCompliance (the single source of truth behind the
        // Dashboard's Monthly DWM Compliance tile, the Productivity
        // Dashboard, and every DWM-logged-day count) only ever counts a
        // day as compliant when this field is set and isn't 'Pending'.
        // A bulk-imported activity has no live Punch-In flow to set it,
        // so it defaults to blank - which reads identically to "never
        // logged" everywhere that reads it, no matter how many rows you
        // import. Leave blank only for a historical row you genuinely
        // want excluded from compliance counts; otherwise use Done,
        // Partial or Not Done, same as the live DWM page's own dropdown
        // (all three count as "logged" - this tracks whether the status
        // was updated at all, not whether the work succeeded).
        headers: "employeeId,date,activityDescription,category,hoursSpent,linkedKra,linkedAopLine,accomplishmentStatus",
        legendFields: [
          { column: 'category', values: ['Standard KRA Activity', 'Full Day Training', 'Full Day Meeting', 'Client Emergency Call', 'Special Assignment'] },
          { column: 'accomplishmentStatus', values: ['Done', 'Partial', 'Not Done', 'Pending'] }
        ],
        sampleRows: [
          "E-005,04/10/2026,Site inspection at JSW Steel Slag Yard for load cell calibration,Standard KRA Activity,2.0,Territory Revenue Generation,Sales,Done"
        ]
      },
      payments: {
        filename: "measure_di_payments_collections_template.csv",
        headers: "invoiceNumber,customerName,amount,tdsAmount,paymentReason,paymentMode,utrNumber,bankAccount,paymentDate,paymentMilestone,remarks",
        legendFields: [
          { column: 'paymentReason', values: ['Advance', 'Part payment', 'Final payment', 'Final payment after write-off', 'Final payment after goodwill adjustment'] },
          { column: 'paymentMode', values: ['NEFT/RTGS', 'Cheque', 'UPI', 'Wire Transfer', 'Letter of Credit', 'Cash'] }
        ],
        sampleRows: [
          "INV/2026-27/014,Sundaram Fasteners Ltd,500000,5000,Advance,NEFT/RTGS,UTR192837465,HDFC Bank - 50200049283719 (Guindy Branch),04/10/2026,1st Milestone Advance Payment against Purchase Order,TDS challan reference attached"
        ]
      },
      attendance: {
        filename: "measure_di_attendance_backfill_template.csv",
        // Live attendance is only ever created by the Punch In/Out GPS
        // buttons (attendance.html), never by hand - this template is
        // for backfilling historical records only (e.g. from a previous
        // manual register), so GPS location fields are intentionally
        // left out.
        headers: "employeeId,date,punchInTime,punchOutTime,workedHours,status",
        legendFields: [
          { column: 'status', values: ['Punched In', 'Completed'] }
        ],
        sampleRows: [
          "E-004,04/10/2026,2026-10-04T03:45:12.000Z,2026-10-04T13:00:00.000Z,7.5,Completed"
        ]
      },
      kraTargets: {
        filename: "measure_di_kra_targets_template.csv",
        headers: "employeeId,kraName,dailyControl,targetMetric,targetValue,aopLine",
        legendFields: [
          { column: 'aopLine', values: ['Sales', 'Service/Parts', 'Projects'] }
        ],
        sampleRows: [
          "E-004,Territory Revenue Generation,Conduct minimum 3 customer plant visits daily and log quote follow-ups,Revenue (INR),10000000,Sales"
        ]
      },
      // ============ PMS BULK UPLOAD TEMPLATES (24-Nov K-30 review) ============
      // Everything built for the Performance Management System must be
      // bulk-uploadable the same way every other master list already is -
      // not a one-record-at-a-time-only island.
      commitments: {
        filename: "measure_di_commitments_template.csv",
        headers: "employeeId,givenByEmployeeId,commitment,vertical,meetingName,datePromised,status,remarks",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'status', values: ['Pending', 'In Progress', 'Completed'] }
        ],
        sampleRows: [
          "E-004,E-001,Send revised AMC proposal to JSW Steel,Projects,24-Nov K-30 Review,2026-12-05,Pending,Awaiting updated pricing from Ops"
        ]
      },
      monthlyPlans: {
        filename: "measure_di_monthly_plans_template.csv",
        headers: "employeeId,month,planVisits,planEnquiries,planQuotations,planOrders,planValue,actualVisits",
        legendFields: [],
        sampleRows: [
          "E-004,2026-12,20,8,5,2,2500000,0"
        ]
      },
      aopTargets: {
        filename: "measure_di_aop_targets_template.csv",
        // Line-item shape (as shown on the AOP "Top Sheet") - the only
        // one of aopTargets' two record shapes that is genuinely tabular;
        // the Company/Vertical benchmark shape is set/edited on the AOP
        // Configuration page itself, since it carries a nested object
        // (verticalTargets) a flat CSV row can't represent.
        headers: "financialYear,lineItem,vertical,subVertical,annualTarget,ownerEmployeeId,rollupType,splitBasis,notes",
        legendFields: [
          { column: 'vertical', values: ['Sales', 'Service/Parts', 'Projects'] }
        ],
        sampleRows: [
          "2027-28,Territory Revenue - North,Sales,Equipment Sales,20000000,E-004,Leaf target,Even split across quarters,Awaiting Director's FY27-28 benchmark"
        ]
      },
      // Header fields only, same principle as Quotations above - a
      // session's attendee list is ticked per person in the app itself
      // (Training Log's own attendance checklist) after a bulk-imported
      // session lands, rather than flattened into this CSV.
      trainingLog: {
        filename: "measure_di_training_log_template.csv",
        headers: "topic,date,durationHours,category,facilitatorEmployeeId,notes",
        legendFields: [
          { column: 'category', values: ['Product / Technical Knowledge', 'Sales Skills', 'ERP / Process Discipline', 'Compliance / Soft Skills'] }
        ],
        sampleRows: [
          "New CS-50W Crane Scale - Field Commissioning Walkthrough,15/05/2026,1.5,Product / Technical Knowledge,E-003,Covered installation checklist and common calibration errors"
        ]
      },
      clientEquipmentMaster: {
        filename: "measure_di_client_equipment_template.csv",
        headers: "customerName,equipmentModel,serialNumber,location,vertical,commissioningDate,warrantyTier,expiryDate",
        legendFields: [
          { column: 'vertical', collectionName: 'verticalClassificationMaster' },
          { column: 'warrantyTier', values: ['Standard 12-Month OEM', 'Extended 24-Month Premium', 'Replacement Part 6-Month'] }
        ],
        sampleRows: [
          "JSW Steel Limited,Wireless Crane Scale 50T (CS-50W),CS-50T-2026-001,Toranagallu Slag Yard Ballari Karnataka,Projects,2026-09-15,Standard 12-Month OEM,2027-09-14"
        ]
      },
      amcContracts: {
        filename: "measure_di_amc_contracts_template.csv",
        headers: "contractNumber,company,customerName,location,equipmentModel,serialNumbers,contractTier,annualValue,invoicingMilestone,startDate,endDate,financialYear,slaResponse,assignedEngineerId,pmFrequency",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default).' },
          { column: 'contractTier', collectionName: 'amcContractTierMaster' },
          { column: 'invoicingMilestone', collectionName: 'amcInvoicingMilestoneMaster' },
          { column: 'slaResponse', collectionName: 'slaResponseTierMaster' },
          { column: 'pmFrequency', collectionName: 'pmVisitFrequencyMaster' }
        ],
        sampleRows: [
          "AMC-2027-050,Measure DI,JSW Steel Limited,Toranagallu Slag Yard Ballari Karnataka,Wireless Crane Scale 50T (CS-50W),CS-50T-2026-001,Comprehensive,240000,25% Quarterly Advance,2027-04-01,2028-03-31,2027-28,4 Hours Emergency,E-004,Quarterly (4 Visits/Year)"
        ]
      },
      // AMC Quote/Order/Invoice (Focus Point 2) - grandTotal is included
      // explicitly, not left for the app to compute, because bulk import
      // never runs the live save handler's own GST math - an imported row
      // with grandTotal left blank would show literally nothing in these
      // pages' own tables, not a wrong-but-visible number.
      amcQuotations: {
        filename: "measure_di_amc_quotations_template.csv",
        // status included explicitly - a bulk-imported historical quote
        // should show what actually happened to it (Converted to Order,
        // Rejected, etc.), not silently default to blank, which the
        // page's own status filter and colored badge both read directly.
        headers: "company,customerName,plantSite,contractType,duration,pmFrequency,responseSla,sparesDiscount,amount,grandTotal,equipmentCoverage,terms,status,createdDate",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default).' },
          { column: 'contractType', values: ['Comprehensive AMC', 'Non-Comprehensive AMC'] },
          { column: 'status', values: ['Draft', 'Pending Approval', 'Approved', 'Sent to Client', 'Converted to Order', 'Rejected'] }
        ],
        sampleRows: [
          "Measure DI,JSW Steel Limited,Toranagallu Slag Yard Ballari Karnataka,Comprehensive AMC,1 Year,4 Visits (Quarterly PM),Within 4 Hours (Critical Line),15,240000,283200,Wireless Crane Scale 50T (CS-50W),Standard AMC terms apply,Converted to Order,10/04/2026"
        ]
      },
      amcOrders: {
        filename: "measure_di_amc_orders_template.csv",
        // company + employeeId added 2026-12-11: AMC revenue now counts on
        // every revenue page (getRevenueOrders) - credited to employeeId
        // (the salesperson who booked it) and to the company given here.
        headers: "company,customerPo,customerName,plantSite,contractType,startDate,endDate,billingSchedule,amount,grandTotal,equipmentCoverage,status,employeeId",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default).' },
          { column: 'employeeId', note: 'Employee ID of the salesperson who booked this AMC (e.g. E-004) - the AMC revenue is credited to them on My Scorecard, K-30 and Monthly Plan. Leave blank only if unknown.' },
          { column: 'contractType', values: ['Comprehensive AMC', 'Non-Comprehensive AMC'] },
          { column: 'status', values: ['Active', 'Booked', 'Expiring Soon', 'Renewed', 'Completed'] }
        ],
        sampleRows: [
          "Measure DI,PO/JSW/2026/8812,JSW Steel Limited,Toranagallu Slag Yard Ballari Karnataka,Comprehensive AMC,2026-04-01,2027-03-31,Quarterly Advance,240000,283200,Wireless Crane Scale 50T (CS-50W),Active,E-004"
        ]
      },
      amcInvoices: {
        filename: "measure_di_amc_invoices_template.csv",
        headers: "company,customerName,customerGstin,orderRef,invoiceDate,description,taxableAmount,gstAmount,grandTotal,status",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default) - or, with an AMC Order in orderRef, the same company as that order.' },
          { column: 'status', values: ['Approved', 'Paid'] }
        ],
        sampleRows: [
          ",JSW Steel Limited,29AAACJ1011A1Z2,AMC-ORD-2026-001,15/07/2026,Q2 FY26-27 AMC milestone billing,60000,10800,70800,Paid"
        ]
      },
      // Service Tickets (added 2026-12-11) - so older tickets can be
      // backfilled and counted by the "Service Tickets Raised" / "Avg Days
      // to Resolve" scorecards (Executive Dashboard + Roadmap). Dates may
      // be DD/MM/YYYY or YYYY-MM-DD; normalizeBulkServiceTicket() stores
      // them the way the Service Tickets page itself does.
      serviceTickets: {
        filename: "measure_di_service_tickets_template.csv",
        headers: "ticketNumber,company,customerName,equipmentModel,equipmentSerial,vertical,complaintCategory,complaintDescription,severity,warrantyStatus,status,assignedTo,createdDate,resolvedDate,resolutionNotes,rootCause,csatRating",
        legendFields: [
          { column: 'company', collectionName: 'companyMaster', note: 'Measure DI or Aditya Technologies. Leave blank for Measure DI (the default).' },
          { column: 'vertical', values: ['Service/Parts', 'Projects', 'Sales'] },
          { column: 'complaintCategory', collectionName: 'complaintCategoryMaster' },
          { column: 'severity', values: ['Critical', 'High', 'Medium', 'Low'] },
          { column: 'warrantyStatus', values: ['AMC Contract', 'Under Warranty', 'Out of Warranty', 'Paid Call'] },
          { column: 'status', values: ['Open', 'In Progress', 'Resolved', 'Closed'] },
          { column: 'assignedTo', note: 'Employee ID of the service engineer (e.g. E-020).' },
          { column: 'resolvedDate', note: 'Only for Resolved / Closed tickets - the day it was fixed. Used for "Avg Days to Resolve".' },
          { column: 'csatRating', note: 'Customer satisfaction 1 (poor) to 5 (excellent). Leave blank if not taken.' }
        ],
        sampleRows: [
          "TKT-2025-101,Measure DI,Tata Steel Long Products,Weighbridge 60T,EQ-9042,Service/Parts,Load Cell Drift,Reading fluctuates by 150 kg at Gate 2,High,AMC Contract,Resolved,E-020,12/07/2025,15/07/2025,Replaced junction box and recalibrated,Moisture in junction box,5"
        ]
      }
    };

    var tmpl = templates[masterType] || templates.clients;
    var headerCols = tmpl.headers.split(',');
    tmpl.legendGrid = self.buildDropdownLegendGrid(headerCols, tmpl.legendFields || []);
    return tmpl;
  },

  // Recalculates invoice paid amount, TDS, adjustments, write-offs, balance and payment status
  syncInvoicePaymentStatus: function(invoiceNumberOrId) {
    if (!invoiceNumberOrId) return;
    var invoices = this.getCollection('invoices') || [];
    var payments = this.getCollection('payments') || [];
    var arAdjustments = this.getCollection('arAdjustments') || [];

    var targetInv = invoices.find(function(inv) {
      return inv.id === invoiceNumberOrId || inv.invoiceNumber === invoiceNumberOrId;
    });

    if (!targetInv) return;

    var linkedPayments = payments.filter(function(p) {
      return (p.invoiceId === targetInv.id || p.invoiceNumber === targetInv.invoiceNumber) && (p.status === 'Cleared' || p.status === 'Approved');
    });

    var totalPaid = 0;
    var totalTds = 0;
    linkedPayments.forEach(function(p) {
      totalPaid += (Number(p.amount) || 0);
      totalTds += (Number(p.tdsAmount) || 0);
    });

    // Sum approved goodwill discounts and Director-approved bad debt write-offs
    var linkedAdjustments = arAdjustments.filter(function(adj) {
      return (adj.invoiceId === targetInv.id || adj.invoiceNumber === targetInv.invoiceNumber) && (adj.status === 'Approved' || adj.status === 'Approved by Director');
    });

    var totalAdjustments = 0;
    var totalWriteOffs = 0;
    linkedAdjustments.forEach(function(adj) {
      var amt = Number(adj.adjustmentAmount) || 0;
      if (adj.adjustmentType && adj.adjustmentType.indexOf('Write-Off') !== -1) {
        totalWriteOffs += amt;
      } else {
        totalAdjustments += amt;
      }
    });

    targetInv.paidAmount = totalPaid;
    targetInv.tdsDeducted = totalTds;
    targetInv.adjustmentAmount = totalAdjustments;
    targetInv.writeOffAmount = totalWriteOffs;

    var grandTotal = Number(targetInv.grandTotal) || 0;
    var totalSettled = totalPaid + totalTds + totalAdjustments + totalWriteOffs;
    var balanceDue = Math.max(0, grandTotal - totalSettled);
    targetInv.balanceDue = balanceDue;

    if (targetInv.status !== 'Draft' && targetInv.status !== 'Pending Senior Approval' && targetInv.status !== 'Rejected' && targetInv.status !== 'Cancelled') {
      if (balanceDue <= 0.01 && totalSettled > 0) {
        if (totalWriteOffs > 0 && (totalPaid + totalTds + totalAdjustments) < grandTotal) {
          targetInv.status = 'Written Off';
        } else if (totalAdjustments > 0 && (totalPaid + totalTds) < grandTotal) {
          targetInv.status = 'Settled with Adjustment';
        } else {
          targetInv.status = 'Fully Paid';
        }
      } else if (totalPaid > 0 || totalAdjustments > 0) {
        targetInv.status = 'Partially Paid';
      } else {
        // If not paid at all, check if overdue
        if (targetInv.dueDate) {
          var due = parseDateDDMMYYYY(targetInv.dueDate);
          var today = new Date();
          today.setHours(0,0,0,0);
          if (due < today) {
            targetInv.status = 'Overdue';
          } else {
            targetInv.status = targetInv.status === 'Overdue' ? 'Issued' : targetInv.status;
          }
        }
      }
    }

    this.saveRecord('invoices', targetInv);
    return targetInv;
  },

  // Year inside document numbers (FDE Round 3, 2026-12-26): it used to be
  // typed in as "2026", so from 1 Jan 2027 new numbers would still say
  // 2026 (and invoices "2026-27" after 1 Apr 2027 - GST wants one series
  // per financial year). Leads/quotations/receipts/tickets/adjustments use
  // the CALENDAR year (as before); invoices/proforma the FINANCIAL year
  // (April-March). `now` is for tests only.
  docNumberYear: function(now) {
    return String((now || new Date()).getFullYear());
  },
  docNumberFinancialYear: function(now) {
    var d = now || new Date();
    var start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return start + '-' + String(start + 1).slice(-2);
  },

  generateNextAdjustmentNumber: function(isWriteOff) {
    var arAdjustments = this.getCollection('arAdjustments') || [];
    var yr = this.docNumberYear();
    var prefix = isWriteOff ? 'WO-' + yr + '-' : 'ADJ-' + yr + '-';
    var maxNum = 0;
    arAdjustments.forEach(function(adj) {
      var numStr = adj.adjustmentNumber || adj.refNumber || '';
      if (numStr.indexOf(prefix) !== -1) {
        var numPart = parseInt(numStr.replace(prefix, ''), 10);
        if (!isNaN(numPart) && numPart > maxNum) maxNum = numPart;
      }
    });
    return prefix + String(maxNum + 1).padStart(3, '0');
  },

  createArAdjustmentRequest: function(adjData) {
    var arAdjustments = this.getCollection('arAdjustments') || [];
    var isWriteOff = adjData.adjustmentType && adjData.adjustmentType.indexOf('Write-Off') !== -1;
    var refNum = adjData.adjustmentNumber || this.generateNextAdjustmentNumber(isWriteOff);

    var newAdj = {
      id: adjData.id || ('adj_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4)),
      adjustmentNumber: refNum,
      refNumber: refNum,
      adjustmentType: adjData.adjustmentType || (isWriteOff ? 'Bad Debt Write-Off (Unrecoverable AR)' : 'Goodwill Discount / Commercial Adjustment'),
      invoiceId: adjData.invoiceId || '',
      invoiceNumber: adjData.invoiceNumber || '',
      customerName: adjData.customerName || '',
      invoiceGrandTotal: Number(adjData.invoiceGrandTotal) || 0,
      currentBalanceDue: Number(adjData.currentBalanceDue) || 0,
      adjustmentAmount: Number(adjData.adjustmentAmount) || 0,
      reasonCategory: adjData.reasonCategory || (isWriteOff ? 'Long Outstanding Unrecoverable' : 'Goodwill Customer Concession'),
      detailedJustification: adjData.commercialJustification || adjData.detailedJustification || '',
      requestedBy: adjData.requestedBy || 'Staff',
      requestedByEmpId: adjData.requestedByEmpId || '',
      requestedDate: adjData.requestDate || adjData.requestedDate || getFormattedToday(),
      // Every write-off / goodwill request requires all three named
      // authorities to sign off before it counts — no shortcut for any role.
      status: 'Pending Director Approval',
      primaryApproverSignoff: null,
      financeHeadSignoff: null,
      directorSignoff: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    var saved = this.addItem('arAdjustments', newAdj);
    return saved;
  },

  // One of the three required signatures on a write-off/goodwill request.
  // `signoffKey` is one of: 'primaryApproverSignoff', 'financeHeadSignoff', 'directorSignoff'.
  // The adjustment only takes effect (reduces the invoice balance) once all
  // three are present and none rejected.
  signArAdjustment: function(adjId, signoffKey, decision, signerName, signerEmpId, remarks) {
    var validKeys = ['primaryApproverSignoff', 'financeHeadSignoff', 'directorSignoff'];
    if (validKeys.indexOf(signoffKey) === -1) return { success: false, error: 'Invalid signoff type.' };

    var arAdjustments = this.getCollection('arAdjustments') || [];
    var adj = arAdjustments.find(function(it) { return it.id === adjId; });
    if (!adj) return { success: false, error: 'Adjustment record not found.' };

    var isApproved = decision === 'Approved';
    var signoff = {
      decision: isApproved ? 'Approved' : 'Rejected',
      signedBy: signerName || 'Approver',
      signedByEmpId: signerEmpId || '',
      signedAt: getFormattedToday() + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      remarks: remarks || ''
    };

    var updates = {};
    updates[signoffKey] = signoff;

    var afterPrimary = signoffKey === 'primaryApproverSignoff' ? signoff : adj.primaryApproverSignoff;
    var afterFinance = signoffKey === 'financeHeadSignoff' ? signoff : adj.financeHeadSignoff;
    var afterDirector = signoffKey === 'directorSignoff' ? signoff : adj.directorSignoff;

    if (!isApproved) {
      updates.status = 'Rejected';
    } else if (afterPrimary && afterPrimary.decision === 'Approved' &&
               afterFinance && afterFinance.decision === 'Approved' &&
               afterDirector && afterDirector.decision === 'Approved') {
      updates.status = 'Approved';
    } else {
      updates.status = 'Pending Director Approval';
    }

    updates.updatedAt = new Date().toISOString();
    this.updateItem('arAdjustments', adjId, updates);

    if (updates.status === 'Approved' && (adj.invoiceId || adj.invoiceNumber)) {
      this.syncInvoicePaymentStatus(adj.invoiceId || adj.invoiceNumber);
    }

    return { success: true, adjustment: Object.assign({}, adj, updates), status: updates.status };
  },

  getPendingDirectorApprovals: function() {
    var arAdjustments = this.getCollection('arAdjustments') || [];
    return arAdjustments.filter(function(adj) {
      return adj.status === 'Pending Director Approval';
    });
  },

  // ============ SHARED TWO-STAGE APPROVAL (Quotations / Orders / Invoices) ============
  // Stage 1 (Primary Approver, e.g. Sales & Marketing Head): blocking — the
  // team cannot send the quote / confirm the order / raise the invoice until
  // this happens. Stage 2 (Director ratification): tracked for the record,
  // never blocks the team.
  approvePrimaryStage: function(record, approverName, approverEmpId, remarks) {
    record.primaryApprovedBy = approverName;
    record.primaryApprovedByEmpId = approverEmpId || '';
    record.primaryApprovedAt = getFormattedToday() + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    record.primaryApprovalRemarks = remarks || '';
    record.directorRatificationStatus = 'Pending';
    return record;
  },

  ratifyByDirector: function(record, directorName, directorEmpId, remarks) {
    record.directorRatificationStatus = 'Ratified';
    record.directorRatifiedBy = directorName;
    record.directorRatifiedByEmpId = directorEmpId || '';
    record.directorRatifiedAt = getFormattedToday() + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    record.directorRatificationRemarks = remarks || '';
    return record;
  },

  // ============ ORDER REVENUE / CONTRIBUTION HELPERS ============
  // Single source of truth for "is this order a confirmed booking" and
  // "who gets what share of its revenue" — used by the dashboard, AOP
  // targets, individual scorecards and team rollups so they all agree
  // with the Orders page's own numbers. Understands both the current
  // schema (orders.html: status 'Booked', splits[]/percent, poDate) and
  // the older seed/demo schema (status 'Won', contributors[]/contributionPct,
  // orderDate) so real bookings and legacy demo data both count correctly.
  isOrderWon: function(order) {
    return !!order && (order.status === 'Booked' || order.status === 'Won');
  },

  // What each split contributor actually did on the deal — shown next to
  // their percentage (on the Order form and the Orders list) so the split
  // is defensible, not just a bare number. Deliberately NOT unique per
  // row: two people can both be tagged Follow-up, for instance.
  ORDER_CONTRIBUTION_ROLES: ['Lead Generation', 'Follow-up', 'Objection Handling', 'Negotiation', 'Closing', 'Other'],

  getOrderContributions: function(order) {
    if (!order) return [];
    var val = Number(order.orderValue || order.value || order.invoiceValue) || 0;
    var raw = (Array.isArray(order.splits) && order.splits.length > 0) ? order.splits
      : (Array.isArray(order.contributors) && order.contributors.length > 0) ? order.contributors
      : [{ employeeId: order.employeeId, percent: 100 }];

    return raw.map(function(c) {
      var pct = Number(c.percent !== undefined ? c.percent : c.contributionPct) || 0;
      return { employeeId: c.employeeId, percent: pct, role: c.role || '', amount: (val * pct) / 100 };
    });
  },

  // ============ LEAD PIPELINE STAGE MODEL ============
  // Single source of truth for the Lead sales pipeline, so the Leads
  // page, the Dashboard funnel, and every document that auto-advances a
  // Lead (Quotation send, Order booking, Invoice raise) all agree on the
  // same stage names - previously each of those read/wrote a different,
  // mutually-incompatible set of strings (an 8-stage list on the Lead
  // form itself, a different hardcoded 5-stage list on the Dashboard
  // funnel, and a third ad-hoc value written on Quotation send), so the
  // funnel never actually reflected what a real Lead's status was.
  //
  // LEAD_PIPELINE_STAGES is the forward-moving sequence; its array index
  // is used as the stage's "rank" by advanceLeadStage() below. The three
  // LEAD_EXIT_STAGES are outcomes, not pipeline positions - a lead only
  // ever reaches one of them by a person's deliberate choice, never by
  // automatic forward-sync, and once there it's never silently moved
  // again by an automatic sync.
  LEAD_PIPELINE_STAGES: ['Contacted', 'Qualified', 'Quoted', 'Negotiation', 'Order Received', 'Won'],
  LEAD_EXIT_STAGES: ['Trashed', 'Lost', 'Postponed'],
  LEAD_LOST_REASONS: ['Price too high', 'Competitor chosen', 'Budget cut / Project cancelled', 'Not interested / No response', 'Timing not right', 'Other'],

  // Moves a Lead forward to targetStage, automatically, from a real
  // business event (a Quotation actually sent, an Order actually booked,
  // an Invoice actually raised) - never backward, and never overriding a
  // lead a person has already closed out (Trashed/Lost/Postponed), since
  // an automatic sync has no way to know whether that closure is still
  // right. extraFields are merged onto the lead alongside the stage
  // change (e.g. the quote's value, the PO number) in the same write.
  advanceLeadStage: function(leadId, targetStage, extraFields, detailMessage) {
    if (!leadId) return null;
    var leads = this.getCollection('leads') || [];
    var lead = leads.find(function(l) { return l.id === leadId; });
    if (!lead) return null;

    var currentStage = lead.status || lead.stage;
    if (this.LEAD_EXIT_STAGES.indexOf(currentStage) !== -1) return lead;

    var currentRank = this.LEAD_PIPELINE_STAGES.indexOf(currentStage);
    var targetRank = this.LEAD_PIPELINE_STAGES.indexOf(targetStage);
    if (targetRank === -1 || currentRank >= targetRank) return lead;

    var oldLeadState = JSON.parse(JSON.stringify(lead));
    lead.status = targetStage;
    lead.stage = targetStage;
    this._stampLeadStage(lead, null, currentStage);
    if (extraFields) {
      Object.keys(extraFields).forEach(function(k) { lead[k] = extraFields[k]; });
    }
    lead.updatedAt = new Date().toISOString();
    this.saveRecord('leads', lead);

    if (this.logAudit) {
      this.logAudit('Leads', lead.id, 'UPDATE', detailMessage || ('Lead stage automatically advanced to "' + targetStage + '"'), oldLeadState, lead);
    }
    return lead;
  },

  // ============ SHARED CSV TOKENIZER ============
  // RFC 4180-aware - a quoted field can safely contain commas, escaped
  // double-quotes (""), and an embedded line break. Single source of
  // truth for every CSV upload surface in the app (Master Data's own
  // per-tab bulk upload and the global Data Center import), so a bug
  // fixed here never has to be separately re-fixed in a second,
  // independently-written parser - which is exactly how the Data
  // Center's naive line.split(',') parser went unnoticed after Master
  // Data's own parser was already upgraded.
  parseCSVRows: function(text) {
    var rows = [];
    var row = [];
    var field = '';
    var inQuotes = false;
    var i = 0;
    var len = text.length;

    while (i < len) {
      var ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          inQuotes = false;
          i++;
          continue;
        }
        field += ch;
        i++;
        continue;
      }

      if (ch === '"') { inQuotes = true; i++; continue; }
      if (ch === ',') { row.push(field); field = ''; i++; continue; }
      if (ch === '\r') {
        if (text[i + 1] === '\n') { i++; continue; } // let the \n below end the row
        row.push(field); field = ''; rows.push(row); row = []; i++; continue;
      }
      if (ch === '\n') { row.push(field); field = ''; rows.push(row); row = []; i++; continue; }

      field += ch;
      i++;
    }

    // Flush the final field/row - the file may or may not end with a newline.
    if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }

    // Drop fully blank rows (e.g. a trailing newline producing one empty
    // row) and any instructional "# ..." line a downloaded template
    // prepends (an allowed-values legend) - so forgetting to delete it
    // before uploading can't corrupt real data with a bogus row.
    return rows.filter(function(r) {
      if (r.length === 1 && r[0].trim() === '') return false;
      if ((r[0] || '').trim().indexOf('#') === 0) return false;
      return true;
    });
  },

  // Resolves one legend field's current list of allowed values - either
  // a fixed in-app set ({ values: [...] }) or a live Master Data list
  // ({ collectionName, valueField }), read fresh every call so renaming
  // or adding an entry later is reflected the next time a template is
  // downloaded. Never a frozen snapshot.
  resolveLegendFieldValues: function(fl) {
    if (fl.values) return fl.values;
    if (fl.collectionName === 'companyMaster') {
      var vf = fl.valueField || 'name';
      return this.getActiveCompanies().map(function(c) { return c[vf]; }).filter(Boolean);
    }
    if (fl.collectionName) {
      var valueField = fl.valueField || 'name';
      var items = (this.getCollection(fl.collectionName) || []).filter(function(it) { return it.isActive !== false; });
      return items.map(function(it) { return it[valueField]; }).filter(Boolean);
    }
    return [];
  },

  // Builds the allowed-values legend as a grid of CSV rows (each an
  // array matching headers.length, ready to be .join(',')'d) placed
  // directly under the real header row it documents - so in a
  // spreadsheet, each field's list of choices lines up visually under
  // that field's own column instead of being one dense line at the top
  // of the file. "strict" fields (the default: fl.strict !== false) are
  // ones the rest of the app actually matches against exactly - get one
  // on the wrong value and the record silently never shows up anywhere
  // that filters by it. "Flexible" fields (fl.strict: false) are a
  // recommended/usual set shown for consistency, not enforced anywhere.
  // Every row starts with "#" so parseCSVRows drops the whole legend
  // automatically on upload, whether or not it was deleted first.
  buildDropdownLegendGrid: function(headers, fieldLegends) {
    var self = this;
    var colIndex = {};
    headers.forEach(function(h, i) { colIndex[h] = i; });

    var columnValues = {};
    var strictCols = [];
    var flexibleCols = [];
    var notesByCol = {};
    var noteOnly = [];
    var maxLen = 0;

    (fieldLegends || []).forEach(function(fl) {
      if (colIndex[fl.column] === undefined) return;
      // A legend entry with only a note (no list of values, e.g. "type the
      // salesperson's Employee ID") is printed as a plain help line.
      if (!fl.values && !fl.collectionName) {
        if (fl.note) noteOnly.push('# ' + fl.column + ' — ' + fl.note);
        return;
      }
      var names = self.resolveLegendFieldValues(fl);
      if (names.length === 0) return;
      columnValues[fl.column] = names;
      if (fl.note) notesByCol[fl.column] = fl.note;
      maxLen = Math.max(maxLen, names.length);
      if (fl.strict === false) flexibleCols.push(fl.column);
      else strictCols.push(fl.column);
    });

    var columns = Object.keys(columnValues);
    if (columns.length === 0 && noteOnly.length === 0) return [];

    function blankRow() { return headers.map(function() { return ''; }); }

    var rows = [];
    rows.push(blankRow());

    var banner = blankRow();
    banner[0] = '# ===== ALLOWED VALUES ===== pick from the lists below in each column. Every line starting with # is ignored on upload so leave them where they are.';
    rows.push(banner);

    for (var i = 0; i < maxLen; i++) {
      var row = blankRow();
      row[0] = '#';
      columns.forEach(function(col) {
        var vals = columnValues[col];
        if (vals[i] !== undefined) row[colIndex[col]] = vals[i];
      });
      rows.push(row);
    }

    strictCols.forEach(function(col) {
      var row = blankRow();
      row[0] = notesByCol[col]
        ? '# ' + col + ' — ' + notesByCol[col]
        : '# ' + col + ' — one of the values above and nothing else. Capital letters, extra spaces, or a trailing "s" do not matter - it will still match.';
      rows.push(row);
    });

    noteOnly.forEach(function(line) {
      var row = blankRow();
      row[0] = line;
      rows.push(row);
    });

    if (flexibleCols.length > 0) {
      var flexRow = blankRow();
      flexRow[0] = '# ' + flexibleCols.join(' + ') + ' — these are the usual answers. Something else is allowed if none of them fits.';
      rows.push(flexRow);
    }

    var closing = blankRow();
    closing[0] = '# =====';
    rows.push(closing);

    return rows;
  },

  // Fuzzy-matches a typed value against an allowed-values list, tolerant
  // of exactly what the legend promises: capitalization, leading/
  // trailing whitespace, and a stray trailing "s". Returns the allowed
  // list's own correctly-cased value on a match (so "projects "," PROJECT",
  // and "Project" all resolve to the real "Projects"); returns the typed
  // value unchanged if nothing in the list is a close enough match,
  // rather than guessing - an unmatched value should still fail visibly
  // downstream, not get silently forced onto the wrong option.
  normalizeDropdownValue: function(rawValue, allowedValues) {
    if (rawValue === undefined || rawValue === null || rawValue === '') return rawValue;
    if (!allowedValues || allowedValues.length === 0) return rawValue;
    function simplify(s) {
      s = String(s).toLowerCase().trim();
      if (s.length > 1 && s.charAt(s.length - 1) === 's') s = s.slice(0, -1);
      return s;
    }
    var target = simplify(rawValue);
    for (var i = 0; i < allowedValues.length; i++) {
      if (simplify(allowedValues[i]) === target) return allowedValues[i];
    }
    return rawValue;
  },

  // Applies normalizeDropdownValue to every strict field (fl.strict !==
  // false) present on a bulk-uploaded record, mutating it in place.
  // Flexible fields are left exactly as typed - they're a suggestion,
  // not something to coerce.
  normalizeRecordAgainstLegend: function(record, fieldLegends) {
    var self = this;
    (fieldLegends || []).forEach(function(fl) {
      if (fl.strict === false) return;
      if (record[fl.column] === undefined || record[fl.column] === '') return;
      var allowed = self.resolveLegendFieldValues(fl);
      record[fl.column] = self.normalizeDropdownValue(record[fl.column], allowed);
    });
    return record;
  },

  // Maps a raw Firestore collection name (as passed to bulkUploadItems,
  // e.g. 'clientsMaster', 'leads') to its prescribed template key in
  // getPrescribedCsvTemplate - one shared lookup so the Data Center's
  // download (auth-guard.js) and its upload (bulkUploadItems below) can
  // never disagree about which template a collection's rows came from.
  CSV_TEMPLATE_KEY_BY_COLLECTION: {
    clientsMaster: 'clients',
    projectsMaster: 'projects',
    employees: 'employees',
    sparePartsMaster: 'spareParts',
    leads: 'leads',
    orders: 'orders',
    invoices: 'invoices',
    quotations: 'quotations',
    dwmActivities: 'dwmActivities',
    payments: 'payments',
    attendance: 'attendance',
    kraTargets: 'kraTargets',
    commitments: 'commitments',
    monthlyPlans: 'monthlyPlans',
    aopTargets: 'aopTargets',
    clientEquipmentMaster: 'clientEquipmentMaster',
    amcContracts: 'amcContracts',
    trainingLog: 'trainingLog',
    amcQuotations: 'amcQuotations',
    amcOrders: 'amcOrders',
    amcInvoices: 'amcInvoices',
    serviceTickets: 'serviceTickets'
  },

  getOrderDate: function(order) {
    if (!order) return '';
    return order.poDate || order.orderDate || order.createdDate || '';
  },

  // ============ REVENUE ORDERS = normal Orders + AMC Orders (2026-12-11) ============
  // Owner decision 2026-12-11: AMC revenue counts EVERYWHERE revenue is
  // added up (Executive Dashboard, AOP page, K-30 Rollup, My Scorecard,
  // Monthly Plan actuals, last-year company share, Roadmap dashboard).
  // AMC Orders live in their own collection (amc-orders.html) with a
  // different shape, so they are turned into order-shaped "revenue lines"
  // here - vertical 'Service and Parts', serviceLine 'AMC', dated by the
  // AMC start date, value = AMC amount before GST - and every revenue
  // page reads getRevenueOrders() instead of getCollection('orders').
  // Never use this list to EDIT orders: the AMC lines are copies.
  AMC_ORDER_NON_REVENUE_STATUSES: ['Cancelled', 'Rejected', 'Draft'],

  _resolveAmcOrderEmployeeId: function(amcOrder, employees) {
    if (amcOrder.employeeId) return amcOrder.employeeId;
    var name = String(amcOrder.bookedBy || '').trim().toLowerCase();
    if (!name) return '';
    var match = (employees || []).find(function(e) { return String(e.fullName || '').trim().toLowerCase() === name; });
    return match ? match.employeeId : '';
  },

  amcOrderToRevenueOrder: function(amcOrder, employees) {
    if (!amcOrder) return null;
    var isRevenue = this.AMC_ORDER_NON_REVENUE_STATUSES.indexOf(amcOrder.status) === -1;
    var employeeId = this._resolveAmcOrderEmployeeId(amcOrder, employees || this.getCollection('employees') || []);
    return {
      id: amcOrder.id,
      orderId: amcOrder.orderNumber || amcOrder.id,
      poNumber: amcOrder.customerPo || amcOrder.orderNumber || amcOrder.id,
      customerName: amcOrder.customerName || '',
      companyId: amcOrder.companyId,
      vertical: 'Service and Parts',
      serviceLine: 'AMC',
      isAmcOrder: true,
      status: isRevenue ? 'Booked' : 'Cancelled',
      poDate: amcOrder.startDate || amcOrder.createdDate || '',
      orderValue: Number(amcOrder.amount) || 0,
      employeeId: employeeId,
      splits: employeeId ? [{ employeeId: employeeId, percent: 100 }] : []
    };
  },

  getRevenueOrders: function() {
    var self = this;
    var orders = this.getCollection('orders') || [];
    var employees = this.getCollection('employees') || [];
    var amcLines = (this.getCollection('amcOrders') || []).map(function(a) { return self.amcOrderToRevenueOrder(a, employees); }).filter(Boolean);
    return orders.concat(amcLines);
  },

  // ============ REVENUE = BOOKED ORDERS (owner decision 2026-12-30) ============
  // Revenue is recognised when the client's confirmed order is entered,
  // NOT when the invoice is raised (products are customised; invoicing can
  // be months later, the price does not change). Rules:
  //  - month = the order's PO date (getOrderDate),
  //  - value = order value BEFORE GST (orderValue),
  //  - only status Booked/Won (isOrderWon) - a cancelled order drops out of
  //    every period, past months included, automatically.
  // Every "revenue" number in the app must come from these two helpers
  // (or getRevenueOrders + isOrderWon). Invoices are still used for
  // collections / overdue / receivables / GST - those are not "revenue".
  getBookedRevenueOrders: function(companyId) {
    var self = this;
    var list = this.getRevenueOrders();
    if (companyId) list = this.filterRecordsByCompany(list, companyId);
    return list.filter(function(o) { return self.isOrderWon(o); });
  },
  getOrderRevenueValue: function(order) {
    if (!order) return 0;
    return Number(order.orderValue || order.value) || 0;
  },

  // Which Service & Spares revenue line an order belongs to: 'AMC' (an
  // AMC Order), 'Parts' or 'Service' (picked on the Order form / the
  // Orders bulk template's serviceLine column), 'Unmarked' (a Service and
  // Parts order saved before that choice existed), or null when the
  // order isn't Service & Spares at all.
  SERVICE_LINES: ['Parts', 'Service'],
  getServiceLine: function(order) {
    if (!order) return null;
    if (order.isAmcOrder) return 'AMC';
    if (!/service|parts|spare/i.test(order.vertical || '')) return null;
    var raw = String(order.serviceLine || '').trim();
    if (/^amc/i.test(raw)) return 'AMC';
    if (/^(part|spare)/i.test(raw)) return 'Parts';
    if (/^serv/i.test(raw)) return 'Service';
    return 'Unmarked';
  },

  // ============ SCORECARD METRICS shared by the Executive Dashboard and the
  // ₹100 Cr Roadmap 14-Point dashboard (2026-12-11) ============
  // Each takes an inPeriod(dateString) test from the calling page, so each
  // page keeps its own period rules, but the counting itself is written
  // once and the two dashboards can never disagree.
  _parseAnyDate: function(dateStr) {
    if (!dateStr) return null;
    var s = String(dateStr);
    var d = s.indexOf('/') !== -1 && typeof parseDateDDMMYYYY === 'function' ? parseDateDDMMYYYY(s) : new Date(s);
    return (d && !isNaN(d.getTime())) ? d : null;
  },

  LEAD_WON_STAGES: ['Won', 'Order Received'],

  // Stage dates on a lead (since 2026-12-19, owner's funnel request):
  // stageEnteredFor = the stage the dates below belong to, stageEnteredAt
  // = when it got there, stageDates = {stageName: 'YYYY-MM-DD'} first
  // entry, wonDate, lostAtStage = the stage it was in when marked Lost.
  // Only FUTURE changes are dated - an old lead saved for the first time
  // just gets the marker, with no made-up date. knownPrevStage is for
  // callers that changed the lead object in place (advanceLeadStage, mark
  // lost) - the "old" record there is the same object, so it can't tell.
  _stampLeadStage: function(rec, oldRec, knownPrevStage) {
    if (!rec || typeof rec !== 'object') return rec;
    var view = Object.assign({}, oldRec || {}, rec);
    var stage = view.status || view.stage;
    if (!stage || view.stageEnteredFor === stage) return rec;
    var prev = knownPrevStage || view.stageEnteredFor || null;
    var changed = !!knownPrevStage || !oldRec || !!view.stageEnteredFor;
    if (!changed && oldRec !== rec) {
      var oldStage = oldRec.status || oldRec.stage;
      if (oldStage && oldStage !== stage) { changed = true; prev = oldStage; }
    }
    rec.stageEnteredFor = stage;
    if (!changed) return rec; // old lead, first save: date unknown
    var now = new Date();
    var pad = function(n) { return (n < 10 ? '0' : '') + n; };
    var day = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    rec.stageEnteredAt = now.toISOString();
    var dates = Object.assign({}, view.stageDates || {});
    if (!dates[stage]) dates[stage] = day;
    rec.stageDates = dates;
    if (stage === 'Won' && !view.wonDate) rec.wonDate = day;
    if (stage === 'Lost' && !view.lostAtStage && prev && this.LEAD_PIPELINE_STAGES.indexOf(prev) !== -1) {
      rec.lostAtStage = prev;
    }
    return rec;
  },

  // ONE place for every Sales Funnel number on the Executive Dashboard
  // (owner 2026-12-19: the two old funnels disagreed and confused).
  // Owner rule (2026-12-11): "Order Received" = Won, so the OPEN pipeline
  // is Contacted..Negotiation only; Order Received + Won are "booked".
  // opts: { orders, quotations, today (Date), stuckDays (default 90) }.
  getSalesFunnelMetrics: function(leads, opts) {
    var self = this;
    opts = opts || {};
    var stages = this.LEAD_PIPELINE_STAGES;
    var openStages = ['Contacted', 'Qualified', 'Quoted', 'Negotiation'];
    var weights = { 'Contacted': 0.10, 'Qualified': 0.30, 'Quoted': 0.50, 'Negotiation': 0.80 };
    var today = opts.today || new Date();
    var stuckDays = opts.stuckDays || 90;
    var DAY = 86400000;
    var valueOf = function(l) {
      var v = parseFloat(l.estimatedValue || l.expectedValue || l.dealValue || 0);
      return isNaN(v) ? 0 : v;
    };
    var daysSince = function(d) { return d ? Math.max(0, Math.floor((today - d) / DAY)) : null; };
    var createdOf = function(l) { return self._parseAnyDate(l.createdDate || l.createdAt || l.date); };

    // Earliest order date per lead (order.leadId, else its quotation's lead)
    var quoteLead = {};
    (opts.quotations || []).forEach(function(q) { if (q && q.id && q.leadId) quoteLead[q.id] = q.leadId; });
    var firstOrderByLead = {};
    (opts.orders || []).forEach(function(o) {
      if (!o || o.isAmcOrder) return;
      var lid = o.leadId || (o.quotationId && quoteLead[o.quotationId]);
      var d = self._parseAnyDate(o.orderDate || o.createdAt);
      if (!lid || !d) return;
      if (!firstOrderByLead[lid] || d < firstOrderByLead[lid]) firstOrderByLead[lid] = d;
    });

    var res = {
      stages: stages.slice(),
      openStages: openStages.slice(),
      stageLeads: stages.map(function() { return []; }),
      open: { stages: [], count: 0, value: 0, avgDealSize: 0, avgAgeDays: null,
              stuckDays: stuckDays, stuck: { count: 0, value: 0, leads: [] },
              weightedForecast: 0, forecastByStage: [] },
      booked: { count: 0, value: 0, orderReceived: { count: 0, value: 0 }, won: { count: 0, value: 0 }, leads: [] },
      lost: { count: 0, value: 0, stageKnown: 0, stageUnknown: 0, leads: [] },
      postponed: { count: 0, value: 0 },
      trashed: { count: 0 },
      cohort: null
    };

    var ageSum = 0, ageN = 0;
    var stageAgeSum = openStages.map(function() { return 0; });
    var stageAgeN = openStages.map(function() { return 0; });
    var openCounts = openStages.map(function() { return 0; });
    var openValues = openStages.map(function() { return 0; });
    var reached = stages.map(function() { return 0; });
    var cohortTotal = 0, cycleSum = 0, cycleN = 0;

    (leads || []).forEach(function(l) {
      if (!l) return;
      var st = l.status || l.stage || 'Contacted';
      var val = valueOf(l);
      if (st === 'Trashed') { res.trashed.count++; return; }
      if (st === 'Postponed') { res.postponed.count++; res.postponed.value += val; return; }
      cohortTotal++;
      var created = createdOf(l);

      if (st === 'Lost') {
        res.lost.count++; res.lost.value += val; res.lost.leads.push(l);
        var li = l.lostAtStage ? stages.indexOf(l.lostAtStage) : -1;
        if (li >= 0) res.lost.stageKnown++; else { res.lost.stageUnknown++; li = 0; }
        for (var a = 0; a <= li; a++) reached[a]++;
        return;
      }
      var idx = stages.indexOf(st);
      if (idx === -1) idx = 0;
      for (var b = 0; b <= idx; b++) reached[b]++;
      res.stageLeads[idx].push(l);

      if (self.LEAD_WON_STAGES.indexOf(st) !== -1) {
        res.booked.count++; res.booked.value += val; res.booked.leads.push(l);
        var key = st === 'Won' ? 'won' : 'orderReceived';
        res.booked[key].count++; res.booked[key].value += val;
        var sd = l.stageDates || {};
        var bookedOn = firstOrderByLead[l.id] || self._parseAnyDate(sd['Order Received'] || sd['Won'] || l.wonDate);
        if (created && bookedOn && bookedOn >= created) {
          cycleSum += Math.floor((bookedOn - created) / DAY); cycleN++;
        }
        return;
      }

      // Open deal
      var oi = openStages.indexOf(st);
      if (oi === -1) oi = 0;
      openCounts[oi]++; openValues[oi] += val;
      res.open.count++; res.open.value += val;
      res.open.weightedForecast += val * (weights[openStages[oi]] || 0);
      var age = daysSince(created);
      if (age !== null) { ageSum += age; ageN++; }
      var entered = (l.stageEnteredFor === st && l.stageEnteredAt) ? self._parseAnyDate(l.stageEnteredAt) : null;
      var inStage = entered ? daysSince(entered) : age; // unknown entry date -> since created
      if (inStage !== null) { stageAgeSum[oi] += inStage; stageAgeN[oi]++; }
      if (inStage !== null && inStage > stuckDays) {
        res.open.stuck.count++; res.open.stuck.value += val; res.open.stuck.leads.push(l);
      }
    });

    res.open.stages = openStages.map(function(name, i) {
      return {
        name: name, count: openCounts[i], value: openValues[i],
        avgDaysInStage: stageAgeN[i] ? Math.round(stageAgeSum[i] / stageAgeN[i]) : null,
        weight: weights[name], weighted: openValues[i] * weights[name]
      };
    });
    res.open.forecastByStage = res.open.stages.map(function(s) { return { name: s.name, value: s.value, weight: s.weight, weighted: s.weighted }; });
    res.open.avgDealSize = res.open.count ? res.open.value / res.open.count : 0;
    res.open.avgAgeDays = ageN ? Math.round(ageSum / ageN) : null;

    var steps = [];
    for (var s = 0; s < stages.length - 1; s++) {
      var from = reached[s], to = reached[s + 1];
      steps.push({ from: stages[s], to: stages[s + 1],
        conv: from ? (to / from) * 100 : null, drop: from ? ((from - to) / from) * 100 : null,
        lostHere: from - to });
    }
    var bottleneck = -1, worst = -1;
    steps.forEach(function(st, i) {
      if (st.to === 'Won') return; // Order Received -> Won is not a drop (both booked)
      if (st.drop !== null && reached[i] >= 3 && st.drop > worst) { worst = st.drop; bottleneck = i; }
    });
    var closed = res.booked.count + res.lost.count;
    res.cohort = {
      total: cohortTotal,
      reached: reached,
      steps: steps,
      bottleneckStep: bottleneck,
      overallConv: cohortTotal ? (res.booked.count / cohortTotal) * 100 : null,
      winRate: closed ? (res.booked.count / closed) * 100 : null,
      lossRate: closed ? (res.lost.count / closed) * 100 : null,
      avgSalesCycle: cycleN ? Math.round(cycleSum / cycleN) : null,
      salesCycleBasedOn: cycleN
    };
    return res;
  },

  getLeadOutcome: function(lead) {
    var st = (lead && (lead.stage || lead.status)) || '';
    if (this.LEAD_WON_STAGES.indexOf(st) !== -1) return 'Won';
    if (st === 'Lost') return 'Lost';
    if (st === 'Trashed') return 'Trashed';
    return 'Open';
  },

  // Logged follow-ups on the Lead itself plus on every Quotation raised
  // from it - once a lead is quoted, the chasing is logged on the quote.
  getLeadFollowUpCount: function(lead, quotations) {
    if (!lead) return 0;
    var n = (lead.followUpHistory || []).length;
    (quotations || []).forEach(function(q) {
      if (q && q.leadId && q.leadId === lead.id) n += (q.followUpHistory || []).length;
    });
    return n;
  },

  // Leads created in the period: counts by outcome, win rate (won ÷
  // (won + lost)), and average logged follow-ups for won and lost leads.
  // Leads with ZERO logged follow-ups are left out of the averages (owner
  // decision 2026-12-11) - their chasing was never recorded in the app,
  // so counting them as 0 would only drag the average down - and the
  // "based on" counts are returned so the card can say so.
  // ONE reading of "when was this lead created" (2026-12-25): the Executive
  // Dashboard's "Number of Leads" card said 206 while the Sales Funnel on
  // the same page said 448 - the funnel used getFinancialYear(), which
  // quietly treats a blank/unreadable date as the CURRENT FY, the card
  // dropped such leads. Now every lead count reads the date here: real
  // dates in any common format (DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, ISO,
  // "15 Jun 2025", Firestore Timestamp, Date); anything else = null =
  // "no date", which is NEVER placed in a period (never invent dates for
  // old leads) - pages show those leads as "no created date" to fix.
  getLeadCreatedDate: function(lead) {
    if (!lead) return null;
    var cands = [lead.createdDate, lead.createdAt, lead.date];
    for (var i = 0; i < cands.length; i++) {
      var d = this._parseFlexibleDate(cands[i]);
      if (d) return d;
    }
    return null;
  },
  _parseFlexibleDate: function(v) {
    if (v === null || v === undefined || v === '') return null;
    var d = null;
    if (v instanceof Date) d = new Date(v.getTime());
    else if (typeof v === 'object') {
      if (typeof v.toDate === 'function') { try { d = v.toDate(); } catch (e) { d = null; } }
      else if (typeof v.seconds === 'number') d = new Date(v.seconds * 1000);
      else if (typeof v._seconds === 'number') d = new Date(v._seconds * 1000);
    } else if (typeof v === 'number') {
      d = v > 100000000000 ? new Date(v) : null; // milliseconds only
    } else {
      var s = String(v).trim();
      if (!s) return null;
      var m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/.exec(s);
      var iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
      if (m) {
        var yr = parseInt(m[3], 10); if (yr < 100) yr += 2000;
        d = new Date(yr, parseInt(m[2], 10) - 1, parseInt(m[1], 10));
        if (d.getMonth() !== parseInt(m[2], 10) - 1) d = null; // 31/02 etc.
      } else if (iso && s.length <= 10) {
        d = new Date(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10));
      } else {
        d = new Date(s);
      }
    }
    if (!d || isNaN(d.getTime())) return null;
    var y = d.getFullYear();
    if (y < 2000 || y > 2100) return null;
    return d;
  },
  // 'YYYY-MM-DD' of the lead's created date, or '' when it has none -
  // the form every page's inPeriod(dateStr) test already reads correctly.
  getLeadDateKey: function(lead) {
    var d = this.getLeadCreatedDate(lead);
    if (!d) return '';
    var p = function(n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  },

  // ============ FIX MISSING LEAD DATES (owner request 2026-12-25) ============
  // ~100 live leads have no readable created date, so no period counts
  // them. Owner: they came in between 1 Apr 2026 and 31 Oct 2026; give
  // each the EARLIEST REAL TRACE it has inside that window (first logged
  // follow-up, stage dates, first linked quotation, last edit), else the
  // fallback 1 Apr 2026. The date is an ESTIMATE and is marked so on the
  // lead (createdDateEstimated + createdDateEstimateSource) - never shown
  // as a real date. Preview first (buildLeadDateFixPlan), then
  // applyLeadDateFixPlan saves ONLY those fields via updateItem/saveRecord.
  LEAD_DATE_FIX_WINDOW: { from: '2026-04-01', to: '2026-10-31', fallback: '2026-04-01' },
  getUndatedLeads: function() {
    var self = this;
    return (this.getCollection('leads') || []).filter(function(l) { return l && !self.getLeadCreatedDate(l); });
  },
  proposeLeadCreatedDate: function(lead, quotations, win) {
    var self = this;
    win = win || this.LEAD_DATE_FIX_WINDOW;
    var from = this._parseFlexibleDate(win.from), to = this._parseFlexibleDate(win.to);
    to = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59);
    var traces = [];
    function add(v, label) {
      var d = self._parseFlexibleDate(v);
      if (d && d >= from && d <= to) traces.push({ d: d, label: label });
    }
    (lead.followUpHistory || []).forEach(function(f) { add(f && (f.loggedAt || f.timestamp || f.date), 'first follow-up'); });
    var sd = lead.stageDates || {};
    Object.keys(sd).forEach(function(k) { add(sd[k], 'stage "' + k + '" date'); });
    add(lead.stageEnteredAt, 'stage date');
    add(lead.wonDate, 'won date');
    (quotations || []).forEach(function(q) {
      if (q && q.leadId && (q.leadId === lead.id || q.leadId === lead.leadNumber)) add(q.createdDate || q.createdAt, 'first quotation ' + (q.quoteNumber || ''));
    });
    add(lead.updatedAt, 'last edit');
    traces.sort(function(a, b) { return a.d - b.d; });
    if (traces.length) return { date: traces[0].d, source: traces[0].label.trim() };
    return { date: this._parseFlexibleDate(win.fallback), source: 'no trace - fallback date' };
  },
  buildLeadDateFixPlan: function(win) {
    var self = this;
    var quotations = this.getCollection('quotations') || [];
    var p = function(n) { return (n < 10 ? '0' : '') + n; };
    return this.getUndatedLeads().map(function(l) {
      var prop = self.proposeLeadCreatedDate(l, quotations, win);
      var d = prop.date;
      return { id: l.id, leadNumber: l.leadNumber || l.id, customerName: l.customerName || '',
        oldValue: l.createdDate === undefined ? '' : l.createdDate,
        newDate: p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear(), source: prop.source };
    });
  },
  applyLeadDateFixPlan: function(rows) {
    var self = this;
    var done = [];
    (rows || []).forEach(function(r) {
      var lead = (self.getCollection('leads') || []).find(function(l) { return l.id === r.id; });
      if (!lead || self.getLeadCreatedDate(lead)) return; // dated meanwhile - leave it
      self.updateItem('leads', r.id, {
        createdDate: r.newDate,
        createdDateEstimated: true,
        createdDateEstimateSource: r.source + ' (estimated ' + getFormattedToday() + ', owner rule: 1 Apr - 31 Oct 2026)'
      });
      done.push(r.leadNumber + ' -> ' + r.newDate);
    });
    if (this.logAudit && done.length) {
      try {
        this.logAudit('Leads', done.length + ' leads', 'Created Date Estimated',
          'Missing created dates filled with ESTIMATED dates (earliest real trace between 1 Apr and 31 Oct 2026, else 01/04/2026): ' + done.join(', '), null, null);
      } catch (e) { /* audit is best-effort */ }
    }
    return { fixed: done.length };
  },

  getLeadScorecardMetrics: function(leads, quotations, inPeriod) {
    var self = this;
    var res = { total: 0, open: 0, won: 0, lost: 0, trashed: 0, winRate: null,
      avgFollowUpsWon: null, avgFollowUpsLost: null, wonWithFollowUps: 0, lostWithFollowUps: 0 };
    var wonSum = 0, lostSum = 0;
    (leads || []).forEach(function(l) {
      if (!l) return;
      if (inPeriod) {
        var key = self.getLeadDateKey(l);
        if (!key || !inPeriod(key)) return;
      }
      res.total++;
      var outcome = self.getLeadOutcome(l);
      if (outcome === 'Won') res.won++;
      else if (outcome === 'Lost') res.lost++;
      else if (outcome === 'Trashed') res.trashed++;
      else res.open++;
      if (outcome === 'Won' || outcome === 'Lost') {
        var n = self.getLeadFollowUpCount(l, quotations);
        if (n > 0) {
          if (outcome === 'Won') { wonSum += n; res.wonWithFollowUps++; } else { lostSum += n; res.lostWithFollowUps++; }
        }
      }
    });
    if (res.won + res.lost > 0) res.winRate = (res.won / (res.won + res.lost)) * 100;
    if (res.wonWithFollowUps > 0) res.avgFollowUpsWon = wonSum / res.wonWithFollowUps;
    if (res.lostWithFollowUps > 0) res.avgFollowUpsLost = lostSum / res.lostWithFollowUps;
    return res;
  },

  isServiceTicketResolved: function(t) {
    return !!t && (t.status === 'Resolved' || t.status === 'Closed');
  },

  // Tickets raised in the period (+ how many of those are still open),
  // average days from raised to resolved for tickets RESOLVED in the
  // period, and the age today of the oldest ticket still open (so a stuck
  // ticket shows up before anyone closes it). asOf defaults to now.
  getServiceTicketScorecardMetrics: function(tickets, inPeriod, asOf) {
    var self = this;
    var now = asOf || new Date();
    var res = { raised: 0, raisedStillOpen: 0, resolvedCount: 0, avgDaysToResolve: null, openNow: 0, oldestOpenDays: null };
    var daysSum = 0;
    (tickets || []).forEach(function(t) {
      if (!t) return;
      var created = self._parseAnyDate(t.createdDate || t.createdAt);
      var resolved = self.isServiceTicketResolved(t);
      if (!inPeriod || inPeriod(t.createdDate || t.createdAt)) {
        res.raised++;
        if (!resolved) res.raisedStillOpen++;
      }
      if (resolved) {
        var resolvedOn = self._parseAnyDate(t.resolvedDate);
        if (created && resolvedOn && (!inPeriod || inPeriod(t.resolvedDate))) {
          daysSum += Math.max(0, Math.round((resolvedOn - created) / 86400000));
          res.resolvedCount++;
        }
      } else {
        res.openNow++;
        if (created) {
          var age = Math.max(0, Math.floor((now - created) / 86400000));
          if (res.oldestOpenDays === null || age > res.oldestOpenDays) res.oldestOpenDays = age;
        }
      }
    });
    if (res.resolvedCount > 0) res.avgDaysToResolve = daysSum / res.resolvedCount;
    return res;
  },

  // Service & Spares revenue split into Parts / Service / AMC (+ orders
  // not yet marked Parts or Service) for won revenue orders in the
  // period. Pass getRevenueOrders() (already company-filtered).
  getServiceRevenueSplit: function(revenueOrders, inPeriod) {
    var self = this;
    var res = { Parts: 0, Service: 0, AMC: 0, Unmarked: 0, unmarkedCount: 0, total: 0 };
    (revenueOrders || []).forEach(function(o) {
      if (!self.isOrderWon(o)) return;
      var line = self.getServiceLine(o);
      if (!line) return;
      if (inPeriod && !inPeriod(self.getOrderDate(o))) return;
      var val = Number(o.orderValue) || 0;
      res[line] += val;
      res.total += val;
      if (line === 'Unmarked') res.unmarkedCount++;
    });
    return res;
  },

  // ============ MORNING BRIEFING (owner 2026-12-23) ============
  // One calculation for the Morning Briefing page (briefing.html) - and
  // for any later daily email / AI helper - so the briefing can never
  // disagree with the Executive Dashboard, Invoices or Service pages. It
  // only READS: nothing here saves or changes a record.
  // opts: { companyId ('All' | id), today (Date, default now) }.
  // Returns { overview, sales, service } - see briefing.js for display.
  BRIEFING_OVERDUE_EXCLUDED: ['Draft', 'Pending Senior Approval', 'Fully Paid', 'Cancelled', 'Rejected', 'Converted to Tax Invoice'],

  _isoDay: function(d) {
    var pad = function(n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  },

  // Balance still to be paid on an invoice: the saved balanceDue when it
  // is a real number, else grand total less paid, TDS and adjustments.
  getInvoiceBalance: function(inv) {
    if (!inv) return 0;
    if (inv.balanceDue !== undefined && inv.balanceDue !== null && inv.balanceDue !== '' && isFinite(Number(inv.balanceDue))) {
      return Math.max(0, Number(inv.balanceDue));
    }
    var grand = Number(inv.grandTotal) || 0;
    var less = (Number(inv.paidAmount) || 0) + (Number(inv.tdsDeducted) || 0) +
      (Number(inv.adjustmentAmount) || 0) + (Number(inv.writeOffAmount) || 0);
    return Math.max(0, grand - less);
  },

  // Same rule as the Invoices page's "Overdue": issued (not draft/pending/
  // paid/cancelled), due date passed, more than Rs.1 still to pay.
  getOverdueInvoices: function(invoices, today) {
    var self = this;
    var t = new Date(today || new Date()); t.setHours(0, 0, 0, 0);
    var res = [];
    (invoices || []).forEach(function(inv) {
      if (!inv || self.BRIEFING_OVERDUE_EXCLUDED.indexOf(inv.status) !== -1 || !inv.dueDate) return;
      var due = self._parseAnyDate(inv.dueDate);
      if (!due) return;
      due.setHours(0, 0, 0, 0);
      var bal = self.getInvoiceBalance(inv);
      if (due < t && bal > 1) {
        res.push({ id: inv.id, ref: inv.invoiceNumber || inv.id, customerName: inv.customerName || 'Unknown Customer',
          companyId: inv.companyId, balance: bal, dueDate: inv.dueDate,
          daysOverdue: Math.floor((t - due) / 86400000), employeeId: inv.employeeId || '' });
      }
    });
    return res.sort(function(a, b) { return b.daysOverdue - a.daysOverdue; });
  },

  // Office start time for "late" on the briefing (owner 2026-12-23: 9:30).
  BRIEFING_OFFICE_START: '09:30',

  getMorningBriefing: function(opts) {
    var self = this;
    opts = opts || {};
    var companyId = opts.companyId || 'All';
    var now = opts.today ? new Date(opts.today) : new Date();
    var today = new Date(now); today.setHours(0, 0, 0, 0);
    var todayISO = this._isoDay(today);
    var DAY = 86400000;
    var byCompany = function(list) { return self.filterRecordsByCompany(list || [], companyId); };
    var dayOf = function(v) {
      var d = self._parseAnyDate(v);
      if (!d) return null;
      d = new Date(d); d.setHours(0, 0, 0, 0);
      return d;
    };
    var dmy = function(d) {
      var pad = function(n) { return (n < 10 ? '0' : '') + n; };
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
    };

    var allEmployees = this.getCollection('employees') || [];
    var empName = function(id, fallback) {
      if (!id) return fallback || 'Not assigned';
      var e = allEmployees.find(function(x) { return x.employeeId === id; });
      return (e && e.fullName) || fallback || id;
    };

    // "Since the last working day" (team works Mon-Sat): yesterday, or
    // Saturday + Sunday on a Monday. lastWorkDay = the day before today
    // that isn't a Sunday.
    var sinceDays = today.getDay() === 1 ? 2 : 1;
    var sinceStart = new Date(today.getTime() - sinceDays * DAY);
    var inSince = function(v) { var d = dayOf(v); return !!d && d >= sinceStart && d < today; };
    var lastWorkDay = new Date(today.getTime() - DAY);
    if (lastWorkDay.getDay() === 0) lastWorkDay = new Date(lastWorkDay.getTime() - DAY);
    var sinceLabel = sinceDays === 2 ? 'Saturday + Sunday' : 'Yesterday';

    var monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    var lastMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    var lastMonthSameDay = new Date(today.getFullYear(), today.getMonth() - 1, Math.min(today.getDate(), new Date(today.getFullYear(), today.getMonth(), 0).getDate()));
    var fy = typeof getFinancialYear === 'function' ? getFinancialYear(todayISO) : null;
    var fyStartYear = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
    var fyStart = new Date(fyStartYear, 3, 1);
    var fyEnd = new Date(fyStartYear + 1, 3, 1);

    var leads = byCompany(this.getCollection('leads'));
    var quotations = byCompany(this.getCollection('quotations'));
    var orders = byCompany(this.getCollection('orders'));
    var revenueOrders = byCompany(this.getRevenueOrders());
    var invoices = byCompany(this.getCollection('invoices'));
    var leadValue = function(l) { return parseFloat(l.estimatedValue || l.expectedValue || l.dealValue || 0) || 0; };

    // ================= 1. ATTENDANCE (today) =================
    var employees = byCompany(allEmployees).filter(function(e) { return e && e.employeeId && e.isActive !== false; });
    var attendance = this.getCollection('attendance') || [];
    var todayDmy = dmy(today), lastDmy = dmy(lastWorkDay);
    var startParts = String(this.BRIEFING_OFFICE_START).split(':');
    var lateAfter = new Date(today); lateAfter.setHours(parseInt(startParts[0], 10) || 9, parseInt(startParts[1], 10) || 30, 59, 999);
    var att = { isSunday: today.getDay() === 0, officeStart: this.BRIEFING_OFFICE_START, total: employees.length,
      present: [], late: [], onLeave: [], notIn: [], missedPunchOut: [], dwmMissing: [], lastWorkDayLabel: lastDmy };
    var dwm = this.getCollection('dwmActivities') || [];
    employees.forEach(function(e) {
      var name = e.fullName || e.employeeId;
      var rec = attendance.find(function(a) { return a.employeeId === e.employeeId && a.date === todayDmy; });
      if (rec && (rec.status === 'Leave' || rec.status === 'Half-Day')) att.onLeave.push({ name: name, kind: rec.status });
      else if (rec && rec.punchInTime) {
        var pin = new Date(rec.punchInTime);
        var row = { name: name, time: isNaN(pin) ? '' : pin.toTimeString().slice(0, 5) };
        att.present.push(row);
        if (!isNaN(pin) && pin > lateAfter) att.late.push(row);
      } else att.notIn.push({ name: name });

      var prev = attendance.find(function(a) { return a.employeeId === e.employeeId && a.date === lastDmy; });
      if (prev && prev.punchInTime && !prev.punchOutTime && prev.status !== 'Completed' && prev.correctionStatus !== 'Pending') {
        att.missedPunchOut.push({ name: name });
      }
      if (prev && prev.punchInTime) {
        var mine = dwm.filter(function(a) { return a.employeeId === e.employeeId && a.date === lastDmy && a.isTicked !== false; });
        var updated = mine.some(function(a) { return a.accomplishmentStatus && a.accomplishmentStatus !== 'Pending'; });
        if (!updated) att.dwmMissing.push({ name: name, planned: mine.length });
      }
    });

    // ================= 2. LEADS =================
    var newLeads = leads.filter(function(l) { return inSince(l.createdDate || l.createdAt || l.date); });
    var groupCount = function(list, keyFn) {
      var m = {};
      list.forEach(function(x) { var k = keyFn(x) || 'Not given'; m[k] = (m[k] || 0) + 1; });
      return Object.keys(m).map(function(k) { return { name: k, count: m[k] }; }).sort(function(a, b) { return b.count - a.count; });
    };
    var lostLeads = leads.filter(function(l) {
      if ((l.status || l.stage) !== 'Lost') return false;
      var sd = l.stageDates || {};
      return inSince(sd['Lost'] || (l.stageEnteredFor === 'Lost' ? l.stageEnteredAt : null) || l.lostAt || null);
    }).map(function(l) {
      return { ref: l.leadNumber || l.id, customerName: l.customerName || '', value: leadValue(l), reason: l.lostReason || 'No reason given',
        stage: l.lostAtStage || '', owner: empName(l.employeeId, l.employeeName) };
    });
    var lastActivity = function(rec) {
      var best = dayOf(rec.createdDate || rec.createdAt);
      [rec.updatedAt, rec.stageEnteredAt].concat((rec.followUpHistory || []).map(function(h) { return h.loggedAt; })).forEach(function(v) {
        var d = dayOf(v); if (d && (!best || d > best)) best = d;
      });
      return best;
    };
    var quietLeads = leads.filter(function(l) {
      if (self.getLeadOutcome(l) !== 'Open' || (l.status || l.stage) === 'Postponed') return false;
      var la = lastActivity(l);
      return la && (today - la) / DAY > 30;
    }).map(function(l) {
      var la = lastActivity(l);
      return { ref: l.leadNumber || l.id, customerName: l.customerName || '', stage: l.status || l.stage || '', value: leadValue(l),
        quietDays: Math.floor((today - la) / DAY), owner: empName(l.assignedToEmployeeId || l.employeeId, l.employeeName) };
    }).sort(function(a, b) { return b.value - a.value; });
    var funnel = this.getSalesFunnelMetrics(leads, { orders: orders, quotations: quotations, today: now });
    var stuck = funnel.open.stuck.leads.slice().sort(function(a, b) { return leadValue(b) - leadValue(a); }).map(function(l) {
      return { ref: l.leadNumber || l.id, customerName: l.customerName || '', stage: l.status || l.stage || '', value: leadValue(l), owner: empName(l.employeeId, l.employeeName) };
    });

    // ================= 3. LEAD FOLLOW-UPS =================
    var dueItems = [];
    leads.forEach(function(l) {
      if (!self.isLeadFollowUpDue(l, todayISO)) return;
      var ownerId = l.assignedToEmployeeId || l.employeeId || '';
      dueItems.push({ colName: 'leads', id: l.id, ref: l.leadNumber || l.id, customerName: l.customerName || 'Unknown Customer',
        companyId: l.companyId, contactPerson: l.contactPerson || '', phone: l.contactPhone || l.phone || '', status: l.status || l.stage || '',
        followUpDate: self._dateOnly(l.followUpDate || l.postponedUntil || ''), product: l.productName || '',
        ownerId: ownerId, owner: empName(ownerId, l.employeeName) });
    });
    quotations.forEach(function(q) {
      if (!self.isQuotationFollowUpDue(q, todayISO)) return;
      dueItems.push({ colName: 'quotations', id: q.id, ref: q.quoteNumber || q.id, customerName: q.customerName || 'Unknown Customer',
        companyId: q.companyId, contactPerson: q.contactPerson || q.kindAttention || '', phone: q.contactPhone || '', status: q.status || '',
        followUpDate: self._dateOnly(q.followUpDate || ''), value: Number(q.grandTotal) || 0,
        product: (q.items || []).map(function(it) { return it.description; }).filter(Boolean).slice(0, 2).join(', '),
        ownerId: q.employeeId || '', owner: empName(q.employeeId, q.employeeName) });
    });
    dueItems.forEach(function(it) {
      it.daysLate = it.followUpDate ? Math.max(0, Math.floor((today - new Date(it.followUpDate + 'T00:00:00')) / DAY)) : null;
    });
    var groups = {};
    dueItems.forEach(function(it) {
      var g = groups[it.owner] || (groups[it.owner] = { owner: it.owner, ownerId: it.ownerId, items: [], dueToday: 0, late: 0 });
      g.items.push(it);
      if (it.daysLate) g.late++; else g.dueToday++;
    });
    var followUpGroups = Object.keys(groups).map(function(k) {
      var g = groups[k];
      g.items.sort(function(a, b) { return (b.daysLate || 0) - (a.daysLate || 0); });
      return g;
    }).sort(function(a, b) { return b.items.length - a.items.length; });
    // Follow-ups actually LOGGED since the last working day, per person.
    var logged = {};
    leads.concat(quotations).forEach(function(r) {
      (r.followUpHistory || []).forEach(function(h) {
        if (!inSince(h.loggedAt)) return;
        var who = empName(h.loggedByEmpId, h.loggedBy || 'Unknown');
        logged[who] = (logged[who] || 0) + 1;
      });
    });
    var loggedBy = Object.keys(logged).map(function(k) { return { name: k, count: logged[k] }; }).sort(function(a, b) { return b.count - a.count; });

    // ================= 4. SALES =================
    var recent = { count: 0, value: 0, orders: [] };
    var fyBooked = 0, monthBooked = 0;
    var monthByPerson = {};
    revenueOrders.forEach(function(o) {
      if (!self.isOrderWon(o)) return;
      var d = dayOf(self.getOrderDate(o));
      if (!d) return;
      var val = Number(o.orderValue) || 0;
      if (d >= fyStart && d <= today) fyBooked += val;
      if (d >= monthStart && d <= today) {
        monthBooked += val;
        self.getOrderContributions(o).forEach(function(c) {
          var n = empName(c.employeeId, 'Not assigned');
          monthByPerson[n] = (monthByPerson[n] || 0) + c.amount;
        });
      }
      if (d >= sinceStart && d < today) {
        recent.count++; recent.value += val;
        recent.orders.push({ ref: o.orderId || o.poNumber || o.id, customerName: o.customerName || '', value: val,
          isAmc: !!o.isAmcOrder, salesperson: empName(o.employeeId, o.employeeName || '') });
      }
    });
    recent.orders.sort(function(a, b) { return b.value - a.value; });
    var aop = fy ? this.getAopTargets(fy, companyId) : null;
    var target = aop && aop.splitSet ? (Number(aop.company) || 0) : null;
    var yearElapsedPct = Math.min(100, Math.max(0, ((today - fyStart) + DAY) / (fyEnd - fyStart) * 100));
    var quoteRow = function(q) {
      return { id: q.id, ref: q.quoteNumber || q.id, customerName: q.customerName || '', value: Number(q.grandTotal) || 0,
        owner: empName(q.employeeId, q.employeeName), createdDate: q.createdDate || '', sentDate: q.lastSentDate || '' };
    };
    var sentRecently = quotations.filter(function(q) { return inSince(q.lastSentDate); }).map(quoteRow);
    var noReply = quotations.filter(function(q) {
      if (q.status !== 'Sent to Customer') return false;
      var s = dayOf(q.lastSentDate);
      return s && (today - s) / DAY > 15;
    }).map(function(q) { var r = quoteRow(q); r.daysSinceSent = Math.floor((today - dayOf(q.lastSentDate)) / DAY); return r; })
      .sort(function(a, b) { return b.value - a.value; });
    var pendingApproval = quotations.filter(function(q) { return q.status === 'Pending Approval'; }).map(quoteRow);
    var pendingRatification = quotations.filter(function(q) { return q.status === 'Approved' && q.directorRatificationStatus === 'Pending'; }).length;

    // ================= 5. AMC =================
    var amcContracts = byCompany(this.getCollection('amcContracts'));
    var amcRenewals = [], pmVisits = [];
    var weekAhead = new Date(today.getTime() + 7 * DAY);
    amcContracts.forEach(function(c) {
      var end = dayOf(c.endDate);
      if (end) {
        var days = Math.round((end - today) / DAY);
        if (days <= 60 && days >= -30) {
          amcRenewals.push({ ref: c.contractNumber || c.id, customerName: c.customerName || '', model: c.equipmentModel || '',
            endDate: c.endDate, daysLeft: days, value: Number(c.annualValue || c.amount) || 0 });
        }
        if (end < today) return; // expired contract: no more visits
      }
      var visits = c.pmVisits || {};
      Object.keys(visits).forEach(function(q) {
        var v = visits[q] || {};
        if (v.status === 'Completed') return;
        var vd = dayOf(v.date);
        if (!vd || vd > weekAhead) return;
        pmVisits.push({ ref: c.contractNumber || c.id, customerName: c.customerName || '', quarter: q, date: v.date,
          engineer: v.engineerName || '', daysLate: vd < today ? Math.floor((today - vd) / DAY) : 0, dueInDays: vd >= today ? Math.round((vd - today) / DAY) : null });
      });
    });
    amcRenewals.sort(function(a, b) { return a.daysLeft - b.daysLeft; });
    pmVisits.sort(function(a, b) { return (b.daysLate || 0) - (a.daysLate || 0) || ((a.dueInDays || 0) - (b.dueInDays || 0)); });
    var amcMonth = { count: 0, value: 0 };
    revenueOrders.forEach(function(o) {
      if (!o.isAmcOrder || !self.isOrderWon(o)) return;
      var d = dayOf(self.getOrderDate(o));
      if (d && d >= monthStart && d <= today) { amcMonth.count++; amcMonth.value += Number(o.orderValue) || 0; }
    });

    // ================= 6. SPARE PARTS =================
    var parts = { month: { count: 0, value: 0 }, lastMonth: { count: 0, value: 0 }, unmarked: 0 };
    revenueOrders.forEach(function(o) {
      if (!self.isOrderWon(o)) return;
      var line = self.getServiceLine(o);
      if (line !== 'Parts' && line !== 'Unmarked') return;
      var d = dayOf(self.getOrderDate(o));
      if (!d) return;
      if (line === 'Unmarked') { if (d >= monthStart && d <= today) parts.unmarked++; return; }
      var val = Number(o.orderValue) || 0;
      if (d >= monthStart && d <= today) { parts.month.count++; parts.month.value += val; }
      if (d >= lastMonthStart && d <= lastMonthSameDay) { parts.lastMonth.count++; parts.lastMonth.value += val; }
    });
    var spareLeads = byCompany(this.getCollection('serviceLeads')).filter(function(l) {
      var st = l.status || l.stage || '';
      return /spare|part/i.test(l.serviceType || '') && st !== 'Lost' && st !== 'Won' && st !== 'Contract Won / Confirmed';
    });
    var sparesDue = spareLeads.filter(function(l) {
      var d = dayOf(l.followUpDate || l.targetDate);
      return d && d <= today;
    }).map(function(l) {
      var d = dayOf(l.followUpDate || l.targetDate);
      return { ref: l.leadNumber || l.id, customerName: l.customerName || '', stage: l.status || l.stage || '', value: Number(l.estimatedValue) || 0,
        dueDate: l.followUpDate || l.targetDate, daysLate: Math.floor((today - d) / DAY), owner: empName(l.employeeId, l.employeeName) };
    }).sort(function(a, b) { return b.daysLate - a.daysLate; });
    var partsQuotes = quotations.filter(function(q) {
      return /service|part|spare/i.test(q.vertical || '') && self.quotationNeedsFollowUp(q.status) && q.status !== 'Draft';
    }).map(quoteRow).sort(function(a, b) { return b.value - a.value; });

    // ================= 7. SERVICE TICKETS =================
    var tickets = byCompany(this.getCollection('serviceTickets'));
    var ticketAge = function(t) { var c = dayOf(t.createdDate || t.createdAt); return c ? Math.max(0, Math.floor((today - c) / DAY)) : null; };
    var sevRank = function(s) { return { 'Critical': 0, 'High': 1, 'Medium': 2, 'Low': 3 }[s] !== undefined ? { 'Critical': 0, 'High': 1, 'Medium': 2, 'Low': 3 }[s] : 4; };
    var openTickets = tickets.filter(function(t) { return t && !self.isServiceTicketResolved(t); }).map(function(t) {
      var sla = dayOf(t.targetSlaDate);
      return { id: t.id, ref: t.ticketNumber || t.id, customerName: t.customerName || '', model: t.equipmentModel || '',
        serial: t.equipmentSerial || '', engineer: t.assignedToName || empName(t.assignedTo, ''), severity: t.severity || '',
        status: t.status || 'Open', complaint: t.complaintCategory || t.complaintDescription || '', ageDays: ticketAge(t),
        slaDate: t.targetSlaDate || '', slaDaysOver: sla && sla < today ? Math.floor((today - sla) / DAY) : 0 };
    }).sort(function(a, b) { return (b.ageDays || 0) - (a.ageDays || 0); });
    var slaBreached = openTickets.filter(function(t) { return t.slaDaysOver > 0; }).sort(function(a, b) {
      return sevRank(a.severity) - sevRank(b.severity) || b.slaDaysOver - a.slaDaysOver;
    });
    var raisedRecently = tickets.filter(function(t) { return inSince(t.createdDate || t.createdAt); }).length;
    var resolvedRecently = tickets.filter(function(t) { return self.isServiceTicketResolved(t) && inSince(t.resolvedDate); }).length;
    var workload = {};
    openTickets.forEach(function(t) {
      var name = t.engineer || 'Not assigned';
      var w = workload[name] || (workload[name] = { engineer: name, open: 0, over7Days: 0, slaBreached: 0 });
      w.open++;
      if ((t.ageDays || 0) > 7) w.over7Days++;
      if (t.slaDaysOver > 0) w.slaBreached++;
    });
    var engineerWorkload = Object.keys(workload).map(function(k) { return workload[k]; }).sort(function(a, b) { return b.open - a.open; });
    var repeatMap = {};
    tickets.forEach(function(t) {
      var age = ticketAge(t);
      if (!t || age === null || age > 90 || !t.customerName || !t.equipmentModel) return;
      var key = String(t.customerName).trim().toLowerCase() + '|' + String(t.equipmentModel).trim().toLowerCase();
      var r = repeatMap[key] || (repeatMap[key] = { customerName: t.customerName, model: t.equipmentModel, count: 0, refs: [], open: 0 });
      r.count++; r.refs.push(t.ticketNumber || t.id);
      if (!self.isServiceTicketResolved(t)) r.open++;
    });
    var repeatDefects = Object.keys(repeatMap).map(function(k) { return repeatMap[k]; })
      .filter(function(r) { return r.count >= 2; }).sort(function(a, b) { return b.count - a.count; });
    var monthTicketTest = function(ds) { var d = self._parseAnyDate(ds); return !!d && d >= monthStart && d <= now; };

    // ================= EXTRAS =================
    // Collections
    var overdue = this.getOverdueInvoices(invoices, today);
    var overdueByCustomer = {};
    overdue.forEach(function(r) {
      var c = overdueByCustomer[r.customerName] || (overdueByCustomer[r.customerName] = { customerName: r.customerName, balance: 0, invoices: 0, oldestDays: 0 });
      c.balance += r.balance; c.invoices++;
      if (r.daysOverdue > c.oldestDays) c.oldestDays = r.daysOverdue;
    });
    var overdueCustomers = Object.keys(overdueByCustomer).map(function(k) { return overdueByCustomer[k]; }).sort(function(a, b) { return b.balance - a.balance; });
    var ageBuckets = { d0_30: 0, d31_60: 0, d61_90: 0, d90plus: 0 };
    overdue.forEach(function(r) {
      if (r.daysOverdue <= 30) ageBuckets.d0_30 += r.balance; else if (r.daysOverdue <= 60) ageBuckets.d31_60 += r.balance;
      else if (r.daysOverdue <= 90) ageBuckets.d61_90 += r.balance; else ageBuckets.d90plus += r.balance;
    });

    // My approvals waiting - the SAME list as the Approvals page (needs the
    // browser's approval flags; empty when they aren't available).
    var approvals = { total: 0, sections: [] };
    try {
      if (typeof window !== 'undefined' && typeof window.hasApprovalAuthority === 'function' && typeof this.getApprovalSections === 'function') {
        (this.getApprovalSections() || []).forEach(function(s) {
          var items = s.items || [];
          if (!items.length) return;
          approvals.total += items.length;
          approvals.sections.push({ title: s.title, icon: s.icon || '✅', count: items.length,
            rows: items.slice(0, 5).map(function(it) { try { return s.rowFn ? s.rowFn(it) : {}; } catch (e) { return {}; } }) });
        });
      }
    } catch (e) { approvals.error = true; }

    // Commitments due today / overdue
    var commitments = this.filterRecordsByEmployeeCompany(this.getCollection('commitments') || [], companyId, 'employeeId')
      .filter(function(c) {
        if (!c || c.status === 'Completed') return false;
        var due = String(c.datePromised || '').slice(0, 10);
        return due && due <= todayISO;
      }).map(function(c) {
        var due = String(c.datePromised).slice(0, 10);
        return { text: c.commitment || '', owner: empName(c.employeeId, c.employeeName), givenBy: c.givenByName || '', meeting: c.meetingName || '',
          due: due, daysLate: Math.max(0, Math.floor((today - new Date(due + 'T00:00:00')) / DAY)) };
      }).sort(function(a, b) { return b.daysLate - a.daysLate; });
    var commitmentsByOwner = groupCount(commitments, function(c) { return c.owner; });

    // Expense claims waiting
    var expenses = this.filterRecordsByEmployeeCompany(this.getCollection('expenses') || [], companyId, 'employeeId');
    var expGroup = function(status) {
      var list = expenses.filter(function(x) { return x.status === status; });
      return { count: list.length, amount: list.reduce(function(s, x) { return s + (Number(x.amount) || 0); }, 0),
        people: groupCount(list, function(x) { return empName(x.employeeId, x.payee || x.employeeName); }).slice(0, 8) };
    };
    var expensesPending = { manager: expGroup('Pending Manager Approval'), director: expGroup('Pending Director Approval'),
      tourReport: expGroup('Tour Report Pending') };

    // ================= HEADLINE =================
    var headline = {
      bookedRecently: recent.value, bookedRecentlyCount: recent.count, sinceLabel: sinceLabel,
      lateFollowUps: dueItems.filter(function(i) { return i.daysLate; }).length,
      slaBreached: slaBreached.length, overdueTotal: overdue.reduce(function(s, r) { return s + r.balance; }, 0),
      present: att.present.length, staff: att.total, myApprovals: approvals.total, newLeads: newLeads.length
    };

    return {
      generatedAt: now.toISOString(), todayISO: todayISO, companyId: companyId, sinceLabel: sinceLabel, financialYear: fy,
      headline: headline,
      attendance: att,
      leads: { newCount: newLeads.length, newValue: newLeads.reduce(function(s, l) { return s + leadValue(l); }, 0),
        newBySalesperson: groupCount(newLeads, function(l) { return empName(l.employeeId, l.employeeName); }),
        newBySource: groupCount(newLeads, function(l) { return l.leadSource; }),
        lost: lostLeads, quiet: quietLeads.slice(0, 10), quietCount: quietLeads.length,
        stuck: { days: funnel.open.stuckDays, count: funnel.open.stuck.count, value: funnel.open.stuck.value, top: stuck.slice(0, 8) } },
      followUps: { total: dueItems.length, late: headline.lateFollowUps, groups: followUpGroups, loggedBy: loggedBy,
        loggedTotal: loggedBy.reduce(function(s, x) { return s + x.count; }, 0) },
      sales: { recentOrders: recent, monthBooked: monthBooked, fyBooked: fyBooked, target: target, targetSet: !!(aop && aop.splitSet),
        achievedPct: target ? (fyBooked / target) * 100 : null, yearElapsedPct: yearElapsedPct,
        monthBySalesperson: Object.keys(monthByPerson).map(function(k) { return { name: k, value: monthByPerson[k] }; }).sort(function(a, b) { return b.value - a.value; }),
        openPipeline: { count: funnel.open.count, value: funnel.open.value, weightedForecast: funnel.open.weightedForecast },
        quotesSent: sentRecently, noReply: noReply.slice(0, 10), noReplyCount: noReply.length,
        pendingApproval: pendingApproval, pendingRatification: pendingRatification },
      amc: { renewals: amcRenewals, pmVisits: pmVisits, month: amcMonth },
      spares: { month: parts.month, lastMonth: parts.lastMonth, unmarkedThisMonth: parts.unmarked,
        openLeads: spareLeads.length, leadsDue: sparesDue, quotesOpen: partsQuotes.slice(0, 10), quotesOpenCount: partsQuotes.length,
        quotesOpenValue: partsQuotes.reduce(function(s, q) { return s + q.value; }, 0) },
      service: { openTickets: openTickets, slaBreached: slaBreached, raisedRecently: raisedRecently, resolvedRecently: resolvedRecently,
        engineerWorkload: engineerWorkload, repeatDefects: repeatDefects,
        monthMetrics: this.getServiceTicketScorecardMetrics(tickets, monthTicketTest, now) },
      collections: { total: headline.overdueTotal, invoiceCount: overdue.length, customerCount: overdueCustomers.length,
        topCustomers: overdueCustomers.slice(0, 8), ageBuckets: ageBuckets },
      approvals: approvals,
      commitments: { count: commitments.length, overdue: commitments.filter(function(c) { return c.daysLate > 0; }).length,
        items: commitments.slice(0, 10), byOwner: commitmentsByOwner },
      expenses: expensesPending
    };
  },

  // ============ CONFIGURATION MASTER LISTS (Lead Source, Industry Vertical,
  // Project Sector, Vertical Classification, Currency) ============
  // Idempotent: only fills a collection the very first time it's empty, so
  // it never overwrites edits made later via the Master Data page. These
  // starting values are the org's real current categories (previously
  // hardcoded directly into leads.html) — not demo/dummy data.
  seedMasterListsIfEmpty: function() {
    var self = this;
    function seedIfEmpty(colName, names) {
      var existing = self.getCollection(colName);
      if (existing && existing.length > 0) return;
      var records = names.map(function(name, i) {
        return { id: colName + '_' + (i + 1), name: name, isActive: true };
      });
      self.saveCollection(colName, records);
    }

    seedIfEmpty('leadSourceMaster', [
      'India Mart', 'Tender / E-Procurement Portal', 'SEO', 'Existing Client', 'Customer Reference',
      'Ariba', 'OEM', 'Mail Marketing / Digital Marketing', 'Direct Customer Approach', 'Exhibition / Trade Fair'
    ]);

    // No longer read by the Lead form or Products Master (both now read
    // verticalClassificationMaster directly, for one single uniform
    // vertical list instead of two that could drift apart in wording).
    // Left seeded, with matching wording, only so its still-visible
    // Master Data tab doesn't show stale "Project"/"Spare/Service" names
    // for old data if anyone opens it.
    seedIfEmpty('industryVerticalMaster', ['Projects', 'Onboard', 'Crane', 'Service and Parts']);

    seedIfEmpty('projectSectorMaster', [
      'Steel', 'Cement', 'Power Plant', 'Infrastructure (Roads & Highways)', 'Mining', 'Other Industries'
    ]);

    seedIfEmpty('verticalClassificationMaster', ['Projects', 'Onboard', 'Crane', 'Service and Parts']);

    var currencyExisting = this.getCollection('currencyMaster');
    if (!currencyExisting || currencyExisting.length === 0) {
      this.saveCollection('currencyMaster', [
        { id: 'currencyMaster_1', code: 'INR', name: 'Indian Rupee', symbol: '₹', isActive: true },
        { id: 'currencyMaster_2', code: 'USD', name: 'US Dollar', symbol: '$', isActive: true },
        { id: 'currencyMaster_3', code: 'EUR', name: 'Euro', symbol: '€', isActive: true }
      ]);
    }

    // HSN (Harmonized System of Nomenclature) codes - the GST goods
    // classification required on every Product/Project Master record and
    // offered as a pick-list on Leads. A starting set covering this
    // business's own product range; Super Admin/Admin add more via
    // Master Data > HSN Codes as needed.
    var hsnExisting = this.getCollection('hsnCodeMaster');
    if (!hsnExisting || hsnExisting.length === 0) {
      this.saveCollection('hsnCodeMaster', [
        { id: 'hsnCodeMaster_1', code: '8423', description: 'Weighing machinery (excluding balances of 5cg or better sensitivity)', isActive: true },
        { id: 'hsnCodeMaster_2', code: '90318000', description: 'Other measuring/checking instruments, appliances and machines', isActive: true },
        { id: 'hsnCodeMaster_3', code: '9031', description: 'Measuring/checking instruments & appliances, not elsewhere specified', isActive: true },
        { id: 'hsnCodeMaster_4', code: '8471', description: 'Automatic data processing machines & units (computers, controllers)', isActive: true },
        { id: 'hsnCodeMaster_5', code: '8537', description: 'Boards, panels and consoles for electric control or distribution', isActive: true }
      ]);
    }

    // ---- Service, Spares & AMC master lists (Spare Parts Hub / Service
    // Tickets / AMC Monitoring / AMC Quotes) — previously hardcoded
    // <option> lists duplicated (and inconsistently worded) across
    // several pages; now one editable source each. ----
    // Matches the categories already used by the seeded Spare Parts
    // catalog (sparePartsMaster) exactly, so existing parts still show
    // their correct category once this dropdown becomes master-driven.
    seedIfEmpty('sparePartCategoryMaster', [
      'Load Cells & Transducers', 'Sensors & Encoders', 'Displays & Terminals',
      'Junction Boxes & Wiring', 'Optical Metrology', 'Calibration Standards',
      'Load Cells', 'Digital Indicators', 'Junction Boxes', 'Wireless & Telemetry', 'Cables & Hardware'
    ]);

    seedIfEmpty('complaintCategoryMaster', [
      'Load Cell Drift', 'Display Communication Failure', 'Scale Calibration Error',
      'Hydraulic Sensor Leakage', 'Software Sync Disruption', 'Power Supply Surge', 'General Maintenance'
    ]);

    // Includes both AMC Monitoring's short tokens ("Comprehensive" etc.)
    // and AMC Quotes' own wording ("Comprehensive AMC" etc.) alongside
    // the fuller descriptive versions, so existing contracts AND quotes
    // both keep their tier correctly selected once this single shared
    // list drives both dropdowns.
    seedIfEmpty('amcContractTierMaster', [
      'Comprehensive', 'Non-Comprehensive', 'High-Temp Crane Scale', 'Weighbridge Bi-Annual',
      'Comprehensive AMC', 'Non-Comprehensive AMC', 'Calibration & Testing SLA', 'Breakdown Repair SLA',
      'Comprehensive (Spares + Labor + Calibration)', 'Non-Comprehensive (Preventive + Labor Only)',
      'Calibration & Stamping SLA (Annual Legal Metrology Compliance)', 'Breakdown Repair Callout SLA (Guaranteed Response)'
    ]);

    // Both AMC Monitoring's wording ("Quarterly (4 Visits/Year)") and AMC
    // Quotes' wording ("4 Visits (Quarterly PM)") are included so both
    // pages' existing records keep their frequency correctly selected.
    seedIfEmpty('pmVisitFrequencyMaster', [
      'Monthly (12 Visits/Year)', 'Bi-Monthly (6 Visits/Year)', 'Quarterly (4 Visits/Year)', 'Bi-Annual (2 Visits/Year)',
      '12 Visits (Monthly PM)', '6 Visits (Bi-Monthly PM)', '4 Visits (Quarterly PM)', '2 Visits (Semi-Annual PM)'
    ]);

    seedIfEmpty('amcInvoicingMilestoneMaster', [
      '100% Full Year Advance', '50% Semi-Annual Advance', '25% Quarterly Advance', '100% 1st Quarter Advance'
    ]);

    // Includes AMC Quotes' short tokens ("1 Year") alongside the fuller
    // descriptive versions for the same backward-compatibility reason.
    seedIfEmpty('amcContractDurationMaster', [
      '1 Year', '2 Years', '3 Years',
      '1 Year (Annual)', '2 Years (Multi-Year Contract)', '3 Years (Long-Term Corporate SLA)'
    ]);

    // SLA Response Policy — richer than a plain name list: each severity
    // tier carries its own target response window. This single master now
    // drives the Service Ticket Severity dropdown (and its due-date
    // math), AMC Monitoring's "SLA Breakdown Response", and AMC Quotes'
    // "Target Breakdown Response SLA" — previously three separately
    // hardcoded, inconsistently-worded lists (one of them even in days
    // instead of hours, contradicting the published SOP at the time).
    //
    // Switched back to days (business request) - the hour values below
    // were themselves each already effectively same-day/next-day/etc.
    // commitments, so slaDays is a faithful day-equivalent of what each
    // tier already meant, not an arbitrary relabel: Critical (4h) and
    // High (8h) were both same-business-day, so both become 0 days;
    // Medium (24h, "Next Business Day") becomes 1; Low (48h, "Standard")
    // becomes 2.
    var slaDefaults = [
      { id: 'sla_1', name: 'Critical', slaDays: 0, slaWindow: 'Same Day (Emergency)', description: 'Plant-stopping breakdown / safety-critical — emergency callout.', isActive: true },
      { id: 'sla_2', name: 'High', slaDays: 0, slaWindow: 'Same Day', description: 'Major fault, production impacted — same-day response.', isActive: true },
      { id: 'sla_3', name: 'Medium', slaDays: 1, slaWindow: 'Next Business Day', description: 'Degraded but operational — next business day.', isActive: true },
      { id: 'sla_4', name: 'Low', slaDays: 2, slaWindow: '2 Days Standard', description: 'Non-urgent / routine maintenance request.', isActive: true }
    ];
    // The exact hour-based values these ids were seeded with before this
    // switch - used below to recognize an untouched default record so it
    // can be safely migrated in place, without overwriting a tier an
    // admin has since customized via Master Data (whose intended day
    // value we'd otherwise have no way to know).
    var slaOldDefaultsById = {
      sla_1: { slaHours: 4, slaWindow: '4 Hours Emergency' },
      sla_2: { slaHours: 8, slaWindow: '8 Hours Same Day' },
      sla_3: { slaHours: 24, slaWindow: '24 Hours Next Business Day' },
      sla_4: { slaHours: 48, slaWindow: '48 Hours Standard' }
    };

    var slaExisting = this.getCollection('slaResponseTierMaster');
    if (!slaExisting || slaExisting.length === 0) {
      this.saveCollection('slaResponseTierMaster', slaDefaults);
    } else {
      var slaMigrated = false;
      slaExisting = slaExisting.map(function(tier) {
        var old = tier && slaOldDefaultsById[tier.id];
        var stillDefault = old && tier.slaHours === old.slaHours && tier.slaWindow === old.slaWindow;
        if (!stillDefault) return tier;
        var replacement = slaDefaults.filter(function(d) { return d.id === tier.id; })[0];
        slaMigrated = true;
        var migrated = Object.assign({}, tier, {
          slaDays: replacement.slaDays,
          slaWindow: replacement.slaWindow
        });
        // Object.assign would keep a stale slaHours key (Firestore's SDK
        // rejects a literal `undefined` value, so overwriting it with one
        // isn't safe) - delete it outright instead now that slaDays is
        // the canonical field.
        delete migrated.slaHours;
        return migrated;
      });
      if (slaMigrated) this.saveCollection('slaResponseTierMaster', slaExisting);
    }

    // Client Installed Equipment — the real, editable registry (Master
    // Data > Installed Equipment) that Service Tickets' Customer -> Model
    // -> Serial cascade and Warranty Management both read from. This
    // replaces what used to be two separate hardcoded demo lists baked
    // into those two pages' JS (so equipment added here now actually
    // shows up when raising a ticket, instead of only existing in a
    // registry no form could see).
    // Only in a pure offline/no-Firebase demo install does an empty
    // registry mean "nothing has been entered yet" - once Firebase is
    // connected (as in the real deployed app), an empty registry means
    // it was deliberately cleared and should stay empty, not spring back
    // to the demo roster.
    var equipExisting = this.getCollection('clientEquipmentMaster');
    if ((!equipExisting || equipExisting.length === 0) && !this.isFirebaseAvailable()) {
      var equipRoster = [
        { id: 'equip_1', customerName: 'Tata Steel Long Products', modelName: 'MDI-WS-9000 Weighbridge System', equipmentModel: 'MDI-WS-9000 Weighbridge System', serialNumber: 'EQ-9042', location: 'Jamshedpur Works', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'procurement@tatasteel.com', isActive: true },
        { id: 'equip_2', customerName: 'Tata Steel Long Products', modelName: 'MDI-WS-9000 Weighbridge System', equipmentModel: 'MDI-WS-9000 Weighbridge System', serialNumber: 'EQ-9080', location: 'Jamshedpur Works', vertical: 'Service/Parts', warrantyStatus: 'Under Warranty', contactEmail: 'maintenance@tatasteel.com', isActive: true },
        { id: 'equip_3', customerName: 'Tata Steel Long Products', modelName: 'MDI-AX-8000 Dynamic Axle Weigher', equipmentModel: 'MDI-AX-8000 Dynamic Axle Weigher', serialNumber: 'EQ-8055', location: 'Jamshedpur Works', vertical: 'Projects', warrantyStatus: 'AMC Contract', contactEmail: 'logistics@tatasteel.com', isActive: true },
        { id: 'equip_4', customerName: 'JSW Steel Ltd - Vijayanagar Works', modelName: 'MDI-CS-5000 Heavy Crane Scale', equipmentModel: 'MDI-CS-5000 Heavy Crane Scale', serialNumber: 'EQ-5011', location: 'Vijayanagar Plant, Toranagallu', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'stores@jsw.in', isActive: true },
        { id: 'equip_5', customerName: 'JSW Steel Ltd - Vijayanagar Works', modelName: 'MDI-CS-5000 Heavy Crane Scale', equipmentModel: 'MDI-CS-5000 Heavy Crane Scale', serialNumber: 'EQ-5022', location: 'Vijayanagar Plant, Toranagallu', vertical: 'Service/Parts', warrantyStatus: 'Out of Warranty', contactEmail: 'hotstrip@jsw.in', isActive: true },
        { id: 'equip_6', customerName: 'JSW Steel Ltd - Vijayanagar Works', modelName: 'Pitless Digital Truck Scale 100T', equipmentModel: 'Pitless Digital Truck Scale 100T', serialNumber: 'EQ-9088', location: 'Vijayanagar Plant, Toranagallu', vertical: 'Service/Parts', warrantyStatus: 'Under Warranty', contactEmail: 'gate@jsw.in', isActive: true },
        { id: 'equip_7', customerName: 'JSW Cement Toranagallu', modelName: 'MDI-BS-7000 Belt Conveyor Weigher', equipmentModel: 'MDI-BS-7000 Belt Conveyor Weigher', serialNumber: 'EQ-7019', location: 'Toranagallu Plant', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'plant@jswcement.in', isActive: true },
        { id: 'equip_8', customerName: 'JSW Cement Toranagallu', modelName: 'MDI-BS-7000 Belt Conveyor Weigher', equipmentModel: 'MDI-BS-7000 Belt Conveyor Weigher', serialNumber: 'EQ-7025', location: 'Toranagallu Plant', vertical: 'Service/Parts', warrantyStatus: 'Under Warranty', contactEmail: 'dispatch@jswcement.in', isActive: true },
        { id: 'equip_9', customerName: 'Vedanta Ltd Jharsuguda Smelter', modelName: 'Heavy Duty High Temp Crane Scale', equipmentModel: 'Heavy Duty High Temp Crane Scale', serialNumber: 'EQ-5015', location: 'Jharsuguda Smelter', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'smelter.service@vedanta.co.in', isActive: true },
        { id: 'equip_10', customerName: 'Vedanta Ltd Jharsuguda Smelter', modelName: 'MDI-WS-9000 Weighbridge System', equipmentModel: 'MDI-WS-9000 Weighbridge System', serialNumber: 'EQ-9055', location: 'Jharsuguda Smelter', vertical: 'Projects', warrantyStatus: 'Under Warranty', contactEmail: 'weigh@vedanta.co.in', isActive: true },
        { id: 'equip_11', customerName: 'Hindalco Lapanga Smelter', modelName: 'MDI-CS-5000 Heavy Crane Scale', equipmentModel: 'MDI-CS-5000 Heavy Crane Scale', serialNumber: 'EQ-5030', location: 'Lapanga Smelter', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'potline@adityabirla.com', isActive: true },
        { id: 'equip_12', customerName: 'Thermax Limited Chinchwad', modelName: 'MDI-TS-2000 Platform Scale System', equipmentModel: 'MDI-TS-2000 Platform Scale System', serialNumber: 'EQ-2001', location: 'Chinchwad Works', vertical: 'Sales', warrantyStatus: 'Under Warranty', contactEmail: 'qa@thermaxglobal.com', isActive: true },
        { id: 'equip_13', customerName: 'Ashok Leyland Mining Fleet', modelName: 'MDI-OB-3000 Onboard Loader Scale', equipmentModel: 'MDI-OB-3000 Onboard Loader Scale', serialNumber: 'EQ-3088', location: 'Mining Fleet Depot', vertical: 'Service/Parts', warrantyStatus: 'Under Warranty', contactEmail: 'mining@ashokleyland.com', isActive: true },
        { id: 'equip_14', customerName: 'Ashok Leyland Mining Fleet', modelName: 'MDI-OB-3000 Onboard Loader Scale', equipmentModel: 'MDI-OB-3000 Onboard Loader Scale', serialNumber: 'EQ-3090', location: 'Mining Fleet Depot', vertical: 'Service/Parts', warrantyStatus: 'Under Warranty', contactEmail: 'fleet@ashokleyland.com', isActive: true },
        { id: 'equip_15', customerName: 'Ultratech Cement Maihar Works', modelName: 'MDI-BS-7000 Belt Conveyor Weigher', equipmentModel: 'MDI-BS-7000 Belt Conveyor Weigher', serialNumber: 'EQ-7033', location: 'Maihar Works', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'maihar@ultratechcement.com', isActive: true },
        { id: 'equip_16', customerName: 'Ultratech Cement Maihar Works', modelName: 'Pitless Digital Truck Scale 100T', equipmentModel: 'Pitless Digital Truck Scale 100T', serialNumber: 'EQ-9092', location: 'Maihar Works', vertical: 'Service/Parts', warrantyStatus: 'Under Warranty', contactEmail: 'logistics@ultratechcement.com', isActive: true },
        { id: 'equip_17', customerName: 'KIOCL Kudremukh Iron Ore', modelName: 'MDI-HS-4000 Hydraulic Excavator Scale', equipmentModel: 'MDI-HS-4000 Hydraulic Excavator Scale', serialNumber: 'EQ-4012', location: 'Kudremukh Works', vertical: 'Service/Parts', warrantyStatus: 'Out of Warranty', contactEmail: 'works@kioclltd.com', isActive: true },
        { id: 'equip_18', customerName: 'Kesoram Cement Basantnagar', modelName: 'MDI-BS-7000 Belt Conveyor Weigher', equipmentModel: 'MDI-BS-7000 Belt Conveyor Weigher', serialNumber: 'EQ-7040', location: 'Basantnagar Plant', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'cement@kesoram.com', isActive: true },
        { id: 'equip_19', customerName: 'SAIL Durgapur Steel Plant', modelName: 'Heavy Duty High Temp Crane Scale', equipmentModel: 'Heavy Duty High Temp Crane Scale', serialNumber: 'EQ-5045', location: 'Durgapur Steel Plant', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'dsp.maintenance@sail.in', isActive: true },
        { id: 'equip_20', customerName: 'Bharat Earth Movers Ltd (BEML)', modelName: 'MDI-OB-3000 Onboard Loader Scale', equipmentModel: 'MDI-OB-3000 Onboard Loader Scale', serialNumber: 'EQ-3095', location: 'BEML Works', vertical: 'Projects', warrantyStatus: 'Under Warranty', contactEmail: 'mining@beml.co.in', isActive: true },
        { id: 'equip_21', customerName: 'SECL Korba Coalfields', modelName: 'MDI-AX-8000 Dynamic Axle Weigher', equipmentModel: 'MDI-AX-8000 Dynamic Axle Weigher', serialNumber: 'EQ-8060', location: 'Korba Coalfields', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'korba@secl.gov.in', isActive: true },
        { id: 'equip_22', customerName: 'Jindal Steel & Power Angul', modelName: 'MDI-WS-9000 Weighbridge System', equipmentModel: 'MDI-WS-9000 Weighbridge System', serialNumber: 'EQ-9065', location: 'Angul Plant', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'angul.service@jindalsteel.com', isActive: true },
        { id: 'equip_23', customerName: 'Singareni Collieries Co Ltd (SCCL)', modelName: 'MDI-WS-9000 Weighbridge System', equipmentModel: 'MDI-WS-9000 Weighbridge System', serialNumber: 'EQ-9072', location: 'Kothagudem Mines', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract', contactEmail: 'kothagudem@scclmines.com', isActive: true }
      ];

      // Fill in the warranty-tracking fields (Warranty Management reads
      // these — commissioningDate/expiryDate/warrantyTier/claims/
      // statusOverride) that don't matter for the Service Tickets
      // cascade above but do for that page, so both real consumers of
      // this one master work correctly instead of one silently showing
      // blank/NaN warranty countdowns.
      equipRoster.forEach(function(item, i) {
        var monthsAgo = 3 + (i % 10); // stagger commissioning dates for variety
        var commDate = new Date();
        commDate.setMonth(commDate.getMonth() - monthsAgo);
        item.commissioningDate = commDate.toISOString().slice(0, 10);

        var expDate = new Date(commDate);
        if (item.warrantyStatus === 'Out of Warranty') {
          expDate.setMonth(expDate.getMonth() + 6); // already lapsed
        } else {
          expDate.setMonth(expDate.getMonth() + 24); // still current (Under Warranty / AMC Contract)
        }
        item.expiryDate = expDate.toISOString().slice(0, 10);

        item.warrantyTier = 'Standard 12-Month OEM';
        item.claims = [];
        item.statusOverride = item.warrantyStatus === 'AMC Contract' ? 'Converted to AMC' : null;
        item.orderRef = '';
      });

      this.saveCollection('clientEquipmentMaster', equipRoster);
    }
  },

  generateNextReceiptNumber: function() {
    var payments = this.getCollection('payments') || [];
    var recPrefix = 'REC-' + this.docNumberYear() + '-';
    var maxNum = 0;
    payments.forEach(function(p) {
      if (p.receiptNumber && p.receiptNumber.indexOf(recPrefix) !== -1) {
        var numPart = parseInt(p.receiptNumber.split(recPrefix)[1], 10);
        if (!isNaN(numPart) && numPart > maxNum) maxNum = numPart;
      }
    });
    return recPrefix + String(maxNum + 1).padStart(3, '0');
  },

  generateNextTicketNumber: function() {
    var tickets = this.getCollection('serviceTickets') || [];
    var prefix = 'TKT-' + this.docNumberYear() + '-';
    var maxNum = 0;
    tickets.forEach(function(t) {
      var numStr = t.ticketNumber || t.id || '';
      if (numStr.indexOf(prefix) !== -1) {
        var numPart = parseInt(numStr.replace(prefix, ''), 10);
        if (!isNaN(numPart) && numPart > maxNum) maxNum = numPart;
      }
    });
    return prefix + String(maxNum + 1).padStart(3, '0');
  },

  // Multi-company support (Measure DI + Aditya, same business, same
  // owner/director): every document carries a companyId chosen once at
  // Lead/Service Lead creation. Falls back to Measure DI (the pre-existing
  // default) whenever companyId is missing, so records created before this
  // feature existed keep behaving exactly as they always did.
  //
  // Never returns null: if companyMaster itself is momentarily empty (the
  // storage janitor cleared its local copy, or a quota-full browser
  // couldn't write the seed, and Firestore hasn't re-delivered it yet),
  // falls back to a built-in copy of the Measure DI record - the same
  // values js/seed-data.js seeds. Several print/send flows (Quotation
  // "Send Client", invoice print, service ticket email) read
  // company.tradeName etc. without a null check and used to crash with
  // "Cannot read properties of null (reading 'tradeName')" in that window.
  _FALLBACK_COMPANY: {
    id: 'company_measuredi',
    name: 'Measure DI',
    legalName: 'MEASUREDI TECHNOLOGIES PRIVATE LIMITED',
    tradeName: 'MEASUREDI TECHNOLOGIES PRIVATE LIMITED',
    constitution: 'Private Limited Company',
    gstin: '33AAOCM5612M1Z6',
    cin: 'U72900TN2020PTC135890',
    address: '1st floor 12th Avenue, Corporate office, 20/1, Vaigai Colony, Mettuppalayam, Ashok Nagar, Chennai, Tamil Nadu 600083',
    logoPath: '/img/logo-measuredi.jpg',
    numberCode: 'MDI',
    signatoryName: 'M. Ravichandran',
    signatoryTitle: 'Managing Director & CEO',
    isActive: true
  },
  // Company letterhead (owner's standing instruction 2026-12-14): the
  // name, address, email, phone and logo on EVERY outgoing document and
  // email - quotations, invoices, receipts, adjustments, service-ticket
  // and reminder emails - come from here, per the record's own company.
  // Never hard-code a company contact in a page again. legalName (GST
  // trade name) and gstin stay on tax documents, signatures and bank
  // details. A companyMaster record may override any field with
  // quoteName / quoteEmail / quotePhone / quoteAddress.
  QUOTATION_LETTERHEADS: {
    company_measuredi: {
      name: 'Measure DI Technologies',
      email: 'murugan@measuredi.com',
      phone: '+91 89398 21707',
      address: '1st floor 12th Avenue, Corporate office, 20/1, Vaigai Colony, Mettuppalayam, Ashok Nagar, Chennai, Tamil Nadu 600083',
      logoPath: '/img/logo-measuredi.jpg'
    },
    company_aditya: {
      name: 'Aditya Technologies',
      email: 'murugan@adityaweighing.com',
      phone: '+91 89398 21707',
      address: 'No.20, 1, 12th Avenue, Vaigai Colony, Ashok Nagar, Chennai, Tamil Nadu 600083',
      logoPath: '/img/logo-aditya.jpg'
    }
  },
  // Which built-in letterhead a company record belongs to. Normally its id
  // (company_measuredi / company_aditya), but a company record re-created
  // in Master Data gets a new id (company_<timestamp>) - the quotation
  // then showed no logo and a blank "Email: | Phone:" (owner, 2026-12-15).
  // So also recognise the company by its GSTIN or number code.
  _letterheadKeyForCompany: function(company, companyId) {
    var id = (company && company.id) || companyId || 'company_measuredi';
    if (this.QUOTATION_LETTERHEADS[id]) return id;
    var c = company || {};
    var gstin = String(c.gstin || '').toUpperCase().trim();
    if (gstin === '33AAOCM5612M1Z6') return 'company_measuredi';
    if (gstin === '33ABEPR5421P1ZD') return 'company_aditya';
    var code = String(c.numberCode || '').toUpperCase().trim();
    if (code === 'MDI') return 'company_measuredi';
    if (code === 'ADI') return 'company_aditya';
    // Last resort: the company's NAME (owner 2026-12-17: bank dropdown still
    // "No results found" - a re-created Measure DI record had no GSTIN or
    // number code, so it was not recognised as Measure DI at all).
    var names = [c.name, c.tradeName, c.quoteName].map(function(n) {
      return String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }).join('|');
    var isMdi = names.indexOf('measuredi') !== -1;
    var isAdi = names.indexOf('aditya') !== -1;
    if (isMdi && !isAdi) return 'company_measuredi';
    if (isAdi && !isMdi) return 'company_aditya';
    return null;
  },

  // Sort helper for quotation lists: newest createdDate first (DD/MM/YYYY
  // or ISO), then higher quotation number, then higher revision.
  compareQuotationsNewestFirst: function(a, b) {
    var store = window.RevOpsStore;
    var da = store._parseAnyDate(a && a.createdDate);
    var db = store._parseAnyDate(b && b.createdDate);
    var ta = da ? da.getTime() : 0;
    var tb = db ? db.getTime() : 0;
    if (ta !== tb) return tb - ta;
    var na = parseInt(String((a && a.quoteNumber) || '').replace(/^.*-/, ''), 10) || 0;
    var nb = parseInt(String((b && b.quoteNumber) || '').replace(/^.*-/, ''), 10) || 0;
    if (na !== nb) return nb - na;
    return ((b && b.revision) || 0) - ((a && a.revision) || 0);
  },

  getQuotationLetterhead: function(companyId) {
    var company = this.getCompanyById(companyId) || {};
    var lhKey = this._letterheadKeyForCompany(company, companyId);
    var id = company.id || companyId || 'company_measuredi';
    var base = (lhKey && this.QUOTATION_LETTERHEADS[lhKey]) || {
      name: company.tradeName || company.name || '',
      email: '',
      phone: '',
      address: company.address || '',
      logoPath: company.logoPath || ''
    };
    return {
      companyId: id,
      name: company.quoteName || base.name,
      email: company.quoteEmail || base.email,
      phone: company.quotePhone || base.phone,
      address: company.quoteAddress || base.address,
      logoPath: company.logoPath || base.logoPath,
      legalName: company.tradeName || company.name || base.name,
      gstin: company.gstin || '',
      cin: company.cin || '',
      constitution: company.constitution || '',
      numberCode: company.numberCode || ''
    };
  },
  getCompanyLetterhead: function(companyId) { return this.getQuotationLetterhead(companyId); },

  // Company bank accounts (owner 2026-12-14: "use each company's own bank
  // account"). bankDetailsMaster records carry companyId (set in Master
  // Data -> Company Bank Account); a record without one is Measure DI's,
  // as everywhere else. Default account first.
  // Matching is by WHICH company it really is (id, else GSTIN, else number
  // code - same rule as the letterhead), not the raw id: a Measure DI record
  // re-created in Master Data gets a new id (company_<timestamp>), and an
  // account saved against one id used to vanish from documents of the
  // other (owner 2026-12-16: quotation bank dropdown "No results found").
  _companyMatchKey: function(companyId) {
    var cid = companyId || this.getDefaultCompanyId();
    if (this.QUOTATION_LETTERHEADS && this.QUOTATION_LETTERHEADS[cid]) return cid;
    var rec = (this.getCollection('companyMaster') || []).find(function(c) { return c.id === cid; });
    return (rec && this._letterheadKeyForCompany(rec, cid)) || cid;
  },
  getCompanyBankAccounts: function(companyId) {
    var self = this;
    var key = this._companyMatchKey(companyId);
    return (this.getCollection('bankDetailsMaster') || []).filter(function(b) {
      return self._companyMatchKey(b.companyId) === key;
    }).sort(function(x, y) { return (y.isDefault ? 1 : 0) - (x.isDefault ? 1 : 0); });
  },
  formatBankLine: function(b) {
    if (!b) return '';
    return (b.bankName || '') + ' - Current A/c: ' + (b.accountNumber || '') + ' (IFSC: ' + (b.ifscCode || '') + ', ' + (b.branch || b.branchName || '') + ')';
  },
  getCompanyBankLine: function(companyId) {
    return this.formatBankLine(this.getCompanyBankAccounts(companyId)[0]);
  },
  // The bank line a document should print for this company. Keeps the
  // chosen line when it is this company's account (or free text that
  // matches no account in Master Data); swaps in this company's default
  // when the chosen line is ANOTHER company's account (e.g. an Aditya
  // invoice saved with a Measure DI account). '' = no account known.
  // Fills an Invoice/Quotation "Bank details" dropdown with the given
  // company's accounts only (keeps the current choice if it is still
  // there). Empty Master Data keeps the old built-in sample list for the
  // default company (offline mode).
  populateCompanyBankSelect: function(selectId, companyId) {
    var sel = typeof document !== 'undefined' && document.getElementById(selectId);
    if (!sel) return;
    var self = this;
    var prev = sel.value;
    var banks = this.getCompanyBankAccounts(companyId);
    var masterEmpty = (this.getCollection('bankDetailsMaster') || []).length === 0;
    if (masterEmpty && (companyId || this.getDefaultCompanyId()) === this.getDefaultCompanyId()) {
      banks = [
        { bankName: 'HDFC Bank', accountNumber: '50200049283719', ifscCode: 'HDFC0000123', branchName: 'Guindy, Chennai', isDefault: true },
        { bankName: 'State Bank of India', accountNumber: '39281726351', ifscCode: 'SBIN0001824', branchName: 'Industrial Estate, Chennai' },
        { bankName: 'ICICI Bank', accountNumber: '001105029384', ifscCode: 'ICIC0000011', branchName: 'Nandanam, Chennai' }
      ];
    }
    sel.innerHTML = '';
    // Plain note under the box: the searchable dropdown hides an empty-value
    // option and just says "No results found", which told the team nothing.
    var noteId = selectId + '-none-note';
    var note = document.getElementById(noteId);
    if (!note && !banks.length) {
      note = document.createElement('p');
      note.id = noteId;
      note.className = 'mt-1 text-[11px] font-semibold text-rose-600';
      var anchorEl = (sel.tomselect && sel.tomselect.wrapper) ? sel.tomselect.wrapper : sel;
      if (anchorEl.parentNode) anchorEl.parentNode.insertBefore(note, anchorEl.nextSibling);
    }
    if (note) {
      var coName = (this.getCompanyById(companyId || this.getDefaultCompanyId()) || {}).name || 'this company';
      note.textContent = banks.length ? '' : ('No bank account found for ' + coName + '. Add it in Master Data > Company Bank Account (pick this company there).');
      note.classList.toggle('hidden', !!banks.length);
    }
    if (!banks.length) {
      var none = document.createElement('option');
      none.value = '';
      none.innerText = '- No bank account for this company yet (add it in Master Data > Company Bank Account) -';
      sel.appendChild(none);
      return;
    }
    banks.forEach(function(b) {
      var opt = document.createElement('option');
      opt.value = self.formatBankLine(b);
      opt.innerText = (b.bankName || '') + ' - ' + (b.accountNumber || '') + ' (' + (b.branch || b.branchName || 'Primary') + ')';
      sel.appendChild(opt);
    });
    var keep = prev && Array.prototype.some.call(sel.options, function(o) { return o.value === prev; });
    sel.value = keep ? prev : sel.options[0].value;
  },
  resolveBankLineForCompany: function(companyId, chosenLine) {
    var own = this.getCompanyBankAccounts(companyId);
    var all = this.getCollection('bankDetailsMaster') || [];
    var line = chosenLine || '';
    function has(b) { return b.accountNumber && line.indexOf(String(b.accountNumber)) !== -1; }
    if (line && own.some(has)) return line;
    if (line && !all.some(has)) return line;
    return own.length ? this.formatBankLine(own[0]) : '';
  },

  getCompanyById: function(companyId) {
    var companies = this.getCollection('companyMaster') || [];
    var found = companyId && companies.find(function(c) { return c.id === companyId; });
    if (!found && companies.length === 0 && companyId === 'company_aditya') {
      return Object.assign({}, this._FALLBACK_ADITYA);
    }
    return found
      || companies.find(function(c) { return c.id === 'company_measuredi'; })
      || Object.assign({}, this._FALLBACK_COMPANY);
  },

  getDefaultCompanyId: function() {
    return 'company_measuredi';
  },

  // Small "MDI" / "ADI" tag shown next to a Lead/Quotation/Order/Invoice
  // number on every list, so which company a record belongs to is
  // visible at a glance. Blank companyId = Measure DI (the default).
  companyBadgeHtml: function(companyId) {
    var c = this.getCompanyById(companyId || this.getDefaultCompanyId());
    var code = String((c && c.numberCode) || 'MDI').replace(/[^A-Za-z0-9]/g, '');
    var name = String((c && c.name) || 'Measure DI').replace(/[<>"&]/g, '');
    var isMdi = (c && c.id) === 'company_measuredi';
    var cls = isMdi ? 'bg-sky-100 text-sky-800 border-sky-300' : 'bg-orange-100 text-orange-800 border-orange-300';
    return '<span class="inline-block align-middle px-1.5 py-0.5 rounded border text-[9px] font-black tracking-wide ' + cls + '" title="' + name + '">' + code + '</span>';
  },

  // Active companies for dropdowns/templates. Falls back to the built-in
  // pair (same values js/seed-data.js seeds) if companyMaster hasn't
  // loaded yet, so a template or dropdown is never missing Aditya.
  _FALLBACK_ADITYA: {
    id: 'company_aditya',
    name: 'Aditya Technologies',
    legalName: 'RAVICHANDRAN RAMANATHAN',
    tradeName: 'ADITYA TECHNOLOGIES',
    proprietorName: 'Ravichandran Ramanathan',
    constitution: 'Proprietorship',
    gstin: '33ABEPR5421P1ZD',
    address: 'No.20, 1, 12th Avenue, Vaigai Colony, Ashok Nagar, Chennai, Tamil Nadu 600083',
    logoPath: '/img/logo-aditya.jpg',
    numberCode: 'ADI',
    signatoryName: 'M. Ravichandran',
    signatoryTitle: 'Proprietor',
    isActive: true
  },
  getActiveCompanies: function() {
    var list = (this.getCollection('companyMaster') || []).filter(function(c) { return c.isActive !== false; });
    if (list.length === 0) list = [Object.assign({}, this._FALLBACK_COMPANY), Object.assign({}, this._FALLBACK_ADITYA)];
    return list;
  },

  // Turns whatever a person typed in a bulk-upload "company" cell into a
  // real companyId. Forgiving on purpose: "Measure DI", "measuredi",
  // "MDI", "Aditya", "aditya technologies", "ADI" or the raw id all work.
  // Returns null when nothing matches (caller decides what to do).
  resolveCompanyIdFromText: function(text) {
    if (text === undefined || text === null) return null;
    var raw = String(text).trim();
    if (!raw) return null;
    function simplify(v) { return String(v || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
    var t = simplify(raw);
    var companies = this.getActiveCompanies();
    for (var i = 0; i < companies.length; i++) {
      var c = companies[i];
      var keys = [c.id, c.name, c.tradeName, c.legalName, c.numberCode].map(simplify).filter(Boolean);
      if (keys.indexOf(t) !== -1) return c.id;
    }
    // Loose match on the start of the company's short name, so "Aditya",
    // "Adithya", "Aditya Tech" or "Measure" still land on the right one -
    // used only when exactly one company matches.
    if (t.length >= 4) {
      var hits = companies.filter(function(c) {
        var first = simplify(String(c.name || '').split(/\s+/)[0]);
        return first.length >= 4 && first.substring(0, 4) === t.substring(0, 4);
      });
      if (hits.length === 1) return hits[0].id;
    }
    return null;
  },

  // ============ COMPANY LOCK RULE (owner's decision 2026-12-10, "Option B") ==
  // A record's company (Measure DI / Aditya) can be changed freely while it's
  // a Lead or Quotation. The moment an Order is BOOKED against it (the
  // customer's PO is addressed to one legal entity), it's locked on every
  // screen - Lead, Quotation, Order, Invoice. Only Super Admin/Admin can
  // still correct a genuine mistake, via Data Center > Change Company of
  // Old Records (preview + Audit Trail; issued Tax Invoices never move).
  // An Order that was Rejected doesn't count as booked.
  _isLiveOrder: function(o) {
    return !!o && ['Rejected', 'Cancelled'].indexOf(o.status || '') === -1;
  },

  // Returns null if the company can still be changed, otherwise
  // { reason: '...' } describing why it's locked.
  getSalesCompanyLock: function(col, record) {
    if (!record || !record.id) return null; // brand-new record: never locked
    var self = this;
    var orders = (this.getCollection('orders') || []).filter(function(o) { return self._isLiveOrder(o); });
    function orderLabel(o) { return o.poNumber || o.orderId || o.id; }
    if (col === 'orders') {
      return { reason: 'Order already booked - company is fixed.' };
    }
    if (col === 'invoices') {
      return { reason: 'Invoice already raised - company is fixed.' };
    }
    if (col === 'quotations') {
      var qKeys = [record.id, record.quoteNumber].filter(Boolean);
      var o = orders.find(function(x) { return (x.quotationId && qKeys.indexOf(x.quotationId) !== -1) || (record.convertedOrderId && x.id === record.convertedOrderId); });
      return o ? { reason: 'Order ' + orderLabel(o) + ' is booked against this quotation - company is fixed.' } : null;
    }
    if (col === 'leads') {
      var lKeys = [record.id, record.leadNumber].filter(Boolean);
      var quoteKeys = [];
      (this.getCollection('quotations') || []).forEach(function(q) {
        if (q.leadId && lKeys.indexOf(q.leadId) !== -1) { quoteKeys.push(q.id); if (q.quoteNumber) quoteKeys.push(q.quoteNumber); }
      });
      var lo = orders.find(function(x) {
        return (x.leadId && lKeys.indexOf(x.leadId) !== -1) || (x.quotationId && quoteKeys.indexOf(x.quotationId) !== -1);
      });
      return lo ? { reason: 'Order ' + orderLabel(lo) + ' is booked for this lead - company is fixed.' } : null;
    }
    return null;
  },

  // Quotations of a Lead that the client has already received (so a
  // company change needs a revised quotation sent to them).
  getSentQuotationsOfLead: function(lead) {
    if (!lead) return [];
    var lKeys = [lead.id, lead.leadNumber].filter(Boolean);
    return (this.getCollection('quotations') || []).filter(function(q) {
      return q.leadId && lKeys.indexOf(q.leadId) !== -1 && (q.status === 'Sent to Customer' || !!q.sentAt || !!q.sentToClientAt);
    });
  },

  // After a Lead's company is changed (only possible while unlocked),
  // carry it down to that Lead's Quotations so the chain stays together.
  // Reuses the Change Company plan logic; returns the number moved.
  cascadeLeadCompanyChange: function(leadId, newCompanyId) {
    var plan = this.buildCompanyReassignPlan([{ type: 'lead', id: leadId }], newCompanyId);
    plan.changes = plan.changes.filter(function(c) { return c.col !== 'leads'; });
    plan.changes.forEach(function(c) { c.kind = c.kind + ' (follows its Lead)'; });
    if (plan.changes.length === 0) return Promise.resolve(0);
    return this.applyCompanyReassignPlan(plan);
  },

  // Shared UI helper: disable/enable a company <select> and show the
  // reason underneath (creates a small note element if needed).
  applyCompanySelectLock: function(selectId, lock) {
    var sel = document.getElementById(selectId);
    if (!sel) return;
    sel.disabled = !!lock;
    sel.classList.toggle('opacity-60', !!lock);
    sel.classList.toggle('cursor-not-allowed', !!lock);
    if (sel.tomselect) { try { lock ? sel.tomselect.disable() : sel.tomselect.enable(); } catch (e) {} }
    var noteId = selectId + '-lock-note';
    var note = document.getElementById(noteId);
    if (!note) {
      note = document.createElement('p');
      note.id = noteId;
      note.className = 'mt-1 text-[10px] font-semibold text-amber-400';
      var anchorEl = (sel.tomselect && sel.tomselect.wrapper) ? sel.tomselect.wrapper : sel;
      anchorEl.parentNode.insertBefore(note, anchorEl.nextSibling);
    }
    note.textContent = lock ? ('🔒 Locked - ' + lock.reason + ' (Admin can correct via Data Center > Change Company.)') : '';
    note.classList.toggle('hidden', !lock);
  },

  // ============ CHANGE COMPANY OF OLD RECORDS (Data Center tool) ============
  // Admin picks starting records (a Lead, or a Quotation/Invoice with no
  // Lead) and a target company; everything made from them moves with them:
  //   Lead -> its Quotations -> their Orders -> those Orders' Invoices.
  // Document numbers are never changed (already sent to clients).
  // Issued Tax Invoices are NEVER moved: they were raised under a GSTIN
  // and are in Tally/GST returns - they're listed as "skipped" instead
  // (fix = credit note + fresh invoice, an accounting decision).

  // An invoice is safe to move only while it's still internal: any
  // Proforma, or a Tax Invoice that hasn't been approved/issued yet.
  isInvoiceCompanyChangeable: function(inv) {
    if (!inv) return false;
    if (inv.invoiceType === 'Proforma Invoice') return true;
    return ['Draft', 'Pending Senior Approval', 'Rejected'].indexOf(inv.status || '') !== -1;
  },

  // Starting points shown in the picker: every Lead, plus Quotations whose
  // Lead can't be found and Invoices with no linked Order (old records
  // entered without the full chain), so nothing is unreachable.
  getCompanyReassignRoots: function() {
    var self = this;
    var leads = this.getCollection('leads') || [];
    var quotes = this.getCollection('quotations') || [];
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];
    var leadKeys = {};
    leads.forEach(function(l) { leadKeys[l.id] = 1; if (l.leadNumber) leadKeys[l.leadNumber] = 1; });
    var orderKeys = {};
    orders.forEach(function(o) { orderKeys[o.id] = 1; if (o.orderId) orderKeys[o.orderId] = 1; });
    var roots = [];
    leads.forEach(function(l) {
      roots.push({ type: 'lead', col: 'leads', id: l.id, number: l.leadNumber || l.id, customer: l.customerName || '', date: l.createdDate || '', companyId: l.companyId || self.getDefaultCompanyId() });
    });
    quotes.forEach(function(q) {
      if (q.leadId && leadKeys[q.leadId]) return;
      roots.push({ type: 'quotation', col: 'quotations', id: q.id, number: q.quoteNumber || q.id, customer: q.customerName || '', date: q.createdDate || '', companyId: q.companyId || self.getDefaultCompanyId() });
    });
    invoices.forEach(function(inv) {
      if (inv.orderId && orderKeys[inv.orderId]) return;
      roots.push({ type: 'invoice', col: 'invoices', id: inv.id, number: inv.invoiceNumber || inv.id, customer: inv.customerName || '', date: inv.invoiceDate || '', companyId: inv.companyId || self.getDefaultCompanyId() });
    });
    return roots;
  },

  // Works out exactly what would change - nothing is saved here.
  // roots: [{type:'lead'|'quotation'|'invoice', id}]
  // Returns { changes: [...], skipped: [...], unchanged: n }.
  buildCompanyReassignPlan: function(roots, targetCompanyId) {
    var self = this;
    var leads = this.getCollection('leads') || [];
    var quotes = this.getCollection('quotations') || [];
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];
    var seen = {};
    var plan = { changes: [], skipped: [], unchanged: 0 };

    function consider(col, rec, number, kind) {
      var key = col + '|' + rec.id;
      if (seen[key]) return;
      seen[key] = 1;
      var from = rec.companyId || self.getDefaultCompanyId();
      var entry = { col: col, kind: kind, id: rec.id, number: number || rec.id, customer: rec.customerName || '', from: from, to: targetCompanyId };
      if (from === targetCompanyId) { plan.unchanged++; return; }
      if (col === 'invoices' && !self.isInvoiceCompanyChangeable(rec)) {
        entry.reason = 'Issued ' + (rec.invoiceType || 'Tax Invoice') + ' (status: ' + (rec.status || '-') + ') - already in accounts/GST. Not moved: needs a credit note + fresh invoice if it really belongs to the other company.';
        plan.skipped.push(entry);
        return;
      }
      plan.changes.push(entry);
    }
    function invoicesOfOrder(o) {
      invoices.filter(function(inv) { return inv.orderId && (inv.orderId === o.id || inv.orderId === o.orderId); })
        .forEach(function(inv) { consider('invoices', inv, inv.invoiceNumber, 'Invoice'); });
    }
    function cascadeOrder(o) { consider('orders', o, o.poNumber || o.orderId, 'Order'); invoicesOfOrder(o); }
    function cascadeQuote(q) {
      consider('quotations', q, q.quoteNumber, 'Quotation');
      orders.filter(function(o) { return o.quotationId && (o.quotationId === q.id || o.quotationId === q.quoteNumber); }).forEach(cascadeOrder);
    }

    (roots || []).forEach(function(r) {
      if (r.type === 'lead') {
        var l = leads.find(function(x) { return x.id === r.id; });
        if (!l) return;
        consider('leads', l, l.leadNumber, 'Lead');
        var lKeys = [l.id, l.leadNumber].filter(Boolean);
        quotes.filter(function(q) { return q.leadId && lKeys.indexOf(q.leadId) !== -1; }).forEach(cascadeQuote);
        // A direct Order made from this Lead with no Quotation in between
        orders.filter(function(o) { return o.leadId && lKeys.indexOf(o.leadId) !== -1; }).forEach(cascadeOrder);
      } else if (r.type === 'quotation') {
        var q = quotes.find(function(x) { return x.id === r.id; });
        if (q) cascadeQuote(q);
      } else if (r.type === 'invoice') {
        var inv = invoices.find(function(x) { return x.id === r.id; });
        if (inv) consider('invoices', inv, inv.invoiceNumber, 'Invoice');
      }
    });
    return plan;
  },

  // Saves a plan from buildCompanyReassignPlan. Changes ONLY companyId on
  // each record (whole record re-saved, the same way the forms do), and
  // writes one Audit Trail entry per record. Returns a Promise of the
  // number of records changed.
  applyCompanyReassignPlan: function(plan) {
    var self = this;
    var saves = [];
    (plan && plan.changes || []).forEach(function(ch) {
      var items = self.getCollection(ch.col) || [];
      var rec = items.find(function(x) { return x.id === ch.id; });
      if (!rec) return;
      var updated = Object.assign({}, rec, { companyId: ch.to, updatedAt: new Date().toISOString() });
      saves.push(Promise.resolve(self.saveRecord(ch.col, updated)).catch(function(e) { console.warn('Company change save failed', ch, e); }));
      if (self.logAudit) {
        self.logAudit(ch.col, ch.id, 'Company Changed',
          ch.kind + ' ' + ch.number + ' moved from ' + self.getCompanyById(ch.from).name + ' to ' + self.getCompanyById(ch.to).name + ' (Data Center - Change Company tool)',
          { companyId: ch.from }, { companyId: ch.to });
      }
    });
    return Promise.all(saves).then(function() { return saves.length; });
  },

  // Bulk upload (Data Center) for the sales chain: decides each row's
  // companyId. Order of preference:
  //   1. the row's own "company" cell (or legacy "companyId" column);
  //   2. blank -> same company as the linked parent record already in
  //      the app (Quotation -> its Lead; Order -> its Quotation, else
  //      its Lead; Invoice -> its Order), so the chain stays consistent;
  //   3. otherwise Measure DI, the default.
  // Never blocks a row. Returns a short note when something needs the
  // person's attention (unrecognised company text, or a company that
  // differs from the linked parent's), for the upload summary.
  SALES_CHAIN_COLLECTIONS: ['leads', 'quotations', 'orders', 'invoices'],
  // Bulk-upload templates that carry a "company" column but are not part
  // of the Lead -> Quotation -> Order -> Invoice chain (added 2026-12-11).
  BULK_COMPANY_EXTRA_COLLECTIONS: ['amcQuotations', 'amcOrders', 'amcInvoices', 'amcContracts', 'serviceTickets'],

  resolveBulkRecordCompany: function(colName, record) {
    if (!record || (this.SALES_CHAIN_COLLECTIONS.indexOf(colName) === -1 && this.BULK_COMPANY_EXTRA_COLLECTIONS.indexOf(colName) === -1)) return null;
    var self = this;
    var typed = record.company !== undefined && record.company !== '' ? record.company : (record.companyName || record.companyId || '');
    delete record.company;
    delete record.companyName;
    var label = record.leadNumber || record.quoteNumber || record.orderId || record.invoiceNumber || record.ticketNumber || record.contractNumber || record.customerName || 'a row';

    function findIn(collection, value, fields) {
      if (!value) return null;
      var v = String(value).trim();
      return (self.getCollection(collection) || []).find(function(r) {
        return fields.some(function(f) { return r[f] && String(r[f]).trim() === v; });
      }) || null;
    }
    var parent = null;
    if (colName === 'quotations') {
      parent = findIn('leads', record.leadId, ['id', 'leadNumber']);
    } else if (colName === 'orders') {
      parent = findIn('quotations', record.quotationId, ['id', 'quoteNumber']) || findIn('leads', record.leadId, ['id', 'leadNumber']);
    } else if (colName === 'invoices') {
      parent = findIn('orders', record.orderId, ['id', 'orderId']);
    } else if (colName === 'amcInvoices') {
      parent = findIn('amcOrders', record.orderRef, ['id', 'orderNumber', 'customerPo']);
    }
    var parentCompanyId = parent ? (parent.companyId || this.getDefaultCompanyId()) : null;

    var note = null;
    var resolved = this.resolveCompanyIdFromText(typed);
    if (typed && !resolved) {
      resolved = parentCompanyId || this.getDefaultCompanyId();
      note = label + ': company "' + typed + '" not recognised - saved as ' + this.getCompanyById(resolved).name + '.';
    } else if (!resolved) {
      resolved = parentCompanyId || this.getDefaultCompanyId();
    } else if (parentCompanyId && parentCompanyId !== resolved) {
      note = label + ': saved as ' + this.getCompanyById(resolved).name + ', but its linked record belongs to ' + this.getCompanyById(parentCompanyId).name + ' - please check.';
    }
    record.companyId = resolved;
    return note;
  },

  // Shared Company filter (Dashboard + Performance pages). Persisted so a
  // choice made on one filtered page carries over to the next, the same
  // way the existing date-range presets already work - stored under one
  // shared key rather than per-page, deliberately.
  _COMPANY_FILTER_KEY: 'selectedCompanyFilter',
  getSelectedCompany: function() {
    try {
      return localStorage.getItem(this._COMPANY_FILTER_KEY) || 'All';
    } catch (e) { return 'All'; }
  },
  setSelectedCompany: function(companyId) {
    try { localStorage.setItem(this._COMPANY_FILTER_KEY, companyId || 'All'); } catch (e) {}
  },

  // Fills a <select id="selectId"> with "All Companies" + every active
  // company, and restores whatever was last selected (here or on another
  // filtered page) - the one piece of markup every Company-filtered page
  // repeats identically, so each page's own JS just calls this once
  // instead of re-deriving it.
  populateCompanySelect: function(selectId) {
    var sel = document.getElementById(selectId);
    if (!sel) return;
    var companies = typeof this.getActiveCompanies === 'function'
      ? this.getActiveCompanies()
      : (this.getCollection('companyMaster') || []).filter(function(c) { return c.isActive !== false; });
    sel.innerHTML = '<option value="All">All Companies</option>' + companies.map(function(c) {
      return '<option value="' + c.id + '">' + c.name + '</option>';
    }).join('');
    var saved = this.getSelectedCompany();
    var target = (saved && (saved === 'All' || companies.some(function(c) { return c.id === saved; }))) ? saved : 'All';
    // If the searchable-dropdown enhancer already wrapped this select,
    // refresh its option list so the new options actually show.
    if (sel.tomselect && typeof sel.tomselect.sync === 'function') {
      try {
        var ts = sel.tomselect;
        ts.clearOptions();
        // Re-add in the <select>'s own order ("All Companies" first).
        Array.prototype.forEach.call(sel.options, function(o) {
          if (o.value) ts.addOption({ value: o.value, text: o.text });
        });
        ts.refreshOptions(false);
        ts.setValue(target, true);
      } catch (e) { /* plain select fallback below */ }
    }
    sel.value = target;
  },

  // For the Leads/Quotations/Orders/Invoices list pages: fills the page's
  // Company filter dropdown the first time it's needed (so no separate
  // init call is required) and returns what it currently shows. Reads the
  // dropdown rather than the saved choice, so a page can temporarily show
  // "All" (e.g. an approval link jumping to one record) without changing
  // the user's saved preference.
  readCompanyFilter: function(selectId) {
    var sel = document.getElementById(selectId);
    if (!sel) return 'All';
    // A marker, not options.length: the searchable-dropdown enhancer can
    // already have put a placeholder option in an "empty" select.
    if (sel.getAttribute('data-company-filled') !== '1') {
      this.populateCompanySelect(selectId);
      sel.setAttribute('data-company-filled', '1');
    }
    return sel.value || 'All';
  },

  // ---- AOP (Annual Operating Plan) targets, overall and per company ----
  // One shared source of truth for the AOP Configuration page, the
  // Executive Dashboard and the K-30 Rollup (the Dashboard used to carry
  // its own hard-coded numbers that ignored saved targets).
  //
  // Storage: the per-FY "benchmark" record in aopTargets (the one with
  // companyTarget / verticalTargets) may also carry
  //   companySplit: { company_measuredi: { total, verticals: {...} },
  //                   company_aditya:    { total, verticals: {...} } }
  // added 2026-12-10 when the owner asked for separate targets per company.
  AOP_VERTICALS: ['Sales', 'Service/Parts', 'Projects'],

  // Built-in benchmarks used only when nothing has been saved for a FY.
  AOP_FY_DEFAULTS: {
    '2024-25': { company: 80000000, sales: 20000000, service: 60000000, projects: 0, sub: 'Full Year Target (12 Months)' },
    '2025-26': { company: 100000000, sales: 25000000, service: 75000000, projects: 0, sub: 'Full Year Target (12 Months)' },
    '2026-27': { company: 66666667, sales: 16666667, service: 50000000, projects: 0, sub: '4 Months Pro-Rata Target (Apr-Jul)' },
    '2027-28': { company: 0, sales: 0, service: 0, projects: 0, sub: 'Not yet set - awaiting FY27-28 target finalization' },
    'All':     { company: 246666667, sales: 61666667, service: 185000000, projects: 0, sub: 'Combined All FYs Target' }
  },

  getAopBenchmarkRecord: function(fy) {
    var aop = this.getCollection('aopTargets') || [];
    return aop.find(function(a) {
      return a.financialYear === fy && (a.companyTarget !== undefined || a.verticalTargets !== undefined);
    }) || null;
  },

  // Whole-group target for a FY (or 'All') - same rules the AOP page has
  // always used: saved benchmark record > Top Sheet line items > defaults.
  _getAopOverall: function(fy) {
    var aop = this.getCollection('aopTargets') || [];
    // A future FY with nothing saved shows 0 / "Not yet set" (2026-12-26) -
    // it used to fall back to FY 2025-26's Rs 10 Cr benchmark.
    var def = this.AOP_FY_DEFAULTS[fy] || { company: 0, sales: 0, service: 0, projects: 0, sub: 'Not yet set - awaiting FY ' + fy + ' target finalization' };
    var inFy = function(a) { return fy === 'All' || a.financialYear === fy; };
    var res = {
      company: def.company,
      verticals: { 'Sales': def.sales, 'Service/Parts': def.service, 'Projects': def.projects },
      sub: def.sub,
      isCustomSet: false
    };
    var custom = aop.find(function(a) { return inFy(a) && (a.companyTarget !== undefined || a.verticalTargets !== undefined); });
    if (custom) {
      res.isCustomSet = custom.companyTarget !== undefined;
      if (custom.companyTarget !== undefined) res.company = Number(custom.companyTarget) || 0;
      if (custom.verticalTargets) {
        this.AOP_VERTICALS.forEach(function(v) {
          if (custom.verticalTargets[v] !== undefined) res.verticals[v] = Number(custom.verticalTargets[v]) || 0;
        });
      }
    } else {
      var companyItem = aop.find(function(a) { return inFy(a) && a.lineItem && a.lineItem.indexOf('Company Total') !== -1; });
      if (companyItem && companyItem.annualTarget) res.company = Number(companyItem.annualTarget) || 0;
      var salesItem = aop.find(function(a) { return inFy(a) && a.lineItem === 'Sales Vertical Revenue'; });
      if (salesItem && salesItem.annualTarget) res.verticals['Sales'] = Number(salesItem.annualTarget) || 0;
      var serviceItem = aop.find(function(a) { return inFy(a) && a.lineItem && a.lineItem.indexOf('Service/Parts') !== -1; });
      if (serviceItem && serviceItem.annualTarget) res.verticals['Service/Parts'] = Number(serviceItem.annualTarget) || 0;
    }
    if (fy === 'All') {
      var sum = 0;
      aop.forEach(function(a) {
        if (a.lineItem && a.lineItem.indexOf('Company Total') !== -1) sum += (Number(a.annualTarget) || 0);
      });
      if (sum > 0) res.company = sum;
    }
    return res;
  },

  // Target for one FY (or 'All') and one company (or 'All').
  // Returns { company, verticals: {Sales, Service/Parts, Projects}, sub,
  //           isCustomSet, splitSet, verticalsEstimated }.
  // For a single company with no split saved yet: company = 0 and
  // splitSet = false, so pages say "not set" rather than show the whole
  // group's number as if it belonged to one company. If the company's
  // total is set but its own vertical targets aren't, the verticals are
  // estimated from the group's vertical mix (verticalsEstimated = true).
  getAopTargets: function(fy, companyId) {
    var self = this;
    var overall = this._getAopOverall(fy);
    if (!companyId || companyId === 'All') {
      overall.splitSet = true;
      overall.verticalsEstimated = false;
      return overall;
    }
    var aop = this.getCollection('aopTargets') || [];
    var records = aop.filter(function(a) {
      return (fy === 'All' || a.financialYear === fy) && a.companySplit && a.companySplit[companyId] &&
        a.companySplit[companyId].total !== undefined && a.companySplit[companyId].total !== null && a.companySplit[companyId].total !== '';
    });
    var res = {
      company: 0,
      verticals: { 'Sales': 0, 'Service/Parts': 0, 'Projects': 0 },
      sub: overall.sub,
      isCustomSet: records.length > 0,
      splitSet: records.length > 0,
      verticalsEstimated: false
    };
    records.forEach(function(rec) {
      var part = rec.companySplit[companyId];
      var total = Number(part.total) || 0;
      res.company += total;
      var hasOwnVerticals = part.verticals && self.AOP_VERTICALS.some(function(v) { return part.verticals[v] !== undefined; });
      if (hasOwnVerticals) {
        self.AOP_VERTICALS.forEach(function(v) { res.verticals[v] += Number(part.verticals[v]) || 0; });
      } else {
        // Estimate from this FY's group vertical mix.
        var grp = self._getAopOverall(rec.financialYear);
        var grpVertSum = self.AOP_VERTICALS.reduce(function(s, v) { return s + (Number(grp.verticals[v]) || 0); }, 0);
        self.AOP_VERTICALS.forEach(function(v) {
          res.verticals[v] += grpVertSum > 0 ? Math.round(total * (Number(grp.verticals[v]) || 0) / grpVertSum) : 0;
        });
        res.verticalsEstimated = true;
      }
    });
    if (!res.splitSet) res.sub = 'Company split not set yet for ' + (fy === 'All' ? 'any FY' : 'FY ' + fy);
    return res;
  },

  // '2026-27' -> '2025-26'
  getPreviousFinancialYear: function(fy) {
    var m = /^(\d{4})-(\d{2})$/.exec(fy || '');
    if (!m) return null;
    var start = parseInt(m[1], 10) - 1;
    var end = (start + 1) % 100;
    return start + '-' + (end < 10 ? '0' + end : end);
  },

  // Won-order value per company for one FY - the basis for "last year's
  // share" when splitting a new year's target. Orders with no companyId
  // count as Measure DI (same rule as everywhere else).
  getWonOrderShareByCompany: function(fy) {
    var self = this;
    var orders = this.getRevenueOrders(); // normal + AMC orders (2026-12-11)
    var byCompany = {};
    var total = 0;
    orders.forEach(function(o) {
      if (!self.isOrderWon(o)) return;
      var ordFy = typeof getFinancialYear === 'function' ? getFinancialYear(self.getOrderDate(o)) : null;
      if (ordFy !== fy) return;
      var val = Number(o.orderValue) || 0;
      var cid = o.companyId || 'company_measuredi';
      byCompany[cid] = (byCompany[cid] || 0) + val;
      total += val;
    });
    return { fy: fy, byCompany: byCompany, total: total };
  },

  // For records that carry their OWN companyId directly (Leads,
  // Quotations, Orders, Invoices, AMC*). A record with no companyId at
  // all (saved before multi-company existed) is treated as Measure DI,
  // matching getCompanyById's own fallback above.
  filterRecordsByCompany: function(records, companyId) {
    var selected = companyId || this.getSelectedCompany();
    if (!Array.isArray(records) || selected === 'All') return records || [];
    return records.filter(function(r) { return (r.companyId || 'company_measuredi') === selected; });
  },

  // For records that have no company of their own (attendance, DWM,
  // KRA/AOP targets, commitments, reviews, training log, ...) but DO
  // carry an employeeId - looks up which company that employee is
  // tagged under (Employees page) and filters by that instead. Returns
  // the input unchanged for "All" or when companyId can't be resolved
  // (e.g. a contractor/employeeId not found - never silently hides a
  // record just because of a lookup miss).
  filterRecordsByEmployeeCompany: function(records, companyId, employeeIdField) {
    var selected = companyId || this.getSelectedCompany();
    if (!Array.isArray(records) || selected === 'All') return records || [];
    var field = employeeIdField || 'employeeId';
    var employees = this.getCollection('employees') || [];
    var companyByEmpId = {};
    employees.forEach(function(e) { companyByEmpId[e.employeeId] = e.companyId || 'company_measuredi'; });
    return records.filter(function(r) {
      var empId = r[field];
      var empCompany = empId && Object.prototype.hasOwnProperty.call(companyByEmpId, empId) ? companyByEmpId[empId] : null;
      return empCompany === null ? true : empCompany === selected;
    });
  },

  // Same idea as filterRecordsByEmployeeCompany, for a record that lists
  // SEVERAL employees instead of one (e.g. a Training Log session's
  // attendeeEmployeeIds) - keeps the record for the selected company if
  // ANY attendee belongs to it, so a mixed-company session is never
  // silently hidden from either company's view.
  filterRecordsByAnyAttendeeCompany: function(records, companyId, attendeeIdsField) {
    var selected = companyId || this.getSelectedCompany();
    if (!Array.isArray(records) || selected === 'All') return records || [];
    var field = attendeeIdsField || 'attendeeEmployeeIds';
    var employees = this.getCollection('employees') || [];
    var companyByEmpId = {};
    employees.forEach(function(e) { companyByEmpId[e.employeeId] = e.companyId || 'company_measuredi'; });
    return records.filter(function(r) {
      var ids = r[field];
      if (!Array.isArray(ids) || ids.length === 0) return true;
      return ids.some(function(empId) {
        var empCompany = Object.prototype.hasOwnProperty.call(companyByEmpId, empId) ? companyByEmpId[empId] : null;
        return empCompany === null || empCompany === selected;
      });
    });
  },

  // Standard 15-character GSTIN format: 2-digit state code, 10-char PAN,
  // 1-digit entity number, 'Z' by default, 1 checksum character.
  isValidGstin: function(gstin) {
    if (!gstin) return false;
    return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(gstin).trim().toUpperCase());
  },

  // The first 2 digits of a GSTIN are the GST state code (e.g. "33" =
  // Tamil Nadu) - used to tell intra-state (CGST+SGST) apart from
  // inter-state (IGST) supply without asking a human to remember which
  // one applies. Returns null for a blank/malformed GSTIN rather than
  // guessing, so callers can fall back to leaving things as they are.
  gstStateCode: function(gstin) {
    return this.isValidGstin(gstin) ? String(gstin).trim().toUpperCase().slice(0, 2) : null;
  },

  // Invoice/Proforma numbering is kept as one continuous GST-compliant
  // sequence per legal entity, not shared across companies - each company's
  // own tax filings need their own unbroken number range. Measure DI keeps
  // its original unprefixed format (INV/2026-27/xxx) for continuity with
  // numbers already issued; any other company gets its numberCode folded
  // into the prefix, which is all that's needed since the max-scan below
  // already only counts invoices whose number starts with that exact prefix.
  generateNextInvoiceNumber: function(isProforma, companyId) {
    var invoices = this.getCollection('invoices') || [];
    var company = this.getCompanyById(companyId);
    var code = company && company.numberCode && company.numberCode !== 'MDI' ? company.numberCode : null;
    var fy = this.docNumberFinancialYear();
    var prefix = code
      ? (isProforma ? 'PI/' + code + '/' + fy + '/' : 'INV/' + code + '/' + fy + '/')
      : (isProforma ? 'PI/' + fy + '/' : 'INV/' + fy + '/');
    var maxNum = 0;
    invoices.forEach(function(inv) {
      if (inv.invoiceNumber && inv.invoiceNumber.indexOf(prefix) === 0) {
        var numPart = parseInt(inv.invoiceNumber.replace(prefix, ''), 10);
        if (!isNaN(numPart) && numPart > maxNum) maxNum = numPart;
      }
    });
    return prefix + String(maxNum + 1).padStart(3, '0');
  },

  convertProformaToTaxInvoice: function(proformaId, approvedByRole, approvedByName) {
    var invoices = this.getCollection('invoices') || [];
    var proforma = invoices.find(function(inv) { return inv.id === proformaId; });
    if (!proforma) {
      return { success: false, error: "Proforma Invoice not found." };
    }

    if (proforma.invoiceType !== 'Proforma Invoice') {
      return { success: false, error: "Selected document is already a Tax Invoice." };
    }

    var nextTaxInvNumber = this.generateNextInvoiceNumber(false, proforma.companyId);
    var nowStr = getFormattedToday();

    // Clone items
    var newTaxInvoice = JSON.parse(JSON.stringify(proforma));
    newTaxInvoice.id = 'inv_' + Date.now();
    newTaxInvoice.invoiceNumber = nextTaxInvNumber;
    newTaxInvoice.invoiceType = 'Tax Invoice';
    newTaxInvoice.proformaReference = proforma.invoiceNumber;
    newTaxInvoice.proformaId = proforma.id;
    newTaxInvoice.invoiceDate = nowStr;
    // Same as raising a fresh invoice — this still requires the Primary
    // Approver's sign-off before it can be dispatched. No auto-approve
    // shortcut for any role.
    newTaxInvoice.status = 'Pending Senior Approval';
    newTaxInvoice.approvalInfo = null;
    newTaxInvoice.directorRatificationStatus = undefined;
    newTaxInvoice.emailDispatchHistory = [];

    // Mark original Proforma as Converted
    proforma.status = 'Converted to Tax Invoice';
    proforma.convertedTaxInvoiceId = newTaxInvoice.id;
    proforma.convertedTaxInvoiceNumber = nextTaxInvNumber;
    proforma.convertedAt = new Date().toISOString();

    this.saveRecord('invoices', proforma);
    this.saveRecord('invoices', newTaxInvoice);

    console.log("✅ Converted Proforma", proforma.invoiceNumber, "-> Tax Invoice", nextTaxInvNumber);
    return { success: true, taxInvoice: newTaxInvoice, proforma: proforma };
  },

  // Performance Guarantee (PG), Bank Guarantee (BG) & Warranty Retention Management
  getPgBgReceivables: function() {
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];
    var pgbgList = this.getCollection('pgbgReceivables') || [];

    // If pgbgReceivables collection is empty, automatically derive from orders and invoices with contract security terms
    if (pgbgList.length === 0) {
      var seedPgBg = [
        {
          id: 'pgbg_1',
          clientName: 'Tata Steel Limited - Kalinganagar Works',
          poNumber: 'TSL/2026/PO-8821',
          invoiceNumber: 'INV/2026-27/001',
          securityType: 'Performance Bank Guarantee (PBG)',
          guaranteeAmount: 480000,
          stipulatedPeriod: '12 Months Warranty from Commissioning',
          validFrom: '15/04/2025',
          releaseDueDate: '15/04/2026',
          status: 'Due Soon',
          isReleased: false,
          bankBranch: 'SBI Industrial Finance Guindy (BG #9021-PBG-2025)',
          remarks: '10% PBG against Blast Furnace Hot Metal scale contract.'
        },
        {
          id: 'pgbg_2',
          clientName: 'JSW Steel Limited - Vijayanagar Plant',
          poNumber: 'JSW/VIJ/CAPEX/4409',
          invoiceNumber: 'INV/2026-27/004',
          securityType: 'Contract Retention (10%)',
          guaranteeAmount: 325000,
          stipulatedPeriod: '18 Months Operational Performance Guarantee',
          validFrom: '10/05/2025',
          releaseDueDate: '10/11/2026',
          status: 'Active',
          isReleased: false,
          bankBranch: 'Contractual Retention withheld in client ledger',
          remarks: '10% Retention payable upon submission of Final Acceptance Certificate (FAC).'
        },
        {
          id: 'pgbg_3',
          clientName: 'Jindal Steel & Power Ltd (JSPL) - Angul',
          poNumber: 'JSPL/ANG/ORD/3012',
          invoiceNumber: 'INV/2025-26/089',
          securityType: 'Bank Guarantee (BG)',
          guaranteeAmount: 250000,
          stipulatedPeriod: '24 Months Warranty Period',
          validFrom: '20/01/2024',
          releaseDueDate: '20/01/2026',
          status: 'Overdue / Action Needed',
          isReleased: false,
          bankBranch: 'HDFC Bank Corporate Guindy (BG #HDFC-BG-8812)',
          remarks: 'Warranty expired on 20/01/2026. BG claim letter / surrender discharge note pending from client.'
        },
        {
          id: 'pgbg_4',
          clientName: 'Steel Authority of India Ltd (SAIL) - Bhilai Steel Plant',
          poNumber: 'SAIL/BSP/PO/99120',
          invoiceNumber: 'INV/2026-27/007',
          securityType: 'Performance Bank Guarantee (PBG)',
          guaranteeAmount: 620000,
          stipulatedPeriod: '12 Months Warranty + 3 Months Claim Period',
          validFrom: '01/06/2025',
          releaseDueDate: '01/09/2026',
          status: 'Active',
          isReleased: false,
          bankBranch: 'Canara Bank Commercial Chennai',
          remarks: 'PBG for Crane weighing systems installation and commissioning.'
        },
        {
          id: 'pgbg_5',
          clientName: 'Adani Ports & Special Economic Zone - Mundra',
          poNumber: 'APSEZ/MUN/2025/1102',
          invoiceNumber: 'INV/2025-26/044',
          securityType: 'Warranty Security Deposit',
          guaranteeAmount: 180000,
          stipulatedPeriod: '12 Months Warranty',
          validFrom: '10/02/2025',
          releaseDueDate: '10/02/2026',
          status: 'Overdue / Action Needed',
          isReleased: false,
          bankBranch: 'Client Security Deposit A/c',
          remarks: '12 months warranty completed. Refund release communication to be initiated with Adani Finance.'
        }
      ];

      this.saveCollection('pgbgReceivables', seedPgBg);
      pgbgList = seedPgBg;
    }

    // Recalculate dynamic days remaining and alert status
    var today = new Date();
    today.setHours(0,0,0,0);

    pgbgList.forEach(function(item) {
      if (item.isReleased) {
        item.status = 'Released / Collected';
        item.daysRemaining = 0;
        return;
      }

      var dueDate = parseDateDDMMYYYY(item.releaseDueDate);
      var diffDays = Math.ceil((dueDate - today) / (1000 * 60 * 60 * 24));
      item.daysRemaining = diffDays;

      if (diffDays < 0) {
        item.status = 'Overdue / Action Needed';
      } else if (diffDays <= 30) {
        item.status = 'Due Soon (< 30 Days)';
      } else {
        item.status = 'Active';
      }
    });

    return pgbgList;
  },

  releasePgBgSecurity: function(recordId, releaseData) {
    var pgbgList = this.getPgBgReceivables();
    var rec = pgbgList.find(function(it) { return it.id === recordId; });
    if (!rec) return { success: false, error: "PG/BG record not found." };

    rec.isReleased = true;
    rec.status = 'Released / Collected';
    rec.releasedDate = releaseData && releaseData.date ? releaseData.date : getFormattedToday();
    rec.releasedAmount = releaseData && releaseData.amount ? Number(releaseData.amount) : rec.guaranteeAmount;
    rec.releaseRef = releaseData && releaseData.ref ? releaseData.ref : 'BG-REL-' + Math.floor(100000 + Math.random() * 900000);
    rec.releaseRemarks = releaseData && releaseData.remarks ? releaseData.remarks : 'Discharge note received and original BG returned by client.';
    rec.updatedAt = new Date().toISOString();

    this.saveCollection('pgbgReceivables', pgbgList);
    return { success: true, record: rec };
  },

  // 2-Step Verification for Payment Collection (Staff Record -> Finance/Accounts Approval)
  verifyPaymentByAccounts: function(paymentId, approverName, approverRole) {
    var payments = this.getCollection('payments') || [];
    var p = payments.find(function(it) { return it.id === paymentId; });
    if (!p) return { success: false, error: "Payment record not found." };

    p.status = 'Cleared';
    p.verifiedByAccounts = true;
    p.accountsVerifiedAt = new Date().toISOString();
    p.accountsApproverName = approverName || 'Finance & Accounts Team';
    p.accountsApproverRole = approverRole || 'admin';
    p.updatedAt = new Date().toISOString();

    this.updateItem('payments', paymentId, p);

    // Synchronize invoice balance immediately so revenue dashboards and statements update
    if (p.invoiceId || p.invoiceNumber) {
      this.syncInvoicePaymentStatus(p.invoiceId || p.invoiceNumber);
    }

    return { success: true, payment: p };
  },

  sanitizeRecord: function(item) {
    if (!item || typeof item !== 'object') return {};
    var sanitized = {};
    for (var key in item) {
      if (Object.prototype.hasOwnProperty.call(item, key)) {
        var val = item[key];
        if (typeof val === 'string') {
          sanitized[key] = val.trim().replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
        } else {
          sanitized[key] = val;
        }
      }
    }
    if (!sanitized.updatedAt) {
      sanitized.updatedAt = new Date().toISOString();
    }
    return sanitized;
  },

  // A CSV file has no concept of "number" - every cell arrives as plain
  // text. Left as a string, a value like "4500000" is invisible in a
  // preview but silently breaks arithmetic wherever the rest of the app
  // expects a real number (dashboard/report totals do `total += x`, which
  // string-concatenates instead of adding once x is a string). Only
  // applied to a fixed, explicit list of known money/quantity field
  // names per collection - deliberately NOT a blanket "anything that
  // looks numeric" rule, since that would also mangle phone numbers,
  // PO/invoice numbers, pincodes, and GSTIN-adjacent fields that happen
  // to be all-digit text but must never lose a leading zero or become a
  // Number. Used only by the CSV bulk-import path, not the normal
  // form-save path (which already sends correctly-typed numbers itself).
  CSV_NUMERIC_FIELDS: {
    employees: ['primaryAopTarget'],
    leads: ['estimatedValue', 'expectedValue'],
    // Was 'amount' - the Orders template's actual money column is
    // orderValue (see its headers above), so this never matched anything
    // and a bulk-imported Order's value sat as an uncoerced string.
    orders: ['orderValue'],
    invoices: ['taxableValue', 'taxAmount', 'grandTotal'],
    projectsMaster: ['projectValue', 'budgetINR'],
    sparePartsMaster: ['unitPrice', 'gstPercent', 'stockQty', 'minReorderLevel', 'leadTimeDays'],
    clientsMaster: ['creditPeriodDays'],
    monthlyPlans: ['planVisits', 'planEnquiries', 'planQuotations', 'planOrders', 'planValue', 'actualVisits'],
    aopTargets: ['annualTarget'],
    amcContracts: ['annualValue'],
    trainingLog: ['durationHours'],
    amcQuotations: ['sparesDiscount', 'amount', 'grandTotal'],
    amcOrders: ['amount', 'grandTotal'],
    amcInvoices: ['taxableAmount', 'gstAmount', 'grandTotal'],
    serviceTickets: ['csatRating']
  },
  coerceCsvNumericFields: function(colName, record) {
    var fields = this.CSV_NUMERIC_FIELDS[colName];
    if (!fields) return record;
    fields.forEach(function(f) {
      if (typeof record[f] === 'string' && record[f].trim() !== '' && !isNaN(Number(record[f]))) {
        record[f] = Number(record[f]);
      }
    });
    return record;
  },

  // Per-collection touch-ups so a bulk-uploaded row looks exactly like one
  // saved from its own page (2026-12-11):
  // - amcOrders: bookedBy (the name shown on the AMC Orders page) filled
  //   from the employeeId column; revenue is credited by employeeId.
  // - serviceTickets: id = ticket number ("/" made safe, never reusing an
  //   existing id), createdDate stored DD/MM/YYYY and resolvedDate
  //   YYYY-MM-DD like the Service Tickets page, engineer name looked up,
  //   status Open when blank.
  normalizeBulkRecordExtras: function(colName, record, existingItems) {
    var self = this;
    var employees = this.getCollection('employees') || [];
    function empName(id) {
      var e = id ? employees.find(function(x) { return x.employeeId === String(id).trim(); }) : null;
      return e ? e.fullName : '';
    }
    function pad(n) { return String(n).padStart(2, '0'); }
    // Employee IDs never carry "/" (can't be a database record id - broke
    // Send Client for "AT/017", 2026-12-22): "AT/017" in a sheet -> "AT-017".
    ['employeeId', 'reportsTo'].forEach(function(f) {
      if (typeof record[f] === 'string' && record[f].indexOf('/') !== -1) record[f] = record[f].trim().replace(/\//g, '-');
    });
    if (colName === 'amcOrders') {
      if (record.employeeId) record.employeeId = String(record.employeeId).trim();
      if (!record.bookedBy && record.employeeId) record.bookedBy = empName(record.employeeId) || record.employeeId;
    } else if (colName === 'serviceTickets') {
      if (record.ticketNumber && !record.id) {
        var safe = this.firestoreSafeId(String(record.ticketNumber).trim());
        var taken = (existingItems || []).some(function(t) { return t.id === safe; });
        if (!taken) record.id = safe;
      }
      var c = this._parseAnyDate(record.createdDate);
      if (c) record.createdDate = pad(c.getDate()) + '/' + pad(c.getMonth() + 1) + '/' + c.getFullYear();
      var rd = this._parseAnyDate(record.resolvedDate);
      if (rd) record.resolvedDate = rd.getFullYear() + '-' + pad(rd.getMonth() + 1) + '-' + pad(rd.getDate());
      if (!record.status) record.status = 'Open';
      if (record.assignedTo) {
        record.assignedTo = String(record.assignedTo).trim();
        if (!record.assignedToName) record.assignedToName = empName(record.assignedTo);
      }
      if (record.csatRating === undefined || record.csatRating === '') record.csatRating = 0;
    }
    return record;
  },

  bulkUploadItems: function(colName, recordArray, callback) {
    if (!Array.isArray(recordArray) || recordArray.length === 0) {
      if (typeof callback === 'function') callback(0, "No valid records provided.");
      return;
    }
    var self = this;
    var currentItems = this.getCollection(colName);
    var count = 0;

    // Resolve each row to its final record (with a real assigned id)
    // exactly ONCE, and reuse that same resolved array for both the local
    // cache and the Firestore batch below - sanitizeRecord() previously
    // got called a second time from the original raw row for Firestore,
    // which (for any row with no id column) assigned a brand new random
    // id there, different from the one already saved locally, leaving
    // local storage and Firestore with two different ids for what should
    // be the same record.
    var templateKey = this.CSV_TEMPLATE_KEY_BY_COLLECTION[colName];
    var legendFields = templateKey ? (this.getPrescribedCsvTemplate(templateKey).legendFields || []) : [];

    var companyNotes = [];
    var resolvedRecords = recordArray.map(function(rawRecord) {
      var record = self.coerceCsvNumericFields(colName, self.sanitizeRecord(rawRecord));
      var companyNote = self.resolveBulkRecordCompany(colName, record);
      if (companyNote) companyNotes.push(companyNote);
      if (legendFields.length > 0) self.normalizeRecordAgainstLegend(record, legendFields);
      self.normalizeBulkRecordExtras(colName, record, currentItems);
      if (!record.id) {
        record.id = colName.substring(0, 3) + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
      }
      return record;
    });

    resolvedRecords.forEach(function(record) {
      currentItems.push(record);
      count++;
    });

    this.saveCollection(colName, currentItems);

    if (this.isFirebaseAvailable()) {
      try {
        var batch = window.db.batch();
        resolvedRecords.forEach(function(record) {
          var docRef = window.db.collection(colName).doc(record.id);
          batch.set(docRef, record, { merge: true });
        });
        batch.commit().then(function() {
          console.log("✅ Bulk batch import committed to Firestore for " + colName + " (" + count + " items)");
          if (typeof callback === 'function') callback(count, null, companyNotes);
        }).catch(function(err) {
          console.warn("Bulk import Firestore batch warning:", err);
          if (typeof callback === 'function') callback(count, err.message, companyNotes);
        });
      } catch(e) {
        if (typeof callback === 'function') callback(count, null, companyNotes);
      }
    } else {
      if (typeof callback === 'function') callback(count, null, companyNotes);
    }
  },

  // ============ LEAD / QUOTATION FOLLOW-UP SYSTEM ============
  // Client-reported problem: leads go cold from poor follow-up discipline.
  // followUpDate is mandatory (enforced in leads.js/quotations.js) on
  // every Lead/Quotation still "in play"; logFollowUp() below is the only
  // way to push it forward, and it always requires a note - so there's a
  // real trail of what was actually said/decided, not just a silently
  // bumped date. The global popup (auth-guard.js) surfaces anything whose
  // followUpDate has arrived and keeps doing so on every page load/login
  // until it's actually logged - by design, never a one-time notice.

  // Matches the existing Dashboard "Pending Follow-ups" widget's own
  // exclusion rule (Won/Lost/Trashed never need chasing) - kept here as
  // the single shared source of truth instead of two copies that could
  // drift apart.
  leadNeedsFollowUp: function(lead) {
    var st = (lead && (lead.status || lead.stage)) || '';
    return ['Won', 'Lost', 'Trashed'].indexOf(st) === -1;
  },

  // A quotation only needs active chasing while its outcome is still
  // undecided - once internally Rejected (back to the drafting table, not
  // a customer-facing wait), Lost (the client said no / went cold), or
  // Converted to Order (won), there's nothing left to follow up on.
  quotationNeedsFollowUp: function(status) {
    return ['Rejected', 'Converted to Order', 'Lost'].indexOf(status) === -1;
  },

  // Closes out a Quotation that was sent to the client but will never
  // become an Order - distinct from the existing 'Rejected' status, which
  // actually means an internal approver rejected it before it ever
  // reached the client (back to drafting, not a dead deal). Mirrors
  // leads' Lost handling: a mandatory reason, never silent, and never
  // re-closes an already-won quotation out from under it.
  markQuotationLost: function(quoteId, reason, note) {
    if (!reason) return { success: false, reason: 'reason-required' };
    var quotes = this.getCollection('quotations') || [];
    var q = quotes.find(function(it) { return it.id === quoteId; });
    if (!q) return { success: false, reason: 'not-found' };
    if (q.status === 'Converted to Order') return { success: false, reason: 'already-converted' };
    if (q.status === 'Lost') return { success: true, alreadyClosed: true };

    var empName = (typeof localStorage !== 'undefined' && localStorage.getItem('userName')) || 'System User';
    var empId = (typeof localStorage !== 'undefined' && localStorage.getItem('employeeId')) || '';
    var oldState = JSON.parse(JSON.stringify(q));
    q.status = 'Lost';
    q.lostReason = reason;
    q.lostNote = (note || '').trim();
    q.lostAt = new Date().toISOString();
    q.lostBy = empName;
    q.lostByEmpId = empId;
    q.updatedAt = new Date().toISOString();
    this.saveRecord('quotations', q);

    if (this.logAudit) {
      this.logAudit('Quotations', q.quoteNumber || q.id, 'UPDATE', 'Quotation marked Lost: ' + reason, oldState, q);
    }
    return { success: true };
  },

  // Closes out a Lead that will never convert, from a single quick action
  // (e.g. the Follow-ups Due popup) rather than the full Edit Lead form -
  // but still obeys the exact same stage rule that form enforces: a lead
  // that never reached Quoted is an early disqualification (Trashed, no
  // reason required), while one that did reach Quoted or later is a real
  // Lost sale (reason required). Never re-closes a lead already Won/Lost/
  // Trashed.
  markLeadClosedNoSale: function(leadId, reason, note) {
    var leads = this.getCollection('leads') || [];
    var lead = leads.find(function(l) { return l.id === leadId; });
    if (!lead) return { success: false, reason: 'not-found' };

    var currentStage = lead.status || lead.stage;
    if (this.LEAD_EXIT_STAGES.indexOf(currentStage) !== -1 || currentStage === 'Won') {
      return { success: true, alreadyClosed: true };
    }

    var quotedRank = this.LEAD_PIPELINE_STAGES.indexOf('Quoted');
    var currentRank = this.LEAD_PIPELINE_STAGES.indexOf(currentStage);
    var targetStage = currentRank >= quotedRank ? 'Lost' : 'Trashed';
    if (targetStage === 'Lost' && !reason) return { success: false, reason: 'reason-required' };

    var empName = (typeof localStorage !== 'undefined' && localStorage.getItem('userName')) || 'System User';
    var empId = (typeof localStorage !== 'undefined' && localStorage.getItem('employeeId')) || '';
    var oldState = JSON.parse(JSON.stringify(lead));
    lead.status = targetStage;
    lead.stage = targetStage;
    this._stampLeadStage(lead, null, currentStage);
    if (targetStage === 'Lost') {
      lead.lostReason = reason;
      lead.lostRemarks = (note || '').trim();
    }
    lead.updatedAt = new Date().toISOString();
    this.saveRecord('leads', lead);

    if (this.logAudit) {
      this.logAudit('Leads', lead.leadNumber || lead.id, 'UPDATE', 'Lead marked ' + targetStage + ' from the Follow-ups popup' + (reason ? (': ' + reason) : ''), oldState, lead);
    }
    return { success: true, targetStage: targetStage };
  },

  // A single date sortable across both the ISO createdAt orders use and
  // the DD/MM/YYYY createdDate quotations use, so "most recent" can
  // compare apples to apples; falls back to epoch 0 (sorts last) when
  // neither is present or parseable, rather than throwing.
  _sortableRecordDate: function(rec) {
    if (!rec) return 0;
    var raw = rec.createdAt || rec.poDate || rec.createdDate || '';
    if (!raw) return 0;
    var d = String(raw).indexOf('/') !== -1 ? parseDateDDMMYYYY(raw) : new Date(raw);
    return (d && !isNaN(d.getTime())) ? d.getTime() : 0;
  },

  // Single source of truth for "what does this deal actually still need
  // before it can honestly be called Sale Closed" - used by the
  // Follow-ups Due popup's "Sale Closed" action so it never just assumes
  // a Lead/Quotation reminder means the deal is done. Per the Director's
  // own instruction: follow the real SOP (Quotation -> Order -> Invoice,
  // each one genuinely raised) rather than let one button quietly skip
  // straight to "create the next document" and call that "closed."
  //
  // A Lead or Quotation only disappears from the Follow-ups Due popup in
  // the first place once it's genuinely finished (advanceLeadStage sets a
  // Lead to Won only when an Invoice is actually raised against its
  // Order; a Quotation leaves follow-up tracking the moment it's
  // Converted to Order) - so by construction, anything still showing up
  // as "due" always has a real next step. The 'done' case below is a
  // safety net for a record that somehow didn't auto-advance (a status
  // field edited directly, or older data migrated in), not the everyday
  // path.
  getDealChainNextStep: function(colName, id) {
    var quotations = this.getCollection('quotations') || [];
    var orders = this.getCollection('orders') || [];
    var invoices = this.getCollection('invoices') || [];
    var self = this;

    var lead = null;
    var quote = null;
    if (colName === 'leads') {
      lead = (this.getCollection('leads') || []).find(function(l) { return l.id === id; }) || null;
      var leadQuotes = quotations.filter(function(q) { return q.leadId === id; });
      leadQuotes.sort(function(a, b) { return self._sortableRecordDate(b) - self._sortableRecordDate(a); });
      quote = leadQuotes[0] || null;
    } else {
      quote = quotations.find(function(q) { return q.id === id; }) || null;
    }

    if (!quote) {
      return {
        step: 'quotation',
        href: 'quotations.html?action=new&leadId=' + encodeURIComponent(id),
        label: 'Create Quotation →',
        title: 'No Quotation has been raised for this lead yet - that has to happen first.'
      };
    }

    var matchingOrders = orders.filter(function(o) {
      return o.quotationId === quote.id || (lead && o.leadId === lead.id);
    });
    matchingOrders.sort(function(a, b) { return self._sortableRecordDate(b) - self._sortableRecordDate(a); });
    var order = matchingOrders[0] || null;

    if (!order) {
      return {
        step: 'order',
        href: 'orders.html?bookFromQuote=' + encodeURIComponent(quote.id),
        label: 'Book Order →',
        title: 'Quotation ' + (quote.quoteNumber || quote.id) + ' is raised, but no Order has been booked against it yet.'
      };
    }

    var invoice = invoices.find(function(inv) { return inv.orderId === order.id; }) || null;

    if (!invoice) {
      return {
        step: 'invoice',
        href: 'invoices.html?action=new&fromOrder=' + encodeURIComponent(order.id),
        label: 'Raise Invoice →',
        title: 'Order ' + (order.poNumber || order.id) + ' is booked, but no Invoice has been raised against it yet.'
      };
    }

    return {
      step: 'done',
      label: 'Sale Closed ✓',
      title: 'Quotation, Order and Invoice are all raised - this deal is genuinely closed.',
      leadId: lead ? lead.id : (quote ? quote.leadId : null),
      quoteId: quote ? quote.id : null
    };
  },

  // YYYY-MM-DD strings compare correctly with plain string comparison;
  // normalizes anything longer (e.g. a full ISO datetime in a legacy
  // postponedUntil field) down to just the date portion first.
  _dateOnly: function(d) {
    var s = String(d || '');
    return s.length >= 10 ? s.slice(0, 10) : s;
  },

  isLeadFollowUpDue: function(lead, todayISO) {
    if (!this.leadNeedsFollowUp(lead)) return false;
    var due = lead.followUpDate || lead.postponedUntil;
    // A record with no follow-up date at all (only possible for a legacy
    // record saved before this field became mandatory) is always treated
    // as due now - better to nudge it back into view than to let a
    // genuinely active deal silently fall outside follow-up tracking.
    if (!due) return true;
    return this._dateOnly(due) <= todayISO;
  },

  isQuotationFollowUpDue: function(q, todayISO) {
    if (!this.quotationNeedsFollowUp(q.status)) return false;
    if (!q.followUpDate) return true;
    return this._dateOnly(q.followUpDate) <= todayISO;
  },

  // Everything the current user needs to chase right now, across both
  // Leads and Quotations - the single source the global popup renders
  // from. Scoped to the signed-in employee's own records (matches how
  // DWM/Attendance/etc. already scope "my work" elsewhere in this app).
  getDueFollowUps: function(employeeId, todayISO) {
    var self = this;
    todayISO = todayISO || getLocalTodayISO();
    var leads = (this.getCollection('leads') || []).filter(function(l) {
      return (l.employeeId === employeeId || l.assignedToEmployeeId === employeeId) && self.isLeadFollowUpDue(l, todayISO);
    }).map(function(l) {
      return {
        colName: 'leads', id: l.id, ref: l.leadNumber || l.id, customerName: l.customerName || 'Unknown Customer',
        status: l.status || l.stage, followUpDate: l.followUpDate || l.postponedUntil || '',
        followUpCount: (l.followUpHistory || []).length,
        // The same customer often has several leads/quotes open for
        // different products at once - without this, the due-follow-ups
        // popup can't tell them apart by anything but customer name.
        productSummary: l.productName || ''
      };
    });
    var quotes = (this.getCollection('quotations') || []).filter(function(q) {
      return q.employeeId === employeeId && self.isQuotationFollowUpDue(q, todayISO);
    }).map(function(q) {
      return {
        colName: 'quotations', id: q.id, ref: q.quoteNumber || q.id, customerName: q.customerName || 'Unknown Customer',
        status: q.status, followUpDate: q.followUpDate || '',
        followUpCount: (q.followUpHistory || []).length,
        productSummary: (q.items || []).map(function(it) { return it.description; }).filter(Boolean).join(', ')
      };
    });
    return leads.concat(quotes).sort(function(a, b) {
      return (a.followUpDate || '').localeCompare(b.followUpDate || '');
    });
  },

  // The only way a due follow-up leaves the popup/mandatory-tracking: a
  // real note plus a real next date, both required - never a silent
  // "snooze." Works identically for leads and quotations.
  logFollowUp: function(colName, id, note, nextFollowUpDate) {
    if (!note || !note.trim()) return { success: false, reason: 'note-required' };
    if (!nextFollowUpDate) return { success: false, reason: 'date-required' };
    var items = this.getCollection(colName) || [];
    var rec = items.find(function(it) { return it.id === id; });
    if (!rec) return { success: false, reason: 'not-found' };

    var empName = (typeof localStorage !== 'undefined' && localStorage.getItem('userName')) || 'System User';
    var empId = (typeof localStorage !== 'undefined' && localStorage.getItem('employeeId')) || '';
    rec.followUpHistory = rec.followUpHistory || [];
    rec.followUpHistory.push({
      loggedAt: new Date().toISOString(),
      loggedBy: empName,
      loggedByEmpId: empId,
      note: note.trim(),
      nextFollowUpDate: nextFollowUpDate
    });
    rec.followUpDate = nextFollowUpDate;
    // Keeps the legacy postponedUntil field (which the Postponed stage
    // badge/dashboard widget may still read) in sync with the user's own
    // chosen date, rather than the old blind +180-day guess.
    if (colName === 'leads' && (rec.status === 'Postponed' || rec.stage === 'Postponed')) {
      var parsedDate = this._parseCutoffDate ? this._parseCutoffDate(nextFollowUpDate) : new Date(nextFollowUpDate);
      if (parsedDate && !isNaN(parsedDate.getTime())) rec.postponedUntil = parsedDate.toISOString();
    }
    rec.updatedAt = new Date().toISOString();
    this.saveRecord(colName, rec);

    if (this.logAudit) {
      this.logAudit(
        colName === 'leads' ? 'Leads' : 'Quotations',
        rec.leadNumber || rec.quoteNumber || rec.id,
        'UPDATE',
        'Follow-up logged: "' + note.trim() + '" - next follow-up ' + nextFollowUpDate,
        null,
        rec
      );
    }
    return { success: true, record: rec };
  },

  // ============ COMMITMENT REGISTER (A-1) ============
  // Every commitment made in a review meeting - who owes what, to whom,
  // by when - tracked in one place instead of scattered meeting notes,
  // per the 24-Nov K-30 review's own explicit ask ("every commitment is
  // recorded and reviewed"). Status is strictly Pending -> In Progress ->
  // Completed; "overdue" is a derived read (date promised has passed and
  // it's still not Completed), never a stored status of its own, so it
  // can never go stale the way a manually-set flag could.
  COMMITMENT_STATUSES: ['Pending', 'In Progress', 'Completed'],

  isCommitmentOverdue: function(c, todayISO) {
    if (!c || c.status === 'Completed') return false;
    var due = String(c.datePromised || '').slice(0, 10);
    if (!due) return false;
    return due < (todayISO || getLocalTodayISO());
  },

  // Everything still open (Pending/In Progress) and due today or earlier,
  // for the signed-in owner - the single source the global "Commitments
  // Due" popup (auth-guard.js) renders from, same pattern as
  // getDueFollowUps() above.
  getDueCommitments: function(employeeId, todayISO) {
    var self = this;
    todayISO = todayISO || getLocalTodayISO();
    var all = this.getCollection('commitments') || [];
    return all.filter(function(c) {
      return c.employeeId === employeeId && c.status !== 'Completed' && String(c.datePromised || '').slice(0, 10) <= todayISO;
    }).sort(function(a, b) {
      return String(a.datePromised || '').localeCompare(String(b.datePromised || ''));
    });
  },

  // Marks a commitment Completed (or moves it between Pending/In Progress)
  // from a single quick action - dateDone is set automatically the first
  // time it becomes Completed, never overwritten on a later status change
  // back and forth, so it always reflects when it was FIRST actually done.
  setCommitmentStatus: function(id, newStatus, remarks) {
    if (this.COMMITMENT_STATUSES.indexOf(newStatus) === -1) return { success: false, reason: 'invalid-status' };
    var items = this.getCollection('commitments') || [];
    var rec = items.find(function(it) { return it.id === id; });
    if (!rec) return { success: false, reason: 'not-found' };

    var oldState = JSON.parse(JSON.stringify(rec));
    rec.status = newStatus;
    if (newStatus === 'Completed' && !rec.dateDone) {
      rec.dateDone = getLocalTodayISO();
    } else if (newStatus !== 'Completed') {
      rec.dateDone = '';
    }
    if (remarks !== undefined) rec.remarks = remarks;
    rec.updatedAt = new Date().toISOString();
    this.saveRecord('commitments', rec);

    if (this.logAudit) {
      this.logAudit('Commitments', rec.id, 'UPDATE', 'Commitment status set to "' + newStatus + '"', oldState, rec);
    }
    return { success: true, record: rec };
  },

  // ============ MONTHLY PLAN VS ACTUAL (A-2) ============
  // Each field person's monthly plan (visits, enquiries, quotations,
  // orders, value target) vs. what they actually achieved - per the
  // 24-Nov K-30 review's own ask. Actuals are NEVER stored: they're
  // always computed fresh from Leads/Quotations/Orders, the same "real
  // data, not a typed-in guess" principle the revenue-achievement KRA
  // already uses - so this can never go stale the way a manually-logged
  // actual could.
  MONTHLY_PLAN_METRICS: ['visits', 'enquiries', 'quotations', 'orders', 'value'],

  // Matches a date in any of this app's two date formats (DD/MM/YYYY,
  // used by Leads/Quotations' createdDate, or ISO YYYY-MM-DD, used by
  // Orders' poDate) against a 'YYYY-MM' month label.
  _dateInYearMonth: function(dateStr, yearMonth) {
    if (!dateStr) return false;
    var d = String(dateStr).indexOf('/') !== -1 ? parseDateDDMMYYYY(dateStr) : new Date(dateStr);
    if (isNaN(d.getTime())) return false;
    var ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    return ym === yearMonth;
  },

  // Live actuals for one person, one month - enquiries/quotations/orders
  // are simple counts; value is this person's own contribution-split
  // share of won orders' revenue (RevOpsStore.getOrderContributions),
  // exactly like the Scorecard's revenue KRA.
  getMonthlyPlanActuals: function(employeeId, yearMonth) {
    var self = this;
    var leads = this.getCollection('leads') || [];
    var quotations = this.getCollection('quotations') || [];
    var orders = this.getRevenueOrders(); // normal + AMC orders (2026-12-11)

    var enquiries = leads.filter(function(l) {
      return l.employeeId === employeeId && self._dateInYearMonth(l.createdDate, yearMonth);
    }).length;

    var quotationsCount = quotations.filter(function(q) {
      return q.employeeId === employeeId && self._dateInYearMonth(q.createdDate, yearMonth);
    }).length;

    var ordersCount = 0;
    var value = 0;
    orders.forEach(function(ord) {
      if (!self.isOrderWon(ord)) return;
      if (!self._dateInYearMonth(ord.poDate || ord.orderDate, yearMonth)) return;
      var mine = self.getOrderContributions(ord).find(function(c) { return c.employeeId === employeeId; });
      if (mine) { ordersCount++; value += mine.amount; }
    });

    return { enquiries: enquiries, quotations: quotationsCount, orders: ordersCount, value: Math.round(value) };
  },

  // Finds this employee's matching KRA's monthlyTarget - the same "base"
  // monthly figure Admin/Director already set in KRA Targets - by the
  // same fuzzy kraName matching the Scorecard already uses, rather than
  // a second, narrower one. nameMatcher gets the lowercased kraName.
  _findKraMonthlyTarget: function(employeeId, financialYear, nameMatcher) {
    var kras = this.getCollection('kraTargets') || [];
    var match = kras.find(function(k) {
      return k.employeeId === employeeId && (!k.financialYear || k.financialYear === financialYear) && nameMatcher((k.kraName || '').toLowerCase());
    });
    return match ? (Number(match.monthlyTarget) || 0) : 0;
  },

  _priorYearMonth: function(yearMonth) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(yearMonth || ''));
    if (!m) return null;
    var year = parseInt(m[1], 10), month = parseInt(m[2], 10) - 1;
    if (month < 1) { month = 12; year -= 1; }
    return year + '-' + String(month).padStart(2, '0');
  },

  // Returns the stored plan for this person/month if one exists, else a
  // fresh, not-yet-saved default: the Value target starts from this
  // month's own KRA-set base PLUS whatever shortfall is still owed from
  // last month (D-10's carry-forward) - the two kept as separate numbers
  // (originalPlanValue / carriedFromPrevMonth) so neither gets silently
  // absorbed into the other; planValue is their sum, and is what actually
  // gets saved/edited.
  getOrCreateMonthlyPlan: function(employeeId, yearMonth) {
    var plans = this.getCollection('monthlyPlans') || [];
    var existing = plans.find(function(p) { return p.employeeId === employeeId && p.month === yearMonth; });
    if (existing) return Object.assign({ isNew: false }, existing);

    var financialYear = getFinancialYear(yearMonth + '-01');
    var baseValueTarget = this._findKraMonthlyTarget(employeeId, financialYear, function(n) {
      return n.indexOf('over all orders') !== -1 || n.indexOf('onboard order') !== -1 || n.indexOf('order') !== -1 || n.indexOf('revenue') !== -1 || n.indexOf('spares') !== -1;
    });
    var baseEnquiriesTarget = this._findKraMonthlyTarget(employeeId, financialYear, function(n) {
      return n.indexOf('lead') !== -1;
    });

    var prevYearMonth = this._priorYearMonth(yearMonth);
    var prevPlan = prevYearMonth ? plans.find(function(p) { return p.employeeId === employeeId && p.month === prevYearMonth; }) : null;
    var carriedValue = 0;
    if (prevPlan) {
      var prevActuals = this.getMonthlyPlanActuals(employeeId, prevYearMonth);
      carriedValue = Math.max(0, (Number(prevPlan.planValue) || 0) - (prevActuals.value || 0));
    }

    return {
      id: null, employeeId: employeeId, month: yearMonth, financialYear: financialYear,
      planVisits: 0, planEnquiries: baseEnquiriesTarget, planQuotations: 0, planOrders: 0,
      originalPlanValue: baseValueTarget, carriedFromPrevMonth: carriedValue, planValue: baseValueTarget + carriedValue,
      actualVisits: 0, isNew: true
    };
  },

  saveMonthlyPlan: function(record) {
    var items = this.getCollection('monthlyPlans') || [];
    var idx = items.findIndex(function(it) { return it.employeeId === record.employeeId && it.month === record.month; });
    var toSave = Object.assign({}, record);
    delete toSave.isNew;
    var oldId = idx >= 0 ? items[idx].id : null;
    // Safe id: 'plan_AT/017_...' (Employee ID with "/") can't be stored.
    toSave.id = this.firestoreSafeId(oldId || toSave.id || ('plan_' + record.employeeId + '_' + record.month));
    if (oldId && oldId !== toSave.id) {
      items.splice(idx, 1); // drop the old local copy that could never upload
      this.saveCollection('monthlyPlans', items);
    }
    toSave.updatedAt = new Date().toISOString();
    this.saveRecord('monthlyPlans', toSave);
    return toSave;
  },

  // ============ APP USAGE / LAST-ACTIVE TRACKING ============
  // Its own tiny collection (see firestore.rules) rather than a field on
  // employees/{docId} (write there is leadership/admin only - a plain
  // staff/manager stamping their own usage there would silently never
  // reach Firestore) or activeSessions/{uid} (read there is self-only,
  // to protect the session token living in the same doc). Broad read,
  // self-write only, nothing sensitive - just a timestamp.
  touchUserActivity: function(employeeId) {
    if (!employeeId) return;
    var items = this.getCollection('userActivity') || [];
    var existing = items.find(function(it) { return it.employeeId === employeeId; });
    var lastActive = existing && existing.lastActiveAt ? new Date(existing.lastActiveAt) : null;
    if (lastActive && !isNaN(lastActive.getTime()) && (Date.now() - lastActive.getTime()) <= 60 * 60 * 1000) {
      return; // stamped within the last hour already - nothing to do
    }
    var rec = { id: employeeId, employeeId: employeeId, lastActiveAt: new Date().toISOString() };
    // Employee IDs like "AT/017" can't be a Firestore document id, and the
    // userActivity rule needs the doc id to equal the Employee ID exactly -
    // so keep the stamp on this device only (until the rule accepts the
    // "-" form). It used to break Send Client for such staff (2026-12-22).
    if (String(employeeId).indexOf('/') !== -1) {
      var kept = items.filter(function(it) { return it.employeeId !== employeeId; });
      kept.push(rec);
      this.saveCollection('userActivity', kept);
      return;
    }
    this.saveRecord('userActivity', rec);
  },

  getUserActivity: function(employeeId) {
    var items = this.getCollection('userActivity') || [];
    return items.find(function(it) { return it.employeeId === employeeId; }) || null;
  },

  // Service/Spares Opportunity Tracker (A-10, 24-Nov K-30 review) - the
  // single source of truth for these 3 opportunity rules, so the
  // dedicated tracker page and the K-30 Rollup Report's summary always
  // agree. Computes ONLY from data already in the app (clientEquipmentMaster
  // + amcContracts) - nothing invented. Day-math mirrors
  // warranty-management.js's computeWarrantyStatus and amc-contracts.js's
  // computeAmcStatus exactly.
  getServiceSparesOpportunities: function() {
    var equipment = this.getCollection('clientEquipmentMaster') || [];
    var amcContracts = this.getCollection('amcContracts') || [];

    function daysRemaining(dateStr) {
      var today = new Date();
      var d = new Date(dateStr);
      return Math.ceil((d - today) / (1000 * 60 * 60 * 24));
    }

    // A customer counts as "already on AMC" for conversion purposes if
    // they have ANY contract that hasn't itself expired - loose match by
    // customerName (the same join key both collections already carry),
    // rather than invented equipment-to-contract linkage that doesn't
    // exist in the data model yet.
    var customersWithActiveAmc = {};
    amcContracts.forEach(function(c) {
      if (daysRemaining(c.endDate) >= 0) {
        customersWithActiveAmc[c.customerName] = true;
      }
    });

    var opportunities = [];

    // 1. AMC Conversion: warranty expired, not already marked converted,
    // and the customer has no currently-active AMC contract.
    equipment.forEach(function(w) {
      if (w.statusOverride === 'Converted to AMC') return;
      if (customersWithActiveAmc[w.customerName]) return;
      var d = daysRemaining(w.expiryDate);
      if (d < 0) {
        opportunities.push({
          type: 'AMC Conversion',
          customerName: w.customerName,
          equipmentModel: w.equipmentModel,
          vertical: w.vertical,
          detail: 'Warranty expired ' + Math.abs(d) + ' days ago, no AMC contract in place',
          estValue: null
        });
      }
    });

    // 2. AMC Renewal Due: an existing contract expiring within 60 days -
    // same threshold amc-contracts.js itself uses for "Expiring Soon".
    // Est. Value is the contract's OWN real annualValue, never a guess.
    amcContracts.forEach(function(c) {
      var d = daysRemaining(c.endDate);
      if (d >= 0 && d <= 60) {
        opportunities.push({
          type: 'AMC Renewal Due',
          customerName: c.customerName,
          equipmentModel: c.equipmentModel,
          vertical: c.vertical || '',
          detail: 'Contract ' + (c.contractNumber || '') + ' renews in ' + d + ' days',
          estValue: Number(c.annualValue) || null
        });
      }
    });

    // 3. Repeat Claims: 2+ warranty claims logged on the same equipment -
    // a real signal of recurring trouble, worth a spares/service visit.
    equipment.forEach(function(w) {
      var claimCount = Array.isArray(w.claims) ? w.claims.length : 0;
      if (claimCount >= 2) {
        opportunities.push({
          type: 'Repeat Claims',
          customerName: w.customerName,
          equipmentModel: w.equipmentModel,
          vertical: w.vertical,
          detail: claimCount + ' warranty claims logged on this unit',
          estValue: null
        });
      }
    });

    return opportunities;
  }
});

// Keep retrying any write that failed to reach Firestore (e.g. the
// "saved locally" banner - caused by a transient network/browser-
// extension interruption on that device, not a server-side problem)
// until it actually succeeds, instead of leaving it stuck until
// someone happens to reopen that exact record and save it again. Runs
// periodically, and also right away at the two moments a previously-
// failed write is most likely to now succeed: the browser regaining a
// network connection, and the tab becoming visible again (covers a
// laptop coming back from sleep, or switching back from another tab,
// without waiting for the next interval tick).
if (typeof window !== 'undefined') {
  setInterval(function() {
    window.RevOpsStore.retryFailedSyncs();
  }, 30000);
  window.addEventListener('online', function() {
    window.RevOpsStore.retryFailedSyncs();
    window.RevOpsStore.refreshPendingUploadBadge();
  });
  window.addEventListener('offline', function() {
    window.RevOpsStore.refreshPendingUploadBadge();
  });
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function() { window.RevOpsStore.refreshPendingUploadBadge(); });
    } else {
      window.RevOpsStore.refreshPendingUploadBadge();
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'visible') {
        window.RevOpsStore.retryFailedSyncs();
      }
    });
  }
}

// Global Helpers
function getFormattedToday() {
  var d = new Date();
  var day = String(d.getDate()).padStart(2, '0');
  var month = String(d.getMonth() + 1).padStart(2, '0');
  var year = d.getFullYear();
  return day + '/' + month + '/' + year;
}

// ISO "YYYY-MM-DD" in the device's own local time (not UTC) - matches
// what a native <input type="date"> stores/compares against, and is the
// right notion of "today" for follow-up due-dates: a field rep's own
// local day, not a server clock.
function getLocalTodayISO() {
  var d = new Date();
  var month = String(d.getMonth() + 1).padStart(2, '0');
  var day = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + month + '-' + day;
}

function formatINR(val) {
  var num = Number(val) || 0;
  return 'Rs.' + num.toLocaleString('en-IN', { maximumFractionDigits: 0 });
}

function parseDateDDMMYYYY(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return new Date();
  var parts = dateStr.split('/');
  if (parts.length === 3) {
    return new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
  }
  return new Date(dateStr);
}

function getFinancialYear(dateStr, invoiceNumber) {
  if (dateStr && typeof dateStr === 'string' && dateStr.trim()) {
    var trimmed = dateStr.trim();
    if (/^\d{4}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{4}$/.test(trimmed)) {
      return trimmed.substring(0, 5) + trimmed.substring(7);
    }
    var d = null;
    if (trimmed.indexOf('/') !== -1) {
      var parts = trimmed.split('/');
      if (parts.length >= 3) {
        var day = parseInt(parts[0], 10);
        var month = parseInt(parts[1], 10) - 1;
        var year = parseInt(parts[2], 10);
        if (year < 100) year += 2000;
        d = new Date(year, month, day);
      }
    } else if (trimmed.indexOf('-') !== -1) {
      var parts = trimmed.split('T')[0].split('-');
      if (parts.length >= 3) {
        var year = parseInt(parts[0], 10);
        var month = parseInt(parts[1], 10) - 1;
        var day = parseInt(parts[2], 10);
        d = new Date(year, month, day);
      }
    }
    if (!d || isNaN(d.getTime())) d = new Date(trimmed);
    if (d && !isNaN(d.getTime())) {
      var year = d.getFullYear();
      var month = d.getMonth() + 1;
      if (month >= 4) {
        var nextYr = (year + 1) % 100;
        return year + '-' + (nextYr < 10 ? '0' + nextYr : nextYr);
      } else {
        var prevYr = year - 1;
        var currYr = year % 100;
        return prevYr + '-' + (currYr < 10 ? '0' + currYr : currYr);
      }
    }
  }

  if (invoiceNumber && typeof invoiceNumber === 'string') {
    // Any "YYYY-YY" inside the number (INV/2027-28/005), not only the
    // three years that were typed in here before (2026-12-26).
    var fyInNo = /(20\d{2})-(\d{2})/.exec(invoiceNumber);
    if (fyInNo && (parseInt(fyInNo[1], 10) + 1) % 100 === parseInt(fyInNo[2], 10)) return fyInNo[1] + '-' + fyInNo[2];
  }

  // No readable date: the CURRENT financial year (was typed in as 2026-27).
  var nowFy = new Date();
  var nowStart = nowFy.getMonth() >= 3 ? nowFy.getFullYear() : nowFy.getFullYear() - 1;
  return nowStart + '-' + String(nowStart + 1).slice(-2);
}

window.getFormattedToday = getFormattedToday;
window.formatINR = formatINR;
window.parseDateDDMMYYYY = parseDateDDMMYYYY;
window.getFinancialYear = getFinancialYear;
