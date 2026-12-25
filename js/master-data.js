var activeMasterTab = 'products';
    var parsedCsvData = [];

    document.addEventListener('DOMContentLoaded', function() {
      if (checkAuth(['admin', 'manager', 'staff'])) {
        initMasterHub();
      }
    });

    function initMasterHub() {
      updateTabBadges();
      switchMasterTab('products');

      // Master data entry is restricted to Super Admin / Admin roles only
      // — everyone signed in can still view these lists, but only those
      // two roles can add/edit/delete/bulk-upload. Enforced for real
      // server-side in firestore.rules; this just keeps the UI honest
      // about what will actually be allowed.
      if (!canEditMasterData()) {
        var addBtn = document.getElementById('btn-add-record');
        var bulkBtn = document.getElementById('btn-bulk-upload');
        var notice = document.getElementById('master-readonly-notice');
        if (addBtn) addBtn.classList.add('hidden');
        if (bulkBtn) bulkBtn.classList.add('hidden');
        if (notice) notice.classList.remove('hidden');
      } else {
        // Go-Live "Clear Demo Data" is Super Admin / Admin only, same gate
        // as every other master-data write action.
        var dangerZone = document.getElementById('go-live-danger-zone');
        if (dangerZone) dangerZone.classList.remove('hidden');
      }

      subscribeMasterDataLiveRefresh();
    }

    // Every Master Data collection, with a live-refresh callback so this
    // page's counts/table catch up the moment Firestore delivers a change
    // made on ANY device - without this, two devices on the same account
    // can each sit frozen on their own last-synced snapshot indefinitely.
    function subscribeMasterDataLiveRefresh() {
      if (!window.RevOpsStore || typeof window.RevOpsStore.subscribeRealtimeSync !== 'function') return;
      var liveCollections = [
        'productsMaster', 'clientEquipmentMaster', 'bankDetailsMaster', 'clientsMaster',
        'projectsMaster', 'leadSourceMaster', 'industryVerticalMaster', 'projectSectorMaster',
        'verticalClassificationMaster', 'currencyMaster', 'sparePartCategoryMaster',
        'complaintCategoryMaster', 'slaResponseTierMaster', 'amcContractTierMaster',
        'pmVisitFrequencyMaster', 'amcInvoicingMilestoneMaster', 'amcContractDurationMaster',
        'companyMaster', 'hsnCodeMaster', 'componentsMaster', 'productBomLines'
      ];
      liveCollections.forEach(function(colName) {
        window.RevOpsStore.subscribeRealtimeSync(colName, function() {
          updateTabBadges();
          renderMasterTable();
        });
      });
    }

    function canEditMasterData() {
      var role = localStorage.getItem('userRole');
      return role === 'super_admin' || role === 'admin';
    }

    function updateTabBadges() {
      var prods = window.RevOpsStore.getCollection('productsMaster') || [];
      var equip = window.RevOpsStore.getCollection('clientEquipmentMaster') || [];
      var banks = window.RevOpsStore.getCollection('bankDetailsMaster') || [];
      var clients = window.RevOpsStore.getCollection('clientsMaster') || [];
      var projects = window.RevOpsStore.getCollection('projectsMaster') || [];
      var leadSources = window.RevOpsStore.getCollection('leadSourceMaster') || [];
      var industryVerticals = window.RevOpsStore.getCollection('industryVerticalMaster') || [];
      var projectSectors = window.RevOpsStore.getCollection('projectSectorMaster') || [];
      var verticalClass = window.RevOpsStore.getCollection('verticalClassificationMaster') || [];
      var currencies = window.RevOpsStore.getCollection('currencyMaster') || [];
      var sparePartCats = window.RevOpsStore.getCollection('sparePartCategoryMaster') || [];
      var complaintCats = window.RevOpsStore.getCollection('complaintCategoryMaster') || [];
      var slaPolicies = window.RevOpsStore.getCollection('slaResponseTierMaster') || [];
      var amcTiers = window.RevOpsStore.getCollection('amcContractTierMaster') || [];
      var pmFreqs = window.RevOpsStore.getCollection('pmVisitFrequencyMaster') || [];
      var amcMilestones = window.RevOpsStore.getCollection('amcInvoicingMilestoneMaster') || [];
      var contractDurations = window.RevOpsStore.getCollection('amcContractDurationMaster') || [];
      var companies = window.RevOpsStore.getCollection('companyMaster') || [];
      var hsnCodes = window.RevOpsStore.getCollection('hsnCodeMaster') || [];
      var components = window.RevOpsStore.getCollection('componentsMaster') || [];

      document.getElementById('count-products').innerText = prods.length;
      document.getElementById('count-equipment').innerText = equip.length;
      document.getElementById('count-banks').innerText = banks.length;
      document.getElementById('count-clients').innerText = clients.length;
      document.getElementById('count-projects').innerText = projects.length;
      document.getElementById('count-leadsources').innerText = leadSources.length;
      document.getElementById('count-industryverticals').innerText = industryVerticals.length;
      document.getElementById('count-projectsectors').innerText = projectSectors.length;
      document.getElementById('count-verticalclass').innerText = verticalClass.length;
      document.getElementById('count-currencies').innerText = currencies.length;
      document.getElementById('count-sparepartcategories').innerText = sparePartCats.length;
      document.getElementById('count-complaintcategories').innerText = complaintCats.length;
      document.getElementById('count-slapolicy').innerText = slaPolicies.length;
      document.getElementById('count-amctiers').innerText = amcTiers.length;
      document.getElementById('count-pmfrequency').innerText = pmFreqs.length;
      document.getElementById('count-amcmilestones').innerText = amcMilestones.length;
      document.getElementById('count-contractdurations').innerText = contractDurations.length;
      var companiesCountEl = document.getElementById('count-companies');
      if (companiesCountEl) companiesCountEl.innerText = companies.length;
      document.getElementById('count-hsncodes').innerText = hsnCodes.length;
      document.getElementById('count-components').innerText = components.length;
    }

    // Simple name-only master lists (Lead Source, Industry Vertical, Project
    // Sector, Vertical Classification) all share the same collection shape
    // ({ id, name, isActive }), so their table/form config is centralized here.
    var SIMPLE_MASTER_TABS = {
      leadsources: { collection: 'leadSourceMaster', label: 'Lead Source', idPrefix: 'lsrc' },
      industryverticals: { collection: 'industryVerticalMaster', label: 'Industry Vertical', idPrefix: 'ivert' },
      projectsectors: { collection: 'projectSectorMaster', label: 'Project Sector / Origin', idPrefix: 'psect' },
      verticalclass: { collection: 'verticalClassificationMaster', label: 'Vertical Classification', idPrefix: 'vclass' },
      sparepartcategories: { collection: 'sparePartCategoryMaster', label: 'Spare Part Category', idPrefix: 'spcat' },
      complaintcategories: { collection: 'complaintCategoryMaster', label: 'Complaint / Fault Category', idPrefix: 'ccat' },
      amctiers: { collection: 'amcContractTierMaster', label: 'AMC Contract Tier', idPrefix: 'amctier' },
      pmfrequency: { collection: 'pmVisitFrequencyMaster', label: 'PM Visit Frequency', idPrefix: 'pmfreq' },
      amcmilestones: { collection: 'amcInvoicingMilestoneMaster', label: 'AMC Invoicing Milestone', idPrefix: 'amcmile' },
      contractdurations: { collection: 'amcContractDurationMaster', label: 'Contract Duration', idPrefix: 'cdur' }
    };

    function masterCollectionNameForTab(tabKey) {
      if (tabKey === 'products') return 'productsMaster';
      if (tabKey === 'equipment') return 'clientEquipmentMaster';
      if (tabKey === 'banks') return 'bankDetailsMaster';
      if (tabKey === 'clients') return 'clientsMaster';
      if (tabKey === 'projects') return 'projectsMaster';
      if (tabKey === 'currencies') return 'currencyMaster';
      if (tabKey === 'slapolicy') return 'slaResponseTierMaster';
      if (tabKey === 'companies') return 'companyMaster';
      if (tabKey === 'hsncodes') return 'hsnCodeMaster';
      if (tabKey === 'components') return 'componentsMaster';
      if (SIMPLE_MASTER_TABS[tabKey]) return SIMPLE_MASTER_TABS[tabKey].collection;
      return null;
    }

    function getMasterRecordsForTab(tabKey) {
      var colName = masterCollectionNameForTab(tabKey);
      return colName ? (window.RevOpsStore.getCollection(colName) || []) : [];
    }

    // Builds <option> tags from a master list collection, for use inside
    // other forms (e.g. Industry Vertical / Project Sector / Vertical
    // Classification dropdowns on the Products form).
    function optionsHtmlForMaster(collectionName, selectedValue) {
      var items = (window.RevOpsStore.getCollection(collectionName) || []).filter(function(it) { return it.isActive !== false; });
      return items.map(function(it) {
        return `<option value="${escapeHtml(it.name)}" ${it.name === selectedValue ? 'selected' : ''}>${escapeHtml(it.name)}</option>`;
      }).join('');
    }

    // HSN dropdown options - unlike optionsHtmlForMaster, the option's
    // value is the pure HSN code (what GST/invoice logic elsewhere
    // expects), while the visible label also shows its description so
    // whoever's picking it can tell codes apart.
    function hsnCodeOptionsHtml(selectedCode) {
      var items = (window.RevOpsStore.getCollection('hsnCodeMaster') || []).filter(function(it) { return it.isActive !== false; });
      return items.map(function(it) {
        return `<option value="${escapeHtml(it.code)}" ${it.code === selectedCode ? 'selected' : ''}>${escapeHtml(it.code)} — ${escapeHtml(it.description || '')}</option>`;
      }).join('');
    }

    // Components dropdown for the BOM editor - same shape as optionsHtmlForMaster
    // but the value is the component's id (what productBomLines stores), not its name.
    function componentOptionsHtml() {
      var items = (window.RevOpsStore.getCollection('componentsMaster') || []).filter(function(it) { return it.isActive !== false; });
      return items.map(function(it) {
        return `<option value="${escapeHtml(it.id)}">${escapeHtml(it.name)} (${escapeHtml(it.uom || 'Nos')} @ ₹${Number(it.unitCost || 0).toLocaleString('en-IN')})</option>`;
      }).join('');
    }

    // One product's BOM lines, joined with their component master record -
    // a line whose component was since deleted from componentsMaster is
    // dropped rather than crashing on a missing lookup.
    function getProductBomLinesJoined(productId) {
      var components = window.RevOpsStore.getCollection('componentsMaster') || [];
      var lines = (window.RevOpsStore.getCollection('productBomLines') || []).filter(function(l) { return l.productId === productId; });
      return lines.map(function(l) {
        var comp = components.find(function(c) { return c.id === l.componentId; });
        if (!comp) return null;
        var qty = Number(l.quantity) || 0;
        var unitCost = Number(comp.unitCost) || 0;
        return { line: l, component: comp, qty: qty, unitCost: unitCost, lineTotal: qty * unitCost };
      }).filter(Boolean);
    }

    // Material cost roll-up for the Products Master list/Margin column -
    // null (not 0) when there are no BOM lines yet, so "no BOM entered" is
    // never confused with "this product genuinely costs nothing to build".
    function computeProductMaterialCost(productId) {
      var joined = getProductBomLinesJoined(productId);
      if (joined.length === 0) return null;
      return joined.reduce(function(sum, j) { return sum + j.lineTotal; }, 0);
    }

    // ============ Product Bill of Materials editor ============
    // A product's BOM lives in its own collection (productBomLines: one
    // row per {productId, componentId, quantity}) rather than nested
    // inside the product record - keeps each line independently
    // addable/removable/syncable, same reasoning as every other
    // one-to-many link in this app (e.g. follow-up history, audit log).
    function openProductBomModal(productId) {
      var records = window.RevOpsStore.getCollection('productsMaster') || [];
      var product = records.find(function(p) { return p.id === productId; });
      if (!product) return;

      document.getElementById('bom-modal-product-id').value = productId;
      document.getElementById('bom-modal-product-label').innerText = (product.productName || product.name || 'Product') + ' — ' + (product.technicalSpec || product.spec || '');

      var canEdit = canEditMasterData();
      document.getElementById('bom-readonly-notice').classList.toggle('hidden', canEdit);
      document.getElementById('bom-add-line-row').classList.toggle('hidden', !canEdit);

      document.getElementById('inp-bom-component').innerHTML = componentOptionsHtml();
      document.getElementById('inp-bom-qty').value = 1;

      renderProductBomModalBody();
      document.getElementById('product-bom-modal').classList.remove('hidden');
    }

    function closeProductBomModal() {
      document.getElementById('product-bom-modal').classList.add('hidden');
    }

    function renderProductBomModalBody() {
      var productId = document.getElementById('bom-modal-product-id').value;
      var canEdit = canEditMasterData();
      var joined = getProductBomLinesJoined(productId);
      var body = document.getElementById('bom-lines-table-body');
      var emptyState = document.getElementById('bom-empty-state');

      body.innerHTML = '';
      emptyState.classList.toggle('hidden', joined.length > 0);

      joined.forEach(function(j) {
        var tr = document.createElement('tr');
        tr.innerHTML = `
          <td class="py-2.5 px-3 font-semibold text-white">${escapeHtml(j.component.name)}</td>
          <td class="py-2.5 px-3 text-slate-400">${escapeHtml(j.component.uom || 'Nos')}</td>
          <td class="py-2.5 px-3 text-right text-slate-300">₹${j.unitCost.toLocaleString('en-IN')}</td>
          <td class="py-2.5 px-3 text-center">
            ${canEdit
              ? `<input type="number" min="0.001" step="0.001" value="${j.qty}" onchange="updateProductBomLineQty('${j.line.id}', this.value)" class="w-20 px-2 py-1 bg-slate-950 border border-slate-750 rounded-lg text-xs text-white text-center" />`
              : `<span>${j.qty}</span>`}
          </td>
          <td class="py-2.5 px-3 text-right font-bold text-emerald-400">₹${j.lineTotal.toLocaleString('en-IN')}</td>
          <td class="py-2.5 px-3 text-center">
            ${canEdit ? `<button onclick="removeProductBomLine('${j.line.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg"><i class="fa-solid fa-trash-can"></i></button>` : ''}
          </td>
        `;
        body.appendChild(tr);
      });

      var total = joined.reduce(function(sum, j) { return sum + j.lineTotal; }, 0);
      document.getElementById('bom-total-cost').innerText = '₹' + total.toLocaleString('en-IN');
    }

    function addProductBomLine() {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can edit a product's Bill of Materials.");
        return;
      }
      var productId = document.getElementById('bom-modal-product-id').value;
      var componentId = document.getElementById('inp-bom-component').value;
      var qty = Number(document.getElementById('inp-bom-qty').value);
      if (!componentId) {
        alert("Please select a component first (or add one under the Components / Raw Materials tab if the list is empty).");
        return;
      }
      if (!qty || qty <= 0) {
        alert("Please enter a quantity greater than 0.");
        return;
      }

      var existingLines = (window.RevOpsStore.getCollection('productBomLines') || []).filter(function(l) { return l.productId === productId; });
      var already = existingLines.find(function(l) { return l.componentId === componentId; });
      if (already) {
        alert("This component is already on the BOM — adjust its quantity in the table instead of adding it twice.");
        return;
      }

      var line = { id: 'bomline_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4), productId: productId, componentId: componentId, quantity: qty };
      window.RevOpsStore.saveRecord('productBomLines', line);

      document.getElementById('inp-bom-qty').value = 1;
      renderProductBomModalBody();
      renderMasterTable();
    }

    function updateProductBomLineQty(lineId, newQtyStr) {
      if (!canEditMasterData()) return;
      var qty = Number(newQtyStr);
      if (!qty || qty <= 0) {
        alert("Quantity must be greater than 0.");
        renderProductBomModalBody();
        return;
      }
      var lines = window.RevOpsStore.getCollection('productBomLines') || [];
      var line = lines.find(function(l) { return l.id === lineId; });
      if (!line) return;
      line.quantity = qty;
      window.RevOpsStore.saveRecord('productBomLines', line);
      renderProductBomModalBody();
      renderMasterTable();
    }

    function removeProductBomLine(lineId) {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can edit a product's Bill of Materials.");
        return;
      }
      window.RevOpsStore.deleteItem('productBomLines', lineId);
      renderProductBomModalBody();
      renderMasterTable();
    }

    function deleteMasterRecord(id) {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can delete master records.");
        return;
      }
      var colName = masterCollectionNameForTab(activeMasterTab);
      if (!colName) return;
      if (!confirm("Delete this master record? This cannot be undone, and any place that already references it (existing leads, quotes, orders, invoices) will keep the value it already has.")) return;
      window.RevOpsStore.deleteItem(colName, id);
      updateTabBadges();
      renderMasterTable();
    }

    function switchMasterTab(tabKey) {
      activeMasterTab = tabKey;
      
      document.querySelectorAll('.master-tab-btn').forEach(function(btn) {
        btn.classList.remove('active', 'bg-slate-900/90', 'border-indigo-500/60', 'shadow-lg', 'shadow-indigo-950/40');
        btn.classList.add('bg-slate-900/40', 'border-slate-800');
      });

      var activeBtn = document.getElementById('tab-btn-' + tabKey);
      if (activeBtn) {
        activeBtn.classList.remove('bg-slate-900/40', 'border-slate-800');
        activeBtn.classList.add('active', 'bg-slate-900/90', 'border-indigo-500/60', 'shadow-lg', 'shadow-indigo-950/40');
      }

      var vertFilter = document.getElementById('master-vertical-filter');
      if (tabKey === 'products') {
        vertFilter.classList.remove('hidden');
      } else {
        vertFilter.classList.add('hidden');
      }

      renderMasterTable();
    }

    function renderMasterTable() {
      var header = document.getElementById('master-table-header');
      var body = document.getElementById('master-table-body');
      var emptyState = document.getElementById('master-empty-state');
      var countLabel = document.getElementById('filtered-count-label');
      var searchQuery = (document.getElementById('master-search-input').value || '').toLowerCase();
      var vertFilter = document.getElementById('master-vertical-filter').value;

      header.innerHTML = '';
      body.innerHTML = '';

      var records = [];
      records = getMasterRecordsForTab(activeMasterTab);

      var filtered = records.filter(function(r) {
        if (activeMasterTab === 'products' && vertFilter !== 'all' && r.vertical !== vertFilter) {
          return false;
        }
        var fullStr = JSON.stringify(r).toLowerCase();
        return fullStr.includes(searchQuery);
      });

      countLabel.innerText = "Showing " + filtered.length + " records";

      if (filtered.length === 0) {
        emptyState.classList.remove('hidden');
        return;
      }
      emptyState.classList.add('hidden');

      if (activeMasterTab === 'products') {
        var showMargin = canEditMasterData();
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Vertical</th>
            <th class="py-3 px-4">Product Name</th>
            <th class="py-3 px-4">Unique Technical Specification</th>
            <th class="py-3 px-4 text-center">HSN Code</th>
            <th class="py-3 px-4 text-right">Standard Price (₹)</th>
            <th class="py-3 px-4 text-right">Material Cost (₹)</th>
            ${showMargin ? '<th class="py-3 px-4 text-right">Margin (₹)</th>' : ''}
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(p) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          var materialCost = computeProductMaterialCost(p.id);
          var salePrice = Number(p.unitPrice || p.price || 0);
          var marginCellHtml = '';
          if (showMargin) {
            var margin = materialCost === null ? null : (salePrice - materialCost);
            var marginColorClass = margin === null ? 'text-slate-600' : (margin < 0 ? 'text-rose-400' : 'text-emerald-400');
            marginCellHtml = `<td class="py-3 px-4 text-right font-black ${marginColorClass}">${margin === null ? '—' : '₹' + margin.toLocaleString('en-IN')}</td>`;
          }
          tr.innerHTML = `
            <td class="py-3 px-4"><span class="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-indigo-950 text-indigo-300 border border-indigo-800/60">${escapeHtml(p.vertical || 'Projects')}</span></td>
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(p.productName || p.name)}</td>
            <td class="py-3 px-4 text-slate-300">${escapeHtml(p.technicalSpec || p.spec || '')}</td>
            <td class="py-3 px-4 text-center font-mono text-amber-400">${escapeHtml(p.hsnCode || p.hsn || '90318000')}</td>
            <td class="py-3 px-4 text-right font-black text-emerald-400">₹${salePrice.toLocaleString('en-IN')}</td>
            <td class="py-3 px-4 text-right font-semibold text-slate-300">${materialCost === null ? '—' : '₹' + materialCost.toLocaleString('en-IN')}</td>
            ${marginCellHtml}
            <td class="py-3 px-4 text-center">
              <button onclick="openProductBomModal('${p.id}')" class="p-1.5 bg-slate-800 hover:bg-fuchsia-900/60 text-fuchsia-400 rounded-lg" title="View/Edit Bill of Materials"><i class="fa-solid fa-gears"></i></button>
              <button onclick="editMasterRecord('${p.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg ml-1"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${p.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'equipment') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Client / Organization</th>
            <th class="py-3 px-4">Equipment Model</th>
            <th class="py-3 px-4 font-mono">Serial Number</th>
            <th class="py-3 px-4">Site Location</th>
            <th class="py-3 px-4 text-center">Warranty / AMC Expiry</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(eq) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(eq.customerName)}</td>
            <td class="py-3 px-4 text-slate-200">${escapeHtml(eq.modelName || eq.equipmentModel)}</td>
            <td class="py-3 px-4 font-mono text-indigo-300">${escapeHtml(eq.serialNumber)}</td>
            <td class="py-3 px-4 text-slate-400">${escapeHtml(eq.location || eq.siteLocation || 'Plant')}</td>
            <td class="py-3 px-4 text-center text-amber-400 font-semibold">${escapeHtml(eq.warrantyExpiry || eq.amcExpiry || eq.expiryDate || 'Active')}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${eq.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${eq.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'banks') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Bank Name & Branch</th>
            <th class="py-3 px-4">Company</th>
            <th class="py-3 px-4 font-mono">Account Number</th>
            <th class="py-3 px-4 font-mono text-center">IFSC Code</th>
            <th class="py-3 px-4 text-center">Account Type</th>
            <th class="py-3 px-4">Beneficiary Name</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(b) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(b.bankName)} <span class="text-slate-400 text-[10px] block">${escapeHtml(b.branch || 'Main Branch')}</span></td>
            <td class="py-3 px-4 text-slate-200">${escapeHtml(window.RevOpsStore.getCompanyLetterhead(b.companyId).name)}${b.isDefault ? ' <span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-indigo-950 text-indigo-300 border border-indigo-800/60">DEFAULT</span>' : ''}</td>
            <td class="py-3 px-4 font-mono text-indigo-300 font-bold">${escapeHtml(b.accountNumber)}</td>
            <td class="py-3 px-4 text-center font-mono text-amber-400">${escapeHtml(b.ifscCode)}</td>
            <td class="py-3 px-4 text-center"><span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-800/60">${escapeHtml(b.accountType || 'Current')}</span></td>
            <td class="py-3 px-4 text-slate-300">${escapeHtml(b.beneficiaryName || (window.RevOpsStore.getCompanyById(b.companyId).tradeName || '').toUpperCase())}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${b.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${b.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'companies') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Company</th>
            <th class="py-3 px-4">Legal / Trade Name</th>
            <th class="py-3 px-4 font-mono text-center">GSTIN</th>
            <th class="py-3 px-4">Registered Address</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(c) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(c.name)} <span class="text-slate-400 text-[10px] block">${escapeHtml(c.constitution || '')}</span></td>
            <td class="py-3 px-4 text-slate-300">${escapeHtml(c.tradeName || c.legalName || '')}</td>
            <td class="py-3 px-4 text-center font-mono text-amber-400">${escapeHtml(c.gstin || '')}</td>
            <td class="py-3 px-4 text-slate-400 text-[11px]">${escapeHtml(c.address || '')}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${c.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${c.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'clients') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Client Name</th>
            <th class="py-3 px-4 font-mono">GSTIN</th>
            <th class="py-3 px-4">Primary Contact</th>
            <th class="py-3 px-4">City / State</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(c) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(c.clientName || c.name)}</td>
            <td class="py-3 px-4 font-mono text-indigo-300">${escapeHtml(c.gstin || 'N/A')}</td>
            <td class="py-3 px-4 text-slate-300">${escapeHtml(c.contactPerson || '')} <span class="text-slate-500 text-[10px] block">${escapeHtml([c.phone, c.email].filter(Boolean).join(' • '))}</span></td>
            <td class="py-3 px-4 text-slate-400">${escapeHtml(c.city || 'India')}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${c.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${c.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'projects') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4 font-mono">Project Code</th>
            <th class="py-3 px-4">Project Name & Client</th>
            <th class="py-3 px-4">Vertical</th>
            <th class="py-3 px-4 text-right">Budget (₹)</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(pr) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-mono text-indigo-300 font-bold">${escapeHtml(pr.projectCode || pr.id)}</td>
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(pr.projectName)} <span class="text-slate-400 text-[10px] block">${escapeHtml(pr.clientName || '')}</span></td>
            <td class="py-3 px-4"><span class="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-indigo-950 text-indigo-300 border border-indigo-800/60">${escapeHtml(pr.vertical || 'Projects')}</span></td>
            <td class="py-3 px-4 text-right font-black text-emerald-400">₹${Number(pr.budget || 0).toLocaleString('en-IN')}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${pr.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${pr.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'currencies') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4 font-mono">Code</th>
            <th class="py-3 px-4">Currency Name</th>
            <th class="py-3 px-4 text-center">Symbol</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(cu) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-mono font-bold text-indigo-300">${escapeHtml(cu.code || '')}</td>
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(cu.name || '')}</td>
            <td class="py-3 px-4 text-center text-emerald-400 font-black">${escapeHtml(cu.symbol || '')}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${cu.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${cu.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'hsncodes') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4 font-mono">HSN Code</th>
            <th class="py-3 px-4">Description</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(h) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-mono font-bold text-amber-300">${escapeHtml(h.code || '')}</td>
            <td class="py-3 px-4 text-white">${escapeHtml(h.description || '')}</td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${h.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${h.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'components') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Component / Raw Material</th>
            <th class="py-3 px-4">Spec</th>
            <th class="py-3 px-4 text-center">UOM</th>
            <th class="py-3 px-4 text-right">Unit Cost (₹)</th>
            <th class="py-3 px-4 text-center">Status</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(c) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(c.name || '')}</td>
            <td class="py-3 px-4 text-slate-300">${escapeHtml(c.spec || '')}</td>
            <td class="py-3 px-4 text-center text-slate-300">${escapeHtml(c.uom || 'Nos')}</td>
            <td class="py-3 px-4 text-right font-black text-emerald-400">₹${Number(c.unitCost || 0).toLocaleString('en-IN')}</td>
            <td class="py-3 px-4 text-center">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${c.isActive === false ? 'bg-slate-800 text-slate-400' : 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'}">${c.isActive === false ? 'Inactive' : 'Active'}</span>
            </td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${c.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${c.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (activeMasterTab === 'slapolicy') {
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">Severity Level</th>
            <th class="py-3 px-4 text-center">Target Response Window</th>
            <th class="py-3 px-4">Description</th>
            <th class="py-3 px-4 text-center">Status</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(s) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(s.name || '')}</td>
            <td class="py-3 px-4 text-center font-black text-rose-400">${escapeHtml(s.slaWindow || (s.slaDays !== undefined && s.slaDays !== null ? (s.slaDays === 0 ? 'Same Day' : s.slaDays + (s.slaDays === 1 ? ' Day' : ' Days')) : ''))}</td>
            <td class="py-3 px-4 text-slate-400 text-[11px]">${escapeHtml(s.description || '')}</td>
            <td class="py-3 px-4 text-center">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${s.isActive === false ? 'bg-slate-800 text-slate-400' : 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'}">${s.isActive === false ? 'Inactive' : 'Active'}</span>
            </td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${s.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${s.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      } else if (SIMPLE_MASTER_TABS[activeMasterTab]) {
        var simpleLabel = SIMPLE_MASTER_TABS[activeMasterTab].label;
        header.innerHTML = `
          <tr>
            <th class="py-3 px-4">${escapeHtml(simpleLabel)}</th>
            <th class="py-3 px-4 text-center">Status</th>
            <th class="py-3 px-4 text-center">Actions</th>
          </tr>
        `;
        filtered.forEach(function(item) {
          var tr = document.createElement('tr');
          tr.className = "hover:bg-slate-800/40 transition-colors";
          tr.innerHTML = `
            <td class="py-3 px-4 font-bold text-white">${escapeHtml(item.name || '')}</td>
            <td class="py-3 px-4 text-center">
              <span class="px-2 py-0.5 rounded text-[10px] font-bold ${item.isActive === false ? 'bg-slate-800 text-slate-400' : 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'}">${item.isActive === false ? 'Inactive' : 'Active'}</span>
            </td>
            <td class="py-3 px-4 text-center">
              <button onclick="editMasterRecord('${item.id}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteMasterRecord('${item.id}')" class="p-1.5 bg-slate-800 hover:bg-rose-900/60 text-rose-400 rounded-lg ml-1"><i class="fa-solid fa-trash-can"></i></button>
            </td>
          `;
          body.appendChild(tr);
        });
      }
    }

    function filterMasterTable() {
      renderMasterTable();
    }

    function openAddSingleModal(recordData) {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can add or edit master records.");
        return;
      }
      var modal = document.getElementById('single-record-modal');
      var container = document.getElementById('dynamic-form-fields');
      document.getElementById('rec-doc-id').value = recordData ? recordData.id : '';

      var titles = {
        'products': 'Product & Technical Spec',
        'equipment': 'Client Installed Equipment',
        'banks': 'Company Bank Account',
        'clients': 'Client Organization',
        'projects': 'Turnkey Automation Project',
        'currencies': 'Currency',
        'slapolicy': 'SLA Response Policy',
        'companies': 'Company (Legal Entity)',
        'hsncodes': 'HSN Code',
        'components': 'Component / Raw Material'
      };
      Object.keys(SIMPLE_MASTER_TABS).forEach(function(k) { titles[k] = SIMPLE_MASTER_TABS[k].label; });

      document.getElementById('single-modal-title').innerHTML = `<i class="fa-solid fa-database text-indigo-400"></i> <span>${recordData ? 'Edit' : 'Add'} ${titles[activeMasterTab]}</span>`;
      container.innerHTML = '';

      if (activeMasterTab === 'products') {
        var d = recordData || {};
        container.innerHTML = `
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Project Sector / Origin</label>
            <select id="inp-rec-projectsector" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-semibold text-white">
              <option value="">-- Any --</option>
              ${optionsHtmlForMaster('projectSectorMaster', d.projectSector)}
            </select>
          </div>
          <p class="text-[10px] text-slate-400">Project Sector / Origin is descriptive only (which industry this product serves). Vertical Classification below is what actually determines which products appear on the Add Lead form.</p>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Vertical Classification *</label>
            <select id="inp-rec-vertical" required class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-semibold text-white">
              ${optionsHtmlForMaster('verticalClassificationMaster', d.vertical)}
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Product Name *</label>
            <input type="text" id="inp-rec-name" required value="${escapeHtml(d.productName || d.name || '')}" placeholder="e.g. Dynamic In-Motion Train Weigher (IMW-500)" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Unique Technical Specification *</label>
            <textarea id="inp-rec-spec" required rows="2" placeholder="e.g. 200T Capacity, High-Speed Pitless, Metrology Grade Accuracy 0.2%" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white">${escapeHtml(d.technicalSpec || d.spec || '')}</textarea>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">HSN Code *</label>
              <select id="inp-rec-hsn" required class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono text-white">
                <option value="">-- Select HSN Code --</option>
                ${hsnCodeOptionsHtml(d.hsnCode || d.hsn || '90318000')}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Base Price (₹)</label>
              <input type="number" id="inp-rec-price" value="${d.unitPrice || d.price || 0}" placeholder="4500000" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-bold text-white" />
            </div>
          </div>
        `;
      } else if (activeMasterTab === 'equipment') {
        var d = recordData || {};
        container.innerHTML = `
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Customer / Organization Name *</label>
            <input type="text" id="inp-rec-customer" required value="${escapeHtml(d.customerName || '')}" placeholder="JSW Steel Limited" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Equipment Model *</label>
              <input type="text" id="inp-rec-model" required value="${escapeHtml(d.modelName || d.equipmentModel || '')}" placeholder="IMW-500 Train Weigher" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Serial Number *</label>
              <input type="text" id="inp-rec-serial" required value="${escapeHtml(d.serialNumber || '')}" placeholder="SN-2025-IMW-099" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono text-white" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Site / Plant Location</label>
              <input type="text" id="inp-rec-loc" value="${escapeHtml(d.location || d.siteLocation || '')}" placeholder="Toranagallu, Vijayanagar" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Warranty / AMC Expiry</label>
              <input type="date" id="inp-rec-expiry" value="${d.warrantyExpiry || d.amcExpiry || d.expiryDate || ''}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
        `;
      } else if (activeMasterTab === 'banks') {
        var d = recordData || {};
        var bankCoId = d.companyId || window.RevOpsStore.getDefaultCompanyId();
        var bankCos = (window.RevOpsStore.getCollection('companyMaster') || []).filter(function(c) { return c && c.id; });
        if (!bankCos.length) bankCos = [{ id: 'company_measuredi' }, { id: 'company_aditya' }];
        container.innerHTML = `
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Company *</label>
              <select id="inp-rec-bankco" data-no-search="true" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white">
                ${bankCos.map(function(c) { return '<option value="' + escapeHtml(c.id) + '"' + (c.id === bankCoId ? ' selected' : '') + '>' + escapeHtml(window.RevOpsStore.getCompanyLetterhead(c.id).name) + '</option>'; }).join('')}
              </select>
            </div>
            <label class="flex items-end gap-2 pb-2 text-xs text-slate-300 cursor-pointer">
              <input type="checkbox" id="inp-rec-bankdefault" ${d.isDefault ? 'checked' : ''} class="w-4 h-4" />
              Default account for this company (printed on its invoices, quotations, reminders)
            </label>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Bank Name *</label>
            <input type="text" id="inp-rec-bank" required value="${escapeHtml(d.bankName || '')}" placeholder="HDFC Bank Ltd" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Account Number *</label>
              <input type="text" id="inp-rec-acnum" required value="${escapeHtml(d.accountNumber || '')}" placeholder="50200088992211" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">IFSC Code *</label>
              <input type="text" id="inp-rec-ifsc" required value="${escapeHtml(d.ifscCode || '')}" placeholder="HDFC0001234" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono uppercase text-white" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Branch Name</label>
              <input type="text" id="inp-rec-branch" value="${escapeHtml(d.branch || '')}" placeholder="Anna Nagar, Chennai" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Beneficiary Name</label>
              <input type="text" id="inp-rec-bene" value="${escapeHtml(d.beneficiaryName || (window.RevOpsStore.getCompanyById(bankCoId).tradeName || '').toUpperCase())}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
        `;
      } else if (activeMasterTab === 'companies') {
        var d = recordData || {};
        container.innerHTML = `
          <p class="text-[10px] text-slate-400 -mt-1 mb-1">Selected once on a Lead / Service Lead and carried through every downstream document - name, GSTIN, address and logo shown here appear on every Quotation, Order, Invoice, Service Ticket and AMC document raised under this company.</p>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Display Name *</label>
            <input type="text" id="inp-rec-coname" required value="${escapeHtml(d.name || '')}" placeholder="e.g. Measure DI" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Trade Name (shown on documents) *</label>
              <input type="text" id="inp-rec-cotrade" required value="${escapeHtml(d.tradeName || '')}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">GSTIN *</label>
              <input type="text" id="inp-rec-cogstin" required value="${escapeHtml(d.gstin || '')}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono uppercase text-white" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Legal Name (as per GST registration) *</label>
            <input type="text" id="inp-rec-colegal" required value="${escapeHtml(d.legalName || '')}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Registered Address *</label>
            <textarea id="inp-rec-coaddr" required rows="2" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white">${escapeHtml(d.address || '')}</textarea>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Constitution</label>
              <input type="text" id="inp-rec-coconst" value="${escapeHtml(d.constitution || '')}" placeholder="Private Limited Company / Proprietorship" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Proprietor Name (if applicable)</label>
              <input type="text" id="inp-rec-coprop" value="${escapeHtml(d.proprietorName || '')}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Document Number Code *</label>
              <input type="text" id="inp-rec-conumcode" required maxlength="6" value="${escapeHtml(d.numberCode || '')}" placeholder="e.g. MDI, ADI" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono uppercase text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Logo Path</label>
              <input type="text" id="inp-rec-cologo" value="${escapeHtml(d.logoPath || '')}" placeholder="/img/logo-xxx.jpg" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono text-white" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">CIN (if applicable)</label>
              <input type="text" id="inp-rec-cocin" value="${escapeHtml(d.cin || '')}" placeholder="Corporate Identity Number, if incorporated" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono uppercase text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Print Signatory Title</label>
              <input type="text" id="inp-rec-cosigtitle" value="${escapeHtml(d.signatoryTitle || '')}" placeholder="Managing Director & CEO / Proprietor" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Print Signatory Name</label>
            <input type="text" id="inp-rec-cosigname" value="${escapeHtml(d.signatoryName || '')}" placeholder="Name shown under the signature on Quotations/Invoices" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <p class="text-[10px] text-slate-500">Document Number Code prefixes this company's own Lead/Quotation/Order/Invoice number series, so the two companies never share or collide on numbering. Logo Path is the image file already placed in the app (ask your developer to add a new one for any company beyond these two).</p>
        `;
      } else if (activeMasterTab === 'clients') {
        var d = recordData || {};
        container.innerHTML = `
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Client / Company Name *</label>
            <input type="text" id="inp-rec-clname" required value="${escapeHtml(d.clientName || d.name || '')}" placeholder="Tata Steel Limited" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">GSTIN</label>
              <input type="text" id="inp-rec-clgst" value="${escapeHtml(d.gstin || '')}" placeholder="33AAAAA0000A1Z5" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono uppercase text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">City / Location</label>
              <input type="text" id="inp-rec-clcity" value="${escapeHtml(d.city || '')}" placeholder="Jamshedpur" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Contact Person</label>
              <input type="text" id="inp-rec-clcontact" value="${escapeHtml(d.contactPerson || '')}" placeholder="Mr. Rajesh" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Contact Phone / Mobile</label>
              <input type="text" id="inp-rec-clphone" value="${escapeHtml(d.phone || '')}" placeholder="9840112233" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Email</label>
            <input type="email" id="inp-rec-clemail" value="${escapeHtml(d.email || '')}" placeholder="procurement@tatasteel.com" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
        `;
      } else if (activeMasterTab === 'projects') {
        var d = recordData || {};
        container.innerHTML = `
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Project Name *</label>
            <input type="text" id="inp-rec-prjname" required value="${escapeHtml(d.projectName || '')}" placeholder="JSW Slag Yard RFID Dynamic Weigher" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Project Code *</label>
              <input type="text" id="inp-rec-prjcode" required value="${escapeHtml(d.projectCode || '')}" placeholder="PRJ-JSW-09" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Client Name</label>
              <input type="text" id="inp-rec-prjclient" value="${escapeHtml(d.clientName || '')}" placeholder="JSW Steel Ltd" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Vertical</label>
              <select id="inp-rec-prjvertical" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white">
                ${optionsHtmlForMaster('verticalClassificationMaster', d.vertical)}
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Total Budget (₹)</label>
              <input type="number" id="inp-rec-prjbudget" value="${d.budget || 0}" placeholder="2800000" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-bold text-white" />
            </div>
          </div>
        `;
      } else if (activeMasterTab === 'currencies') {
        var d = recordData || {};
        container.innerHTML = `
          <div class="grid grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Code *</label>
              <input type="text" id="inp-rec-curcode" required maxlength="3" value="${escapeHtml(d.code || '')}" placeholder="INR" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono uppercase text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Name *</label>
              <input type="text" id="inp-rec-curname" required value="${escapeHtml(d.name || '')}" placeholder="Indian Rupee" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Symbol *</label>
              <input type="text" id="inp-rec-cursymbol" required value="${escapeHtml(d.symbol || '')}" placeholder="₹" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-bold text-white" />
            </div>
          </div>
        `;
      } else if (activeMasterTab === 'hsncodes') {
        var d = recordData || {};
        container.innerHTML = `
          <div class="p-2.5 bg-indigo-950/30 border border-indigo-800/50 rounded-xl text-[11px] text-indigo-200">
            This list feeds the HSN Code dropdown on every Product/Project Master entry (required there) and the optional HSN Code picker on Leads — editing it changes what's offered everywhere at once.
          </div>
          <div class="grid grid-cols-3 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">HSN Code *</label>
              <input type="text" id="inp-rec-hsncode" required value="${escapeHtml(d.code || '')}" placeholder="8423" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-mono text-white" />
            </div>
            <div class="col-span-2">
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Description *</label>
              <input type="text" id="inp-rec-hsndesc" required value="${escapeHtml(d.description || '')}" placeholder="Weighing machinery" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
        `;
      } else if (activeMasterTab === 'components') {
        var d = recordData || {};
        container.innerHTML = `
          <div class="p-2.5 bg-fuchsia-950/30 border border-fuchsia-800/50 rounded-xl text-[11px] text-fuchsia-200">
            Feeds the Component picker in every Product's Bill of Materials — Unit Cost here is what drives each product's Material Cost roll-up, so keep it current.
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Component / Raw Material Name *</label>
            <input type="text" id="inp-rec-compname" required value="${escapeHtml(d.name || '')}" placeholder="e.g. 50-Ton Shear Beam Load Cell" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Spec</label>
            <input type="text" id="inp-rec-compspec" value="${escapeHtml(d.spec || '')}" placeholder="e.g. Stainless Steel IP68 3mV/V Class C3" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Unit of Measure *</label>
              <input type="text" id="inp-rec-compuom" required value="${escapeHtml(d.uom || 'Nos')}" placeholder="Nos / Kg / Mtr / Set" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Unit Cost (₹) *</label>
              <input type="number" id="inp-rec-compcost" required min="0" step="0.01" value="${d.unitCost || 0}" placeholder="4500" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs font-bold text-white" />
            </div>
          </div>
          <div>
            <label class="flex items-center space-x-2 cursor-pointer">
              <input type="checkbox" id="inp-rec-compactive" ${d.isActive === false ? '' : 'checked'} class="w-4 h-4" />
              <span class="text-xs font-semibold text-slate-300">Active (uncheck to hide from BOM picker without deleting it)</span>
            </label>
          </div>
        `;
      } else if (activeMasterTab === 'slapolicy') {
        var d = recordData || {};
        container.innerHTML = `
          <div class="p-2.5 bg-rose-950/30 border border-rose-800/50 rounded-xl text-[11px] text-rose-200">
            Shared by the Service Ticket severity dropdown (and its due-date calculation), AMC Monitoring's "SLA Breakdown Response", and AMC Quotes' "Target Breakdown Response SLA" — editing this changes it everywhere at once.
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Severity Level Name *</label>
              <input type="text" id="inp-rec-slaname" required value="${escapeHtml(d.name || '')}" placeholder="Critical" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
            <div>
              <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Target Response (Days) *</label>
              <input type="number" id="inp-rec-sladays" required min="0" step="1" value="${d.slaDays !== undefined && d.slaDays !== null ? d.slaDays : ''}" placeholder="0 = same day" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
            </div>
          </div>
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Description / When to Use</label>
            <input type="text" id="inp-rec-sladesc" value="${escapeHtml(d.description || '')}" placeholder="Plant-stopping breakdown / safety-critical — emergency callout." class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div>
            <label class="flex items-center space-x-2 cursor-pointer">
              <input type="checkbox" id="inp-rec-slaactive" ${d.isActive === false ? '' : 'checked'} class="w-4 h-4" />
              <span class="text-xs font-semibold text-slate-300">Active (uncheck to hide from dropdowns without deleting it)</span>
            </label>
          </div>
        `;
      } else if (SIMPLE_MASTER_TABS[activeMasterTab]) {
        var d = recordData || {};
        var simpleLabel = SIMPLE_MASTER_TABS[activeMasterTab].label;
        container.innerHTML = `
          <div>
            <label class="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">${escapeHtml(simpleLabel)} Name *</label>
            <input type="text" id="inp-rec-simplename" required value="${escapeHtml(d.name || '')}" placeholder="e.g. ${escapeHtml(simpleLabel)}" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white" />
          </div>
          <div>
            <label class="flex items-center space-x-2 cursor-pointer">
              <input type="checkbox" id="inp-rec-simpleactive" ${d.isActive === false ? '' : 'checked'} class="w-4 h-4" />
              <span class="text-xs font-semibold text-slate-300">Active (uncheck to hide from dropdowns without deleting it)</span>
            </label>
          </div>
        `;
      }

      modal.classList.remove('hidden');
    }

    function closeSingleModal() {
      document.getElementById('single-record-modal').classList.add('hidden');
    }

    function editMasterRecord(id) {
      var records = [];
      records = getMasterRecordsForTab(activeMasterTab);

      var r = records.find(function(item) { return item.id === id; });
      if (r) openAddSingleModal(r);
    }

    function handleSaveSingleRecord(e) {
      e.preventDefault();
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can save master records.");
        return;
      }
      var docId = document.getElementById('rec-doc-id').value;

      var colName = 'productsMaster';
      var recordObj = {};

      if (activeMasterTab === 'products') {
        colName = 'productsMaster';
        recordObj = {
          id: docId || ('prod_' + Date.now()),
          vertical: document.getElementById('inp-rec-vertical').value,
          projectSector: document.getElementById('inp-rec-projectsector').value || '',
          productName: document.getElementById('inp-rec-name').value.trim(),
          name: document.getElementById('inp-rec-name').value.trim(),
          technicalSpec: document.getElementById('inp-rec-spec').value.trim(),
          spec: document.getElementById('inp-rec-spec').value.trim(),
          hsnCode: document.getElementById('inp-rec-hsn').value.trim(),
          hsn: document.getElementById('inp-rec-hsn').value.trim(),
          unitPrice: Number(document.getElementById('inp-rec-price').value) || 0,
          price: Number(document.getElementById('inp-rec-price').value) || 0
        };
      } else if (activeMasterTab === 'equipment') {
        colName = 'clientEquipmentMaster';
        recordObj = {
          id: docId || ('equip_' + Date.now()),
          customerName: document.getElementById('inp-rec-customer').value.trim(),
          modelName: document.getElementById('inp-rec-model').value.trim(),
          equipmentModel: document.getElementById('inp-rec-model').value.trim(),
          serialNumber: document.getElementById('inp-rec-serial').value.trim(),
          location: document.getElementById('inp-rec-loc').value.trim(),
          siteLocation: document.getElementById('inp-rec-loc').value.trim(),
          warrantyExpiry: document.getElementById('inp-rec-expiry').value,
          // Warranty Management reads expiryDate specifically for its
          // countdown/status badge — keep it in sync with this same field.
          expiryDate: document.getElementById('inp-rec-expiry').value
        };
      } else if (activeMasterTab === 'banks') {
        colName = 'bankDetailsMaster';
        recordObj = {
          id: docId || ('bank_' + Date.now()),
          bankName: document.getElementById('inp-rec-bank').value.trim(),
          accountNumber: document.getElementById('inp-rec-acnum').value.trim(),
          ifscCode: document.getElementById('inp-rec-ifsc').value.trim().toUpperCase(),
          branch: document.getElementById('inp-rec-branch').value.trim(),
          beneficiaryName: document.getElementById('inp-rec-bene').value.trim(),
          accountType: 'Current Account',
          companyId: document.getElementById('inp-rec-bankco').value,
          isDefault: document.getElementById('inp-rec-bankdefault').checked
        };
      } else if (activeMasterTab === 'companies') {
        colName = 'companyMaster';
        recordObj = {
          id: docId || ('company_' + Date.now()),
          name: document.getElementById('inp-rec-coname').value.trim(),
          tradeName: document.getElementById('inp-rec-cotrade').value.trim(),
          legalName: document.getElementById('inp-rec-colegal').value.trim(),
          gstin: document.getElementById('inp-rec-cogstin').value.trim().toUpperCase(),
          address: document.getElementById('inp-rec-coaddr').value.trim(),
          constitution: document.getElementById('inp-rec-coconst').value.trim(),
          proprietorName: document.getElementById('inp-rec-coprop').value.trim(),
          numberCode: document.getElementById('inp-rec-conumcode').value.trim().toUpperCase(),
          logoPath: document.getElementById('inp-rec-cologo').value.trim(),
          cin: document.getElementById('inp-rec-cocin').value.trim().toUpperCase(),
          signatoryTitle: document.getElementById('inp-rec-cosigtitle').value.trim(),
          signatoryName: document.getElementById('inp-rec-cosigname').value.trim()
        };
      } else if (activeMasterTab === 'clients') {
        colName = 'clientsMaster';
        recordObj = {
          id: docId || ('client_' + Date.now()),
          clientName: document.getElementById('inp-rec-clname').value.trim(),
          name: document.getElementById('inp-rec-clname').value.trim(),
          gstin: document.getElementById('inp-rec-clgst').value.trim().toUpperCase(),
          city: document.getElementById('inp-rec-clcity').value.trim(),
          contactPerson: document.getElementById('inp-rec-clcontact').value.trim(),
          phone: document.getElementById('inp-rec-clphone').value.trim(),
          email: document.getElementById('inp-rec-clemail').value.trim()
        };
      } else if (activeMasterTab === 'projects') {
        colName = 'projectsMaster';
        recordObj = {
          id: docId || ('prj_' + Date.now()),
          projectName: document.getElementById('inp-rec-prjname').value.trim(),
          projectCode: document.getElementById('inp-rec-prjcode').value.trim(),
          clientName: document.getElementById('inp-rec-prjclient').value.trim(),
          vertical: document.getElementById('inp-rec-prjvertical').value,
          budget: Number(document.getElementById('inp-rec-prjbudget').value) || 0
        };
      } else if (activeMasterTab === 'currencies') {
        colName = 'currencyMaster';
        recordObj = {
          id: docId || ('currencyMaster_' + Date.now()),
          code: document.getElementById('inp-rec-curcode').value.trim().toUpperCase(),
          name: document.getElementById('inp-rec-curname').value.trim(),
          symbol: document.getElementById('inp-rec-cursymbol').value.trim(),
          isActive: true
        };
      } else if (activeMasterTab === 'hsncodes') {
        colName = 'hsnCodeMaster';
        recordObj = {
          id: docId || ('hsnCodeMaster_' + Date.now()),
          code: document.getElementById('inp-rec-hsncode').value.trim(),
          description: document.getElementById('inp-rec-hsndesc').value.trim(),
          isActive: true
        };
      } else if (activeMasterTab === 'components') {
        colName = 'componentsMaster';
        recordObj = {
          id: docId || ('comp_' + Date.now()),
          name: document.getElementById('inp-rec-compname').value.trim(),
          spec: document.getElementById('inp-rec-compspec').value.trim(),
          uom: document.getElementById('inp-rec-compuom').value.trim() || 'Nos',
          unitCost: Number(document.getElementById('inp-rec-compcost').value) || 0,
          isActive: document.getElementById('inp-rec-compactive').checked
        };
      } else if (activeMasterTab === 'slapolicy') {
        colName = 'slaResponseTierMaster';
        var slaDaysVal = Number(document.getElementById('inp-rec-sladays').value) || 0;
        recordObj = {
          id: docId || ('sla_' + Date.now()),
          name: document.getElementById('inp-rec-slaname').value.trim(),
          slaDays: slaDaysVal,
          slaWindow: slaDaysVal === 0 ? 'Same Day' : (slaDaysVal + (slaDaysVal === 1 ? ' Day' : ' Days')),
          description: document.getElementById('inp-rec-sladesc').value.trim(),
          isActive: document.getElementById('inp-rec-slaactive').checked
        };
      } else if (SIMPLE_MASTER_TABS[activeMasterTab]) {
        colName = SIMPLE_MASTER_TABS[activeMasterTab].collection;
        recordObj = {
          id: docId || (SIMPLE_MASTER_TABS[activeMasterTab].idPrefix + '_' + Date.now()),
          name: document.getElementById('inp-rec-simplename').value.trim(),
          isActive: document.getElementById('inp-rec-simpleactive').checked
        };
      }

      if ((colName === 'companyMaster' || colName === 'clientsMaster') && recordObj.gstin && !window.RevOpsStore.isValidGstin(recordObj.gstin)) {
        alert("That GSTIN doesn't look right - it should be exactly 15 characters in the standard format (e.g. 33AAAAA0000A1Z5). Please check it and try again.\n\nEntered: " + recordObj.gstin);
        return;
      }

      // One default bank account per company: ticking it here clears the
      // tick on that company's other accounts.
      if (colName === 'bankDetailsMaster' && recordObj.isDefault) {
        (window.RevOpsStore.getCollection('bankDetailsMaster') || []).forEach(function(b) {
          if (b.id !== recordObj.id && b.isDefault && (b.companyId || window.RevOpsStore.getDefaultCompanyId()) === recordObj.companyId) {
            window.RevOpsStore.saveRecord('bankDetailsMaster', Object.assign({}, b, { isDefault: false }));
          }
        });
      }
      window.RevOpsStore.saveRecord(colName, recordObj);

      if (window.RevOpsStore.logAudit) {
        window.RevOpsStore.logAudit(
          'MasterData',
          recordObj.id,
          docId ? 'UPDATE' : 'CREATE',
          (docId ? 'Updated ' : 'Created ') + colName + ' entry',
          null,
          recordObj
        );
      }

      closeSingleModal();
      updateTabBadges();
      renderMasterTable();
    }

    function openBulkUploadModal() {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can bulk-upload master records.");
        return;
      }
      var modal = document.getElementById('bulk-upload-modal');
      var label = document.getElementById('bulk-modal-target-label');
      label.innerText = 'Importing dataset into ' + activeMasterTab.toUpperCase() + ' Master';
      document.getElementById('bulk-csv-input').value = '';
      document.getElementById('bulk-preview-container').classList.add('hidden');
      parsedCsvData = [];

      var input = document.getElementById('bulk-csv-input');
      input.onchange = function(e) {
        var file = e.target.files[0];
        if (!file) return;

        var reader = new FileReader();
        reader.onload = function(evt) {
          parseCSV(evt.target.result);
        };
        reader.readAsText(file);
      };

      modal.classList.remove('hidden');
    }

    function closeBulkUploadModal() {
      document.getElementById('bulk-upload-modal').classList.add('hidden');
    }

    // RFC 4180-aware CSV tokenizer: splitting each line on a plain comma
    // (the old approach) silently shifts every column out of place the
    // moment a field contains a comma of its own - e.g. an address like
    // "Anna Nagar, Chennai" or a spec like "200T, High-Speed". This walks
    // the raw text character-by-character so a quoted field can safely
    // contain commas, escaped quotes (""), and even embedded line breaks
    // (Excel/Sheets produce exactly this for a multi-line cell), while an
    // unquoted field is taken literally exactly as before. Returns an
    // array of rows, each row an array of field strings.
    // Thin wrapper kept so every existing call site (and this page's own
    // regression tests) can keep calling the page-global parseCSVRows()
    // - the actual RFC 4180 tokenizer lives once in RevOpsStore, shared
    // with the Data Center's own bulk-upload parser in auth-guard.js.
    function parseCSVRows(text) {
      return window.RevOpsStore.parseCSVRows(text);
    }

    function parseCSV(text) {
      var rows = parseCSVRows(text);
      if (rows.length <= 1) {
        alert("CSV file does not contain enough data rows.");
        return;
      }

      var headers = rows[0].map(function(h) { return h.trim(); });
      parsedCsvData = [];

      for (var i = 1; i < rows.length; i++) {
        var values = rows[i];
        var rowObj = {};
        headers.forEach(function(h, idx) {
          rowObj[h] = values[idx] !== undefined ? values[idx].trim() : '';
        });
        parsedCsvData.push(rowObj);
      }

      document.getElementById('bulk-preview-container').classList.remove('hidden');
      document.getElementById('bulk-preview-count').innerText = parsedCsvData.length;
      document.getElementById('bulk-preview-text').innerText = JSON.stringify(parsedCsvData.slice(0, 5), null, 2) + (parsedCsvData.length > 5 ? '\n...and ' + (parsedCsvData.length - 5) + ' more records' : '');
    }

    async function executeBulkUpload() {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can bulk-upload master records.");
        return;
      }
      if (parsedCsvData.length === 0) {
        alert("Please select and parse a valid CSV file first.");
        return;
      }

      if (SIMPLE_MASTER_TABS[activeMasterTab] || activeMasterTab === 'currencies' || activeMasterTab === 'slapolicy' || activeMasterTab === 'companies' || activeMasterTab === 'hsncodes' || activeMasterTab === 'components') {
        alert("Bulk CSV upload isn't available for this category yet — these are small lists, please add records one at a time using \"+ Add Master Record\".");
        return;
      }

      var colName = masterCollectionNameForTab(activeMasterTab);
      if (!colName) {
        alert("Bulk CSV upload isn't available for this category.");
        return;
      }

      var existing = window.RevOpsStore.getCollection(colName) || [];
      var legendFields = getMasterTabLegendFields(activeMasterTab);
      var newDocs = [];

      parsedCsvData.forEach(function(row) {
        var newDoc = Object.assign({}, row, {
          id: row.id || (activeMasterTab + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4))
        });
        if (legendFields.length > 0) window.RevOpsStore.normalizeRecordAgainstLegend(newDoc, legendFields);
        newDocs.push(newDoc);
        existing.push(newDoc);
      });

      window.RevOpsStore.saveCollection(colName, existing);

      // saveCollection only ever writes this device's own local cache -
      // without pushing these same records to Firestore too, a bulk
      // upload looks successful (the uploading admin's own screen shows
      // the new count immediately) but the next time this device's own
      // real-time listener for this collection confirms a snapshot, it
      // reconciles local state back down to what's actually in Firestore
      // and silently wipes out everything just imported - the "I
      // uploaded 394 clients but it still shows 5" symptom this fixes.
      // Batched (chunks of 450, under Firestore's 500-op batch limit)
      // and AWAITED before the success alert/re-render below - firing a
      // few hundred unbatched, un-awaited writes and immediately
      // blocking the main thread with alert() let many of them never
      // actually finish sending.
      var firestoreError = null;
      if (window.RevOpsStore.isFirebaseAvailable()) {
        try {
          var batchChain = Promise.resolve();
          for (var b = 0; b < newDocs.length; b += 450) {
            (function(chunk) {
              batchChain = batchChain.then(function() {
                var batch = window.db.batch();
                chunk.forEach(function(doc) { batch.set(window.db.collection(colName).doc(doc.id), doc, { merge: true }); });
                return batch.commit();
              });
            })(newDocs.slice(b, b + 450));
          }
          await batchChain;
        } catch (err) {
          console.error("Bulk upload Firestore sync error for " + colName + ":", err);
          firestoreError = err;
        }
      }

      if (window.RevOpsStore.logAudit) {
        window.RevOpsStore.logAudit(
          'MasterData',
          'BULK_CSV',
          'IMPORT',
          'Bulk uploaded ' + parsedCsvData.length + ' records into ' + colName,
          null,
          { count: parsedCsvData.length }
        );
      }

      if (firestoreError) {
        alert("Imported " + parsedCsvData.length + " records into " + colName + " on this device, but saving them to the server failed (" + (firestoreError.message || firestoreError) + "). They may not appear on other devices or survive a refresh until this is retried.");
      } else {
        alert("Successfully imported " + parsedCsvData.length + " records into " + colName + "!");
      }
      closeBulkUploadModal();
      updateTabBadges();
      renderMasterTable();
    }

    // The vertical-legend fields for this page's own per-tab bulk upload
    // (just "products"/"projects" today) - shared between the template
    // download below and executeBulkUpload()'s normalization pass, so
    // both always agree on what's being validated.
    function getMasterTabLegendFields(tabKey) {
      if (tabKey === 'products' || tabKey === 'projects') {
        return [{ column: 'vertical', collectionName: 'verticalClassificationMaster' }];
      }
      return [];
    }

    function downloadActiveTemplate() {
      if (SIMPLE_MASTER_TABS[activeMasterTab] || activeMasterTab === 'slapolicy' || activeMasterTab === 'companies' || activeMasterTab === 'components') {
        alert("These are small lists maintained directly in the app — there's no CSV template for this category. Use \"+ Add Master Record\" instead.");
        return;
      }

      var headers = "";
      var sampleRows = [];
      var filename = activeMasterTab + "_template.csv";

      if (activeMasterTab === 'products') {
        headers = "vertical,productName,technicalSpec,hsnCode,unitPrice";
        sampleRows = [
          "Projects,Dynamic In-Motion Train Weigher (IMW-500),200T High Speed Pitless 0.2% Accuracy,90318000,4500000",
          "Onboard,Onboard Tipper Weighing Scale (OTW-30T),Wireless Axle Load Weigher,84238900,480000",
          "Crane,Wireless Crane Scale 50T (CS-50W),IP67 Cast Alloy Handheld RF Terminal,84238900,240000",
          "Service and Parts,50-Ton Shear Beam Load Cell (SP-LC-50T),Stainless Steel IP68 3mV/V Class C3,90318000,45000"
        ];
      } else if (activeMasterTab === 'equipment') {
        headers = "customerName,modelName,serialNumber,location,warrantyExpiry";
        sampleRows = [
          "JSW Steel Limited,IMW-500 Train Weigher,SN-2025-IMW-099,Vijayanagar Plant,2027-03-31",
          "Tata Steel Limited,ASW-2000 Slag Yard Weigher,SN-2024-ASW-042,Kalinganagar Plant,2026-12-31"
        ];
      } else if (activeMasterTab === 'banks') {
        headers = "bankName,accountNumber,ifscCode,branch,beneficiaryName,accountType,companyId";
        sampleRows = ["HDFC Bank Ltd,50200088992211,HDFC0001234,Anna Nagar Chennai,MEASURE DI TECHNOLOGIES,Current Account,company_measuredi"];
      } else if (activeMasterTab === 'clients') {
        headers = "clientName,gstin,city,contactPerson,email,phone";
        sampleRows = ["JSW Steel Limited,29AAACJ1011A1Z2,Ballari,Mr. Rajesh,rajesh@jsw.in,9840112233"];
      } else if (activeMasterTab === 'projects') {
        headers = "projectCode,projectName,clientName,vertical,budget";
        sampleRows = ["PRJ-JSW-09,JSW Slag Yard RFID Dynamic Weigher,JSW Steel Limited,Projects,2800000"];
      }

      var legendFields = getMasterTabLegendFields(activeMasterTab);
      var legendGrid = window.RevOpsStore.buildDropdownLegendGrid(headers.split(','), legendFields);

      var lines = [headers].concat(sampleRows);
      legendGrid.forEach(function(row) {
        lines.push(row.every(function(c) { return c === ''; }) ? '' : row.join(','));
      });
      var csvContent = lines.join('\n') + '\n';

      var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      var link = document.createElement("a");
      var url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }

    function exportCurrentMasterCSV() {
      var records = [];
      records = getMasterRecordsForTab(activeMasterTab);

      if (records.length === 0) {
        alert("No records to export.");
        return;
      }

      var headers = Object.keys(records[0]);
      var csvRows = [headers.join(',')];

      records.forEach(function(r) {
        var vals = headers.map(function(h) {
          var val = r[h] !== undefined && r[h] !== null ? String(r[h]) : '';
          return '"' + val.replace(/"/g, '""') + '"';
        });
        csvRows.push(vals.join(','));
      });

      var blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      var link = document.createElement("a");
      var url = URL.createObjectURL(blob);
      link.setAttribute("href", url);
      link.setAttribute("download", activeMasterTab + "_export_" + Date.now() + ".csv");
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }

    function parseDeleteLeadsNumbersInput() {
      var raw = document.getElementById('inp-delete-leads-numbers').value || '';
      return raw.split(/[\n,]/).map(function(s) { return s.trim(); }).filter(Boolean);
    }

    // ---- Fix Missing Lead Dates (2026-12-25) ----
    var fixLeadDatesPlan = [];
    function openFixLeadDatesModal() {
      if (!canEditMasterData()) { alert("Only Super Admin or Admin can change lead dates."); return; }
      fixLeadDatesPlan = window.RevOpsStore.buildLeadDateFixPlan();
      var esc = typeof escapeHtml === 'function' ? escapeHtml : function(v) { return String(v); };
      var fallbacks = fixLeadDatesPlan.filter(function(r) { return r.source.indexOf('fallback') !== -1; }).length;
      document.getElementById('fix-lead-dates-summary').innerHTML = fixLeadDatesPlan.length === 0
        ? 'Every lead already has a readable Created Date - nothing to fix.'
        : '<strong>' + fixLeadDatesPlan.length + '</strong> lead(s) have no readable Created Date. <strong>' + (fixLeadDatesPlan.length - fallbacks) + '</strong> get the date of their earliest real trace; <strong>' + fallbacks + '</strong> have no trace and get <strong>01/04/2026</strong>. Every date is marked "estimated" on the lead. Nothing is saved until you click Confirm.';
      document.getElementById('fix-lead-dates-tbody').innerHTML = fixLeadDatesPlan.map(function(r) {
        var oldText = r.oldValue === '' ? 'blank' : (typeof r.oldValue === 'object' ? 'unreadable' : String(r.oldValue));
        return '<tr><td class="py-1.5 px-3 font-mono font-bold">' + esc(r.leadNumber) + '</td><td class="py-1.5 px-3">' + esc(r.customerName) +
          '</td><td class="py-1.5 px-3 text-rose-300">' + esc(oldText) + '</td><td class="py-1.5 px-3 font-bold text-amber-300">' + esc(r.newDate) +
          '</td><td class="py-1.5 px-3 text-slate-400">' + esc(r.source) + '</td></tr>';
      }).join('');
      var btn = document.getElementById('btn-apply-fix-lead-dates');
      btn.classList.toggle('hidden', fixLeadDatesPlan.length === 0);
      btn.disabled = false;
      document.getElementById('fix-lead-dates-result').classList.add('hidden');
      document.getElementById('fix-lead-dates-modal').classList.remove('hidden');
    }
    function closeFixLeadDatesModal() {
      document.getElementById('fix-lead-dates-modal').classList.add('hidden');
    }
    function applyFixLeadDates() {
      if (!fixLeadDatesPlan.length) return;
      if (!confirm('Save ESTIMATED created dates on ' + fixLeadDatesPlan.length + ' lead(s)?')) return;
      var btn = document.getElementById('btn-apply-fix-lead-dates');
      btn.disabled = true;
      var res = window.RevOpsStore.applyLeadDateFixPlan(fixLeadDatesPlan);
      var out = document.getElementById('fix-lead-dates-result');
      out.textContent = 'Done: ' + res.fixed + ' lead(s) now have an estimated Created Date. Dashboards count them from now on.';
      out.classList.remove('hidden');
      btn.classList.add('hidden');
      fixLeadDatesPlan = [];
    }

    function openDeleteLeadsByNumberModal() {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can delete data.");
        return;
      }
      document.getElementById('inp-delete-leads-numbers').value = '';
      document.getElementById('inp-delete-leads-confirm').value = '';
      document.getElementById('delete-leads-by-number-confirm-view').classList.remove('hidden');
      document.getElementById('delete-leads-by-number-progress-view').classList.add('hidden');
      document.getElementById('delete-leads-by-number-done-view').classList.add('hidden');
      document.getElementById('delete-leads-by-number-modal').classList.remove('hidden');
      refreshDeleteLeadsByNumberPreview();
    }

    function closeDeleteLeadsByNumberModal() {
      document.getElementById('delete-leads-by-number-modal').classList.add('hidden');
    }

    // Recomputes and renders the "what would be deleted" preview for the
    // currently-pasted lead numbers - a pure read (previewLeadsByNumber has
    // zero side effects), so this can safely run on every keystroke.
    function refreshDeleteLeadsByNumberPreview() {
      var numbers = parseDeleteLeadsNumbersInput();
      var listEl = document.getElementById('delete-leads-preview-list');
      var totalEl = document.getElementById('delete-leads-preview-total');
      if (numbers.length === 0) {
        listEl.innerHTML = '<span class="text-slate-600">Paste one or more lead numbers above.</span>';
        totalEl.innerText = '0';
        return;
      }
      var preview = window.RevOpsStore.previewLeadsByNumber(numbers);
      listEl.innerHTML = preview.results.map(function(r) {
        if (!r.matched) {
          return '<div><span class="text-amber-400">' + escapeHtml(r.input) + '</span>: <span class="text-slate-600">not found - will be skipped</span></div>';
        }
        return r.leads.map(function(l) {
          return '<div><span class="text-rose-300">' + escapeHtml(l.leadNumber) + '</span>: ' + escapeHtml(l.customerName || '(no customer name)') + ' - <span class="text-slate-500">' + escapeHtml(l.stage || '') + ', created ' + escapeHtml(l.createdDate || '') + '</span></div>';
        }).join('');
      }).join('');
      var totalToDelete = preview.results.reduce(function(s, r) { return s + (r.matched ? r.leads.length : 0); }, 0);
      totalEl.innerText = totalToDelete;
    }

    function executeDeleteLeadsByNumber() {
      if (!canEditMasterData()) {
        alert("Only Super Admin or Admin can delete data.");
        return;
      }
      var numbers = parseDeleteLeadsNumbersInput();
      if (numbers.length === 0) {
        alert('Please paste at least one lead number.');
        return;
      }
      var preview = window.RevOpsStore.previewLeadsByNumber(numbers);
      var totalToDelete = preview.results.reduce(function(s, r) { return s + (r.matched ? r.leads.length : 0); }, 0);
      if (totalToDelete === 0) {
        alert('None of the pasted lead numbers match an existing lead.');
        return;
      }
      var typed = document.getElementById('inp-delete-leads-confirm').value.trim();
      if (typed !== 'DELETE') {
        alert('Please type "DELETE" exactly (case-sensitive) to confirm.');
        return;
      }

      document.getElementById('delete-leads-by-number-confirm-view').classList.add('hidden');
      document.getElementById('delete-leads-by-number-progress-view').classList.remove('hidden');

      window.RevOpsStore.deleteLeadsByNumber(numbers, function(index, totalCount) {
        document.getElementById('delete-leads-progress-text').innerText = 'Deleting lead ' + index + ' of ' + totalCount + '…';
        document.getElementById('delete-leads-progress-bar').style.width = Math.round((index / totalCount) * 100) + '%';
      }).then(function(results) {
        document.getElementById('delete-leads-by-number-progress-view').classList.add('hidden');
        document.getElementById('delete-leads-by-number-done-view').classList.remove('hidden');
        var summary = 'Permanently deleted ' + results.deletedCount + ' lead(s)' +
          (window.RevOpsStore.isFirebaseAvailable() ? ' locally and in Firestore.' : ' locally (Firestore not connected in this session).');
        if (results.notFound && results.notFound.length > 0) {
          summary += ' ' + results.notFound.length + ' input(s) did not match any lead and were skipped: ' + results.notFound.join(', ') + '.';
        }
        document.getElementById('delete-leads-done-summary').innerText = summary;
      }).catch(function(err) {
        document.getElementById('delete-leads-by-number-progress-view').classList.add('hidden');
        document.getElementById('delete-leads-by-number-done-view').classList.remove('hidden');
        document.getElementById('delete-leads-done-summary').innerText = 'Something went wrong partway through - check the browser console for details. Safe to re-run; already-deleted leads simply won\'t match again (no harm done).';
        console.error('deleteLeadsByNumber failed:', err);
      });
    }
