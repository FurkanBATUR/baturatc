/* BATURATC — Radar POV dersi
 * radar.html?ders=1 ile açılır. engine.js'ten sonra, radar.js'ten ÖNCE yüklenir.
 * Ağ katmanına (ATC_NET) araya girip durum mesajlarını okur.
 * Okun harita üzerindeki yerini bulmak için radar.js'in verdiği window.BATURATC_VIEW kullanılır.
 * Yalnızca tek kişilik tarayıcı modunda çalışır (ortak odayı bozmamak için).
 */
(function () {
  'use strict';
  if (!/[?&]ders=1(&|$)/.test(location.search)) return;
  if (!window.ATC_NET || !window.ATC_NET.createATCNetwork) return;

  var net = null;
  var state = null;
  var mode = '';
  var setupStarted = false;
  var settingUp = false;
  var stepIdx = -1;
  var stepDone = false;
  var timer = null;
  var card = null;
  var arrow = null;
  var lastHtml = '';

  // Ders boyunca tutulan durumlar
  var base = {};            // adım girişinde ölçülen başlangıç değerleri
  var lastChain = [];       // TAXI'ye basıldığı andaki çizili rota
  var aloneOk = false;      // tek başına yapılan taxi doğru mu
  var aloneMsg = '';
  var aloneSince = 0;
  var lineupPressed = false;
  var lineupAtZone = false;

  // 22 numaralı park → 21L pisti bekleme noktası (A1). Her nokta taksi yolu üzerinde.
  var GUIDE = ['PB22', 'PB15', 'B2R_MID', 'A_B1', 'A_E_2', 'A_E_3', 'A_CRV', 'TWY_A1_S'];
  var GL = [];  // rota noktalarının ekrandaki isimleri (engine.js etiketlerinden okunur)
  var LABEL_MAP = {};

  function airport() { return window.AIRPORT_DATA || null; }
  function initLabels() {
    var A = airport();
    if (!A || GL.length) return;
    GUIDE.forEach(function (id) { GL.push(A.WAYPOINT_MAP[id] ? A.WAYPOINT_MAP[id].label : id); });
    A.WAYPOINTS.forEach(function (w) {
      if (w.type === 'ground' && !w.isSubNode && !LABEL_MAP[w.label]) LABEL_MAP[w.label] = w;
    });
  }

  // ---------- Ağ katmanına araya gir ----------
  var origCreate = window.ATC_NET.createATCNetwork;
  window.ATC_NET.createATCNetwork = function (role, cb) {
    var onMsg = cb.onMessage, onSt = cb.onStatus;
    cb.onMessage = function (msg) {
      if (msg && msg.type === 'STATE_UPDATE') {
        state = msg;
        if (!setupStarted && mode === 'serverless-local') { setupStarted = true; setup(); }
      } else if (settingUp && msg && msg.type === 'AIRCRAFT_SPAWNED') {
        return; // kurulum sırasında otomatik seçim olmasın
      }
      if (onMsg) onMsg(msg);
    };
    cb.onStatus = function (st) {
      if (st && st.mode) mode = st.mode;
      if (onSt) onSt(st);
    };
    net = origCreate.call(this, role, cb);
    return net;
  };

  // ---------- Yardımcılar ----------
  function ac(callsign) {
    if (!state || !state.aircraft) return null;
    for (var i = 0; i < state.aircraft.length; i++) {
      if (state.aircraft[i].callsign === callsign) return state.aircraft[i];
    }
    return null;
  }
  function selected(callsign) {
    var p = document.getElementById('aircraftPanel');
    var h = document.getElementById('acHeaderCallsign');
    return !!(p && !p.classList.contains('hidden') && h && h.textContent.trim() === callsign);
  }
  function clickPreset(name) {
    var b = document.querySelector('.cam-preset-btn[data-preset="' + name + '"]');
    if (b) b.click();
  }
  function clickEl(sel) {
    var b = document.querySelector(sel);
    if (b) b.click();
  }
  function cmdIs(callsign, re) {
    var a = ac(callsign);
    return !!(a && re.test(a.activeCommand || ''));
  }
  function chainLabels() {
    var el = document.getElementById('routeWaypointsChain');
    var t = el ? el.textContent.trim() : '';
    return t ? t.split(' ➔ ') : [];
  }
  // 21L bekleme noktası bölgesi (engine.js getLineupPlan ile aynı kural)
  function inZone(x, y) { return x >= 1510 && x <= 1930 && y >= -170 && y <= 260; }
  function inHold(a) { return !!(a && a.z <= 2.5 && inZone(a.x, a.y)); }
  function settingsOpen() {
    var d = document.getElementById('settingsDrawer');
    return !!(d && !d.classList.contains('hidden'));
  }
  function angDiff(a, b) { return Math.abs(((a - b + 540) % 360) - 180); }

  // Haritadaki dünya koordinatını ekran (viewport) koordinatına çevirir
  function viewOk() { return !!(window.BATURATC_VIEW && window.BATURATC_VIEW.canvas); }
  function worldRect(wx, wy) {
    if (!viewOk()) return null;
    var v = window.BATURATC_VIEW, r = v.canvas.getBoundingClientRect(), p = v.worldToScreen(wx, wy);
    return { l: r.left + p.sx - 8, t: r.top + p.sy - 8, w: 16, h: 16 };
  }
  // Sağ alt rüzgar göstergesi (radar.js: merkez = sağ-alt köşeden 83 px içeride)
  function widgetRect(kind) {
    if (!viewOk()) return null;
    var v = window.BATURATC_VIEW, r = v.canvas.getBoundingClientRect(), s = v.size();
    var cx = r.left + s.w - 83, cy = r.top + s.h - 83;
    if (kind === 'rain') return { l: cx + 45, t: cy - 111, w: 30, h: 30 };
    if (kind === 'dial') return { l: cx - 10, t: cy - 42, w: 20, h: 12 };
    if (kind === 'speed') return { l: cx - 25, t: cy - 9, w: 50, h: 18 };
    return null;
  }
  function elRect(sel) {
    var el = document.querySelector(sel);
    if (!el) return null;
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { l: r.left, t: r.top, w: r.width, h: r.height };
  }
  function acRect(callsign) {
    var a = ac(callsign);
    return a ? worldRect(a.x, a.y) : null;
  }
  function wpRect(id) {
    var A = airport();
    var w = A && A.WAYPOINT_MAP[id];
    return w ? worldRect(w.x, w.y) : null;
  }

  // ---------- Kurulum: sahayı temizle, 3 uçak koy ----------
  function spawnAll() {
    settingUp = true;
    net.send({ type: 'SIM_CONTROL', action: 'CLEAR_ALL', simPaused: false, simSpeed: 1 });
    net.send({ type: 'SPAWN_AIRCRAFT', config: {
      unitType: 'AIRCRAFT', aircraftType: 'B738', callsign: 'DERS1', rules: 'IFR',
      origin: 'LTAC', dest: 'LTFM', gate: '22', squawk: '4201',
      assignedLevel: 'FL100', departureRunway: '21L', waypointId: 'S22' } });
    net.send({ type: 'SPAWN_AIRCRAFT', config: {
      unitType: 'AIRCRAFT', aircraftType: 'B738', callsign: 'DERS2', rules: 'IFR',
      origin: 'LTFM', dest: 'LTAC', squawk: '4202',
      assignedLevel: '3000 FT', waypointId: 'W_03R_5NM', initialAirAction: 'ORBIT_R' } });
    net.send({ type: 'SPAWN_AIRCRAFT', config: {
      unitType: 'AIRCRAFT', aircraftType: 'C172', callsign: 'DERS3', rules: 'VFR',
      origin: 'LTAC', dest: 'LTAC', squawk: '1203',
      assignedLevel: '1500 FT', waypointId: 'NDW_3' } });
  }
  function setup() {
    initLabels();
    spawnAll();
    setTimeout(function () {
      settingUp = false;
      goStep(0);
    }, 700);
  }
  // Tek başına bölümü: DERS1'i tekrar 22 numaralı park pozisyonuna koy
  function resetScene(cb) {
    spawnAll();
    setTimeout(function () { settingUp = false; if (cb) cb(); }, 700);
  }

  // ---------- Rota rehberi ilerlemesi ----------
  function guideProgress() {
    var c = chainLabels(), n = 0;
    while (n < c.length && n < GL.length && c[n] === GL[n]) n++;
    return { n: n, bad: c.length > n };
  }

  // ---------- Dersin adımları ----------
  var steps = [
    { // 0
      t: 'Hoş geldin!',
      d: 'Sahada 3 uçak var: <b>DERS1</b> (22 numaralı park pozisyonunda), <b>DERS2</b> ve <b>DERS3</b> (havada). Kırmızı yanıp sönen ok, her adımda nereye basacağını gösterir.',
      manual: 'Başla ▸',
      enter: function () { clickPreset('ground'); },
      target: null
    },
    { // 1
      t: '1 · Uçağı seç',
      d: 'Okun gösterdiği <b>DERS1</b> uçağına tıkla. Altta komut paneli açılacak.',
      target: function () { return { r: acRect('DERS1'), dir: 'down' }; },
      ok: function () { return selected('DERS1'); }
    },
    { // 2
      t: '2 · Taxi rotasını çiz',
      d: function () {
        var p = guideProgress();
        var n = Math.min(p.n, GUIDE.length - 1);
        return 'DERS1\'i <b>21L bekleme noktasına (A1)</b> götüreceğiz. Okun gösterdiği noktaya tıkla: <b>' + (n + 1) + ' / ' + GUIDE.length + ' · ' + GL[n] + '</b>' +
          (p.bad ? '<div class="warn">Yanlış nokta seçildi. <b>Backspace</b> ile son noktayı sil, okun gösterdiğine tıkla.</div>' : '');
      },
      target: function () {
        var p = guideProgress();
        return { r: wpRect(GUIDE[Math.min(p.n, GUIDE.length - 1)]), dir: 'down' };
      },
      ok: function () { var p = guideProgress(); return p.n === GUIDE.length && !p.bad; }
    },
    { // 3
      t: '3 · TAXI: yere yönlendir',
      d: 'Rota çizildi. Şimdi <b>TAXI</b> butonuna bas.',
      target: function () { return { r: elRect('.cmd-btn[data-cmd="TAXI"]'), dir: 'down' }; },
      ok: function () { return cmdIs('DERS1', /^TAXI$/); }
    },
    { // 4
      t: 'Şimdi sıra sende',
      d: function () {
        return aloneMsg ||
          'DERS1 yeniden 22 numaralı park pozisyonuna alındı. Aynısını <b>ok olmadan</b> tek başına yap: DERS1\'i seç, 21L bekleme noktasına (<b>A1</b>) kadar noktalara tıkla, <b>TAXI</b>\'ye bas.';
      },
      done: 'Aferin! Rota 21L bekleme noktasına gidiyor.',
      confirm: true,
      enter: function () {
        aloneOk = false; aloneMsg = ''; lastChain = [];
        clickPreset('ground');
        resetScene(function () { aloneSince = Date.now(); });
        aloneSince = 0;
      },
      target: null,
      ok: function () {
        return aloneOk || (aloneSince > 0 && Date.now() - aloneSince > 1500 && inHold(ac('DERS1')));
      }
    },
    { // HOLD (eski dersten)
      t: '4 · HOLD: beklet',
      d: function () {
        return selected('DERS1')
          ? 'Uçak yürürken <b>HOLD</b> butonuna bas. Uçak durup beklemeye geçer.'
          : 'Okun gösterdiği <b>DERS1</b>\'i seç, sonra <b>HOLD</b> butonuna bas.';
      },
      target: function () {
        return selected('DERS1')
          ? { r: elRect('.cmd-btn[data-cmd="HOLD"]'), dir: 'down' }
          : { r: acRect('DERS1'), dir: 'down' };
      },
      ok: function () { return cmdIs('DERS1', /^HOLD$/); }
    },
    { // 5
      t: 'Ekranı kişiselleştir',
      d: 'Sol üstteki <b>⚙ Ayarlar</b> butonuna bas. Buradan görünümü kendine göre ayarlayabilirsin (odak modu, taxiway adları, panel saydamlığı…).',
      done: 'Ayarları buradan istediğin zaman değiştirebilirsin.',
      confirm: true,
      target: function () { return { r: elRect('#btnToggleSettings'), dir: 'up' }; },
      ok: function () { return settingsOpen(); },
      leave: function () { if (settingsOpen()) clickEl('#settingsDrawer [data-close="settingsDrawer"]'); }
    },
    { // 6
      t: 'Hız: 4x',
      d: 'Sağ üstte hız düğmeleri var: <b>0.5x</b> yavaş, <b>1x</b> normal, <b>2x</b> ve <b>4x</b> hızlı. <b>4x</b>\'e bas.',
      target: function () { return { r: elRect('.spd-btn[data-speed="4"]'), dir: 'up' }; },
      ok: function () { return !!(state && state.simSpeed === 4); }
    },
    { // 7
      t: 'Hız: 0.5x',
      d: '<b>0.5x</b> yavaş çekimdir, hata analizi için kullanılır. Şimdi <b>0.5x</b>\'e bas.',
      target: function () { return { r: elRect('.spd-btn[data-speed="0.5"]'), dir: 'up' }; },
      ok: function () { return !!(state && state.simSpeed === 0.5); }
    },
    { // 8
      t: 'Duraklat',
      d: '<b>⏸ Duraklat</b> butonuna bas. Her şey durur (kısayol: Space).',
      target: function () { return { r: elRect('#btnPause'), dir: 'up' }; },
      ok: function () { return !!(state && state.simPaused); }
    },
    { // 9
      t: 'Devam et',
      d: 'Aynı butona tekrar bas, simülasyon devam etsin.',
      target: function () { return { r: elRect('#btnPause'), dir: 'up' }; },
      ok: function () { return !!(state && !state.simPaused); },
      leave: function () { if (state && state.simSpeed !== 1) clickEl('.spd-btn[data-speed="1"]'); }
    },
    { // 10
      t: 'Yağmur yağdır',
      d: 'Sağ alttaki ATIS göstergesinin sağ üstünde yağmur butonu var. Ona bas, yağmur başlasın.',
      target: function () { return { r: widgetRect('rain'), dir: 'down' }; },
      ok: function () { return !!(state && state.weather && state.weather.precip === 'RAIN'); }
    },
    { // 11
      t: 'Rüzgar yönü',
      d: 'ATIS göstergesindeki <b>oka basılı tut</b> ve fareyi kaydır. Rüzgarın yönü değişir.',
      enter: function () { base.windDir = state && state.atis ? state.atis.windDir : null; },
      target: function () { return { r: widgetRect('dial'), dir: 'down' }; },
      ok: function () {
        return !!(state && state.atis && base.windDir !== null && angDiff(state.atis.windDir, base.windDir) >= 5);
      }
    },
    { // 12
      t: 'Rüzgar şiddeti',
      d: 'Göstergenin ortasındaki <b>rüzgar şiddetine</b> (KT) bas, yeni değeri yaz ve <b>Enter</b>\'a bas.',
      enter: function () { base.windSpeed = state && state.atis ? state.atis.windSpeed : null; },
      target: function () { return { r: widgetRect('speed'), dir: 'right' }; },
      ok: function () {
        return !!(state && state.atis && base.windSpeed !== null && state.atis.windSpeed !== base.windSpeed);
      }
    },
    { // 13
      t: 'LINE UP kuralı',
      d: function () {
        return selected('DERS1')
          ? 'Uçak pist başı bekleme noktasına gelmeden <b>LINE UP</b> yapamaz. Şimdi <b>LINE UP</b>\'a basıp dene.'
          : 'Önce <b>DERS1</b>\'i seç, sonra <b>LINE UP</b>\'a basıp dene. Uçak pist başı bekleme noktasına gelmeden LINE UP yapamaz.';
      },
      done: function () {
        return lineupAtZone
          ? 'DERS1 bekleme noktasında olduğu için LINE UP çalıştı.'
          : 'Uyarıyı gördün: uçak <b>21L bekleme noktasına (A1)</b> varmadan LINE UP yapamaz. Önce TAXI ile oraya götür.';
      },
      confirm: true,
      enter: function () { lineupPressed = false; lineupAtZone = false; },
      target: function () {
        return selected('DERS1')
          ? { r: elRect('.cmd-btn[data-cmd="LINEUP"]'), dir: 'down' }
          : { r: acRect('DERS1'), dir: 'down' };
      },
      ok: function () { return lineupPressed; }
    },
    { // 14
      t: '5 · FLY: havada rota ver',
      d: function () {
        if (!selected('DERS2')) return 'Kamera 5 NM alana alındı. Okun gösterdiği <b>DERS2</b>\'yi seç. (DERS2 şu an dönüyor.)';
        if (!chainLabels().length) return 'Mavi hava noktasına tıkla (03R final). İstersen pist başına kadar birkaç nokta daha ekle.';
        return 'Rota hazır. <b>FLY</b> butonuna bas.';
      },
      enter: function () { clickPreset('area5'); },
      target: function () {
        if (!selected('DERS2')) return { r: acRect('DERS2'), dir: 'down' };
        if (!chainLabels().length) return { r: wpRect('F03R_OUTER'), dir: 'down' };
        return { r: elRect('.cmd-btn[data-cmd="FLY"]'), dir: 'down' };
      },
      ok: function () { return cmdIs('DERS2', /^FLY$/); }
    },
    { // 15
      t: '6 · ORBIT: olduğu yerde dön',
      d: function () {
        return selected('DERS3')
          ? '<b>SAĞ ORB</b> ya da <b>SOL ORB</b> butonuna bas. Uçak bulunduğu yerde daire çizer.'
          : 'Okun gösterdiği <b>DERS3</b>\'ü seç.';
      },
      target: function () {
        return selected('DERS3')
          ? { r: elRect('.cmd-btn[data-cmd="ORBIT_R"]'), dir: 'down' }
          : { r: acRect('DERS3'), dir: 'down' };
      },
      ok: function () { return cmdIs('DERS3', /^ORBIT/); }
    },
    { // 16
      t: 'Tebrikler!',
      d: 'Temel komutları kullandın. IŞINLA, PUSHBACK, PAS, TAG ve KILL için <b>"İlk 5 Dakika"</b> rehberine bak.',
      target: null,
      end: true
    }
  ];

  // ---------- Arayüz: index.html ile aynı renk ve font ----------
  function injectStyle() {
    var lk = document.createElement('link');
    lk.rel = 'stylesheet';
    lk.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&display=swap';
    document.head.appendChild(lk);
    var s = document.createElement('style');
    s.textContent =
      '#dersCard{--text:#2F4144;--soft:#566E70;--dim:#8A9A98;--line:#E6DDCE;--line2:#D8CCB8;--accent:#2A7F80;' +
      '--mint-bg:#DDEFE8;--mint-line:#9FD2C5;--mint-text:#2F6B62;--sand-text:#7A5F26;' +
      'position:fixed;top:52px;left:10px;z-index:60;width:min(340px,calc(100vw - 20px));' +
      'background:#FBF8F2;border:1px solid var(--line);border-radius:12px;padding:12px 14px;color:var(--text);' +
      'font:13px/1.5 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;' +
      'box-shadow:0 8px 22px rgba(47,65,68,.18)}' +
      '#dersCard .dh{display:flex;align-items:center;gap:8px;margin-bottom:4px}' +
      '#dersCard .dt{font-weight:600;font-size:14px;color:var(--text);flex:1}' +
      '#dersCard .dn{font:500 11px "JetBrains Mono",ui-monospace,Consolas,monospace;color:var(--dim)}' +
      '#dersCard .dd{color:var(--soft)}' +
      '#dersCard b{color:var(--sand-text);font-weight:600}' +
      '#dersCard .warn{margin-top:6px;color:#B4443A}' +
      '#dersCard .ok{color:var(--mint-text);font-weight:500}' +
      '#dersCard .db{display:flex;gap:8px;margin-top:10px;justify-content:flex-end}' +
      '#dersCard button,#dersCard a{font:600 12px Inter,system-ui,sans-serif;background:#F6F0E6;color:var(--soft);' +
      'border:1px solid var(--line2);border-radius:8px;padding:6px 12px;cursor:pointer;text-decoration:none}' +
      '#dersCard button:hover,#dersCard a:hover{background:#EFE6D6;color:var(--text)}' +
      '#dersCard .go{background:var(--mint-bg);border-color:var(--mint-line);color:var(--mint-text)}' +
      '#dersCard .go:hover{background:#CDE8DE;color:var(--mint-text)}' +
      '#dersArrow{position:fixed;z-index:70;width:54px;height:54px;pointer-events:none;display:none;' +
      'filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))}' +
      '#dersArrow svg{display:block;width:54px;height:54px;animation:dersBlink .8s ease-in-out infinite}' +
      '@keyframes dersBlink{0%,100%{opacity:1}50%{opacity:.12}}' +
      '@media (max-height:520px){#dersCard{top:40px;padding:8px 10px;font-size:12px}}';
    document.head.appendChild(s);
  }

  function ensureUi() {
    if (card) return;
    injectStyle();
    card = document.createElement('div');
    card.id = 'dersCard';
    document.body.appendChild(card);
    arrow = document.createElement('div');
    arrow.id = 'dersArrow';
    arrow.innerHTML = '<svg viewBox="0 0 54 54" aria-hidden="true"><path d="M20 2h14v24h12L27 52 8 26h12z" fill="#ef4444" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(arrow);
  }

  function val(x) { return typeof x === 'function' ? x() : x; }

  function render() {
    var st = steps[stepIdx];
    var html;
    var body = (stepDone && st.confirm) ? '<span class="ok">' + val(st.done) + '</span>' : val(st.d);
    html = '<div class="dh"><span class="dt">' + st.t + '</span><span class="dn">' + (stepIdx + 1) + ' / ' + steps.length + '</span></div>' +
           '<div class="dd">' + body + '</div><div class="db">';
    if (st.end) {
      html += '<a href="./rehber.html">İlk 5 Dakika rehberi</a><a class="go" href="./index.html">Menüye dön</a>';
    } else {
      if (st.manual) html += '<button type="button" class="go" id="dersNext">' + st.manual + '</button>';
      else if (st.confirm && stepDone) html += '<button type="button" class="go" id="dersNext">Devam ▸</button>';
      else html += '<button type="button" id="dersSkip">Atla ▸</button>';
      html += '<a href="./index.html">Çık ✕</a>';
    }
    html += '</div>';
    if (html === lastHtml) return;
    lastHtml = html;
    card.innerHTML = html;
    var nx = document.getElementById('dersNext');
    if (nx) nx.addEventListener('click', function () { goStep(stepIdx + 1); });
    var sk = document.getElementById('dersSkip');
    if (sk) sk.addEventListener('click', function () { goStep(stepIdx + 1); });
  }

  // Kartı sol üstte, radar HUD yazılarının hemen altında tut
  function layoutCard() {
    var hud = document.querySelector('.radar-hud-top-left');
    var top = 52;
    if (hud) {
      var hb = hud.getBoundingClientRect().bottom;
      if (hb > 0) top = Math.max(top, Math.round(hb) + 8);
    }
    card.style.top = top + 'px';
  }

  function placeArrow(tg) {
    if (!arrow) return;
    var r = tg && tg.r;
    if (!r) { arrow.style.display = 'none'; return; }
    var W = 54, gap = 3, dir = tg.dir || 'down';
    if (dir === 'down' && r.t - W - gap < 2) dir = 'up';
    var x, y, rot;
    if (dir === 'up') { x = r.l + r.w / 2 - W / 2; y = r.t + r.h + gap; rot = 180; }
    else if (dir === 'left') { x = r.l + r.w + gap; y = r.t + r.h / 2 - W / 2; rot = 90; }
    else if (dir === 'right') { x = r.l - W - gap; y = r.t + r.h / 2 - W / 2; rot = -90; }
    else { x = r.l + r.w / 2 - W / 2; y = r.t - W - gap; rot = 0; }
    x = Math.max(2, Math.min(window.innerWidth - W - 2, x));
    y = Math.max(2, Math.min(window.innerHeight - W - 2, y));
    arrow.style.left = Math.round(x) + 'px';
    arrow.style.top = Math.round(y) + 'px';
    arrow.firstChild.style.transform = 'rotate(' + rot + 'deg)';
    arrow.style.display = 'block';
  }

  function tick(token) {
    if (token !== stepIdx || !card) return;
    var st = steps[stepIdx];
    if (!stepDone && st.ok && st.ok()) {
      stepDone = true;
      if (!st.confirm) {
        var my = stepIdx;
        setTimeout(function () { if (my === stepIdx) goStep(stepIdx + 1); }, 450);
      }
    }
    render();
    layoutCard();
    if (stepDone || !st.target) placeArrow(null);
    else placeArrow(val(st.target));
  }

  function goStep(i) {
    ensureUi();
    var prev = steps[stepIdx];
    if (prev && prev.leave) { try { prev.leave(); } catch (_) { /* yoksay */ } }
    stepIdx = Math.min(i, steps.length - 1);
    stepDone = false;
    lastHtml = '';
    var st = steps[stepIdx];
    if (st.enter) { try { st.enter(); } catch (_) { /* yoksay */ } }
    clearInterval(timer);
    var token = stepIdx;
    tick(token);
    timer = setInterval(function () { tick(token); }, 200);
  }

  // ---------- Tuş dinleyicileri (komut düğmelerine basıldığı an) ----------
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('.cmd-btn[data-cmd]') : null;
    if (!b) return;
    var cmd = b.getAttribute('data-cmd');
    if (cmd === 'TAXI') {
      lastChain = chainLabels();
      var my = stepIdx;
      setTimeout(function () { if (my === stepIdx) evalAloneTaxi(); }, 350);
    } else if (cmd === 'LINEUP') {
      lineupPressed = true;
      lineupAtZone = inHold(ac('DERS1'));
    }
  }, true);

  // Tek başına bölümde rotanın son noktası 21L bekleme bölgesinde mi?
  function evalAloneTaxi() {
    if (stepIdx !== 4 || aloneOk || !lastChain.length) return;
    var last = LABEL_MAP[lastChain[lastChain.length - 1]];
    if (!last) return;
    if (inZone(last.x, last.y)) { aloneOk = true; return; }
    aloneMsg = '<div class="warn">Bu rota 21L bekleme noktasına (<b>A1</b>) ulaşmıyor. DERS1 başa alındı, tekrar dene.</div>';
    resetScene(function () { aloneSince = Date.now(); });
    setTimeout(function () { aloneMsg = ''; }, 6000);
  }

  // Tarayıcı modu dışında ders çalışmaz: nedenini göster
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (setupStarted) return;
      ensureUi();
      card.innerHTML = '<div class="dh"><span class="dt">Ders başlatılamadı</span></div>' +
        '<div class="dd">Ders yalnızca tek kişilik tarayıcı modunda çalışır (ortak odayı bozmamak için). ' +
        'Ana menüden "Radar" ile tek başına açıp tekrar dene.</div>' +
        '<div class="db"><a class="go" href="./index.html">Menüye dön</a></div>';
    }, 4000);
  });
})();
