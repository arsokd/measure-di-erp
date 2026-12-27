document.addEventListener('DOMContentLoaded', function() {
        if (checkAuth(['super_admin', 'admin'])) {
          renderEmployeesTable();
        }
      });

      function renderEmployeesTable() {
        var searchQuery = document.getElementById('emp-search-input').value.toLowerCase();
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var tbody = document.getElementById('employees-tbody');
        tbody.innerHTML = "";

        var filtered = employees.filter(function(e) {
          return e.fullName.toLowerCase().includes(searchQuery) ||
                 e.employeeId.toLowerCase().includes(searchQuery) ||
                 e.email.toLowerCase().includes(searchQuery) ||
                 (e.mobile || '').toLowerCase().includes(searchQuery) ||
                 e.vertical.toLowerCase().includes(searchQuery);
        });

        if (filtered.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" class="py-6 text-center text-slate-400">No employees found.</td></tr>`;
          return;
        }

        filtered.forEach(function(emp) {
          var isAct = (emp.isActive !== false);

          // Reports To Name
          var manager = employees.find(function(m) { return m.employeeId === emp.reportsTo; });
          var managerName = manager ? manager.fullName : (emp.reportsTo || '--');

          // Active Toggle Switch
          var toggleHtml = `
            <button onclick="toggleActiveStatus('${emp.id}', ${!isAct})" class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${isAct ? 'bg-emerald-500' : 'bg-slate-300'}">
              <span class="pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs ring-0 transition duration-200 ease-in-out ${isAct ? 'translate-x-5' : 'translate-x-0'}"></span>
            </button>
          `;

          // Login Management Buttons (Password Access) — login is by email;
          // mobile number is contact info only, not a credential.
          var mobileDisplay = escapeHtml(emp.mobile || 'No Mobile');
          var userRole = (typeof localStorage !== 'undefined') ? localStorage.getItem('userRole') : null;
          var canResetPass = (userRole === 'super_admin' || userRole === 'admin');
          var loginMgmtHtml = `
            <div class="flex flex-col items-center space-y-1">
              <span class="px-2 py-0.5 bg-slate-100 text-slate-800 border border-slate-200 rounded font-mono font-bold text-[10px]" title="Mobile (contact only, not for login)">${mobileDisplay}</span>
              ${canResetPass ? `
                <button onclick="openSetPasswordModalPrompt(${jsArg(emp.id)})" class="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold text-[10px] rounded shadow-2xs transition-colors cursor-pointer flex items-center space-x-1">
                  <span>🔑 Reset Password</span>
                </button>
              ` : ''}
            </div>
          `;

          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-50 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-semibold text-slate-900">
              <div class="font-bold text-slate-900">${escapeHtml(emp.fullName)}</div>
              <div class="text-[10px] text-slate-400 font-mono">${escapeHtml(emp.employeeId)}</div>
            </td>
            <td class="py-3 px-4 text-slate-700">
              <div class="font-medium text-slate-800">${escapeHtml(emp.designation)}</div>
              <div class="text-[10px] text-slate-500">${escapeHtml(emp.vertical)}</div>
            </td>
            <td class="py-3 px-4 text-slate-600 font-medium">${escapeHtml(managerName)}</td>
            <td class="py-3 px-4 text-slate-600">
              <div class="font-medium text-slate-800">${escapeHtml(emp.email)}</div>
              <div class="text-[11px] font-bold font-mono text-indigo-700 flex items-center space-x-1 mt-0.5"><span class="text-[10px]">📱</span><span>${escapeHtml(emp.mobile || 'No Mobile')}</span></div>
            </td>
            <td class="py-3 px-4 text-center">
              <span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${emp.role === 'super_admin' ? 'bg-fuchsia-100 text-fuchsia-800 border border-fuchsia-300' : emp.role === 'admin' ? 'bg-purple-100 text-purple-800 border border-purple-300' : emp.role === 'manager' ? 'bg-blue-100 text-blue-800 border border-blue-200' : 'bg-slate-100 text-slate-700'}">${escapeHtml(emp.role ? emp.role.replace('_', ' ') : 'staff')}</span>
            </td>
            <td class="py-3 px-4 text-center">${toggleHtml}</td>
            <td class="py-3 px-4 text-center">${loginMgmtHtml}</td>
            <td class="py-3 px-4 text-center space-x-2">
              <button onclick="viewDigitalFile(${jsArg(emp.id)})" class="text-emerald-600 hover:text-emerald-800 font-bold hover:underline">File</button>
              <button onclick="editEmployee(${jsArg(emp.id)})" class="text-indigo-600 hover:text-indigo-800 font-bold hover:underline">Edit</button>
              <button onclick="deleteEmployee(${jsArg(emp.id)})" class="text-rose-600 hover:text-rose-800 font-bold hover:underline">Delete</button>
            </td>
          `;
          tbody.appendChild(tr);
        });
      }

      function toggleActiveStatus(docId, newStatus) {
        window.RevOpsStore.updateItem('employees', docId, { isActive: newStatus });
        renderEmployeesTable();
      }

      function updateRoleAccessHint() {
        var r = document.getElementById('inp-role').value;
        var hint = document.getElementById('role-access-hint');
        if (!hint) return;
        if (r === 'super_admin') {
          hint.innerHTML = '💡 <strong>Super Admin Access:</strong> Unrestricted visibility across Executive RevOps Dashboard, Payroll CTC, Company Financials, and All Employee Scorecards.';
        } else if (r === 'admin') {
          hint.innerHTML = '💡 <strong>Admin Access:</strong> Operational Head. Full visibility across Leads, Orders, Expenses, Service Tickets, and All Teams.';
        } else if (r === 'manager') {
          hint.innerHTML = '💡 <strong>Manager Access:</strong> Vertical / Department Manager. Access to Direct Reports, Team Scorecards, DWM Approvals, and Vertical Orders.';
        } else {
          hint.innerHTML = '💡 <strong>Staff Access:</strong> Individual Contributor. Strictly restricted to Own Scorecard, Assigned Leads/Tickets, and Personal DWM/Expense Logs.';
        }
      }

      // Vertical — same Master Data > Vertical Classification list Sales
      // Leads uses. Older employee records may still carry the pre-switch
      // wording ("Sales", "Service/Parts", "Management" - which has no
      // equivalent in the new list); normalizeVerticalClassification maps
      // the recognizable ones onto the current list so an existing
      // employee's saved vertical still shows up selected where possible.
      function normalizeVerticalClassification(raw) {
        var v = (raw || '').trim();
        if (!v) return '';
        if (/service|parts|spare/i.test(v)) return 'Service and Parts';
        if (/project/i.test(v)) return 'Projects';
        return v;
      }

      // Selects a value in a dropdown even when it is not in the Master Data
      // list (old records, or a Master Data list that is empty): adds it as an
      // extra choice so the box never opens blank and saving keeps the value.
      // Also refreshes the searchable (tom-select) box drawn over it.
      function selectKeepingValue(select, value, label) {
        if (!select) return;
        if (value && !Array.from(select.options).some(function(o) { return o.value === value; })) {
          select.appendChild(new Option(label || value, value));
        }
        if (value) select.value = value;
        if (select.tomselect) {
          try { select.tomselect.sync(); if (value) select.tomselect.setValue(value, true); } catch (e) {}
        }
      }

      // Used only when Master Data has no list yet (e.g. a fresh copy).
      var FALLBACK_VERTICALS = ['Projects', 'Onboard', 'Crane', 'Service and Parts'];
      var FALLBACK_COMPANIES = [{ id: 'company_measuredi', name: 'Measure DI Technologies' }, { id: 'company_aditya', name: 'Aditya Technologies' }];

      function populateEmployeeVerticalDropdown() {
        var select = document.getElementById('inp-vertical');
        if (!select) return;
        var items = (window.RevOpsStore.getCollection('verticalClassificationMaster') || []).filter(function(it) { return it.isActive !== false; });
        if (!items.length) items = FALLBACK_VERTICALS.map(function(n) { return { name: n }; });
        var currentVal = normalizeVerticalClassification(select.value);
        select.innerHTML = items.map(function(it) {
          return '<option value="' + escapeHtml(it.name) + '">' + escapeHtml(it.name) + '</option>';
        }).join('');
        if (currentVal && items.some(function(it) { return it.name === currentVal; })) {
          select.value = currentVal;
        } else if (items.some(function(it) { return it.name === 'Projects'; })) {
          select.value = 'Projects';
        }
      }

      // Which company (Measure DI / Aditya) this employee's work is
      // reported under - drives the Company filter on Dashboard/Performance
      // pages (filtering an employee's own attendance, DWM, targets etc.,
      // not just the directly company-tagged sales records).
      function populateEmployeeCompanyDropdown() {
        var select = document.getElementById('inp-company');
        if (!select) return;
        var items = (window.RevOpsStore.getCollection('companyMaster') || []).filter(function(it) { return it.isActive !== false; });
        if (!items.length) items = FALLBACK_COMPANIES;
        var currentVal = select.value;
        select.innerHTML = items.map(function(it) {
          return '<option value="' + escapeHtml(it.id) + '">' + escapeHtml(it.name) + '</option>';
        }).join('');
        if (currentVal && items.some(function(it) { return it.id === currentVal; })) {
          select.value = currentVal;
        } else if (items.some(function(it) { return it.id === 'company_measuredi'; })) {
          select.value = 'company_measuredi';
        }
      }

      function openEmployeeModal() {
        document.getElementById('emp-doc-id').value = "";
        document.getElementById('emp-modal-title').innerText = "Add New Employee";

        // Reset inputs
        document.getElementById('inp-employee-id').value = "E-00" + (window.RevOpsStore.getCollection('employees').length + 1);
        document.getElementById('inp-full-name').value = "";
        document.getElementById('inp-designation').value = "";
        populateEmployeeVerticalDropdown();
        populateEmployeeCompanyDropdown();
        selectKeepingValue(document.getElementById('inp-vertical'), document.getElementById('inp-vertical').value);
        selectKeepingValue(document.getElementById('inp-company'), document.getElementById('inp-company').value);
        document.getElementById('inp-sub-vertical').value = "";
        document.getElementById('inp-email').value = "";
        document.getElementById('inp-mobile').value = "";
        document.getElementById('inp-location').value = "";
        document.getElementById('inp-role').value = "staff";
        updateRoleAccessHint();
        document.getElementById('inp-is-primary-approver').checked = false;
        populatePrimaryApproverVerticalsCheckboxes([]);
        document.getElementById('inp-is-director-ratifier').checked = false;
        document.getElementById('inp-is-final-approver').checked = false;
        document.getElementById('inp-is-finance-head').checked = false;
        document.getElementById('inp-briefing-email').checked = false;
        document.getElementById('inp-briefing-view').value = '';
        document.getElementById('inp-aop-target').value = 10000000;
        document.getElementById('inp-monthly-ctc').value = '';
        document.getElementById('inp-bank-name').value = '';
        document.getElementById('inp-account-number').value = "";
        document.getElementById('inp-ifsc-code').value = "";
        document.getElementById('inp-pan-number').value = "";
        document.getElementById('inp-pf-number').value = "";
        document.getElementById('inp-advance-balance').value = 0;
        document.getElementById('inp-loan-balance').value = 0;

        // Populate Reports To
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var reportsToSelect = document.getElementById('inp-reports-to');
        reportsToSelect.innerHTML = `<option value="">None (Top Level)</option>`;
        employees.forEach(function(e) {
          var opt = document.createElement('option');
          opt.value = e.employeeId;
          opt.innerText = e.fullName + " (" + e.employeeId + ")";
          reportsToSelect.appendChild(opt);
        });

        document.getElementById('emp-modal').classList.remove('hidden');
      }

      function closeEmployeeModal() {
        document.getElementById('emp-modal').classList.add('hidden');
      }

      function editEmployee(docId) {
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var emp = employees.find(function(e) { return e.id === docId; });
        if (!emp) return;
        // PAN / bank / salary come from the protected employeePrivate record.
        emp = window.RevOpsStore.withEmployeePrivate(emp);

        document.getElementById('emp-doc-id').value = emp.id;
        document.getElementById('emp-modal-title').innerText = "Edit Employee - " + emp.fullName;

        document.getElementById('inp-employee-id').value = emp.employeeId;
        document.getElementById('inp-full-name').value = emp.fullName;
        document.getElementById('inp-designation').value = emp.designation;
        populateEmployeeVerticalDropdown();
        var empVertical = normalizeVerticalClassification(emp.vertical) || 'Projects';
        selectKeepingValue(document.getElementById('inp-vertical'), empVertical, empVertical + ' (not in Master Data list)');
        populateEmployeeCompanyDropdown();
        var empCompany = emp.companyId || 'company_measuredi';
        selectKeepingValue(document.getElementById('inp-company'), empCompany, empCompany + ' (not in Master Data list)');
        document.getElementById('inp-sub-vertical').value = emp.subVertical || '';
        document.getElementById('inp-emp-doj').value = emp.dateOfJoining || '';
        document.getElementById('inp-email').value = emp.email;
        document.getElementById('inp-mobile').value = emp.mobile;
        document.getElementById('inp-location').value = emp.location || '';
        document.getElementById('inp-role').value = emp.role || 'staff';
        updateRoleAccessHint();
        document.getElementById('inp-is-primary-approver').checked = !!emp.isPrimaryApprover;
        populatePrimaryApproverVerticalsCheckboxes(emp.approvalVerticals || []);
        document.getElementById('inp-is-director-ratifier').checked = !!emp.isDirector;
        document.getElementById('inp-is-final-approver').checked = !!emp.isFinalApprover;
        document.getElementById('inp-is-finance-head').checked = !!emp.isFinanceHead;
        document.getElementById('inp-can-view-all-leads').checked = !!emp.canViewAllLeads;
        document.getElementById('inp-briefing-email').checked = emp.briefingEmail === true;
        document.getElementById('inp-briefing-view').value = emp.briefingView || '';
        document.getElementById('inp-aop-target').value = (emp.primaryAopTarget !== undefined && emp.primaryAopTarget !== null) ? emp.primaryAopTarget : 0;
        document.getElementById('inp-monthly-ctc').value = emp.monthlyCtc || '';
        document.getElementById('inp-bank-name').value = emp.bankName || '';
        document.getElementById('inp-account-number').value = emp.accountNumber || '';
        document.getElementById('inp-ifsc-code').value = emp.ifscCode || '';
        document.getElementById('inp-pan-number').value = emp.panNumber || '';
        document.getElementById('inp-pf-number').value = emp.pfNumber || '';
        document.getElementById('inp-advance-balance').value = emp.salaryAdvanceBalance || 0;
        document.getElementById('inp-loan-balance').value = emp.employeeLoanBalance || 0;

        var reportsToSelect = document.getElementById('inp-reports-to');
        reportsToSelect.innerHTML = `<option value="">None (Top Level)</option>`;
        employees.forEach(function(e) {
          if (e.id !== docId) {
            var opt = document.createElement('option');
            opt.value = e.employeeId;
            opt.innerText = e.fullName + " (" + e.employeeId + ")";
            if (e.employeeId === emp.reportsTo) opt.selected = true;
            reportsToSelect.appendChild(opt);
          }
        });

        document.getElementById('emp-modal').classList.remove('hidden');
      }

      function viewDigitalFile(docId) {
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var emp = employees.find(function(e) { return e.id === docId; });
        if (!emp) return;
        emp = window.RevOpsStore.withEmployeePrivate(emp);

        var manager = employees.find(function(m) { return m.employeeId === emp.reportsTo; });
        var managerName = manager ? manager.fullName : (emp.reportsTo || 'Top Level / None');

        document.getElementById('dossier-avatar').innerText = emp.fullName.charAt(0).toUpperCase();
        document.getElementById('dossier-title').innerText = emp.fullName;
        document.getElementById('dossier-sub').innerText = emp.employeeId + " • " + (emp.isActive !== false ? 'Active Master Record' : 'Inactive');

        document.getElementById('dos-name').innerText = emp.fullName;
        document.getElementById('dos-designation').innerText = emp.designation;
        document.getElementById('dos-vertical').innerText = emp.vertical + (emp.subVertical ? (' (' + emp.subVertical + ')') : '');
        document.getElementById('dos-manager').innerText = managerName;
        document.getElementById('dos-email').innerText = emp.email;
        document.getElementById('dos-contact').innerText = emp.mobile + (emp.location ? (' (' + emp.location + ')') : '');

        var NOT_ENTERED = 'Not entered';
        document.getElementById('dos-ctc').innerText = Number(emp.monthlyCtc) ? formatINR(Number(emp.monthlyCtc)) : NOT_ENTERED;
        document.getElementById('dos-aop').innerText = Number(emp.primaryAopTarget) ? formatINR(Number(emp.primaryAopTarget)) : 'Not set';
        document.getElementById('dos-role').innerText = emp.role || 'staff';
        document.getElementById('dos-bank').innerText = emp.bankName || NOT_ENTERED;
        document.getElementById('dos-account').innerText = emp.accountNumber ? ('****' + String(emp.accountNumber).slice(-4)) : NOT_ENTERED;
        document.getElementById('dos-ifsc').innerText = emp.ifscCode || NOT_ENTERED;
        document.getElementById('dos-pan').innerText = emp.panNumber || NOT_ENTERED;
        document.getElementById('dos-pf').innerText = emp.pfNumber || NOT_ENTERED;
        document.getElementById('dos-advance').innerText = formatINR(emp.salaryAdvanceBalance || 0);

        window.currentDossierEmpId = emp.employeeId;
        window.currentDossierEmpName = emp.fullName;
        renderDossierKraList(emp.employeeId);

        document.getElementById('digital-dossier-modal').classList.remove('hidden');
      }

      // KRAs, KPIs & Daily Work Management - lets an admin see and manage
      // exactly what drives this person's Regular DWM, right from their
      // own Employee Directory record, instead of needing to go hunt for
      // them on a separate KRA Targets page.
      function renderDossierKraList(empId) {
        var container = document.getElementById('dossier-kra-list');
        var currentFy = (typeof getCurrentFinancialYear === 'function') ? getCurrentFinancialYear() : null;
        var kras = (window.RevOpsStore.getCollection('kraTargets') || []).filter(function(k) {
          if (k.employeeId !== empId) return false;
          if (currentFy && k.financialYear && k.financialYear !== currentFy) return false;
          return true;
        });

        if (kras.length === 0) {
          container.innerHTML = `<div class="text-slate-400 italic bg-slate-50 p-3 rounded-xl border border-slate-200">No KRAs assigned yet. Click "+ Add KRA" above.</div>`;
          return;
        }

        container.innerHTML = kras.map(function(k) {
          var points = (k.dailyControlPoints && k.dailyControlPoints.length > 0) ? k.dailyControlPoints : window.RevOpsStore.splitDailyControlIntoPoints(k.dailyControl);
          var pointsHtml = points.map(function(p, i) {
            return `<li class="pl-1">${points.length > 1 ? (i + 1) + '. ' : ''}${escapeHtml(p)}</li>`;
          }).join('');
          var kpiVal = k.kpi || k.targetMetric || '--';
          var annualVal = k.annualTarget !== undefined ? k.annualTarget : (k.targetValue || 0);
          var weightBadge = k.weight ? `<span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold text-[9px]">${escapeHtml(k.weight)}% Weight</span>` : '';

          return `
            <div class="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
              <div class="flex items-start justify-between gap-2">
                <div>
                  <span class="font-bold text-slate-900">${escapeHtml(k.kraName)}</span>
                  <span class="text-slate-500"> — ${escapeHtml(kpiVal)}</span>
                  <div class="flex items-center gap-1 mt-0.5">${weightBadge}<span class="text-[10px] text-slate-500">Target: ${escapeHtml(String(annualVal))}</span></div>
                </div>
                <div class="flex items-center space-x-2 shrink-0">
                  <button onclick="openQuickKraModal(${jsArg(k.id)})" class="text-indigo-600 hover:text-indigo-800 font-bold hover:underline text-[11px]">Edit</button>
                  <button onclick="deleteQuickKra(${jsArg(k.id)})" class="text-rose-600 hover:text-rose-800 font-bold hover:underline text-[11px]">Delete</button>
                </div>
              </div>
              <ul class="list-none space-y-0.5 text-slate-600 text-[11px] pt-1 border-t border-slate-200">${pointsHtml}</ul>
            </div>
          `;
        }).join('');
      }

      function openQuickKraModal(docId) {
        document.getElementById('qk-doc-id').value = docId || "";
        document.getElementById('quick-kra-modal-title').innerText = docId ? "Edit KRA" : "Add KRA";

        if (docId) {
          var kras = window.RevOpsStore.getCollection('kraTargets') || [];
          var k = kras.find(function(item) { return item.id === docId; });
          if (!k) return;
          document.getElementById('qk-kra-name').value = k.kraName || '';
          document.getElementById('qk-dailycontrol').value = k.dailyControl || '';
          document.getElementById('qk-kpi').value = k.kpi || k.targetMetric || '';
          document.getElementById('qk-annual-target').value = k.annualTarget !== undefined ? k.annualTarget : (k.targetValue || '');
          document.getElementById('qk-weight').value = k.weight || '';
        } else {
          document.getElementById('qk-kra-name').value = '';
          document.getElementById('qk-dailycontrol').value = '';
          document.getElementById('qk-kpi').value = '';
          document.getElementById('qk-annual-target').value = '';
          document.getElementById('qk-weight').value = '';
        }

        document.getElementById('quick-kra-modal').classList.remove('hidden');
      }

      function closeQuickKraModal() {
        document.getElementById('quick-kra-modal').classList.add('hidden');
      }

      function handleSaveQuickKra(e) {
        e.preventDefault();
        var docId = document.getElementById('qk-doc-id').value;
        var dailyControlText = document.getElementById('qk-dailycontrol').value.trim();
        var currentFy = (typeof getCurrentFinancialYear === 'function') ? getCurrentFinancialYear() : '2026-27';

        // Only the fields this quick modal actually manages are included -
        // updateItem merges field-by-field, so any richer data (cadence
        // targets, data source, lead/lag, ...) already set via the full
        // KRA Targets page or a CSV import is left completely untouched.
        var kraData = {
          employeeId: window.currentDossierEmpId,
          employeeName: window.currentDossierEmpName,
          kraName: document.getElementById('qk-kra-name').value.trim(),
          dailyControl: dailyControlText,
          dailyControlPoints: window.RevOpsStore.splitDailyControlIntoPoints(dailyControlText),
          kpi: document.getElementById('qk-kpi').value.trim(),
          targetMetric: document.getElementById('qk-kpi').value.trim(),
          annualTarget: Number(document.getElementById('qk-annual-target').value) || 0,
          targetValue: Number(document.getElementById('qk-annual-target').value) || 0,
          weight: Number(document.getElementById('qk-weight').value) || 0
        };
        if (!docId) {
          kraData.financialYear = currentFy;
        }

        if (docId) {
          window.RevOpsStore.updateItem('kraTargets', docId, kraData);
        } else {
          window.RevOpsStore.addItem('kraTargets', kraData);
        }

        closeQuickKraModal();
        renderDossierKraList(window.currentDossierEmpId);
      }

      function deleteQuickKra(docId) {
        if (!confirm("Are you sure you want to delete this KRA? This also removes it from that employee's Regular DWM going forward.")) return;
        window.RevOpsStore.deleteItem('kraTargets', docId);
        renderDossierKraList(window.currentDossierEmpId);
      }

      // Download a blank KRA/DWM CSV already filled in with THIS person's
      // name - meant to be handed to their manager (or filled in directly)
      // to add several KRAs at once instead of one "+ Add One" click per KRA,
      // then uploaded straight back via "Upload Filled" below.
      function downloadDossierKraTemplate() {
        var tmpl = window.RevOpsStore.generateEmployeeKraTemplate(window.currentDossierEmpId);
        var blob = new Blob([tmpl.content], { type: 'text/csv;charset=utf-8;' });
        var link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.setAttribute("download", tmpl.filename);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      function handleDossierKraCsvUpload(event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;

        var reader = new FileReader();
        reader.onload = function(e) {
          var result = window.RevOpsStore.importKraKpiDwmFromCsv(e.target.result);
          renderDossierKraImportSummary(result);
          renderDossierKraList(window.currentDossierEmpId);
        };
        reader.readAsText(file);
        event.target.value = "";
      }

      function renderDossierKraImportSummary(result) {
        var box = document.getElementById('dossier-kra-import-summary');
        var html = `<span class="font-bold text-emerald-700">✅ ${result.imported} KRA(s) imported, ${result.updated} updated.</span>`;

        if (result.unmatched.length > 0) {
          var names = Array.from(new Set(result.unmatched.map(function(u) { return u.csvName; })));
          html += ` <span class="text-rose-700 font-semibold">⚠️ Not matched to anyone in the directory: ${names.map(escapeHtml).join(', ')}.</span>`;
        }
        if (result.ambiguous.length > 0) {
          var names2 = Array.from(new Set(result.ambiguous.map(function(a) { return a.csvName; })));
          html += ` <span class="text-amber-700 font-semibold">⚠️ Ambiguous name match, skipped: ${names2.map(escapeHtml).join(', ')}.</span>`;
        }

        box.innerHTML = html;
        box.classList.remove('hidden');
      }

      function closeDigitalDossier() {
        document.getElementById('digital-dossier-modal').classList.add('hidden');
      }

      // Which verticals a Primary Approver handles, so the "Pending
      // Approvals" popup/hub only shows quotations/orders/invoices in
      // their own vertical rather than every one company-wide. Sourced
      // from the same verticalClassificationMaster list every other
      // vertical dropdown in the app uses, so it never drifts out of
      // sync with what verticals actually exist.
      function populatePrimaryApproverVerticalsCheckboxes(selected) {
        var container = document.getElementById('primary-approver-verticals-list');
        if (!container) return;
        var verticals = (window.RevOpsStore.getCollection('verticalClassificationMaster') || [])
          .filter(function(it) { return it.isActive !== false; })
          .map(function(it) { return it.name; })
          .filter(Boolean);
        var selectedSet = {};
        (selected || []).forEach(function(v) { selectedSet[v] = true; });
        container.innerHTML = verticals.map(function(v) {
          var id = 'inp-approval-vertical-' + v.replace(/[^a-zA-Z0-9]/g, '-');
          var checked = selectedSet[v] ? 'checked' : '';
          return '<label class="flex items-center space-x-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg px-2 py-1 cursor-pointer">' +
            '<input type="checkbox" class="w-3.5 h-3.5 inp-approval-vertical-checkbox" value="' + v.replace(/"/g, '&quot;') + '" id="' + id + '" ' + checked + ' />' +
            '<span>' + escapeHtml(v) + '</span></label>';
        }).join('');
      }

      function getSelectedPrimaryApproverVerticals() {
        var container = document.getElementById('primary-approver-verticals-list');
        if (!container) return [];
        return Array.from(container.querySelectorAll('.inp-approval-vertical-checkbox:checked')).map(function(cb) { return cb.value; });
      }

      function handleSaveEmployee(e) {
        e.preventDefault();
        var docId = document.getElementById('emp-doc-id').value;

        // "/" can't be stored in the database's record ids (broke Send
        // Client for "AT/017", 2026-12-22) - use "-" instead.
        var typedEmpId = document.getElementById('inp-employee-id').value.trim();
        if (typedEmpId.indexOf('/') !== -1) {
          alert('Employee ID cannot contain "/". Please use "-" instead, e.g. ' + typedEmpId.replace(/\//g, '-'));
          return;
        }

        var empData = {
          employeeId: typedEmpId,
          fullName: document.getElementById('inp-full-name').value.trim(),
          designation: document.getElementById('inp-designation').value.trim(),
          vertical: document.getElementById('inp-vertical').value,
          companyId: document.getElementById('inp-company').value,
          subVertical: document.getElementById('inp-sub-vertical').value.trim(),
          reportsTo: document.getElementById('inp-reports-to').value,
          dateOfJoining: document.getElementById('inp-emp-doj').value,
          email: document.getElementById('inp-email').value.trim(),
          mobile: document.getElementById('inp-mobile').value.trim(),
          location: document.getElementById('inp-location').value.trim(),
          role: document.getElementById('inp-role').value,
          isPrimaryApprover: document.getElementById('inp-is-primary-approver').checked,
          approvalVerticals: getSelectedPrimaryApproverVerticals(),
          isDirector: document.getElementById('inp-is-director-ratifier').checked,
          isFinalApprover: document.getElementById('inp-is-final-approver').checked,
          isFinanceHead: document.getElementById('inp-is-finance-head').checked,
          canViewAllLeads: document.getElementById('inp-can-view-all-leads').checked,
          briefingEmail: document.getElementById('inp-briefing-email').checked,
          briefingView: document.getElementById('inp-briefing-view').value,
          primaryAopTarget: document.getElementById('inp-aop-target').value !== "" ? Number(document.getElementById('inp-aop-target').value) : 0,
          monthlyCtc: document.getElementById('inp-monthly-ctc').value !== "" ? Number(document.getElementById('inp-monthly-ctc').value) : '',
          bankName: document.getElementById('inp-bank-name').value.trim(),
          accountNumber: document.getElementById('inp-account-number').value.trim(),
          ifscCode: document.getElementById('inp-ifsc-code').value.trim(),
          panNumber: document.getElementById('inp-pan-number').value.trim(),
          pfNumber: document.getElementById('inp-pf-number').value.trim(),
          salaryAdvanceBalance: Number(document.getElementById('inp-advance-balance').value) || 0,
          employeeLoanBalance: Number(document.getElementById('inp-loan-balance').value) || 0,
          isActive: true
        };

        // Private details go to the protected employeePrivate record, never
        // into the employee list that every login can read (2026-12-27).
        var privData = {};
        window.RevOpsStore.EMPLOYEE_PRIVATE_FIELDS.forEach(function(k) {
          if (k in empData) { privData[k] = empData[k]; delete empData[k]; }
        });
        var savedEmpRec;
        if (docId) {
          window.RevOpsStore.updateItem('employees', docId, empData);
          savedEmpRec = (window.RevOpsStore.getCollection('employees') || []).find(function(e) { return e.id === docId || e.docId === docId; });
        } else {
          savedEmpRec = window.RevOpsStore.addItem('employees', empData);
        }
        if (savedEmpRec) {
          window.RevOpsStore.saveEmployeePrivate(savedEmpRec, privData);
          // The local copy keeps them only until the move; the database
          // record never receives them again.
          window.RevOpsStore.EMPLOYEE_PRIVATE_FIELDS.forEach(function(k) { delete savedEmpRec[k]; });
          window.RevOpsStore.saveCollection('employees', window.RevOpsStore.getCollection('employees'));
        }

        // Keep the users/{uid} role doc (what Firestore rules and approval
        // gates actually check) in sync with the role and approval-authority
        // flags just saved here, for anyone who already has a real login.
        if (docId && window.db) {
          var employees = window.RevOpsStore.getCollection('employees') || [];
          var savedEmp = employees.find(function(e) { return e.id === docId; });
          if (savedEmp && savedEmp.uid && savedEmp.uid.indexOf('uid_demo_') !== 0) {
            window.db.collection('users').doc(savedEmp.uid).set({
              employeeId: empData.employeeId,
              role: empData.role,
              isPrimaryApprover: empData.isPrimaryApprover,
              isDirector: empData.isDirector,
              isFinalApprover: empData.isFinalApprover,
              isFinanceHead: empData.isFinanceHead,
              canViewAllLeads: empData.canViewAllLeads
            }, { merge: true }).catch(function(err) {
              console.error("Could not sync users/ role doc for", savedEmp.uid, err);
              window.RevOpsStore.showSyncWarningBanner("Saved locally, but the role/approver change may not have reached the server - please check this employee's permissions again shortly.");
            });
          }
        }

        closeEmployeeModal();
        renderEmployeesTable();
      }

      function deleteEmployee(docId) {
        if (confirm("Are you sure you want to delete this employee?")) {
          window.RevOpsStore.deleteItem('employees', docId);
          renderEmployeesTable();
        }
      }

      async function runLegacyPasswordCleanup() {
        var userRole = (typeof localStorage !== 'undefined') ? localStorage.getItem('userRole') : null;
        if (userRole !== 'super_admin' && userRole !== 'admin') {
          alert("Access denied. Only Super Admin or Admin can run this cleanup.");
          return;
        }

        if (!confirm("This removes any old plaintext password fields left on employee records from before that was fixed. It's a one-time cleanup and safe to run - it only deletes those two fields, nothing else. Continue?")) {
          return;
        }

        var btn = document.getElementById('btn-cleanup-legacy-passwords');
        var origText = btn ? btn.innerHTML : '';
        if (btn) { btn.disabled = true; btn.innerHTML = '<span>Cleaning up...</span>'; }

        try {
          if (typeof firebase === 'undefined' || !firebase.auth || !firebase.auth().currentUser) {
            alert("Your session is not fully signed in to Firebase - please refresh and try again.");
            return;
          }
          var idToken = await firebase.auth().currentUser.getIdToken(true);
          var response = await fetch('/.netlify/functions/cleanup-legacy-passwords', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + idToken }
          });
          var data = await response.json();
          if (response.ok && data.success) {
            alert("✅ " + data.message);
          } else {
            alert("❌ Cleanup failed: " + (data.error || ('Server responded with status ' + response.status + '.')));
          }
        } catch (err) {
          alert("❌ Cleanup failed: " + (err.message || err));
        } finally {
          if (btn) { btn.disabled = false; btn.innerHTML = origText; }
        }
      }

      function openSetPasswordModalPrompt(targetDocId) {
        var userRole = (typeof localStorage !== 'undefined') ? localStorage.getItem('userRole') : null;
        if (userRole !== 'super_admin' && userRole !== 'admin') {
          alert("Access denied. Only Super Admin or Admin can reset passwords.");
          return;
        }

        var employees = window.RevOpsStore.getCollection('employees') || [];
        var select = document.getElementById('pass-modal-emp-select');
        select.innerHTML = "";

        employees.forEach(function(e) {
          var opt = document.createElement('option');
          opt.value = e.id;
          opt.innerText = e.fullName + " (" + e.employeeId + " • " + (e.mobile || 'No Mobile') + ")";
          if (targetDocId && e.id === targetDocId) opt.selected = true;
          select.appendChild(opt);
        });

        updatePassModalDetails();
        document.getElementById('set-password-modal').classList.remove('hidden');
      }

      function closeSetPasswordModal() {
        document.getElementById('set-password-modal').classList.add('hidden');
      }

      function generateRandomPassword() {
        var chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
        var pass = "";
        for (var i = 0; i < 10; i++) {
          pass += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return pass;
      }

      function updatePassModalDetails() {
        var docId = document.getElementById('pass-modal-emp-select').value;
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var emp = employees.find(function(e) { return e.id === docId; });
        if (emp) {
          document.getElementById('pass-modal-mobile').innerText = emp.mobile || '--';
          document.getElementById('pass-modal-email').innerText = emp.email || '--';
          document.getElementById('pass-modal-input').value = generateRandomPassword();
        }
      }

      async function handleSaveEmployeePassword(e) {
        e.preventDefault();
        var userRole = (typeof localStorage !== 'undefined') ? localStorage.getItem('userRole') : null;
        if (userRole !== 'super_admin' && userRole !== 'admin') {
          alert("Access denied. Only Super Admin or Admin can reset passwords.");
          return;
        }

        var docId = document.getElementById('pass-modal-emp-select').value;
        var newPass = document.getElementById('pass-modal-input').value.trim();

        if (!newPass || newPass.length < 6) {
          alert("Please enter a valid password (at least 6 characters).");
          return;
        }

        var employees = window.RevOpsStore.getCollection('employees') || [];
        var emp = employees.find(function(it) { return it.id === docId || it.docId === docId; });

        if (!emp) {
          alert("Selected employee record not found.");
          return;
        }

        var saveBtn = e.target.querySelector('button[type="submit"]');
        var origText = saveBtn ? saveBtn.innerText : 'Save Password';
        if (saveBtn) {
          saveBtn.disabled = true;
          saveBtn.innerText = 'Saving...';
        }

        // 1. Record that a reset happened - never the plaintext password
        // itself. The employees collection is readable by every signed-in
        // user (dropdowns, approval routing, the directory all need that),
        // so storing the real password there would let any of the 200
        // users read everyone else's login credential straight out of
        // Firestore. The actual credential only ever lives in Firebase
        // Auth, set via the server-side function below.
        // mustChangePassword: true marks this as a password the employee
        // didn't choose themselves - auth-guard.js's checkAuth() forces
        // them to set their own the moment they next log in with it (see
        // change-password.html), clearing this flag once they do.
        // updateItem already calls saveRecord internally, which syncs to
        // Firestore with the proper warning-banner/_syncFailed handling -
        // a second, manual window.db write here used to duplicate the
        // same write less safely (only a silent console.warn on
        // failure).
        window.RevOpsStore.updateItem('employees', docId, {
          passwordLastUpdated: new Date().toISOString(),
          mustChangePassword: true
        });

        // 2. Actually reset (or create) the real Firebase Auth login via the
        // server-side Netlify function — this is the only path that can
        // genuinely change what a person logs in with, and it's the only
        // one we trust to report success. (The old client-side fallback
        // here tried createUserWithEmailAndPassword() when no uid was
        // cached, which fails with EMAIL_EXISTS for every employee who
        // already has a login — i.e. almost everyone — and that failure
        // was silently swallowed while the app still claimed success. The
        // function below resolves the account by email server-side instead,
        // so it works whether or not we have their uid cached.)
        var authSuccess = false;
        var authErrorMsg = '';
        if (!emp.email) {
          authErrorMsg = 'This employee has no email on file, so no real login can be reset for them.';
        } else if (typeof firebase === 'undefined' || !firebase.auth || !firebase.auth().currentUser) {
          authErrorMsg = 'Your own session is not fully signed in to Firebase — please refresh and try again.';
        } else {
          try {
            var currentUser = firebase.auth().currentUser;
            var idToken = await currentUser.getIdToken(true);
            var response = await fetch('/.netlify/functions/reset-password', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + idToken
              },
              body: JSON.stringify({
                targetUid: emp.uid || null,
                targetEmail: emp.email,
                newPassword: newPass
              })
            });
            var resData = await response.json();
            if (response.ok && resData.success) {
              authSuccess = true;
              if (resData.uid && resData.uid !== emp.uid) {
                window.RevOpsStore.updateItem('employees', docId, { uid: resData.uid });
              }
            } else {
              authErrorMsg = resData.error || ('Server responded with status ' + response.status + '.');
            }
          } catch(err) {
            authErrorMsg = err.message || String(err);
          }
        }

        if (saveBtn) {
          saveBtn.disabled = false;
          saveBtn.innerText = origText;
        }

        if (authSuccess) {
          alert("✅ Password Successfully Reset!\n\nEmployee: " + emp.fullName + "\nEmail (Login ID): " + (emp.email || 'N/A') + "\nNew Password: " + newPass + "\n\nThe employee can log in using their Email and this password, but only this once — the app will immediately require them to set their own password before they can do anything else.");
          closeSetPasswordModal();
          renderEmployeesTable();
        } else {
          alert("❌ Password reset FAILED — the employee's actual login was NOT changed.\n\nEmployee: " + emp.fullName + "\nEmail: " + (emp.email || 'N/A') + "\nReason: " + authErrorMsg + "\n\nPlease try again, or contact support if this keeps happening.");
        }
      }

      // One-time move (Admin): PAN / bank / salary out of the employee list
      // that every login can read, into protected storage (2026-12-27).
      function refreshPrivateMoveBox() {
        var box = document.getElementById('emp-private-move-box');
        if (!box) return;
        var role = localStorage.getItem('userRole');
        var emps = window.RevOpsStore.getCollection('employees') || [];
        var n = emps.filter(function(e) { return window.RevOpsStore.hasLegacyPrivateFields(e); }).length;
        var isAdmin = role === 'admin' || role === 'super_admin';
        box.classList.toggle('hidden', !(isAdmin && n > 0 && window.RevOpsStore.isFirebaseAvailable()));
        var cnt = document.getElementById('emp-private-move-count');
        if (cnt) cnt.textContent = String(n);
      }

      function runMoveEmployeePrivate() {
        var emps = window.RevOpsStore.getCollection('employees') || [];
        var n = emps.filter(function(e) { return window.RevOpsStore.hasLegacyPrivateFields(e); }).length;
        if (!confirm('Move the PAN, bank account, PF and salary details of ' + n + ' employee(s) to protected storage?\n\nAfter this only Admins (and each person, for their own record) can see them. Nothing is deleted - each record is copied first and checked, and only then removed from the open employee list.')) return;
        var btn = document.getElementById('btn-emp-private-move');
        if (btn) { btn.disabled = true; btn.textContent = 'Moving...'; }
        window.RevOpsStore.moveEmployeePrivateFields().then(function(r) {
          if (btn) { btn.disabled = false; btn.textContent = 'Move private details now'; }
          if (r.offline) { alert('You are offline. Please try again when connected.'); return; }
          if (r.rulesMissing) {
            alert('The database refused the protected copy, so NOTHING was moved or removed.\n\nThe updated security rules are not deployed yet. Deploy them first (Cloud Shell), then press this button again.');
            return;
          }
          var msg = 'Done: ' + r.moved + ' employee record(s) moved to protected storage.';
          if (r.failed.length) msg += '\n\nNot moved (kept as they were - press the button again): ' + r.failed.join(', ');
          alert(msg);
          renderEmployeesTable();
          refreshPrivateMoveBox();
        });
      }

      document.addEventListener('DOMContentLoaded', function() {
        setTimeout(refreshPrivateMoveBox, 1500);
        setTimeout(refreshPrivateMoveBox, 6000);
      });

