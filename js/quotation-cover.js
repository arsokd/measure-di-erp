// Covering-letter quotation PDF (owner 2026-12-29, client-approved samples
// of 23 Dec): Spares (Service and Parts), Onboard and Projects quotations
// go out as ONE complete PDF:
//   cover page (title, Prepared For / Prepared By)
//   About the company
//   SUB + "Dear Sir" opening + list of the technical documents enclosed
//   -> the attached PDF / image pages (technical details), merged in as-is
//   price table (total BEFORE GST, "GST 18% extra") + terms + signature
// Other verticals keep the old one-page format (renderPrintableQuoteArea).
// Owner rules: the PREPARER (quote owner) email + mobile are used
// everywhere on the letter (letterhead line, Prepared By, signature) - an
// exception to the company-letterhead rule, for this format only; the
// email domain follows the quotation's company. Word/Excel/other files
// can't be merged in the browser yet (phase 2 = converter) - they are
// listed as "sent separately" and still go as their own attachments.
// Needs jsPDF-free: html2canvas (page images) + pdf-lib (window.PDFLib).
(function () {
  var A4_W_PX = 794, A4_H_PX = 1123;          // A4 at 96 dpi
  var PAD_TOP = 50, PAD_BOTTOM = 64, PAD_X = 53;
  var A4_W_PT = 595.28, A4_H_PT = 841.89;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function inr(n) {
    return (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  // 'Service and Parts' | 'Onboard' | 'Projects' | null
  function coverVerticalOf(v) {
    var s = String(v || '');
    if (/on[\s-]?board/i.test(s)) return 'Onboard';
    if (/service|parts|spare/i.test(s)) return 'Service and Parts';
    if (/project/i.test(s)) return 'Projects';
    return null;
  }

  var INSTALL_STD = [
    'We will supervise the installation of the system at your site and hand it over in good working condition.',
    'You will have to provide unskilled labour, and a welder if required.',
    'Civil work, if required, will be in customer scope; however, we will submit the civil drawing.',
    'Test weights for calibration at the time of installation will be in customer scope.',
    'Boarding & lodging for our installation engineer will be in customer scope.',
    'Gate pass & internal transportation will be in customer scope.'
  ];
  var INSTALL_ONBOARD = [
    'We will arrange the engineer for installation & commissioning.',
    'You will have to provide unskilled labour.',
    'Disconnecting & re-connecting / removing the hydraulic hose will be in customer scope.',
    'Welder, weighbridge / test weights for calibration at the time of installation will be in customer scope.',
    'Boarding & lodging for our installation engineer will be in customer scope.',
    'The vehicle must be handed over for one full day to install & calibrate the system.',
    'Gate pass & internal transportation will be in customer scope.',
    'If installation is delayed from the customer side by more than 2 days, Rs 5,000 per day will be charged.'
  ];
  function baseTerms(delivery, pay, hsn) {
    return [
      'GST: 18% Extra' + (hsn ? ' | HSN Code: ' + hsn : ''),
      'Price: Ex-Works, Chennai',
      'Transportation: Customer Scope',
      'Packing & Forwarding: Inclusive',
      'Transit Insurance: Customer Scope',
      'Delivery: ' + delivery,
      'Warranty: 12 months from the date of invoice against manufacturing defects',
      'Terms of Payment: ' + pay,
      'Validity of the Offer: 60 days from the date of this quotation'
    ];
  }
  // Default terms per vertical (owner's answers of 23 Dec), as editable
  // "Label: value" lines; "- text" lines are bullets under the line above.
  function defaultTermsText(vertical) {
    var cv = coverVerticalOf(vertical);
    if (!cv) return '';
    var lines;
    if (cv === 'Service and Parts') lines = baseTerms('12 Weeks', '100% against Proforma Invoice', '').concat(['Installation:'], INSTALL_STD.map(function (x) { return '- ' + x; }));
    else if (cv === 'Onboard') lines = baseTerms('8 Weeks', '100% Advance', '84236020').concat(['Installation:'], INSTALL_ONBOARD.map(function (x) { return '- ' + x; }));
    else lines = baseTerms('8 Weeks', '80% Advance & balance 20% against receipt of material at site', '84239020').concat(['Installation:'], INSTALL_STD.map(function (x) { return '- ' + x; }));
    return lines.join('\n');
  }

  function parseTerms(text) {
    var rows = [];
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      if (/^[-•*]\s*/.test(line)) {
        var b = line.replace(/^[-•*]\s*/, '');
        if (!rows.length) rows.push({ label: '', value: '', bullets: [] });
        rows[rows.length - 1].bullets.push(b);
        return;
      }
      var i = line.indexOf(':');
      if (i > 0 && i < 40) rows.push({ label: line.slice(0, i).trim(), value: line.slice(i + 1).trim(), bullets: [] });
      else rows.push({ label: '', value: line, bullets: [] });
    });
    return rows;
  }

  // Quote owner's details; email domain follows the quotation's company.
  function preparerFor(q) {
    var S = window.RevOpsStore;
    var emp = (S.getCollection('employees') || []).find(function (e) { return e.employeeId === q.employeeId; }) || {};
    var lh = S.getQuotationLetterhead(q.companyId) || {};
    var email = String(emp.email || '').trim();
    var coDomain = String(lh.email || '').split('@')[1] || '';
    var at = email.indexOf('@');
    if (at > 0 && coDomain && /@(measuredi\.com|adityaweighing\.com)$/i.test(email)) {
      email = email.slice(0, at) + '@' + coDomain;
    }
    return {
      name: emp.fullName || q.employeeName || '',
      designation: emp.designation || '',
      mobile: String(emp.mobile || '').trim() || lh.phone || '',
      email: email || lh.email || ''
    };
  }

  function titleFor(q) {
    if (q.subjectLine && String(q.subjectLine).trim()) return String(q.subjectLine).trim();
    var first = (q.items || [])[0];
    return 'Quotation for ' + ((first && first.description) || q.vertical || 'your requirement');
  }

  var CSS = '' +
    '.clq-page{width:' + A4_W_PX + 'px;height:' + A4_H_PX + 'px;box-sizing:border-box;padding:' + PAD_TOP + 'px ' + PAD_X + 'px ' + PAD_BOTTOM + 'px;background:#fff;overflow:hidden;' +
    'font-family:Calibri,"Segoe UI",Arial,sans-serif;font-size:13.5px;color:#1e293b;line-height:1.45}' +
    '.clq-page *{box-sizing:border-box}' +
    '.clq-page p{margin:3px 0}' +
    '.clq-lh{display:flex;align-items:center;gap:14px;border-bottom:3px solid #982B68;padding-bottom:8px}' +
    '.clq-lh img{height:62px}' +
    '.clq-lh .n{font-size:20px;font-weight:800;letter-spacing:.5px}' +
    '.clq-lh .d{font-size:11px;color:#475569}' +
    '.clq-ref{display:flex;justify-content:space-between;font-weight:700;margin-top:12px}' +
    '.clq-title{text-align:center;margin:50px 0 8px;font-size:23px;font-weight:800;color:#982B68;line-height:1.25}' +
    '.clq-sub{text-align:center;font-size:16px;font-weight:700;letter-spacing:2px;color:#475569}' +
    '.clq-blocks{display:flex;gap:20px;margin-top:60px}' +
    '.clq-box{flex:1;border:1px solid #cbd5e1;border-radius:8px;padding:12px 14px}' +
    '.clq-box h4{margin:0 0 6px;font-size:12px;letter-spacing:1.5px;color:#982B68}' +
    '.clq-page h2{font-size:16px;color:#982B68;border-bottom:1px solid #e2e8f0;padding-bottom:3px;margin:14px 0 6px}' +
    '.clq-page h3{font-size:12.5px;margin:8px 0 2px}' +
    '.clq-page ul,.clq-page ol{list-style:none;margin:2px 0 6px;padding-left:0}.clq-page li{position:relative;padding-left:15px}.clq-b{position:absolute;left:2px;top:0}.clq-page li{margin:1px 0}' +
    '.clq-cols{display:flex;gap:18px;font-size:12.5px}.clq-cols>div{flex:1}' +
    '.clq-t{width:100%;border-collapse:collapse;table-layout:fixed}' +
    '.clq-t th,.clq-t td{border:1px solid #94a3b8;padding:5px 7px;vertical-align:top;text-align:left;word-wrap:break-word}' +
    '.clq-price th{background:#f1e4ec;font-size:12px}' +
    '.clq-t .c{text-align:center}.clq-t .r{text-align:right;white-space:nowrap}' +
    '.clq-terms th{background:#f8fafc}' +
    '.clq-terms ul{margin:0}' +
    '.clq-words{font-weight:700;margin:6px 0 10px}' +
    '.clq-encl{border:1px solid #cbd5e1;border-radius:8px;padding:10px 12px;margin-top:10px;background:#f8fafc}' +
    '.clq-encl .h{font-weight:700;color:#982B68;margin-bottom:4px}' +
    '.clq-sig{margin-top:18px}';

  function ensureCss() {
    if (document.getElementById('clq-style')) return;
    var st = document.createElement('style');
    st.id = 'clq-style';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function aboutBlocks(coShort) {
    return [
      '<h2>ABOUT ' + esc(coShort) + '</h2><p>We are pleased to introduce ourselves as a leading organization engaged in manufacturing, sales &amp; service of all types of Weighing Equipment. Our corporate office is located at Ashok Nagar, Chennai - 600083. We supply highly sophisticated Electronic and Mechanical Weighing equipment, which includes:</p>',
      '<div class="clq-cols"><div><h3>ONBOARD WEIGHING SOLUTIONS</h3><ul>' +
      '<li>Wheel Loader Weighing</li><li>Excavator Weighing</li><li>Mining Dumper Weighing</li><li>Truck / Tipper Weighing</li><li>Load-Haul-Dump (LHD) Loader Weighing</li><li>Articulated Dump Truck Weighing</li><li>Grapple Weighing System</li><li>Forklift Weighing</li><li>Self Loading Concrete Mixer Weighing</li><li>Reach Stacker Weighing System</li><li>All types of material handler weighing</li></ul>' +
      '<h3>INDUSTRIAL WEIGHING SOLUTIONS</h3><ul>' +
      '<li>Rail In-Motion Weighing</li><li>Rail Static Weighing</li><li>Portable Rail In-Motion cum Static Weighbridge</li><li>Metro Rail Coach Weighing</li><li>Crane Weighing System (Container, Gantry, Jetty Crane)</li><li>Electronic Road Weighbridges (Portable, Weigh Pad, Axle Pad)</li><li>RFID based Unmanned Weighing System</li><li>Low Profile Weighbridge</li><li>Batch Weighing, Bin Weighing</li><li>Weigh In Motion for Toll, Vehicle Classifier (ATCC), VMS</li><li>Clinker Weighing, Silo Weighing</li><li>DBC Bucket Conveyor Weighing System</li></ul></div>' +
      '<div><h3>COMPLETE WEIGHING SOLUTIONS FOR INTEGRATED STEEL PLANTS</h3><ul>' +
      '<li>Hot Metal Ladle Car Weighing System - 300 Ton</li><li>Hot Metal Torpedo Ladle Car Weighing System - 800 Ton</li><li>Hot Metal SMS Crane Weighing System - 300 Ton</li><li>Pusher Car Weighing System for Coke Oven Plant - 600 Ton</li><li>Quenching Car Weighing System for Coke Oven Plant</li><li>Turret Weighing System</li><li>Tundish Weighing System</li><li>Coil Weighing System</li><li>TMT Bar Weighing System</li><li>Wagon Tippler Weighing System</li><li>Tapping Car Weighing System</li><li>Tilt Ladle Weighing System</li><li>Platform Ladle Weighbridge</li><li>Converter (Vibrator) Weighing System</li><li>Scrap Car Weighing System</li><li>Electronic Weighing Scales with high / medium accuracy and associated weighing equipment</li></ul></div></div>',
      '<p>We also undertake manufacturing of custom-built weighing systems according to any specific requirement.</p>',
      '<p>In addition, we are one of the authorized technical collaborators of VEI Group, Italy, for providing On Board Weighing Systems on an open platform. We are a joint venture company in India with the VEI Group, a pioneer in On Board Weighing Systems since 1986, with a good reputation and prompt service backup accepted by customers in many countries. Being in India, we promise to serve you at the same level as the VEI Group.</p>'
    ];
  }

  // Price rows: before GST. Lines carry their own line discount; any gap to
  // the saved netSubtotal (overall discount) is shown as a "Less" row.
  function priceRows(q) {
    var sum = 0;
    var rows = (q.items || []).map(function (it, i) {
      var qty = Number(it.qty) || 1, rate = Number(it.unitPrice) || 0;
      var line = qty * rate * (1 - (Number(it.lineDiscountPercent) || 0) / 100);
      sum += line;
      return '<tr><td class="c" style="width:8%">' + String(i + 1).padStart(2, '0') + '</td><td>' + esc(it.description) +
        (it.hsnCode ? '<div style="font-size:11.5px;color:#475569">HSN: ' + esc(it.hsnCode) + '</div>' : '') + '</td>' +
        '<td class="c" style="width:10%">' + esc(qty) + (it.unit ? ' ' + esc(it.unit) : '') + '</td><td class="r" style="width:16%">' + inr(rate) +
        (Number(it.lineDiscountPercent) ? '<div style="font-size:11px;color:#475569">less ' + esc(it.lineDiscountPercent) + '%</div>' : '') +
        '</td><td class="r" style="width:17%">' + inr(line) + '</td></tr>';
    });
    var total = (typeof q.netSubtotal === 'number' && q.netSubtotal > 0) ? q.netSubtotal : sum;
    var less = sum - total;
    return { rows: rows, total: total, less: less > 0.5 ? less : 0 };
  }

  function colTable(cls, inner) {
    return '<table class="clq-t ' + cls + '">' + inner + '</table>';
  }

  // Returns {a: [blocks], b: [blocks]} - a block = {html, breakBefore}.
  function buildBlocks(q, attachInfo) {
    var S = window.RevOpsStore;
    var lh = S.getQuotationLetterhead(q.companyId) || {};
    var company = S.getCompanyById(q.companyId) || {};
    var fullName = String(company.tradeName || company.name || lh.name || '').toUpperCase();
    var coShort = String(lh.name || fullName).toUpperCase();
    var prep = preparerFor(q);
    var cv = coverVerticalOf(q.vertical);
    var kind = cv === 'Service and Parts' ? 'SPARES PROPOSAL' : 'TECHNO-COMMERCIAL PROPOSAL';
    var title = titleFor(q);
    var refNo = esc(q.quoteNumber) + ((q.revision || 1) > 1 ? ' (Ver ' + esc(q.revision) + ')' : '');

    var lhHtml = '<div class="clq-lh">' + (lh.logoPath ? '<img src="' + esc(lh.logoPath) + '">' : '') +
      '<div><div class="n">' + esc(coShort) + '</div><div class="d">' + esc(lh.address || '') + '<br>' +
      (lh.gstin ? 'GSTIN: ' + esc(lh.gstin) + ' &nbsp;|&nbsp; ' : '') + 'Email: ' + esc(prep.email) + ' &nbsp;|&nbsp; Phone: ' + esc(prep.mobile) + '</div></div></div>';

    var a = [];
    a.push({ html: lhHtml + '<div class="clq-ref"><span>Ref: ' + refNo + '</span><span>Date: ' + esc(q.createdDate || '') + '</span></div>' +
      '<div class="clq-title">' + esc(title).toUpperCase() + '</div><div class="clq-sub">' + kind + '</div>' +
      '<div class="clq-blocks"><div class="clq-box"><h4>PREPARED FOR</h4><p><b>' + esc(q.customerName) + '</b></p>' +
      (q.address ? '<p>' + esc(q.address) + '</p>' : '') +
      '<p style="margin-top:8px"><b>Kind Attention:</b> ' + esc(q.contactPerson || 'Purchase Manager') + '</p>' +
      (q.contactDesignation ? '<p>' + esc(q.contactDesignation) + '</p>' : '') +
      (q.email ? '<p>Email: ' + esc(q.email) + '</p>' : '') + (q.mobile ? '<p>Mobile: ' + esc(q.mobile) + '</p>' : '') + '</div>' +
      '<div class="clq-box"><h4>PREPARED BY</h4><p><b>' + esc(prep.name) + '</b></p>' + (prep.designation ? '<p>' + esc(prep.designation) + '</p>' : '') +
      '<p>Mobile: ' + esc(prep.mobile) + '</p><p>Email: ' + esc(prep.email) + '</p></div></div>' });

    aboutBlocks(coShort).forEach(function (h, i) { a.push({ html: h, breakBefore: i === 0 }); });

    var enclosed = '';
    if (attachInfo && attachInfo.length) {
      enclosed = '<div class="clq-encl"><div class="h">TECHNICAL DETAILS - enclosed documents</div><ol style="margin:0">' +
        attachInfo.map(function (x, i) {
          return '<li>' + esc(x.name) + ' - <span data-clq-pages="' + i + '">' + (x.included ? 'page —' : 'sent as a separate attachment with this email') + '</span></li>';
        }).join('') + '</ol><p style="margin-top:6px">The technical details are given in the pages that follow, followed by our price and commercial terms.</p></div>';
    }
    var firstItem = ((q.items || [])[0] || {}).description || '';
    a.push({ breakBefore: true, html: '<p><b>SUB: ' + esc(title).toUpperCase() + '</b></p><p style="margin-top:10px">Dear Sir / Madam,</p>' +
      '<p>With reference to the above subject, we are pleased to submit our offer' + (firstItem ? ' for the supply of <b>' + esc(firstItem) + '</b>' : '') +
      ', with the technical details and the commercial terms and conditions given below.</p>' + enclosed });

    var b = [];
    var pr = priceRows(q);
    b.push({ html: '<h2>PRICE</h2>' + colTable('clq-price', '<tr><th class="c" style="width:8%">SR.NO</th><th>DESCRIPTION</th><th class="c" style="width:10%">QTY</th><th class="r" style="width:16%">UNIT PRICE (RS)</th><th class="r" style="width:17%">TOTAL PRICE (RS)</th></tr>' + (pr.rows[0] || '')) });
    pr.rows.slice(1).forEach(function (r) { b.push({ html: colTable('clq-price', r), tight: true }); });
    var tail = '';
    if (pr.less) tail += '<tr><td style="width:8%"></td><td class="r">Less: Discount' + (q.overallDiscountPercent ? ' (' + esc(q.overallDiscountPercent) + '%)' : '') + '</td><td style="width:10%"></td><td style="width:16%"></td><td class="r" style="width:17%">- ' + inr(pr.less) + '</td></tr>';
    tail += '<tr><td style="width:8%"></td><td class="r"><b>TOTAL (before GST)</b></td><td style="width:10%"></td><td style="width:16%"></td><td class="r" style="width:17%"><b>' + inr(pr.total) + '</b></td></tr>';
    var words = window.NumberToWords ? window.NumberToWords.amountInWords(Math.round(pr.total)) : '';
    b.push({ html: colTable('clq-price', tail) + '<div class="clq-words">' + esc(words).toUpperCase() + '</div><p><b>GST 18% extra.</b></p>', tight: true });

    var terms = parseTerms(q.coverTerms || defaultTermsText(q.vertical));
    b.push({ html: '<h2>COMMERCIAL TERMS &amp; CONDITIONS</h2>' });
    terms.forEach(function (t) {
      var val = esc(t.value) + (t.bullets.length ? '<ul>' + t.bullets.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '');
      b.push({ tight: true, html: colTable('clq-terms', t.label ? '<tr><th style="width:28%">' + esc(t.label) + '</th><td>' + val + '</td></tr>' : '<tr><td>' + val + '</td></tr>') });
    });
    var bank = S.resolveBankLineForCompany ? S.resolveBankLineForCompany(q.companyId, q.bankDetails) : '';
    if (bank) b.push({ html: '<p style="margin-top:10px"><b>Bank details:</b> Account Name: ' + esc(fullName) + ' | ' + esc(bank) + '</p>' });
    b.push({ html: '<div class="clq-sig"><p>We assure you a reliable system, timely delivery and the best service.</p>' +
      '<p>Thanking you and always assuring you of our best services, we remain,</p><p style="margin-top:8px">Yours faithfully,</p>' +
      '<p><b>For ' + esc(fullName) + '</b></p><br><br><p><b>' + esc(prep.name) + '</b></p>' + (prep.designation ? '<p>' + esc(prep.designation) + '</p>' : '') +
      '<p>Mobile: ' + esc(prep.mobile) + '</p><p>Email: ' + esc(prep.email) + '</p></div>' });
    return { a: a, b: b, coShort: coShort };
  }

  // Flows blocks onto fixed-size A4 page divs inside host; returns pages.
  function layout(host, blocks) {
    var pages = [];
    var limit = A4_H_PX - PAD_TOP - PAD_BOTTOM;
    function newPage() {
      var p = document.createElement('div');
      p.className = 'clq-page';
      var inner = document.createElement('div');
      p.appendChild(inner);
      host.appendChild(p);
      pages.push(p);
      return inner;
    }
    var inner = newPage();
    blocks.forEach(function (bl) {
      if (bl.breakBefore && inner.childNodes.length) inner = newPage();
      var d = document.createElement('div');
      // Bullets/numbers drawn as text: html2canvas places list markers badly.
      d.innerHTML = bl.html.replace(/<ol([^>]*)>([\s\S]*?)<\/ol>/g, function (m, attrs, body) {
        var k = 0;
        return '<ol' + attrs + '>' + body.replace(/<li>/g, function () { k++; return '<li><span class="clq-b">' + k + '.</span>'; }) + '</ol>';
      }).replace(/<li>/g, '<li><span class="clq-b">•</span>');
      if (bl.tight) d.style.marginTop = '-1px';
      inner.appendChild(d);
      if (inner.scrollHeight > limit && inner.childNodes.length > 1) {
        inner.removeChild(d);
        inner = newPage();
        d.style.marginTop = '';
        inner.appendChild(d);
      }
    });
    return pages;
  }

  function dataUrlToBytes(u) {
    var b64 = String(u).split(',')[1] || '';
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function fetchBytes(att) {
    var inline = att.dataUrl || att.data;
    if (inline) return dataUrlToBytes(inline);
    if (!att.url) throw new Error('no file');
    // Up to 3 tries (weak mobile networks), 1.5 s apart. Needs the Storage
    // bucket CORS setting (see CLAUDE.md) - without it every try fails.
    var lastErr;
    for (var attempt = 0; attempt < 3; attempt++) {
      try {
        var r = await fetch(att.url, { cache: 'no-store' });
        if (!r.ok) throw new Error('download failed (' + r.status + ')');
        return new Uint8Array(await r.arrayBuffer());
      } catch (e) {
        lastErr = e;
        if (attempt < 2) await new Promise(function (res) { setTimeout(res, 1500); });
      }
    }
    throw lastErr;
  }

  function kindOf(att) {
    var n = String(att.name || '').toLowerCase(), t = String(att.type || '').toLowerCase();
    if (t === 'application/pdf' || /\.pdf$/.test(n)) return 'pdf';
    if (/jpe?g/.test(t) || /\.jpe?g$/.test(n)) return 'jpg';
    if (/png/.test(t) || /\.png$/.test(n)) return 'png';
    return 'other';
  }

  // The technical documents: this quotation's own attachments + its Lead's.
  function technicalAttachments(q) {
    var list = (q.attachments || []).slice();
    if (q.leadId) {
      var lead = (window.RevOpsStore.getCollection('leads') || []).find(function (l) { return l.id === q.leadId || l.leadNumber === q.leadId; });
      (lead && Array.isArray(lead.attachments) ? lead.attachments : []).forEach(function (att) {
        var key = att.url || att.name;
        if (!list.some(function (x) { return (x.url || x.name) === key; })) list.push(Object.assign({ fromLead: true }, att));
      });
    }
    return list.filter(function (att) { return att && !att.uploading && (att.url || att.dataUrl || att.data); });
  }

  // Builds the complete quotation PDF. Returns {bytes, blob, pageCount,
  // included: [names], notIncluded: [{name, reason}], attachments}.
  async function buildCompletePdf(q, opts) {
    opts = opts || {};
    var progress = opts.onProgress || function () {};
    if (!window.PDFLib) throw new Error('PDF engine (pdf-lib) failed to load. Check your internet connection and refresh the page.');
    if (!window.html2canvas) throw new Error('PDF engine (html2canvas) failed to load. Check your internet connection and refresh the page.');
    var PDFLib = window.PDFLib;
    ensureCss();

    // 1. Load the technical documents first (page counts go in the index).
    progress('Reading attached documents...');
    var atts = technicalAttachments(q);
    var info = [];
    for (var i = 0; i < atts.length; i++) {
      var att = atts[i], k = kindOf(att), entry = { name: att.name, att: att, included: false, reason: '' };
      if (k === 'other') {
        entry.reason = 'Word/Excel/other files cannot be merged yet';
      } else {
        try {
          var bytes = await fetchBytes(att);
          if (k === 'pdf') {
            entry.doc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
            entry.pages = entry.doc.getPageCount();
          } else {
            entry.imgBytes = bytes; entry.imgKind = k; entry.pages = 1;
          }
          entry.included = entry.pages > 0;
        } catch (e) {
          // A PDF/photo that SHOULD be inside but isn't (download blocked -
          // e.g. Storage bucket CORS not set - or a damaged file). The Send
          // flow asks before sending in that case; never silently skipped.
          entry.mergeFailed = true;
          var msg = String(e && e.message || e);
          entry.reason = /failed to fetch|networkerror|load failed|cors/i.test(msg)
            ? 'could not be downloaded from storage (' + msg + ')'
            : 'could not be read (' + msg + ')';
        }
      }
      info.push(entry);
    }

    // 2. Lay out the letter pages.
    progress('Laying out the covering letter...');
    var blocks = buildBlocks(q, info);
    var host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:-99999px;top:0;width:' + A4_W_PX + 'px';
    document.body.appendChild(host);
    try {
      var pagesA = layout(host, blocks.a);
      var pagesB = layout(host, blocks.b);
      // Page numbers of the enclosed documents (letter pages come first).
      var next = pagesA.length + 1;
      info.forEach(function (x, idx) {
        if (!x.included) return;
        var span = host.querySelector('[data-clq-pages="' + idx + '"]');
        var range = x.pages > 1 ? 'pages ' + next + '-' + (next + x.pages - 1) : 'page ' + next;
        if (span) span.textContent = range;
        x.range = range;
        next += x.pages;
      });

      // 3. Rasterize each page and assemble.
      var out = await PDFLib.PDFDocument.create();
      async function addRaster(pageDiv, n, total) {
        progress('Creating page ' + n + ' of ' + total + '...');
        var canvas = await window.html2canvas(pageDiv, { scale: 2, useCORS: true, backgroundColor: '#ffffff', width: A4_W_PX, height: A4_H_PX });
        var jpg = await out.embedJpg(dataUrlToBytes(canvas.toDataURL('image/jpeg', 0.88)));
        out.addPage([A4_W_PT, A4_H_PT]).drawImage(jpg, { x: 0, y: 0, width: A4_W_PT, height: A4_H_PT });
      }
      var totalRaster = pagesA.length + pagesB.length, n = 0;
      for (var a = 0; a < pagesA.length; a++) await addRaster(pagesA[a], ++n, totalRaster);
      progress('Merging attached documents...');
      for (var j = 0; j < info.length; j++) {
        var x = info[j];
        if (!x.included) continue;
        if (x.doc) {
          var copied = await out.copyPages(x.doc, x.doc.getPageIndices());
          copied.forEach(function (p) { out.addPage(p); });
        } else {
          var img = x.imgKind === 'png' ? await out.embedPng(x.imgBytes) : await out.embedJpg(x.imgBytes);
          var pg = out.addPage([A4_W_PT, A4_H_PT]);
          var m = 36, maxW = A4_W_PT - 2 * m, maxH = A4_H_PT - 2 * m - 20;
          var s = Math.min(maxW / img.width, maxH / img.height, 1);
          var w = img.width * s, h = img.height * s;
          pg.drawImage(img, { x: (A4_W_PT - w) / 2, y: A4_H_PT - m - h, width: w, height: h });
        }
      }
      for (var bIdx = 0; bIdx < pagesB.length; bIdx++) await addRaster(pagesB[bIdx], ++n, totalRaster);

      // 4. Footer on every page.
      var font = await out.embedFont(PDFLib.StandardFonts.Helvetica);
      var all = out.getPages(), N = all.length;
      var ascii = function (s) { return String(s || '').replace(/[^\x20-\x7E]/g, ''); };
      all.forEach(function (p, idx) {
        var txt = ascii(blocks.coShort + '  |  ' + q.quoteNumber + ((q.revision || 1) > 1 ? ' (Ver ' + q.revision + ')' : '') + '  |  Page ' + (idx + 1) + ' of ' + N);
        var size = 7, tw = font.widthOfTextAtSize(txt, size), pw = p.getWidth();
        p.drawText(txt, { x: (pw - tw) / 2, y: 12, size: size, font: font, color: PDFLib.rgb(0.39, 0.45, 0.55) });
      });
      out.setTitle(ascii('Quotation ' + q.quoteNumber + ' - ' + (q.customerName || '')));
      var bytesOut = await out.save();
      return {
        bytes: bytesOut,
        blob: new Blob([bytesOut], { type: 'application/pdf' }),
        pageCount: N,
        included: info.filter(function (x) { return x.included; }).map(function (x) { return x.name; }),
        notIncluded: info.filter(function (x) { return !x.included; }).map(function (x) { return { name: x.name, reason: x.reason }; }),
        mergeFailed: info.filter(function (x) { return x.mergeFailed; }).map(function (x) { return { name: x.name, reason: x.reason }; }),
        attachments: atts,
        includedAttachments: info.filter(function (x) { return x.included; }).map(function (x) { return x.att; })
      };
    } finally {
      document.body.removeChild(host);
    }
  }

  function fileNameFor(q) {
    return 'Quotation_' + String(q.quoteNumber || 'draft').replace(/[^A-Za-z0-9_-]/g, '_') + '_Ver' + (q.revision || 1) + '.pdf';
  }

  window.QuoteCover = {
    coverVerticalOf: coverVerticalOf,
    isCoverVertical: function (v) { return !!coverVerticalOf(v); },
    canMerge: function (att) { return kindOf(att || {}) !== 'other'; },
    defaultTermsText: defaultTermsText,
    parseTerms: parseTerms,
    preparerFor: preparerFor,
    titleFor: titleFor,
    technicalAttachments: technicalAttachments,
    buildCompletePdf: buildCompletePdf,
    fileNameFor: fileNameFor
  };
})();
