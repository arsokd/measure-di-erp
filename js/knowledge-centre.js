// Knowledge Centre (Director's request, 2026-12-16).
//
// One page, three tabs:
//   - Product Catalogue: description, applications, specifications,
//     photos, brochures (files) and YouTube video links.
//   - Induction Kit: what a new joiner should read/watch first; each
//     person ticks "I have read this" and admins see everyone's progress.
//   - FAQ & Selling Skills: product questions, objection handling and
//     negotiation (this is also the "complaint redressal" guidance -
//     how sales/service should answer a customer's objections).
//
// Rules agreed with the owner:
//   - Content is written by the Measure DI team only: Admin / Super Admin
//     add, edit and delete; everyone else reads (firestore.rules enforces
//     the same: knowledgeCentre write = isMasterDataAdmin()).
//   - NO PRICES anywhere - saving is refused if the text looks like an
//     amount (₹ 500, Rs. 500, INR 500, 500/-).
//   - English, Tamil and Hindi, like the User Guide. English is required;
//     Tamil/Hindi are optional and fall back to English when empty.
//
// The same collection also holds one settings record,
// 'kc_settings_huddle' (morning huddle time + Google Meet link), read by
// the huddle reminder in auth-guard.js.
(function () {
  var COL = 'knowledgeCentre';
  var ACK_COL = 'knowledgeAcks';
  var HUDDLE_ID = 'kc_settings_huddle';
  var LANGS = ['en', 'ta', 'hi'];
  var FAQ_CATS = ['Product', 'Objection Handling', 'Negotiation'];

  var T = {
    en: { description: 'Description', applications: 'Applications', specs: 'Specifications', videos: 'Videos', files: 'Photos & brochures', answer: 'Answer', markRead: 'Mark as read', read: 'Read', yourProgress: 'Your induction progress', items: 'items', empty: 'Nothing here yet. The Measure DI team will add content soon.', all: 'All', notTranslated: 'Shown in English (not yet translated)', watch: 'Watch on YouTube', huddle: 'Morning Huddle', huddleText: 'Every working day, 10 minutes with the field team - plan what is to be done today.', join: 'Join Google Meet', noLink: 'Meeting link not set yet - you will be told on phone/WhatsApp.' },
    ta: { description: 'விளக்கம்', applications: 'பயன்பாடுகள்', specs: 'விவரக்குறிப்புகள்', videos: 'வீடியோக்கள்', files: 'படங்கள் & பிரசுரங்கள்', answer: 'பதில்', markRead: 'படித்தேன் என குறி', read: 'படித்தது', yourProgress: 'உங்கள் அறிமுகப் பயிற்சி முன்னேற்றம்', items: 'உருப்படிகள்', empty: 'இங்கு இன்னும் எதுவும் இல்லை. Measure DI குழு விரைவில் சேர்க்கும்.', all: 'அனைத்தும்', notTranslated: 'ஆங்கிலத்தில் காட்டப்படுகிறது (இன்னும் மொழிபெயர்க்கவில்லை)', watch: 'YouTube-இல் பார்க்கவும்', huddle: 'காலை ஹடில் கூட்டம்', huddleText: 'ஒவ்வொரு வேலை நாளும், களக் குழுவுடன் 10 நிமிடங்கள் - இன்று என்ன செய்ய வேண்டும் என்று திட்டமிடுங்கள்.', join: 'Google Meet-இல் சேரவும்', noLink: 'கூட்ட இணைப்பு இன்னும் அமைக்கப்படவில்லை - தொலைபேசி/WhatsApp மூலம் தெரிவிக்கப்படும்.' },
    hi: { description: 'विवरण', applications: 'उपयोग', specs: 'विनिर्देश', videos: 'वीडियो', files: 'फ़ोटो और ब्रोशर', answer: 'उत्तर', markRead: 'पढ़ लिया', read: 'पढ़ा', yourProgress: 'आपकी इंडक्शन प्रगति', items: 'आइटम', empty: 'अभी यहाँ कुछ नहीं है। Measure DI टीम जल्द ही सामग्री जोड़ेगी।', all: 'सभी', notTranslated: 'अंग्रेज़ी में दिखाया गया (अभी अनुवाद नहीं हुआ)', watch: 'YouTube पर देखें', huddle: 'मॉर्निंग हडल', huddleText: 'हर कार्य दिवस, फ़ील्ड टीम के साथ 10 मिनट - आज क्या करना है इसकी योजना बनाएं।', join: 'Google Meet में जुड़ें', noLink: 'मीटिंग लिंक अभी सेट नहीं है - फ़ोन/WhatsApp पर बताया जाएगा।' }
  };
  var FAQ_CAT_LABEL = {
    'Product': { en: 'Product', ta: 'தயாரிப்பு', hi: 'उत्पाद' },
    'Objection Handling': { en: 'Objection Handling', ta: 'ஆட்சேபனைகளைக் கையாளுதல்', hi: 'आपत्ति प्रबंधन' },
    'Negotiation': { en: 'Negotiation', ta: 'பேச்சுவார்த்தை', hi: 'मोलभाव / बातचीत' }
  };

  function store() { return window.RevOpsStore; }
  function esc(s) { return (window.escapeHtml ? window.escapeHtml(s == null ? '' : String(s)) : String(s == null ? '' : s)); }
  function nl2br(s) { return esc(s).replace(/\n/g, '<br>'); }
  function myId() { return localStorage.getItem('employeeId') || ''; }
  function canEdit() {
    var r = localStorage.getItem('userRole');
    return r === 'super_admin' || r === 'admin';
  }

  // "No prices" guard: an amount written with a currency sign/word, or the
  // Indian "500/-" style. Plain numbers (capacity 500 kg, 3 years) are fine.
  var PRICE_RE = /(₹\s*\d|\bRs\.?\s*\d|\bINR\s*\d|\d\s*\/-)/i;
  function looksLikePrice(text) { return PRICE_RE.test(String(text || '')); }

  function youtubeId(url) {
    var m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{6,})/);
    return m ? m[1] : '';
  }

  var KC = {
    lang: 'en',
    tab: 'product',
    faqCat: '',

    init: function () {
      var saved = localStorage.getItem('kcLang');
      if (LANGS.indexOf(saved) >= 0) this.lang = saved;
      var tab = (new URLSearchParams(location.search)).get('tab');
      if (['product', 'induction', 'faq'].indexOf(tab) >= 0) this.tab = tab;
      if (canEdit()) document.getElementById('kc-add-btn').classList.remove('hidden');
      var self = this;
      if (store()) store().onAnySync = function () { self.render(); };
      this.render();
    },

    t: function (key) { return (T[this.lang] && T[this.lang][key]) || T.en[key] || key; },

    // Text for the chosen language, falling back to English.
    pick: function (obj) {
      if (!obj) return { text: '', fallback: false };
      if (typeof obj === 'string') return { text: obj, fallback: false };
      var v = obj[this.lang];
      if (v && String(v).trim()) return { text: v, fallback: false };
      return { text: obj.en || '', fallback: this.lang !== 'en' && !!obj.en };
    },

    items: function () {
      return (store().getCollection(COL) || []).filter(function (it) { return it && it.type && it.type !== 'settings'; });
    },

    myAcks: function () {
      var me = myId();
      var set = {};
      (store().getCollection(ACK_COL) || []).forEach(function (a) { if (a.employeeId === me) set[a.itemId] = a; });
      return set;
    },

    setLang: function (l) { this.lang = l; localStorage.setItem('kcLang', l); this.render(); },
    setTab: function (t) { this.tab = t; this.faqCat = ''; this.render(); },
    setFaqCat: function (c) { this.faqCat = c; this.render(); },

    render: function () {
      var self = this;
      document.querySelectorAll('#kc-lang-switch button').forEach(function (b) {
        var on = b.getAttribute('data-lang') === self.lang;
        b.className = 'px-3 py-2 text-xs font-bold cursor-pointer ' + (on ? 'bg-[#982B68] text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700');
      });
      document.querySelectorAll('#kc-tabs button').forEach(function (b) {
        var on = b.getAttribute('data-tab') === self.tab;
        b.className = 'px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ' + (on ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700');
      });
      this.renderHuddleCard();

      var q = (document.getElementById('kc-search').value || '').toLowerCase().trim();
      var list = this.items().filter(function (it) { return it.type === self.tab; });
      if (this.tab === 'faq' && this.faqCat) list = list.filter(function (it) { return (it.faqCategory || 'Product') === self.faqCat; });
      if (q) {
        list = list.filter(function (it) {
          var hay = [it.category, it.faqCategory];
          ['title', 'body', 'applications', 'specs'].forEach(function (f) {
            if (it[f]) LANGS.forEach(function (l) { hay.push(it[f][l]); });
          });
          return hay.join(' ').toLowerCase().indexOf(q) >= 0;
        });
      }
      list.sort(function (a, b) {
        var oa = Number(a.order) || 9999, ob = Number(b.order) || 9999;
        if (oa !== ob) return oa - ob;
        return String(self.pick(a.title).text).localeCompare(String(self.pick(b.title).text));
      });

      // FAQ category chips
      var chips = document.getElementById('kc-faq-filter');
      if (this.tab === 'faq') {
        chips.classList.remove('hidden');
        chips.innerHTML = [''].concat(FAQ_CATS).map(function (c) {
          var on = self.faqCat === c;
          var label = c ? FAQ_CAT_LABEL[c][self.lang] : self.t('all');
          return '<button type="button" onclick="KC.setFaqCat(\'' + c + '\')" class="px-3 py-1.5 rounded-full text-[11px] font-bold cursor-pointer ' + (on ? 'bg-amber-500 text-slate-900' : 'bg-slate-800 text-slate-300 hover:bg-slate-700') + '">' + esc(label) + '</button>';
        }).join('');
      } else {
        chips.classList.add('hidden');
        chips.innerHTML = '';
      }

      // Induction progress (own) + admin table
      var acks = this.myAcks();
      var prog = document.getElementById('kc-induction-progress');
      var adminBox = document.getElementById('kc-admin-progress');
      prog.innerHTML = '';
      adminBox.innerHTML = '';
      if (this.tab === 'induction') {
        var all = this.items().filter(function (it) { return it.type === 'induction'; });
        if (all.length) {
          var done = all.filter(function (it) { return acks[it.id]; }).length;
          var pct = Math.round(done * 100 / all.length);
          prog.innerHTML = '<div class="bg-slate-850 border border-slate-800 rounded-2xl p-4">' +
            '<div class="flex justify-between text-xs font-bold text-slate-300 mb-2"><span>' + esc(this.t('yourProgress')) + '</span><span>' + done + ' / ' + all.length + ' ' + esc(this.t('items')) + '</span></div>' +
            '<div class="h-2 bg-slate-800 rounded-full overflow-hidden"><div class="h-2 bg-emerald-500" style="width:' + pct + '%"></div></div></div>';
          if (canEdit()) adminBox.innerHTML = this.adminProgressHtml(all);
        }
      }

      var box = document.getElementById('kc-content');
      if (!list.length) {
        box.innerHTML = '<div class="md:col-span-2 text-center text-sm text-slate-400 bg-slate-850 border border-dashed border-slate-700 rounded-2xl p-10">' + esc(this.t('empty')) + '</div>';
        return;
      }
      box.innerHTML = list.map(function (it) { return self.cardHtml(it, acks); }).join('');
    },

    section: function (label, obj, isFallbackShown) {
      var p = this.pick(obj);
      if (!p.text) return '';
      return '<div><div class="text-[10px] uppercase tracking-wider font-black text-slate-500 mb-1">' + esc(label) + '</div>' +
        '<div class="text-sm text-slate-200 leading-relaxed">' + nl2br(p.text) + '</div></div>';
    },

    cardHtml: function (it, acks) {
      var self = this;
      var title = this.pick(it.title);
      var anyFallback = title.fallback;
      ['body', 'applications', 'specs'].forEach(function (f) { if (self.pick(it[f]).fallback) anyFallback = true; });
      var head = '<div class="flex items-start justify-between gap-2">' +
        '<div><h3 class="text-base font-black text-white">' + esc(title.text) + '</h3>' +
        (it.type === 'product' && it.category ? '<div class="text-[11px] text-sky-300 font-bold mt-0.5">' + esc(it.category) + '</div>' : '') +
        (it.type === 'faq' ? '<div class="text-[11px] text-amber-300 font-bold mt-0.5">' + esc((FAQ_CAT_LABEL[it.faqCategory || 'Product'] || FAQ_CAT_LABEL.Product)[this.lang]) + '</div>' : '') +
        '</div>' +
        (canEdit() ? '<div class="flex gap-1 shrink-0">' +
          '<button type="button" onclick="KC.openEditor(\'' + esc(it.id) + '\')" class="px-2 py-1 bg-slate-700 hover:bg-slate-600 rounded-lg text-[10px] font-bold cursor-pointer">Edit</button>' +
          '<button type="button" onclick="KC.remove(\'' + esc(it.id) + '\')" class="px-2 py-1 bg-rose-700 hover:bg-rose-600 rounded-lg text-[10px] font-bold cursor-pointer">Delete</button></div>' : '') +
        '</div>';

      var parts = [];
      if (it.type === 'product') {
        parts.push(this.section(this.t('description'), it.body));
        parts.push(this.section(this.t('applications'), it.applications));
        parts.push(this.section(this.t('specs'), it.specs));
      } else if (it.type === 'faq') {
        parts.push(this.section(this.t('answer'), it.body));
      } else {
        parts.push(this.section(this.t('description'), it.body));
      }

      var files = it.files || [];
      var photos = files.filter(function (f) { return /^image\//.test(f.type || ''); });
      var docs = files.filter(function (f) { return !/^image\//.test(f.type || ''); });
      if (photos.length) {
        parts.push('<div class="flex flex-wrap gap-2">' + photos.map(function (f) {
          return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener"><img src="' + esc(f.url) + '" alt="' + esc(f.name) + '" class="h-24 w-24 object-cover rounded-lg border border-slate-700"></a>';
        }).join('') + '</div>');
      }
      if (docs.length) {
        parts.push('<div><div class="text-[10px] uppercase tracking-wider font-black text-slate-500 mb-1">' + esc(this.t('files')) + '</div>' +
          docs.map(function (f) {
            return '<a href="' + esc(f.url) + '" target="_blank" rel="noopener" class="block text-xs text-sky-300 hover:underline">📎 ' + esc(f.name) + '</a>';
          }).join('') + '</div>');
      }
      var vids = (it.videos || []).filter(Boolean);
      if (vids.length) {
        parts.push('<div><div class="text-[10px] uppercase tracking-wider font-black text-slate-500 mb-1">' + esc(this.t('videos')) + '</div><div class="flex flex-wrap gap-2">' +
          vids.map(function (v) {
            var id = youtubeId(v);
            var thumb = id ? '<img src="https://img.youtube.com/vi/' + id + '/mqdefault.jpg" alt="" class="w-40 h-[90px] object-cover rounded-lg border border-slate-700">' : '';
            return '<a href="' + esc(v) + '" target="_blank" rel="noopener" class="kc-video block text-xs text-rose-300 hover:underline">' + thumb + '<span>▶ ' + esc(self.t('watch')) + '</span></a>';
          }).join('') + '</div></div>');
      }

      var foot = '';
      if (it.type === 'induction') {
        var a = acks[it.id];
        foot = a
          ? '<div class="text-xs font-bold text-emerald-400">✓ ' + esc(this.t('read')) + ' · ' + esc(String(a.readAt || '').slice(0, 10)) + '</div>'
          : '<button type="button" onclick="KC.markRead(\'' + esc(it.id) + '\')" class="kc-mark-read px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold cursor-pointer">✓ ' + esc(this.t('markRead')) + '</button>';
      }
      if (anyFallback) foot += '<div class="text-[10px] text-slate-500 italic">' + esc(this.t('notTranslated')) + '</div>';

      return '<div class="kc-card bg-slate-850 border border-slate-800 rounded-2xl p-5 space-y-3" data-id="' + esc(it.id) + '">' + head + parts.filter(Boolean).join('') + foot + '</div>';
    },

    adminProgressHtml: function (all) {
      var acks = store().getCollection(ACK_COL) || [];
      var ids = {};
      all.forEach(function (it) { ids[it.id] = true; });
      var count = {};
      acks.forEach(function (a) { if (ids[a.itemId]) count[a.employeeId] = (count[a.employeeId] || 0) + 1; });
      var emps = (store().getCollection('employees') || []).filter(function (e) { return e && e.isActive !== false && e.name; });
      emps.sort(function (a, b) { return (count[a.id] || 0) - (count[b.id] || 0) || String(a.name).localeCompare(String(b.name)); });
      if (!emps.length) return '';
      return '<div class="bg-slate-850 border border-slate-800 rounded-2xl p-4 mt-2">' +
        '<div class="text-sm font-black text-white mb-2">Team induction progress (visible to Admin only)</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">' +
        emps.map(function (e) {
          var n = count[e.id] || 0;
          var full = n >= all.length;
          return '<div class="flex justify-between text-xs bg-slate-900 rounded-lg px-3 py-2"><span class="text-slate-200">' + esc(e.name) + '</span>' +
            '<span class="font-bold ' + (full ? 'text-emerald-400' : (n ? 'text-amber-300' : 'text-slate-500')) + '">' + n + ' / ' + all.length + '</span></div>';
        }).join('') + '</div></div>';
    },

    markRead: function (itemId) {
      var me = myId();
      if (!me) { alert('Please log in again.'); return; }
      var id = store().firestoreSafeId('kca_' + me + '_' + itemId);
      store().saveRecord(ACK_COL, {
        id: id, employeeId: me, itemId: itemId,
        employeeName: localStorage.getItem('userName') || '',
        readAt: new Date().toISOString()
      });
      this.render();
    },

    remove: function (id) {
      if (!canEdit()) return;
      var it = this.items().filter(function (x) { return x.id === id; })[0];
      if (!it) return;
      if (!confirm('Delete "' + (this.pick(it.title).text || 'this item') + '"? This cannot be undone.')) return;
      store().deleteItem(COL, id);
      this.render();
    },

    // ---------- Editor (Admin / Super Admin) ----------
    _draft: null,

    openEditor: function (id) {
      if (!canEdit()) { alert('Only Admin / Super Admin can add or edit Knowledge Centre content.'); return; }
      var existing = id ? this.items().filter(function (x) { return x.id === id; })[0] : null;
      this._draft = existing ? JSON.parse(JSON.stringify(existing)) : {
        type: this.tab, faqCategory: this.faqCat || 'Product', category: '', order: '',
        title: {}, body: {}, applications: {}, specs: {}, videos: [], files: []
      };
      this._renderEditor();
      document.getElementById('kc-modal').classList.remove('hidden');
    },

    close: function () {
      document.getElementById('kc-modal').classList.add('hidden');
      this._draft = null;
    },

    _langFields: function (field, label, rows) {
      var d = this._draft[field] || {};
      var names = { en: 'English *', ta: 'தமிழ் (Tamil)', hi: 'हिन्दी (Hindi)' };
      return '<div class="space-y-1"><div class="text-xs font-black text-slate-300">' + esc(label) + '</div>' +
        '<div class="grid grid-cols-1 md:grid-cols-3 gap-2">' + LANGS.map(function (l) {
          var input = rows > 1
            ? '<textarea id="kc-f-' + field + '-' + l + '" rows="' + rows + '" class="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white">' + esc(d[l] || '') + '</textarea>'
            : '<input id="kc-f-' + field + '-' + l + '" value="' + esc(d[l] || '') + '" class="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white">';
          return '<label class="block"><span class="text-[10px] text-slate-500">' + names[l] + '</span>' + input + '</label>';
        }).join('') + '</div></div>';
    },

    _readForm: function () {
      var d = this._draft;
      var g = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
      d.type = g('kc-f-type') || d.type;
      d.faqCategory = g('kc-f-faqcat') || d.faqCategory;
      d.category = g('kc-f-category').trim();
      d.order = g('kc-f-order').trim();
      ['title', 'body', 'applications', 'specs'].forEach(function (f) {
        LANGS.forEach(function (l) {
          var el = document.getElementById('kc-f-' + f + '-' + l);
          if (el) { d[f] = d[f] || {}; d[f][l] = el.value.trim(); }
        });
      });
      d.videos = g('kc-f-videos').split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
    },

    _renderEditor: function () {
      var d = this._draft;
      var typeSel = '<select id="kc-f-type" onchange="KC._readForm();KC._renderEditor()" class="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white">' +
        [['product', 'Product Catalogue'], ['induction', 'Induction Kit'], ['faq', 'FAQ & Selling Skills']].map(function (o) {
          return '<option value="' + o[0] + '"' + (d.type === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select>';
      var html = '<div class="flex justify-between items-center"><h2 class="text-lg font-black text-white">' + (d.id ? 'Edit' : 'Add') + ' Knowledge Centre content</h2>' +
        '<button type="button" onclick="KC.close()" class="text-slate-400 hover:text-white text-xl cursor-pointer">&times;</button></div>' +
        '<div class="text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">No prices: text with ₹ / Rs / INR amounts or "500/-" will not be saved. English is required; Tamil and Hindi are optional (English is shown when they are empty).</div>' +
        '<div class="flex flex-wrap gap-3 items-end">' +
          '<label class="text-xs text-slate-300 font-bold">Section<br>' + typeSel + '</label>' +
          (d.type === 'faq' ? '<label class="text-xs text-slate-300 font-bold">FAQ type<br><select id="kc-f-faqcat" class="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white">' +
            FAQ_CATS.map(function (c) { return '<option' + (d.faqCategory === c ? ' selected' : '') + '>' + c + '</option>'; }).join('') + '</select></label>' : '') +
          '<label class="text-xs text-slate-300 font-bold">' + (d.type === 'product' ? 'Product group (e.g. Weighbridge)' : 'Group (optional)') + '<br><input id="kc-f-category" value="' + esc(d.category || '') + '" class="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"></label>' +
          '<label class="text-xs text-slate-300 font-bold">Order (1 = first)<br><input id="kc-f-order" type="number" min="1" value="' + esc(d.order || '') + '" class="w-24 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white"></label>' +
        '</div>' +
        this._langFields('title', d.type === 'faq' ? 'Question' : 'Title', 1) +
        this._langFields('body', d.type === 'faq' ? 'Answer' : 'Description', 4);
      if (d.type === 'product') {
        html += this._langFields('applications', 'Applications (where it is used)', 3) +
          this._langFields('specs', 'Specifications (no prices)', 3);
      }
      html += '<label class="block text-xs text-slate-300 font-bold">YouTube video links (one per line)<textarea id="kc-f-videos" rows="2" class="mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white">' + esc((d.videos || []).join('\n')) + '</textarea></label>' +
        '<div class="space-y-1"><div class="text-xs font-black text-slate-300">Photos &amp; brochures (PDF, images)</div>' +
        (d.files || []).map(function (f, i) {
          return '<div class="flex items-center gap-2 text-xs"><span class="text-sky-300 truncate">📎 ' + esc(f.name) + '</span><button type="button" onclick="KC._removeFile(' + i + ')" class="text-rose-400 hover:text-rose-300 cursor-pointer">remove</button></div>';
        }).join('') +
        '<input type="file" id="kc-f-file" multiple accept="image/*,.pdf,.ppt,.pptx,.doc,.docx" onchange="KC._upload(this)" class="text-xs text-slate-300">' +
        '<div id="kc-upload-status" class="text-[11px] text-slate-400"></div></div>' +
        '<div class="flex justify-end gap-2 pt-2 border-t border-slate-800">' +
          '<button type="button" onclick="KC.close()" class="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold cursor-pointer">Cancel</button>' +
          '<button type="button" id="kc-save-btn" onclick="KC.save()" class="px-4 py-2 bg-[#982B68] hover:bg-[#7d2256] text-white rounded-xl text-xs font-bold cursor-pointer">Save</button></div>';
      document.getElementById('kc-modal-body').innerHTML = html;
    },

    _removeFile: function (i) {
      this._readForm();
      this._draft.files.splice(i, 1);
      this._renderEditor();
    },

    _upload: function (input) {
      var self = this;
      var files = Array.prototype.slice.call(input.files || []);
      if (!files.length) return;
      this._readForm();
      var status = document.getElementById('kc-upload-status');
      var tooBig = files.filter(function (f) { return f.size > 20 * 1024 * 1024; });
      if (tooBig.length) { alert('Each file must be under 20 MB: ' + tooBig.map(function (f) { return f.name; }).join(', ')); return; }
      status.textContent = 'Uploading ' + files.length + ' file(s)...';
      Promise.all(files.map(function (f) { return store().uploadAttachmentToStorage(f, COL); }))
        .then(function (res) {
          self._draft.files = (self._draft.files || []).concat(res);
          self._renderEditor();
        })
        .catch(function (err) {
          status.textContent = '';
          alert('Upload failed: ' + (err && err.message ? err.message : err));
        });
    },

    save: function () {
      if (!canEdit()) return;
      this._readForm();
      var d = this._draft;
      if (!d.title.en) { alert('Please enter the ' + (d.type === 'faq' ? 'question' : 'title') + ' in English.'); return; }
      if (!d.body.en) { alert('Please enter the ' + (d.type === 'faq' ? 'answer' : 'description') + ' in English.'); return; }
      var allText = [d.category];
      ['title', 'body', 'applications', 'specs'].forEach(function (f) { LANGS.forEach(function (l) { allText.push((d[f] || {})[l]); }); });
      if (looksLikePrice(allText.join('\n'))) {
        alert('Prices are not allowed in the Knowledge Centre. Please remove the amount (₹ / Rs / INR / "/-") and save again.');
        return;
      }
      var bad = d.videos.filter(function (v) { return !/^https?:\/\//i.test(v); });
      if (bad.length) { alert('Video links must start with https:// - check: ' + bad.join(', ')); return; }
      if (d.type !== 'product') { d.applications = {}; d.specs = {}; }
      if (d.type !== 'faq') delete d.faqCategory;
      d.updatedAt = new Date().toISOString();
      d.updatedBy = myId();
      d.updatedByName = localStorage.getItem('userName') || '';
      if (!d.id) {
        d.id = 'kc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
        d.createdAt = d.updatedAt;
      }
      store().saveRecord(COL, d);
      this.tab = d.type;
      this.close();
      this.render();
    },

    // ---------- Morning huddle settings ----------
    huddleSettings: function () {
      var rec = (store().getCollection(COL) || []).filter(function (x) { return x.id === HUDDLE_ID; })[0] || {};
      return {
        enabled: rec.enabled !== false,
        time: rec.time || '09:15',
        meetLink: rec.meetLink || ''
      };
    },

    renderHuddleCard: function () {
      var s = this.huddleSettings();
      var box = document.getElementById('kc-huddle-card');
      if (!box) return;
      var h = s.time.split(':');
      var hh = Number(h[0]), mm = h[1] || '00';
      var label = ((hh % 12) || 12) + ':' + mm + (hh < 12 ? ' AM' : ' PM');
      var html = '<div class="bg-gradient-to-r from-sky-900/60 to-slate-850 border border-sky-800 rounded-2xl p-4 flex flex-col md:flex-row md:items-center gap-3">' +
        '<div class="flex-1"><div class="text-sm font-black text-white">☀️ ' + esc(this.t('huddle')) + ' · ' + esc(label) + (s.enabled ? '' : ' <span class="text-[10px] text-slate-400">(reminder switched off)</span>') + '</div>' +
        '<div class="text-xs text-slate-300 mt-0.5">' + esc(this.t('huddleText')) + '</div></div>' +
        (s.meetLink ? '<a href="' + esc(s.meetLink) + '" target="_blank" rel="noopener" class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold text-center">🎥 ' + esc(this.t('join')) + '</a>'
          : '<div class="text-[11px] text-slate-400">' + esc(this.t('noLink')) + '</div>') +
        (canEdit() ? '<button type="button" onclick="KC.editHuddle()" class="px-3 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold cursor-pointer">⚙ Huddle settings</button>' : '') +
        '</div>';
      box.innerHTML = html;
    },

    editHuddle: function () {
      if (!canEdit()) return;
      var s = this.huddleSettings();
      document.getElementById('kc-modal-body').innerHTML =
        '<div class="flex justify-between items-center"><h2 class="text-lg font-black text-white">Morning Huddle reminder</h2>' +
        '<button type="button" onclick="KC.close()" class="text-slate-400 hover:text-white text-xl cursor-pointer">&times;</button></div>' +
        '<p class="text-xs text-slate-400">Everyone gets a reminder on the app from 45 minutes before this time until 15 minutes after, once a day. It is only a reminder - it does not stop punch-in, punch-out or DWM.</p>' +
        '<label class="block text-xs text-slate-300 font-bold">Huddle time<br><input type="time" id="kc-h-time" value="' + esc(s.time) + '" class="mt-1 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-white"></label>' +
        '<label class="block text-xs text-slate-300 font-bold">Google Meet link (same link every day)<br><input id="kc-h-link" value="' + esc(s.meetLink) + '" placeholder="https://meet.google.com/xxx-xxxx-xxx" class="mt-1 w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-sm text-white"></label>' +
        '<label class="flex items-center gap-2 text-xs text-slate-300 font-bold"><input type="checkbox" id="kc-h-enabled"' + (s.enabled ? ' checked' : '') + '> Show the reminder to everyone</label>' +
        '<div class="flex justify-end gap-2 pt-2 border-t border-slate-800">' +
          '<button type="button" onclick="KC.close()" class="px-4 py-2 bg-slate-700 hover:bg-slate-600 rounded-xl text-xs font-bold cursor-pointer">Cancel</button>' +
          '<button type="button" onclick="KC.saveHuddle()" class="px-4 py-2 bg-[#982B68] hover:bg-[#7d2256] text-white rounded-xl text-xs font-bold cursor-pointer">Save</button></div>';
      document.getElementById('kc-modal').classList.remove('hidden');
    },

    saveHuddle: function () {
      if (!canEdit()) return;
      var time = document.getElementById('kc-h-time').value || '09:15';
      var link = document.getElementById('kc-h-link').value.trim();
      if (link && !/^https:\/\//i.test(link)) { alert('The meeting link must start with https://'); return; }
      store().saveRecord(COL, {
        id: HUDDLE_ID, type: 'settings', time: time, meetLink: link,
        enabled: document.getElementById('kc-h-enabled').checked,
        updatedAt: new Date().toISOString(), updatedByName: localStorage.getItem('userName') || ''
      });
      this.close();
      this.render();
    }
  };

  KC._looksLikePrice = looksLikePrice;
  KC._youtubeId = youtubeId;
  window.KC = KC;
})();
