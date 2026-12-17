/* BATURATC — Radar POV dersi
 * radar.html?ders=1 ile açılır. engine.js'ten sonra, radar.js'ten ÖNCE yüklenir.
 * Ağ katmanına (ATC_NET) araya girip durum mesajlarını okur; radar.js'e dokunmaz.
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
  var timer = null;
  var card = null;
  var pulseEl = null;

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
  function presetActive(name) {
    var b = document.querySelector('.cam-preset-btn[data-preset="' + name + '"]');
    return !!(b && b.classList.contains('active'));
  }
  function clickPreset(name) {
    var b = document.querySelector('.cam-preset-btn[data-preset="' + name + '"]');
    if (b) b.click();
  }
  function cmdIs(callsign, re) {
    var a = ac(callsign);
    return !!(a && re.test(a.activeCommand || ''));
  }

  // ---------- Kurulum: sahayı temizle, 3 uçak koy ----------
  function setup() {
    settingUp = true;
    net.send({ type: 'SIM_CONTROL', action: 'CLEAR_ALL', simPaused: false, simSpeed: 1 });
    net.send({ type: 'SPAWN_AIRCRAFT', config: {
      unitType: 'AIRCRAFT', aircraftType: 'B738', callsign: 'DERS1', rules: 'IFR',
      origin: 'LTAC', dest: 'LTFM', gate: '101', squawk: '4201',
      assignedLevel: 'FL100', departureRunway: '03R', waypointId: 'S101' } });
    net.send({ type: 'SPAWN_AIRCRAFT', config: {
      unitType: 'AIRCRAFT', aircraftType: 'B738', callsign: 'DERS2', rules: 'IFR',
      origin: 'LTFM', dest: 'LTAC', squawk: '4202',
      assignedLevel: '3000 FT', waypointId: 'W_03R_5NM', initialAirAction: 'ORBIT_R' } });
    net.send({ type: 'SPAWN_AIRCRAFT', config: {
      unitType: 'AIRCRAFT', aircraftType: 'C172', callsign: 'DERS3', rules: 'VFR',
      origin: 'LTAC', dest: 'LTAC', squawk: '1203',
      assignedLevel: '1500 FT', waypointId: 'NDW_3' } });
    setTimeout(function () {
      settingUp = false;
      goStep(0);
    }, 700);
  }

  // ---------- Dersin adımları ----------
  var steps = [
    {
      t: 'Hoş geldin!',
      d: 'Sahada 3 uçak var: DERS1 (kapıda), DERS2 (havada), DERS3 (havada). Her adım kendiliğinden ilerler. Başlamak için <b>MEYDAN</b> butonuna bas.',
      hl: '.cam-preset-btn[data-preset="ground"]',
      ok: function () { return presetActive('ground'); }
    },
    {
      t: '1 · Uçağı seç',
      d: 'Kapıdaki <b>DERS1</b> uçağına tıkla. Altta komut paneli açılacak.',
      hl: null,
      ok: function () { return selected('DERS1'); }
    },
    {
      t: '2 · TAXI: yere yönlendir',
      d: 'Haritada gitmesini istediğin <b>taksi yolu noktalarına</b> sırayla tıkla (rota çizilir), sonra <b>TAXI</b> butonuna bas.',
      hl: '.cmd-btn[data-cmd="TAXI"]',
      ok: function () { return cmdIs('DERS1', /^TAXI$/); }
    },
    {
      t: '3 · HOLD: beklet',
      d: 'Uçak yürürken <b>HOLD</b> butonuna bas. Uçak durup beklemeye geçer.',
      hl: '.cmd-btn[data-cmd="HOLD"]',
      ok: function () { return cmdIs('DERS1', /^HOLD$/); }
    },
    {
      t: '4 · FLY: havada rota ver',
      d: '<b>5 NM SAHA</b> ile uzaklaş, <b>DERS2</b>\'yi seç. Mavi hava noktalarına tıklayarak pist başına kadar rota çiz, sonra <b>FLY</b> butonuna bas. (DERS2 şu an dönüyor.)',
      hl: '.cmd-btn[data-cmd="FLY"]',
      ok: function () { return cmdIs('DERS2', /^FLY$/); }
    },
    {
      t: '5 · ORBIT: olduğu yerde dön',
      d: '<b>DERS3</b>\'ü seç ve <b>SAĞ ORB</b> ya da <b>SOL ORB</b> butonuna bas. Uçak bulunduğu yerde daire çizer.',
      hl: '.cmd-btn[data-cmd="ORBIT_R"]',
      ok: function () { return cmdIs('DERS3', /^ORBIT/); }
    },
    {
      t: 'Tebrikler!',
      d: 'Temel komutları kullandın. IŞINLA, PUSHBACK, LINE UP, PAS, TAG ve KILL için <b>"İlk 5 Dakika"</b> rehberine bak.',
      hl: null,
      ok: null,
      end: true
    }
  ];

  // ---------- Arayüz ----------
  function injectStyle() {
    var s = document.createElement('style');
    s.textContent =
      '#dersCard{position:fixed;top:50px;left:50%;transform:translateX(-50%);z-index:60;width:min(430px,calc(100vw - 16px));' +
      'background:rgba(8,17,25,.95);border:1px solid #38bdf8;border-radius:8px;padding:8px 10px;color:#e2edf7;' +
      'font:12px/1.45 "Segoe UI",system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.6)}' +
      '#dersCard .dh{display:flex;align-items:center;gap:6px;margin-bottom:3px}' +
      '#dersCard .dt{font-weight:800;color:#7dd3fc;flex:1}' +
      '#dersCard .dn{font:10px Consolas,monospace;color:#94a3b8}' +
      '#dersCard b{color:#fde047}' +
      '#dersCard .db{display:flex;gap:6px;margin-top:6px;justify-content:flex-end}' +
      '#dersCard button,#dersCard a{background:#132536;color:#cbd5e1;border:1px solid #2e4f6d;border-radius:4px;' +
      'padding:3px 9px;font-size:11px;cursor:pointer;text-decoration:none}' +
      '#dersCard button:hover,#dersCard a:hover{border-color:#38bdf8;color:#fff}' +
      '#dersCard .go{background:#0369a1;border-color:#38bdf8;color:#fff}' +
      '.ders-pulse{outline:2px solid #fde047!important;outline-offset:1px;animation:dersPulse 1s ease-in-out infinite}' +
      '@keyframes dersPulse{50%{outline-color:rgba(253,224,71,.15)}}' +
      '@media (max-height:520px){#dersCard{top:36px;padding:5px 8px;font-size:11px}}';
    document.head.appendChild(s);
  }

  function clearPulse() {
    if (pulseEl) { pulseEl.classList.remove('ders-pulse'); pulseEl = null; }
  }

  function render() {
    var st = steps[stepIdx];
    clearPulse();
    if (st.hl) {
      pulseEl = document.querySelector(st.hl);
      if (pulseEl) pulseEl.classList.add('ders-pulse');
    }
    var h = '<div class="dh"><span class="dt">' + st.t + '</span>' +
            '<span class="dn">' + (stepIdx + 1) + ' / ' + steps.length + '</span></div>' +
            '<div>' + st.d + '</div><div class="db">';
    if (st.end) {
      h += '<a href="./rehber.html">İlk 5 Dakika rehberi</a>' +
           '<a class="go" href="./index.html">Menüye dön</a>';
    } else {
      h += '<button type="button" id="dersSkip">Atla ▸</button>' +
           '<a href="./index.html">Çık ✕</a>';
    }
    h += '</div>';
    card.innerHTML = h;
    var skip = document.getElementById('dersSkip');
    if (skip) skip.addEventListener('click', function () { goStep(stepIdx + 1); });
  }

  function goStep(i) {
    stepIdx = Math.min(i, steps.length - 1);
    if (!card) {
      injectStyle();
      card = document.createElement('div');
      card.id = 'dersCard';
      document.body.appendChild(card);
    }
    render();
    clearInterval(timer);
    var st = steps[stepIdx];
    if (st.ok) {
      timer = setInterval(function () {
        if (st.ok()) {
          clearInterval(timer);
          setTimeout(function () { goStep(stepIdx + 1); }, 500);
        }
      }, 300);
    }
  }

  // Tarayıcı modu dışında ders çalışmaz: nedenini göster
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (setupStarted) return;
      injectStyle();
      card = document.createElement('div');
      card.id = 'dersCard';
      card.innerHTML = '<div class="dh"><span class="dt">Ders başlatılamadı</span></div>' +
        '<div>Ders yalnızca tek kişilik tarayıcı modunda çalışır (ortak odayı bozmamak için). ' +
        'Ana menüden "Radar" ile tek başına açıp tekrar dene.</div>' +
        '<div class="db"><a class="go" href="./index.html">Menüye dön</a></div>';
      document.body.appendChild(card);
    }, 4000);
  });
})();
