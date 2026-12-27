// js/fy-options.js - keeps every "Financial Year" dropdown up to date by
// itself (FDE Round 3, 2026-12-26).
//
// The pages were written in FY 2026-27 with options typed in by hand
// ("FY 2026-27 (Current)" selected, then 2025-26, 2024-25, All). From
// 1 April 2027 there would be no "FY 2027-28" option at all and every page
// would still open on 2026-27, hiding the new year's records. This file
// runs on every page that has such a dropdown, BEFORE the page's own code
// reads it, and:
//   - adds any missing years up to the current financial year (April-March),
//     in the same order as the list already uses (newest first or last);
//   - moves the "(Current)" label to the real current year;
//   - selects the current year when the page opens on the typed-in default
//     (a page that restores a saved choice later still wins).
// A <select data-fy-keep-default> keeps its own opening year and labels.
// Only <select> elements whose options look like "2026-27" are touched;
// "All" and other options stay where they are.
(function () {
  'use strict';

  var FY_RE = /^(\d{4})-(\d{2})$/;

  function currentFy(now) {
    var d = now || new Date();
    var start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return start + '-' + String(start + 1).slice(-2);
  }

  // "2026-27" is a financial year; "2027-04" (a month) is not.
  function isFy(v) {
    var m = FY_RE.exec(v || '');
    return !!m && (parseInt(m[1], 10) + 1) % 100 === parseInt(m[2], 10);
  }

  function fyStart(fy) {
    return isFy(fy) ? parseInt(fy.slice(0, 4), 10) : null;
  }

  function labelFor(fy, sample, isCurrent) {
    // Copy the wording of the existing options ("FY 2026-27" or "2026-27").
    var hasPrefix = !sample || /^FY\s/i.test(sample.text.trim());
    return (hasPrefix ? 'FY ' : '') + fy + (isCurrent ? ' (Current)' : '');
  }

  function refreshSelect(sel, now) {
    if (!sel || sel.__fyRefreshed) return false;
    var fyOpts = Array.prototype.filter.call(sel.options, function (o) { return isFy(o.value); });
    if (!fyOpts.length) return false;
    sel.__fyRefreshed = true;

    var cur = currentFy(now);
    var curStart = fyStart(cur);
    var starts = fyOpts.map(function (o) { return fyStart(o.value); });
    var newestFirst = starts.length < 2 || starts[0] > starts[starts.length - 1];
    // data-fy-keep-default: the page chose its opening year on purpose (the
    // demo copy opens on its sample-data year) - only add the new years.
    var keepDefault = sel.hasAttribute('data-fy-keep-default');
    var usesCurrentLabel = !keepDefault && fyOpts.some(function (o) { return /\(current\)/i.test(o.text); });
    var maxStart = Math.max.apply(null, starts);

    // Add missing years after the newest one, up to the current year.
    for (var y = maxStart + 1; y <= curStart; y++) {
      var fy = y + '-' + String(y + 1).slice(-2);
      var opt = document.createElement('option');
      opt.value = fy;
      opt.text = labelFor(fy, fyOpts[0], false);
      var fyNow = Array.prototype.filter.call(sel.options, function (o) { return isFy(o.value); });
      if (newestFirst) sel.insertBefore(opt, fyNow[0]);
      else {
        var last = fyNow[fyNow.length - 1];
        sel.insertBefore(opt, last.nextSibling);
      }
    }

    // "(Current)" label follows the real current year.
    Array.prototype.forEach.call(sel.options, function (o) {
      if (!isFy(o.value) || keepDefault) return;
      var plain = o.text.replace(/\s*\(current\)\s*/i, '').trim();
      // "(Next)" only while that year is still in the future.
      if (fyStart(o.value) <= curStart) plain = plain.replace(/\s*\(next\)\s*/i, '').trim();
      o.text = (usesCurrentLabel && o.value === cur) ? plain + ' (Current)' : plain;
    });

    // "All FYs (2024 - 2026)" style labels: stretch the range to this year.
    Array.prototype.forEach.call(sel.options, function (o) {
      if (isFy(o.value)) return;
      o.text = o.text.replace(/\((20\d{2})\s*-\s*(20\d{2})\)/, function (all, a, b) {
        return parseInt(b, 10) < curStart ? '(' + a + ' - ' + curStart + ')' : all;
      });
    });

    // Opened on the typed-in default year? Then open on the current year.
    var selected = sel.options[sel.selectedIndex];
    var hasCur = Array.prototype.some.call(sel.options, function (o) { return o.value === cur; });
    if (!keepDefault && hasCur && selected && selected.defaultSelected && isFy(selected.value) && selected.value !== cur) {
      sel.value = cur;
      Array.prototype.forEach.call(sel.options, function (o) { o.defaultSelected = (o.value === cur); });
    }
    return true;
  }

  function refreshAll(root, now) {
    var n = 0;
    Array.prototype.forEach.call((root || document).querySelectorAll('select'), function (s) {
      if (refreshSelect(s, now)) n++;
    });
    return n;
  }

  window.KFY = { currentFy: currentFy, refreshSelect: refreshSelect, refreshAll: refreshAll };

  // Run as soon as the page's HTML is read - before deferred scripts and
  // before any DOMContentLoaded handler reads the dropdowns.
  if (document.readyState === 'loading') {
    document.addEventListener('readystatechange', function onState() {
      if (document.readyState !== 'loading') {
        document.removeEventListener('readystatechange', onState);
        refreshAll();
      }
    });
  } else {
    refreshAll();
  }
})();
