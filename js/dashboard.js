// Global Chart Instances
      var chartTimeline = null;
      var chartVerticalDonut = null;
      var chartPipelineFunnel = null;
      var chartTeamContribution = null;
      var chartCommitmentsStatus = null;
      var chartProductivitySnapshot = null;
      var chartOpportunitySnapshot = null;

      // Active Preset Tracking
      var currentPreset = 'Full';
      var customStartDate = null;
      var customEndDate = null;

      // Classifies a record's Vertical Classification value (Projects /
      // Onboard / Crane / Service and Parts - Master Data's
      // verticalClassificationMaster, same list Sales Leads uses) down
      // into the 3-way AOP revenue-line bucket this dashboard reports
      // against (Sales / Service/Parts / Projects). Onboard and Crane are
      // both equipment-sale product lines, same as Projects conceptually,
      // but AOP tracks them together under "Sales" rather than as their
      // own revenue lines - matches how aop-targets.js already buckets
      // won orders. Checking "Service"/"Parts" before "Project" matters:
      // it's what correctly catches "Service and Parts" and the legacy
      // "Spare/Service" wording without a Projects-vs-Service ordering bug.
      function classifyVerticalForAopBucket(raw) {
        var v = raw || 'Sales';
        if (v.indexOf('Service') !== -1 || v.indexOf('Parts') !== -1) return 'Service/Parts';
        if (v.indexOf('Project') !== -1) return 'Projects';
        return 'Sales';
      }

      // Currency Formatting Helper
      if (typeof formatINR === 'undefined') {
        window.formatINR = function(val) {
          var num = Number(val) || 0;
          if (Math.abs(num) >= 10000000) {
            return '₹' + (num / 10000000).toFixed(2) + ' Cr';
          } else if (Math.abs(num) >= 100000) {
            return '₹' + (num / 100000).toFixed(2) + ' L';
          }
          return '₹' + num.toLocaleString('en-IN');
        };
      }

      function initDashboardPage() {
        if (window.RevOpsStore && window.RevOpsStore.initSeedData) {
          window.RevOpsStore.initSeedData();
        }
        if (typeof checkAuth === 'function' && checkAuth(['super_admin', 'admin', 'manager', 'staff'])) {
          // The very first renderDashboardData() call below always runs
          // before any of the Firestore real-time listeners checkAuth just
          // started have delivered their first real snapshot (that takes at
          // least one network round trip) - so it can only draw from
          // whatever was already cached on this device. Registering this
          // means the dashboard automatically redraws itself with the real
          // numbers the moment live data actually arrives, instead of
          // staying stuck on a stale (or empty, on a device that never
          // successfully cached anything before) snapshot until some
          // unrelated user action happens to trigger a redraw.
          window.RevOpsStore.onAnySync = renderDashboardData;
          populateEmployeeDropdown();
          populateCompanyDropdown();
          renderDashboardData();
          renderLiveActivityStream();
        }
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initDashboardPage);
      } else {
        initDashboardPage();
      }

      function populateEmployeeDropdown() {
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var sel = document.getElementById('dash-employee-select');
        if (!sel) return;

        sel.innerHTML = '<option value="All">All Team Members</option>';
        employees.forEach(function(emp) {
          if (emp.employeeId === 'E-001') return; // Exclude MD E-001
          var opt = document.createElement('option');
          opt.value = emp.employeeId;
          opt.innerText = emp.fullName + " (" + emp.employeeId + " - " + emp.vertical + ")";
          sel.appendChild(opt);
        });
      }

      // Populates Measure DI / Aditya options and restores whatever was
      // last selected (here or on another filtered page - this choice is
      // shared across pages, not just remembered locally).
      function populateCompanyDropdown() {
        var sel = document.getElementById('dash-company-select');
        if (!sel) return;
        var companies = (window.RevOpsStore.getCollection('companyMaster') || []).filter(function(c) { return c.isActive !== false; });
        sel.innerHTML = '<option value="All">All Companies</option>' + companies.map(function(c) {
          return '<option value="' + c.id + '">' + c.name + '</option>';
        }).join('');
        var saved = window.RevOpsStore.getSelectedCompany();
        if (saved && (saved === 'All' || companies.some(function(c) { return c.id === saved; }))) {
          sel.value = saved;
        }
      }

      function applyPreset(presetKey) {
        currentPreset = presetKey;
        // Highlight active preset button
        var buttons = document.querySelectorAll('.preset-btn');
        buttons.forEach(function(btn) {
          btn.classList.remove('active', 'bg-indigo-600', 'text-white');
          btn.classList.add('bg-slate-800', 'text-slate-300');
        });

        var activeBtn = document.getElementById('btn-preset-' + presetKey);
        if (activeBtn) {
          activeBtn.classList.add('active', 'bg-indigo-600', 'text-white');
          activeBtn.classList.remove('bg-slate-800', 'text-slate-300');
        }

        // Reset custom date inputs
        document.getElementById('dash-start-date').value = "";
        document.getElementById('dash-end-date').value = "";
        customStartDate = null;
        customEndDate = null;

        renderDashboardData();
      }

      function onCustomDateChange() {
        var sVal = document.getElementById('dash-start-date').value;
        var eVal = document.getElementById('dash-end-date').value;

        if (sVal || eVal) {
          currentPreset = 'Custom';
          var buttons = document.querySelectorAll('.preset-btn');
          buttons.forEach(function(btn) {
            btn.classList.remove('active', 'bg-indigo-600', 'text-white');
            btn.classList.add('bg-slate-800', 'text-slate-300');
          });
          customStartDate = sVal ? new Date(sVal) : null;
          customEndDate = eVal ? new Date(eVal + 'T23:59:59') : null;
          renderDashboardData();
        }
      }

      function onFilterChange() {
        renderDashboardData();
      }

      function toggleDashboardMobileFilters() {
        var panel = document.getElementById('dashboard-filter-panel');
        var icon = document.getElementById('filter-toggle-icon');
        if (!panel) return;
        if (panel.classList.contains('hidden')) {
          panel.classList.remove('hidden');
          if (icon) icon.classList.add('rotate-180');
        } else {
          panel.classList.add('hidden');
          if (icon) icon.classList.remove('rotate-180');
        }
      }

      function resetAllDashboardFilters() {
        // DEMO BRANCH: resets back to FY 2025-26 (this demo's own data
        // year), not main's real "current FY" default - never merge this
        // one line back into main.
        document.getElementById('dash-fy-select').value = '2025-26';
        document.getElementById('dash-vertical-select').value = 'All';
        document.getElementById('dash-employee-select').value = 'All';
        var companySel = document.getElementById('dash-company-select');
        if (companySel) companySel.value = 'All';
        window.RevOpsStore.setSelectedCompany('All');
        document.getElementById('dash-start-date').value = "";
        document.getElementById('dash-end-date').value = "";
        customStartDate = null;
        customEndDate = null;
        applyPreset('Full');
      }

      // Helper Date Parser
      function parseAppDate(dateStr) {
        if (!dateStr || typeof dateStr !== 'string') return null;
        if (dateStr.indexOf('/') !== -1) {
          var parts = dateStr.split('/');
          if (parts.length >= 3) {
            var day = parseInt(parts[0], 10);
            var month = parseInt(parts[1], 10) - 1;
            var year = parseInt(parts[2], 10);
            if (year < 100) year += 2000;
            return new Date(year, month, day);
          }
        } else if (dateStr.indexOf('-') !== -1) {
          var parts = dateStr.split('T')[0].split('-');
          if (parts.length >= 3) {
            var year = parseInt(parts[0], 10);
            var month = parseInt(parts[1], 10) - 1;
            var day = parseInt(parts[2], 10);
            return new Date(year, month, day);
          }
        }
        var d = new Date(dateStr);
        return isNaN(d.getTime()) ? null : d;
      }

      // Get Start & End Dates for Selected Preset in Financial Year
      function getPeriodRange(fy, preset) {
        // Start year read from the FY itself ("2027-28" -> 2027), so new
        // financial years work without a code change (was typed-in per FY).
        var startYear = /^\d{4}-\d{2}$/.test(fy || '') ? parseInt(fy.slice(0, 4), 10) : 2025;
        if (fy === 'All') startYear = 2024; // Base

        if (preset === 'Custom') {
          var ratio = 1.0;
          if (customStartDate && customEndDate) {
            var diffMs = customEndDate.getTime() - customStartDate.getTime();
            var diffDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)));
            ratio = Math.min(1.0, Math.max(0.01, diffDays / 365.0));
          }
          return {
            current: { start: customStartDate, end: customEndDate },
            previous: null,
            ratio: ratio,
            label: 'Custom Range',
            shortLabel: 'Custom',
            prevLabel: 'Previous Period'
          };
        }

        if (preset === 'WTD') {
          var now = new Date();
          var day = now.getDay();
          var diffToMon = now.getDate() - day + (day === 0 ? -6 : 1);
          var mon = new Date(now.setDate(diffToMon));
          mon.setHours(0,0,0,0);
          var today = new Date();

          var prevMon = new Date(mon);
          prevMon.setDate(prevMon.getDate() - 7);
          var prevSun = new Date(mon);
          prevSun.setDate(prevSun.getDate() - 1);

          return {
            current: { start: mon, end: today },
            previous: { start: prevMon, end: prevSun },
            ratio: 7 / 365.0,
            label: 'Week To Date (WTD)',
            shortLabel: 'WTD',
            prevLabel: 'Previous Week'
          };
        }

        if (preset === 'MTD') {
          var now = new Date();
          var startM = new Date(now.getFullYear(), now.getMonth(), 1);
          var today = new Date();

          var prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
          var prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);

          return {
            current: { start: startM, end: today },
            previous: { start: prevMonthStart, end: prevMonthEnd },
            ratio: 1 / 12.0,
            label: 'Month To Date (MTD)',
            shortLabel: 'MTD',
            prevLabel: 'Previous Month'
          };
        }

        if (preset === 'QTD') {
          var now = new Date();
          var m = now.getMonth();
          var qStartMonth = Math.floor(m / 3) * 3;
          var startQ = new Date(now.getFullYear(), qStartMonth, 1);
          var today = new Date();

          var prevQStart = new Date(now.getFullYear(), qStartMonth - 3, 1);
          var prevQEnd = new Date(now.getFullYear(), qStartMonth, 0);

          return {
            current: { start: startQ, end: today },
            previous: { start: prevQStart, end: prevQEnd },
            ratio: 0.25,
            label: 'Quarter To Date (QTD)',
            shortLabel: 'QTD',
            prevLabel: 'Previous Quarter'
          };
        }

        if (preset === 'Q1') {
          return {
            current: { start: new Date(startYear, 3, 1), end: new Date(startYear, 5, 30, 23, 59, 59) },
            previous: { start: new Date(startYear - 1, 0, 1), end: new Date(startYear, 2, 31, 23, 59, 59) },
            ratio: 0.25,
            label: 'Q1 (Apr-Jun ' + startYear + ')',
            shortLabel: 'Q1',
            prevLabel: 'Q4 (Jan-Mar ' + startYear + ')'
          };
        }

        if (preset === 'Q2') {
          return {
            current: { start: new Date(startYear, 6, 1), end: new Date(startYear, 8, 30, 23, 59, 59) },
            previous: { start: new Date(startYear, 3, 1), end: new Date(startYear, 5, 30, 23, 59, 59) },
            ratio: 0.25,
            label: 'Q2 (Jul-Sep ' + startYear + ')',
            shortLabel: 'Q2',
            prevLabel: 'Q1 (Apr-Jun ' + startYear + ')'
          };
        }

        if (preset === 'Q3') {
          return {
            current: { start: new Date(startYear, 9, 1), end: new Date(startYear, 11, 31, 23, 59, 59) },
            previous: { start: new Date(startYear, 6, 1), end: new Date(startYear, 8, 30, 23, 59, 59) },
            ratio: 0.25,
            label: 'Q3 (Oct-Dec ' + startYear + ')',
            shortLabel: 'Q3',
            prevLabel: 'Q2 (Jul-Sep ' + startYear + ')'
          };
        }

        if (preset === 'Q4') {
          return {
            current: { start: new Date(startYear + 1, 0, 1), end: new Date(startYear + 1, 2, 31, 23, 59, 59) },
            previous: { start: new Date(startYear, 9, 1), end: new Date(startYear, 11, 31, 23, 59, 59) },
            ratio: 0.25,
            label: 'Q4 (Jan-Mar ' + (startYear + 1) + ')',
            shortLabel: 'Q4',
            prevLabel: 'Q3 (Oct-Dec ' + startYear + ')'
          };
        }

        if (preset === 'H1') {
          return {
            current: { start: new Date(startYear, 3, 1), end: new Date(startYear, 8, 30, 23, 59, 59) },
            previous: { start: new Date(startYear - 1, 9, 1), end: new Date(startYear, 2, 31, 23, 59, 59) },
            ratio: 0.5,
            label: 'H1 (Apr-Sep ' + startYear + ')',
            shortLabel: 'H1',
            prevLabel: 'H2 Previous'
          };
        }

        if (preset === 'H2') {
          return {
            current: { start: new Date(startYear, 9, 1), end: new Date(startYear + 1, 2, 31, 23, 59, 59) },
            previous: { start: new Date(startYear, 3, 1), end: new Date(startYear, 8, 30, 23, 59, 59) },
            ratio: 0.5,
            label: 'H2 (Oct-Mar ' + (startYear + 1) + ')',
            shortLabel: 'H2',
            prevLabel: 'H1 (Apr-Sep ' + startYear + ')'
          };
        }

        // Full Year
        if (fy === 'All') {
          return {
            current: { start: new Date(2024, 3, 1), end: new Date(2027, 2, 31, 23, 59, 59) },
            previous: null,
            ratio: 1.0,
            label: 'All Time (2024-2027)',
            shortLabel: 'All Time',
            prevLabel: 'Previous Period'
          };
        }

        return {
          current: { start: new Date(startYear, 3, 1), end: new Date(startYear + 1, 2, 31, 23, 59, 59) },
          previous: { start: new Date(startYear - 1, 3, 1), end: new Date(startYear, 2, 31, 23, 59, 59) },
          ratio: 1.0,
          label: 'Full Year (' + fy + ')',
          shortLabel: 'Full Year',
          prevLabel: 'FY ' + (startYear - 1) + '-' + (startYear % 100)
        };
      }

      function renderDashboardData() {
        if (typeof Chart === 'undefined') {
          console.warn("Chart.js loading from CDN... Retrying render in 200ms...");
          setTimeout(renderDashboardData, 200);
          return;
        }

        var employees = window.RevOpsStore.getCollection('employees') || [];
        // Revenue = normal Orders + AMC Orders (owner decision 2026-12-11).
        var rawOrders = window.RevOpsStore.getRevenueOrders();
        var rawLeads = window.RevOpsStore.getCollection('leads') || [];
        var aopTargets = window.RevOpsStore.getCollection('aopTargets') || [];

        if ((window.RevOpsStore.getCollection('orders') || []).length === 0 && window.RevOpsStore && window.RevOpsStore.initSeedData) {
          window.RevOpsStore.initSeedData();
          employees = window.RevOpsStore.getCollection('employees') || [];
          rawOrders = window.RevOpsStore.getRevenueOrders();
          rawLeads = window.RevOpsStore.getCollection('leads') || [];
          aopTargets = window.RevOpsStore.getCollection('aopTargets') || [];
        }

        // Active Dropdown Filters
        var selectedFy = document.getElementById('dash-fy-select').value;
        var selectedVertical = document.getElementById('dash-vertical-select').value;
        var selectedEmpId = document.getElementById('dash-employee-select').value;
        var companySel = document.getElementById('dash-company-select');
        var selectedCompany = companySel ? companySel.value : 'All';
        window.RevOpsStore.setSelectedCompany(selectedCompany);

        // Company filter (Measure DI / Aditya) - Orders/Leads carry their
        // own companyId directly; employees (and anything keyed off an
        // employeeId, like AOP targets) are scoped via the employee's own
        // Company field on the Employees page instead.
        employees = window.RevOpsStore.filterRecordsByCompany(employees, selectedCompany);
        rawOrders = window.RevOpsStore.filterRecordsByCompany(rawOrders, selectedCompany);
        rawLeads = window.RevOpsStore.filterRecordsByCompany(rawLeads, selectedCompany);

        // Active Period Range
        var periodInfo = getPeriodRange(selectedFy, currentPreset);
        var currStart = periodInfo.current ? periodInfo.current.start : null;
        var currEnd = periodInfo.current ? periodInfo.current.end : null;

        var prevStart = periodInfo.previous ? periodInfo.previous.start : null;
        var prevEnd = periodInfo.previous ? periodInfo.previous.end : null;

        // Update Summary Filter Text Bar
        var empText = selectedEmpId === 'All' ? 'All Employees' : (employees.find(e => e.employeeId === selectedEmpId)?.fullName || selectedEmpId);
        var vertText = selectedVertical === 'All' ? 'All Verticals' : selectedVertical;
        document.getElementById('summary-filter-text').innerText = selectedFy + ' • ' + vertText + ' • ' + empText + ' • ' + periodInfo.label;
        document.getElementById('comparison-benchmark-label').innerText = periodInfo.prevLabel ? ('Benchmark vs ' + periodInfo.prevLabel) : 'Full Cumulative View';

        // Filter Orders for Current Period
        function filterOrdersList(ordList, rangeStart, rangeEnd) {
          return ordList.filter(function(ord) {
            // Period filter: the period's own date range decides. (Until
            // 2026-12-11 the FY filter was ALSO applied, which threw away
            // every order of the comparison period whenever it fell in the
            // previous FY - Full Year, Q1, H1, April MTD - so the trend
            // badge always said "New" instead of a real comparison.) An
            // order with no readable date still falls back to the FY check.
            var d = parseAppDate(window.RevOpsStore.getOrderDate(ord));
            if ((rangeStart || rangeEnd) && d) {
              if (rangeStart && d < rangeStart) return false;
              if (rangeEnd && d > rangeEnd) return false;
            } else if (selectedFy !== 'All') {
              var ordFy = typeof getFinancialYear === 'function' ? getFinancialYear(window.RevOpsStore.getOrderDate(ord), ord.invoiceNumber) : '2025-26';
              if (ordFy !== selectedFy) return false;
            }

            // Vertical Filter
            if (selectedVertical !== 'All') {
              var normV = classifyVerticalForAopBucket(ord.vertical);
              if (normV !== selectedVertical) return false;
            }

            // Employee Filter
            if (selectedEmpId !== 'All') {
              var contribs = window.RevOpsStore.getOrderContributions(ord);
              var isContrib = contribs.some(c => c.employeeId === selectedEmpId);
              if (!isContrib) return false;
            }

            return true;
          });
        }

        var currentOrders = filterOrdersList(rawOrders, currStart, currEnd);
        var previousOrders = prevStart ? filterOrdersList(rawOrders, prevStart, prevEnd) : [];

        // Compute Revenue for Period
        function computeRevenueData(ordersList) {
          var tot = 0;
          var vertMap = { "Sales": 0, "Service/Parts": 0, "Projects": 0 };
          var empMap = {};
          employees.forEach(e => empMap[e.employeeId] = 0);

          ordersList.forEach(function(ord) {
            if (window.RevOpsStore.isOrderWon(ord)) {
              var val = Number(ord.orderValue) || 0;
              tot += val;

              // Vertical
              var vName = classifyVerticalForAopBucket(ord.vertical);
              vertMap[vName] = (vertMap[vName] || 0) + val;

              // Employee Share — split exactly per the Sales Contribution
              // Split % recorded on the order (falls back to 100% to the
              // sole owner for legacy demo orders with no split).
              window.RevOpsStore.getOrderContributions(ord).forEach(function(c) {
                empMap[c.employeeId] = (empMap[c.employeeId] || 0) + c.amount;
              });
            }
          });

          return { total: tot, verticals: vertMap, employees: empMap, count: ordersList.filter(o => window.RevOpsStore.isOrderWon(o)).length };
        }

        var currRev = computeRevenueData(currentOrders);
        var prevRev = computeRevenueData(previousOrders);

        // Compute Targets for Selected FY + Company - read from the saved
        // AOP targets (AOP Configuration page), split per company when a
        // single company is selected. (Until 2026-12-10 this used its own
        // hard-coded numbers and ignored saved targets.) A company whose
        // share hasn't been set yet gets null = "Not set" on the cards.
        var aopT = window.RevOpsStore.getAopTargets(selectedFy, selectedCompany);
        var periodRatio = periodInfo.ratio || 1.0;
        var scaleTarget = function(v) { return aopT.splitSet ? Math.round((Number(v) || 0) * periodRatio) : null; };

        var periodCompanyTarget = scaleTarget(aopT.company);
        var periodSalesTarget = scaleTarget(aopT.verticals['Sales']);
        var periodServiceTarget = scaleTarget(aopT.verticals['Service/Parts']);
        var periodProjectsTarget = scaleTarget(aopT.verticals['Projects']);

        // Render KPI Scorecards
        renderKpiScorecards(currRev, prevRev, periodCompanyTarget, periodSalesTarget, periodServiceTarget, periodProjectsTarget, periodInfo);

        // Leads, Follow-ups, Service Tickets and Service & Spares split
        // (2026-12-11). Counted by the same RevOpsStore helpers the ₹100 Cr
        // Roadmap dashboard uses, so the two pages always agree.
        // ONE period rule for every lead count on this page (2026-12-25:
        // "Number of Leads" said 206 while the Sales Funnel said 448 - the
        // funnel's FY check put every lead with a blank/unreadable created
        // date into the current FY). Dates are read by
        // RevOpsStore.getLeadDateKey; a lead with no date is never placed
        // in a period (listed as "no created date" under the funnel).
        var leadPeriodTest = function(rangeStart, rangeEnd) {
          return function(dateStr) {
            if (rangeStart || rangeEnd) {
              var d = parseAppDate(dateStr);
              if (!d) return false;
              if (rangeStart && d < rangeStart) return false;
              if (rangeEnd && d > rangeEnd) return false;
              return true;
            }
            if (selectedFy !== 'All') return typeof getFinancialYear === 'function' && getFinancialYear(dateStr) === selectedFy;
            return true;
          };
        };
        try {
          var makeInPeriod = function(rangeStart, rangeEnd) {
            return function(dateStr) {
              if (rangeStart || rangeEnd) {
                var d = parseAppDate(dateStr);
                if (!d) return false;
                if (rangeStart && d < rangeStart) return false;
                if (rangeEnd && d > rangeEnd) return false;
                return true;
              }
              if (selectedFy !== 'All') return typeof getFinancialYear === 'function' && getFinancialYear(dateStr) === selectedFy;
              return true;
            };
          };
          var scopedLeads = rawLeads.filter(function(l) {
            if (selectedVertical !== 'All' && classifyVerticalForAopBucket(l.vertical) !== selectedVertical) return false;
            if (selectedEmpId !== 'All' && l.employeeId !== selectedEmpId) return false;
            return true;
          });
          var allQuotes = window.RevOpsStore.getCollection('quotations') || [];
          var tickets = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('serviceTickets') || [], selectedCompany);
          var hasPrev = !!(prevStart || prevEnd);
          renderExtraScorecards({
            leads: window.RevOpsStore.getLeadScorecardMetrics(scopedLeads, allQuotes, makeInPeriod(currStart, currEnd)),
            prevLeads: hasPrev ? window.RevOpsStore.getLeadScorecardMetrics(scopedLeads, allQuotes, makeInPeriod(prevStart, prevEnd)) : null,
            tickets: window.RevOpsStore.getServiceTicketScorecardMetrics(tickets, makeInPeriod(currStart, currEnd)),
            prevTickets: hasPrev ? window.RevOpsStore.getServiceTicketScorecardMetrics(tickets, makeInPeriod(prevStart, prevEnd)) : null,
            split: window.RevOpsStore.getServiceRevenueSplit(currentOrders),
            prevSplit: hasPrev ? window.RevOpsStore.getServiceRevenueSplit(previousOrders) : null
          }, periodInfo);
        } catch (eX) { console.error("Extra scorecards error:", eX); }
        renderHrSnapshot(employees, periodInfo);

        // Render Vertical Progress Bars
        renderVerticalProgress(currRev.verticals, periodSalesTarget, periodServiceTarget, periodProjectsTarget, periodInfo);

        // Filter Leads for Pipeline Stage Chart (strictly scoped to selected reporting period date range)
        var inCurrentLeadPeriod = leadPeriodTest(currStart, currEnd);
        var periodIsLimited = !!(currStart || currEnd || selectedFy !== 'All');
        var undatedLeads = [];
        var filteredLeads = rawLeads.filter(function(l) {
          if (selectedVertical !== 'All') {
            if (classifyVerticalForAopBucket(l.vertical) !== selectedVertical) return false;
          }
          if (selectedEmpId !== 'All' && l.employeeId !== selectedEmpId) return false;
          var leadKey = window.RevOpsStore.getLeadDateKey(l);
          if (!leadKey) {
            if (periodIsLimited) { undatedLeads.push(l); return false; }
            return true;
          }
          return inCurrentLeadPeriod(leadKey);
        });
        window.dashUndatedLeads = undatedLeads;

        // Render Pending Follow-ups Today Widget
        renderPendingFollowups(filteredLeads);

        // Render Leaderboard Rows
        window.currentLeaderboardEmps = employees;
        window.currentAchievedMap = currRev.employees;
        window.currentPeriodRatio = periodRatio;
        window.currentPeriodInfo = periodInfo;
        renderLeaderboardRows(employees, currRev.employees, selectedFy, periodRatio, periodInfo);

        // RENDER CHARTS (Safely isolated)
        try { renderTimelineChart(rawOrders, selectedFy, selectedVertical, selectedEmpId, periodCompanyTarget, periodInfo); } catch(e1) { console.error("Timeline chart error:", e1); }
        try { renderVerticalDonutChart(currRev.verticals); } catch(e2) { console.error("Vertical donut chart error:", e2); }
        try { renderSalesFunnel(filteredLeads, periodInfo); } catch(e3) { console.error("Sales funnel error:", e3); }
        try { renderTeamContributionChart(employees, currRev.employees, selectedFy, periodRatio, periodInfo); } catch(e5) { console.error("Team contribution chart error:", e5); }
        try { renderPmsSnapshotWidgets(employees); } catch(e6) { console.error("PMS snapshot widgets error:", e6); }
      }

      // PMS SNAPSHOT (24-Nov K-30 review): Commitments, Productivity and
      // Service/Spares Opportunity, surfaced right on the Executive
      // Dashboard instead of only on their own dedicated pages - pure
      // aggregation of numbers already computed correctly elsewhere
      // (isCommitmentOverdue, getProductivityForMonth,
      // getServiceSparesOpportunities), nothing new invented here.
      function renderPmsSnapshotWidgets(employees) {
        // 1. Commitments Status (as of today, company-wide).
        var commitments = window.RevOpsStore.filterRecordsByEmployeeCompany(
          window.RevOpsStore.getCollection('commitments') || [], window.RevOpsStore.getSelectedCompany(), 'employeeId'
        );
        var todayISO = typeof getLocalTodayISO === 'function' ? getLocalTodayISO() : new Date().toISOString().slice(0, 10);
        var completedCount = 0, overdueCount = 0, openCount = 0;
        commitments.forEach(function(c) {
          if (c.status === 'Completed') { completedCount++; }
          else if (window.RevOpsStore.isCommitmentOverdue(c, todayISO)) { overdueCount++; }
          else { openCount++; }
        });
        var commitTotal = completedCount + overdueCount + openCount;

        var commitLegend = document.getElementById('commitments-status-legend');
        if (commitLegend) {
          if (commitTotal > 0) {
            commitLegend.innerHTML = `
              <div><span class="font-bold text-emerald-600 block">${completedCount}</span>Completed</div>
              <div><span class="font-bold text-amber-600 block">${openCount}</span>Open</div>
              <div><span class="font-bold text-rose-600 block">${overdueCount}</span>Overdue</div>
            `;
          } else {
            commitLegend.innerHTML = `<div class="col-span-3 text-slate-400">No commitments logged yet</div>`;
          }
        }

        var commitCtxEl = document.getElementById('commitmentsStatusChart');
        if (commitCtxEl) {
          var commitCtx = commitCtxEl.getContext('2d');
          if (chartCommitmentsStatus) chartCommitmentsStatus.destroy();
          chartCommitmentsStatus = new Chart(commitCtx, {
            type: 'doughnut',
            data: {
              labels: ['Completed', 'Open', 'Overdue'],
              datasets: [{
                data: [completedCount, openCount, overdueCount],
                backgroundColor: ['#059669', '#d97706', '#e11d48'],
                borderWidth: 2,
                borderColor: '#ffffff'
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              cutout: '68%'
            }
          });
        }

        // 2. Productivity Snapshot (team average, this month) - same
        // getProductivityForMonth the Productivity Dashboard itself uses.
        var attendance = window.RevOpsStore.getCollection('attendance') || [];
        var dwmActivities = window.RevOpsStore.getCollection('dwmActivities') || [];
        var now = new Date();
        var yearMonth = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
        var activeEmps = (employees || []).filter(function(e) { return e.employeeId !== 'E-001'; });
        var scorePcts = [], dwmPcts = [];
        activeEmps.forEach(function(emp) {
          var prod = window.RevOpsStore.getProductivityForMonth(emp.employeeId, yearMonth, attendance, dwmActivities);
          if (prod.daysScored > 0) scorePcts.push(prod.avgScore);
          dwmPcts.push(prod.dwmPct);
        });
        function avgOf(arr) { return arr.length > 0 ? Math.round(arr.reduce(function(s, v) { return s + v; }, 0) / arr.length) : 0; }
        var avgScore = avgOf(scorePcts);
        var avgDwm = avgOf(dwmPcts);

        var prodCtxEl = document.getElementById('productivitySnapshotChart');
        if (prodCtxEl) {
          var prodCtx = prodCtxEl.getContext('2d');
          if (chartProductivitySnapshot) chartProductivitySnapshot.destroy();
          chartProductivitySnapshot = new Chart(prodCtx, {
            type: 'bar',
            data: {
              labels: ['Daily Productivity Score', 'DWM Compliance'],
              datasets: [{
                data: [avgScore, avgDwm],
                backgroundColor: ['#4f46e5', '#059669'],
                borderRadius: 6,
                maxBarThickness: 36
              }]
            },
            options: {
              indexAxis: 'y',
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: function(ctx) { return ctx.raw + '%'; } } }
              },
              scales: {
                x: { min: 0, max: 100, ticks: { callback: function(v) { return v + '%'; } } }
              }
            }
          });
        }

        // 3. Service & Spares Opportunity (as of today, company-wide).
        var opportunities = window.RevOpsStore.getServiceSparesOpportunities();
        var oppCounts = { 'AMC Conversion': 0, 'AMC Renewal Due': 0, 'Repeat Claims': 0 };
        opportunities.forEach(function(o) { if (oppCounts[o.type] !== undefined) oppCounts[o.type]++; });

        var oppCtxEl = document.getElementById('opportunitySnapshotChart');
        if (oppCtxEl) {
          var oppCtx = oppCtxEl.getContext('2d');
          if (chartOpportunitySnapshot) chartOpportunitySnapshot.destroy();
          chartOpportunitySnapshot = new Chart(oppCtx, {
            type: 'bar',
            data: {
              labels: ['AMC Conversion', 'Renewal Due', 'Repeat Claims'],
              datasets: [{
                data: [oppCounts['AMC Conversion'], oppCounts['AMC Renewal Due'], oppCounts['Repeat Claims']],
                backgroundColor: ['#e11d48', '#d97706', '#4f46e5'],
                borderRadius: 6,
                maxBarThickness: 36
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: {
                y: { beginAtZero: true, ticks: { precision: 0 } }
              }
            }
          });
        }
      }

      function calculateTrendBadge(currentVal, prevVal, label) {
        if (!prevVal || prevVal === 0) {
          if (currentVal > 0) return `<span class="inline-flex items-center text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2.5 py-1 rounded-full">▲ New vs ${label}</span>`;
          return `<span class="inline-flex items-center text-xs font-medium text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">-- vs ${label}</span>`;
        }

        var diff = currentVal - prevVal;
        var pct = ((diff / prevVal) * 100).toFixed(1);

        // Green = growth vs the benchmark period, red = decline - the one
        // place on this card that carries a positive/negative judgement,
        // so it needs to read unambiguously at a glance, not just imply it.
        if (diff >= 0) {
          return `<span class="inline-flex items-center text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-300 px-2.5 py-1 rounded-full">▲ +${pct}% vs ${label}</span>`;
        } else {
          return `<span class="inline-flex items-center text-xs font-bold text-rose-700 bg-rose-50 border border-rose-300 px-2.5 py-1 rounded-full">▼ ${pct}% vs ${label}</span>`;
        }
      }

      // null = this company's share of the AOP target isn't set yet.
      function formatAopTarget(v) {
        return (v === null || v === undefined) ? 'Not set' : formatINR(v);
      }

      function renderKpiScorecards(currRev, prevRev, companyTarget, salesTarget, serviceTarget, projectsTarget, periodInfo) {
        var prevLabel = periodInfo.prevLabel || 'Prev';
        var shortLabel = periodInfo.shortLabel || 'Period';

        var compAchPct = companyTarget > 0 ? Math.round((currRev.total / companyTarget) * 100) : 0;
        var salesAchPct = salesTarget > 0 ? Math.round(((currRev.verticals["Sales"] || 0) / salesTarget) * 100) : 0;
        var serviceAchPct = serviceTarget > 0 ? Math.round(((currRev.verticals["Service/Parts"] || 0) / serviceTarget) * 100) : 0;
        var projAchPct = projectsTarget > 0 ? Math.round(((currRev.verticals["Projects"] || 0) / projectsTarget) * 100) : 0;

        var compTrend = calculateTrendBadge(currRev.total, prevRev.total, prevLabel);
        var salesTrend = calculateTrendBadge(currRev.verticals["Sales"] || 0, prevRev.verticals["Sales"] || 0, prevLabel);
        var serviceTrend = calculateTrendBadge(currRev.verticals["Service/Parts"] || 0, prevRev.verticals["Service/Parts"] || 0, prevLabel);
        var projTrend = calculateTrendBadge(currRev.verticals["Projects"] || 0, prevRev.verticals["Projects"] || 0, prevLabel);

        var grid = document.getElementById('kpi-scorecards-grid');
        grid.innerHTML = `
          <!-- Card 1: Total Revenue -->
          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-indigo-600 relative overflow-hidden flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-sm font-bold uppercase tracking-wider text-slate-500">Total Revenue Booked</span>
                ${compTrend}
              </div>
              <div class="text-3xl font-black text-slate-900 tracking-tight">${formatINR(currRev.total)}</div>
              <div class="text-sm text-slate-500 mt-1">Target (${shortLabel}): <span class="font-semibold text-slate-700">${formatAopTarget(companyTarget)}</span></div>
            </div>
            <div class="mt-4">
              <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                <div class="bg-indigo-600 h-2 rounded-full transition-all duration-500" style="width: ${Math.min(100, compAchPct)}%"></div>
              </div>
              <div class="flex justify-between items-center text-xs font-bold text-slate-500 mt-1.5">
                <span>${shortLabel} Achievement</span>
                <span class="text-indigo-600">${compAchPct}%</span>
              </div>
            </div>
          </div>

          <!-- Card 2: Equipment Sales -->
          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-blue-600 relative overflow-hidden flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-sm font-bold uppercase tracking-wider text-slate-500">Equipment Sales</span>
                ${salesTrend}
              </div>
              <div class="text-3xl font-black text-slate-900 tracking-tight">${formatINR(currRev.verticals["Sales"] || 0)}</div>
              <div class="text-sm text-slate-500 mt-1">Target (${shortLabel}): <span class="font-semibold text-slate-700">${formatAopTarget(salesTarget)}</span></div>
            </div>
            <div class="mt-4">
              <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                <div class="bg-blue-600 h-2 rounded-full transition-all duration-500" style="width: ${Math.min(100, salesAchPct)}%"></div>
              </div>
              <div class="flex justify-between items-center text-xs font-bold text-slate-500 mt-1.5">
                <span>${shortLabel} Achievement</span>
                <span class="text-blue-600">${salesAchPct}%</span>
              </div>
            </div>
          </div>

          <!-- Card 3: Service & Spares -->
          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-emerald-600 relative overflow-hidden flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-sm font-bold uppercase tracking-wider text-slate-500">Service & Spares</span>
                ${serviceTrend}
              </div>
              <div class="text-3xl font-black text-slate-900 tracking-tight">${formatINR(currRev.verticals["Service/Parts"] || 0)}</div>
              <div class="text-sm text-slate-500 mt-1">Target (${shortLabel}): <span class="font-semibold text-slate-700">${formatAopTarget(serviceTarget)}</span></div>
            </div>
            <div class="mt-4">
              <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                <div class="bg-emerald-600 h-2 rounded-full transition-all duration-500" style="width: ${Math.min(100, serviceAchPct)}%"></div>
              </div>
              <div class="flex justify-between items-center text-xs font-bold text-slate-500 mt-1.5">
                <span>${shortLabel} Achievement</span>
                <span class="text-emerald-600">${serviceAchPct}%</span>
              </div>
            </div>
          </div>

          <!-- Card 4: Steel Plant Projects -->
          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-purple-600 relative overflow-hidden flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between mb-2">
                <span class="text-sm font-bold uppercase tracking-wider text-slate-500">Steel Plant Projects</span>
                ${projTrend}
              </div>
              <div class="text-3xl font-black text-slate-900 tracking-tight">${formatINR(currRev.verticals["Projects"] || 0)}</div>
              <div class="text-sm text-slate-500 mt-1">Target (${shortLabel}): <span class="font-semibold text-slate-700">${formatAopTarget(projectsTarget)}</span></div>
            </div>
            <div class="mt-4">
              <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                <div class="bg-purple-600 h-2 rounded-full transition-all duration-500" style="width: ${Math.min(100, projAchPct)}%"></div>
              </div>
              <div class="flex justify-between items-center text-xs font-bold text-slate-500 mt-1.5">
                <span>${shortLabel} Achievement</span>
                <span class="text-purple-600">${projAchPct}%</span>
              </div>
            </div>
          </div>
        `;
      }

      // Leads / Follow-ups / Service Tickets / Service & Spares split cards
      // (owner request 2026-12-11). m = the RevOpsStore scorecard metrics.
      function renderExtraScorecards(m, periodInfo) {
        var grid = document.getElementById('kpi-extra-scorecards-grid');
        if (!grid) return;
        var prevLabel = periodInfo.prevLabel || 'Prev';
        var hasPrev = !!m.prevLeads;
        function trend(curr, prev) { return hasPrev ? calculateTrendBadge(curr, prev, prevLabel) : ''; }
        // Lower is better (days to resolve): green when it went down.
        function trendLowerBetter(curr, prev) {
          if (!hasPrev || curr === null || prev === null || prev === 0) return '';
          var diff = curr - prev;
          var good = diff <= 0;
          return '<span class="inline-flex items-center text-xs font-bold ' + (good ? 'text-emerald-700 bg-emerald-50 border-emerald-300' : 'text-rose-700 bg-rose-50 border-rose-300') + ' border px-2.5 py-1 rounded-full">' +
            (diff <= 0 ? '▼ ' : '▲ ') + Math.abs(diff).toFixed(1) + ' days vs ' + escapeHtml(prevLabel) + '</span>';
        }
        function fmt1(v) { return (v === null || v === undefined) ? '—' : (Math.round(v * 10) / 10).toFixed(1); }
        function card(borderClass, title, badge, valueHtml, subHtml) {
          return '<div class="bg-white p-5 rounded-2xl shadow-xs border-4 ' + borderClass + ' flex flex-col justify-between">' +
            '<div><div class="flex items-center justify-between gap-2 mb-2">' +
            '<span class="text-sm font-bold uppercase tracking-wider text-slate-500">' + title + '</span>' + (badge || '') + '</div>' +
            '<div class="text-3xl font-black text-slate-900 tracking-tight">' + valueHtml + '</div>' +
            '<div class="text-sm text-slate-500 mt-1">' + subHtml + '</div></div></div>';
        }

        var L = m.leads, T = m.tickets, S = m.split;
        var pL = m.prevLeads || {}, pT = m.prevTickets || {}, pS = m.prevSplit || {};

        var leadsCard = card('border-sky-600', 'Number of Leads', trend(L.total, pL.total), String(L.total),
          'Open <b class="text-slate-700">' + L.open + '</b> &bull; Won <b class="text-emerald-700">' + L.won + '</b> &bull; Lost <b class="text-rose-700">' + L.lost + '</b>' +
          (L.trashed ? ' &bull; Trashed ' + L.trashed : '') +
          '<br>Win rate: <b class="text-slate-700">' + (L.winRate === null ? '—' : Math.round(L.winRate) + '%') + '</b> <span class="text-xs">(won ÷ (won + lost))</span>');

        var fuCard = card('border-teal-600', 'Avg Follow-ups per Lead', '',
          '<span class="text-emerald-700">' + fmt1(L.avgFollowUpsWon) + '</span> <span class="text-base font-bold text-slate-400">Won</span>' +
          ' &nbsp;<span class="text-rose-700">' + fmt1(L.avgFollowUpsLost) + '</span> <span class="text-base font-bold text-slate-400">Lost</span>',
          'Based on ' + L.wonWithFollowUps + ' of ' + L.won + ' won and ' + L.lostWithFollowUps + ' of ' + L.lost + ' lost leads with logged follow-ups (lead + its quotations).');

        var raisedCard = card('border-orange-600', 'Service Tickets Raised', trend(T.raised, pT.raised), String(T.raised),
          '<b class="text-slate-700">' + T.raisedStillOpen + '</b> of these still open &bull; ' + T.openNow + ' open in total today');

        var daysCard = card('border-amber-600', 'Avg Days to Resolve', trendLowerBetter(T.avgDaysToResolve, pT.avgDaysToResolve === undefined ? null : pT.avgDaysToResolve),
          (T.avgDaysToResolve === null ? '—' : fmt1(T.avgDaysToResolve) + ' <span class="text-base font-bold text-slate-400">days</span>'),
          'Over ' + T.resolvedCount + ' tickets resolved in this period' +
          (T.oldestOpenDays !== null ? '<br>Oldest open ticket: <b class="' + (T.oldestOpenDays > 30 ? 'text-rose-700' : 'text-slate-700') + '">' + T.oldestOpenDays + ' days</b>' : ''));

        var partsCard = card('border-emerald-500', 'Parts Revenue', trend(S.Parts, pS.Parts || 0), formatINR(S.Parts), 'Service & Parts orders marked "Parts"');
        var serviceCard = card('border-emerald-700', 'Service Revenue', trend(S.Service, pS.Service || 0), formatINR(S.Service), 'Service & Parts orders marked "Service"');
        var amcCard = card('border-lime-600', 'AMC Revenue', trend(S.AMC, pS.AMC || 0), formatINR(S.AMC), 'AMC Orders, by contract start date (before GST)');

        var unmarkedNote = S.unmarkedCount > 0
          ? '<div class="sm:col-span-2 lg:col-span-4 text-sm bg-amber-50 border-2 border-amber-300 text-amber-900 rounded-xl px-4 py-2.5">' +
            '<b>' + formatINR(S.Unmarked) + '</b> in ' + S.unmarkedCount + ' Service &amp; Parts order' + (S.unmarkedCount === 1 ? '' : 's') +
            ' not yet marked Parts or Service - counted in Service &amp; Spares above but not in these three cards. Open each order on the Orders page and choose "Parts or Service?".</div>'
          : '';

        grid.innerHTML =
          '<h2 class="sm:col-span-2 lg:col-span-4 text-sm font-bold uppercase tracking-wider text-slate-500">Service &amp; Spares Breakdown</h2>' +
          partsCard + serviceCard + amcCard +
          card('border-slate-400', 'Service &amp; Spares Total', '', formatINR(S.total), 'Parts + Service + AMC' + (S.unmarkedCount > 0 ? ' + not yet marked' : '')) +
          unmarkedNote +
          '<h2 class="sm:col-span-2 lg:col-span-4 text-sm font-bold uppercase tracking-wider text-slate-500 mt-2">Leads &amp; Service Tickets</h2>' +
          leadsCard + fuCard + raisedCard + daysCard;
      }

      // Workforce & DWM Compliance Snapshot - independent of the revenue
      // dashboard's vertical/employee filters (attendance/DWM isn't a
      // sales-vertical concept), always computed across every active
      // employee. Uses the same shared RevOpsStore helpers my-scorecard.js
      // uses, so the % shown here always agrees with what an employee
      // sees on their own scorecard.
      function renderHrSnapshot(employees, periodInfo) {
        var grid = document.getElementById('hr-snapshot-grid');
        if (!grid) return;

        var activeEmployees = (employees || []).filter(function(e) { return e && e.isActive !== false; });
        var activeEmpIds = activeEmployees.map(function(e) { return e.employeeId; });
        var attendance = window.RevOpsStore.getCollection('attendance') || [];
        var dwmActivities = window.RevOpsStore.getCollection('dwmActivities') || [];

        // "As of" reference point for this whole snapshot: real today, if
        // the selected period is still in progress (its own end is in the
        // future), or the period's own end date once it's a completed
        // period - a closed-out FY shows ITS last real day, never an empty
        // "today" that falls outside that year entirely. Without this, a
        // fully reviewed past FY always showed 0% here no matter how much
        // attendance/DWM data it actually has, while revenue achievement
        // (which IS period-scoped) read high - the two told different
        // stories about the exact same team.
        var realToday = new Date();
        var periodEnd = (periodInfo && periodInfo.current && periodInfo.current.end) ? periodInfo.current.end : realToday;
        var asOfDate = periodEnd < realToday ? periodEnd : realToday;
        var isLiveToday = asOfDate.toDateString() === realToday.toDateString();

        function fmtDDMMYYYY(d) {
          return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
        }

        // Sparse historical data may not have a record on the exact
        // calendar day, so the "as of" day for the two daily snapshots is
        // the latest ACTUAL logged date at or before asOfDate, not
        // necessarily asOfDate itself.
        function latestLoggedDateStr(records) {
          var best = null;
          records.forEach(function(r) {
            if (!r.date) return;
            var d = parseDateDDMMYYYY(r.date);
            if (!d || isNaN(d.getTime()) || d > asOfDate) return;
            if (!best || d > best) best = d;
          });
          return best ? fmtDDMMYYYY(best) : null;
        }

        var attDayStr = isLiveToday ? getFormattedToday() : (latestLoggedDateStr(attendance) || fmtDDMMYYYY(asOfDate));
        var dwmDayStr = isLiveToday ? getFormattedToday() : (latestLoggedDateStr(dwmActivities) || fmtDDMMYYYY(asOfDate));
        var dayLabelSuffix = isLiveToday ? '' : (' (' + attDayStr + ')');

        // Attendance as of that day: present (Punched In or Completed) vs total active.
        var presentTodaySet = {};
        attendance.forEach(function(att) {
          if (att.date === attDayStr && (att.status === 'Punched In' || att.status === 'Completed')) {
            presentTodaySet[att.employeeId] = true;
          }
        });
        var presentTodayCount = activeEmpIds.filter(function(id) { return presentTodaySet[id]; }).length;
        var presentTodayPct = activeEmpIds.length > 0 ? Math.round((presentTodayCount / activeEmpIds.length) * 100) : 0;

        // Monthly Attendance % and Monthly DWM Compliance % - shared,
        // false-fallback-free helpers (see store.js), now computed as of
        // the selected period's own end instead of always real "today".
        var attResult = window.RevOpsStore.computeAttendanceCompliance(activeEmpIds, attendance, asOfDate);
        var dwmResult = window.RevOpsStore.computeDwmCompliance(activeEmpIds, dwmActivities, asOfDate);

        // DWM Accomplishment as of that day: of all activities actually
        // ticked into someone's plan that day, how many got updated off Pending.
        var todayTicked = dwmActivities.filter(function(a) {
          return a.date === dwmDayStr && activeEmpIds.indexOf(a.employeeId) !== -1 && a.isTicked !== false;
        });
        var todayUpdated = todayTicked.filter(function(a) { return a.accomplishmentStatus && a.accomplishmentStatus !== 'Pending'; }).length;
        var todayDwmPct = todayTicked.length > 0 ? Math.round((todayUpdated / todayTicked.length) * 100) : 0;

        function pctBadgeClass(pct, colorGood, colorOk) {
          if (pct >= 90) return colorGood;
          if (pct >= 70) return colorOk;
          return 'bg-rose-100 text-rose-800';
        }

        grid.innerHTML = `
          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-sky-600">
            <span class="text-sm font-bold uppercase tracking-wider text-slate-500">${isLiveToday ? "Today's Attendance" : 'Attendance'}${dayLabelSuffix}</span>
            <div class="text-3xl font-black text-slate-900 tracking-tight mt-2">${presentTodayCount} <span class="text-base font-semibold text-slate-400">/ ${activeEmpIds.length}</span></div>
            <div class="mt-3 flex items-center justify-between">
              <div class="w-full bg-slate-100 h-2 rounded-full overflow-hidden mr-3">
                <div class="bg-sky-600 h-2 rounded-full transition-all duration-500" style="width: ${Math.min(100, presentTodayPct)}%"></div>
              </div>
              <span class="px-2 py-0.5 rounded text-xs font-bold ${pctBadgeClass(presentTodayPct, 'bg-emerald-100 text-emerald-800', 'bg-amber-100 text-amber-800')}">${presentTodayPct}%</span>
            </div>
          </div>

          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-indigo-600">
            <span class="text-sm font-bold uppercase tracking-wider text-slate-500">Monthly Attendance %</span>
            <div class="text-3xl font-black text-slate-900 tracking-tight mt-2">${attResult.pct}%</div>
            <div class="text-sm text-slate-500 mt-1">${attResult.avgCompletedDays} / ${attResult.workingDaysElapsed} work days (avg)</div>
          </div>

          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-emerald-600">
            <span class="text-sm font-bold uppercase tracking-wider text-slate-500">Monthly DWM Compliance</span>
            <div class="text-3xl font-black text-slate-900 tracking-tight mt-2">${dwmResult.pct}%</div>
            <div class="text-sm text-slate-500 mt-1">${dwmResult.dwmDaysCount} / ${dwmResult.elapsedDaysThisMonth} days logged</div>
          </div>

          <div class="bg-white p-5 rounded-2xl shadow-xs border-4 border-purple-600">
            <span class="text-sm font-bold uppercase tracking-wider text-slate-500">${isLiveToday ? "Today's DWM Accomplishment" : 'DWM Accomplishment'}${dayLabelSuffix}</span>
            <div class="text-3xl font-black text-slate-900 tracking-tight mt-2">${todayDwmPct}%</div>
            <div class="text-sm text-slate-500 mt-1">${todayUpdated} / ${todayTicked.length} planned activities updated</div>
          </div>
        `;
      }

      function renderVerticalProgress(vMap, salesTarget, serviceTarget, projectsTarget, periodInfo) {
        var salesAch = vMap["Sales"] || 0;
        var serviceAch = vMap["Service/Parts"] || 0;
        var projAch = vMap["Projects"] || 0;

        var salesPct = salesTarget > 0 ? Math.round((salesAch / salesTarget) * 100) : 0;
        var servicePct = serviceTarget > 0 ? Math.round((serviceAch / serviceTarget) * 100) : 0;
        var projPct = projectsTarget > 0 ? Math.round((projAch / projectsTarget) * 100) : 0;

        var html = `
          <div class="space-y-2">
            <div class="flex justify-between text-sm font-semibold text-slate-700">
              <span class="flex items-center space-x-1.5">
                <span class="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
                <span>Equipment Sales Vertical</span>
              </span>
              <span>${formatINR(salesAch)} / ${formatAopTarget(salesTarget)} Target (${salesPct}%)</span>
            </div>
            <div class="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
              <div class="bg-blue-600 h-3 rounded-full transition-all duration-500" style="width: ${Math.min(100, salesPct)}%"></div>
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex justify-between text-sm font-semibold text-slate-700">
              <span class="flex items-center space-x-1.5">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-600"></span>
                <span>Service & Maintenance AMC Vertical</span>
              </span>
              <span>${formatINR(serviceAch)} / ${formatAopTarget(serviceTarget)} Target (${servicePct}%)</span>
            </div>
            <div class="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
              <div class="bg-emerald-600 h-3 rounded-full transition-all duration-500" style="width: ${Math.min(100, servicePct)}%"></div>
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex justify-between text-sm font-semibold text-slate-700">
              <span class="flex items-center space-x-1.5">
                <span class="w-2.5 h-2.5 rounded-full bg-purple-600"></span>
                <span>Steel Plant Turnkey Projects Vertical</span>
              </span>
              <span>${formatINR(projAch)} / ${formatAopTarget(projectsTarget)} Target (${projPct}%)</span>
            </div>
            <div class="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
              <div class="bg-purple-600 h-3 rounded-full transition-all duration-500" style="width: ${Math.min(100, projPct)}%"></div>
            </div>
          </div>
        `;
        document.getElementById('vertical-progress-bars').innerHTML = html;
      }

      function renderPendingFollowups(leads) {
        // Shared with the global follow-up popup (auth-guard.js) and the
        // mandatory-field validation on the Lead form, via
        // RevOpsStore.isLeadFollowUpDue - a lead now only shows here once
        // its own followUpDate has actually arrived (previously any open
        // lead showed unconditionally, regardless of when it was last
        // meant to be chased). A lead with no followUpDate at all (only
        // possible on a record saved before this field existed) still
        // falls back to "due now", so nothing silently drops out of view.
        var todayISO = getLocalTodayISO();
        var pendingLeads = leads.filter(function(l) {
          return window.RevOpsStore.isLeadFollowUpDue(l, todayISO);
        });
        var container = document.getElementById('pending-followups-list');
        if (pendingLeads.length === 0) {
          container.innerHTML = `<div class="p-4 text-center text-xs text-slate-400">No active pending leads matching current filter.</div>`;
          return;
        }

        var html = "";
        pendingLeads.slice(0, 7).forEach(function(l) {
          var val = l.estimatedValue || l.expectedValue || l.dealValue || 0;
          var followUpCount = (l.followUpHistory || []).length;
          html += `
            <div class="p-3 bg-slate-50 hover:bg-slate-100 rounded-xl border-2 border-slate-300 transition-colors flex items-center justify-between">
              <div>
                <div class="font-semibold text-sm text-slate-900">${l.customerName}</div>
                <div class="text-xs text-slate-500">${l.vertical || 'Sales'} &bull; Est: ${formatINR(val)} &bull; ${followUpCount} follow-up${followUpCount === 1 ? '' : 's'} so far</div>
              </div>
              <span class="px-2 py-0.5 rounded text-xs font-bold uppercase bg-amber-100 text-amber-800">${l.status || 'New'}</span>
            </div>
          `;
        });
        container.innerHTML = html;
      }

      function getEmployeeTarget(emp, fy, kraList) {
        var empId = typeof emp === 'object' ? emp.employeeId : emp;
        var empKras = (kraList || []).filter(function(k) {
          if (k.employeeId !== empId) return false;
          var isAmt = (k.kpiType === "Amount" || (k.kraName || "").toLowerCase().indexOf("order") !== -1 || (k.kraName || "").toLowerCase().indexOf("spares") !== -1);
          if (!isAmt) return false;
          if (!k.financialYear) return true;
          return fy === 'All' || k.financialYear === fy;
        });

        if (empKras.length > 0) {
          var tot = 0;
          empKras.forEach(function(k) {
            tot += (Number(k.annualTarget) || Number(k.targetValue) || 0);
          });
          if (tot > 0) return tot;
        }

        var raw = typeof emp === 'object' ? (Number(emp.primaryAopTarget) || 0) : 0;
        if (!raw) return 0;
        if (fy === '2024-25') return Math.round(raw * 0.4);
        if (fy === '2025-26') return Math.round(raw * 0.5);
        if (fy === '2026-27') return Math.round(raw * 0.333333);
        if (fy === 'All') return Math.round(raw * 1.233333);
        return raw;
      }

      // Graphical ranked bar list (not a data table) - each row is an
      // inline horizontal progress bar sized to % achieved, so the whole
      // team's standing reads as a shape at a glance instead of a column
      // of numbers. Sorted by % achieved, highest first - a real
      // leaderboard ranking, not just whatever order employees load in.
      function renderLeaderboardRows(employees, achievedMap, selectedFy, periodRatio, periodInfo) {
        var container = document.getElementById('leaderboard-tbody');
        container.innerHTML = "";
        var kras = window.RevOpsStore.getCollection('kraTargets') || [];

        var shortLabel = (periodInfo && periodInfo.shortLabel) ? periodInfo.shortLabel : 'Period';
        var periodDesc = document.getElementById('leaderboard-period-desc');
        if (periodDesc) {
          periodDesc.innerText = 'Contribution-weighted revenue vs ' + shortLabel + ' target (Excluding MD) • ranked by % achieved';
        }

        var rows = employees.filter(function(emp) { return emp.employeeId !== 'E-001'; }).map(function(emp) {
          var annualTarget = getEmployeeTarget(emp, selectedFy, kras);
          var target = Math.round(annualTarget * (periodRatio || 1.0));
          var achieved = Number(achievedMap[emp.employeeId]) || 0;
          var pct = target > 0 ? Math.round((achieved / target) * 100) : 0;
          return { emp: emp, target: target, achieved: achieved, pct: pct };
        });
        rows.sort(function(a, b) { return b.pct - a.pct; });

        if (rows.length === 0) {
          container.innerHTML = '<div class="py-8 text-center text-slate-400 text-sm">No team members match.</div>';
          return;
        }

        container.innerHTML = rows.map(function(r, idx) {
          var emp = r.emp, pct = r.pct;
          // A role with no revenue target at all (no Amount-type KRA, no
          // primaryAopTarget - e.g. a Technical Head or a production
          // engineer) isn't "failing" a target, it simply doesn't carry
          // one on this widget - a red 0% "Needs Push" badge next to
          // ₹0/₹0 reads as a glaring, contradictory failure for someone
          // who was never measured on revenue. Mark it neutral instead.
          var noTarget = r.target === 0;
          var barClass = "bg-rose-500";
          var pillClass = "bg-rose-100 text-rose-800";
          var borderClass = "border-rose-500";
          var statusText = "Needs Push";
          if (noTarget) {
            barClass = "bg-slate-300";
            pillClass = "bg-slate-100 text-slate-500";
            borderClass = "border-slate-300";
            statusText = "No Revenue Target";
          } else if (pct >= 90) {
            barClass = "bg-emerald-500";
            pillClass = "bg-emerald-100 text-emerald-800";
            borderClass = "border-emerald-500";
            statusText = "On Track";
          } else if (pct >= 70) {
            barClass = "bg-amber-500";
            pillClass = "bg-amber-100 text-amber-800";
            borderClass = "border-amber-500";
            statusText = "Moderate";
          }

          return `
            <div class="flex items-center gap-3 py-3 px-3 mb-1.5 border-l-4 ${borderClass} bg-slate-50/60 hover:bg-slate-100 rounded-xl transition-colors">
              <div class="w-5 text-center font-black text-slate-300 text-sm shrink-0">${idx + 1}</div>
              <div class="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-bold text-sm flex items-center justify-center shrink-0">
                ${escapeHtml(emp.fullName.charAt(0))}
              </div>
              <div class="w-36 sm:w-44 shrink-0 min-w-0">
                <div class="font-bold text-slate-900 text-sm truncate">${escapeHtml(emp.fullName)}</div>
                <div class="text-xs text-slate-400 truncate">${escapeHtml(emp.designation)} &bull; ${escapeHtml(emp.vertical)}</div>
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between text-xs mb-1 gap-2">
                  <span class="text-slate-500 truncate">${noTarget ? 'Not measured on revenue' : (formatINR(r.achieved) + ' / ' + formatINR(r.target))}</span>
                  ${noTarget ? '' : '<span class="font-black text-sm ' + (pct >= 90 ? 'text-emerald-600' : (pct >= 70 ? 'text-amber-600' : 'text-rose-600')) + ' shrink-0">' + pct + '%</span>'}
                </div>
                <div class="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div class="${barClass} h-2.5 rounded-full transition-all" style="width:${noTarget ? 100 : Math.min(pct, 100)}%"></div>
                </div>
              </div>
              <span class="hidden md:inline-block px-2.5 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${pillClass} shrink-0">${statusText}</span>
              <a href="my-scorecard.html?employeeId=${encodeURIComponent(emp.employeeId)}" class="text-indigo-600 hover:text-indigo-800 shrink-0" title="Open Scorecard">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
              </a>
            </div>
          `;
        }).join('');
      }

      function filterLeaderboard() {
        var query = document.getElementById('leaderboard-search').value.toLowerCase();
        if (!window.currentLeaderboardEmps) return;
        var filtered = window.currentLeaderboardEmps.filter(function(e) {
          return e.fullName.toLowerCase().includes(query) || e.employeeId.toLowerCase().includes(query) || e.vertical.toLowerCase().includes(query);
        });
        var selectedFy = document.getElementById('dash-fy-select').value;
        renderLeaderboardRows(filtered, window.currentAchievedMap, selectedFy, window.currentPeriodRatio, window.currentPeriodInfo);
      }

      // CHART 1: TIMELINE TRAJECTORY & MONTHLY REVENUE (Combo Bar + Line)
      function renderTimelineChart(rawOrders, selectedFy, selectedVertical, selectedEmpId, periodCompanyTarget, periodInfo) {
        var ctx = document.getElementById('timelineChart').getContext('2d');
        if (chartTimeline) chartTimeline.destroy();

        var preset = currentPreset;
        var allMonths = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
        var activeMonthIndices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; // default Full Year

        if (preset === 'Q1') activeMonthIndices = [0, 1, 2];
        else if (preset === 'Q2') activeMonthIndices = [3, 4, 5];
        else if (preset === 'Q3') activeMonthIndices = [6, 7, 8];
        else if (preset === 'Q4') activeMonthIndices = [9, 10, 11];
        else if (preset === 'H1') activeMonthIndices = [0, 1, 2, 3, 4, 5];
        else if (preset === 'H2') activeMonthIndices = [6, 7, 8, 9, 10, 11];
        else if (preset === 'QTD') {
          var now = new Date();
          var m = now.getMonth();
          var qStartMonth = Math.floor(m / 3) * 3;
          var fyStartM = (qStartMonth >= 3) ? (qStartMonth - 3) : (qStartMonth + 9);
          activeMonthIndices = [fyStartM, fyStartM + 1, fyStartM + 2];
        } else if (preset === 'MTD' || preset === 'WTD') {
          var now = new Date();
          var m = now.getMonth();
          var fyM = (m >= 3) ? (m - 3) : (m + 9);
          activeMonthIndices = [fyM];
        }

        var monthLabels = activeMonthIndices.map(idx => allMonths[idx]);
        var monthlyValues = activeMonthIndices.map(() => 0);

        var currStart = periodInfo.current ? periodInfo.current.start : null;
        var currEnd = periodInfo.current ? periodInfo.current.end : null;

        rawOrders.forEach(function(ord) {
          if (!window.RevOpsStore.isOrderWon(ord)) return;

          var ordDateStr = window.RevOpsStore.getOrderDate(ord);

          // FY Filter
          if (selectedFy !== 'All') {
            var ordFy = typeof getFinancialYear === 'function' ? getFinancialYear(ordDateStr) : '2025-26';
            if (ordFy !== selectedFy) return;
          }

          if (currStart || currEnd) {
            var dRange = parseAppDate(ordDateStr);
            if (dRange) {
              if (currStart && dRange < currStart) return;
              if (currEnd && dRange > currEnd) return;
            }
          }

          // Vertical Filter
          if (selectedVertical !== 'All') {
            if (classifyVerticalForAopBucket(ord.vertical) !== selectedVertical) return;
          }

          var contribs = window.RevOpsStore.getOrderContributions(ord);

          // Employee Filter
          if (selectedEmpId !== 'All') {
            if (!contribs.some(c => c.employeeId === selectedEmpId)) return;
          }

          var d = parseAppDate(ordDateStr);
          if (!d) return;

          var m = d.getMonth(); // 0=Jan..11=Dec
          var fyIndex = (m >= 3) ? (m - 3) : (m + 9); // Apr=0..Mar=11
          var slotIndex = activeMonthIndices.indexOf(fyIndex);

          var val = Number(ord.orderValue) || 0;

          // If employee filter active, calculate share
          if (selectedEmpId !== 'All') {
            var c = contribs.find(item => item.employeeId === selectedEmpId);
            if (c) val = c.amount;
          }

          if (slotIndex !== -1) {
            monthlyValues[slotIndex] += val;
          }
        });

        // Cumulative Trajectory
        var cumulativeValues = [];
        var running = 0;
        monthlyValues.forEach(v => {
          running += v;
          cumulativeValues.push(running);
        });

        var stepTarget = periodCompanyTarget / activeMonthIndices.length;
        var targetTrajectoryLine = activeMonthIndices.map((_, i) => Math.round((i + 1) * stepTarget));

        var shortLabel = periodInfo ? periodInfo.shortLabel : 'Period';
        document.getElementById('timeline-stat-badge').innerText = shortLabel + ' Booked: ' + formatINR(running) + ' / Target: ' + formatINR(periodCompanyTarget);

        chartTimeline = new Chart(ctx, {
          type: 'bar',
          data: {
            labels: monthLabels,
            datasets: [
              {
                type: 'bar',
                label: 'Revenue (₹)',
                data: monthlyValues,
                backgroundColor: 'rgba(99, 102, 241, 0.75)',
                borderColor: '#4f46e5',
                borderWidth: 1,
                borderRadius: 6,
                yAxisID: 'y'
              },
              {
                type: 'line',
                label: 'Cumulative Revenue (₹)',
                data: cumulativeValues,
                borderColor: '#059669',
                backgroundColor: 'rgba(5, 150, 105, 0.1)',
                borderWidth: 2.5,
                fill: true,
                tension: 0.3,
                yAxisID: 'y'
              },
              {
                type: 'line',
                label: shortLabel + ' Target Trajectory (₹)',
                data: targetTrajectoryLine,
                borderColor: '#cbd5e1',
                borderWidth: 2,
                borderDash: [5, 5],
                pointRadius: 0,
                yAxisID: 'y'
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11, weight: 'bold' } } },
              tooltip: {
                callbacks: {
                  label: function(ctx) {
                    return ctx.dataset.label + ': ' + formatINR(ctx.raw);
                  }
                }
              }
            },
            scales: {

              x: { grid: { display: false }, ticks: { font: { size: 11 } } },
              y: {
                beginAtZero: true,
                ticks: {
                  font: { size: 10 },
                  callback: function(val) { return '₹' + (val / 1e5).toFixed(0) + 'L'; }
                }
              }
            }
          }
        });
      }

      // CHART 2: VERTICAL DONUT CHART
      function renderVerticalDonutChart(vMap) {
        var ctx = document.getElementById('verticalDonutChart').getContext('2d');
        if (chartVerticalDonut) chartVerticalDonut.destroy();

        var sales = vMap["Sales"] || 0;
        var service = vMap["Service/Parts"] || 0;
        var proj = vMap["Projects"] || 0;
        var total = sales + service + proj;

        var legendEl = document.getElementById('vertical-share-legend');
        if (total > 0) {
          legendEl.innerHTML = `
            <div><span class="font-bold text-blue-600 block">Equipment</span><span class="text-sm font-black text-slate-900">${Math.round((sales/total)*100)}%</span></div>
            <div><span class="font-bold text-emerald-600 block">Service</span><span class="text-sm font-black text-slate-900">${Math.round((service/total)*100)}%</span></div>
            <div><span class="font-bold text-purple-600 block">Projects</span><span class="text-sm font-black text-slate-900">${Math.round((proj/total)*100)}%</span></div>
          `;
        } else {
          legendEl.innerHTML = `<div class="col-span-3 text-slate-400">No revenue data</div>`;
        }

        chartVerticalDonut = new Chart(ctx, {
          type: 'doughnut',
          data: {
            labels: ['Equipment Sales', 'Service & Spares', 'Steel Plant Projects'],
            datasets: [{
              data: [sales, service, proj],
              backgroundColor: ['#2563eb', '#059669', '#9333ea'],
              borderWidth: 2,
              borderColor: '#ffffff'
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: function(ctx) {
                    return ctx.label + ': ' + formatINR(ctx.raw);
                  }
                }
              }
            },
            cutout: '68%'
          }
        });
      }

      // ONE SALES FUNNEL CARD, TWO VIEWS (owner 2026-12-19). Replaces the
      // old "Live Sales Pipeline" + "Sales Conversion Funnel" pair, which
      // counted Won deals as "active" and confused everyone. Every number
      // comes from RevOpsStore.getSalesFunnelMetrics() (js/store.js).
      window.masterFunnelLeads = [];
      window.salesFunnelMetrics = null;
      window.selectedFunnelStage = null;

      // One clearly different colour per level (owner 2026-12-25): blue,
      // violet, cyan, amber, magenta, green.
      var FUNNEL_STAGE_COLORS = ['#2563EB', '#7C3AED', '#0891B2', '#D97706', '#DB2777', '#16A34A'];
      // ONE continuous funnel (owner 2026-12-25: "make it a real funnel, not
      // split"): 6 levels, each slice's bottom edge = the next slice's top
      // edge, no gaps. Fixed shape (never value-proportional, so a big stage
      // can't balloon it).
      var FUNNEL_LEVEL_WIDTHS = [100, 88, 77, 66, 56, 47, 40];
      function funnelSliceHtml(i, innerHtml, opts) {
        opts = opts || {};
        var top = FUNNEL_LEVEL_WIDTHS[i], bot = FUNNEL_LEVEL_WIDTHS[i + 1];
        var l1 = (100 - top) / 2, r1 = 100 - l1, l2 = (100 - bot) / 2, r2 = 100 - l2;
        var poly = 'polygon(' + l1 + '% 0, ' + r1 + '% 0, ' + r2 + '% 100%, ' + l2 + '% 100%)';
        return '<div class="funnel-slice relative text-white text-center flex flex-col justify-center min-h-[58px] h-full px-2 transition-all ' + (opts.selected ? 'brightness-110' : 'group-hover:brightness-110') + '"' +
          ' style="background:' + FUNNEL_STAGE_COLORS[i] + '; clip-path:' + poly + '; -webkit-clip-path:' + poly + ';' + (opts.selected ? ' box-shadow: inset 0 -4px 0 rgba(255,255,255,0.85);' : '') + '">' + innerHtml + '</div>';
      }

      function funnelEsc(v) {
        return (typeof escapeHtml === 'function') ? escapeHtml(v == null ? '' : String(v)) : String(v == null ? '' : v);
      }

      function getSalesFunnelMode() {
        var m = null;
        try { m = localStorage.getItem('salesFunnelMode'); } catch (e) {}
        return m === 'conversion' ? 'conversion' : 'open';
      }

      function setSalesFunnelMode(mode) {
        try { localStorage.setItem('salesFunnelMode', mode === 'conversion' ? 'conversion' : 'open'); } catch (e) {}
        renderSalesFunnelCard();
      }

      function populateFunnelVerticalOptions(leads) {
        var selectEl = document.getElementById('funnel-vertical-select');
        if (!selectEl) return;
        var currentVal = selectEl.value || 'ALL';
        var verts = ['ALL', 'Sales', 'Service/Parts', 'Projects'];
        var knownSet = new Set(verts);
        (leads || []).forEach(function(l) {
          if (l.vertical && !knownSet.has(l.vertical)) { knownSet.add(l.vertical); verts.push(l.vertical); }
        });
        selectEl.innerHTML = verts.map(function(v) {
          var label = v === 'ALL' ? 'All Verticals' : (v === 'Service/Parts' ? 'Service & Parts' : v);
          return '<option value="' + funnelEsc(v) + '"' + (v === currentVal ? ' selected' : '') + '>' + funnelEsc(label) + '</option>';
        }).join('');
      }

      function filterFunnelLeadsByVertical(leads, selectedVertical) {
        if (!selectedVertical || selectedVertical === 'ALL') return leads;
        var target = selectedVertical.toLowerCase();
        return leads.filter(function(l) {
          var v = (l.vertical || '').toLowerCase();
          var sv = (l.subVertical || '').toLowerCase();
          if (target === 'service/parts' || target === 'service & parts' || target === 'service') {
            return v.indexOf('service') !== -1 || v.indexOf('parts') !== -1 || sv.indexOf('service') !== -1 || sv.indexOf('spares') !== -1;
          }
          if (target === 'sales') return v.indexOf('sales') !== -1 || sv.indexOf('sales') !== -1;
          if (target === 'projects') return v.indexOf('project') !== -1 || sv.indexOf('project') !== -1;
          return v === target || sv === target;
        });
      }

      // Called by the dashboard refresh with the period-scoped leads.
      function renderSalesFunnel(leads, periodInfo) {
        window.masterFunnelLeads = leads || [];
        if (periodInfo) window.currentPeriodInfo = periodInfo;
        populateFunnelVerticalOptions(window.masterFunnelLeads);
        var selectEl = document.getElementById('funnel-vertical-select');
        var topVertEl = document.getElementById('filter-vertical');
        if (topVertEl && topVertEl.value !== 'All' && selectEl) selectEl.value = topVertEl.value;
        renderSalesFunnelCard();
      }

      // Leads with a blank/unreadable created date can't be placed in any
      // period, so neither the funnel nor the Number of Leads card counts
      // them (they used to be silently counted as this FY by the funnel
      // only). Listed here so they can be corrected - never given a date.
      function buildUndatedLeadsNote(list) {
        if (!list || !list.length) return '';
        var rows = list.slice(0, 100).map(function(l) {
          var raw = l.createdDate || l.createdAt || l.date;
          var rawText = raw === undefined || raw === null || raw === '' ? 'blank' : (typeof raw === 'object' ? 'unreadable' : String(raw));
          return '<li><span class="font-mono font-bold">' + funnelEsc(l.leadNumber || l.id) + '</span> - ' + funnelEsc(l.customerName || '') +
            ' <span class="text-amber-700">(created date: ' + funnelEsc(rawText) + ')</span></li>';
        }).join('');
        return '<details id="funnel-undated-leads-note" class="mt-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 text-xs text-amber-900">' +
          '<summary class="cursor-pointer font-bold">' + list.length + ' lead(s) have no readable created date, so they are not counted in any period (here or in Number of Leads). Click to see them.</summary>' +
          '<ul class="mt-2 space-y-0.5 max-h-48 overflow-y-auto">' + rows + '</ul>' +
          (list.length > 100 ? '<div class="mt-1">... and ' + (list.length - 100) + ' more.</div>' : '') +
          '<div class="mt-2 font-semibold">Admin: Master Data &rarr; Fix Missing Lead Dates gives them estimated dates (with a preview first).</div>' +
          '</details>';
      }

      function onFunnelVerticalChange() {
        renderSalesFunnelCard();
      }

      function renderSalesFunnelCard() {
        var container = document.getElementById('pipelineFunnelContainer');
        if (!container || !window.RevOpsStore) return;
        var mode = getSalesFunnelMode();
        var selectEl = document.getElementById('funnel-vertical-select');
        var selectedVertical = selectEl ? selectEl.value : 'ALL';
        var leads = filterFunnelLeadsByVertical(window.masterFunnelLeads || [], selectedVertical);

        var m = window.RevOpsStore.getSalesFunnelMetrics(leads, {
          orders: window.RevOpsStore.getCollection('orders') || [],
          quotations: window.RevOpsStore.getCollection('quotations') || []
        });
        window.salesFunnelMetrics = m;

        var pInfo = window.currentPeriodInfo;
        var periodLabel = pInfo && pInfo.label ? pInfo.label : 'the selected period';
        var periodEl = document.getElementById('pipeline-selected-period-display');
        if (periodEl) periodEl.innerText = 'Selected Period: ' + periodLabel;
        var vertText = (selectedVertical && selectedVertical !== 'ALL') ? (' (' + (selectedVertical === 'Service/Parts' ? 'Service & Parts' : selectedVertical) + ' only)') : '';

        // Toggle buttons
        ['open', 'conversion'].forEach(function(k) {
          var b = document.getElementById('funnel-mode-' + k);
          if (!b) return;
          var on = k === mode;
          b.className = on ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white shadow-2xs' : 'px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-white';
          b.setAttribute('aria-selected', on ? 'true' : 'false');
        });

        var note = document.getElementById('funnel-definition-note');
        if (mode === 'open') {
          if (note) note.innerHTML = '<strong>Open Pipeline</strong> = deals still being worked (stages 1-4) among leads created in <strong>' + funnelEsc(periodLabel) + '</strong>' + funnelEsc(vertText) +
            '. The bottom two levels, Order Received and Won, are <strong>booked</strong> - shown in the funnel but not counted in Open Pipeline value. Lost, Postponed and Trashed are left out.';
          container.innerHTML = buildOpenPipelineHtml(m);
        } else {
          if (note) note.innerHTML = '<strong>Conversion</strong> = all <strong>' + m.cohort.total + '</strong> leads created in <strong>' + funnelEsc(periodLabel) + '</strong>' + funnelEsc(vertText) +
            ' (Postponed and Trashed left out), and how far each one got. Order Received counts as Won.';
          container.innerHTML = buildConversionHtml(m);
        }
        container.insertAdjacentHTML('beforeend', buildUndatedLeadsNote(filterFunnelLeadsByVertical(window.dashUndatedLeads || [], selectedVertical)));
        renderSalesFunnelKpis(m, mode);
        updateFunnelPills();

        if (window.selectedFunnelStage !== null && window.selectedFunnelStage !== undefined) {
          renderFunnelStageDrilldown(window.selectedFunnelStage);
        }
      }

      function buildOpenPipelineHtml(m) {
        var html = '<div class="funnel-continuous">';
        var maxVal = 0;
        m.open.stages.forEach(function(s) { if (s.value > maxVal) maxVal = s.value; });
        var b = m.booked;
        var levels = m.open.stages.map(function(s) { return { name: s.name, value: s.value, count: s.count, days: s.avgDaysInStage, open: true }; })
          .concat([{ name: 'Order Received', value: b.orderReceived.value, count: b.orderReceived.count, booked: true },
                   { name: 'Won', value: b.won.value, count: b.won.count, booked: true }]);
        levels.forEach(function(s, i) {
          var sel = window.selectedFunnelStage === i;
          var label = `<div class="text-[10px] md:text-[11px] font-black tracking-wider uppercase leading-tight">${i + 1}. ${funnelEsc(s.name)}</div>
                  <div class="text-xs md:text-sm font-extrabold tabular-nums leading-tight">${formatINR(s.value)} &bull; ${s.count} deal${s.count !== 1 ? 's' : ''}</div>`;
          var right, tip;
          if (s.open) {
            var share = m.open.value > 0 ? (s.value / m.open.value) * 100 : 0;
            var shareW = maxVal > 0 ? Math.max(2, Math.round((s.value / maxVal) * 100)) : 0;
            var days = s.days === null || s.days === undefined ? '-' : s.days + ' days';
            tip = s.name + ': ' + s.count + ' deal' + (s.count !== 1 ? 's' : '') + ', ' + formatINR(s.value) + ' (' + share.toFixed(1) + '% of open value). Average ' + days + ' in this stage. Click to see the deals.';
            right = `<div class="flex justify-between gap-2"><span>Share of open value</span><span class="font-bold text-slate-900">${share.toFixed(1)}%</span></div>
                <div class="h-1.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full rounded-full" style="width:${shareW}%; background:${FUNNEL_STAGE_COLORS[i]}"></div></div>
                <div class="flex justify-between gap-2"><span>Avg time in this stage</span><span class="font-bold ${s.days !== null && s.days !== undefined && s.days > m.open.stuckDays ? 'text-rose-700' : 'text-slate-900'}">${days}</span></div>`;
          } else {
            tip = s.name + ': ' + s.count + ' booked deal' + (s.count !== 1 ? 's' : '') + ', ' + formatINR(s.value) + '. Booked - not counted in Open Pipeline value. Click to see the deals.';
            right = `<span class="inline-block text-[10px] font-black uppercase tracking-wider rounded px-1.5 py-0.5 border" style="color:${FUNNEL_STAGE_COLORS[i]}; border-color:${FUNNEL_STAGE_COLORS[i]}">Booked</span>
                <div class="text-slate-500">Booked - not part of the open pipeline</div>`;
          }
          html += `
            <div class="funnel-row grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_17rem] gap-x-3 items-stretch cursor-pointer group" data-stage="${i}" onclick="onFunnelStageClick(${i})" title="${funnelEsc(tip)}">
              ${funnelSliceHtml(i, label, { selected: sel })}
              <div class="hidden md:block self-center text-xs text-slate-600 space-y-1 tabular-nums py-1 ${sel ? 'font-semibold' : ''}">${right}</div>
            </div>`;
        });
        html += '</div>';

        var left = [];
        if (m.lost.count) left.push(`<button type="button" onclick="onFunnelStageClick('lost')" class="underline decoration-dotted hover:text-slate-800">Lost ${m.lost.count} (${formatINR(m.lost.value)})</button>`);
        if (m.postponed.count) left.push('Postponed ' + m.postponed.count + ' (' + formatINR(m.postponed.value) + ')');
        if (m.trashed.count) left.push('Trashed ' + m.trashed.count);
        if (left.length) html += `<div class="text-xs text-slate-500 pt-1">Not shown above: ${left.join(' &bull; ')}</div>`;
        return html;
      }

      function buildConversionHtml(m) {
        var c = m.cohort;
        if (!c.total) {
          return `<div class="bg-slate-50 border border-slate-200 p-6 rounded-2xl text-center space-y-1">
              <h3 class="text-sm font-extrabold text-slate-800">No leads created in this period</h3>
              <p class="text-xs text-slate-500">Pick a wider period or another vertical.</p>
            </div>`;
        }
        var html = '<div class="funnel-continuous">';
        m.stages.forEach(function(name, i) {
          var pct = (c.reached[i] / c.total) * 100;
          var barW = Math.max(28, Math.round(pct)); // reached counts only go down, so the shape can't widen
          var step = i > 0 ? c.steps[i - 1] : null;
          var isBottleneck = step && c.bottleneckStep === i - 1;
          var right;
          if (!step) {
            right = `<div>Starting group: <strong class="text-slate-900">${c.total}</strong> leads</div>`;
          } else if (name === 'Won') {
            // Order Received already counts as Won (owner rule) - the rest
            // are booked, just not marked Won yet, so no "drop" here.
            right = `<div>${c.reached[i]} of ${c.reached[i - 1]} booked deals marked Won; the rest are still at Order Received (already counted as won).</div>`;
          } else {
            right = `<div class="flex justify-between gap-2"><span>Moved on from ${funnelEsc(step.from)}</span><span class="font-bold text-emerald-700">${step.conv === null ? '-' : step.conv.toFixed(1) + '%'}</span></div>
              <div class="flex justify-between gap-2"><span>Did not move on (${step.lostHere}: still open or lost)</span><span class="font-bold text-rose-700">${step.drop === null ? '-' : step.drop.toFixed(1) + '%'}</span></div>` +
              (isBottleneck ? `<div class="inline-block mt-0.5 text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 rounded px-1.5 py-0.5">Biggest drop</div>` : '');
          }
          var tip = name + ': ' + c.reached[i] + ' of ' + c.total + ' leads got this far (' + pct.toFixed(1) + '%).';
          html += `
            <div class="funnel-row grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_17rem] gap-x-3 items-stretch ${isBottleneck ? 'bg-amber-50/70 rounded-xl' : ''}" title="${funnelEsc(tip)}">
              ${funnelSliceHtml(i, `<div class="text-[10px] md:text-[11px] font-black tracking-wider uppercase leading-tight">${funnelEsc(name)}</div>
                  <div class="text-xs md:text-sm font-extrabold tabular-nums leading-tight">${c.reached[i]} deal${c.reached[i] !== 1 ? 's' : ''} (${pct.toFixed(1)}%)</div>`)}
              <div class="hidden md:block self-center text-xs text-slate-600 space-y-0.5 tabular-nums px-1 py-1">${right}</div>
            </div>`;
        });
        html += '</div>';
        if (m.lost.stageUnknown) {
          html += `<div class="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              ${m.lost.stageUnknown} lost lead${m.lost.stageUnknown !== 1 ? 's were' : ' was'} marked Lost before the app started recording the stage it was lost at (19 Dec 2026), so ${m.lost.stageUnknown !== 1 ? 'they are' : 'it is'} counted as dropped after Contacted. Real stage-by-stage losses will show more accurately as new deals are closed.
            </div>`;
        }
        return html;
      }

      function funnelKpiCard(label, value, cls, tip, onclick) {
        var tag = onclick ? 'button type="button" onclick="' + onclick + '"' : 'div';
        var close = onclick ? 'button' : 'div';
        return `<${tag} class="text-left bg-slate-50 p-3 rounded-xl border-2 ${cls.border} shadow-2xs space-y-0.5 ${onclick ? 'hover:bg-white cursor-pointer' : ''}" title="${funnelEsc(tip)}">
            <span class="block text-xs font-extrabold text-slate-500 uppercase tracking-wider">${label}</span>
            <span class="text-base font-black ${cls.text} block tabular-nums">${value}</span>
          </${close}>`;
      }

      function renderSalesFunnelKpis(m, mode) {
        var row = document.getElementById('funnel-stats-row');
        if (!row) return;
        if (mode === 'open') {
          row.className = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-4 border-t border-slate-100 text-left';
          var sumParts = m.open.stages.map(function(s) { return s.count; }).join(' + ');
          var fc = m.open.forecastByStage.map(function(f) { return f.name + ' ' + formatINR(f.value) + ' x ' + Math.round(f.weight * 100) + '% = ' + formatINR(f.weighted); }).join('\n');
          row.innerHTML =
            funnelKpiCard('Open Pipeline Value', formatINR(m.open.value), { border: 'border-slate-400', text: 'text-slate-900' }, 'Total value of open deals (stages 1-4). Booked deals are not included.') +
            funnelKpiCard('Open Deals', m.open.count + ' Deals', { border: 'border-indigo-400', text: 'text-indigo-700' }, 'Stage counts: ' + sumParts + ' = ' + m.open.count) +
            funnelKpiCard('Average Deal Size', formatINR(m.open.avgDealSize), { border: 'border-sky-400', text: 'text-sky-700' }, 'Open Pipeline Value divided by Open Deals.') +
            funnelKpiCard('Average Deal Age', m.open.avgAgeDays === null ? '-' : m.open.avgAgeDays + ' Days', { border: 'border-amber-400', text: 'text-amber-700' }, 'Open deals only: average days since the lead was created. A high number usually means old deals that should be updated, closed as Lost or Postponed.') +
            funnelKpiCard('Stuck > ' + m.open.stuckDays + ' Days', m.open.stuck.count + ' Deals<span class="block text-xs font-bold text-rose-600">' + formatINR(m.open.stuck.value) + '</span>', { border: 'border-rose-400', text: 'text-rose-700' }, 'Open deals sitting in their stage for more than ' + m.open.stuckDays + ' days (counted from creation where the stage date is not yet recorded). Click to list them.', "onFunnelStageClick('stuck')") +
            funnelKpiCard('Weighted Forecast', formatINR(m.open.weightedForecast), { border: 'border-teal-400', text: 'text-teal-700' }, 'Each open deal x the chance for its stage:\n' + fc);
        } else {
          var c = m.cohort;
          var pct = function(v) { return v === null ? '-' : v.toFixed(1) + '%'; };
          row.className = 'grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-4 border-t border-slate-100 text-left';
          row.innerHTML =
            funnelKpiCard('Overall Conversion', pct(c.overallConv), { border: 'border-emerald-500', text: 'text-emerald-700' }, 'Booked (Order Received + Won) ' + m.booked.count + ' of ' + c.total + ' leads created in the period.') +
            funnelKpiCard('Win Rate', pct(c.winRate), { border: 'border-indigo-400', text: 'text-indigo-700' }, 'Of the deals already decided: booked ' + m.booked.count + ' / (booked ' + m.booked.count + ' + lost ' + m.lost.count + '). Open deals are not counted.') +
            funnelKpiCard('Loss Rate', pct(c.lossRate), { border: 'border-rose-500', text: 'text-rose-700' }, 'Lost ' + m.lost.count + ' / (booked ' + m.booked.count + ' + lost ' + m.lost.count + ').') +
            funnelKpiCard('Avg Sales Cycle', c.avgSalesCycle === null ? '-' : c.avgSalesCycle + ' Days', { border: 'border-purple-400', text: 'text-purple-700' }, c.salesCycleBasedOn ? ('Days from lead created to its first order, averaged over ' + c.salesCycleBasedOn + ' booked deal' + (c.salesCycleBasedOn !== 1 ? 's' : '') + ' that have a linked order or a recorded booking date.') : 'No booked deal in this period has a linked order or a recorded booking date yet.');
        }
      }

      function updateFunnelPills() {
        var sel = window.selectedFunnelStage;
        var on = 'px-2.5 py-1 rounded-lg text-xs font-bold transition-all bg-indigo-600 text-white shadow-2xs cursor-pointer';
        var off = 'px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 bg-white border border-slate-200 cursor-pointer';
        var allPill = document.getElementById('pill-stage-all');
        if (allPill) allPill.className = (sel === null || sel === undefined) ? on : off;
        window.RevOpsStore.LEAD_PIPELINE_STAGES.forEach(function(stageName, i) {
          var pill = document.getElementById('pill-stage-' + i);
          if (pill) pill.className = sel === i ? on : off;
        });
      }

      function selectFunnelStagePill(idx) {
        window.selectedFunnelStage = idx;
        if (idx === null) {
          var box = document.getElementById('funnel-drilldown-box');
          if (box) box.classList.add('hidden');
        }
        renderSalesFunnelCard();
      }

      function onFunnelStageClick(idx) {
        window.selectedFunnelStage = (window.selectedFunnelStage === idx) ? null : idx;
        if (window.selectedFunnelStage === null) {
          var box = document.getElementById('funnel-drilldown-box');
          if (box) box.classList.add('hidden');
        }
        renderSalesFunnelCard();
      }

      function renderFunnelStageDrilldown(idx) {
        var box = document.getElementById('funnel-drilldown-box');
        var m = window.salesFunnelMetrics;
        if (!box || !m) return;
        var title, leads;
        if (idx === 'stuck') { title = 'Stuck more than ' + m.open.stuckDays + ' days'; leads = m.open.stuck.leads; }
        else if (idx === 'lost') { title = 'Lost'; leads = m.lost.leads; }
        else { title = m.stages[idx]; leads = m.stageLeads[idx] || []; }

        if (!leads.length) {
          box.innerHTML = `<div class="p-3 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-500 font-medium">No deals in <strong class="text-slate-800">${funnelEsc(title)}</strong> for this selection.</div>`;
          box.classList.remove('hidden');
          return;
        }
        var today = new Date();
        var rows = leads.slice().sort(function(a, b) {
          return (parseFloat(b.estimatedValue || b.expectedValue || b.dealValue || 0) || 0) - (parseFloat(a.estimatedValue || a.expectedValue || a.dealValue || 0) || 0);
        }).map(function(l) {
          var val = parseFloat(l.estimatedValue || l.expectedValue || l.dealValue || 0) || 0;
          var st = l.status || l.stage;
          var since = (l.stageEnteredFor === st && l.stageEnteredAt) ? window.RevOpsStore._parseAnyDate(l.stageEnteredAt) : window.RevOpsStore._parseAnyDate(l.createdDate || l.createdAt);
          var days = since ? Math.max(0, Math.floor((today - since) / 86400000)) : '-';
          return `<tr class="hover:bg-white">
              <td class="py-1.5 px-3 font-bold text-slate-900">${funnelEsc(l.customerName || 'N/A')}${idx === 'lost' && l.lostAtStage ? ' <span class="text-[10px] text-slate-500">(at ' + funnelEsc(l.lostAtStage) + ')</span>' : ''}</td>
              <td class="py-1.5 px-3 text-slate-600">${funnelEsc(st || '')}</td>
              <td class="py-1.5 px-3 font-extrabold text-indigo-700 tabular-nums">${formatINR(val)}</td>
              <td class="py-1.5 px-3 text-slate-600">${funnelEsc(l.assignedToName || l.employeeName || '-')}</td>
              <td class="py-1.5 px-3 text-slate-500">${funnelEsc(l.createdDate || '-')}</td>
              <td class="py-1.5 px-3 tabular-nums ${typeof days === 'number' && days > m.open.stuckDays ? 'text-rose-700 font-bold' : 'text-slate-600'}">${days}</td>
            </tr>`;
        }).join('');
        box.innerHTML = `
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
            <div class="flex items-center justify-between border-b border-slate-200 pb-2">
              <div class="flex items-center space-x-2">
                <span class="text-xs font-extrabold text-slate-900">Deals: ${funnelEsc(title)}</span>
                <span class="bg-indigo-100 text-indigo-800 font-black text-[10px] px-2 py-0.5 rounded-full">${leads.length}</span>
              </div>
              <button onclick="onFunnelStageClick(${jsArg(idx)})" class="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer">✕ Close</button>
            </div>
            <div class="max-h-64 overflow-auto">
              <table class="w-full text-left text-xs">
                <thead class="bg-slate-200/60 text-slate-700 font-bold sticky top-0">
                  <tr><th class="py-1.5 px-3">Customer</th><th class="py-1.5 px-3">Stage</th><th class="py-1.5 px-3">Value</th><th class="py-1.5 px-3">Owner</th><th class="py-1.5 px-3">Created</th><th class="py-1.5 px-3" title="Days since the deal entered its current stage (since the lead was created, where that date was not recorded)">Days in stage</th></tr>
                </thead>
                <tbody class="divide-y divide-slate-200">${rows}</tbody>
              </table>
            </div>
          </div>`;
        box.classList.remove('hidden');
      }

      // CHART 4: TEAM MEMBER CONTRIBUTION
      function renderTeamContributionChart(employees, empAchievedMap, selectedFy, periodRatio, periodInfo) {
        var ctx = document.getElementById('teamContributionChart').getContext('2d');
        if (chartTeamContribution) chartTeamContribution.destroy();

        var kras = window.RevOpsStore.getCollection('kraTargets') || [];

        var labels = [];
        var achievedData = [];
        var targetData = [];

        employees.forEach(function(emp) {
          if (emp.employeeId === 'E-001') return; // Exclude MD E-001

          labels.push(emp.fullName.split(' ')[0] + ' (' + emp.employeeId + ')');

          var ach = Number(empAchievedMap[emp.employeeId]) || 0;
          achievedData.push(ach);

          // Calculate Target for selected FY & period ratio
          var annualTgt = getEmployeeTarget(emp, selectedFy, kras);
          var periodTgt = Math.round(annualTgt * (periodRatio || 1.0));
          targetData.push(periodTgt);
        });

        var shortLabel = (periodInfo && periodInfo.shortLabel) ? periodInfo.shortLabel : 'Period';

        chartTeamContribution = new Chart(ctx, {
          type: 'bar',
          data: {
            labels: labels,
            datasets: [
              {
                label: shortLabel + ' Achieved (₹)',
                data: achievedData,
                backgroundColor: '#4f46e5',
                borderRadius: 6
              },
              {
                label: shortLabel + ' Target (₹)',
                data: targetData,
                backgroundColor: '#cbd5e1',
                borderRadius: 6
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
              tooltip: {
                callbacks: {
                  label: function(ctx) { return ctx.dataset.label + ': ' + formatINR(ctx.raw); }
                }
              }
            },
            scales: {
              x: { ticks: { font: { size: 10 } } },
              y: {
                beginAtZero: true,
                ticks: {
                  font: { size: 10 },
                  callback: function(v) { return '₹' + (v / 1e5).toFixed(0) + 'L'; }
                }
              }
            }
          }
        });
      }

      // Render Live Multi-User Activity Stream (Feature 4)
      function renderLiveActivityStream() {
        var container = document.getElementById('live-activity-stream-list');
        if (!container) return;

        var filter = document.getElementById('activity-type-filter')?.value || 'All';

        var dwm = window.RevOpsStore.getCollection('dwmActivities') || [];
        var orders = window.RevOpsStore.getCollection('orders') || [];
        var payments = window.RevOpsStore.getCollection('payments') || [];
        var attendance = window.RevOpsStore.getCollection('attendance') || [];
        var emps = window.RevOpsStore.getCollection('employees') || [];

        var empMap = {};
        emps.forEach(function(e) { empMap[e.employeeId] = e.fullName || e.name; });

        var stream = [];

        if (filter === 'All' || filter === 'DWM') {
          dwm.slice(-10).reverse().forEach(function(d) {
            stream.push({
              type: 'DWM Log',
              badgeClass: 'bg-indigo-950 text-indigo-300 border-indigo-700/50',
              title: d.activityName || d.title || 'DWM Task Activity',
              empName: empMap[d.employeeId] || d.employeeId || 'Team Member',
              subtitle: (d.vertical || 'RevOps') + ' • ' + (d.status || 'Completed'),
              dateStr: d.date || 'Today',
              icon: '📅'
            });
          });
        }

        if (filter === 'All' || filter === 'Orders') {
          orders.slice(-10).reverse().forEach(function(o) {
            stream.push({
              type: 'Order',
              badgeClass: 'bg-emerald-950 text-emerald-300 border-emerald-700/50',
              title: 'Order #' + (o.poNumber || o.orderId || o.id) + ' — ' + (o.customerName || 'Customer'),
              empName: empMap[o.employeeId] || o.employeeId || 'Sales Lead',
              subtitle: 'Amount: ₹' + (Number(o.orderValue || o.amount) || 0).toLocaleString('en-IN') + ' • ' + (o.vertical || 'Sales'),
              dateStr: window.RevOpsStore.getOrderDate(o) || o.date || 'Today',
              icon: '📦'
            });
          });
        }

        if (filter === 'All' || filter === 'Payments') {
          payments.slice(-10).reverse().forEach(function(p) {
            stream.push({
              type: 'Payment AR',
              badgeClass: 'bg-sky-950 text-sky-300 border-sky-700/50',
              title: 'Payment Collection — ' + (p.customerName || 'Customer AR'),
              empName: empMap[p.employeeId] || p.employeeId || 'Accounts Lead',
              subtitle: 'Collected: ₹' + (Number(p.amount) || 0).toLocaleString('en-IN') + ' • ' + (p.paymentMode || 'Bank Transfer'),
              dateStr: p.paymentDate || 'Today',
              icon: '💳'
            });
          });
        }

        if (filter === 'All' || filter === 'Attendance') {
          attendance.slice(-10).reverse().forEach(function(a) {
            stream.push({
              type: 'Attendance',
              badgeClass: 'bg-amber-950 text-amber-300 border-amber-700/50',
              title: 'Punch Log: ' + (a.status || 'Present'),
              empName: empMap[a.employeeId] || a.employeeId || 'Staff Member',
              subtitle: 'In: ' + (a.checkIn || '09:00 AM') + ' • Out: ' + (a.checkOut || '06:30 PM'),
              dateStr: a.date || 'Today',
              icon: '⏰'
            });
          });
        }

        if (stream.length === 0) {
          container.innerHTML = `<div class="col-span-3 text-center py-6 text-slate-500 text-xs">No activity stream logs recorded yet.</div>`;
          return;
        }

        var html = stream.slice(0, 6).map(function(item) {
          return `
            <div class="bg-slate-800/70 p-3.5 rounded-xl border-2 border-slate-500 hover:border-slate-300 transition-all flex items-start space-x-3">
              <div class="w-8 h-8 rounded-lg bg-slate-900 flex items-center justify-center text-sm shrink-0 border border-slate-700">
                ${item.icon}
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between gap-1">
                  <h4 class="text-sm font-bold text-white truncate">${item.title}</h4>
                  <span class="text-[10px] uppercase px-1.5 py-0.2 rounded font-extrabold border shrink-0 ${item.badgeClass}">${item.type}</span>
                </div>
                <p class="text-xs text-slate-300 font-semibold mt-0.5 truncate">${item.empName}</p>
                <div class="flex items-center justify-between text-xs text-slate-400 mt-1">
                  <span class="truncate">${item.subtitle}</span>
                  <span class="shrink-0 font-mono text-slate-400">${item.dateStr}</span>
                </div>
              </div>
            </div>
          `;
        }).join('');

        container.innerHTML = html;
      }

