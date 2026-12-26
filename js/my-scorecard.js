var viewingEmpId = null;
      var isReadOnlyView = false;

      document.addEventListener('DOMContentLoaded', function() {
        if (checkAuth(['admin', 'manager', 'staff'])) {
          initScorecardView();
        }
      });

      function initScorecardView() {
        var userRole = localStorage.getItem('userRole');
        var myEmpId = localStorage.getItem('employeeId');

        // Check URL parameter ?employeeId=XXX
        var urlParams = new URLSearchParams(window.location.search);
        var urlEmpId = urlParams.get('employeeId');

        if (urlEmpId && (userRole === 'super_admin' || userRole === 'admin' || userRole === 'manager')) {
          viewingEmpId = urlEmpId;
          if (viewingEmpId !== myEmpId) {
            isReadOnlyView = true;
          }
        } else {
          viewingEmpId = myEmpId;
        }

        // Handle Admin/Manager Employee Dropdown Selector
        var employees = window.RevOpsStore.getCollection('employees') || [];
        if (userRole === 'super_admin' || userRole === 'admin' || userRole === 'manager') {
          var container = document.getElementById('employee-select-container');
          var dropdown = document.getElementById('employee-dropdown');
          container.classList.remove('hidden');

          dropdown.innerHTML = "";
          employees.forEach(function(e) {
            if (e.employeeId === 'E-001') return; // Business Head excluded from individual scorecards
            var opt = document.createElement('option');
            opt.value = e.employeeId;
            opt.innerText = e.fullName + " (" + e.employeeId + " - " + e.vertical + ")";
            if (e.employeeId === viewingEmpId) opt.selected = true;
            dropdown.appendChild(opt);
          });
        }

        renderScorecardForEmployee(viewingEmpId);
      }

      function onEmployeeSelectChange() {
        var dropdown = document.getElementById('employee-dropdown');
        viewingEmpId = dropdown.value;
        var myEmpId = localStorage.getItem('employeeId');
        isReadOnlyView = (viewingEmpId !== myEmpId);
        renderScorecardForEmployee(viewingEmpId);
      }

      function getSubordinateEmpIds(empId, employees) {
        var ids = [empId];
        var directReports = employees.filter(function(e) { return e.reportsTo === empId; });
        directReports.forEach(function(dr) {
          var subIds = getSubordinateEmpIds(dr.employeeId, employees);
          subIds.forEach(function(sid) {
            if (ids.indexOf(sid) === -1) ids.push(sid);
          });
        });
        return ids;
      }

      // Real "Outstanding Payment Days" achievement: the average age (in
      // days, from invoice date to today) of this person/team's currently
      // unpaid invoices. Was a hardcoded "38 days" for everyone before -
      // now a real collections number. No unpaid invoices at all is the
      // best possible outcome, so that returns 0 (nothing outstanding),
      // not a fake "not applicable" value.
      function computeAvgOutstandingDays(subEmpIds, invoiceList) {
        var mine = (invoiceList || []).filter(function(inv) {
          return subEmpIds.indexOf(inv.employeeId) !== -1 && (Number(inv.balanceDue) || 0) > 1;
        });
        if (mine.length === 0) return 0;
        var today = new Date();
        var totalDays = 0;
        mine.forEach(function(inv) {
          var invDate = parseDateDDMMYYYY(inv.invoiceDate || inv.dueDate);
          var days = isNaN(invDate.getTime()) ? 0 : Math.max(0, Math.round((today - invDate) / (1000 * 60 * 60 * 24)));
          totalDays += days;
        });
        return Math.round(totalDays / mine.length);
      }

      // One financial year back, in this app's "YYYY-YY" label (e.g.
      // "2026-27" -> "2025-26") - used to measure real customer retention.
      function getPriorFinancialYearLabel(fy) {
        var m = /^(\d{4})-(\d{2})$/.exec(String(fy || ''));
        if (!m) return null;
        var startYear = parseInt(m[1], 10);
        var priorStart = startYear - 1;
        return priorStart + '-' + String(startYear).slice(-2);
      }

      // Real "Retention" achievement: of the distinct customers this
      // person/team actually won business from in the prior financial
      // year, what % also won business again in the current one. Was a
      // hardcoded "92%" for everyone before. Returns null when there's no
      // prior-year customer base to measure against yet (e.g. FY 2024-25,
      // or someone newly assigned this KRA) - the caller falls back to
      // "target met" rather than scoring someone on data that can't exist
      // yet, matching how this file already treats other no-data cases.
      function computeRetentionPct(subEmpIds, orderList, selectedFy) {
        var currentFy = selectedFy === 'All' ? (window.KFY ? window.KFY.currentFy() : window.RevOpsStore.docNumberFinancialYear()) : selectedFy;
        var priorFy = getPriorFinancialYearLabel(currentFy);
        if (!priorFy) return null;

        var priorCustomers = {};
        var currentCustomers = {};
        (orderList || []).forEach(function(ord) {
          if (!window.RevOpsStore.isOrderWon(ord) || !ord.customerName) return;
          var contribs = window.RevOpsStore.getOrderContributions(ord);
          var isMine = subEmpIds.indexOf(ord.employeeId) !== -1 || contribs.some(function(c) { return subEmpIds.indexOf(c.employeeId) !== -1; });
          if (!isMine) return;
          var fy = typeof getFinancialYear === 'function' ? getFinancialYear(window.RevOpsStore.getOrderDate(ord)) : null;
          if (fy === priorFy) priorCustomers[ord.customerName] = true;
          else if (fy === currentFy) currentCustomers[ord.customerName] = true;
        });

        var priorNames = Object.keys(priorCustomers);
        if (priorNames.length === 0) return null;
        var retained = priorNames.filter(function(n) { return currentCustomers[n]; }).length;
        return Math.round((retained / priorNames.length) * 100);
      }

      function renderScorecardForEmployee(empId) {
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var kras = window.RevOpsStore.getCollection('kraTargets') || [];
        var orders = window.RevOpsStore.getRevenueOrders(); // normal + AMC orders (2026-12-11)
        var dwmActivities = window.RevOpsStore.getCollection('dwmActivities') || [];
        var attendance = window.RevOpsStore.getCollection('attendance') || [];
        var leads = window.RevOpsStore.getCollection('leads') || [];
        var invoices = window.RevOpsStore.getCollection('invoices') || [];

        var targetEmp = employees.find(function(e) { return e.employeeId === empId; });
        if (!targetEmp) return;

        // Title and Read-Only state
        document.getElementById('scorecard-title').innerText = targetEmp.fullName + "'s Scorecard";
        document.getElementById('scorecard-subtitle').innerHTML = escapeHtml(targetEmp.designation) + " &bull; " + escapeHtml(targetEmp.vertical) + " &bull; Employee ID: " + escapeHtml(targetEmp.employeeId);

        var readOnlyBadge = document.getElementById('read-only-badge');
        if (isReadOnlyView) {
          readOnlyBadge.classList.remove('hidden');
        } else {
          readOnlyBadge.classList.add('hidden');
        }

        // Subordinate IDs for recursive hierarchy rollup (Murugan -> Team, Ravichandran -> All)
        var subEmpIds = getSubordinateEmpIds(empId, employees);

        // 1. Calculate Contribution-Weighted Achieved Revenue for this employee + reporting subordinates
        var selectedFy = document.getElementById('scorecard-fy-select') ? document.getElementById('scorecard-fy-select').value : (window.KFY ? window.KFY.currentFy() : window.RevOpsStore.docNumberFinancialYear());
        var myAchievedRevenue = 0;
        var filteredOrders = orders.filter(function(ord) {
          if (selectedFy === 'All') return true;
          var fy = typeof getFinancialYear === 'function' ? getFinancialYear(window.RevOpsStore.getOrderDate(ord)) : '2026-27';
          return fy === selectedFy;
        });

        var wonOrdersCount = 0;
        var totalOrdersCount = 0;

        filteredOrders.forEach(function(ord) {
          var isMyTeam = (subEmpIds.indexOf(ord.employeeId) !== -1);
          var contribs = window.RevOpsStore.getOrderContributions(ord);

          var hasContrib = contribs.some(function(c) { return subEmpIds.indexOf(c.employeeId) !== -1; });

          if (isMyTeam || hasContrib) {
            totalOrdersCount++;
            if (window.RevOpsStore.isOrderWon(ord)) {
              wonOrdersCount++;
              var val = Number(ord.orderValue) || 0;
              if (subEmpIds.length > 1) {
                // Manager/MD rollup - count total team order value
                myAchievedRevenue += val;
              } else {
                // Individual contributor share, exactly per the Sales
                // Contribution Split % recorded on the order
                contribs.forEach(function(c) {
                  if (c.employeeId === empId) {
                    myAchievedRevenue += c.amount;
                  }
                });
              }
            }
          }
        });

        // Calculate team lead count
        var teamLeadsCount = leads.filter(function(l) { return subEmpIds.indexOf(l.employeeId) !== -1; }).length;
        var winRatePct = totalOrdersCount > 0 ? Math.round((wonOrdersCount / totalOrdersCount) * 100) : 78;
        var avgOutstandingDays = computeAvgOutstandingDays(subEmpIds, invoices);
        var retentionPct = computeRetentionPct(subEmpIds, orders, selectedFy);

        // 2. Filter KRAs belonging to this employee for the selected FY
        var myKras = kras.filter(function(k) { 
          return k.employeeId === empId && (!k.financialYear || selectedFy === 'All' || k.financialYear === selectedFy); 
        });

        // MD Executive Scorecard fallback if no explicit KRAs assigned
        if (myKras.length === 0 && (targetEmp.employeeId === "E-001" || targetEmp.designation.indexOf("Managing Director") !== -1)) {
          // Whole-group AOP target (both companies) - the saved value from
          // AOP Configuration, else the same built-in defaults as before.
          var mdCompanyTarget = window.RevOpsStore.getAopTargets(selectedFy, 'All').company;

          myKras = [
            { id: "kra_md_1", kraName: "Company Total Revenue AOP", kpiType: "Amount", annualTarget: mdCompanyTarget, targetValue: mdCompanyTarget, weight: 40, dailyControl: "Monitor executive revenue pipelines & vertical targets across Murugan & team", aopLine: "Company Total Revenue" },
            { id: "kra_md_2", kraName: "Executive Governance & Vertical Performance", kpiType: "Percentage", annualTarget: 100, targetValue: 100, weight: 20, dailyControl: "Weekly leadership sync with Murugan (Sales & Service Head)", aopLine: "Company Governance" },
            { id: "kra_md_3", kraName: "Working Capital & DOS Control", kpiType: "Days", annualTarget: 45, targetValue: 45, weight: 20, dailyControl: "Review collections & credit risk with finance & sales heads", aopLine: "Working Capital" },
            { id: "kra_md_4", kraName: "Strategic Market & Territory Expansion", kpiType: "Percentage", annualTarget: 100, targetValue: 100, weight: 20, dailyControl: "Review geographic growth across Karnataka, Odisha, MP/UP territories", aopLine: "Market Expansion" }
          ];
        }

        // If 'All' FY is selected, aggregate targets for duplicate KRA names
        if (selectedFy === 'All' && myKras.length > 0) {
          var aggregated = {};
          myKras.forEach(function(k) {
            var key = k.kraName;
            if (!aggregated[key]) {
              aggregated[key] = Object.assign({}, k);
            } else {
              if (k.kpiType === "Amount") {
                aggregated[key].annualTarget = (Number(aggregated[key].annualTarget) || 0) + (Number(k.annualTarget) || 0);
                aggregated[key].targetValue = (Number(aggregated[key].targetValue) || 0) + (Number(k.targetValue) || 0);
              }
            }
          });
          myKras = Object.values(aggregated);
        }

        // Calculate KRA Scores
        var totalWeightedScore = 0;
        var kraCardsHtml = "";

        if (myKras.length === 0) {
          kraCardsHtml = `<div class="p-8 bg-white rounded-2xl border border-slate-200 text-center text-slate-500 text-sm">No KRAs assigned yet for ${targetEmp.fullName}. Please ask your manager or admin to add KRAs in the KRA Targets page.</div>`;
        } else {
          myKras.forEach(function(kra) {
            var weight = Number(kra.weight) || 0;
            var rawTarget = Number(kra.annualTarget !== undefined ? kra.annualTarget : kra.targetValue) || 1;
            var targetVal = rawTarget;
            var kraNameLower = (kra.kraName || "").toLowerCase();

            // Adjust targetVal for FY scaling ONLY if KRA has no specific financialYear tag
            if ((kra.kpiType === "Amount" || kraNameLower.indexOf("over all orders") !== -1 || kraNameLower.indexOf("onboard order") !== -1 || kraNameLower.indexOf("revenue") !== -1 || kraNameLower.indexOf("spares") !== -1) && !kra.financialYear) {
              if (selectedFy === '2024-25') targetVal = Math.round(rawTarget * 0.4);
              else if (selectedFy === '2025-26') targetVal = Math.round(rawTarget * 0.5);
              else if (selectedFy === '2026-27') targetVal = Math.round(rawTarget * 0.333333);
              else if (selectedFy === 'All') targetVal = Math.round(rawTarget * 1.233333);
            }

            var achievedVal = 0;

            if (kraNameLower.indexOf("conversion") !== -1 || kraNameLower.indexOf("win rate") !== -1) {
              achievedVal = winRatePct;
            } else if (kra.kpiType === "Amount" || kraNameLower.indexOf("over all orders") !== -1 || kraNameLower.indexOf("onboard order") !== -1 || kraNameLower.indexOf("revenue") !== -1 || kraNameLower.indexOf("spares") !== -1 || kraNameLower === "over all orders") {
              achievedVal = myAchievedRevenue;
            } else if (kraNameLower.indexOf("lead") !== -1) {
              achievedVal = teamLeadsCount > 0 ? teamLeadsCount : targetVal;
            } else if (kraNameLower.indexOf("outstanding") !== -1 || kraNameLower.indexOf("payment") !== -1 || kra.kpiType === "Days") {
              achievedVal = avgOutstandingDays; // real average age (days) of this person/team's unpaid invoices
            } else if (kraNameLower.indexOf("retention") !== -1) {
              // No prior-year customer base yet to measure retention against
              // (new to this KRA, or an FY with no prior year in the app) -
              // treat as target met rather than scoring on data that can't
              // exist, same convention this file already uses for lead count.
              achievedVal = retentionPct !== null ? retentionPct : targetVal;
            } else {
              achievedVal = Number(kra.actualValue) || targetVal;
            }

            var pctAchieved = 100;
            if (kraNameLower.indexOf("outstanding") !== -1 || kraNameLower.indexOf("payment") !== -1 || kra.kpiType === "Days") {
              pctAchieved = (achievedVal <= targetVal) ? 100 : Math.round((targetVal / achievedVal) * 100);
            } else {
              pctAchieved = Math.round((achievedVal / targetVal) * 100);
            }

            var weightedContribution = (pctAchieved * weight) / 100;
            totalWeightedScore += weightedContribution;

            var badgeColor = "bg-rose-100 text-rose-800";
            if (pctAchieved >= 90) badgeColor = "bg-emerald-100 text-emerald-800";
            else if (pctAchieved >= 70) badgeColor = "bg-amber-100 text-amber-800";

            var formatAchieved = "";
            var formatTarget = "";
            if (kraNameLower.indexOf("conversion") !== -1 || kraNameLower.indexOf("win rate") !== -1) {
              formatTarget = targetVal + "%";
              formatAchieved = achievedVal + "%";
            } else if (kra.kpiType === 'Amount' || kraNameLower.indexOf("over all orders") !== -1 || kraNameLower.indexOf("onboard order") !== -1 || kraNameLower.indexOf("revenue") !== -1 || kraNameLower.indexOf("spares") !== -1) {
              formatTarget = formatINR(targetVal);
              formatAchieved = formatINR(achievedVal);
            } else if (kra.kpiType === 'Days' || kraNameLower.indexOf("outstanding") !== -1 || kraNameLower.indexOf("payment") !== -1) {
              formatTarget = targetVal + " days";
              formatAchieved = achievedVal + " days";
            } else if (kraNameLower.indexOf("lead") !== -1) {
              formatTarget = targetVal + " leads";
              formatAchieved = achievedVal + " leads";
            } else {
              formatTarget = targetVal + "%";
              formatAchieved = achievedVal + "%";
            }

            kraCardsHtml += `
              <div class="bg-white p-6 rounded-2xl shadow-xs border border-slate-200 space-y-4">
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <div class="flex items-center space-x-2">
                      <h3 class="text-base font-bold text-slate-900">${escapeHtml(kra.kraName)}</h3>
                      <span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-600">${escapeHtml(kra.kpiType || 'Target')}</span>
                    </div>
                    <p class="text-xs text-slate-500">${escapeHtml(kra.aopLine || 'AOP Target Line')}</p>
                  </div>
                  <div class="flex items-center space-x-3">
                    <span class="text-xs font-semibold text-slate-500">Weight: <strong class="text-slate-800">${escapeHtml(weight)}%</strong></span>
                    <span class="px-3 py-1 rounded-full text-xs font-bold ${badgeColor}">${pctAchieved}% Achieved</span>
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl text-xs">
                  <div>
                    <span class="text-slate-500 block">Target Value:</span>
                    <span class="text-sm font-bold text-slate-900">${escapeHtml(formatTarget)}</span>
                  </div>
                  <div>
                    <span class="text-slate-500 block">Achieved Value:</span>
                    <span class="text-sm font-bold text-indigo-600">${escapeHtml(formatAchieved)}</span>
                  </div>
                  <div>
                    <span class="text-slate-500 block">Weighted Contribution:</span>
                    <span class="text-sm font-black text-slate-900">${weightedContribution.toFixed(1)}%</span>
                  </div>
                </div>

                <div class="text-xs text-slate-600 bg-amber-50/50 p-3 rounded-lg border border-amber-100 flex items-start space-x-2">
                  <span class="text-amber-600 font-bold shrink-0">Daily Control:</span>
                  <span>${escapeHtml(kra.dailyControl || 'Maintain daily activity discipline')}</span>
                </div>
              </div>
            `;
          });
        }

        document.getElementById('kra-cards-container').innerHTML = kraCardsHtml;

        // Overall Score Display
        var roundedScore = totalWeightedScore.toFixed(1);
        document.getElementById('overall-score-display').innerText = roundedScore + "%";
        
        var overallPill = document.getElementById('overall-status-pill');
        if (totalWeightedScore >= 90) {
          overallPill.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500 text-white";
          overallPill.innerText = "Exceeds Expectations";
        } else if (totalWeightedScore >= 70) {
          overallPill.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-white";
          overallPill.innerText = "Meets Expectations";
        } else {
          overallPill.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500 text-white";
          overallPill.innerText = "Needs Improvement";
        }

        // 3. Compute DWM & Attendance Compliance % for this month - shared
        // helpers (RevOpsStore.computeDwmCompliance / computeAttendanceCompliance)
        // so every page that shows these numbers uses the exact same rule:
        // zero logged activity this month means 0%, never a false "assume
        // full compliance" fallback just because the shared collection
        // isn't empty elsewhere.
        var dwmResult = window.RevOpsStore.computeDwmCompliance(subEmpIds, dwmActivities);
        var dwmPct = dwmResult.pct;
        document.getElementById('dwm-compliance-val').innerText = dwmPct + "%";
        document.getElementById('dwm-bar').style.width = dwmPct + "%";
        var dwmBadge = document.getElementById('dwm-badge');
        dwmBadge.innerText = (subEmpIds.length > 1 ? "Team DWM: " : "") + dwmResult.dwmDaysCount + " / " + dwmResult.elapsedDaysThisMonth + " Days";
        if (dwmPct >= 90) dwmBadge.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800";
        else if (dwmPct >= 70) dwmBadge.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-800";
        else dwmBadge.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-rose-100 text-rose-800";

        var attResult = window.RevOpsStore.computeAttendanceCompliance(subEmpIds, attendance);
        var attPct = attResult.pct;
        document.getElementById('att-compliance-val').innerText = attPct + "%";
        document.getElementById('att-bar').style.width = attPct + "%";
        var attBadge = document.getElementById('att-badge');
        attBadge.innerText = (subEmpIds.length > 1 ? "Avg Team: " : "") + attResult.avgCompletedDays + " / " + attResult.workingDaysElapsed + " Work Days";
        if (attPct >= 90) attBadge.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-blue-100 text-blue-800";
        else if (attPct >= 70) attBadge.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-amber-100 text-amber-800";
        else attBadge.className = "px-2.5 py-1 rounded-full text-[10px] font-bold uppercase bg-rose-100 text-rose-800";

        // Render Daily Controls List
        var dcListHtml = "";
        if (myKras.length === 0) {
          dcListHtml = `<div class="col-span-2 text-slate-400">No daily control points assigned yet.</div>`;
        } else {
          myKras.forEach(function(k) {
            dcListHtml += `
              <div class="flex items-start space-x-2 bg-slate-800/60 p-2.5 rounded-xl border border-slate-700/60">
                <span class="w-2 h-2 rounded-full bg-indigo-400 mt-1 shrink-0"></span>
                <div>
                  <div class="font-bold text-slate-200">${escapeHtml(k.kraName)}:</div>
                  <div class="text-slate-300 mt-0.5">${escapeHtml(k.dailyControl || 'Maintain daily discipline')}</div>
                </div>
              </div>
            `;
          });
        }
        document.getElementById('daily-controls-list').innerHTML = dcListHtml;

        populateMonthlyPlanMonthSelect();
        renderMonthlyPlanSection();
      }

      // ============ MONTHLY PLAN VS ACTUAL (A-2) ============

      function _currentYearMonth() {
        var d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      }

      function _yearMonthLabel(yearMonth) {
        var m = /^(\d{4})-(\d{2})$/.exec(yearMonth || '');
        if (!m) return yearMonth;
        var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return names[parseInt(m[2], 10) - 1] + ' ' + m[1];
      }

      // Last 6 months (this one first, most recent to oldest) - keeps the
      // dropdown short and relevant rather than offering the dawn of time.
      function populateMonthlyPlanMonthSelect() {
        var select = document.getElementById('plan-month-select');
        if (!select) return;
        var currentVal = select.value;
        var now = new Date();
        var options = [];
        for (var i = 0; i < 6; i++) {
          var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
          var ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
          options.push('<option value="' + ym + '">' + _yearMonthLabel(ym) + '</option>');
        }
        select.innerHTML = options.join('');
        select.value = currentVal && options.some(function(o) { return o.indexOf('value="' + currentVal + '"') !== -1; }) ? currentVal : _currentYearMonth();
      }

      function renderMonthlyPlanSection() {
        var select = document.getElementById('plan-month-select');
        var yearMonth = (select && select.value) || _currentYearMonth();
        var empId = viewingEmpId;
        if (!empId) return;

        var plan = window.RevOpsStore.getOrCreateMonthlyPlan(empId, yearMonth);
        var actuals = window.RevOpsStore.getMonthlyPlanActuals(empId, yearMonth);

        var rows = [
          { label: 'Visits', target: Number(plan.planVisits) || 0, actual: Number(plan.actualVisits) || 0 },
          { label: 'Enquiries', target: Number(plan.planEnquiries) || 0, actual: actuals.enquiries },
          { label: 'Quotations', target: Number(plan.planQuotations) || 0, actual: actuals.quotations },
          { label: 'Orders', target: Number(plan.planOrders) || 0, actual: actuals.orders },
          { label: 'Value (₹)', target: Number(plan.planValue) || 0, actual: actuals.value, isCurrency: true }
        ];

        var tbody = document.getElementById('monthly-plan-tbody');
        tbody.innerHTML = rows.map(function(r) {
          var pct = r.target > 0 ? Math.round((r.actual / r.target) * 100) : (r.actual > 0 ? 100 : 0);
          var gap = r.target - r.actual;
          var pctClass = pct >= 90 ? 'text-emerald-600' : (pct >= 60 ? 'text-amber-600' : 'text-rose-600');
          var fmt = function(n) { return r.isCurrency ? ('₹' + Number(n).toLocaleString('en-IN')) : Number(n).toLocaleString('en-IN'); };
          return '<tr class="border-t border-slate-100">' +
            '<td class="py-2 pr-4 font-semibold text-slate-700">' + escapeHtml(r.label) + '</td>' +
            '<td class="py-2 pr-4 text-slate-600">' + fmt(r.target) + '</td>' +
            '<td class="py-2 pr-4 text-slate-900 font-bold">' + fmt(r.actual) + '</td>' +
            '<td class="py-2 pr-4 font-bold ' + pctClass + '">' + pct + '%</td>' +
            '<td class="py-2 pr-4 ' + (gap > 0 ? 'text-rose-600' : 'text-emerald-600') + '">' + (gap > 0 ? fmt(gap) + ' short' : 'Met') + '</td>' +
            '</tr>';
        }).join('');
      }
      window.renderMonthlyPlanSection = renderMonthlyPlanSection;

      function openMonthlyPlanModal() {
        var select = document.getElementById('plan-month-select');
        var yearMonth = (select && select.value) || _currentYearMonth();
        var empId = viewingEmpId;
        if (!empId) return;

        var plan = window.RevOpsStore.getOrCreateMonthlyPlan(empId, yearMonth);
        document.getElementById('monthly-plan-modal-title').innerText = _yearMonthLabel(yearMonth) + "'s Plan";
        document.getElementById('inp-plan-visits').value = plan.planVisits || 0;
        document.getElementById('inp-plan-enquiries').value = plan.planEnquiries || 0;
        document.getElementById('inp-plan-quotations').value = plan.planQuotations || 0;
        document.getElementById('inp-plan-orders').value = plan.planOrders || 0;
        document.getElementById('inp-plan-value').value = plan.planValue || 0;
        document.getElementById('inp-plan-actual-visits').value = plan.actualVisits || 0;

        var breakdown = document.getElementById('plan-value-breakdown');
        if (plan.isNew && (plan.carriedFromPrevMonth > 0 || plan.originalPlanValue > 0)) {
          breakdown.innerText = 'Base target: ₹' + Number(plan.originalPlanValue || 0).toLocaleString('en-IN') +
            (plan.carriedFromPrevMonth > 0 ? ' + Carried from last month (unachieved): ₹' + Number(plan.carriedFromPrevMonth).toLocaleString('en-IN') : '');
        } else {
          breakdown.innerText = '';
        }

        document.getElementById('monthly-plan-modal').classList.remove('hidden');
      }
      window.openMonthlyPlanModal = openMonthlyPlanModal;

      function closeMonthlyPlanModal() {
        document.getElementById('monthly-plan-modal').classList.add('hidden');
      }
      window.closeMonthlyPlanModal = closeMonthlyPlanModal;

      function handleSaveMonthlyPlan(e) {
        e.preventDefault();
        var select = document.getElementById('plan-month-select');
        var yearMonth = (select && select.value) || _currentYearMonth();
        var empId = viewingEmpId;
        if (!empId) return;

        var existingPlan = window.RevOpsStore.getOrCreateMonthlyPlan(empId, yearMonth);
        var record = {
          employeeId: empId,
          month: yearMonth,
          financialYear: existingPlan.financialYear,
          planVisits: Number(document.getElementById('inp-plan-visits').value) || 0,
          planEnquiries: Number(document.getElementById('inp-plan-enquiries').value) || 0,
          planQuotations: Number(document.getElementById('inp-plan-quotations').value) || 0,
          planOrders: Number(document.getElementById('inp-plan-orders').value) || 0,
          planValue: Number(document.getElementById('inp-plan-value').value) || 0,
          originalPlanValue: existingPlan.originalPlanValue || 0,
          carriedFromPrevMonth: existingPlan.carriedFromPrevMonth || 0,
          actualVisits: Number(document.getElementById('inp-plan-actual-visits').value) || 0
        };
        window.RevOpsStore.saveMonthlyPlan(record);

        if (window.RevOpsStore.logAudit) {
          window.RevOpsStore.logAudit('MonthlyPlans', empId + '_' + yearMonth, existingPlan.isNew ? 'CREATE' : 'UPDATE', 'Monthly plan saved for ' + _yearMonthLabel(yearMonth), existingPlan.isNew ? null : existingPlan, record);
        }

        closeMonthlyPlanModal();
        renderMonthlyPlanSection();
      }
      window.handleSaveMonthlyPlan = handleSaveMonthlyPlan;
