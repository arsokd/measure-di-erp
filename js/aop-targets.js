document.addEventListener('DOMContentLoaded', function() {
        if (checkAuth(['super_admin', 'admin'])) {
          renderAopData();
          renderGrowthPace();
        }
      });

      // Trailing-12-month revenue = booked order value (before GST) with a
      // PO date in the last 365 days (owner decision 2026-12-30: revenue
      // counts at order acceptance, not at invoicing) - same rule as the
      // Roadmap dashboard's Trailing-12-Month card. All companies (the
      // ₹100 Cr goal is for the group).
      function computeTrailing12MonthRevenue() {
        var store = window.RevOpsStore;
        var cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 365);
        var now = new Date();
        return store.getBookedRevenueOrders('All').reduce(function(sum, o) {
          var d = store._parseAnyDate(store.getOrderDate(o));
          if (!d || isNaN(d.getTime()) || d < cutoff || d > now) return sum;
          return sum + store.getOrderRevenueValue(o);
        }, 0);
      }

      function renderGrowthPace() {
        var settings = window.RevOpsStore.getCollection('growthPaceSettings') || [];
        var record = settings.find(function(s) { return s.id === 'singleton'; });
        var years = record ? record.yearsTo100Cr : '';
        document.getElementById('inp-years-to-100cr').value = years || '';

        var display = document.getElementById('disp-required-growth-rate');
        var yearsNum = Number(years);
        if (!yearsNum || yearsNum <= 0) {
          display.innerText = 'Enter Years to ₹100 Cr above';
          return;
        }

        var baseline = computeTrailing12MonthRevenue();
        if (baseline <= 0) {
          display.innerText = 'No booked orders in the last 12 months to calculate from';
          return;
        }

        var months = yearsNum * 12;
        var target = 1000000000; // ₹100 Crore
        var monthlyRate = (Math.pow(target / baseline, 1 / months) - 1) * 100;
        display.innerText = monthlyRate.toFixed(2) + '% every month, from a ' + formatINR(baseline) + ' trailing-12-month baseline';
      }

      function handleSaveGrowthPace(e) {
        e.preventDefault();
        var years = Number(document.getElementById('inp-years-to-100cr').value) || 0;
        window.RevOpsStore.saveRecord('growthPaceSettings', { id: 'singleton', yearsTo100Cr: years });
        renderGrowthPace();
      }

      var AOP_MDI = 'company_measuredi';
      var AOP_ADI = 'company_aditya';

      function getAopCompanyFilter() {
        return window.RevOpsStore.readCompanyFilter('aop-company-filter');
      }

      function aopCompanyName(id) {
        var list = window.RevOpsStore.getActiveCompanies ? window.RevOpsStore.getActiveCompanies() : [];
        var c = list.find(function(x) { return x.id === id; });
        if (c && c.name) return c.name;
        return id === AOP_ADI ? 'Aditya Technologies' : 'Measure DI';
      }

      function aopVerticalOf(order) {
        var rawV = order.vertical || 'Sales';
        if (rawV.indexOf('Service') !== -1 || rawV.indexOf('Parts') !== -1) return 'Service/Parts';
        if (rawV.indexOf('Projects') !== -1) return 'Projects';
        return 'Sales';
      }

      function renderAopData() {
        var store = window.RevOpsStore;
        var fy = document.getElementById('fy-select').value;
        var companyId = getAopCompanyFilter();
        var isOneCompany = companyId !== 'All';
        var t = store.getAopTargets(fy, companyId);
        var orders = store.filterRecordsByCompany(store.getRevenueOrders(), companyId); // normal + AMC orders (2026-12-11)

        // 1. Actual won orders per vertical (selected FY + company)
        var actuals = { 'Sales': 0, 'Service/Parts': 0, 'Projects': 0 };
        var totalWonRevenue = 0;
        orders.forEach(function(o) {
          if (!store.isOrderWon(o)) return;
          var ordFy = typeof getFinancialYear === 'function' ? getFinancialYear(store.getOrderDate(o)) : '2026-27';
          if (fy !== 'All' && ordFy !== fy) return;
          var val = Number(o.orderValue) || 0;
          totalWonRevenue += val;
          actuals[aopVerticalOf(o)] += val;
        });

        var targetSet = !isOneCompany || t.splitSet;
        var companyTarget = targetSet ? t.company : 0;

        // 2. KPI cards
        document.getElementById('kpi-aop-target-label').innerText = isOneCompany
          ? aopCompanyName(companyId) + ' - Target Revenue (AOP)'
          : 'Company Target Revenue (AOP) - Both Companies';
        document.getElementById('kpi-aop-target').innerText = targetSet ? formatINR(companyTarget) : 'Not set yet';
        document.getElementById('kpi-aop-target-sub').innerText = targetSet
          ? (t.sub || (fy === 'All' ? 'Combined All FYs Target' : 'FY ' + fy + ' Target'))
          : 'Split the total between the companies in the box below';
        document.getElementById('kpi-aop-actual').innerText = formatINR(totalWonRevenue);
        document.getElementById('kpi-aop-actual-sub').innerText = 'Won Orders incl. AMC (' + (fy === 'All' ? 'All FYs' : 'FY ' + fy) +
          (isOneCompany ? ', ' + aopCompanyName(companyId) + ' only' : '') + ')';

        var badgeEl = document.getElementById('kpi-aop-status-badge');
        var barEl = document.getElementById('kpi-aop-bar');
        if (!targetSet || companyTarget <= 0) {
          document.getElementById('kpi-aop-pct').innerText = '--';
          badgeEl.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600';
          badgeEl.innerText = 'Target not set';
          barEl.className = 'bg-slate-300 h-2 rounded-full';
          barEl.style.width = '0%';
        } else {
          var overallPct = ((totalWonRevenue / companyTarget) * 100).toFixed(1);
          document.getElementById('kpi-aop-pct').innerText = overallPct + '%';
          if (overallPct >= 100) {
            badgeEl.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800';
            badgeEl.innerText = 'Target Exceeded (' + overallPct + '%)';
            barEl.className = 'bg-emerald-500 h-2 rounded-full';
          } else if (overallPct >= 70) {
            badgeEl.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800';
            badgeEl.innerText = 'On Track (' + overallPct + '%)';
            barEl.className = 'bg-amber-500 h-2 rounded-full';
          } else {
            badgeEl.className = 'px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800';
            badgeEl.innerText = 'Behind Target (' + overallPct + '%)';
            barEl.className = 'bg-rose-500 h-2 rounded-full';
          }
          barEl.style.width = Math.min(overallPct, 100) + '%';
        }

        // 3. Vertical targets vs actuals
        var tbody = document.getElementById('aop-verticals-tbody');
        tbody.innerHTML = '';
        store.AOP_VERTICALS.forEach(function(v) {
          var target = targetSet ? (Number(t.verticals[v]) || 0) : 0;
          var won = actuals[v] || 0;
          var pct = target > 0 ? Math.round((won / target) * 100) : 0;
          var pColor = 'bg-rose-500';
          if (pct >= 90) pColor = 'bg-emerald-500';
          else if (pct >= 70) pColor = 'bg-amber-500';
          var statusHtml = !targetSet
            ? '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">Not set</span>'
            : '<span class="px-2.5 py-0.5 rounded-full text-[10px] font-bold ' + (pct >= 70 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800') + '">' +
              (pct >= 100 ? 'Achieved' : (pct >= 70 ? 'On Track' : 'Lagging')) + '</span>';
          var tr = document.createElement('tr');
          tr.className = 'hover:bg-slate-50 transition-colors';
          tr.innerHTML =
            '<td class="py-3 px-4 font-bold text-slate-900">' + v + '</td>' +
            '<td class="py-3 px-4 text-right font-black text-slate-900">' + (targetSet ? formatINR(target) + (t.verticalsEstimated ? ' <span class="text-[10px] font-semibold text-amber-600" title="Estimated from the group vertical mix - set it with Edit Vertical Breakdown">(est.)</span>' : '') : 'Not set') + '</td>' +
            '<td class="py-3 px-4 text-right font-black text-indigo-600">' + formatINR(won) + '</td>' +
            '<td class="py-3 px-4"><div class="flex items-center space-x-2">' +
              '<div class="flex-1 bg-slate-100 rounded-full h-2 overflow-hidden"><div class="' + pColor + ' h-2 rounded-full" style="width: ' + Math.min(pct, 100) + '%"></div></div>' +
              '<span class="text-xs font-bold text-slate-700 w-10 text-right">' + (target > 0 ? pct + '%' : '--') + '</span></div></td>' +
            '<td class="py-3 px-4 text-center">' + statusHtml + '</td>';
          tbody.appendChild(tr);
        });
        if (targetSet && t.verticalsEstimated) {
          var noteTr = document.createElement('tr');
          noteTr.innerHTML = '<td colspan="5" class="py-2 px-4 text-[11px] text-amber-700 bg-amber-50">"(est.)" = the vertical targets for ' + escapeHtml(aopCompanyName(companyId)) +
            ' are not set yet, so they are estimated from the group\'s vertical mix. Use "Edit Vertical Breakdown" to set them.</td>';
          tbody.appendChild(noteTr);
        }

        // 4. Configure form (total + company split) and last year's share
        fillAopConfigForm(fy);

        // 5. Master AOP Top Sheet (line items are not split per company)
        renderAopTopSheet(fy);
      }

      function fillAopConfigForm(fy) {
        var store = window.RevOpsStore;
        var totalInp = document.getElementById('inp-company-aop');
        var mdiInp = document.getElementById('inp-aop-split-mdi');
        var adiInp = document.getElementById('inp-aop-split-adi');
        var form = totalInp.form;
        var allFy = fy === 'All';
        [totalInp, mdiInp, adiInp].forEach(function(el) { el.disabled = allFy; });
        var btn = form.querySelector('button[type="submit"]');
        if (btn) { btn.disabled = allFy; btn.classList.toggle('opacity-50', allFy); }

        totalInp.value = store.getAopTargets(fy, 'All').company;
        var rec = allFy ? null : store.getAopBenchmarkRecord(fy);
        var split = rec && rec.companySplit ? rec.companySplit : {};
        mdiInp.value = split[AOP_MDI] && split[AOP_MDI].total !== undefined && split[AOP_MDI].total !== null ? split[AOP_MDI].total : '';
        adiInp.value = split[AOP_ADI] && split[AOP_ADI].total !== undefined && split[AOP_ADI].total !== null ? split[AOP_ADI].total : '';
        updateAopSplitHint();
        renderLastYearShare(fy);
      }

      function updateAopSplitHint() {
        var hint = document.getElementById('aop-split-hint');
        if (!hint) return;
        var fy = document.getElementById('fy-select').value;
        if (fy === 'All') {
          hint.className = 'text-xs font-semibold text-slate-500';
          hint.innerText = 'Pick one financial year (top right) to set or change targets.';
          return;
        }
        var total = Number(document.getElementById('inp-company-aop').value) || 0;
        var mdiRaw = document.getElementById('inp-aop-split-mdi').value;
        var adiRaw = document.getElementById('inp-aop-split-adi').value;
        if (mdiRaw === '' && adiRaw === '') {
          hint.className = 'text-xs font-semibold text-slate-500';
          hint.innerText = 'Not split between the companies yet.';
          return;
        }
        var mdi = Number(mdiRaw) || 0, adi = Number(adiRaw) || 0;
        if (mdiRaw === '' || adiRaw === '') {
          var other = total - (mdiRaw === '' ? adi : mdi);
          hint.className = 'text-xs font-semibold ' + (other < 0 ? 'text-rose-600' : 'text-slate-600');
          hint.innerText = other < 0
            ? 'The share entered is more than the Total.'
            : (mdiRaw === '' ? 'Measure DI' : 'Aditya') + ' will get the rest: ' + formatINR(other) + '.';
          return;
        }
        var diff = total - (mdi + adi);
        var pct = function(x) { return total > 0 ? ' (' + (x / total * 100).toFixed(1) + '%)' : ''; };
        if (Math.abs(diff) <= 1) {
          hint.className = 'text-xs font-semibold text-emerald-700';
          hint.innerText = 'OK - Measure DI ' + formatINR(mdi) + pct(mdi) + ' + Aditya ' + formatINR(adi) + pct(adi) + ' = Total ' + formatINR(total) + '.';
        } else {
          hint.className = 'text-xs font-semibold text-rose-600';
          hint.innerText = 'The two shares add up to ' + formatINR(mdi + adi) + ', which is ' + formatINR(Math.abs(diff)) +
            (diff > 0 ? ' less' : ' more') + ' than the Total. They must match before you can save.';
        }
      }

      // "Last year's share" - a suggestion shown next to the split boxes.
      // Never applied on its own; the owner clicks "Use last year's share".
      function renderLastYearShare(fy) {
        var box = document.getElementById('aop-last-year-share');
        if (!box) return;
        var store = window.RevOpsStore;
        if (fy === 'All') { box.classList.add('hidden'); return; }
        box.classList.remove('hidden');
        var prevFy = store.getPreviousFinancialYear(fy);
        var prev = store.getWonOrderShareByCompany(prevFy);
        var curr = store.getWonOrderShareByCompany(fy);

        function line(label, data) {
          if (!data.total) return '<div><span class="font-bold">' + label + ':</span> no won orders found.</div>';
          var mdi = data.byCompany[AOP_MDI] || 0, adi = data.byCompany[AOP_ADI] || 0;
          return '<div><span class="font-bold">' + label + ':</span> ' +
            '<span class="text-blue-700 font-bold">' + escapeHtml(aopCompanyName(AOP_MDI)) + ' ' + formatINR(mdi) + ' (' + (mdi / data.total * 100).toFixed(1) + '%)</span>' +
            ' &nbsp;|&nbsp; <span class="text-orange-700 font-bold">' + escapeHtml(aopCompanyName(AOP_ADI)) + ' ' + formatINR(adi) + ' (' + (adi / data.total * 100).toFixed(1) + '%)</span>' +
            ' &nbsp;|&nbsp; Total ' + formatINR(data.total) + '</div>';
        }

        box.innerHTML =
          '<div class="font-bold text-indigo-800 uppercase tracking-wider text-[11px]">Suggestion - how won orders were split between the companies</div>' +
          line('Last year (FY ' + prevFy + ')', prev) +
          line('This year so far (FY ' + fy + ')', curr) +
          (prev.total > 0
            ? '<button type="button" id="btn-use-last-year-share" onclick="applyLastYearShare()" class="mt-1 px-3 py-1.5 bg-white border border-indigo-200 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] rounded-lg cursor-pointer">Use last year\'s share for the Total above</button>' +
              ' <span class="text-[11px] text-slate-500">Fills the two boxes; you can still change them before saving. Orders with no company count as Measure DI.</span>'
            : '<div class="text-[11px] text-slate-500">No won orders last year, so there is no share to suggest - enter the split yourself.</div>');
      }

      function applyLastYearShare() {
        var store = window.RevOpsStore;
        var fy = document.getElementById('fy-select').value;
        var prev = store.getWonOrderShareByCompany(store.getPreviousFinancialYear(fy));
        var total = Number(document.getElementById('inp-company-aop').value) || 0;
        if (!prev.total || total <= 0) { alert('Enter the Total target first.'); return; }
        var mdi = Math.round(total * (prev.byCompany[AOP_MDI] || 0) / prev.total);
        document.getElementById('inp-aop-split-mdi').value = mdi;
        document.getElementById('inp-aop-split-adi').value = total - mdi;
        updateAopSplitHint();
      }

      function renderAopTopSheet(fy) {
        var aopTargets = window.RevOpsStore.getCollection('aopTargets') || [];
        var topSheetTbody = document.getElementById('aop-topsheet-tbody');
        if (!topSheetTbody) return;
        topSheetTbody.innerHTML = '';
        var employees = window.RevOpsStore.getCollection('employees') || [];
        var filteredAop = aopTargets.filter(function(a) {
          if (!a.lineItem && !a.vertical) return false;
          return fy === 'All' || (a.financialYear || '2025-26') === fy;
        });
        if (filteredAop.length === 0) {
          topSheetTbody.innerHTML = '<tr><td colspan="6" class="py-6 text-center text-slate-400">No AOP top sheet items found for selected FY (' + escapeHtml(fy) + ').</td></tr>';
          return;
        }
        filteredAop.forEach(function(item) {
          var ownerEmp = employees.find(function(e) { return e.employeeId === item.ownerEmployeeId; });
          var ownerName = ownerEmp ? ownerEmp.fullName : (item.ownerEmployeeId || 'MD');
          var ownerDesig = ownerEmp ? ownerEmp.designation : '';
          var tr = document.createElement('tr');
          tr.className = 'hover:bg-slate-50 transition-colors';
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-slate-900">${escapeHtml(item.lineItem || item.vertical || 'AOP Line')}</td>
            <td class="py-3 px-4">
              <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">${escapeHtml(item.vertical || 'Sales')}</span>
            </td>
            <td class="py-3 px-4 text-slate-600 max-w-xs truncate" title="${escapeHtml(item.subVertical || '')}">${escapeHtml(item.subVertical || '--')}</td>
            <td class="py-3 px-4 text-right font-black text-slate-900">${formatINR(item.annualTarget || 0)}</td>
            <td class="py-3 px-4">
              <div class="font-bold text-indigo-700">${escapeHtml(ownerName)} (${escapeHtml(item.ownerEmployeeId || 'E-001')})</div>
              <div class="text-[10px] text-slate-500">${escapeHtml(ownerDesig)}</div>
            </td>
            <td class="py-3 px-4 text-slate-600">
              <div class="font-medium text-slate-800 text-[11px]">${escapeHtml(item.rollupType || 'Leaf target')}</div>
              <div class="text-[10px] text-slate-400 truncate max-w-xs" title="${escapeHtml(item.splitBasis || item.notes || '')}">${escapeHtml(item.splitBasis || item.notes || '')}</div>
            </td>
          `;
          topSheetTbody.appendChild(tr);
        });
      }

      function handleSaveCompanyAop(e) {
        e.preventDefault();
        var store = window.RevOpsStore;
        var fy = document.getElementById('fy-select').value;
        if (fy === 'All') { alert('Pick one financial year (top right) before saving a target.'); return; }
        var total = Number(document.getElementById('inp-company-aop').value) || 0;
        var mdiRaw = document.getElementById('inp-aop-split-mdi').value;
        var adiRaw = document.getElementById('inp-aop-split-adi').value;

        // Work out the split (or none, if both boxes are blank).
        var mdi = null, adi = null;
        if (mdiRaw !== '' || adiRaw !== '') {
          mdi = mdiRaw === '' ? null : Number(mdiRaw);
          adi = adiRaw === '' ? null : Number(adiRaw);
          if (mdi === null) mdi = total - adi;
          if (adi === null) adi = total - mdi;
          if (mdi < 0 || adi < 0) { alert('A company share cannot be more than the Total.'); return; }
          if (Math.abs(total - (mdi + adi)) > 1) {
            alert('Measure DI share + Aditya share must add up to the Total (' + formatINR(total) + ').\nThey add up to ' + formatINR(mdi + adi) + '. Please correct and save again.');
            return;
          }
        }

        var rec = store.getAopBenchmarkRecord(fy);
        var oldSplit = rec && rec.companySplit ? rec.companySplit : {};
        var newSplit = null;
        if (mdi !== null) {
          newSplit = {};
          newSplit[AOP_MDI] = Object.assign({}, oldSplit[AOP_MDI] || {}, { total: mdi });
          newSplit[AOP_ADI] = Object.assign({}, oldSplit[AOP_ADI] || {}, { total: adi });
        }

        if (rec) {
          store.updateItem('aopTargets', rec.id, { companyTarget: total, companySplit: newSplit });
        } else {
          // Keep whatever vertical targets the page was already showing,
          // so saving a total never silently changes the vertical numbers.
          var shown = store.getAopTargets(fy, 'All').verticals;
          store.addItem('aopTargets', {
            financialYear: fy,
            companyTarget: total,
            verticalTargets: { 'Sales': shown['Sales'], 'Service/Parts': shown['Service/Parts'], 'Projects': shown['Projects'] },
            companySplit: newSplit
          });
        }

        var aopTargets = store.getCollection('aopTargets') || [];
        var companyItem = aopTargets.find(function(a) { return a.financialYear === fy && a.lineItem && a.lineItem.indexOf('Company Total') !== -1; });
        if (companyItem) store.updateItem('aopTargets', companyItem.id, { annualTarget: total });

        alert('AOP target saved for FY ' + fy + ': Total ' + formatINR(total) +
          (newSplit ? '\nMeasure DI ' + formatINR(mdi) + ' + Aditya ' + formatINR(adi) : '\n(not split between the companies yet)'));
        renderAopData();
      }

      // ---- Vertical breakdown modal: whole group, or one company ----
      function openVerticalAopModal() {
        var store = window.RevOpsStore;
        var fy = document.getElementById('fy-select').value;
        if (fy === 'All') { alert('Pick one financial year (top right) to edit vertical targets.'); return; }
        var companyId = getAopCompanyFilter();
        var label = document.getElementById('vertical-aop-modal-company');
        var vt;
        if (companyId === 'All') {
          vt = store.getAopTargets(fy, 'All').verticals;
          label.innerText = 'FY ' + fy + ' - Both companies (whole group)';
        } else {
          var t = store.getAopTargets(fy, companyId);
          if (!t.splitSet) {
            alert('First split the FY ' + fy + ' total between the companies (the "Configure Company AOP Target Benchmark" box), then set ' + aopCompanyName(companyId) + '\'s vertical targets.');
            return;
          }
          vt = t.verticals;
          label.innerText = 'FY ' + fy + ' - ' + aopCompanyName(companyId) + ' only (its target: ' + formatINR(t.company) + ')';
        }
        document.getElementById('inp-vert-sales').value = vt['Sales'] || 0;
        document.getElementById('inp-vert-service').value = vt['Service/Parts'] || 0;
        document.getElementById('inp-vert-projects').value = vt['Projects'] || 0;
        updateVerticalAopHint();
        document.getElementById('vertical-aop-modal').classList.remove('hidden');
      }

      function updateVerticalAopHint() {
        var hint = document.getElementById('vertical-aop-modal-hint');
        if (!hint) return;
        var fy = document.getElementById('fy-select').value;
        var companyId = getAopCompanyFilter();
        var sum = ['inp-vert-sales', 'inp-vert-service', 'inp-vert-projects'].reduce(function(s, id) {
          return s + (Number(document.getElementById(id).value) || 0);
        }, 0);
        var target = window.RevOpsStore.getAopTargets(fy, companyId).company;
        hint.innerText = 'The three add up to ' + formatINR(sum) + (target ? ' (target ' + formatINR(target) + (Math.abs(sum - target) > 1 ? ' - they do not match' : ' - matches') + ')' : '') + '.';
        hint.className = 'text-[11px] ' + (target && Math.abs(sum - target) > 1 ? 'text-amber-700' : 'text-slate-500');
      }

      function closeVerticalAopModal() {
        document.getElementById('vertical-aop-modal').classList.add('hidden');
      }

      function handleSaveVerticalAop(e) {
        e.preventDefault();
        var store = window.RevOpsStore;
        var fy = document.getElementById('fy-select').value;
        if (fy === 'All') return;
        var companyId = getAopCompanyFilter();
        var vt = {
          'Sales': Number(document.getElementById('inp-vert-sales').value) || 0,
          'Service/Parts': Number(document.getElementById('inp-vert-service').value) || 0,
          'Projects': Number(document.getElementById('inp-vert-projects').value) || 0
        };
        var rec = store.getAopBenchmarkRecord(fy);

        if (companyId !== 'All') {
          if (!rec || !rec.companySplit || !rec.companySplit[companyId]) { closeVerticalAopModal(); return; }
          var split = JSON.parse(JSON.stringify(rec.companySplit));
          split[companyId].verticals = vt;
          store.updateItem('aopTargets', rec.id, { companySplit: split });
          closeVerticalAopModal();
          renderAopData();
          return;
        }

        if (rec) {
          store.updateItem('aopTargets', rec.id, { verticalTargets: vt });
        } else {
          store.addItem('aopTargets', {
            financialYear: fy,
            companyTarget: store.getAopTargets(fy, 'All').company,
            verticalTargets: vt
          });
        }
        var aopTargets = store.getCollection('aopTargets') || [];
        var salesItem = aopTargets.find(function(a) { return a.financialYear === fy && a.lineItem === 'Sales Vertical Revenue'; });
        if (salesItem) store.updateItem('aopTargets', salesItem.id, { annualTarget: vt['Sales'] });
        var serviceItem = aopTargets.find(function(a) { return a.financialYear === fy && a.lineItem && a.lineItem.indexOf('Service/Parts') !== -1; });
        if (serviceItem) store.updateItem('aopTargets', serviceItem.id, { annualTarget: vt['Service/Parts'] });

        closeVerticalAopModal();
        renderAopData();
      }
