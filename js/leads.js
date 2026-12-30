var currentLeadContacts = [];
      var currentLeadProducts = [];
      // Product rows the app filled in by itself ("+ Add Product" / a new
      // Lead start with the first product of the list) and the user has not
      // touched yet. Only such a row may be taken over by a quick-added
      // "+ New Product (Master List)"; a row the user chose stays as it is
      // (bug 2026-12-22: the 2nd, existing product was silently replaced).
      var autoFilledLeadRows = new WeakSet();
      function markLeadRowTouched(idx) {
        if (currentLeadProducts[idx]) autoFilledLeadRows.delete(currentLeadProducts[idx]);
      }
      var activeLeadAttachments = [];

      // A lead can be worked by its original owner (whoever created it -
      // never changes, keeps origination credit) AND, once explicitly
      // assigned, by one other person handling day-to-day follow-up and
      // processing - so a lead owner can hand a deal to a colleague
      // without sharing login credentials. Admin/Super Admin can always
      // act on anything. Mirrors firestore.rules' isLeadOwnerAssigneeOrAdmin()
      // - this is the client-side UI gate; the Firestore rule is what
      // actually enforces it.
      // Lead Registry visibility (distinct from canEditLead/canReassignLead
      // above): sees every lead the whole team generates if ANY of -
      //  - role Super Admin (owner, 2026-12-11: only Developer, Director
      //    and Sales Head hold it; the developer login has no employee
      //    record, so it could never get the per-person tick below),
      //  - Director (hasApprovalAuthority treats isDirector as all flags),
      //  - the per-person "Can View All Leads" tick on the Employees page.
      // Everyone else (including Admin/Manager) sees only leads they
      // created or are assigned to.
      function canViewAllTeamLeads() {
        if (localStorage.getItem('userRole') === 'super_admin') return true;
        return typeof hasApprovalAuthority === 'function' && hasApprovalAuthority('canViewAllLeads');
      }

      function canEditLead(lead) {
        if (!lead) return true; // creating a brand-new lead - the creator always can
        if (window.isLeadershipOrAdmin && window.isLeadershipOrAdmin()) return true;
        var myEmpId = localStorage.getItem('employeeId');
        return lead.employeeId === myEmpId || lead.assignedToEmployeeId === myEmpId;
      }

      // Only the lead's original owner or an Admin/Super Admin may change
      // WHO it's assigned to - the assignee themselves can work the lead
      // but can't hand it off to someone else.
      function canReassignLead(lead) {
        if (!lead) return true;
        if (window.isLeadershipOrAdmin && window.isLeadershipOrAdmin()) return true;
        var myEmpId = localStorage.getItem('employeeId');
        return lead.employeeId === myEmpId;
      }

      function formatLeadFileSize(bytes) {
        if (!bytes || bytes === 0) return '0 B';
        var k = 1024;
        var sizes = ['B', 'KB', 'MB', 'GB'];
        var i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
      }

      // Max attachment size: a real 100 MB, backed by Firebase Storage
      // rather than embedded as base64 inside this lead's own Firestore
      // document (which hard-caps at 1,048,576 bytes). Only the
      // {name, size, type, url} reference is stored on the record itself
      // (and copied onto any Quotation/Order/Invoice created from this deal).
      var LEAD_ATTACHMENT_MAX_BYTES = 100 * 1024 * 1024;

      function handleLeadFilesSelected(e) {
        var files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        var currentCount = activeLeadAttachments.length;
        if (currentCount + files.length > 10) {
          alert("Attachment limit exceeded: Maximum 10 files allowed. You can only add " + (10 - currentCount) + " more file(s).");
          e.target.value = '';
          return;
        }

        if (!window.RevOpsStore.isFirebaseStorageAvailable()) {
          alert("File storage isn't available right now (you may be offline, or signed out). Please refresh the page and try again before attaching files.");
          e.target.value = '';
          return;
        }

        var totalCurrentBytes = activeLeadAttachments.reduce(function(acc, f) { return acc + (f.size || 0); }, 0);

        files.forEach(function(file) {
          if (totalCurrentBytes + file.size > LEAD_ATTACHMENT_MAX_BYTES) {
            alert("File '" + file.name + "' would push this lead's attachments over the 100 MB total limit. Skipping this file.");
            return;
          }
          if (activeLeadAttachments.length >= 10) return;
          totalCurrentBytes += file.size;

          var placeholder = { name: file.name, size: file.size, type: file.type || 'application/octet-stream', uploading: true };
          activeLeadAttachments.push(placeholder);
          renderLeadAttachedFilesList();

          window.RevOpsStore.uploadAttachmentToStorage(file, 'leads').then(function(uploaded) {
            Object.assign(placeholder, uploaded);
            delete placeholder.uploading;
            renderLeadAttachedFilesList();
          }).catch(function(err) {
            var idx = activeLeadAttachments.indexOf(placeholder);
            if (idx !== -1) activeLeadAttachments.splice(idx, 1);
            alert("Could not upload '" + file.name + "': " + (err && err.message || err));
            renderLeadAttachedFilesList();
          });
        });

        e.target.value = '';
      }

      function removeLeadAttachment(idx) {
        activeLeadAttachments.splice(idx, 1);
        renderLeadAttachedFilesList();
      }

      function renderLeadAttachedFilesList() {
        var container = document.getElementById('lead-attached-files-list');
        var countBadge = document.getElementById('lead-files-count-badge');
        if (!container) return;

        container.innerHTML = '';
        var totalBytes = activeLeadAttachments.reduce(function(acc, f) { return acc + (f.size || 0); }, 0);

        if (countBadge) {
          countBadge.innerText = activeLeadAttachments.length + " / 10 files (" + formatLeadFileSize(totalBytes) + " / 100 MB)";
        }

        activeLeadAttachments.forEach(function(file, idx) {
          var item = document.createElement('div');
          item.className = "bg-slate-950 p-2.5 rounded-xl border border-slate-700 flex items-center justify-between";
          item.innerHTML = `
            <div class="min-w-0">
              <p class="text-xs font-bold text-white truncate" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</p>
              <p class="text-[10px] ${file.uploading ? 'text-amber-500' : 'text-slate-500'} font-medium">${file.uploading ? '⏳ Uploading…' : formatLeadFileSize(file.size)}</p>
            </div>
            <button type="button" onclick="removeLeadAttachment(${idx})" class="p-1 text-slate-500 hover:text-rose-500 rounded text-base font-bold leading-none cursor-pointer" title="Remove File">&times;</button>
          `;
          container.appendChild(item);
        });

        renderLeadDealAttachmentsList();
      }

      // "All Attachments for This Deal" - merges this Lead's own
      // (possibly not-yet-saved) attachments with whatever's attached on
      // every Quotation/Order/Invoice raised against it.
      function renderLeadDealAttachmentsList() {
        var container = document.getElementById('lead-deal-attachments-list');
        if (!container) return;
        var docId = document.getElementById('lead-doc-id').value;
        var leads = window.RevOpsStore.getCollection('leads') || [];
        var existing = docId ? leads.find(function(l) { return l.id === docId; }) : null;
        var recordForChain = existing
          ? Object.assign({}, existing, { attachments: activeLeadAttachments })
          : { id: docId || null, attachments: activeLeadAttachments };
        var merged = window.RevOpsStore.getDealChainAttachments('leads', recordForChain);
        container.innerHTML = window.renderDealAttachmentsListHtml(merged);
      }

      // Maps older wording ("Project", "Spare/Service" - from before
      // Industry Vertical and Vertical Classification both read the same
      // master list) onto the current Vertical Classification names, so an
      // existing lead saved under the old wording still shows up selected
      // instead of coming up blank.
      function normalizeVerticalClassification(raw) {
        var v = (raw || '').trim();
        if (!v) return '';
        if (/service|parts|spare/i.test(v)) return 'Service and Parts';
        if (/project/i.test(v)) return 'Projects';
        return v;
      }

      document.addEventListener('DOMContentLoaded', function() {
        if (checkAuth(['admin', 'manager', 'staff'])) {
          initLeadsPage();
          subscribeLeadMasterDataLiveRefresh();
          // Leads saved offline carry a provisional number - confirm or
          // renumber them once online (same as quotations).
          var confirmOfflineLeadNumbers = function() {
            window.RevOpsStore.confirmProvisionalNumbers('leads', 'leadNumber', function(num) {
              return String(num).replace(/\d+$/, '');
            }).then(function(changes) {
              if (!changes || !changes.length) return;
              renderLeadsTable();
              alert('While you were offline, someone else used the same lead number:\n' +
                changes.map(function(c) { return c.from + ' is now ' + c.to; }).join('\n'));
            }).catch(function() {});
          };
          setTimeout(confirmOfflineLeadNumbers, 8000);
          // Admin device: give old leads their duplicate-check keys (once a day).
          setTimeout(function() { window.RevOpsStore.backfillLeadDupKeys(); }, 12000);
          window.addEventListener('online', function() { setTimeout(confirmOfflineLeadNumbers, 8000); });
        }
      });

      // The Master Data sync fix (initRealtimeSyncAll) guarantees these
      // lists eventually land in localStorage, but populateLeadMasterDropdowns
      // only ever runs once, the instant the Add/Edit Lead modal is opened -
      // on a device opening it for the very first time, that can race the
      // async Firestore fetch and render the dropdown empty before the data
      // has arrived, with nothing to re-populate it afterwards. Subscribing
      // here means the moment Firestore actually delivers each list, any
      // open modal (and the vertical filter) refreshes immediately instead
      // of silently staying empty until the page is manually reloaded.
      function subscribeLeadMasterDataLiveRefresh() {
        if (!window.RevOpsStore || typeof window.RevOpsStore.subscribeRealtimeSync !== 'function') return;
        ['companyMaster', 'leadSourceMaster', 'verticalClassificationMaster', 'projectSectorMaster', 'currencyMaster'].forEach(function(colName) {
          window.RevOpsStore.subscribeRealtimeSync(colName, function() {
            populateLeadMasterDropdowns();
            populateLeadVerticalFilter();
          });
        });
      }

      // Vertical filter - same Master Data > Vertical Classification list
      // the Vertical Classification field on the lead form itself uses, so
      // the table can actually be filtered down to every vertical a lead
      // can be tagged with. Pulled out of initLeadsPage so the live-sync
      // callback below can also re-run it once Firestore delivers this
      // list after page load, not only on the initial page render.
      function populateLeadVerticalFilter() {
        var vertFilterSelect = document.getElementById('lead-vertical-filter');
        if (!vertFilterSelect) return;
        var vertItems = (window.RevOpsStore.getCollection('verticalClassificationMaster') || []).filter(function(it) { return it.isActive !== false; });
        var currentVertFilter = vertFilterSelect.value;
        vertFilterSelect.innerHTML = '<option value="All">All Verticals</option>' + vertItems.map(function(it) {
          return '<option value="' + escapeHtml(it.name) + '">' + escapeHtml(it.name) + '</option>';
        }).join('');
        if (currentVertFilter && (currentVertFilter === 'All' || vertItems.some(function(it) { return it.name === currentVertFilter; }))) {
          vertFilterSelect.value = currentVertFilter;
        }
      }

      function initLeadsPage() {
        // The funnel bar + table render at the end of this function always
        // run before Firestore's real-time listeners (just started by
        // checkAuth) have delivered their first real snapshot - so this
        // registers an automatic redraw the moment live data actually
        // arrives, instead of staying stuck on whatever was cached before
        // this page load (which, on a device whose local storage has been
        // full for a while, can be badly out of date or even empty).
        window.RevOpsStore.onAnySync = function() { renderFunnelBar(); renderLeadsTable(); renderOrphanOwnerPanel(); };

        var employees = window.RevOpsStore.getCollection('employees') || [];

        populateLeadVerticalFilter();

        // The "Lead Owner" filter only makes sense for whoever can actually
        // see every lead (see canViewAllTeamLeads below) - everyone else
        // only ever sees their own, so a dropdown of other people's names
        // would be empty noise.
        if (canViewAllTeamLeads()) {
          var wrapper = document.getElementById('lead-filter-wrapper');
          var select = document.getElementById('lead-emp-filter');
          if (wrapper && select) {
            wrapper.classList.remove('hidden');
            var currentOwnerVal = select.value;

            // searchable-select.js (Tom Select) enhances every <select> on
            // the page exactly once, at DOMContentLoaded - before this
            // wrapper div is ever unhidden, while this control is still
            // display:none and empty. Tom Select measures a collapsed,
            // invisible container at that moment and never recovers once
            // the wrapper is shown later: it renders as a tiny box with no
            // working dropdown, even though the right names are genuinely
            // in its option list underneath. Tear that broken instance down
            // and swap in a plain, un-enhanced clone of the <select> now
            // that the control is actually visible - searchable-select.js's
            // own "a <select> was just added to the page" watcher picks the
            // clone up and builds Tom Select against it fresh, this time
            // while it has real, visible layout to measure.
            if (select.tomselect) {
              try { select.tomselect.destroy(); } catch (eDestroy) {}
            }
            var freshSelect = select.cloneNode(false);
            delete freshSelect.dataset.ssEnhanced;
            select.parentNode.replaceChild(freshSelect, select);
            select = freshSelect;

            // Build the whole option list as one HTML string and assign it
            // in a single write, then conditionally restore .value - this
            // mirrors populateLeadVerticalFilter() above exactly (the one
            // dropdown on this page already proven to render correctly).
            select.innerHTML = '<option value="All">All Lead Owners</option>' + employees.map(function(e) {
              return '<option value="' + escapeHtml(e.employeeId) + '">' + escapeHtml(e.fullName + " (" + e.employeeId + ")") + '</option>';
            }).join('');
            if (currentOwnerVal && (currentOwnerVal === 'All' || employees.some(function(e) { return e.employeeId === currentOwnerVal; }))) {
              select.value = currentOwnerVal;
            }
          }
        }

        // Quick "add a brand-new product without leaving this Lead" button
        // is Super Admin / Admin only - matches Master Data's own edit
        // restriction (productsMaster write access is likewise gated to
        // these two roles in firestore.rules), since this writes straight
        // into the same master list.
        var newProductBtn = document.getElementById('btn-lead-new-product');
        if (newProductBtn) {
          newProductBtn.classList.toggle('hidden', !canQuickAddProduct());
        }

        renderFunnelBar();
        renderLeadsTable();
        renderOrphanOwnerPanel();
      }

      // Admin-only yellow box (2026-12-30): leads / quotations / orders /
      // AMC orders saved under a salesperson ID nobody has now (old sample
      // IDs E-002, E-018...) or only a typed name. They show as extra rows in
      // the Morning Briefing and aren't linked to the real person. One row per
      // old ID / name; the admin picks the person (suggested only on a clear
      // full-name match) and clicks "Move records". Logic: RevOpsStore.
      // getOrphanSalesOwnerGroups / relinkSalesOwnerGroup.
      function renderOrphanOwnerPanel() {
        var panel = document.getElementById('lead-owner-orphan-panel');
        if (!panel) return;
        if (!(window.isLeadershipOrAdmin && window.isLeadershipOrAdmin())) { panel.classList.add('hidden'); return; }
        var info = window.RevOpsStore.getOrphanSalesOwnerGroups();
        var groups = info.groups;
        var unassignedLeads = info.unassigned.leads;
        var dupPairs = info.possibleDuplicateEmployees;
        if (!groups.length && !unassignedLeads.length && !dupPairs.length) { panel.classList.add('hidden'); panel.innerHTML = ''; return; }

        var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) { return e.employeeId; })
          .slice().sort(function(a, b) { return String(a.fullName || '').localeCompare(String(b.fullName || '')); });
        window._ownerOrphanChoice = window._ownerOrphanChoice || {};
        function countText(counts) {
          return Object.keys(counts).map(function(k) { return counts[k] + ' ' + k + (counts[k] === 1 ? '' : 's'); }).join(' · ');
        }
        var rows = groups.map(function(g, i) {
          var selId = 'owner-orphan-target-' + i;
          var chosen = g.suggestedEmployeeId, fromNameMatch = !!g.suggestedEmployeeId;
          if (Object.prototype.hasOwnProperty.call(window._ownerOrphanChoice, g.key)) { chosen = window._ownerOrphanChoice[g.key]; fromNameMatch = false; }
          var options = '<option value="">-- Choose the right person --</option>' + employees.map(function(e) {
            var inactive = e.isActive === false ? ' - inactive' : '';
            return '<option value="' + escapeHtml(e.employeeId) + '"' + (e.employeeId === chosen ? ' selected' : '') + '>' +
              escapeHtml((e.fullName || e.employeeId) + ' (' + e.employeeId + ')' + inactive) + '</option>';
          }).join('');
          var hint = fromNameMatch
            ? '<span class="text-emerald-700 font-semibold">Suggested by name - please check.</span>'
            : chosen ? '' : (g.candidates.length ? '<span class="text-amber-800">Possible: ' + escapeHtml(g.candidates.join(', ')) + '</span>' : '<span class="text-slate-500">No clear name match - choose the person.</span>');
          var idText = g.oldId ? 'old ID ' + g.oldId : 'name typed, no Employee ID';
          return `
            <div class="owner-orphan-row bg-white rounded-xl border border-amber-200 p-3 flex flex-col lg:flex-row lg:items-center gap-3">
              <div class="flex-1 min-w-0">
                <div class="font-bold text-slate-900">${escapeHtml(g.names.join(' / ') || 'No name')} <span class="font-mono text-slate-500">(${escapeHtml(idText)})</span></div>
                <div class="text-[11px] text-slate-600">${escapeHtml(countText(g.counts))}</div>
                <div class="text-[11px] mt-0.5">${hint}</div>
              </div>
              <div class="flex items-center gap-2">
                <select id="${selId}" onchange="window._ownerOrphanChoice[${jsArg(g.key)}] = this.value" class="px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 max-w-[60vw] sm:max-w-xs">${options}</select>
                <button onclick="relinkOrphanOwner(${jsArg(g.key)}, ${jsArg(selId)})" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-lg whitespace-nowrap">Move records</button>
              </div>
            </div>`;
        }).join('');

        var total = groups.reduce(function(s, g) { return s + g.total; }, 0);
        var html = '';
        if (groups.length) {
          html += `
            <div>
              <h3 class="text-sm font-bold text-amber-900">⚠ ${total} sales record${total === 1 ? ' is' : 's are'} not linked to any current employee</h3>
              <p class="text-amber-900 mt-1">These leads / quotations / orders are saved under a salesperson ID that nobody has now (usually an old ID from the app's first version) or only a typed name. That is why one person shows up 2-3 times in the Morning Briefing, and why these records don't appear in that person's reminders and scorecard. Choose the right person for each row and click <b>Move records</b>.</p>
            </div>
            <div class="space-y-2">${rows}</div>`;
        }
        if (dupPairs.length) {
          html += `<div class="bg-white rounded-xl border border-amber-200 p-3"><b class="text-amber-900">Please check on the Employees page - these look like the same person entered twice:</b><ul class="list-disc ml-5 mt-1">` +
            dupPairs.map(function(p) { return '<li>' + escapeHtml(p[0].fullName + ' (' + p[0].employeeId + ')') + ' and ' + escapeHtml(p[1].fullName + ' (' + p[1].employeeId + ')') + '</li>'; }).join('') +
            `</ul><p class="text-[11px] text-slate-500 mt-1">If they are the same person, tell your developer - records are not merged automatically. If they are different people, ignore this.</p></div>`;
        }
        if (unassignedLeads.length) {
          var list = unassignedLeads.slice(0, 200).map(function(l) { return (l.leadNumber || l.id) + (l.customerName ? ' · ' + l.customerName : ''); });
          html += `<details class="bg-white rounded-xl border border-amber-200 p-3"><summary class="cursor-pointer font-bold text-amber-900">${unassignedLeads.length} lead${unassignedLeads.length === 1 ? ' has' : 's have'} no salesperson at all (shown as "Not assigned" in the briefing) - click to see them</summary>
            <p class="text-[11px] text-slate-600 mt-1">These are not moved by this box. Open each lead and hand it over to the right person.</p>
            <div id="owner-unassigned-list" class="mt-2 text-[11px] text-slate-700 max-h-48 overflow-y-auto">${list.map(escapeHtml).join('<br>')}${unassignedLeads.length > 200 ? '<br>...' : ''}</div></details>`;
        }
        panel.innerHTML = html;
        panel.classList.remove('hidden');
      }

      function relinkOrphanOwner(groupKey, selectId) {
        var sel = document.getElementById(selectId);
        var newId = sel ? sel.value : '';
        if (!newId) { alert('Please choose the person these records belong to.'); return; }
        var emp = (window.RevOpsStore.getCollection('employees') || []).find(function(e) { return e.employeeId === newId; });
        var g = (window.RevOpsStore.getOrphanSalesOwnerGroups().groups || []).find(function(x) { return x.key === groupKey; });
        if (!g) { renderOrphanOwnerPanel(); return; }
        var what = Object.keys(g.counts).map(function(k) { return g.counts[k] + ' ' + k + (g.counts[k] === 1 ? '' : 's'); }).join(', ');
        if (!confirm('Move ' + what + ' from "' + (g.names.join(' / ') || g.oldId) + '" to ' + (emp ? emp.fullName : newId) + ' (' + newId + ')?\n\nThis changes only the salesperson on these records.')) return;
        var btns = document.querySelectorAll('.owner-orphan-row button');
        btns.forEach(function(b) { b.disabled = true; });
        var row = sel.closest('.owner-orphan-row');
        var btn = row ? row.querySelector('button') : null;
        if (btn) btn.textContent = 'Saving...';
        window.RevOpsStore.relinkSalesOwnerGroup(groupKey, newId, function(doneCount, all) {
          if (btn) btn.textContent = 'Saving ' + doneCount + ' / ' + all + '...';
        }).then(function(res) {
          delete window._ownerOrphanChoice[groupKey];
          renderFunnelBar();
          renderLeadsTable();
          renderOrphanOwnerPanel();
          var name = emp ? emp.fullName : newId;
          if (res.offline) { alert('No internet connection - nothing was moved. Please try again when you are online.'); return; }
          var msg = res.moved + ' record' + (res.moved === 1 ? '' : 's') + ' moved to ' + name + ' and saved in the database.';
          if (res.failed) {
            msg += '\n\n' + res.failed + ' record' + (res.failed === 1 ? ' was' : 's were') + ' REFUSED by the database and left as before (' + res.error + '). ' +
              'They are still in the yellow box. Please send a screenshot of this message to your developer.';
          } else {
            msg += ' They will show under this name in the next Morning Briefing.';
          }
          alert(msg);
        });
      }
      window.relinkOrphanOwner = relinkOrphanOwner;

      function canQuickAddProduct() {
        var role = localStorage.getItem('userRole');
        return role === 'super_admin' || role === 'admin';
      }

      // Populates the Lead Source / Industry Vertical / Project Sector /
      // Vertical Classification / Currency dropdowns from their master
      // lists (Master Data page), preserving the current selection if it's
      // still a valid option after refresh.
      function populateLeadMasterDropdowns() {
        function fillSelect(selectId, collectionName) {
          var select = document.getElementById(selectId);
          if (!select) return;
          var items = (window.RevOpsStore.getCollection(collectionName) || []).filter(function(it) { return it.isActive !== false; });
          var currentVal = select.value;
          select.innerHTML = items.map(function(it) {
            return '<option value="' + escapeHtml(it.name) + '">' + escapeHtml(it.name) + '</option>';
          }).join('');
          if (currentVal && items.some(function(it) { return it.name === currentVal; })) {
            select.value = currentVal;
          }
        }

        // Company (legal entity) — Measure DI or Aditya. Value is the
        // companyMaster record's id, not its name, so this can't reuse the
        // generic fillSelect() above (which keys options on it.name).
        var coSelect = document.getElementById('inp-lead-company');
        if (coSelect) {
          var companies = window.RevOpsStore.getActiveCompanies();
          var currentCo = coSelect.value;
          coSelect.innerHTML = companies.map(function(c) {
            return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</option>';
          }).join('');
          if (currentCo && companies.some(function(c) { return c.id === currentCo; })) {
            coSelect.value = currentCo;
          } else {
            coSelect.value = window.RevOpsStore.getDefaultCompanyId();
          }
        }

        fillSelect('inp-lead-source', 'leadSourceMaster');
        // Industry Vertical / Project Sector - merged into one field from
        // Master Data > Project Sector / Origin (Steel, Cement,
        // Infrastructure, Mining, Other Industries, Power Plant, etc.).
        // This used to be two separate fields on this form ("Industry
        // Vertical" wrongly reading the Vertical Classification list, plus
        // a conditionally-shown "Project Sector / Origin" box reading this
        // same list) - pure duplicate data entry once both pointed at the
        // same concept, so they're combined into the single field here.
        // Vertical Classification (Service and Parts/Projects/Crane/
        // Onboard, just below) is the one field that actually drives the
        // Product Name filter - see getProductsForLeadCascade.
        fillSelect('inp-lead-industry', 'projectSectorMaster');
        fillSelect('inp-lead-vertical', 'verticalClassificationMaster');

        var curSelect = document.getElementById('inp-lead-currency');
        if (curSelect) {
          var currencies = (window.RevOpsStore.getCollection('currencyMaster') || []).filter(function(it) { return it.isActive !== false; });
          var currentCur = curSelect.value;
          curSelect.innerHTML = currencies.map(function(c) {
            return '<option value="' + escapeHtml(c.code) + '">' + escapeHtml(c.code) + ' - ' + escapeHtml(c.name) + ' (' + escapeHtml(c.symbol) + ')</option>';
          }).join('');
          if (currentCur && currencies.some(function(c) { return c.code === currentCur; })) {
            curSelect.value = currentCur;
          } else {
            var inr = currencies.find(function(c) { return c.code === 'INR'; });
            if (inr) curSelect.value = 'INR';
          }
        }
      }

      // Product Name is filtered by Vertical Classification alone - by
      // explicit decision, confirmed again when Industry Vertical /
      // Project Sector was reworked to pull from Master Data > Project
      // Sector / Origin (Steel, Cement, Infrastructure, etc.): that field
      // identifies which industry the customer is in, not which product
      // line applies, so it plays no part in this filter.
      function getProductsForLeadCascade(industryVertical, projectSector, vertical) {
        return getProductsByVertical(vertical);
      }

      function getCurrentLeadCascadeValues() {
        return {
          industryVertical: (document.getElementById('inp-lead-industry') || {}).value || '',
          vertical: (document.getElementById('inp-lead-vertical') || {}).value || 'Projects'
        };
      }

      function getProductsByVertical(vertical) {
        var masterProducts = window.RevOpsStore.getCollection('productsMaster') || [];
        if (masterProducts.length === 0) {
          // Default fallbacks by vertical
          var defaults = {
            'Projects': [
              { name: 'Dynamic In-Motion Train Weigher (IMW-500)', spec: '200T Capacity, High-Speed Pitless, Accuracy 0.2%', hsn: '90318000', price: 4500000 },
              { name: 'Automated Slag Yard Weighing & Tracking (ASW-2000)', spec: 'Heavy Duty Heat Resistant RFID Automation', hsn: '84238900', price: 2800000 },
              { name: 'Ladle Turret Weighing System (LTW-350)', spec: '350-Ton High Temperature Metrology Grade', hsn: '90318000', price: 3850000 },
              { name: 'Blast Furnace Automatic Hopper Scale (BFH-100)', spec: 'Batch Dosing +/-0.1% Repeatability', hsn: '84238900', price: 3200000 },
              { name: 'Surface Laser Profiling Scanner (SLS-4K)', spec: '4K Laser Triangulation 0.01mm resolution', hsn: '90314900', price: 2200000 }
            ],
            'Onboard': [
              { name: 'Onboard Tipper Weighing Scale (OTW-30T)', spec: 'Wireless Axle Load & Gross Weigher for Heavy Tippers', hsn: '84238900', price: 480000 },
              { name: 'Excavator / Wheel Loader Dynamic Payload Scale (PLS-PRO)', spec: 'Real-time hydraulic lift pressure telemetry', hsn: '84238900', price: 395000 },
              { name: 'Dumper Truck Onboard Telematics Weigher (DTW-100)', spec: 'CAN-Bus J1939 telemetry with overload buzzer', hsn: '84238900', price: 550000 },
              { name: 'Garbage Compactor Bin Lifter Weigher (GCW-10)', spec: 'Solar-ready dynamic bin metrology', hsn: '84238900', price: 320000 }
            ],
            'Crane': [
              { name: 'Wireless Crane Scale 50T (CS-50W)', spec: 'Heavy Duty Cast Alloy IP67 with Handheld RF Terminal', hsn: '84238900', price: 240000 },
              { name: 'Overhead EOT Crane Load Limiter & Indicator (EOT-LL)', spec: 'Dual rope tension cell with display', hsn: '90318000', price: 185000 },
              { name: 'Digital Crane Scale 20T High Temp Shielded (CS-20HT)', spec: 'Heat radiation deflector for Foundry / Smelter', hsn: '84238900', price: 310000 },
              { name: 'Crane Boom Angle & Load Moment Indicator (LMI-500)', spec: 'Full color screen with anti-two-block sensor', hsn: '90318000', price: 650000 }
            ],
            'Service and Parts': [
              { name: '50-Ton Shear Beam Load Cell (SP-LC-50T)', spec: 'Stainless Steel IP68 3mV/V Class C3', hsn: '90318000', price: 45000 },
              { name: 'Optical Rotary Encoder 1000 PPR (SP-ENC-1000)', spec: 'Stainless Steel 10-30V DC Line Driver', hsn: '90319000', price: 18500 },
              { name: 'High-Brightness 6-Digit LED Scoreboard (SP-DISP-7S)', spec: '4-inch Red LED RS485/Modbus IP65', hsn: '85285900', price: 28000 },
              { name: 'IP68 Stainless Steel 4-Channel Junction Box (SP-JB-04IP)', spec: 'Surge protected with trim pots', hsn: '85369090', price: 6500 },
              { name: 'Annual Maintenance Contract (AMC) - Comprehensive', spec: '4 Quarterly PM Visits + 24/7 Breakdown Coverage + Spares', hsn: '998717', price: 180000 },
              { name: 'Annual Maintenance Contract (AMC) - Non-Comprehensive', spec: '4 Preventive Visits + Breakdown Labor Only', hsn: '998717', price: 75000 },
              { name: 'Emergency On-Site Calibration & Certification', spec: 'NABL Traceable weights calibration up to 100T', hsn: '998717', price: 35000 }
            ]
          };
          return defaults[vertical] || defaults['Projects'];
        }
        // A product saved under the old pre-unification wording (e.g.
        // "Spare/Service") would otherwise never strictly-equal the
        // current canonical vertical name and silently vanish from every
        // vertical's dropdown - this is exactly why the product picker
        // can come up empty on a real account with real Master Data
        // products, while a fresh/incognito session (zero productsMaster
        // records, so the hardcoded defaults above are used instead)
        // never shows the bug.
        return masterProducts.filter(function(p) { return normalizeVerticalClassification(p.vertical) === vertical; });
      }

      function handleVerticalChange() {
        var cascade = getCurrentLeadCascadeValues();
        var prods = getProductsForLeadCascade(cascade.industryVertical, cascade.projectSector, cascade.vertical);

        // Update any product rows that don't match the new vertical
        if (currentLeadProducts.length === 0) {
          addProductRow();
        } else {
          // Re-populate product options for all rows
          currentLeadProducts.forEach(function(p, i) {
            var exists = prods.some(function(mp) { return (mp.name || mp.productName) === p.name; });
            if (!exists && prods.length > 0) {
              var first = prods[0];
              p.name = first.name || first.productName;
              p.spec = first.spec || first.technicalSpec || '';
              p.hsn = first.hsn || first.hsnCode || '90318000';
              p.unitPrice = first.price || first.unitPrice || 0;
            }
          });
          renderLeadProducts();
        }
      }

      function addProductRow(existing) {
        var cascade = getCurrentLeadCascadeValues();
        var prods = getProductsForLeadCascade(cascade.industryVertical, cascade.projectSector, cascade.vertical);
        var first = prods.length > 0 ? prods[0] : { name: 'Standard Unit', spec: '', hsn: '90318000', price: 0 };

        var prod = existing || {
          name: first.name || first.productName,
          spec: first.spec || first.technicalSpec || '',
          hsn: first.hsn || first.hsnCode || '90318000',
          quantity: 1,
          unitPrice: first.price || first.unitPrice || 0
        };

        if (!existing) autoFilledLeadRows.add(prod);
        currentLeadProducts.push(prod);
        renderLeadProducts();
      }

      function removeProductRow(idx) {
        if (currentLeadProducts.length <= 1) {
          alert("A lead must contain at least one product line item.");
          return;
        }
        currentLeadProducts.splice(idx, 1);
        renderLeadProducts();
      }

      function renderLeadProducts() {
        var container = document.getElementById('lead-products-container');
        if (!container) return;
        container.innerHTML = '';

        var cascade = getCurrentLeadCascadeValues();
        var availableProducts = getProductsForLeadCascade(cascade.industryVertical, cascade.projectSector, cascade.vertical);
        // Matches what getProductsForLeadCascade actually filters by below
        // (Vertical Classification alone - see that function's own
        // comment) - this used to show Industry Vertical + Project
        // Sector instead, which hasn't driven the filter since products
        // stopped carrying those tags, so the label was actively
        // misleading about which field controlled the list.
        var cascadeLabel = cascade.vertical;

        currentLeadProducts.forEach(function(prod, i) {
          var card = document.createElement('div');
          card.className = "bg-slate-900/90 p-3 rounded-xl border border-slate-700 space-y-2.5 relative";

          var optionsHtml = availableProducts.map(function(p) {
            var pName = p.name || p.productName;
            var isSel = pName === prod.name ? 'selected' : '';
            return `<option value="${escapeHtml(pName)}" ${isSel}>${escapeHtml(pName)}</option>`;
          }).join('');

          card.innerHTML = `
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-extrabold uppercase text-indigo-400 tracking-wider flex items-center gap-1.5">
                <i class="fa-solid fa-cube"></i> Product Item #${i + 1}
              </span>
              ${currentLeadProducts.length > 1 ? `
                <button type="button" onclick="removeProductRow(${i})" class="text-rose-400 hover:text-rose-300 font-bold text-xs p-1 cursor-pointer flex items-center gap-1">
                  <i class="fa-solid fa-trash-can"></i> <span>Remove</span>
                </button>
              ` : ''}
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div class="sm:col-span-8">
                <label class="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Product Name (Filtered by ${escapeHtml(cascadeLabel)}) *</label>
                <select onchange="onLeadProductSelected(${i}, this.value)" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white font-semibold focus:outline-none focus:border-indigo-500">
                  ${optionsHtml}
                </select>
              </div>
              <div class="sm:col-span-4">
                <label class="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">HSN Code</label>
                <select onchange="currentLeadProducts[${i}].hsn = this.value; markLeadRowTouched(${i});" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white font-semibold focus:outline-none focus:border-indigo-500">
                  ${leadProductHsnOptionsHtml(prod.hsn)}
                </select>
              </div>
            </div>

            <div>
              <label class="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Technical Specification / Unique Specs (pre-filled from master - editable)</label>
              <input type="text" value="${escapeHtml(prod.spec || '')}" oninput="currentLeadProducts[${i}].spec = this.value; markLeadRowTouched(${i});" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-500" />
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label class="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Quantity *</label>
                <input type="number" min="1" value="${prod.quantity || 1}" oninput="updateLeadProductField(${i}, 'quantity', this.value, this)" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white font-bold text-center focus:outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label class="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Unit Price (₹, pre-filled from master - editable)</label>
                <input type="number" min="0" value="${prod.unitPrice || 0}" oninput="updateLeadProductField(${i}, 'unitPrice', this.value, this)" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white font-bold text-right focus:outline-none focus:border-indigo-500" />
              </div>
              <div>
                <label class="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">Line Total (₹)</label>
                <div class="lead-line-total-display px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-emerald-400 font-black text-right">
                  ₹${((Number(prod.quantity) || 1) * (Number(prod.unitPrice) || 0)).toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          `;

          container.appendChild(card);
        });

        updateLeadProductsTotal();
      }

      // HSN picker for each Lead product line - auto-fills from the
      // selected Product Master entry's own HSN (onLeadProductSelected),
      // but stays a real, changeable dropdown rather than a locked
      // readonly field, sourced from Master Data > HSN Codes so only
      // real codes can ever be chosen. A new code needed is added via
      // Master Data, not typed in here.
      function leadProductHsnOptionsHtml(selectedCode) {
        var items = (window.RevOpsStore.getCollection('hsnCodeMaster') || []).filter(function(it) { return it.isActive !== false; });
        return items.map(function(it) {
          return '<option value="' + escapeHtml(it.code) + '" ' + (it.code === selectedCode ? 'selected' : '') + '>' + escapeHtml(it.code) + ' — ' + escapeHtml(it.description || '') + '</option>';
        }).join('');
      }

      function updateLeadProductField(idx, field, val, inputEl) {
        if (!currentLeadProducts[idx]) return;
        markLeadRowTouched(idx);
        currentLeadProducts[idx][field] = Number(val) || 0;
        
        var card = inputEl ? inputEl.closest('.bg-slate-900\\/90') || inputEl.closest('div.relative') : null;
        if (card) {
          var lineTotalDisplay = card.querySelector('.lead-line-total-display');
          if (lineTotalDisplay) {
            var q = Number(currentLeadProducts[idx].quantity) || 1;
            var u = Number(currentLeadProducts[idx].unitPrice) || 0;
            lineTotalDisplay.innerText = '₹' + (q * u).toLocaleString('en-IN');
          }
        }
        updateLeadProductsTotal();
      }

      function onLeadProductSelected(idx, prodName) {
        var cascade = getCurrentLeadCascadeValues();
        var prods = getProductsForLeadCascade(cascade.industryVertical, cascade.projectSector, cascade.vertical);
        var found = prods.find(function(p) { return (p.name || p.productName) === prodName; });

        if (found && currentLeadProducts[idx]) {
          markLeadRowTouched(idx);
          currentLeadProducts[idx].name = prodName;
          currentLeadProducts[idx].spec = found.spec || found.technicalSpec || '';
          currentLeadProducts[idx].hsn = found.hsn || found.hsnCode || '90318000';
          currentLeadProducts[idx].unitPrice = found.price || found.unitPrice || 0;
          renderLeadProducts();
        }
      }

      // Quick "New Product" (Master List) - lets a Super Admin/Admin add a
      // product straight into productsMaster without ever leaving this
      // Lead form: no navigation, so there's nothing to "come back" from -
      // the Lead's in-progress entry (contacts, other product rows,
      // everything) is simply still sitting right there underneath the
      // modal the whole time.
      function openLeadNewProductModal() {
        if (!canQuickAddProduct()) return;
        var cascade = getCurrentLeadCascadeValues();
        populateLeadNewProductDropdowns(cascade);
        document.getElementById('inp-newprod-name').value = '';
        document.getElementById('inp-newprod-spec').value = '';
        document.getElementById('inp-newprod-hsn').value = '90318000'; // selects that option once populateLeadNewProductDropdowns (just ran above) has rendered it
        document.getElementById('inp-newprod-price').value = '0';
        document.getElementById('lead-new-product-modal').classList.remove('hidden');
      }

      function closeLeadNewProductModal() {
        document.getElementById('lead-new-product-modal').classList.add('hidden');
      }

      function populateLeadNewProductDropdowns(cascade) {
        function fillOptions(selectId, collectionName, includeAny) {
          var select = document.getElementById(selectId);
          if (!select) return;
          var items = (window.RevOpsStore.getCollection(collectionName) || []).filter(function(it) { return it.isActive !== false; });
          var optsHtml = items.map(function(it) {
            return '<option value="' + escapeHtml(it.name) + '">' + escapeHtml(it.name) + '</option>';
          }).join('');
          select.innerHTML = (includeAny ? '<option value="">-- Any --</option>' : '') + optsHtml;
        }
        fillOptions('inp-newprod-projectsector', 'projectSectorMaster', true);
        fillOptions('inp-newprod-vertical', 'verticalClassificationMaster', false);

        var hsnSelect = document.getElementById('inp-newprod-hsn');
        if (hsnSelect) {
          var hsnItems = (window.RevOpsStore.getCollection('hsnCodeMaster') || []).filter(function(it) { return it.isActive !== false; });
          hsnSelect.innerHTML = hsnItems.map(function(it) {
            return '<option value="' + escapeHtml(it.code) + '">' + escapeHtml(it.code) + ' — ' + escapeHtml(it.description || '') + '</option>';
          }).join('');
        }

        // Defaults to whatever this Lead is currently classified under -
        // that's almost always exactly why a product is missing in the
        // first place, so it saves re-picking the same value twice.
        // cascade.industryVertical holds this Lead's Industry Vertical /
        // Project Sector value (Steel, Cement, etc.) - the same concept
        // this field's own list already represents.
        document.getElementById('inp-newprod-projectsector').value = cascade.industryVertical || '';
        document.getElementById('inp-newprod-vertical').value = cascade.vertical || 'Projects';
      }

      function handleSaveLeadNewProduct(e) {
        e.preventDefault();
        if (!canQuickAddProduct()) {
          alert("Only Super Admin or Admin can add a new product to the master list.");
          return;
        }

        var name = document.getElementById('inp-newprod-name').value.trim();
        var spec = document.getElementById('inp-newprod-spec').value.trim();
        var vertical = document.getElementById('inp-newprod-vertical').value;
        var projectSector = document.getElementById('inp-newprod-projectsector').value || '';
        var hsn = document.getElementById('inp-newprod-hsn').value.trim() || '90318000';
        var price = Number(document.getElementById('inp-newprod-price').value) || 0;

        if (!name || !spec || !vertical) {
          alert("Please fill in Vertical Classification, Product Name and Technical Specification.");
          return;
        }

        // Same field shape master-data.js's own Products form writes -
        // this is a shortcut into the identical master list, not a
        // separate one, so every other page that reads productsMaster
        // sees this new product exactly like any admin-added one.
        var newProduct = {
          id: 'prod_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
          vertical: vertical,
          projectSector: projectSector,
          productName: name,
          name: name,
          technicalSpec: spec,
          spec: spec,
          hsnCode: hsn,
          hsn: hsn,
          unitPrice: price,
          price: price
        };

        window.RevOpsStore.saveRecord('productsMaster', newProduct);
        if (window.RevOpsStore.logAudit) {
          window.RevOpsStore.logAudit('MasterData', newProduct.id, 'CREATE', 'Created productsMaster entry "' + name + '" (quick-added from the Lead form)', null, newProduct);
        }

        closeLeadNewProductModal();

        // Re-render every product row so the new product is immediately
        // selectable, and if it matches the Lead's current vertical, drop
        // it into the Lead's product lines (rules below) so there's nothing
        // left to do but keep filling out the Lead.
        renderLeadProducts();
        var cascade = getCurrentLeadCascadeValues();
        if (vertical === cascade.vertical) {
          // Never silently overwrite a product line (bug 2026-12-22: the 2nd,
          // existing product was replaced). A blank line is used; a line the
          // user picked is never touched (new line instead); an auto-filled
          // last line can't be told apart from one where the user WANTED the
          // first product of the list, so the user is asked.
          var targetIdx = currentLeadProducts.findIndex(function(p) { return !p.name; });
          var lastIdx = currentLeadProducts.length - 1;
          var lastRow = currentLeadProducts[lastIdx];
          if (targetIdx === -1 && lastRow && autoFilledLeadRows.has(lastRow)) {
            var replaceLast = confirm('Put "' + name + '" into Product Item #' + (lastIdx + 1) + ' (it now shows "' + lastRow.name + '", filled in automatically)?\n\nOK = replace that line\nCancel = keep it and add "' + name + '" as a NEW line');
            if (replaceLast) targetIdx = lastIdx;
          }
          if (targetIdx === -1) {
            addProductRow({ name: name, spec: spec, hsn: hsn, quantity: 1, unitPrice: price });
            targetIdx = currentLeadProducts.length - 1;
          }
          onLeadProductSelected(targetIdx, name);
        }
      }

      function updateLeadProductsTotal() {
        var total = 0;
        currentLeadProducts.forEach(function(p) {
          var q = Number(p.quantity) || 1;
          var u = Number(p.unitPrice) || 0;
          total += (q * u);
        });

        var valInput = document.getElementById('inp-lead-value');
        if (valInput && total > 0) {
          valInput.value = Math.round(total);
        }
      }

      // Industry Vertical / Project Sector no longer drives the Product
      // Name filter or Vertical Classification at all (see
      // getProductsForLeadCascade) - this field just identifies which
      // industry the customer is in. All this needs to do is show/hide
      // the free-text fallback for the one option that needs it.
      function handleIndustryChange() {
        var ind = document.getElementById('inp-lead-industry').value;
        var otherInput = document.getElementById('inp-other-sector');
        if (ind === 'Other Industries') {
          otherInput.classList.remove('hidden');
        } else {
          otherInput.classList.add('hidden');
        }
      }

      function addContactRow(existingContact) {
        if (currentLeadContacts.length >= 5) {
          alert("Maximum 5 contacts allowed per lead.");
          return;
        }

        var contact = existingContact || {
          name: '',
          designation: '',
          phone: '',
          email: '',
          autoCc: true
        };

        var index = currentLeadContacts.length;
        currentLeadContacts.push(contact);
        renderContactRows();
      }

      function removeContactRow(idx) {
        if (currentLeadContacts.length <= 1) {
          alert("At least 1 primary contact is required.");
          return;
        }
        currentLeadContacts.splice(idx, 1);
        renderContactRows();
      }

      function renderContactRows() {
        var container = document.getElementById('contacts-container');
        container.innerHTML = '';

        currentLeadContacts.forEach(function(c, i) {
          var row = document.createElement('div');
          row.className = "bg-slate-900 p-3 rounded-xl border border-slate-750 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs";
          row.innerHTML = `
            <div class="sm:col-span-3">
              <input type="text" placeholder="Contact Name *" value="${escapeHtml(c.name)}" oninput="currentLeadContacts[${i}].name = this.value" required class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-white" />
            </div>
            <div class="sm:col-span-2">
              <input type="text" placeholder="Designation" value="${escapeHtml(c.designation || '')}" oninput="currentLeadContacts[${i}].designation = this.value" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-white" />
            </div>
            <div class="sm:col-span-3">
              <input type="text" placeholder="Mobile / Phone *" value="${escapeHtml(c.phone)}" oninput="currentLeadContacts[${i}].phone = this.value" required class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-white" />
            </div>
            <div class="sm:col-span-3">
              <input type="email" placeholder="Email Address" value="${escapeHtml(c.email || '')}" oninput="currentLeadContacts[${i}].email = this.value" class="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-white" />
            </div>
            <div class="sm:col-span-1 flex items-center justify-between sm:justify-end gap-2">
              <label class="inline-flex items-center cursor-pointer" title="Auto-CC on client emails">
                <input type="checkbox" ${c.autoCc !== false ? 'checked' : ''} onchange="currentLeadContacts[${i}].autoCc = this.checked" class="rounded text-indigo-500" />
                <span class="ml-1 text-[10px] text-slate-400 font-bold">CC</span>
              </label>
              ${currentLeadContacts.length > 1 ? `
                <button type="button" onclick="removeContactRow(${i})" class="text-rose-400 hover:text-rose-300 font-bold p-1">&times;</button>
              ` : ''}
            </div>
          `;
          container.appendChild(row);
        });
      }

      var stagesList = window.RevOpsStore.LEAD_PIPELINE_STAGES;

      function populateLeadLostReasons() {
        var sel = document.getElementById('inp-lead-lost-reason');
        if (!sel || sel.options.length > 1) return;
        window.RevOpsStore.LEAD_LOST_REASONS.forEach(function(reason) {
          var opt = document.createElement('option');
          opt.value = reason;
          opt.textContent = reason;
          sel.appendChild(opt);
        });
      }

      // Shows/hides the Lost-reason fields and the Postponed note based on
      // whatever stage is currently selected in the dropdown - called on
      // every stage change, plus whenever the modal opens for a new or
      // existing lead, so the form always matches what's actually selected.
      function toggleLeadStageExtraFields() {
        populateLeadLostReasons();
        var stage = document.getElementById('inp-lead-stage').value;
        var lostFields = document.getElementById('lead-lost-reason-fields');
        var postponedNote = document.getElementById('lead-postponed-note');
        if (lostFields) lostFields.classList.toggle('hidden', stage !== 'Lost');
        if (postponedNote) postponedNote.classList.toggle('hidden', stage !== 'Postponed');

        // Next Follow-up Date is mandatory for any stage still "in play" -
        // matches RevOpsStore.leadNeedsFollowUp() exactly (Won/Lost/
        // Trashed are the only stages that never need chasing again).
        var followUpField = document.getElementById('lead-followup-field');
        var followUpInput = document.getElementById('inp-lead-followup-date');
        var needsFollowUp = window.RevOpsStore.leadNeedsFollowUp({ status: stage });
        if (followUpField) followUpField.classList.toggle('hidden', !needsFollowUp);
        if (followUpInput) followUpInput.required = needsFollowUp;
      }

      // Read-only "N follow-ups logged, most recent: ..." summary shown
      // under the Next Follow-up Date field when editing a lead that
      // already has history - full history isn't shown inline here (it
      // would clutter the form); logFollowUp() calls remain the only way
      // to add to it.
      function renderLeadFollowUpHistorySummary(history) {
        var el = document.getElementById('lead-followup-history-summary');
        if (!el) return;
        if (!history || !history.length) {
          el.classList.add('hidden');
          el.innerHTML = '';
          return;
        }
        var last = history[history.length - 1];
        el.classList.remove('hidden');
        el.innerHTML = '<i class="fa-solid fa-clock-rotate-left"></i> ' + history.length + ' follow-up' + (history.length === 1 ? '' : 's') +
          ' logged so far &bull; last: "' + escapeHtml(last.note || '') + '" (' + escapeHtml(last.loggedBy || '') + ')';
      }

      // Employees dropdown for the lead "Assigned To" field - value is the
      // employeeId (what assignedToEmployeeId stores), label shows the
      // full name so the picker is readable. "-- Unassigned --" always
      // comes first so clearing an assignment back to owner-only is one click.
      function populateAssignedToDropdown(select, currentEmployeeId) {
        if (!select) return;
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var optsHtml = employees.map(function(e) {
          return '<option value="' + escapeHtml(e.employeeId) + '">' + escapeHtml(e.fullName) + ' (' + escapeHtml(e.employeeId) + ')</option>';
        }).join('');
        select.innerHTML = '<option value="">-- Unassigned (Owner handles it) --</option>' + optsHtml;
        select.value = currentEmployeeId || '';
      }

      function renderLeadAssignmentHistorySummary(history) {
        var el = document.getElementById('lead-assignment-history-summary');
        if (!el) return;
        if (!history || !history.length) {
          el.classList.add('hidden');
          el.innerHTML = '';
          return;
        }
        var last = history[history.length - 1];
        el.classList.remove('hidden');
        el.innerHTML = '<i class="fa-solid fa-clock-rotate-left"></i> Reassigned ' + history.length + ' time' + (history.length === 1 ? '' : 's') +
          ' &bull; last: ' + (last.toName ? escapeHtml(last.toName) : 'Unassigned') + ' (by ' + escapeHtml(last.byName || '') + ', ' + escapeHtml(last.timestamp || '') + ')';
      }

      function renderFunnelBar() {
        var leads = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('leads') || [], window.RevOpsStore.readCompanyFilter('lead-company-filter'));
        var funnelContainer = document.getElementById('funnel-stages-bar');
        if (!funnelContainer) return;

        // Same Lead Registry visibility rule as renderLeadsTable() - this
        // bar must never reveal team-wide stage counts to someone who
        // isn't allowed to see the leads behind them.
        if (!canViewAllTeamLeads()) {
          var myEmpId = localStorage.getItem('employeeId');
          leads = leads.filter(function(l) { return l.employeeId === myEmpId || l.assignedToEmployeeId === myEmpId; });
        }

        var stageCounts = {};
        stagesList.forEach(function(s) { stageCounts[s] = 0; });
        leads.forEach(function(l) {
          var st = l.stage || l.status;
          if (stageCounts[st] !== undefined) stageCounts[st]++;
        });

        funnelContainer.innerHTML = '';
        stagesList.forEach(function(st, idx) {
          var count = stageCounts[st] || 0;
          var stageCard = document.createElement('div');
          stageCard.className = "bg-slate-900 p-2.5 rounded-xl border border-slate-800 text-center relative overflow-hidden flex flex-col justify-between";
          stageCard.innerHTML = `
            <div class="text-[9px] font-black uppercase text-slate-400 tracking-wider mb-1">Stage ${idx + 1}</div>
            <div class="text-lg font-black text-white">${count}</div>
            <div class="text-[9px] font-bold text-indigo-300 truncate mt-1" title="${st}">${st.split(' ')[0]} ${st.split(' ')[1] || ''}</div>
          `;
          funnelContainer.appendChild(stageCard);
        });
      }

      function renderLeadsTable() {
        var myEmpId = localStorage.getItem('employeeId');
        var canSeeAllLeads = canViewAllTeamLeads();
        var searchQuery = (document.getElementById('lead-search-input').value || '').toLowerCase();
        
        var vertFilter = document.getElementById('lead-vertical-filter').value;
        var stageFilter = document.getElementById('lead-stage-filter').value;
        var selectedFy = document.getElementById('lead-fy-filter').value;

        var selectedFilterEmp = "All";
        var filterElem = document.getElementById('lead-emp-filter');
        if (filterElem && filterElem.value) selectedFilterEmp = filterElem.value;

        var leads = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('leads') || [], window.RevOpsStore.readCompanyFilter('lead-company-filter'));

        var filtered = leads.filter(function(l) {
          if (selectedFy !== 'All') {
            // Same date reading as the dashboards (2026-12-25). A lead with
            // no readable created date stays visible under every year (red
            // "No created date" tag) so it can be found - it used to be
            // filed silently under the current FY.
            var leadKey = window.RevOpsStore.getLeadDateKey(l);
            if (leadKey && typeof getFinancialYear === 'function' && getFinancialYear(leadKey) !== selectedFy) return false;
          }
          if (!canSeeAllLeads && l.employeeId !== myEmpId && l.assignedToEmployeeId !== myEmpId) return false;
          if (selectedFilterEmp !== 'All' && l.employeeId !== selectedFilterEmp) return false;
          if (vertFilter !== 'All' && l.vertical !== vertFilter) return false;
          if (stageFilter !== 'All' && (l.stage || l.status) !== stageFilter) return false;

          var textMatch = (l.customerName || '').toLowerCase().includes(searchQuery) ||
                          (l.leadNumber || '').toLowerCase().includes(searchQuery) ||
                          (l.productName || '').toLowerCase().includes(searchQuery) ||
                          (l.productSpec || '').toLowerCase().includes(searchQuery) ||
                          (l.contactPerson || '').toLowerCase().includes(searchQuery);
          return textMatch;
        });

        // Chronological order, newest created first - the registry is a
        // live tracker, so fresh activity should surface at the top
        // without the team having to scroll or re-sort it themselves.
        filtered.sort(function(a, b) {
          function createdTime(l) {
            if (l.createdAt) {
              var dIso = new Date(l.createdAt);
              if (!isNaN(dIso.getTime())) return dIso.getTime();
            }
            if (l.createdDate) {
              var dDmy = parseDateDDMMYYYY(l.createdDate);
              if (dDmy && !isNaN(dDmy.getTime())) return dDmy.getTime();
            }
            return 0;
          }
          return createdTime(b) - createdTime(a);
        });

        // Metrics computation
        var totalVal = 0;
        var qualifiedCount = 0;
        var wonCount = 0;

        filtered.forEach(function(l) {
          var val = Number(l.estimatedValue) || Number(l.expectedValue) || Number(l.dealValue) || 0;
          var st = l.stage || l.status || '';
          totalVal += val;
          if (st === 'Qualified') qualifiedCount++;
          if (st === 'Won' || st === 'Order Received') wonCount++; // owner rule: Order Received = Won
        });

        document.getElementById('stat-lead-count').innerText = filtered.length;
        document.getElementById('stat-lead-value').innerText = formatINR(totalVal);
        document.getElementById('stat-lead-qualified').innerText = qualifiedCount;
        document.getElementById('stat-lead-won').innerText = wonCount;
        document.getElementById('filtered-lead-count-badge').innerText = filtered.length + ' leads';

        var tbody = document.getElementById('leads-tbody');
        tbody.innerHTML = "";

        if (filtered.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-500">No commercial leads found matching the filters.</td></tr>`;
          return;
        }

        var todayISO = getLocalTodayISO();

        filtered.forEach(function(l) {
          var val = Number(l.estimatedValue) || Number(l.expectedValue) || Number(l.dealValue) || 0;
          var currency = l.currency || 'INR';
          var currSymbol = currency === 'USD' ? '$' : (currency === 'EUR' ? '€' : '₹');
          var st = l.stage || l.status || 'Contacted';

          var stageBadge = "bg-slate-800 text-slate-300 border-slate-700";
          if (st === "Won") stageBadge = "bg-emerald-950/80 text-emerald-300 border-emerald-700/60";
          else if (st === "Qualified") stageBadge = "bg-purple-950/80 text-purple-300 border-purple-700/60";
          else if (st === "Quoted") stageBadge = "bg-blue-950/80 text-blue-300 border-blue-700/60";
          else if (st === "Negotiation" || st === "Order Received") stageBadge = "bg-amber-950/80 text-amber-300 border-amber-700/60";
          else if (st === "Lost") stageBadge = "bg-rose-950/80 text-rose-400 border-rose-700/60";
          else if (st === "Trashed") stageBadge = "bg-slate-800 text-slate-500 border-slate-700";
          else if (st === "Postponed") stageBadge = "bg-orange-950/80 text-orange-300 border-orange-700/60";

          var contacts = l.contacts || [];
          if (contacts.length === 0 && l.contactPerson) {
            contacts.push({ name: l.contactPerson, phone: l.contactPhone || l.phone, email: l.contactEmail || l.email, designation: '' });
          }

          var contactsHtml = contacts.map(function(c) {
            return `<div class="text-[11px] leading-tight"><span class="font-bold text-white">${escapeHtml(c.name)}</span> <span class="text-slate-400">(${escapeHtml(c.phone || 'No phone')})</span></div>`;
          }).join('');

          var prodsList = (l.products && Array.isArray(l.products) && l.products.length > 0) ? l.products : [
            { name: l.productName || 'Equipment', spec: l.productSpec || '', quantity: 1, unitPrice: val }
          ];

          var prodsHtml = prodsList.map(function(p, pIdx) {
            return `<div class="text-[11px] font-semibold text-slate-200">${pIdx + 1}. ${escapeHtml(p.name)} ${p.quantity > 1 ? '<span class="text-indigo-400 font-bold">(' + p.quantity + ' Nos)</span>' : ''}</div>
                    <div class="text-[10px] text-slate-400 line-clamp-1 mb-0.5" title="${escapeHtml(p.spec || '')}">Spec: ${escapeHtml(p.spec || 'Standard')}</div>`;
          }).join('');

          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4">
              <div class="font-black text-indigo-400">${escapeHtml(l.leadNumber || l.id)} ${window.RevOpsStore.companyBadgeHtml(l.companyId)}</div>
              ${window.RevOpsStore.getLeadDateKey(l) ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(typeof l.createdDate === 'string' && l.createdDate ? l.createdDate : window.RevOpsStore.getLeadDateKey(l))}${l.createdDateEstimated ? ` <span class="text-amber-400 font-bold" title="${escapeHtml(l.createdDateEstimateSource || 'Estimated date')}">(est.)</span>` : ''}</div>` : `<div class="text-[10px] font-bold text-rose-600 mt-0.5" title="This lead has no readable created date, so dashboards cannot count it in any period">No created date</div>`}
              <span class="inline-block mt-1 px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase bg-slate-800 text-slate-300 border border-slate-700">${escapeHtml(l.leadSource || 'Direct')}</span>
            </td>
            <td class="py-3 px-4">
              <div class="font-bold text-white">${escapeHtml(l.customerName)}</div>
              <div class="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1">
                <span class="text-amber-400">${escapeHtml(l.industry || l.projectSector || 'N/A')}</span>
              </div>
            </td>
            <td class="py-3 px-4">
              <div class="flex items-center gap-1.5 mb-1">
                <span class="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-indigo-950 text-indigo-300 border border-indigo-800/60">${escapeHtml(l.vertical || 'Projects')}</span>
                ${prodsList.length > 1 ? `<span class="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-800 text-slate-300">${prodsList.length} items</span>` : ''}
              </div>
              ${prodsHtml}
            </td>
            <td class="py-3 px-4 space-y-1">
              ${contactsHtml || '<span class="text-slate-500">No contacts</span>'}
            </td>
            <td class="py-3 px-4 text-right">
              <div class="font-black text-white">${currSymbol} ${Number(val).toLocaleString('en-IN')}</div>
              <div class="text-[10px] text-slate-400">${escapeHtml(currency)}</div>
            </td>
            <td class="py-3 px-4 text-center">
              <span class="inline-block px-2.5 py-1 rounded-full text-[10px] font-black border ${stageBadge}">
                ${escapeHtml(st)}
              </span>
            </td>
            <td class="py-3 px-4">
              <div class="font-semibold text-slate-200">${escapeHtml(l.employeeName || 'Staff')}</div>
              <div class="text-[10px] text-slate-400">${escapeHtml(l.employeeId || '')} <span class="text-slate-600">(Originated)</span></div>
              ${l.assignedToEmployeeId ? `<div class="text-[10px] text-cyan-400 mt-0.5"><i class="fa-solid fa-arrow-right-to-bracket text-[9px]"></i> ${escapeHtml(l.assignedToName || l.assignedToEmployeeId)} <span class="text-slate-600">(Processing)</span></div>` : ''}
            </td>
            <td class="py-3 px-4 text-center">
              ${renderFollowUpStatusCellHtml(l, todayISO, 'lead')}
            </td>
            <td class="py-3 px-4 text-center">
              <div class="flex items-center justify-center space-x-1.5">
                ${canEditLead(l) ? `
                <button onclick="editLead('${l.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg transition-colors cursor-pointer" title="Edit Lead Details">
                  <i class="fa-solid fa-pen-to-square text-xs"></i>
                </button>` : ''}
                <button onclick="createQuoteFromLead('${l.id}')" class="p-1.5 bg-[#982B68]/30 hover:bg-[#982B68] text-[#E283BD] hover:text-white rounded-lg transition-colors border border-[#982B68]/50 cursor-pointer" title="Generate Quotation with Bi-directional Sync">
                  <i class="fa-solid fa-file-invoice text-xs"></i>
                </button>
                ${canEditLead(l) && window.RevOpsStore.leadNeedsFollowUp(l) ? `<button onclick="window.openLogFollowUpModal('leads', '${l.id}', ${jsArg(l.leadNumber || l.id)}, ${jsArg(l.customerName || '')})" class="p-1.5 bg-amber-900/30 hover:bg-amber-700 text-amber-300 hover:text-white rounded-lg transition-colors border border-amber-700/50 cursor-pointer" title="Log Follow-up"><i class="fa-solid fa-phone-volume text-xs"></i></button>` : ''}
              </div>
            </td>
          `;
          tbody.appendChild(tr);
        });
      }

      // Memory aid (Director, 2026-12-16): past Tour Report visits to this
      // customer, so whoever visits next can brush up first.
      function renderLeadVisitHistory() {
        var box = document.getElementById('lead-visit-history');
        if (!box || !window.TourReport) return;
        var name = (document.getElementById('inp-lead-customer').value || '').trim();
        box.innerHTML = name.length >= 3 ? window.TourReport.renderVisitHistoryHtml(name) : '';
      }

      function openLeadModal(leadData) {
        currentLeadContacts = [];
        currentLeadProducts = [];
        activeLeadAttachments = leadData && Array.isArray(leadData.attachments) ? JSON.parse(JSON.stringify(leadData.attachments)) : [];
        var modal = document.getElementById('lead-modal');
        var form = document.getElementById('lead-form');
        form.reset();
        populateLeadMasterDropdowns();
        var visitBox = document.getElementById('lead-visit-history');
        if (visitBox) visitBox.innerHTML = '';

        // Lead Owner is always automatic — the current logged-in user's
        // name on a new lead, or whoever already owns it on an edit.
        document.getElementById('disp-lead-owner').value = leadData ? (leadData.employeeName || localStorage.getItem('userName') || '') : (localStorage.getItem('userName') || '');

        // Assigned To (who actually handles follow-up/processing) - only
        // the lead's owner or an Admin/Super Admin may change this; an
        // assignee working the lead sees it locked, same read-only
        // treatment as every other field they can't touch in this app.
        var assignSelect = document.getElementById('inp-lead-assignedto');
        populateAssignedToDropdown(assignSelect, leadData ? leadData.assignedToEmployeeId : '');
        assignSelect.disabled = !canReassignLead(leadData);
        document.getElementById('lead-assignedto-hint').innerText = assignSelect.disabled
          ? 'Only the Lead Owner or Admin/Super Admin can change this.'
          : 'Whoever you pick here can log in with their own account and work this lead.';
        renderLeadAssignmentHistorySummary(leadData ? leadData.assignmentHistory : null);

        if (leadData) {
          document.getElementById('lead-modal-title').innerHTML = `<i class="fa-solid fa-pen-to-square text-[#E283BD]"></i> <span>Edit Commercial Lead (${leadData.leadNumber || leadData.id})</span>`;
          document.getElementById('lead-doc-id').value = leadData.id;
          document.getElementById('inp-lead-customer').value = leadData.customerName || '';
          renderLeadVisitHistory();
          document.getElementById('inp-lead-source').value = leadData.leadSource || 'Direct Customer Approach';
          // Prefer the old Project Sector value when present - it's the
          // exact same concept this merged field now represents, whereas
          // leadData.industry on an older lead may still hold an old
          // Vertical-Classification-style value (e.g. "Projects") from
          // before this field was reworked. If neither matches a current
          // option, fall back to "Other Industries" + the free-text box
          // so the original value is never silently dropped.
          var indSelect = document.getElementById('inp-lead-industry');
          var legacyIndustryValue = leadData.projectSector || leadData.industry || '';
          indSelect.value = legacyIndustryValue;
          if (indSelect.value !== legacyIndustryValue && legacyIndustryValue) {
            indSelect.value = 'Other Industries';
            document.getElementById('inp-other-sector').value = legacyIndustryValue;
          }
          handleIndustryChange();

          document.getElementById('inp-lead-vertical').value = normalizeVerticalClassification(leadData.vertical) || 'Projects';
          document.getElementById('inp-lead-company').value = leadData.companyId || window.RevOpsStore.getDefaultCompanyId();
          // Company is fixed once an Order is booked for this lead (owner's
          // rule) - greyed out with the reason shown underneath.
          window.RevOpsStore.applyCompanySelectLock('inp-lead-company', window.RevOpsStore.getSalesCompanyLock('leads', leadData));
          document.getElementById('inp-lead-site').value = leadData.siteOrPlantName || '';
          document.getElementById('inp-lead-cluster').value = leadData.targetCluster || '';
          document.getElementById('inp-lead-referredby').value = leadData.referredBy || '';

          // Load products
          if (leadData.products && Array.isArray(leadData.products) && leadData.products.length > 0) {
            currentLeadProducts = JSON.parse(JSON.stringify(leadData.products));
          } else if (leadData.productName) {
            currentLeadProducts = [{
              name: leadData.productName,
              spec: leadData.productSpec || '',
              hsn: leadData.hsnCode || '90318000',
              quantity: 1,
              unitPrice: Number(leadData.estimatedValue) || 0
            }];
          } else {
            addProductRow();
          }

          document.getElementById('inp-lead-currency').value = leadData.currency || 'INR';
          document.getElementById('inp-lead-value').value = leadData.estimatedValue || leadData.expectedValue || 0;
          document.getElementById('inp-lead-target-date').value = leadData.targetDate || '';
          document.getElementById('inp-lead-stage').value = leadData.stage || leadData.status || 'Contacted';
          document.getElementById('inp-lead-notes').value = leadData.notes || '';
          document.getElementById('inp-lead-lost-reason').value = leadData.lostReason || '';
          document.getElementById('inp-lead-lost-remarks').value = leadData.lostRemarks || '';
          document.getElementById('inp-lead-followup-date').value = leadData.followUpDate || '';
          renderLeadFollowUpHistorySummary(leadData.followUpHistory);
          toggleLeadStageExtraFields();

          if (leadData.contacts && Array.isArray(leadData.contacts)) {
            currentLeadContacts = JSON.parse(JSON.stringify(leadData.contacts));
          } else if (leadData.contactPerson) {
            currentLeadContacts.push({
              name: leadData.contactPerson,
              phone: leadData.contactPhone || leadData.phone || '',
              email: leadData.contactEmail || leadData.email || '',
              designation: '',
              autoCc: true
            });
          }
        } else {
          document.getElementById('lead-modal-title').innerHTML = `<i class="fa-solid fa-file-signature text-[#E283BD]"></i> <span>Add New Commercial Lead</span>`;
          document.getElementById('lead-doc-id').value = '';
          // Deliberately NOT set to '' here - inp-lead-industry is a
          // required <select> with no empty/placeholder option, so
          // forcing it blank leaves selectedIndex at -1 and silently
          // blocks every new lead from ever saving (native HTML5
          // validation on requestSubmit()/Save). Leaving it untouched
          // keeps whatever the browser already auto-selected (its first
          // option) when populateLeadMasterDropdowns() just populated it
          // moments ago - the same way inp-lead-source works already.
          document.getElementById('inp-other-sector').value = '';
          handleIndustryChange();
          document.getElementById('inp-lead-vertical').value = 'Projects';
          document.getElementById('inp-lead-company').value = window.RevOpsStore.getDefaultCompanyId();
          window.RevOpsStore.applyCompanySelectLock('inp-lead-company', null);
          // Explicit, not left to form.reset()'s default-option guess -
          // a new lead always starts at the first pipeline stage.
          document.getElementById('inp-lead-stage').value = 'Contacted';
          document.getElementById('inp-lead-lost-reason').value = '';
          document.getElementById('inp-lead-lost-remarks').value = '';
          renderLeadFollowUpHistorySummary(null);
          toggleLeadStageExtraFields();
          currentLeadProducts = [];
          addProductRow();
          currentLeadContacts = [{ name: '', designation: '', phone: '', email: '', autoCc: true }];
        }

        renderLeadProducts();
        renderContactRows();
        renderLeadAttachedFilesList();
        modal.classList.remove('hidden');
      }

      function closeLeadModal() {
        document.getElementById('lead-modal').classList.add('hidden');
      }

      function editLead(id) {
        var leads = window.RevOpsStore.getCollection('leads') || [];
        var lead = leads.find(function(l) { return l.id === id; });
        if (!lead) return;
        if (!canEditLead(lead)) {
          alert("You don't have edit access to this lead — only the Lead Owner, whoever it's Assigned To, or Super Admin/Admin can edit it.");
          return;
        }
        openLeadModal(lead);
      }

      function createQuoteFromLead(leadId) {
        var leads = window.RevOpsStore.getCollection('leads') || [];
        var lead = leads.find(function(l) { return l.id === leadId; });
        if (!lead) return;

        // Redirect to quotations.html pre-filling lead info
        sessionStorage.setItem('prefill_quote_lead', JSON.stringify(lead));
        window.location.href = 'quotations.html?action=new&leadId=' + encodeURIComponent(lead.id);
      }

      function handleSaveLead(e) {
        e.preventDefault();

        if (activeLeadAttachments.some(function(f) { return f.uploading; })) {
          alert('One or more attachments are still uploading - please wait a moment for them to finish before saving.');
          return;
        }

        var docId = document.getElementById('lead-doc-id').value;
        var existingLead = docId ? (window.RevOpsStore.getCollection('leads') || []).find(function(l) { return l.id === docId; }) : null;

        if (!canEditLead(existingLead)) {
          alert("You don't have edit access to this lead — only the Lead Owner, whoever it's Assigned To, or Super Admin/Admin can save changes to it.");
          return;
        }

        var myEmpId = localStorage.getItem('employeeId') || 'E-001';
        var myEmpName = localStorage.getItem('userName') || 'System User';

        // Assigned To - only honored if the submitter is actually allowed
        // to reassign (the <select> is also disabled client-side for
        // anyone else, but this is the real guard: defense in depth
        // against a direct function call bypassing the disabled input).
        // employeeId '' means "cleared back to unassigned."
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var assignSelectVal = document.getElementById('inp-lead-assignedto').value;
        var priorAssignedToId = existingLead ? (existingLead.assignedToEmployeeId || '') : '';
        var newAssignedToId = canReassignLead(existingLead) ? assignSelectVal : priorAssignedToId;
        var newAssignedToEmp = newAssignedToId ? employees.find(function(e) { return e.employeeId === newAssignedToId; }) : null;
        var newAssignedToName = newAssignedToEmp ? newAssignedToEmp.fullName : '';

        var assignmentHistory = existingLead ? (existingLead.assignmentHistory || []) : [];
        if (newAssignedToId !== priorAssignedToId) {
          var priorAssignedToEmp = priorAssignedToId ? employees.find(function(e) { return e.employeeId === priorAssignedToId; }) : null;
          assignmentHistory = assignmentHistory.concat([{
            timestamp: getFormattedToday() + ' ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            fromEmployeeId: priorAssignedToId, fromName: priorAssignedToEmp ? priorAssignedToEmp.fullName : '',
            toEmployeeId: newAssignedToId, toName: newAssignedToName,
            byEmployeeId: myEmpId, byName: myEmpName
          }]);
        }

        var sector = document.getElementById('inp-lead-industry').value;
        if (sector === 'Other Industries') {
          sector = document.getElementById('inp-other-sector').value || 'Other Industries';
        }

        var leadCompanyId = document.getElementById('inp-lead-company').value || window.RevOpsStore.getDefaultCompanyId();
        var priorLeadCompanyId = existingLead ? (existingLead.companyId || window.RevOpsStore.getDefaultCompanyId()) : null;
        var leadCompanyChanged = false;
        if (existingLead && leadCompanyId !== priorLeadCompanyId) {
          // Locked once an Order is booked - never trust the dropdown then.
          if (window.RevOpsStore.getSalesCompanyLock('leads', existingLead)) {
            leadCompanyId = priorLeadCompanyId;
          } else {
            var sentQuotes = window.RevOpsStore.getSentQuotationsOfLead(existingLead);
            if (sentQuotes.length > 0) {
              var oldCoName = window.RevOpsStore.getCompanyById(priorLeadCompanyId).name;
              var newCoName = window.RevOpsStore.getCompanyById(leadCompanyId).name;
              var ok = confirm('The client already received ' + sentQuotes.length + ' quotation(s) from this lead on ' + oldCoName + ' letterhead (' +
                sentQuotes.map(function(q) { return q.quoteNumber || q.id; }).join(', ') + ').\n\nChanging the company to ' + newCoName +
                ' will move those quotations too - please send the client a revised quotation afterwards.\n\nContinue?');
              if (!ok) return;
            }
            leadCompanyChanged = true;
          }
        }
        // Lead numbers are SEQUENTIAL per prefix since 2026-12-28 (B3: the
        // old random 4 digits could repeat). Aditya gets its own numberCode
        // in the prefix = its own series. The number below is only a first
        // guess from this device's list - createNumberedRecord claims it in
        // the database (two people saving at once never share a number).
        var leadCompanyObj = window.RevOpsStore.getCompanyById(leadCompanyId);
        var leadNumCode = leadCompanyObj && leadCompanyObj.numberCode && leadCompanyObj.numberCode !== 'MDI' ? leadCompanyObj.numberCode : null;
        var leadYr = window.RevOpsStore.docNumberYear();
        var leadNumPrefix = leadNumCode ? 'LD-' + leadNumCode + '-' + leadYr + '-' : 'LD-' + leadYr + '-';
        var leadMaxNum = 0;
        (window.RevOpsStore.getCollection('leads') || []).forEach(function(l) {
          if (l.leadNumber && String(l.leadNumber).indexOf(leadNumPrefix) === 0) {
            var k = parseInt(String(l.leadNumber).slice(leadNumPrefix.length), 10);
            if (!isNaN(k) && k > leadMaxNum) leadMaxNum = k;
          }
        });
        var nextLeadNum = existingLead ? existingLead.leadNumber : (leadNumPrefix + String(leadMaxNum + 1).padStart(3, '0'));

        var validContacts = currentLeadContacts.filter(function(c) { return c.name.trim() !== ''; });
        var primaryContact = validContacts[0] || { name: 'Customer Contact', phone: '', email: '' };

        var validProducts = currentLeadProducts.filter(function(p) { return (p.name || '').trim() !== ''; });
        if (validProducts.length === 0) {
          alert("Please add at least one valid product for this lead.");
          return;
        }

        var primaryProd = validProducts[0];
        var productNamesSummary = validProducts.map(function(p) { return p.name; }).join(', ');
        var productSpecsSummary = validProducts.map(function(p) { return p.name + ': ' + (p.spec || ''); }).join(' | ');

        // Trashed/Lost/Postponed guard: Trashed is for disqualifying a lead
        // early (never got past Qualified); Lost/Postponed are for a deal
        // that was actually pursued (a Quotation went out) but didn't
        // convert now. A brand-new lead (priorRank -1) can always be
        // Trashed, but can't start life already Lost/Postponed.
        var selectedStage = document.getElementById('inp-lead-stage').value;
        var priorStage = existingLead ? (existingLead.stage || existingLead.status) : null;
        var priorRank = priorStage ? window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf(priorStage) : -1;
        var qualifiedRank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf('Qualified');
        var quotedRank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf('Quoted');

        if (selectedStage === 'Trashed' && priorRank > qualifiedRank) {
          alert("This lead has already progressed past Qualified (currently \"" + priorStage + "\"). Use \"Lost\" instead of \"Trashed\" for a lead that's come this far.");
          return;
        }

        var lostReason = document.getElementById('inp-lead-lost-reason').value;
        var lostRemarks = document.getElementById('inp-lead-lost-remarks').value.trim();
        if (selectedStage === 'Lost' || selectedStage === 'Postponed') {
          if (priorRank < quotedRank) {
            alert("A lead can only be marked \"" + selectedStage + "\" once a Quotation has been sent (Quoted stage or later). Use \"Trashed\" for an early-stage disqualification instead.");
            return;
          }
        }
        if (selectedStage === 'Lost' && !lostReason) {
          alert("Please select a reason for this lead being Lost.");
          return;
        }

        var followUpDate = document.getElementById('inp-lead-followup-date').value;
        if (window.RevOpsStore.leadNeedsFollowUp({ status: selectedStage }) && !followUpDate) {
          alert("Please set a Next Follow-up Date — it's required for any lead that's still open, so this deal doesn't go cold.");
          return;
        }

        var newLead = {
          id: docId || ('lead_' + nextLeadNum),
          leadNumber: nextLeadNum,
          companyId: leadCompanyId,
          customerName: document.getElementById('inp-lead-customer').value.trim(),
          leadSource: document.getElementById('inp-lead-source').value,
          // Written to both field names - "Industry Vertical" and
          // "Project Sector / Origin" are now one merged form field, but
          // keeping both record fields in sync preserves compatibility
          // with the Data Center bulk Leads template/export, which still
          // has separate industry/projectSector columns.
          industry: sector,
          projectSector: sector,
          vertical: document.getElementById('inp-lead-vertical').value,
          siteOrPlantName: document.getElementById('inp-lead-site').value.trim(),
          targetCluster: document.getElementById('inp-lead-cluster').value.trim(),
          referredBy: document.getElementById('inp-lead-referredby').value.trim(),
          products: validProducts,
          productName: productNamesSummary,
          productSpec: productSpecsSummary,
          hsnCode: primaryProd.hsn || '90318000',
          currency: document.getElementById('inp-lead-currency').value,
          estimatedValue: Number(document.getElementById('inp-lead-value').value) || 0,
          expectedValue: Number(document.getElementById('inp-lead-value').value) || 0,
          targetDate: document.getElementById('inp-lead-target-date').value,
          stage: selectedStage,
          status: selectedStage,
          lostReason: selectedStage === 'Lost' ? lostReason : '',
          lostRemarks: selectedStage === 'Lost' ? lostRemarks : '',
          // The user's own chosen Next Follow-up Date is now authoritative
          // for Postponed too (previously a blind +180-day guess) - kept
          // in sync here so anything still reading postponedUntil (the
          // Postponed badge, legacy dashboard logic) sees the real date.
          postponedUntil: selectedStage === 'Postponed' && followUpDate ? new Date(followUpDate).toISOString() : (existingLead ? existingLead.postponedUntil : ''),
          followUpDate: followUpDate,
          followUpHistory: existingLead ? (existingLead.followUpHistory || []) : [],
          contacts: validContacts,
          contactPerson: primaryContact.name,
          contactPhone: primaryContact.phone,
          contactEmail: primaryContact.email,
          notes: document.getElementById('inp-lead-notes').value.trim(),
          attachments: activeLeadAttachments,
          employeeId: existingLead ? existingLead.employeeId : myEmpId,
          employeeName: existingLead ? existingLead.employeeName : myEmpName,
          assignedToEmployeeId: newAssignedToId,
          assignedToName: newAssignedToName,
          assignmentHistory: assignmentHistory,
          createdDate: existingLead ? existingLead.createdDate : getFormattedToday(),
          createdAt: existingLead ? existingLead.createdAt : new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

        if (!existingLead) {
          // Duplicate check first (owner 2026-12-28): an OPEN lead with the
          // same mobile, or the same customer + site, in the same vertical.
          var saveBtnDup = document.querySelector('#lead-modal button[type="submit"]');
          var afterDupCheck = function(dups) {
            if (saveBtnDup) saveBtnDup.disabled = false;
            if (dups.length) {
              var lines = dups.slice(0, 5).map(function(d) {
                return '- ' + (d.leadNumber || d.id) + ': ' + (d.customerName || '') +
                  (d.siteOrPlantName ? ' (' + d.siteOrPlantName + ')' : '') + ', ' + (d.vertical || '') +
                  ', ' + (d.status || d.stage || '') + ' - owner: ' + (d.assignedToName || d.employeeName || d.employeeId || 'unknown');
              }).join('\n');
              var dupRole = localStorage.getItem('userRole');
              var dupMsg = 'This customer already has an open lead in the same vertical:\n\n' + lines +
                '\n\n(Same contact mobile, or same customer name and site.)';
              if (dupRole === 'admin' || dupRole === 'super_admin') {
                if (!confirm(dupMsg + '\n\nYou are an Admin: save this new lead anyway?')) return;
              } else {
                alert(dupMsg + '\n\nThe new lead was NOT saved. Ask the owner of that lead, or your manager, to hand it over to you if needed.');
                return;
              }
            }
            saveNewLeadNumbered(newLead, leadNumPrefix, leadMaxNum);
          };
          if (!window.RevOpsStore.isFirebaseAvailable() || window.RevOpsStore.isOffline()) {
            afterDupCheck(window.RevOpsStore.findDuplicateLeadsLocal(newLead));
          } else {
            if (saveBtnDup) saveBtnDup.disabled = true;
            window.RevOpsStore.findDuplicateLeads(newLead).then(afterDupCheck);
          }
          return;
        }

        window.RevOpsStore.saveRecord('leads', newLead);
        // Company changed on the Lead (only possible before an Order is
        // booked) -> carry it down to this Lead's Quotations.
        if (leadCompanyChanged) {
          window.RevOpsStore.cascadeLeadCompanyChange(newLead.id, leadCompanyId);
        }
        // Log to Universal Audit Trail
        if (window.RevOpsStore.logAudit) {
          window.RevOpsStore.logAudit(
            'Leads',
            newLead.leadNumber,
            existingLead ? 'UPDATE' : 'CREATE',
            (existingLead ? 'Updated lead ' : 'Created new lead ') + newLead.customerName + ' (' + newLead.vertical + ')',
            existingLead,
            newLead
          );
        }

        closeLeadModal();
        renderFunnelBar();
        renderLeadsTable();
      }

      // New lead: show it at once under its first-guess number, then claim
      // a free number in the database (B3, see handleSaveLead).
      function saveNewLeadNumbered(newLead, leadNumPrefix, leadMaxNum) {
        {
          window.RevOpsStore._stampLeadStage(newLead, null);
          newLead.dupKeys = window.RevOpsStore.leadDupKeys(newLead);
          var placeholderId = newLead.id + '-NEW';
          newLead.id = placeholderId;
          var localLeads = (window.RevOpsStore.getCollection('leads') || []).slice();
          localLeads.push(newLead);
          window.RevOpsStore.saveCollection('leads', localLeads);
          closeLeadModal();
          renderFunnelBar();
          renderLeadsTable();
          window.RevOpsStore.createNumberedRecord('leads', newLead, {
            numberField: 'leadNumber',
            prefix: leadNumPrefix,
            startAt: leadMaxNum + 1,
            startFromHighest: true,
            replaceId: placeholderId,
            idFor: function(num) { return 'lead_' + num; }
          }).then(function(res) {
            var saved = res.record || newLead;
            if (window.RevOpsStore.logAudit) {
              window.RevOpsStore.logAudit('Leads', saved.leadNumber, 'CREATE',
                'Created new lead ' + saved.customerName + ' (' + saved.vertical + ')', null, saved);
            }
            renderFunnelBar();
            renderLeadsTable();
            if (res.provisional) {
              alert("You are offline: lead number " + res.number + " is provisional. If someone else used it meanwhile, it will change automatically when you are back online.");
            }
          }).catch(function(err) {
            console.error('Lead save failed:', err);
            alert("The lead could not be saved: " + (err && err.message ? err.message : err));
          });
        }
      }
