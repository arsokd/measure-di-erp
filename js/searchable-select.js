// searchable-select.js — Measure DI RevOps
//
// App-wide searchable dropdown enhancement. Progressively converts every
// plain <select> into a searchable combobox (Tom Select) while keeping the
// original <select> element as the one true source of value, so every
// existing onchange handler, cascading dropdown, and .value read/write
// across the app keeps working completely unchanged.
//
// IMPORTANT — this file previously shipped with a feedback-loop bug that
// froze the live app ("Page Unresponsive"): a MutationObserver watched a
// select for option changes and called Tom Select's sync() on every
// mutation, but sync() itself writes back to that same select's DOM
// (mirroring the selected option for native form compatibility) — which
// re-triggered the same observer, forever, pegging the main thread. This
// version guards every place that can mutate an observed select's DOM by
// disconnecting its observer first and reconnecting only after that
// mutation has fully settled (via setTimeout 0, i.e. next tick), which is
// the standard fix for MutationObserver re-entrancy. Kept deliberately
// simple beyond that — no per-select polling loop, no disabled-attribute
// observer — specifically to minimize any further feedback-loop surface
// until this has been live and stable for a while.
(function () {
  var ENHANCED_FLAG = 'ssEnhanced';

  function shouldSkip(select) {
    if (!select || select.tagName !== 'SELECT') return true;
    if (select.multiple) return true;
    if (select.dataset && select.dataset.noSearch === 'true') return true;
    return false;
  }

  // Shared by watchForOptionChanges' MutationObserver callback and by
  // bridgeValueProperty below - both need to rebuild Tom Select's option
  // cache strictly from the select's current DOM children, and both must
  // disconnect the observer first (clearOptions+sync writes the selected
  // option's state back onto the DOM for native form compatibility, which
  // would otherwise immediately re-trigger the very observer this guards).
  // A previous version let bridgeValueProperty call instance.sync() on its
  // own, un-disconnected and without clearing stale cache entries first -
  // when a cascading dropdown clears+rebuilds its real <option>s and sets
  // .value= to the lone result in the same synchronous tick (the
  // "auto-select the only match" pattern several pages use), Tom Select's
  // cache could still be holding a *stale, already-detached* <option> node
  // from before the rebuild. Mirroring the selection back with that stale
  // cache re-attached the old node alongside the freshly-created one with
  // the same value, visibly duplicating it in the native <select>. Routing
  // both call sites through one clear-then-rebuild-from-DOM resync removes
  // that stale entry before anything gets mirrored back.
  function makeResync(select, instance) {
    var observer;
    function resync() {
      if (observer) observer.disconnect();
      try {
        instance.clearOptions(function () { return false; });
        instance.sync();
      } catch (e) {}
      setTimeout(function () {
        try {
          if (observer) observer.observe(select, { childList: true, subtree: true });
        } catch (e) {}
      }, 0);
    }
    observer = new MutationObserver(resync);
    observer.observe(select, { childList: true, subtree: true });
    return resync;
  }

  function bridgeValueProperty(select, instance, resync) {
    // Lets existing app code keep doing `select.value = x` (e.g. pre-
    // filling a dropdown when opening a record to edit) and have the
    // Tom Select UI reflect it, with no MutationObserver involved at all
    // — a direct property override, not something that can feed back on
    // itself the way a DOM-mutation observer can.
    try {
      var desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
      if (!desc || !desc.get || !desc.set) return;
      Object.defineProperty(select, 'value', {
        configurable: true,
        enumerable: true,
        get: function () {
          return desc.get.call(select);
        },
        set: function (v) {
          desc.set.call(select, v);
          var actual = desc.get.call(select);
          try {
            // If the caller just appended a brand-new <option> and set
            // .value= to it in the same synchronous tick (the standard
            // "keep this record's saved value selectable even if it's
            // fallen out of the current option list" pattern used across
            // the app), the real underlying <select> already has the
            // right value at this point - but Tom Select's own internal
            // option cache doesn't know about that new <option> yet,
            // since that only happens via the MutationObserver below,
            // which runs asynchronously. setValue() then silently fails
            // to visually select a value it doesn't recognize, even
            // though the native select is already correct. Resync from
            // the DOM right now, synchronously, before every assignment -
            // not only when instance.options[actual] is still empty.
            // A cascading dropdown (customer -> their quotes, etc.) clears
            // and rebuilds its real <option>s on every change, then
            // auto-selects the sole remaining match via this same .value=
            // path; the *value* can be one Tom Select already has cached
            // from before that rebuild, even though the <option> element
            // backing it was just torn down and replaced by a new one.
            // setValue() then mirrors the selection onto whatever <option>
            // node its stale cache still references for that value - if
            // that node was already detached from the rebuild, it gets
            // re-attached alongside the fresh node the app just created,
            // duplicating it in the native <select>. Resyncing from the
            // DOM every time (see makeResync above for why this must be
            // the same clear-then-rebuild resync the MutationObserver
            // itself uses, not a bare, un-disconnected instance.sync())
            // keeps the cache's option references pointing at whatever is
            // actually in the DOM right now, so there's nothing stale left
            // for setValue() to re-attach.
            if (actual) {
              resync();
            }
            instance.setValue(actual, true);
          } catch (e) {}
        }
      });
    } catch (e) {
      // Non-fatal — the select just won't visually reflect a direct
      // .value= assignment from existing app code in this rare case.
    }
  }

  function enhance(select) {
    if (shouldSkip(select)) return;
    if (select.dataset && select.dataset[ENHANCED_FLAG] === '1') return;
    if (typeof TomSelect === 'undefined') return;

    select.dataset[ENHANCED_FLAG] = '1';

    try {
      var instance = new TomSelect(select, {
        create: false,
        allowEmptyOption: true,
        maxOptions: null,
        placeholder: select.getAttribute('data-placeholder') || undefined,
        // Many pages in this app put selects inside a rounded card that
        // uses overflow:hidden purely to clip the table underneath to its
        // rounded corners (e.g. leads.html's Lead Registry card). Left at
        // its default, Tom Select nests the open dropdown panel inside
        // that same card, so it gets silently clipped away the moment it
        // would extend past the card's edge - the control itself looks
        // and behaves correctly (it opens, a value can still be set
        // programmatically), but no option list is ever visible to click,
        // which is worse than an outright missing feature because nothing
        // *looks* broken until you actually try to pick something. Opening
        // the panel into <body> instead escapes every ancestor's overflow
        // clipping; Tom Select still positions it directly under the
        // control itself.
        dropdownParent: 'body'
      });

      if (select.disabled) instance.disable();

      // Every cascading-dropdown feature in this app (pick a customer,
      // scope the next field to it, auto-fill a third from a lookup, ...)
      // is wired through a plain onchange="..." attribute on the real
      // <select>, which only fires from a genuine native 'change' Event.
      // Whether Tom Select's own UI reliably dispatches one when the user
      // clicks an option (as opposed to only updating its own internal
      // display) isn't something to leave to chance - especially with
      // bridgeValueProperty below overriding this select's `value`
      // property, which could plausibly intercept part of Tom Select's own
      // internal sync path. Firing a real event here on every value change
      // Tom Select itself reports guarantees onchange handlers actually
      // run; setValue(..., true) calls elsewhere (silent, used to mirror
      // an external .value= write back into Tom Select's UI) don't fire
      // this, so it doesn't loop back on itself.
      instance.on('change', function () {
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });

      var resync = makeResync(select, instance);
      bridgeValueProperty(select, instance, resync);
    } catch (e) {
      console.warn('Searchable dropdown enhancement failed for a <select>:', e);
    }
  }

  function enhanceWithin(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.tagName === 'SELECT') {
      enhance(node);
      return;
    }
    if (!node.querySelectorAll) return;
    var found = node.querySelectorAll('select');
    for (var i = 0; i < found.length; i++) enhance(found[i]);
  }

  function injectOverrideStyles() {
    if (document.getElementById('ss-style-overrides')) return;
    var style = document.createElement('style');
    style.id = 'ss-style-overrides';
    style.textContent =
      // width:100% (not a JS-measured pixel value) matters here: these
      // selects mostly live inside modals that start out hidden
      // (display:none), and Tom Select would otherwise measure a 0px
      // container at init time and render squished once the modal opens.
      '.ts-wrapper{font-size:inherit;width:100%;}' +
      '.ts-control{min-height:unset;padding:0.45rem 0.65rem;font-size:0.8rem;line-height:1.25rem;' +
      'border-radius:0.5rem;border-color:#cbd5e1;width:100%;box-sizing:border-box;}' +
      '.ts-control input{font-size:0.8rem;}' +
      '.ts-wrapper.single .ts-control{background:#fff;}' +
      '.ts-dropdown{z-index:99999;font-size:0.8rem;border-radius:0.5rem;overflow:hidden;}' +
      '.ts-dropdown .option{padding:0.4rem 0.65rem;}' +
      '.ts-dropdown .active{background-color:#982B68;color:#fff;}' +
      '.ts-control.focus{box-shadow:0 0 0 2px rgba(152,43,104,0.35);border-color:#982B68;}';
    document.head.appendChild(style);
  }

  function boot() {
    if (typeof TomSelect === 'undefined') {
      setTimeout(boot, 150);
      return;
    }
    injectOverrideStyles();
    enhanceWithin(document.body);

    var pageObserver = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) enhanceWithin(added[j]);
      }
    });
    pageObserver.observe(document.body, { childList: true, subtree: true });

    // form.reset() (used by every "open modal for a new record" flow in
    // this app - Leads, Quotations, Orders, Invoices, ...) resets each
    // native <select>'s real value correctly, but Tom Select has no
    // built-in listener for the form's 'reset' event at all, so its own
    // displayed UI is left showing whatever it displayed before the
    // reset - e.g. opening a brand-new lead right after editing one that
    // was "Order Confirmed" would still show "Order Confirmed" in the
    // Stage dropdown's visible UI, even though the underlying field was
    // correctly reset. By the time this listener runs the native reset
    // has already completed (dispatched after values are recomputed, per
    // spec), so re-reading each select's now-correct value and pushing
    // it into its Tom Select instance brings the visible UI back in sync.
    document.addEventListener('reset', function (e) {
      if (!e.target || e.target.tagName !== 'FORM') return;
      var selects = e.target.querySelectorAll('select');
      for (var i = 0; i < selects.length; i++) {
        var select = selects[i];
        if (select.tomselect) {
          try { select.tomselect.setValue(select.value, true); } catch (err) {}
        }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
