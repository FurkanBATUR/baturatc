/* radar.html sayfasının betiği. engine.js'den SONRA yüklenir. */
/**
 * ATC Instructor / Admin Ground & Area Radar Client (v4)
 * Supports:
 *  - Left Orbit (ORBIT_L) & Right Orbit (ORBIT_R) with directional arrow rendering
 *  - Aircraft Type Selector (GLF4, GLF5, BE20, BE40, C172, DH8D, B738, A320, A333) in both Spawn & Selected Panel
 *  - Auto Geographic Turkish ICAO Origin/Destination + Gate + Unique Callsigns + 1xxx VFR Squawks
 *  - Speed Slider, Crash Smoke/Fire, Rain/Snow & Puddles, 6 Ground Vehicle/Person types, Laser-straight 5/10 NM fixes
 */
(function () {
  const AIRPORT = window.AIRPORT_DATA;

  // Meydan kodu yanına küçük harfli şehir/meydan adı (LTAC hariç): "LTCD erzincan"
  const ICAO_CITY_NAMES = {
    LTAB: 'ankara güvercinlik', LTAD: 'ankara etimesgut', LTAE: 'ankara akıncı', LTAF: 'adana',
    LTAG: 'incirlik', LTAH: 'afyon', LTAI: 'antalya', LTAJ: 'gaziantep', LTAL: 'kastamonu',
    LTAN: 'konya', LTAP: 'merzifon', LTAR: 'sivas', LTAS: 'zonguldak', LTAT: 'malatya',
    LTAU: 'kayseri', LTAV: 'çorum', LTAW: 'tokat', LTAY: 'denizli', LTAZ: 'nevşehir',
    LTBF: 'balıkesir', LTBG: 'bandırma', LTBH: 'çanakkale', LTBI: 'eskişehir', LTBJ: 'izmir',
    LTBL: 'izmir çiğli', LTBO: 'uşak', LTBQ: 'kocaeli', LTBR: 'bursa', LTBS: 'dalaman',
    LTBU: 'tekirdağ', LTBV: 'bodrum', LTBX: 'istanbul hezarfen', LTBY: 'eskişehir polatkan',
    LTBZ: 'kütahya', LTCA: 'elazığ', LTCB: 'ordu-giresun', LTCC: 'diyarbakır', LTCD: 'erzincan',
    LTCE: 'erzurum', LTCF: 'kars', LTCG: 'trabzon', LTCH: 'ığdır', LTCI: 'van', LTCJ: 'batman',
    LTCK: 'muş', LTCL: 'siirt', LTCM: 'sinop', LTCN: 'kahramanmaraş', LTCO: 'ağrı', LTCP: 'adıyaman',
    LTCR: 'mardin', LTCS: 'şanlıurfa', LTCU: 'bingöl', LTCV: 'şırnak', LTCW: 'hakkari',
    LTDA: 'hatay', LTDB: 'çukurova', LTFC: 'isparta', LTFD: 'edremit', LTFE: 'milas-bodrum',
    LTFG: 'gazipaşa-alanya', LTFH: 'samsun', LTFJ: 'sabiha gökçen', LTFK: 'gökçeada',
    LTFM: 'istanbul', LTFO: 'rize-artvin'
  };
  function icaoTxt(code) {
    const c = String(code || 'LTAC').trim().toUpperCase();
    const name = ICAO_CITY_NAMES[c];
    return name && c !== 'LTAC' ? `${c} ${name}` : c;
  }
  const SIM = window.SIM_ENGINE;
  const canvas = document.getElementById('radarCanvas');
  const ctx = canvas.getContext('2d');

  const camera = {
    x: 0,
    y: 40,
    scale: 0.19,
    minScale: 0.013,
    maxScale: 1.85
  };

  let serverState = {
    zTime: { hhmm: '--:--', hhmmss: '--:--:--', compact: '----Z' },
    simSpeed: 1,
    simPaused: false,
    atis: { infoCode: 'A', windDir: 30, windSpeed: 12, temp: 19, dewPoint: 8, qnh: 1016, visibility: 9999 },
    weather: { precip: 'NONE', wetGround: false, reflectionsOn: true },
    puddles: [],
    constructionZones: [],
    aircraft: [],
    towerPermissions: { allowPovHeight: false, allowBirdsEye: false },
    connectedClients: { total: 1, tower: 0, radar: 1 }
  };

  const renderAcMap = new Map();

  let selectedAircraftId = null;
  let draftRoute = [];
  let autoRouteMode = false; // OTO ROTA: sıradaki hedef tıklaması en kısa taksi rotasını çizer
  let hoveredWaypoint = null;
  let hoveredAircraftId = null;
  let pickingSpawnPoint = false;
  let placingPuddleMode = false;
  let placingConstrMode = false;
  let stripFolded = window.innerWidth < 680;

  const layers = {
    labels: false,
    groundNodes: true,
    airNodes: true
  };

  let overlapPrevention = true;
  const labelOffsets = new Map(); // acId -> { dx, dy, pinned }
  const resolvedTagPos = new Map(); // acId -> { x, y }
  let draggingTag = null;
  let scrubbingReplay = false;

  const UNIT_LABELS = {
    AIRCRAFT: 'UÇAK',
    FOLLOW_ME: 'FOLLOW ME',
    FIRE_TRUCK: 'İTFAİYE',
    AMBULANCE: 'AMBULANS',
    PUSHBACK: 'PUSHBACK',
    PERSON: 'İNSAN',
    TRUCK: 'TIR'
  };

  // DOM References
  const wsStatusDot = document.getElementById('wsStatusDot');
  const netModeBadge = document.getElementById('netModeBadge');
  const btnCopyRoomInvite = document.getElementById('btnCopyRoomInvite');
  const roomCodeText = document.getElementById('roomCodeText');
  const connClientsBadge = document.getElementById('connClientsBadge');
  const hoverNodeBadge = document.getElementById('hoverNodeBadge');
  const spawnPickBanner = document.getElementById('spawnPickBanner');
  const pickBannerText = document.getElementById('pickBannerText');
  const aircraftPanel = document.getElementById('aircraftPanel');
  const acFieldsGrid = document.getElementById('acFieldsGrid');
  const btnToggleStripFields = document.getElementById('btnToggleStripFields');

  const acHeaderCallsign = document.getElementById('acHeaderCallsign');
  const inpSpeedSlider = document.getElementById('inpSpeedSlider');
  const lblSpeedReadout = document.getElementById('lblSpeedReadout');
  const btnAutoSpeed = document.getElementById('btnAutoSpeed');
  const btnToggleSmoke = document.getElementById('btnToggleSmoke');
  const btnToggleFire = document.getElementById('btnToggleFire');

  const inpCallsign = document.getElementById('inpCallsign');
  const selAcType = document.getElementById('selAcType');
  const selRules = document.getElementById('selRules');
  const inpGate = document.getElementById('inpGate');
  const inpOrigin = document.getElementById('inpOrigin');
  const inpDest = document.getElementById('inpDest');
  const inpAirway = document.getElementById('inpAirway');
  const inpSquawk = document.getElementById('inpSquawk');
  const inpLevel = document.getElementById('inpLevel');
  const inpStar = document.getElementById('inpStar');
  const inpEta = document.getElementById('inpEta');
  const cityOrigin = document.getElementById('cityOrigin');
  const cityDest = document.getElementById('cityDest');
  // Meydan kodunun altındaki küçük şehir yazısı (LTCD ➔ erzincan); LTAC için yazılmaz
  function updateCityLabels() {
    const nameOf = (code) => {
      const c = String(code || '').trim().toUpperCase();
      return c && c !== 'LTAC' ? (ICAO_CITY_NAMES[c] || '') : '';
    };
    if (cityOrigin) cityOrigin.textContent = nameOf(inpOrigin.value);
    if (cityDest) cityDest.textContent = nameOf(inpDest.value);
  }
  const lblEta = document.getElementById('lblEta');
  const etaFieldWrap = document.getElementById('etaFieldWrap');
  const acHeaderType = document.getElementById('acHeaderType');
  // Tahmini Varış / Geliş Tahmini: sunucu eta alanını taşımazsa yerelde saklanır
  const etaLocal = new Map();
  // Eski oturumlardan kalan saatler aynı uçak kimliğine yeniden yapışıyordu; başlangıçta temizle
  try { localStorage.removeItem('baturatc_eta'); } catch (_) { /* yoksay */ }
  function saveEtaLocal() {
    try { localStorage.setItem('baturatc_eta', JSON.stringify(Object.fromEntries(etaLocal))); } catch (_) { /* yoksay */ }
  }
  const selDepRwy = document.getElementById('selDepRwy');
  const depRwyFieldWrap = document.getElementById('depRwyFieldWrap');
  const selLivery = document.getElementById('selLivery');
  const liveryFieldWrap = document.getElementById('liveryFieldWrap');
  const spLivery = document.getElementById('spLivery');
  const btnLineupCmd = document.querySelector('.cmd-btn[data-cmd="LINEUP"]');
  const btnPushbackCmd = document.querySelector('.cmd-btn[data-cmd="PUSHBACK"]');
  const heliControlsBox = document.getElementById('heliControlsBox');
  const lblHeliAltMeters = document.getElementById('lblHeliAltMeters');

  const routeStatusBox = document.getElementById('routeStatusBox');
  const routeModeLabel = document.getElementById('routeModeLabel');
  const draftMiniActions = document.getElementById('draftMiniActions');
  const routeWaypointsChain = document.getElementById('routeWaypointsChain');

  const spAcType = document.getElementById('spAcType');
  const spSelect = document.getElementById('spWaypointSelect');
  const spDepRwy = document.getElementById('spDepRwy');
  let seenCrashEventId = 0;

  // Populate Aircraft Type selectors in BOTH Selected Panel and Spawn Drawer!
  (function populateAircraftTypeDropdowns() {
    const html = AIRPORT.AIRCRAFT_TYPES
      .map((t) => `<option value="${t.code}">${t.code} — ${t.name}</option>`)
      .join('');
    selAcType.innerHTML = AIRPORT.AIRCRAFT_TYPES
      .map((t) => `<option value="${t.code}" title="${t.name}">${t.code}</option>`)
      .join('');
    spAcType.innerHTML = html;
    spAcType.value = 'B738';

    const livHtml = (AIRPORT.AIRLINE_LIVERIES || [])
      .map((l) => `<option value="${l.code}">${l.name}</option>`)
      .join('');
    if (selLivery) { selLivery.innerHTML = livHtml; selLivery.value = 'AUTO'; }
    if (spLivery) { spLivery.innerHTML = livHtml; spLivery.value = 'AUTO'; }
  })();

  const urlParams = new URLSearchParams(location.search);
  const currentRoom = urlParams.get('room');
  if (currentRoom) {
    document.getElementById('linkOpenTower').href = `./tower.html?room=${encodeURIComponent(currentRoom)}`;
    const stripLink = document.getElementById('linkOpenStrips');
    if (stripLink) stripLink.href = `./strips.html?room=${encodeURIComponent(currentRoom)}`;
    btnCopyRoomInvite.classList.remove('hidden');
    roomCodeText.textContent = currentRoom.toUpperCase();
    btnCopyRoomInvite.addEventListener('click', () => {
      const baseUrl = new URL('./index.html', location.href);
      baseUrl.searchParams.set('join', currentRoom.toUpperCase());
      navigator.clipboard.writeText(baseUrl.toString()).then(() => {
        showToast(`Davet linki kopyalandı! (Oda: ${currentRoom.toUpperCase()})`);
      }).catch(() => {
        prompt('Arkadaşına bu davet linkini gönder:', baseUrl.toString());
      });
    });
  }

  function applyStripFoldState() {
    acFieldsGrid.classList.toggle('hidden', stripFolded);
    btnToggleStripFields.textContent = stripFolded ? '‹' : '›';
    btnToggleStripFields.setAttribute('aria-expanded', stripFolded ? 'false' : 'true');
  }
  applyStripFoldState();
  btnToggleStripFields.addEventListener('click', () => {
    stripFolded = !stripFolded;
    applyStripFoldState();
  });

  // ============================================================================
  // UNIFIED NETWORK CONNECTION
  // ============================================================================
  const net = window.ATC_NET.createATCNetwork('radar', {
    onStatus(st) {
      wsStatusDot.classList.toggle('connected', !!st.connected);
      netModeBadge.textContent = st.label || 'AKTİF';
    },
    onMessage(msg) {
      if (msg.type === 'STATE_UPDATE') {
        onStateUpdate(msg);
      } else if (msg.type === 'COMMAND_ERROR') {
        showToast(msg.message, true);
      } else if (msg.type === 'COMMAND_APPLIED') {
        draftRoute = [];
        syncSelectedAircraftPanel(true);
        if (msg.command === 'UNDO') {
          const csU = msg.callsign || '';
          showHudInfo(msg.undoKind === 'KILL'
            ? `${csU} geri getirildi`
            : `${csU}: ${msg.undoneCommand || 'son'} komutu geri alındı`);
        }
      } else if (msg.type === 'REPLAY_NOTICE') {
        showToast(msg.message);
      } else if (msg.type === 'AIRCRAFT_SPAWNED') {
        selectedAircraftId = msg.aircraftId;
        draftRoute = [];
        refreshSpawnAutoFields(); // Roll fresh unique callsign & 1xxx squawk for next spawn!
        setTimeout(() => syncSelectedAircraftPanel(false), 60);
        showToast('Yeni unsur sahaya eklendi ve seçildi.');
      }
    }
  });

  var autoStopWanted = true;
  try { autoStopWanted = localStorage.getItem('baturatc_autoStop') !== '0'; } catch (_) { /* yoksay */ }
  var autoStopSynced = false;
  var chkAutoTaxiStop = document.getElementById('chkAutoTaxiStop');

  function sendNet(obj) {
    net.send(obj);
  }

  let errorLineTimer = null;
  // Sol üstte kutusuz/markersız bilgi yazısı (en fazla 4 sn)
  let infoLineTimer = null;
  function showHudInfo(text) {
    const line = document.getElementById('hudInfoLine');
    if (!line) return;
    line.textContent = text;
    line.classList.remove('hidden');
    clearTimeout(infoLineTimer);
    infoLineTimer = setTimeout(() => line.classList.add('hidden'), 4000);
  }

  function showToast(text, isError = false, isCrash = false) {
    if (isError && !isCrash) {
      // Hata: kutu yok, sol üstte "Bağlı" satırının altında kırmızı yazı
      const line = document.getElementById('hudErrorLine');
      if (line) {
        line.textContent = text;
        line.classList.remove('hidden');
        clearTimeout(errorLineTimer);
        errorLineTimer = setTimeout(() => line.classList.add('hidden'), 4000);
        return;
      }
    }
    if (isCrash) {
      // Kaza: kutusuz, sol üstte yanıp sönen kırmızı yazı
      const box = document.getElementById('hudCrashLines');
      if (box) {
        const line = document.createElement('div');
        line.className = 'hud-crash-line';
        line.textContent = text;
        box.appendChild(line);
        setTimeout(() => line.remove(), 6500);
        return;
      }
    }
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast-msg${isCrash ? ' crash' : isError ? ' error' : ''}`;
    el.textContent = text;
    container.appendChild(el);
    setTimeout(() => el.remove(), isCrash ? 6500 : 3200);
  }

  // ============================================================================
  // STATE SYNC & UI UPDATES
  // ============================================================================
  const atisLast = {};
  let draggingSpeedSlider = false;
  let initialSpawnFilled = false;

  // ============================================================================
  // OTOMATİK PLAN: kalkış irtifası (6500-9500 FT) + tahmini varış / geliş tahmini
  // Saat: sağ alttaki "Correct time" kutusu (serverState.zTime)
  // ============================================================================
  const levelPlanned = new Set();
  const DEP_LEVELS_FT = [6500, 7000, 7500, 8000, 8500, 9000, 9500];
  const etaPlanned = new Set();

  function clockToMin(hhmmss) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmmss || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function minToClock(min) {
    const t = ((Math.round(min) % 1440) + 1440) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  }
  function levelToFt(txt) {
    const t = String(txt || '').toUpperCase();
    let m = /FL\s*(\d{2,3})/.exec(t);
    if (m) return Number(m[1]) * 100;
    m = /(\d{3,5})/.exec(t);
    return m ? Number(m[1]) : null;
  }
  function usedEtaSet() {
    const used = new Set();
    renderAcMap.forEach((a) => {
      const v = (a.eta !== undefined && a.eta !== null && a.eta !== '') ? a.eta : etaLocal.get(a.id);
      if (v) used.add(String(v));
    });
    return used;
  }
  // Kalkış (gidiş): correct time'dan en erken +60, en geç +90 dk sonra (ikisi dahil), saatin 5'er dakikalık değerleri (01:30, 01:35 ... 02:00)
  function pickDepEta(nowMin, used) {
    const lo = nowMin + 60;
    const hi = nowMin + 90;
    const slots = [];
    for (let t = Math.ceil(lo / 5) * 5; t <= hi; t += 5) slots.push(t);
    const free = slots.filter((t) => !used.has(minToClock(t)));
    // Aralık dışına asla çıkma; hepsi doluysa aralıktan bir değeri tekrar kullan
    const pool = free.length ? free : slots;
    return minToClock(pool[Math.floor(Math.random() * pool.length)]);
  }
  // İniş (geliş): correct time'dan en erken +10, en geç +35 dk sonra (ikisi dahil), dakika dakika
  function pickArrEta(nowMin, used) {
    const lo = nowMin + 10;
    const hi = nowMin + 35;
    const slots = [];
    for (let t = lo; t <= hi; t++) slots.push(t);
    const free = slots.filter((t) => !used.has(minToClock(t)));
    const pool = free.length ? free : slots;
    return minToClock(pool[Math.floor(Math.random() * pool.length)]);
  }
  // Tahmin saatine göre sıralama anahtarı (correct time'a göre en yakın önce; saati olmayanlar sonda)
  function etaSortKey(ac) {
    const v = (ac.eta !== undefined && ac.eta !== null && ac.eta !== '') ? ac.eta : etaLocal.get(ac.id);
    const m = clockToMin(v);
    if (m === null) return Infinity;
    const now = clockToMin(serverState && serverState.zTime && serverState.zTime.hhmmss);
    if (now === null) return m;
    return ((m - now + 720) % 1440 + 1440) % 1440 - 720;
  }
  function cmpEta(a, b) {
    const ka = etaSortKey(a);
    const kb = etaSortKey(b);
    if (ka === kb) return 0;
    return ka < kb ? -1 : 1;
  }
  function sendAutoPlan(ac, patch) {
    sendNet({
      type: 'UPDATE_AIRCRAFT_INFO',
      id: ac.id,
      info: {
        callsign: ac.callsign,
        aircraftType: ac.aircraftType,
        rules: ac.rules,
        departureRunway: ac.departureRunway || '03R',
        livery: ac.livery || 'AUTO',
        gate: ac.gate || '',
        origin: ac.origin || 'LTAC',
        dest: ac.dest || 'LTAC',
        airway: ac.airway || '',
        squawk: ac.squawk || '',
        assignedLevel: ac.assignedLevel || '',
        star: ac.star || '',
        eta: (ac.eta !== undefined && ac.eta !== null) ? ac.eta : (etaLocal.get(ac.id) || ''),
        ...patch
      }
    });
  }
  function autoPlanNewAircraft() {
    const nowMin = clockToMin(serverState && serverState.zTime && serverState.zTime.hhmmss);
    let used = null;
    let etaChanged = false;
    renderAcMap.forEach((ac) => {
      if (SIM.isGroundVehicleUnit(ac.unitType) || ac.crashed) return;
      const dir = acFlightDir(ac);
      if (!dir) return;
      const patch = {};

      if (!levelPlanned.has(ac.id)) {
        levelPlanned.add(ac.id);
        if (dir === 'DEP') {
          // Yalnızca 6500-9500 FT (500'er artışlı 7 seviye); aynı anda yerdeki uçaklara farklı dağıt
          const usedLv = new Set();
          renderAcMap.forEach((o) => {
            if (o.id !== ac.id && levelPlanned.has(o.id) && acFlightDir(o) === 'DEP') usedLv.add(levelToFt(o.assignedLevel));
          });
          const freeLv = DEP_LEVELS_FT.filter((v) => !usedLv.has(v));
          const pool = freeLv.length ? freeLv : DEP_LEVELS_FT;
          const n = pool[Math.floor(Math.random() * pool.length)];
          patch.assignedLevel = `${n} FT`;
          ac.assignedLevel = patch.assignedLevel;
        }
      }

      if (!etaPlanned.has(ac.id) && nowMin !== null) {
        etaPlanned.add(ac.id);
        const has = (ac.eta !== undefined && ac.eta !== null && ac.eta !== '') || etaLocal.get(ac.id);
        if (!has) {
          if (!used) used = usedEtaSet();
          const eta = dir === 'ARR' ? pickArrEta(nowMin, used) : pickDepEta(nowMin, used);
          used.add(eta);
          etaLocal.set(ac.id, eta);
          etaChanged = true;
          patch.eta = eta;
        }
      }

      if (Object.keys(patch).length) sendAutoPlan(ac, patch);
    });
    if (etaChanged) saveEtaLocal();
  }

  function onStateUpdate(msg) {
    serverState = msg;

    const activeIds = new Set();
    for (const ac of msg.aircraft) {
      activeIds.add(ac.id);
      const existing = renderAcMap.get(ac.id);
      if (!existing) {
        renderAcMap.set(ac.id, { ...ac, rx: ac.x, ry: ac.y, rHeading: ac.headingRad });
      } else {
        const jumpDist = Math.hypot(ac.x - existing.rx, ac.y - existing.ry);
        Object.assign(existing, ac);
        if (jumpDist > 160) {
          existing.rx = ac.x;
          existing.ry = ac.y;
          existing.rHeading = ac.headingRad;
        }
      }
    }
    for (const oldId of renderAcMap.keys()) {
      if (!activeIds.has(oldId)) {
        renderAcMap.delete(oldId);
        levelPlanned.delete(oldId);
        etaPlanned.delete(oldId);
        if (etaLocal.delete(oldId)) saveEtaLocal();
      }
    }
    autoPlanNewAircraft();

    if (!initialSpawnFilled && renderAcMap.size > 0) {
      initialSpawnFilled = true;
      refreshSpawnAutoFields();
    }

    if (selectedAircraftId && !activeIds.has(selectedAircraftId)) {
      deselectAircraft();
    }

    const a = msg.atis;
    const wx = (msg.weather && msg.weather.precip) || 'NONE';
    const wdLive = Math.round(a.liveWindDir || a.windDir || 360);
    const wdStr = a.windVariable ? `VRB(${String(wdLive).padStart(3, '0')}°)` : `${String(wdLive).padStart(3, '0')}°`;
    const gustTxt = a.windGustOn ? `G${String(a.windGustSpeed || (a.windSpeed + 10)).padStart(2, '0')}` : '';
    document.getElementById('miniWind').textContent = `${wdStr}/${String(Math.round(a.liveWindSpeed ?? a.windSpeed)).padStart(2, '0')}${gustTxt}KT`;
    document.getElementById('miniWx').textContent = wx === 'RAIN' ? '🌧YAĞMUR' : wx === 'SNOW' ? '❄KAR' : '☀AÇIK';
    document.getElementById('miniVis').textContent = `${a.visibility}m`;
    document.getElementById('miniQnh').textContent = `${a.qnh}mb`;
    document.getElementById('miniZulu').textContent = `${msg.zTime.hhmm}Z`;
    document.getElementById('atisZuluLocked').value = `${msg.zTime.hhmmss} Z (${msg.zTime.compact})`;

    document.querySelectorAll('.wx-btn[data-wx]').forEach((b) => {
      b.classList.toggle('active', b.dataset.wx === wx);
    });
    const isWet = !!(msg.weather && msg.weather.wetGround);
    const reflOn = msg.weather && typeof msg.weather.reflectionsOn === 'boolean' ? msg.weather.reflectionsOn : true;
    const btnWet = document.getElementById('btnToggleWetGround');
    const btnRefl = document.getElementById('btnToggleReflections');
    if (btnWet) {
      btnWet.classList.toggle('active', isWet);
      btnWet.textContent = isWet ? '💧 Yer Islak: AÇIK' : '☀ Yer Islak: Kapalı';
    }
    if (btnRefl) {
      btnRefl.classList.toggle('active', reflOn);
      btnRefl.textContent = reflOn ? '✨ Yansıma: AÇIK' : '🚫 Yansıma: Kapalı';
    }

    connClientsBadge.textContent = `Bağlı — Kule: ${msg.connectedClients.tower} | Radar: ${msg.connectedClients.radar}`;

    document.getElementById('btnPause').innerHTML = msg.simPaused ? '<svg class="ico" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M3 1.8v8.4L10 6z"/></svg>' : '<svg class="ico" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><rect x="2" y="1.5" width="2.8" height="9" rx=".6"/><rect x="7.2" y="1.5" width="2.8" height="9" rx=".6"/></svg>';
    document.getElementById('btnPause').classList.toggle('active', msg.simPaused);
    document.querySelectorAll('.spd-btn[data-speed]').forEach((b) => {
      b.classList.toggle('active', !msg.simPaused && Number(b.dataset.speed) === msg.simSpeed);
    });
    if (typeof msg.autoTaxiYield === 'boolean') {
      if (!autoStopSynced) {
        autoStopSynced = true;
        if (msg.autoTaxiYield !== autoStopWanted) sendNet({ type: 'SIM_CONTROL', autoTaxiYield: autoStopWanted });
      } else if (chkAutoTaxiStop) {
        chkAutoTaxiStop.checked = msg.autoTaxiYield;
      }
    }

    // Kutu yalnızca simülasyondaki değer değiştiğinde ve o an kullanılmıyorken güncellenir
    Object.entries({
      atisWindDir: a.windDir,
      atisWindSpeed: a.windSpeed,
      atisInfoCode: a.infoCode || 'A',
      atisWindVariable: !!a.windVariable,
      atisWindVarSpan: a.windVarSpan || 15,
      atisWindGustOn: !!a.windGustOn,
      atisWindGustSpeed: a.windGustSpeed || (a.windSpeed + 10),
      atisTemp: a.temp,
      atisDew: a.dewPoint,
      atisQnh: a.qnh,
      atisVis: a.visibility
    }).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el === document.activeElement || atisLast[id] === val) return;
      atisLast[id] = val;
      if (el.type === 'checkbox') el.checked = val;
      else el.value = val;
    });

    if (msg.lastCrashEvent && msg.lastCrashEvent.id > seenCrashEventId) {
      seenCrashEventId = msg.lastCrashEvent.id;
      const cs = msg.lastCrashEvent.callsigns || [];
      const why = msg.lastCrashEvent.reason ? ` (${msg.lastCrashEvent.reason})` : '';
      showToast(`💥 KAZA-KIRIM${why}! ${cs[0] || '?'} ↔ ${cs[1] || '?'} çarpıştı ve yanıyor!`, false, true);
    }

    syncReplayUi(msg.replay);
    syncTowerPermissionButtons(msg.towerPermissions);

    if (selectedAircraftId) {
      syncSelectedAircraftPanel(true);
    }
    renderStripBay();
  }

  const btnPermPovHeight = document.getElementById('btnPermPovHeight');
  const btnPermBirdsEye = document.getElementById('btnPermBirdsEye');

  function syncTowerPermissionButtons(perms) {
    const p = perms || { allowPovHeight: false, allowBirdsEye: false };
    if (btnPermPovHeight) {
      btnPermPovHeight.classList.toggle('allowed', !!p.allowPovHeight);
      btnPermPovHeight.textContent = 'POV Yük.';
    }
    if (btnPermBirdsEye) {
      btnPermBirdsEye.classList.toggle('allowed', !!p.allowBirdsEye);
      btnPermBirdsEye.textContent = 'Kuşbakışı';
    }
  }

  if (btnPermPovHeight) {
    btnPermPovHeight.addEventListener('click', () => {
      const cur = !!(serverState.towerPermissions && serverState.towerPermissions.allowPovHeight);
      const next = !cur;
      sendNet({ type: 'SET_TOWER_PERMISSIONS', allowPovHeight: next });
      showToast(next
        ? '🔓 Kule POV & Kuşbakışı yükseklik ayar çubuğu AKTİF edildi.'
        : '🔒 Kule POV & Kuşbakışı yükseklik ayar çubuğu KİLİTLENDİ.');
    });
  }

  if (btnPermBirdsEye) {
    btnPermBirdsEye.addEventListener('click', () => {
      const cur = !!(serverState.towerPermissions && serverState.towerPermissions.allowBirdsEye);
      const next = !cur;
      sendNet({ type: 'SET_TOWER_PERMISSIONS', allowBirdsEye: next });
      showToast(next
        ? '🔓 Kule ekranında Kuşbakışı görüşü AKTİF edildi.'
        : '🔒 Kule ekranında Kuşbakışı görüşü KİLİTLENDİ.');
    });
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  const replayBar = document.getElementById('replayBar');
  const btnToggleReplay = document.getElementById('btnToggleReplay');
  const inpReplayScrub = document.getElementById('inpReplayScrub');
  const lblReplayTime = document.getElementById('lblReplayTime');
  const btnReplayPlayPause = document.getElementById('btnReplayPlayPause');
  const btnReplayResumeHere = document.getElementById('btnReplayResumeHere');
  const btnReplayExit = document.getElementById('btnReplayExit');

  function syncReplayUi(rpl) {
    if (!rpl || !replayBar) return;
    const dur = Math.max(0.5, rpl.totalDurationSec || 0);
    const cur = Math.max(0, Math.min(dur, rpl.currentTimeSec || 0));

    replayBar.classList.toggle('replay-active', !!rpl.active);
    if (btnToggleReplay) {
      btnToggleReplay.classList.toggle('active', !replayBar.classList.contains('hidden') || !!rpl.active);
    }
    if (!scrubbingReplay && inpReplayScrub) {
      inpReplayScrub.max = String(dur.toFixed(1));
      inpReplayScrub.value = String(cur.toFixed(1));
    }
    if (lblReplayTime) {
      lblReplayTime.textContent = `${formatMMSS(cur)} / ${formatMMSS(rpl.totalDurationSec || 0)}`;
    }
    if (btnReplayPlayPause) {
      btnReplayPlayPause.textContent = rpl.active && rpl.playing ? '⏸' : '▶';
    }
    if (btnReplayResumeHere) btnReplayResumeHere.classList.toggle('hidden', !rpl.active);
    if (btnReplayExit) btnReplayExit.classList.toggle('hidden', !rpl.active);
    document.querySelectorAll('.rpl-btn[data-rspd]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.rspd) === Number(rpl.replaySpeed || 1));
    });
  }

  if (btnToggleReplay) {
    btnToggleReplay.addEventListener('click', () => {
      const hidden = replayBar.classList.toggle('hidden');
      btnToggleReplay.classList.toggle('active', !hidden);
    });
  }
  document.getElementById('btnHideReplayBar').addEventListener('click', () => {
    replayBar.classList.add('hidden');
    if (btnToggleReplay) btnToggleReplay.classList.remove('active');
  });
  document.getElementById('btnRewind10').addEventListener('click', () => {
    sendNet({ type: 'REWIND_BY', seconds: 10 });
  });
  document.getElementById('btnRewind30').addEventListener('click', () => {
    sendNet({ type: 'REWIND_BY', seconds: 30 });
  });
  document.getElementById('btnReplayStart').addEventListener('click', () => {
    sendNet({ type: 'REPLAY_CONTROL', action: 'START_REPLAY' });
  });
  btnReplayPlayPause.addEventListener('click', () => {
    sendNet({ type: 'REPLAY_CONTROL', action: 'TOGGLE_PLAY' });
  });
  btnReplayResumeHere.addEventListener('click', () => {
    sendNet({ type: 'REPLAY_CONTROL', action: 'RESUME_LIVE_HERE' });
  });
  btnReplayExit.addEventListener('click', () => {
    sendNet({ type: 'REPLAY_CONTROL', action: 'EXIT_REPLAY' });
  });
  document.querySelectorAll('.rpl-btn[data-rspd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendNet({ type: 'REPLAY_CONTROL', action: 'SET_SPEED', speed: Number(btn.dataset.rspd) });
    });
  });
  inpReplayScrub.addEventListener('pointerdown', () => (scrubbingReplay = true));
  window.addEventListener('pointerup', () => (scrubbingReplay = false));
  inpReplayScrub.addEventListener('input', () => {
    const t = Number(inpReplayScrub.value);
    lblReplayTime.textContent = `${formatMMSS(t)} / ${formatMMSS(Number(inpReplayScrub.max) || 0)}`;
    sendNet({ type: 'REPLAY_CONTROL', action: 'SEEK', timeSec: t });
  });

  // ============================================================================
  // ATC FLIGHT PROGRESS STRIP BAY (DEPARTURE / ARRIVAL / GND / LOCAL)
  // ============================================================================
  const stripBayPanel = document.getElementById('stripBayPanel');
  const stripBayBody = document.getElementById('stripBayBody');
  const stripListContainer = document.getElementById('stripListContainer');
  const stripTotalCountEl = document.getElementById('stripTotalCount');
  const btnToggleStrips = document.getElementById('btnToggleStrips');
  let activeStripFilter = 'ALL';
  let stripBayManuallyClosed = false;

  const STRIP_CAT_META = {
    DEP: { short: 'DEP', title: 'DEPARTURE' },
    ARR: { short: 'ARR', title: 'ARRIVAL' },
    GND: { short: 'GND', title: 'GND' },
    LOCAL: { short: 'LOC', title: 'LOCAL' }
  };

  if (btnToggleStrips) {
    btnToggleStrips.addEventListener('click', () => {
      const willHide = !stripBayPanel.classList.contains('hidden');
      stripBayPanel.classList.toggle('hidden', willHide);
      btnToggleStrips.classList.toggle('active', !willHide);
      stripBayManuallyClosed = willHide;
      renderStripBay();
    });
  }

  const btnCloseStripBay = document.getElementById('btnCloseStripBay');
  if (btnCloseStripBay) {
    btnCloseStripBay.addEventListener('click', () => {
      stripBayPanel.classList.add('hidden');
      if (btnToggleStrips) btnToggleStrips.classList.remove('active');
      stripBayManuallyClosed = true;
    });
  }

  const btnFoldStripBay = document.getElementById('btnFoldStripBay');
  if (btnFoldStripBay) {
    btnFoldStripBay.addEventListener('click', () => {
      const folded = stripBayBody.classList.toggle('hidden');
      document.getElementById('stripFilterTabs').classList.toggle('hidden', folded);
      btnFoldStripBay.textContent = folded ? '▸' : '▾';
    });
  }

  document.querySelectorAll('.strip-tab[data-sfilter]').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeStripFilter = tab.dataset.sfilter;
      document.querySelectorAll('.strip-tab[data-sfilter]').forEach((t) => {
        t.classList.toggle('active', t === tab);
      });
      renderStripBay();
    });
  });

  document.querySelectorAll('.strip-cat-btn[data-strip-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!selectedAircraftId) return;
      const ac = renderAcMap.get(selectedAircraftId);
      if (!ac) return;
      const cat = btn.dataset.stripCat;
      const nextCat = ac.stripCategory === cat ? null : cat;
      ac.stripCategory = nextCat;
      sendNet({ type: 'SET_STRIP_CATEGORY', id: ac.id, category: nextCat });

      if (nextCat) {
        stripBayManuallyClosed = false;
        stripBayPanel.classList.remove('hidden');
        stripBayBody.classList.remove('hidden');
        document.getElementById('stripFilterTabs').classList.remove('hidden');
        if (btnToggleStrips) btnToggleStrips.classList.add('active');
        if (activeStripFilter !== 'ALL' && activeStripFilter !== nextCat) {
          activeStripFilter = 'ALL';
          document.querySelectorAll('.strip-tab[data-sfilter]').forEach((t) => {
            t.classList.toggle('active', t.dataset.sfilter === 'ALL');
          });
        }
        showToast(`📋 ${ac.callsign} ➔ ${STRIP_CAT_META[nextCat].title} strip listesine eklendi.`);
      } else {
        showToast(`${ac.callsign} strip listesinden çıkarıldı.`);
      }
      syncSelectedAircraftPanel(true);
      renderStripBay();
    });
  });

  // Delegated click handler on Strip List (in-place DOM updates preserve 100% click reliability!)
  if (stripListContainer) {
    stripListContainer.addEventListener('click', (e) => {
      const rmBtn = e.target.closest('.fstrip-rm');
      if (rmBtn) {
        e.stopPropagation();
        const id = rmBtn.dataset.rmid;
        const ac = renderAcMap.get(id);
        if (ac) ac.stripCategory = null;
        sendNet({ type: 'SET_STRIP_CATEGORY', id, category: null });
        if (selectedAircraftId === id) syncSelectedAircraftPanel(true);
        renderStripBay();
        return;
      }
      const card = e.target.closest('.flight-strip-card');
      if (card && card.dataset.acid) {
        selectAircraft(card.dataset.acid);
      }
    });
  }

  function renderStripBay() {
    if (!stripListContainer) return;
    const catOrder = { DEP: 1, ARR: 2, GND: 3, LOCAL: 4 };
    const allStripped = [];
    const counts = { ALL: 0, DEP: 0, ARR: 0, GND: 0, LOCAL: 0 };

    for (const ac of renderAcMap.values()) {
      if (ac.stripCategory && STRIP_CAT_META[ac.stripCategory]) {
        allStripped.push(ac);
        counts.ALL++;
        counts[ac.stripCategory] = (counts[ac.stripCategory] || 0) + 1;
      }
    }

    if (stripTotalCountEl) stripTotalCountEl.textContent = String(counts.ALL);

    // Update tab counts
    document.querySelectorAll('.strip-tab[data-sfilter]').forEach((t) => {
      const f = t.dataset.sfilter;
      const base = f === 'ALL' ? 'TÜMÜ' : f;
      t.textContent = counts[f] > 0 ? `${base}(${counts[f]})` : base;
    });

    // Auto-reveal Strip Bay when strips exist (unless user explicitly closed it)
    if (counts.ALL > 0 && !stripBayManuallyClosed && stripBayPanel.classList.contains('hidden')) {
      stripBayPanel.classList.remove('hidden');
      if (btnToggleStrips) btnToggleStrips.classList.add('active');
    }

    const filtered = allStripped
      .filter((ac) => activeStripFilter === 'ALL' || ac.stripCategory === activeStripFilter)
      .sort((a, b) => (catOrder[a.stripCategory] - catOrder[b.stripCategory]) || cmpEta(a, b) || a.callsign.localeCompare(b.callsign));

    if (filtered.length === 0) {
      if (!stripListContainer.querySelector('.strip-empty-hint')) {
        stripListContainer.innerHTML =
          '<div class="strip-empty-hint">Henüz bu sekmede strip yok.<br/>Haritadan bir trafiğe tıklayıp <b>DEPARTURE</b>, <b>ARRIVAL</b>, <b>GND</b> veya <b>LOCAL</b> butonuna basın.</div>';
      }
      return;
    }

    const hint = stripListContainer.querySelector('.strip-empty-hint');
    if (hint) hint.remove();

    // Remove stale strip cards
    const wantedIds = new Set(filtered.map((a) => a.id));
    Array.from(stripListContainer.querySelectorAll('.flight-strip-card')).forEach((el) => {
      if (!wantedIds.has(el.dataset.acid)) el.remove();
    });

    // Insert or update each Flight Progress Strip in-place without destroying DOM click targets!
    filtered.forEach((ac, idx) => {
      let card = stripListContainer.querySelector(`.flight-strip-card[data-acid="${ac.id}"]`);
      if (!card) {
        card = document.createElement('div');
        card.className = 'flight-strip-card';
        card.dataset.acid = ac.id;
        card.innerHTML = `
          <div class="fstrip-spine"></div>
          <div class="fstrip-main">
            <div class="fstrip-row1">
              <span class="fstrip-cs"></span>
              <span class="fstrip-badges"></span>
              <button type="button" class="fstrip-rm" title="Stripten Çıkar">✕</button>
            </div>
            <div class="fstrip-row2">
              <span class="fstrip-route"></span>
              <span class="fstrip-lvl"></span>
            </div>
            <div class="fstrip-row3">
              <span class="fstrip-proc"></span>
              <span class="fstrip-live"></span>
            </div>
          </div>
        `;
        stripListContainer.appendChild(card);
      }

      // Ensure exact sort order
      if (stripListContainer.children[idx] !== card) {
        stripListContainer.insertBefore(card, stripListContainer.children[idx] || null);
      }

      const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
      const cat = ac.stripCategory || 'GND';
      const meta = STRIP_CAT_META[cat] || STRIP_CAT_META.GND;
      card.classList.toggle('selected', ac.id === selectedAircraftId);

      const spine = card.querySelector('.fstrip-spine');
      spine.className = `fstrip-spine s-${cat}`;
      spine.textContent = meta.short;

      card.querySelector('.fstrip-cs').textContent = ac.callsign;
      card.querySelector('.fstrip-badges').textContent = isVeh
        ? `[${UNIT_LABELS[ac.unitType] || 'ARAÇ'}]`
        : `[${ac.aircraftType}] ${ac.rules} • ${ac.squawk}`;
      card.querySelector('.fstrip-rm').dataset.rmid = ac.id;

      card.querySelector('.fstrip-route').textContent = isVeh
        ? `MEYDAN İÇİ YER UNSURU`
        : `${icaoTxt(ac.origin)} ➔ ${icaoTxt(ac.dest)} • G:${ac.gate || '-'} • RWY:${ac.departureRunway || '03R'}`;
      card.querySelector('.fstrip-lvl').textContent = ac.assignedLevel || 'GND';

      card.querySelector('.fstrip-proc').textContent = isVeh
        ? `${ac.star || ac.unitType}`
        : `${ac.airway || '-'} • ${ac.star || '-'}`;
      const altTxt = !isVeh && ac.z > 2.5 ? `${ac.altFt}FT` : 'GND';
      card.querySelector('.fstrip-live').textContent = `${altTxt} • ${ac.speedKt}KT • ${ac.activeCommand}`;
    });
  }

  // ============================================================================
  // SELECTION & COMPLETE FLIGHT STRIP PANEL
  // ============================================================================
  // ---------- OTO ROTA (taxi-route.js) ----------
  // BATURATC-GIZLI: radar.html'de #btnAutoRoute düğmesi yok ve setAutoRouteMode(true) hiçbir yerden çağrılmıyor,
  // bu yüzden OTO ROTA şu an kullanılamıyor (kod, taxi-route.js ve .auto-route-btn CSS'i hazır bekliyor).
  // Geri açmak için radar.html'e id="btnAutoRoute" class="auto-route-btn" bir düğme ekleyip tıklayınca setAutoRouteMode(true) çağır.
  function setAutoRouteMode(on) {
    autoRouteMode = !!on;
    const b = document.getElementById('btnAutoRoute');
    if (b) {
      b.classList.toggle('active', autoRouteMode);
      b.textContent = autoRouteMode ? '🧭 HEDEFE TIKLA…' : '🧭 OTO ROTA';
    }
  }

  function applyAutoRoute(destId) {
    setAutoRouteMode(false);
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac || !window.TAXI_ROUTE) return;
    const res = window.TAXI_ROUTE.findRoute(ac.x, ac.y, ac.headingRad, destId);
    if (res.error) { showToast(res.error, true); return; }
    draftRoute = res.ids.slice();
    syncSelectedAircraftPanel(true);
    showToast(`🧭 Rota hazır: ${res.ids.length} nokta, yaklaşık ${res.lengthM} m. Şimdi TAXI verin.`);
  }

  function selectAircraft(acId) {
    const isNewSelection = selectedAircraftId !== acId;
    selectedAircraftId = acId;
    if (isNewSelection) {
      draftRoute = [];
      setAutoRouteMode(false);
    }
    aircraftPanel.classList.remove('hidden');
    syncSelectedAircraftPanel(!isNewSelection);
    renderStripBay();
  }

  function deselectAircraft() {
    selectedAircraftId = null;
    draftRoute = [];
    setAutoRouteMode(false);
    aircraftPanel.classList.add('hidden');
    renderStripBay();
  }

  function formatRouteItemLabel(item) {
    if (typeof item === 'string') {
      return AIRPORT.WAYPOINT_MAP[item] ? AIRPORT.WAYPOINT_MAP[item].label : item;
    }
    return item.label || 'SERBEST NOKTA';
  }

  function resolveRouteItem(item) {
    if (typeof item === 'string') return AIRPORT.WAYPOINT_MAP[item] || null;
    return item;
  }

  function syncSelectedAircraftPanel(liveTelemetryOnly) {
    if (!selectedAircraftId) {
      aircraftPanel.classList.add('hidden');
      return;
    }
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac) {
      deselectAircraft();
      return;
    }

    const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
    const env = SIM.getEnvelope(ac);

    acHeaderCallsign.textContent = ac.callsign;
    if (acHeaderType) acHeaderType.textContent = isVeh ? '' : (ac.aircraftType || '');

    inpSpeedSlider.min = String(env.sliderMinKt);
    inpSpeedSlider.max = String(env.sliderMaxKt);
    if (!draggingSpeedSlider) {
      inpSpeedSlider.value = String(ac.customSpeedKt !== null && ac.customSpeedKt !== undefined ? ac.customSpeedKt : ac.speedKt);
    }
    if (ac.customSpeedKt !== null && ac.customSpeedKt !== undefined) {
      lblSpeedReadout.textContent = `${ac.speedKt} KT`;
      btnAutoSpeed.classList.remove('active');
    } else {
      lblSpeedReadout.textContent = `${ac.speedKt} KT`;
      btnAutoSpeed.classList.add('active');
    }

    btnToggleSmoke.classList.toggle('smoke-on', !!ac.smokeOn);
    btnToggleSmoke.textContent = '💨';
    btnToggleSmoke.title = `Duman: ${ac.smokeOn ? 'AÇIK' : 'Kapalı'}`;
    btnToggleFire.classList.toggle('fire-on', !!ac.fireOn);
    btnToggleFire.textContent = '🔥';
    btnToggleFire.title = `Yangın: ${ac.fireOn ? 'AÇIK' : 'Kapalı'}`;

    selRules.disabled = isVeh;
    selAcType.disabled = isVeh;
    if (selDepRwy) selDepRwy.disabled = isVeh;
    if (inpEta) inpEta.disabled = isVeh;
    if (etaFieldWrap) etaFieldWrap.classList.toggle('hidden', isVeh);
    if (lblEta) lblEta.textContent = acFlightDir(ac) === 'ARR' ? 'Geliş Tahmini' : 'Gidiş Tahmini';
    // Gelen uçakta "Gidiş Meydanı", kalkan uçakta "Geldiği Meydan" kalkar; kalan meydan boşluğu ortalar
    const dirNow = isVeh ? '' : acFlightDir(ac);
    acFieldsGrid.classList.toggle('dir-arr', dirNow === 'ARR');
    acFieldsGrid.classList.toggle('dir-dep', dirNow === 'DEP');
    updateCityLabels();
    if (depRwyFieldWrap) depRwyFieldWrap.classList.toggle('hidden', isVeh);
    if (selLivery) selLivery.disabled = isVeh;
    if (liveryFieldWrap) liveryFieldWrap.classList.toggle('hidden', isVeh);

    const activeEl = document.activeElement;
    const stripInputs = [inpCallsign, selAcType, selRules, selDepRwy, selLivery, inpGate, inpOrigin, inpDest, inpAirway, inpSquawk, inpLevel, inpStar, inpEta];
    const editingStrip = stripInputs.includes(activeEl);

    if (!liveTelemetryOnly || !editingStrip) {
      if (activeEl !== inpCallsign) inpCallsign.value = ac.callsign || '';
      if (!isVeh && activeEl !== selAcType && ac.aircraftType) selAcType.value = ac.aircraftType;
      if (!isVeh && activeEl !== selRules) selRules.value = ac.rules;
      if (!isVeh && selDepRwy && activeEl !== selDepRwy && ac.departureRunway) selDepRwy.value = ac.departureRunway;
      if (!isVeh && selLivery && activeEl !== selLivery) selLivery.value = ac.livery || 'AUTO';
      if (activeEl !== inpGate) inpGate.value = ac.gate || '';
      if (activeEl !== inpOrigin) inpOrigin.value = ac.origin || 'LTAC';
      if (activeEl !== inpDest) inpDest.value = ac.dest || 'LTAC';
      updateCityLabels();
      if (activeEl !== inpAirway) inpAirway.value = ac.airway || '';
      if (activeEl !== inpSquawk) inpSquawk.value = ac.squawk || '';
      if (activeEl !== inpLevel) inpLevel.value = ac.assignedLevel || '';
      if (activeEl !== inpStar) inpStar.value = ac.star || '';
      if (inpEta && activeEl !== inpEta) {
        inpEta.value = (ac.eta !== undefined && ac.eta !== null) ? ac.eta : (etaLocal.get(ac.id) || '');
      }
    }

    // Update Helicopter VTOL / Hover-Taxi bar & Pushback button state
    const isHeli = !!ac.isHeli;
    if (heliControlsBox) {
      heliControlsBox.classList.toggle('hidden', !isHeli);
      if (isHeli && lblHeliAltMeters) {
        lblHeliAltMeters.textContent = `${Math.round(ac.z || 0)}m / Hedef: ${Math.round(ac.targetAirZ || 0)}m (${ac.altFt} FT)`;
      }
    }
    if (btnPushbackCmd) {
      const canPb = !isVeh && !isHeli && !ac.crashed && ac.z <= 2.5;
      btnPushbackCmd.disabled = !canPb;
      btnPushbackCmd.classList.toggle('active-cmd', ac.activeCommand === 'PUSHBACK');
    }

    // Update One-Click LINE UP button state dynamically
    if (btnLineupCmd) {
      const depRwy = ac.departureRunway || '03R';
      const canUseLineup = !isVeh && !ac.crashed && ac.z <= 2.5;
      btnLineupCmd.disabled = !canUseLineup;
      btnLineupCmd.classList.toggle('lineup-ready', canUseLineup && !!ac.lineupReady && !ac.linedUpRunway);
      btnLineupCmd.classList.toggle('lined-up', canUseLineup && !!ac.linedUpRunway);
      if (ac.linedUpRunway) {
        btnLineupCmd.textContent = `✓ ${ac.linedUpRunway} HİZALI`;
        btnLineupCmd.title = `${ac.linedUpRunway} pistinde kalkışa hazır! FLY butonuna basarak kalkış verebilirsiniz.`;
      } else if (canUseLineup && ac.lineupReady) {
        btnLineupCmd.textContent = `LINE UP ${depRwy}`;
        btnLineupCmd.title = `Hazır: Tek tıkla ${depRwy} pistine gir ve hizalan!`;
      } else {
        btnLineupCmd.textContent = `LINE UP (${depRwy})`;
        btnLineupCmd.title = `${depRwy} pist başı bekleme noktasına gelince tek tıkla hizalanır.`;
      }
    }

    document.querySelectorAll('.strip-cat-btn[data-strip-cat]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.stripCat === (ac.stripCategory || ''));
    });

    document.querySelectorAll('.cmd-btn[data-cmd]').forEach((btn) => {
      btn.classList.toggle('active-cmd', draftRoute.length === 0 && btn.dataset.cmd === ac.activeCommand);
    });

    if (draftRoute.length > 0) {
      routeStatusBox.classList.add('draft-active');
      positionRouteBox();
      draftMiniActions.classList.remove('hidden');
      const lastLbl = formatRouteItemLabel(draftRoute[draftRoute.length - 1]);
      routeModeLabel.classList.remove('hidden');
      routeWaypointsChain.classList.remove('hidden');
      routeModeLabel.textContent = `SEÇİLİ (${draftRoute.length} NOKTA) — KOMUT SEÇİN (${lastLbl})`;
      routeWaypointsChain.textContent = draftRoute.map(formatRouteItemLabel).join(' ➔ ');
    } else {
      routeStatusBox.classList.remove('draft-active');
      draftMiniActions.classList.add('hidden');
      routeModeLabel.classList.add('hidden');
      routeWaypointsChain.classList.add('hidden');
      routeModeLabel.textContent = '';
      routeWaypointsChain.textContent = '';
    }
  }

  inpSpeedSlider.addEventListener('pointerdown', () => (draggingSpeedSlider = true));
  window.addEventListener('pointerup', () => (draggingSpeedSlider = false));

  inpSpeedSlider.addEventListener('input', () => {
    if (!selectedAircraftId) return;
    const val = Number(inpSpeedSlider.value);
    lblSpeedReadout.textContent = `${val} KT`;
    btnAutoSpeed.classList.remove('active');
    sendNet({ type: 'SET_UNIT_SPEED', id: selectedAircraftId, speedKt: val });
  });

  btnAutoSpeed.addEventListener('click', () => {
    if (!selectedAircraftId) return;
    sendNet({ type: 'SET_UNIT_SPEED', id: selectedAircraftId, speedKt: null });
    showToast('Otomatik faz hızı aktif edildi.');
  });

  btnToggleSmoke.addEventListener('click', () => {
    if (!selectedAircraftId) return;
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac) return;
    sendNet({ type: 'TOGGLE_UNIT_EFFECT', id: selectedAircraftId, smokeOn: !ac.smokeOn });
  });

  btnToggleFire.addEventListener('click', () => {
    if (!selectedAircraftId) return;
    const ac = renderAcMap.get(selectedAircraftId);
    if (!ac) return;
    const nextFire = !ac.fireOn;
    sendNet({
      type: 'TOGGLE_UNIT_EFFECT',
      id: selectedAircraftId,
      fireOn: nextFire,
      smokeOn: nextFire ? true : ac.smokeOn
    });
  });

  function pushStripChanges() {
    if (!selectedAircraftId) return;
    sendNet({
      type: 'UPDATE_AIRCRAFT_INFO',
      id: selectedAircraftId,
      info: {
        callsign: inpCallsign.value,
        aircraftType: selAcType.value,
        rules: selRules.value,
        departureRunway: selDepRwy ? selDepRwy.value : '03R',
        livery: selLivery ? selLivery.value : 'AUTO',
        gate: inpGate.value,
        origin: inpOrigin.value,
        dest: inpDest.value,
        airway: inpAirway.value,
        squawk: inpSquawk.value,
        assignedLevel: inpLevel.value,
        star: inpStar.value,
        eta: inpEta ? inpEta.value : ''
      }
    });
    if (inpEta) {
      if (inpEta.value) etaLocal.set(selectedAircraftId, inpEta.value);
      else etaLocal.delete(selectedAircraftId);
      saveEtaLocal();
    }
  }

  [inpCallsign, selAcType, selRules, selDepRwy, selLivery, inpGate, inpOrigin, inpDest, inpAirway, inpSquawk, inpLevel, inpStar, inpEta].filter(Boolean).forEach((el) => {
    el.addEventListener('change', pushStripChanges);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        el.blur();
        pushStripChanges();
      }
    });
  });

  document.getElementById('btnDeselectAc').addEventListener('click', deselectAircraft);
  [inpOrigin, inpDest].forEach((el) => el.addEventListener('input', updateCityLabels));

  document.getElementById('btnUndoDraft').addEventListener('click', () => {
    if (draftRoute.length > 0) {
      draftRoute.pop();
      syncSelectedAircraftPanel(true);
    }
  });

  document.getElementById('btnClearDraft').addEventListener('click', () => {
    draftRoute = [];
    syncSelectedAircraftPanel(true);
  });

  document.querySelectorAll('.heli-btn[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!selectedAircraftId) return;
      sendNet({
        type: 'ASSIGN_COMMAND',
        id: selectedAircraftId,
        command: btn.dataset.cmd,
        route: []
      });
    });
  });

  document.getElementById('btnHeliAltUp').addEventListener('click', () => {
    if (!selectedAircraftId) return;
    sendNet({ type: 'HELI_ALT_DELTA', id: selectedAircraftId, deltaM: 10 });
  });

  document.getElementById('btnHeliAltDown').addEventListener('click', () => {
    if (!selectedAircraftId) return;
    sendNet({ type: 'HELI_ALT_DELTA', id: selectedAircraftId, deltaM: -10 });
  });

  document.querySelectorAll('.cmd-btn[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!selectedAircraftId) return;
      const cmd = btn.dataset.cmd;
      const ac = renderAcMap.get(selectedAircraftId);

      if (cmd === 'TELEPORT') {
        if (draftRoute.length === 0) {
          showToast('Işınlamak için önce harita üzerinden hedef noktaya tıklayın!', true);
          return;
        }
        sendNet({
          type: 'ASSIGN_COMMAND',
          id: selectedAircraftId,
          command: 'TELEPORT',
          route: draftRoute.slice()
        });
        return;
      }

      if (cmd === 'LINEUP' || cmd === 'GOAROUND' || cmd === 'TOUCHGO') {
        sendNet({
          type: 'ASSIGN_COMMAND',
          id: selectedAircraftId,
          command: cmd,
          route: []
        });
        return;
      }

      if (cmd === 'PUSHBACK') {
        sendNet({
          type: 'ASSIGN_COMMAND',
          id: selectedAircraftId,
          command: 'PUSHBACK',
          route: draftRoute.slice()
        });
        return;
      }

      let routeToSend = draftRoute.slice();
      if (routeToSend.length === 0 && ac && (cmd === 'TAXI' || cmd === 'FLY') && ac.activeRoute && ac.routeIndex < ac.activeRoute.length) {
        routeToSend = ac.activeRoute.slice(ac.routeIndex);
      }
      sendNet({
        type: 'ASSIGN_COMMAND',
        id: selectedAircraftId,
        command: cmd,
        route: routeToSend
      });
    });
  });

  document.getElementById('btnKillAc').addEventListener('click', () => {
    if (!selectedAircraftId) return;
    const ac = renderAcMap.get(selectedAircraftId);
    const cs = ac ? ac.callsign : '';
    sendNet({ type: 'KILL_AIRCRAFT', id: selectedAircraftId });
    deselectAircraft();
    showToast(`${cs} simülasyondan kaldırıldı (KILL).`);
  });

  // ============================================================================
  // COORDINATE TRANSFORMS & CAMERA PRESETS
  // ============================================================================
  function worldToScreen(wx, wy) {
    return {
      sx: cssW * 0.5 + (wx - camera.x) * camera.scale,
      sy: cssH * 0.5 + (wy - camera.y) * camera.scale
    };
  }

  // Ders modu (ders.js) okun harita üzerindeki yerini bulmak için kullanır
  window.BATURATC_VIEW = { canvas: canvas, worldToScreen: worldToScreen, size: function () { return { w: cssW, h: cssH }; } };

  function screenToWorld(sx, sy) {
    return {
      wx: camera.x + (sx - cssW * 0.5) / camera.scale,
      wy: camera.y + (sy - cssH * 0.5) / camera.scale
    };
  }

  function applyCameraPreset(preset) {
    const w = cssW || window.innerWidth;
    const h = cssH || window.innerHeight - 46;
    if (preset === 'area10') {
      camera.x = 0;
      camera.y = -105;
      camera.scale = Math.max(camera.minScale, Math.min(w / 43500, h / 39500));
    } else if (preset === 'area5') {
      camera.x = 0;
      camera.y = -105;
      camera.scale = Math.max(camera.minScale, Math.min(w / 22000, h / 20000));
    } else if (preset === 'pattern') {
      camera.x = 0;
      camera.y = 20;
      camera.scale = Math.max(camera.minScale, Math.min(w / 12000, h / 4400));
    } else if (preset === 'ground') {
      camera.x = -50;
      camera.y = 145;
      camera.scale = Math.min(w / 4250, h / 1450);
    } else if (preset === 'thr03') {
      camera.x = -1350;
      camera.y = 120;
      camera.scale = Math.min(w / 2200, h / 1150);
    } else if (preset === 'thr21') {
      camera.x = 1250;
      camera.y = -50;
      camera.scale = Math.min(w / 2200, h / 1150);
    }
    document.querySelectorAll('.cam-preset-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === preset);
    });
  }

  let canvasDpr = 1;
  let cssW = 0;
  let cssH = 0;
  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const firstInit = canvas.width === 0;
    canvasDpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    cssW = Math.max(280, Math.floor(rect.width));
    cssH = Math.max(220, Math.floor(rect.height));
    canvas.width = Math.round(cssW * canvasDpr);
    canvas.height = Math.round(cssH * canvasDpr);
    if (firstInit) {
      applyCameraPreset('pattern');
    }
  }
  window.addEventListener('resize', resizeCanvas);

  document.querySelectorAll('.cam-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => applyCameraPreset(btn.dataset.preset));
  });


  // ============================================================================
  // MOUSE + MOBILE TOUCH INTERACTION
  // ============================================================================
  let isPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let camStartX = 0;
  let camStartY = 0;
  let leftDownPos = null;

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const before = screenToWorld(mx, my);
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    camera.scale = Math.max(camera.minScale, Math.min(camera.maxScale, camera.scale * factor));
    const after = screenToWorld(mx, my);
    camera.x += before.wx - after.wx;
    camera.y += before.wy - after.wy;
  }, { passive: false });

  // ============================================================================
  // SAĞ ALT RÜZGAR GÖSTERGESİ: hız yazısına tıkla -> yaz, oka basılı tut -> yön değiştir
  // ============================================================================
  let windDragDeg = null;
  let windDragging = false;
  let windDragLastSend = 0;
  let windSpeedInput = null;

  function windWidgetCenter() { return { cx: cssW - 83, cy: cssH - 83 }; }

  // Sağ alt köşe: yağmur kısayolu (rüzgar gülünün sağ üstü), QNH ve saat kutuları (sol alt)
  function cornerLayout() {
    const { cx, cy } = windWidgetCenter();
    return {
      rain: { x: cx + 75 - 30, y: cy - 75 - 36, w: 30, h: 30 },
      qnh: { x: cx - 75 - 8 - 92, y: cy + 75 - 54, w: 92, h: 24 },
      time: { x: cx - 75 - 8 - 92, y: cy + 75 - 24, w: 92, h: 24 }
    };
  }
  function inRect(r, mx, my) { return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h; }

  function toggleRainShortcut() {
    const raining = !!(serverState.weather && serverState.weather.precip === 'RAIN');
    const next = raining ? 'NONE' : 'RAIN';
    sendNet({ type: 'SET_WEATHER', precip: next });
    showToast(next === 'RAIN' ? '🌧 Yağmur başlatıldı.' : '☀ Yağış durduruldu.');
  }

  function windWidgetHit(mx, my) {
    const { cx, cy } = windWidgetCenter();
    const dx = mx - cx, dy = my - cy;
    if (Math.abs(dx) <= 25 && Math.abs(dy) <= 9) return 'speed';
    if (Math.hypot(dx, dy) <= 68) return 'dial';
    return null;
  }

  function windDegFromMouse(mx, my) {
    const { cx, cy } = windWidgetCenter();
    let deg = ((Math.atan2(my - cy, mx - cx) * 180) / Math.PI + 90 + 360) % 360;
    deg = Math.round(deg / 5) * 5;
    if (deg <= 0) deg = 360;
    if (deg > 360) deg = 5;
    return deg;
  }

  function closeWindSpeedInput() {
    if (windSpeedInput) { windSpeedInput.remove(); windSpeedInput = null; }
  }

  function openWindSpeedInput() {
    closeWindSpeedInput();
    const rect = canvas.getBoundingClientRect();
    const { cx, cy } = windWidgetCenter();
    const a = serverState.atis || {};
    const cur = Math.round(a.windSpeed ?? 12);
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = '0';
    inp.max = '99';
    inp.step = '1';
    inp.value = String(cur);
    inp.style.cssText = 'position:fixed;z-index:99999;width:50px;height:20px;box-sizing:border-box;text-align:center;font:bold 11px Arial;color:#111827;background:#fff;border:2px solid #16a34a;border-radius:3px;padding:0;outline:none;';
    inp.style.left = (rect.left + cx - 25) + 'px';
    inp.style.top = (rect.top + cy - 10) + 'px';
    let done = false;
    const finish = (apply) => {
      if (done) return;
      done = true;
      const v = Number(inp.value);
      closeWindSpeedInput();
      if (apply && inp.value !== '' && Number.isFinite(v)) {
        const spd = Math.max(0, Math.min(99, Math.round(v)));
        document.getElementById('atisWindSpeed').value = spd;
        publishAtisFromInputs();
        showToast('Rüzgar şiddeti ' + spd + ' KT olarak güncellendi.');
      }
    };
    inp.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      else if (ev.key === 'Escape') finish(false);
    });
    inp.addEventListener('blur', () => finish(true));
    document.body.appendChild(inp);
    windSpeedInput = inp;
    inp.focus();
    inp.select();
  }

  function sendWindDir(deg) {
    document.getElementById('atisWindDir').value = deg;
    publishAtisFromInputs();
  }

  window.addEventListener('mousemove', (e) => {
    if (!windDragging) return;
    const rect = canvas.getBoundingClientRect();
    windDragDeg = windDragFromEvent(e, rect);
    const now = performance.now();
    if (now - windDragLastSend > 120) {
      windDragLastSend = now;
      sendWindDir(windDragDeg);
    }
  });

  function windDragFromEvent(e, rect) {
    return windDegFromMouse(e.clientX - rect.left, e.clientY - rect.top);
  }

  window.addEventListener('mouseup', () => {
    if (!windDragging) return;
    windDragging = false;
    if (windDragDeg !== null) {
      sendWindDir(windDragDeg);
      showToast('Rüzgar yönü ' + String(windDragDeg).padStart(3, '0') + '° olarak güncellendi.');
    }
    setTimeout(() => { windDragDeg = null; }, 600);
    canvas.style.cursor = 'crosshair';
  });

  canvas.addEventListener('mousedown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (e.button === 0 && !e.altKey && !placingPuddleMode && !placingConstrMode && !pickingSpawnPoint) {
      const lay = cornerLayout();
      if (inRect(lay.rain, mx, my)) {
        e.preventDefault();
        e.stopPropagation();
        toggleRainShortcut();
        return;
      }
      if (inRect(lay.qnh, mx, my) || inRect(lay.time, mx, my)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const hit = windWidgetHit(mx, my);
      if (hit === 'speed') {
        e.preventDefault();
        e.stopPropagation();
        setTimeout(openWindSpeedInput, 0);
        return;
      }
      if (hit === 'dial') {
        e.preventDefault();
        e.stopPropagation();
        windDragging = true;
        windDragDeg = windDegFromMouse(mx, my);
        windDragLastSend = performance.now();
        sendWindDir(windDragDeg);
        canvas.style.cursor = 'grabbing';
        return;
      }
    }

    if (e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey)) {
      isPanning = true;
      panStartX = mx;
      panStartY = my;
      camStartX = camera.x;
      camStartY = camera.y;
      canvas.style.cursor = 'grabbing';
      return;
    }
    if (e.button === 0) {
      const hitTagId = findHitTagBox(mx, my);
      if (hitTagId && !placingPuddleMode && !placingConstrMode && !pickingSpawnPoint) {
        const ac = renderAcMap.get(hitTagId);
        const p = ac ? worldToScreen(ac.rx, ac.ry) : { sx: mx, sy: my };
        const curPos = resolvedTagPos.get(hitTagId) || (ac && ac._tagBox ? { x: ac._tagBox.x, y: ac._tagBox.y } : { x: p.sx + 13, y: p.sy - 30 });
        draggingTag = {
          id: hitTagId,
          startMx: mx,
          startMy: my,
          origDx: curPos.x - p.sx,
          origDy: curPos.y - p.sy,
          moved: false
        };
        canvas.style.cursor = 'grabbing';
        return;
      }
      leftDownPos = { mx, my, camX: camera.x, camY: camera.y, dragged: false, shiftKey: e.shiftKey };
    }
  });

  canvas.addEventListener('dblclick', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const hitTagId = findHitTagBox(mx, my);
    if (hitTagId && labelOffsets.has(hitTagId)) {
      labelOffsets.delete(hitTagId);
      showToast('Etiket konumu sıfırlandı.');
    }
  });

  window.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (draggingTag) {
      const ddx = mx - draggingTag.startMx;
      const ddy = my - draggingTag.startMy;
      if (Math.hypot(ddx, ddy) > 4) {
        draggingTag.moved = true;
      }
      if (draggingTag.moved) {
        labelOffsets.set(draggingTag.id, {
          dx: draggingTag.origDx + ddx,
          dy: draggingTag.origDy + ddy,
          pinned: true,
          s: camera.scale
        });
      }
      return;
    }

    if (isPanning) {
      camera.x = camStartX - (mx - panStartX) / camera.scale;
      camera.y = camStartY - (my - panStartY) / camera.scale;
      return;
    }
    if (leftDownPos) {
      if (Math.hypot(mx - leftDownPos.mx, my - leftDownPos.my) > 7) {
        leftDownPos.dragged = true;
        camera.x = leftDownPos.camX - (mx - leftDownPos.mx) / camera.scale;
        camera.y = leftDownPos.camY - (my - leftDownPos.my) / camera.scale;
        canvas.style.cursor = 'grabbing';
        return;
      }
    }
    updateHoverTarget(mx, my);
  });

  window.addEventListener('mouseup', (e) => {
    if (draggingTag) {
      const finished = draggingTag;
      draggingTag = null;
      canvas.style.cursor = 'crosshair';
      if (!finished.moved) {
        selectAircraft(finished.id);
      }
      return;
    }
    if (isPanning) {
      isPanning = false;
      canvas.style.cursor = 'crosshair';
      return;
    }
    if (e.button === 0 && leftDownPos) {
      const { wasDrag, mx, my, shiftKey } = {
        wasDrag: leftDownPos.dragged,
        mx: leftDownPos.mx,
        my: leftDownPos.my,
        shiftKey: leftDownPos.shiftKey
      };
      leftDownPos = null;
      canvas.style.cursor = 'crosshair';
      if (!wasDrag) {
        handleRadarClick(mx, my, false, shiftKey);
      }
    }
  });

  let touchState = null;
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    if (e.touches.length === 1) {
      const mx = e.touches[0].clientX - rect.left;
      const my = e.touches[0].clientY - rect.top;
      const hitTagId = findHitTagBox(mx, my);
      if (hitTagId && !placingPuddleMode && !placingConstrMode && !pickingSpawnPoint) {
        const ac = renderAcMap.get(hitTagId);
        const p = ac ? worldToScreen(ac.rx, ac.ry) : { sx: mx, sy: my };
        const curPos = resolvedTagPos.get(hitTagId) || (ac && ac._tagBox ? { x: ac._tagBox.x, y: ac._tagBox.y } : { x: p.sx + 13, y: p.sy - 30 });
        touchState = {
          mode: 'dragTag',
          id: hitTagId,
          startX: mx,
          startY: my,
          origDx: curPos.x - p.sx,
          origDy: curPos.y - p.sy,
          dragged: false
        };
        return;
      }
      touchState = { mode: 'single', startX: mx, startY: my, camX: camera.x, camY: camera.y, dragged: false };
    } else if (e.touches.length >= 2) {
      const x1 = e.touches[0].clientX - rect.left;
      const y1 = e.touches[0].clientY - rect.top;
      const x2 = e.touches[1].clientX - rect.left;
      const y2 = e.touches[1].clientY - rect.top;
      touchState = {
        mode: 'pinch',
        dist: Math.max(10, Math.hypot(x2 - x1, y2 - y1)),
        scale0: camera.scale,
        midWorld: screenToWorld((x1 + x2) * 0.5, (y1 + y2) * 0.5),
        dragged: true
      };
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (!touchState) return;
    const rect = canvas.getBoundingClientRect();
    if (touchState.mode === 'dragTag' && e.touches.length === 1) {
      const mx = e.touches[0].clientX - rect.left;
      const my = e.touches[0].clientY - rect.top;
      const ddx = mx - touchState.startX;
      const ddy = my - touchState.startY;
      if (Math.hypot(ddx, ddy) > 6) touchState.dragged = true;
      if (touchState.dragged) {
        labelOffsets.set(touchState.id, { dx: touchState.origDx + ddx, dy: touchState.origDy + ddy, pinned: true, s: camera.scale });
      }
    } else if (touchState.mode === 'single' && e.touches.length === 1) {
      const mx = e.touches[0].clientX - rect.left;
      const my = e.touches[0].clientY - rect.top;
      if (Math.hypot(mx - touchState.startX, my - touchState.startY) > 9) {
        touchState.dragged = true;
        camera.x = touchState.camX - (mx - touchState.startX) / camera.scale;
        camera.y = touchState.camY - (my - touchState.startY) / camera.scale;
      }
    } else if (e.touches.length >= 2) {
      const x1 = e.touches[0].clientX - rect.left;
      const y1 = e.touches[0].clientY - rect.top;
      const x2 = e.touches[1].clientX - rect.left;
      const y2 = e.touches[1].clientY - rect.top;
      const newDist = Math.max(10, Math.hypot(x2 - x1, y2 - y1));
      const midX = (x1 + x2) * 0.5;
      const midY = (y1 + y2) * 0.5;
      if (touchState.mode !== 'pinch') {
        touchState = { mode: 'pinch', dist: newDist, scale0: camera.scale, midWorld: screenToWorld(midX, midY), dragged: true };
        return;
      }
      camera.scale = Math.max(camera.minScale, Math.min(camera.maxScale, touchState.scale0 * (newDist / touchState.dist)));
      const afterWorld = screenToWorld(midX, midY);
      camera.x += touchState.midWorld.wx - afterWorld.wx;
      camera.y += touchState.midWorld.wy - afterWorld.wy;
    }
  }, { passive: false });

  canvas.addEventListener('touchend', (e) => {
    if (touchState && touchState.mode === 'dragTag' && !touchState.dragged && e.touches.length === 0) {
      selectAircraft(touchState.id);
    } else if (touchState && touchState.mode === 'single' && !touchState.dragged && e.touches.length === 0) {
      handleRadarClick(touchState.startX, touchState.startY, true, false);
    }
    if (e.touches.length === 0) touchState = null;
  });

  function findHitTagBox(mx, my) {
    const arr = Array.from(renderAcMap.values());
    for (let i = arr.length - 1; i >= 0; i--) {
      const b = arr[i]._tagBox;
      if (b && mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
        return arr[i].id;
      }
    }
    return null;
  }

  function findHitAircraft(mx, my, isTouch) {
    let bestId = null;
    let bestDist = isTouch ? 28 : 20;
    for (const ac of renderAcMap.values()) {
      const p = worldToScreen(ac.rx, ac.ry);
      const d = Math.hypot(mx - p.sx, my - p.sy);
      if (d < bestDist) {
        bestDist = d;
        bestId = ac.id;
      }
      if (ac._tagBox) {
        const b = ac._tagBox;
        if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) {
          return ac.id;
        }
      }
    }
    return bestId;
  }

  // Pist uzantı eksenlerinde (±1875..±2750, y=0) düz turuncu çizgi yerine kesikli çizgi çizer.
  // engine.js güncel olsa da eski kalsa da aynı sonucu verir.
  let _patternLinesDraw = null;
  function getPatternLinesForDraw() {
    if (_patternLinesDraw) return _patternLinesDraw;
    const src = AIRPORT.PATTERN_LINES || [];
    const out = [];
    src.forEach((l) => {
      if ((l.id === 'NORTH_PATTERN' || l.id === 'SOUTH_PATTERN') && l.points.length === 6) {
        out.push({ ...l, points: l.points.slice(1, 5) });
      } else {
        out.push(l);
      }
    });
    if (!src.some((l) => l.id === 'RWY_03R_EXT')) {
      out.push({ id: 'RWY_03R_EXT', dashed: true, points: [[-(AIRPORT.PAT_X || 3404), 0], [-1875, 0]] });
      out.push({ id: 'RWY_21L_EXT', dashed: true, points: [[1875, 0], [(AIRPORT.PAT_X || 3404), 0]] });
    }
    _patternLinesDraw = out;
    return out;
  }

  // BATURATC-GIZLI: Radar ekranında çizilmeyen / tıklanamayan gereksiz hava noktaları.
  // Noktalar motorda durur (trafik rotaları bozulmaz); sadece ekranda gizlenir.
  const HIDDEN_AIR_IDS = new Set([
    'NP_E_MID1', 'NP_E_MID2', 'SP_E_MID1', 'SP_E_MID2',
    'F03L_OUTER',
    // 5 NM çemberi yanındaki ve 5-10 NM arası fazla noktalar
    'W_03R_5NM__IFR_03R_3NM_1', 'W_03L_5NM__IFR_03L_3NM_1', 'E_21L_5NM__IFR_21L_3NM_1', 'E_21R_5NM__IFR_21R_3NM_1'
  ]);
  // Kullanıcının işaretlediği, görünmesi gerekmeyen yer ara noktaları (sadece çizim/seçimden gizlenir; rota mantığı etkilenmez)
  const HIDDEN_GROUND_IDS = new Set([
    'PB101',
    'PB110',
    'B2_MID__PB2_2',
    'R03R_F__TWY_F_MID_1',
    'A_CRV__TWY_A1_S_2',
    'A_CRV__TWY_A1_S_1',
    'D2_ENT',
    'A_B1__B2R_MID_1',
    'A_B1__B2R_MID_2',
    'A_B1__TWY_B1_S_1',
    'A_B1__TWY_B1_S_2',
    'A_C1__TWY_C1_2',
    'A_D1__TWY_D1_2',
    'A_E1__TWY_E1_2',
    'A_E_2__A_E_3_1',
    'A_E_2__A_E_3_2',
    'A_E_3__A_CRV_1',
    'A_E_3__A_CRV_2',
    'A_K1__K1_MID_1',
    'A_K1__K1_MID_2',
    'A_K2__K2_MID_1',
    'A_K2__K2_MID_2',
    'A_V__TWY_V2_1',
    'A_V__TWY_V2_2',
    'B2R_MID__PB15_1',
    'B2R_MID__PB15_2',
    'D2_ENT__A_D1_1',
    'D2_ENT__A_D1_2',
    'E2_ENT__A_E1_1',
    'E2_ENT__A_E1_2',
    'K1_MID__PB18_1',
    'K1_MID__PB18_2',
    'K2_MID__B2_MID_1',
    'K2_MID__B2_MID_2',
    'K2_MID__PB22_1',
    'K2_MID__PB22_2',
    'N5_1B__N5_1_1',
    'N5_1B__N5_1_2',
    'N5_1__R21R_THR_2',
    'N5_2B__N5_2_1',
    'N5_2B__N5_2_2',
    'N5_2__N5_1B_1',
    'N5_2__N5_1B_2',
    'N5_3B__N5_3_1',
    'N5_3B__N5_3_2',
    'N5_3__N5_2B_1',
    'N5_3__N5_2B_2',
    'N5_4__N5_3B_1',
    'N5_4__N5_3B_2',
    'R03R_B__TWY_B_MID_1',
    'R03R_C__TWY_C_MID_1',
    'R03R_D__TWY_D_MID_1',
    'R03R_E__TWY_E_MID_1',
    'R03R_THR__TWY_A2_N_1',
    'R21L_THR__TWY_A1_N_1',
    'TWY_A1_N__R21R_THR_2',
    'TWY_A1_S2__R21L_THR_1',
    'TWY_A1_S2__R21L_THR_2',
    'TWY_A2_N__R03L_THR_2',
    'TWY_A2_S__R03R_THR_2',
    'TWY_B1_N__R03R_B_1',
    'TWY_B1_N__R03R_B_2',
    'TWY_B1_S__TWY_B1_1',
    'TWY_B1_S__TWY_B1_2',
    'TWY_B1__TWY_B1_N_1',
    'TWY_B1__TWY_B1_N_2',
    'TWY_B_MID__R03L_B_2',
    'TWY_C1__R03R_C_2',
    'TWY_C_MID__R03L_C_2',
    'TWY_D1__R03R_D1_2',
    'TWY_D_MID__R03L_D_2',
    'TWY_E1__R03R_E_2',
    'TWY_E_MID__R03L_E_2',
    'TWY_F_MID__R03L_F_2',
    'TWY_V1__R03R_V_2',
    'TWY_V2__TWY_V1_1',
    'TWY_V2__TWY_V1_2'
  ]);
  function isHiddenGroundDot(wp) {
    return wp.type === 'ground' && HIDDEN_GROUND_IDS.has(wp.id);
  }

  // 03L/21R pisti kullanılmıyorsa: bu pistin hava noktaları ve kesikli eksen çizgileri gizlenir (ATIS panelinden açılıp kapanır).
  let hide03L21R = true;
  try { hide03L21R = localStorage.getItem('baturatc_hide03L21R') !== '0'; } catch (_) { /* yoksay */ }
  const RWY_03L21R_LINE_IDS = new Set(['RWY_03L_21R_EXT', 'RWY_21R_EXT', 'AX_03L_10NM', 'AX_21R_10NM']);

  function isHiddenAirDot(wp) {
    if (wp.type !== 'air') return false;
    if (hide03L21R && /03L|21R/.test(wp.id)) return true;
    if (HIDDEN_AIR_IDS.has(wp.id)) return true;
    // Pist/pattern çerçevesinin içinde kalan ara (küçük) noktalar
    return !!wp.isSubNode && Math.abs(wp.x) <= (AIRPORT.PAT_X || 3404) && Math.abs(wp.y) <= (AIRPORT.PAT_Y || 1460);
  }

  function findHitWaypoint(mx, my, isTouch) {
    let bestWp = null;
    let bestDist = isTouch ? 26 : 17;
    for (const wp of AIRPORT.WAYPOINTS) {
      if (wp.type === 'ground' && !layers.groundNodes) continue;
      if (wp.type === 'air' && !layers.airNodes) continue;
      if (isHiddenAirDot(wp) || isHiddenGroundDot(wp)) continue;
      const p = worldToScreen(wp.x, wp.y);
      const d = Math.hypot(mx - p.sx, my - p.sy);
      if (d < bestDist) {
        bestDist = d;
        bestWp = wp;
      }
    }
    return bestWp;
  }

  function updateHoverTarget(mx, my) {
    if (mx < 0 || my < 0 || mx > cssW || my > cssH) return;
    if (placingConstrMode) {
      canvas.style.cursor = 'copy';
      hoverNodeBadge.textContent = '🚧 İnşaat Sahası Modu: Kapatmak istediğiniz pist/taksiyolu/apron bölgesine tıklayın';
      return;
    }
    if (placingPuddleMode) {
      canvas.style.cursor = 'copy';
      hoverNodeBadge.textContent = '💧 Su Birikintisi Ekleme Modu: Pist veya taksi yolunda istediğiniz yere tıklayın';
      return;
    }
    hoveredAircraftId = findHitAircraft(mx, my, false);
    hoveredWaypoint = hoveredAircraftId ? null : findHitWaypoint(mx, my, false);

    if (hoveredAircraftId) {
      const ac = renderAcMap.get(hoveredAircraftId);
      const onTag = !!findHitTagBox(mx, my);
      canvas.style.cursor = onTag ? 'move' : 'pointer';
      hoverNodeBadge.textContent = `${ac.callsign} [${ac.aircraftType}] • ${icaoTxt(ac.origin)}➔${icaoTxt(ac.dest)} • ${ac.speedKt} KT${onTag ? ' (Etiketi sürükle / Çift tıkla sıfırla)' : ''}`;
    } else if (hoveredWaypoint) {
      canvas.style.cursor = 'pointer';
      hoverNodeBadge.textContent = selectedAircraftId
        ? 'Rota Modu: Noktalara tıklayın | Serbest yer noktası: Shift+Sol Tık | Kapat: Boşluğa tıkla'
        : 'Uçak veya yer aracına tıklayın (10 NM yaklaşmaları görmek için 10 NM SAHA seçin)';
    } else {
      canvas.style.cursor = 'crosshair';
      hoverNodeBadge.textContent = selectedAircraftId
        ? 'Rota Modu: Noktalara tıklayın | Serbest yer noktası: Shift+Sol Tık | Kapat: Boşluğa tıkla'
        : 'Uçak veya yer aracına tıklayın (10 NM yaklaşmaları görmek için 10 NM SAHA seçin)';
    }
  }

  function handleRadarClick(mx, my, isTouch, shiftKey) {
    if (placingConstrMode) {
      const w = screenToWorld(mx, my);
      const szParts = (document.getElementById('selConstrSize').value || '95x44').split('x');
      const len = Number(szParts[0]) || 95;
      const wid = Number(szParts[1]) || 44;
      const ang = Number(document.getElementById('selConstrAngle').value) || 0;
      sendNet({ type: 'ADD_CONSTRUCTION_ZONE', x: w.wx, y: w.wy, length: len, width: wid, angleRad: ang });
      showToast(`🚧 İnşaat sahası kapatıldı (${len}×${wid}m) — Kamyon, buldozer ve kepçe çalışıyor!`);
      return;
    }
    if (placingPuddleMode) {
      const w = screenToWorld(mx, my);
      const radius = Number(document.getElementById('selPuddleRadius').value) || 32;
      sendNet({ type: 'ADD_PUDDLE', x: w.wx, y: w.wy, radius });
      showToast('💧 Su birikintisi eklendi.');
      return;
    }

    if (pickingSpawnPoint) {
      const wp = findHitWaypoint(mx, my, isTouch);
      if (wp) {
        spSelect.value = wp.id;
        refreshSpawnAutoFields();
        pickingSpawnPoint = false;
        spawnPickBanner.classList.add('hidden');
        document.getElementById('spawnDrawer').classList.remove('hidden');
        showToast(`Doğuş noktası seçildi: ${wp.label} (${document.getElementById('spOrigin').value} ➔ ${document.getElementById('spDest').value})`);
      }
      return;
    }

    const hitWp = findHitWaypoint(mx, my, isTouch);
    const hitAcId = findHitAircraft(mx, my, isTouch);

    if (selectedAircraftId && shiftKey && !hitWp) {
      const w = screenToWorld(mx, my);
      draftRoute.push({
        id: `FREE_${Date.now() % 10000}`,
        label: `YER(${Math.round(w.wx)},${Math.round(w.wy)})`,
        x: Math.round(w.wx),
        y: Math.round(w.wy),
        z: 0,
        type: 'ground'
      });
      syncSelectedAircraftPanel(true);
      return;
    }

    if (autoRouteMode && selectedAircraftId && hitWp && (!hitAcId || hitAcId === selectedAircraftId)) {
      applyAutoRoute(hitWp.id);
      return;
    }

    if (selectedAircraftId && hitWp && (!hitAcId || hitAcId === selectedAircraftId)) {
      if (draftRoute[draftRoute.length - 1] !== hitWp.id) {
        draftRoute.push(hitWp.id);
        syncSelectedAircraftPanel(true);
      }
      return;
    }

    if (hitAcId) {
      selectAircraft(hitAcId);
      return;
    }

    deselectAircraft();
  }

  const helpPanelEl = document.getElementById('helpPanel');
  document.getElementById('btnHelpKeys').addEventListener('click', () => helpPanelEl.classList.toggle('hidden'));

  // ---------- ODAK MODU ----------
  var focusMode = false;
  const btnFocusMode = document.getElementById('btnFocusMode');
  function setFocusMode(on) {
    focusMode = !!on;
    if (btnFocusMode) btnFocusMode.checked = focusMode;
    try { localStorage.setItem('baturatc_focus', focusMode ? '1' : '0'); } catch (_) { /* yoksay */ }
  }
  try { setFocusMode(localStorage.getItem('baturatc_focus') === '1'); } catch (_) { /* yoksay */ }
  if (btnFocusMode) btnFocusMode.addEventListener('change', () => setFocusMode(btnFocusMode.checked));

  // ---------- TAXIWAY ADLARI ----------
  var showTwyNames = true;
  const btnTwyNames = document.getElementById('btnTwyNames');
  try { showTwyNames = localStorage.getItem('baturatc_twyNames') !== '0'; } catch (_) { /* yoksay */ }
  function syncTwyBtn() { if (btnTwyNames) btnTwyNames.checked = showTwyNames; }
  syncTwyBtn();
  if (btnTwyNames) {
    btnTwyNames.addEventListener('change', () => {
      showTwyNames = btnTwyNames.checked;
      syncTwyBtn();
      try { localStorage.setItem('baturatc_twyNames', showTwyNames ? '1' : '0'); } catch (_) { /* yoksay */ }
    });
  }

  // ---------- PANEL SAYDAMLIĞI ----------
  const inpPanelAlpha = document.getElementById('inpPanelAlpha');
  function applyPanelAlpha(v) {
    v = Math.min(100, Math.max(25, Number(v) || 97));
    document.documentElement.style.setProperty('--panel-a', (v / 100).toFixed(2));
    document.documentElement.classList.toggle('panel-clear', v < 85);
    if (inpPanelAlpha) inpPanelAlpha.value = v;
    return v;
  }
  try {
    const savedA = localStorage.getItem('baturatc_panelAlpha');
    if (savedA) applyPanelAlpha(savedA);
  } catch (_) { /* yoksay */ }
  if (inpPanelAlpha) {
    inpPanelAlpha.addEventListener('input', () => {
      const v = applyPanelAlpha(inpPanelAlpha.value);
      try { localStorage.setItem('baturatc_panelAlpha', String(v)); } catch (_) { /* yoksay */ }
    });
  }

  // ---------- TUŞ ATAMA ----------
  const KEY_ACTIONS = {
    pause: 'Duraklat / devam', speed1: 'Hız 1x', speed2: 'Hız 2x', speed4: 'Hız 4x',
    taxi: 'TAXI', fly: 'FLY', hold: 'HOLD', teleport: 'IŞINLA', kill: 'Uçağı kaldır (KILL)',
    undoStep: 'Geri al (adım adım)', focus: 'Odak modu', twyNames: 'Taxiway adları', acList: 'Uçak listesi'
  };
  const KEY_DEFAULTS = {
    pause: 'Space', speed1: 'Digit1', speed2: 'Digit2', speed4: 'Digit4',
    taxi: 'KeyT', fly: 'KeyF', hold: 'KeyH', teleport: 'KeyG', kill: 'Delete',
    undoStep: 'KeyZ', focus: 'KeyO', twyNames: 'KeyN', acList: 'Tab'
  };
  const KEY_RESERVED = new Set(['Escape', 'Backspace', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight']);
  var keyBinds = Object.assign({}, KEY_DEFAULTS);
  try {
    const sk = JSON.parse(localStorage.getItem('baturatc_keys') || 'null');
    if (sk && typeof sk === 'object') {
      Object.keys(KEY_DEFAULTS).forEach((a) => { if (typeof sk[a] === 'string' && sk[a]) keyBinds[a] = sk[a]; });
    }
  } catch (_) { /* yoksay */ }

  function matchKey(e, action) {
    const b = keyBinds[action];
    if (!b) return false;
    if (e.code === b) return true;
    return /^Digit\d$/.test(b) && e.code === 'Numpad' + b.slice(5);
  }
  function keyLabel(code) {
    if (code === 'Delete') return 'DEL';
    return String(code).replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
  }
  const CMD_KEY_ACTION = { TAXI: 'taxi', FLY: 'fly', HOLD: 'hold', TELEPORT: 'teleport' };
  function refreshCmdKeyLabels() {
    Object.entries(CMD_KEY_ACTION).forEach(([cmd, act]) => {
      const el = document.querySelector('.cmd-btn[data-cmd="' + cmd + '"] .cmd-key');
      if (el) el.textContent = keyLabel(keyBinds[act]);
    });
  }
  function saveKeyBinds() {
    try { localStorage.setItem('baturatc_keys', JSON.stringify(keyBinds)); } catch (_) { /* yoksay */ }
    refreshCmdKeyLabels();
  }

  (function initKeyBindUi() {
    const toggle = document.getElementById('btnKeyBinds');
    const list = document.getElementById('keyBindList');
    if (!toggle || !list) return;
    let capture = null;
    function render() {
      list.innerHTML = '';
      Object.keys(KEY_ACTIONS).forEach((act) => {
        const row = document.createElement('div');
        row.className = 'keybind-row';
        const name = document.createElement('span');
        name.textContent = KEY_ACTIONS[act];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = keyLabel(keyBinds[act]);
        btn.addEventListener('click', () => startCapture(act, btn));
        row.appendChild(name);
        row.appendChild(btn);
        list.appendChild(row);
      });
      const rst = document.createElement('button');
      rst.type = 'button';
      rst.className = 'keybind-reset';
      rst.textContent = 'Varsayılana dön';
      rst.addEventListener('click', () => {
        keyBinds = Object.assign({}, KEY_DEFAULTS);
        saveKeyBinds();
        render();
      });
      list.appendChild(rst);
    }
    function stopCapture() {
      window.removeEventListener('keydown', onCapture, true);
      capture = null;
      render();
    }
    function onCapture(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') { stopCapture(); return; }
      if (KEY_RESERVED.has(e.code) || e.ctrlKey || e.altKey || e.metaKey) return;
      const other = Object.keys(keyBinds).find((a) => a !== capture.action && keyBinds[a] === e.code);
      if (other) {
        showToast('"' + keyLabel(e.code) + '" zaten "' + KEY_ACTIONS[other] + '" için atanmış.', true);
        return;
      }
      keyBinds[capture.action] = e.code;
      saveKeyBinds();
      stopCapture();
    }
    function startCapture(act, btn) {
      if (capture) window.removeEventListener('keydown', onCapture, true);
      render();
      const rows = list.querySelectorAll('.keybind-row button');
      const idx = Object.keys(KEY_ACTIONS).indexOf(act);
      if (rows[idx]) { rows[idx].textContent = 'Tuşa bas…'; rows[idx].classList.add('listening'); }
      capture = { action: act };
      window.addEventListener('keydown', onCapture, true);
    }
    toggle.addEventListener('click', () => {
      list.classList.toggle('hidden');
      if (list.classList.contains('hidden') && capture) stopCapture();
      else render();
    });
    render();
    refreshCmdKeyLabels();
  })();

  window.addEventListener('keydown', (e) => {
    // TAB: uçak listesini aç / kapat
    if (matchKey(e, 'acList') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      const t = e.target;
      const inField = t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable;
      if (!inField || (t.id === 'acListSearch' && e.key === 'Tab')) {
        e.preventDefault();
        document.getElementById('btnToggleAcList').click();
        return;
      }
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
    if (e.key === '?') {
      e.preventDefault();
      helpPanelEl.classList.toggle('hidden');
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && matchKey(e, 'twyNames')) {
      e.preventDefault();
      if (btnTwyNames) btnTwyNames.click();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && matchKey(e, 'focus')) {
      e.preventDefault();
      setFocusMode(!focusMode);
      return;
    }
    if (e.key === 'Escape' && !helpPanelEl.classList.contains('hidden')) {
      helpPanelEl.classList.add('hidden');
      return;
    }
    if (e.key === 'Escape') {
      if (placingPuddleMode || placingConstrMode || pickingSpawnPoint) {
        exitSpecialPickModes();
      } else {
        deselectAircraft();
      }
    } else if (e.key === 'Backspace' && selectedAircraftId && draftRoute.length > 0) {
      e.preventDefault();
      draftRoute.pop();
      syncSelectedAircraftPanel(true);
    } else if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && matchKey(e, 'pause')) {
      // SPACE: simülasyonu duraklat / devam ettir
      e.preventDefault();
      document.getElementById('btnPause').click();
    } else if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && ['speed1', 'speed2', 'speed4'].some((a) => matchKey(e, a))) {
      // 1 / 2 / 4: simülasyon hızı
      e.preventDefault();
      const spdAct = ['speed1', 'speed2', 'speed4'].find((a) => matchKey(e, a));
      const spdBtn = document.querySelector('.spd-btn[data-speed="' + spdAct.slice(5) + '"]');
      if (spdBtn) spdBtn.click();
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyZ') {
      // CTRL+Z: verilen son komutu geri al
      e.preventDefault();
      sendNet({ type: 'UNDO_COMMAND', id: selectedAircraftId || null });
    } else if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && matchKey(e, 'undoStep')) {
      // Z: tek tek geri al (özel mod -> son nokta -> uçak seçimi)
      e.preventDefault();
      if (placingPuddleMode || placingConstrMode || pickingSpawnPoint) {
        exitSpecialPickModes();
      } else if (selectedAircraftId && draftRoute.length > 0) {
        draftRoute.pop();
        syncSelectedAircraftPanel(true);
      } else if (selectedAircraftId) {
        deselectAircraft();
      }
    } else if (!e.ctrlKey && !e.metaKey && !e.altKey && selectedAircraftId) {
      // Komut kısayolları: T = TAXI, F = FLY, H = HOLD
      if (matchKey(e, 'kill')) {
        // DEL: seçili uçağı simülasyondan kaldır (KILL)
        e.preventDefault();
        document.getElementById('btnKillAc').click();
        return;
      }
      const keyCmd = ['TAXI', 'FLY', 'HOLD', 'TELEPORT'].find((c) => matchKey(e, CMD_KEY_ACTION[c]));
      if (keyCmd) {
        const btn = document.querySelector('.cmd-btn[data-cmd="' + keyCmd + '"]');
        if (btn && !btn.disabled && btn.offsetParent !== null) {
          e.preventDefault();
          btn.click();
        }
      }
    }
  });

  function exitSpecialPickModes() {
    pickingSpawnPoint = false;
    placingPuddleMode = false;
    placingConstrMode = false;
    spawnPickBanner.classList.add('hidden');
    document.getElementById('btnPlacePuddleMode').classList.remove('active');
    const bc = document.getElementById('btnPlaceConstrMode');
    if (bc) bc.classList.remove('active');
  }

  // ============================================================================
  // WEATHER, PUDDLES, ATIS & SPAWN AUTO-ICAO / UNIQUE CALLSIGN / 1xxx SQUAWK
  // ============================================================================
  const atisDrawer = document.getElementById('atisDrawer');
  const spawnDrawer = document.getElementById('spawnDrawer');

  const acListDrawer = document.getElementById('acListDrawer');

  const settingsDrawer = document.getElementById('settingsDrawer');
  document.getElementById('btnToggleSettings').addEventListener('click', () => {
    atisDrawer.classList.add('hidden');
    spawnDrawer.classList.add('hidden');
    acListDrawer.classList.add('hidden');
    settingsDrawer.classList.toggle('hidden');
  });
  ['btnToggleAtis', 'btnToggleSpawn', 'btnToggleAcList'].forEach((id) => {
    document.getElementById(id).addEventListener('click', () => settingsDrawer.classList.add('hidden'));
  });

  document.getElementById('btnToggleAtis').addEventListener('click', () => {
    spawnDrawer.classList.add('hidden');
    acListDrawer.classList.add('hidden');
    atisDrawer.classList.toggle('hidden');
  });

  document.getElementById('btnToggleAcList').addEventListener('click', () => {
    atisDrawer.classList.add('hidden');
    spawnDrawer.classList.add('hidden');
    acListDrawer.classList.toggle('hidden');
    if (!acListDrawer.classList.contains('hidden')) renderAcList();
  });

  // ---------- UÇAK / ARAÇ LİSTESİ ----------
  const acListBody = document.getElementById('acListBody');
  const acListSearch = document.getElementById('acListSearch');
  const acListCount = document.getElementById('acListCount');

  // Uçuşun yönü: önce strip kategorisi, yoksa kalkış/varış havalimanından
  function acFlightDir(ac) {
    if (ac.stripCategory === 'DEP') return 'DEP';
    if (ac.stripCategory === 'ARR') return 'ARR';
    const o = String(ac.origin || 'LTAC').toUpperCase();
    const d = String(ac.dest || 'LTAC').toUpperCase();
    if (o === 'LTAC' && d !== 'LTAC') return 'DEP';
    if (d === 'LTAC' && o !== 'LTAC') return 'ARR';
    return '';
  }
  const AC_DIR_ICON = {
    DEP: { ch: '▲', cls: 'dep', tip: 'Kalkış uçuşu' },
    ARR: { ch: '▼', cls: 'arr', tip: 'Varış (iniş) uçuşu' }
  };

  // Meydan kodu -> şehir (liste satırlarında "LTCD-erzincan" biçiminde gösterilir)
  const ICAO_CITY = {
    LTAC: 'Ankara', LTAB: 'Ankara', LTAD: 'Ankara', LTAE: 'Ankara', LTAF: 'Adana', LTAG: 'İncirlik', LTAH: 'Afyon', LTAI: 'Antalya',
    LTAJ: 'Gaziantep', LTAL: 'Kastamonu', LTAN: 'Konya', LTAP: 'Amasya', LTAR: 'Sivas', LTAS: 'Zonguldak', LTAT: 'Malatya',
    LTAU: 'Kayseri', LTAV: 'Çorum', LTAW: 'Tokat', LTAY: 'Denizli', LTAZ: 'Nevşehir', LTBF: 'Balıkesir', LTBG: 'Bandırma',
    LTBH: 'Çanakkale', LTBI: 'Eskişehir', LTBJ: 'İzmir', LTBL: 'İzmir', LTBO: 'Uşak', LTBQ: 'Kocaeli', LTBR: 'Bursa', LTBS: 'Dalaman',
    LTBU: 'Tekirdağ', LTBV: 'Bodrum', LTBX: 'İstanbul', LTBY: 'Eskişehir', LTBZ: 'Kütahya', LTCA: 'Elazığ', LTCB: 'Ordu-Giresun',
    LTCC: 'Diyarbakır', LTCD: 'Erzincan', LTCE: 'Erzurum', LTCF: 'Kars', LTCG: 'Trabzon', LTCH: 'Iğdır', LTCI: 'Van', LTCJ: 'Batman',
    LTCK: 'Muş', LTCL: 'Siirt', LTCM: 'Sinop', LTCN: 'Kahramanmaraş', LTCO: 'Ağrı', LTCP: 'Adıyaman', LTCR: 'Mardin', LTCS: 'Şanlıurfa',
    LTCU: 'Bingöl', LTCV: 'Şırnak', LTCW: 'Hakkari', LTDA: 'Hatay', LTDB: 'Çukurova', LTFC: 'Isparta', LTFD: 'Edremit', LTFE: 'Milas-Bodrum',
    LTFG: 'Gazipaşa-Alanya', LTFH: 'Samsun', LTFJ: 'İstanbul', LTFK: 'Gökçeada', LTFM: 'İstanbul', LTFO: 'Rize-Artvin'
  };
  function icaoCityParts(code) {
    const c = String(code || '').trim().toUpperCase();
    const city = ICAO_CITY[c];
    return { code: c, city: city ? city.toLocaleLowerCase('tr-TR') : '' };
  }
  function icaoWithCity(code) {
    const p = icaoCityParts(code);
    return p.city ? `${p.code}-${p.city}` : p.code;
  }

  // Tablo sütunları: meydan kodu | şehir | stand (araçlarda yalnızca Follow Me pistteyse pist adı)
  function acRowInfo(ac, dir) {
    if (SIM.isGroundVehicleUnit(ac.unitType)) {
      if (ac.unitType !== 'FOLLOW_ME') return { code: '', city: '', sn: '', span: '' };
      for (const rwy of AIRPORT.RUNWAYS) {
        const half = rwy.width / 2 + 6;
        if (Math.abs(ac.y - rwy.y) <= half && ac.x >= rwy.xStart && ac.x <= rwy.xEnd) return { code: '', city: '', sn: '', span: `PİST ${rwy.id}` };
      }
      return { code: '', city: '', sn: '', span: '' };
    }
    const o = String(ac.origin || '').toUpperCase();
    const d = String(ac.dest || '').toUpperCase();
    let other = d;
    if (dir === 'ARR') other = o;
    else if (dir !== 'DEP') other = (o && o !== 'LTAC') ? o : d;
    const p = icaoCityParts(other);
    return { code: p.code, city: p.city, sn: (ac.gate && ac.gate !== '-') ? `SN : ${ac.gate}` : '', span: '' };
  }

  function acGroupKey(ac) {
    if (SIM.isGroundVehicleUnit(ac.unitType)) return 'veh';
    return ac.z > 2.5 ? 'air' : 'ground';
  }

  const AC_GROUPS = [
    { key: 'air', title: 'HAVADA' },
    { key: 'ground', title: 'YERDE' },
    { key: 'veh', title: 'FOLLOW ME & ARAÇ' }
  ];
  const acGroupEls = {};
  const acGroupCollapsed = {};
  AC_GROUPS.forEach((g) => {
    const wrap = document.createElement('div');
    wrap.className = 'ac-grp';
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'ac-grp-head';
    const body = document.createElement('div');
    body.className = 'ac-grp-body';
    head.addEventListener('click', () => { acGroupCollapsed[g.key] = !acGroupCollapsed[g.key]; renderAcList(); });
    wrap.append(head, body);
    acListBody.appendChild(wrap);
    acGroupEls[g.key] = { wrap, head, body };
  });
  const acListEmpty = document.createElement('div');
  acListEmpty.className = 'ac-list-empty';
  acListEmpty.style.display = 'none';
  acListBody.appendChild(acListEmpty);

  const acListRows = new Map(); // id -> { row, dir, cs, type, state }

  function getAcListRow(id) {
    let e = acListRows.get(id);
    if (e) return e;
    const row = document.createElement('button');
    row.type = 'button';
    const dir = document.createElement('span');
    dir.className = 'ac-row-dir';
    const cs = document.createElement('span');
    cs.className = 'ac-row-cs';
    const type = document.createElement('span');
    type.className = 'ac-row-type';
    const code = document.createElement('span');
    code.className = 'ac-row-code';
    const city = document.createElement('span');
    city.className = 'ac-row-city';
    const sn = document.createElement('span');
    sn.className = 'ac-row-sn';
    const span = document.createElement('span');
    span.className = 'ac-row-span';
    row.append(dir, cs, type, code, city, sn, span);
    row.addEventListener('click', () => {
      const cur = renderAcMap.get(id);
      if (!cur) return;
      selectAircraft(id);
      camera.x = cur.x;
      camera.y = cur.y;
    });
    e = { row, dir, cs, type, code, city, sn, span };
    acListRows.set(id, e);
    return e;
  }

  function setText(el, txt) { if (el.textContent !== txt) el.textContent = txt; }

  // Satırları yerinde günceller (dokunuş sırasında DOM yenilenip tıklama kaçmasın diye)
  function renderAcList() {
    if (acListDrawer.classList.contains('hidden')) return;
    const q = acListSearch.value.trim().toUpperCase();
    const list = Array.from(renderAcMap.values())
      .filter((ac) => !q || String(ac.callsign || '').toUpperCase().includes(q))
      .sort((a, b) => cmpEta(a, b) || String(a.callsign || '').localeCompare(String(b.callsign || '')));

    const buckets = { air: [], ground: [], veh: [] };
    list.forEach((ac) => buckets[acGroupKey(ac)].push(ac));

    const keep = new Set();
    AC_GROUPS.forEach((g) => {
      const els = acGroupEls[g.key];
      const items = buckets[g.key];
      const collapsed = !!acGroupCollapsed[g.key];
      els.wrap.style.display = items.length ? '' : 'none';
      setText(els.head, `${collapsed ? '▸' : '▾'} ${g.title} (${items.length})`);
      els.body.style.display = collapsed ? 'none' : '';
      items.forEach((ac, i) => {
        keep.add(ac.id);
        const e = getAcListRow(ac.id);
        const isVeh = g.key === 'veh';
        const dir = isVeh ? null : AC_DIR_ICON[acFlightDir(ac)];
        e.row.className = 'ac-row' + (ac.id === selectedAircraftId ? ' selected' : '');
        e.row.title = isVeh
          ? `${ac.callsign || ''} • ${ac.unitType || 'Araç'}`
          : `${ac.callsign || ''} • ${ac.aircraftType || '-'} • ${icaoWithCity(ac.origin)} ➔ ${icaoWithCity(ac.dest)} • Gate ${ac.gate || '-'} • ${Math.round(ac.speedKt || 0)} kt${dir ? ' • ' + dir.tip : ''}`;
        e.dir.title = dir ? dir.tip : '';
        e.dir.className = 'ac-row-dir' + (dir ? ' ' + dir.cls : '');
        setText(e.dir, isVeh ? '🚜' : (dir ? dir.ch : '·'));
        setText(e.cs, ac.callsign || '—');
        setText(e.type, isVeh ? '' : (ac.aircraftType || ''));
        const inf = acRowInfo(ac, isVeh ? '' : acFlightDir(ac));
        setText(e.code, inf.code);
        setText(e.city, inf.city);
        setText(e.sn, inf.sn);
        setText(e.span, inf.span);
        e.row.classList.toggle('has-span', !!inf.span);
        if (els.body.children[i] !== e.row) els.body.insertBefore(e.row, els.body.children[i] || null);
      });
    });
    acListRows.forEach((e, id) => {
      if (!keep.has(id)) { e.row.remove(); if (!renderAcMap.has(id)) acListRows.delete(id); }
    });
    if (!list.length) {
      acListEmpty.textContent = q ? 'Eşleşen çağrı işareti yok.' : 'Şu an trafik yok.';
      acListEmpty.style.display = '';
    } else {
      acListEmpty.style.display = 'none';
    }
  }
  acListSearch.addEventListener('input', renderAcList);
  setInterval(() => {
    acListCount.textContent = String(renderAcMap.size);
    renderAcList();
  }, 700);

  document.getElementById('btnToggleSpawn').addEventListener('click', () => {
    atisDrawer.classList.add('hidden');
    acListDrawer.classList.add('hidden');
    spawnDrawer.classList.toggle('hidden');
    if (!spawnDrawer.classList.contains('hidden')) {
      refreshSpawnAutoFields();
    }
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.close).classList.add('hidden'));
  });

  document.querySelectorAll('.wx-btn[data-wx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wx = btn.dataset.wx;
      sendNet({ type: 'SET_WEATHER', precip: wx });
      showToast(wx === 'RAIN' ? '🌧 Yağmur başlatıldı.' : wx === 'SNOW' ? '❄ Kar yağışı başlatıldı.' : '☀ Yağış durduruldu.');
    });
  });

  document.getElementById('btnToggleWetGround').addEventListener('click', () => {
    const nextWet = !(serverState.weather && serverState.weather.wetGround);
    sendNet({ type: 'SET_WEATHER', wetGround: nextWet });
    showToast(nextWet ? '💧 Zemin ISLAK yapıldı (3D Kulede fiziksel ıslaklık aktif).' : '☀ Zemin KURU yapıldı.');
  });

  document.getElementById('btnToggleReflections').addEventListener('click', () => {
    const curRefl = serverState.weather && typeof serverState.weather.reflectionsOn === 'boolean' ? serverState.weather.reflectionsOn : true;
    const nextRefl = !curRefl;
    sendNet({ type: 'SET_WEATHER', reflectionsOn: nextRefl });
    showToast(nextRefl ? '✨ Islak zemin yansımaları AÇILDI.' : '🚫 Islak zemin yansımaları KAPATILDI.');
  });

  document.getElementById('btnPlaceConstrMode').addEventListener('click', function () {
    placingConstrMode = !placingConstrMode;
    placingPuddleMode = false;
    pickingSpawnPoint = false;
    document.getElementById('btnPlacePuddleMode').classList.remove('active');
    this.classList.toggle('active', placingConstrMode);
    if (placingConstrMode) {
      atisDrawer.classList.add('hidden');
      pickBannerText.textContent = '🚧 İnşaat Sahası Modu: Kapatmak istediğiniz pist, taksiyolu veya aprona tıklayın';
      spawnPickBanner.classList.remove('hidden');
    } else {
      spawnPickBanner.classList.add('hidden');
    }
  });

  var showIlsLines = true;
  var showRangeRings = true;
  try { showIlsLines = localStorage.getItem('baturatc_ils') !== '0'; } catch (_) { /* yoksay */ }
  try { showRangeRings = localStorage.getItem('baturatc_rings') !== '0'; } catch (_) { /* yoksay */ }
  (function initIlsRings() {
    const bind = (id, get, set, key) => {
      const chk = document.getElementById(id);
      if (!chk) return;
      chk.checked = get();
      chk.addEventListener('change', () => {
        set(chk.checked);
        try { localStorage.setItem(key, chk.checked ? '1' : '0'); } catch (_) { /* yoksay */ }
      });
    };
    bind('chkIlsLines', () => showIlsLines, (v) => { showIlsLines = v; }, 'baturatc_ils');
    bind('chkRangeRings', () => showRangeRings, (v) => { showRangeRings = v; }, 'baturatc_rings');
  })();

  if (chkAutoTaxiStop) {
    chkAutoTaxiStop.checked = autoStopWanted;
    chkAutoTaxiStop.addEventListener('change', () => {
      autoStopWanted = chkAutoTaxiStop.checked;
      try { localStorage.setItem('baturatc_autoStop', autoStopWanted ? '1' : '0'); } catch (_) { /* yoksay */ }
      sendNet({ type: 'SIM_CONTROL', autoTaxiYield: autoStopWanted });
    });
  }

  let gridBgOn = true;
  try { gridBgOn = localStorage.getItem('baturatc_gridBg') !== '0'; } catch (_) { /* yoksay */ }
  (function initGridBg() {
    const chk = document.getElementById('chkGridBg');
    if (!chk) return;
    chk.checked = gridBgOn;
    chk.addEventListener('change', () => {
      gridBgOn = chk.checked;
      try { localStorage.setItem('baturatc_gridBg', gridBgOn ? '1' : '0'); } catch (_) { /* yoksay */ }
    });
  })();

  (function initHide03L21R() {
    const chk = document.getElementById('chkHide03L21R');
    if (!chk) return;
    chk.checked = hide03L21R;
    chk.addEventListener('change', () => {
      hide03L21R = chk.checked;
      try { localStorage.setItem('baturatc_hide03L21R', hide03L21R ? '1' : '0'); } catch (_) { /* yoksay */ }
    });
  })();

  document.getElementById('btnUndoConstr').addEventListener('click', () => {
    sendNet({ type: 'REMOVE_LAST_CONSTRUCTION_ZONE' });
    showToast('Son inşaat sahası kaldırıldı.');
  });

  document.getElementById('btnClearConstr').addEventListener('click', () => {
    sendNet({ type: 'CLEAR_CONSTRUCTION_ZONES' });
    showToast('Tüm inşaat sahaları temizlendi.');
  });

  document.getElementById('btnPlacePuddleMode').addEventListener('click', function () {
    placingPuddleMode = !placingPuddleMode;
    placingConstrMode = false;
    pickingSpawnPoint = false;
    document.getElementById('btnPlaceConstrMode').classList.remove('active');
    this.classList.toggle('active', placingPuddleMode);
    if (placingPuddleMode) {
      atisDrawer.classList.add('hidden');
      pickBannerText.textContent = '💧 Su Birikintisi Ekleme Aktif: Pist/taksi yolunda istediğiniz yerlere tıklayın';
      spawnPickBanner.classList.remove('hidden');
    } else {
      spawnPickBanner.classList.add('hidden');
    }
  });

  document.getElementById('btnUndoPuddle').addEventListener('click', () => {
    sendNet({ type: 'REMOVE_LAST_PUDDLE' });
    showToast('Son eklenen su birikintisi silindi.');
  });

  document.getElementById('btnClearPuddles').addEventListener('click', () => {
    sendNet({ type: 'CLEAR_PUDDLES' });
    showToast('Tüm su birikintileri temizlendi.');
  });

  document.getElementById('btnCancelPick').addEventListener('click', exitSpecialPickModes);


  function publishAtisFromInputs() {
    sendNet({
      type: 'UPDATE_ATIS',
      data: {
        windDir: Number(document.getElementById('atisWindDir').value),
        windSpeed: Number(document.getElementById('atisWindSpeed').value),
        windVariable: !!document.getElementById('atisWindVariable').checked,
        windVarSpan: Number(document.getElementById('atisWindVarSpan').value) || 15,
        windGustOn: !!document.getElementById('atisWindGustOn').checked,
        windGustSpeed: Number(document.getElementById('atisWindGustSpeed').value) || 22,
        infoCode: document.getElementById('atisInfoCode').value,
        temp: Number(document.getElementById('atisTemp').value),
        dewPoint: Number(document.getElementById('atisDew').value),
        qnh: Number(document.getElementById('atisQnh').value),
        visibility: Number(document.getElementById('atisVis').value)
      }
    });
  }

  document.getElementById('btnApplyAtis').addEventListener('click', () => {
    publishAtisFromInputs();
    showToast('ATIS & Rüzgar verileri güncellendi.');
  });

  ['atisWindDir', 'atisWindSpeed', 'atisWindVariable', 'atisWindVarSpan', 'atisWindGustOn', 'atisWindGustSpeed', 'atisTemp', 'atisDew', 'atisQnh', 'atisVis', 'atisInfoCode'].forEach((id) => {
    document.getElementById(id).addEventListener('change', publishAtisFromInputs);
  });

  const adminWindCanvas = document.getElementById('adminWindCanvas');
  const awCtx = adminWindCanvas.getContext('2d');
  let adminAnimWindDir = 30;
  let adminAnimWindSpd = 12;

  function drawAdminWindRose(dirDeg, speedKt, opts = {}) {
    const w = adminWindCanvas.width;
    const h = adminWindCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = 47;
    const baseDir = opts.baseDir ?? dirDeg;
    const varSpan = opts.varSpan ?? 15;
    const isVrb = !!opts.isVrb;
    const isGust = !!opts.isGust;
    const gustMax = opts.gustMax || 0;

    awCtx.clearRect(0, 0, w, h);

    awCtx.beginPath();
    awCtx.arc(cx, cy, r, 0, Math.PI * 2);
    awCtx.fillStyle = '#07111a';
    awCtx.fill();
    awCtx.lineWidth = 1.5;
    awCtx.strokeStyle = '#38bdf8';
    awCtx.stroke();

    // Shaded directional variability arc (±15° or VRB sector)
    const spanDeg = isVrb ? Math.max(40, varSpan) : varSpan;
    const aMin = ((baseDir - spanDeg - 90) * Math.PI) / 180;
    const aMax = ((baseDir + spanDeg - 90) * Math.PI) / 180;
    awCtx.beginPath();
    awCtx.moveTo(cx, cy);
    awCtx.arc(cx, cy, r - 2, aMin, aMax);
    awCtx.closePath();
    awCtx.fillStyle = isVrb ? 'rgba(250, 204, 21, 0.16)' : 'rgba(34, 197, 94, 0.14)';
    awCtx.fill();
    awCtx.beginPath();
    awCtx.arc(cx, cy, r - 2, aMin, aMax);
    awCtx.strokeStyle = isVrb ? 'rgba(250, 204, 21, 0.7)' : 'rgba(74, 222, 128, 0.55)';
    awCtx.lineWidth = 2;
    awCtx.stroke();

    awCtx.fillStyle = '#94a3b8';
    awCtx.font = 'bold 9px Consolas, monospace';
    awCtx.textAlign = 'center';
    awCtx.textBaseline = 'middle';
    awCtx.fillText('360', cx, cy - r - 8);
    awCtx.fillText('090', cx + r + 10, cy);
    awCtx.fillText('180', cx, cy + r + 9);
    awCtx.fillText('270', cx - r - 10, cy);

    const rad = ((dirDeg - 90) * Math.PI) / 180;
    const ax = cx + Math.cos(rad) * (r - 5);
    const ay = cy + Math.sin(rad) * (r - 5);

    awCtx.beginPath();
    awCtx.moveTo(cx + Math.cos(rad) * 18, cy + Math.sin(rad) * 18);
    awCtx.lineTo(ax, ay);
    awCtx.strokeStyle = isGust ? '#fbbf24' : '#22c55e';
    awCtx.lineWidth = 2.6;
    awCtx.stroke();

    const headLen = 8;
    awCtx.beginPath();
    awCtx.moveTo(ax, ay);
    awCtx.lineTo(ax - headLen * Math.cos(rad - 0.45), ay - headLen * Math.sin(rad - 0.45));
    awCtx.lineTo(ax - headLen * Math.cos(rad + 0.45), ay - headLen * Math.sin(rad + 0.45));
    awCtx.closePath();
    awCtx.fillStyle = isGust ? '#fbbf24' : '#22c55e';
    awCtx.fill();

    awCtx.beginPath();
    awCtx.arc(cx, cy, 18, 0, Math.PI * 2);
    awCtx.fillStyle = '#0f2233';
    awCtx.fill();
    awCtx.strokeStyle = isVrb ? '#facc15' : '#476b87';
    awCtx.lineWidth = 1.2;
    awCtx.stroke();

    awCtx.fillStyle = '#f8fafc';
    awCtx.font = 'bold 10.5px Consolas, monospace';
    awCtx.fillText(`${Math.round(speedKt)}`, cx, cy - 4);
    awCtx.font = 'bold 7.5px Consolas, monospace';
    awCtx.fillStyle = isGust ? '#fde047' : '#7dd3fc';
    awCtx.fillText(isGust ? `G${gustMax}` : isVrb ? 'VRB' : 'KT', cx, cy + 6.5);
  }

  adminWindCanvas.addEventListener('click', (e) => {
    const rect = adminWindCanvas.getBoundingClientRect();
    const dx = e.clientX - rect.left - adminWindCanvas.width / 2;
    const dy = e.clientY - rect.top - adminWindCanvas.height / 2;
    let deg = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360);
    if (deg === 0) deg = 360;
    document.getElementById('atisWindDir').value = deg;
    drawAdminWindRose(deg, Number(document.getElementById('atisWindSpeed').value));
    publishAtisFromInputs();
  });

  // Populate Spawn Waypoint Dropdown
  (function populateSpawnOptions() {
    const groups = [
      { label: '10 Mil & 5 Mil Düz Yaklaşma Noktaları (Hava)', filter: (w) => w.category === 'outer_nm' },
      { label: 'Son Yaklaşma & 2.5 NM Kapıları (Hava)', filter: (w) => w.category === 'final' || w.category === 'ifr' },
      { label: 'Batı (Üst) Downwind Paterni (Hava)', filter: (w) => w.id.startsWith('NDW_') || w.id.startsWith('NP_') },
      { label: 'Doğu (Alt) Downwind Paterni (Hava)', filter: (w) => w.id.startsWith('SDW_') || w.id.startsWith('SP_') },
      { label: 'Apron Park Pozisyonları (101–120, 201–207, 1A–6, 7–14, 345, 22–15)', filter: (w) => w.category === 'stand' },
      { label: 'Pushback Noktaları (PB)', filter: (w) => w.category === 'pushback' },
      { label: 'Pist Eşikleri & Pist İçi (Yer)', filter: (w) => w.category === 'runway' },
      { label: 'Taksi Yolları (Yer)', filter: (w) => w.category === 'taxi' }
    ];
    groups.forEach((g) => {
      const og = document.createElement('optgroup');
      og.label = g.label;
      AIRPORT.WAYPOINTS.filter((w) => !w.isSubNode && g.filter(w)).forEach((wp) => {
        const opt = document.createElement('option');
        opt.value = wp.id;
        opt.textContent = `${wp.label} (${wp.type === 'air' ? `${wp.altFt} FT` : 'YER'})`;
        og.appendChild(opt);
      });
      spSelect.appendChild(og);
    });
    spSelect.value = 'S106';
  })();

  let selectedSpawnMode = 'IFR';

  function generateClientUniqueCallsign(mode) {
    if (!SIM.isGroundVehicleUnit(mode)) {
      const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const used = new Set([...renderAcMap.values()].map((a) => a.callsign));
      let c;
      do { c = 'TC' + [0, 1, 2].map(() => AZ[Math.floor(Math.random() * 26)]).join(''); } while (used.has(c));
      return c;
    }
    const taken = new Set();
    for (const a of renderAcMap.values()) taken.add(a.callsign);

    if (SIM.isGroundVehicleUnit(mode)) {
      const pfx = { FOLLOW_ME: 'FLW', FIRE_TRUCK: 'ITF', AMBULANCE: 'AMB', PUSHBACK: 'PSH', PERSON: 'PRS', TRUCK: 'TIR' }[mode] || 'GND';
      for (let i = 1; i < 200; i++) {
        const c = `${pfx}-${String(i).padStart(2, '0')}`;
        if (!taken.has(c)) return c;
      }
    }
    if (mode === 'VFR' || mode === 'HELI') {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
      for (let i = 0; i < 300; i++) {
        const c = `TC-${chars[Math.floor(Math.random() * chars.length)]}${chars[Math.floor(Math.random() * chars.length)]}${chars[Math.floor(Math.random() * chars.length)]}`;
        if (!taken.has(c)) return c;
      }
    }
    const airlines = ['THY', 'PGT', 'AJT', 'SXS'];
    for (let i = 0; i < 300; i++) {
      const al = airlines[Math.floor(Math.random() * airlines.length)];
      const num = 105 + Math.floor(Math.random() * 880);
      const c = `${al}${num}`;
      if (!taken.has(c)) return c;
    }
    return `THY${Math.floor(1000 + Math.random() * 8000)}`;
  }

  function generateClientUniqueSquawk(mode) {
    if (SIM.isGroundVehicleUnit(mode)) return '0000';
    const taken = new Set();
    for (const a of renderAcMap.values()) taken.add(a.squawk);

    if (mode === 'VFR' || mode === 'HELI') {
      // 4 digits starting with '1' (1001..1777 octal)
      for (let i = 0; i < 200; i++) {
        const sq = `1${Math.floor(Math.random() * 8)}${Math.floor(Math.random() * 8)}${1 + Math.floor(Math.random() * 7)}`;
        if (!taken.has(sq)) return sq;
      }
      return '1245';
    }
    for (let i = 0; i < 200; i++) {
      const sq = `${2 + Math.floor(Math.random() * 4)}${Math.floor(Math.random() * 8)}${Math.floor(Math.random() * 8)}${1 + Math.floor(Math.random() * 7)}`;
      if (!taken.has(sq)) return sq;
    }
    return '4321';
  }

  function refreshSpawnAutoFields() {
    const isVeh = SIM.isGroundVehicleUnit(selectedSpawnMode);
    document.getElementById('lblSpAcTypeWrap').classList.toggle('hidden', isVeh);
    const spLivWrap = document.getElementById('lblSpLiveryWrap');
    if (spLivWrap) spLivWrap.classList.toggle('hidden', isVeh);
    document.getElementById('lblInitialAirWrap').classList.toggle('hidden', isVeh);
    const depWrap = document.getElementById('lblSpDepRwyWrap');
    if (depWrap) depWrap.classList.toggle('hidden', isVeh);

    let wp = AIRPORT.WAYPOINT_MAP[spSelect.value];
    if (isVeh && (!wp || wp.type === 'air')) {
      spSelect.value = 'A_V';
      wp = AIRPORT.WAYPOINT_MAP['A_V'];
    }
    document.getElementById('btnPickSpawnOnMap').textContent = `📍 Haritadan Seç: ${wp ? wp.label : '-'}`;

    document.getElementById('spCallsign').value = generateClientUniqueCallsign(selectedSpawnMode);
    document.getElementById('spSquawk').value = generateClientUniqueSquawk(selectedSpawnMode);

    if (isVeh) {
      document.getElementById('spOrigin').value = 'LTAC';
      document.getElementById('spDest').value = 'LTAC';
      document.getElementById('spGate').value = '-';
      document.getElementById('spLevel').value = 'GND';
      document.getElementById('spAirway').value = 'GND';
      document.getElementById('spStar').value = UNIT_LABELS[selectedSpawnMode] || 'YER ARACI';
      return;
    }

    // Pick geographic Origin & Destination ICAO + Gate automatically based on waypoint!
    const usedIcaoUi = new Set();
    for (const other of renderAcMap.values()) { usedIcaoUi.add(other.origin); usedIcaoUi.add(other.dest); }
    usedIcaoUi.delete('LTAC');
    const route = AIRPORT.pickAutoRouteForWaypoint(wp, Math.random(), usedIcaoUi);
    document.getElementById('spOrigin').value = route.origin;
    document.getElementById('spDest').value = route.dest;
    document.getElementById('spGate').value = route.gate;

    const isAir = wp && wp.type === 'air';
    // Departure Level Rule: East of Esenboğa (LTAC) -> Odd+500 (5500, 7500, 9500 FT); West -> Even+500 (6500, 8500, 10500 FT)
    const depLevel = AIRPORT.pickDepartureLevelForDest
      ? AIRPORT.pickDepartureLevelForDest(route.dest, Math.random())
      : route.depLevel || '6500 FT';

    if (selectedSpawnMode === 'HELI') {
      document.getElementById('spAirway').value = 'VFR';
      document.getElementById('spLevel').value = isAir ? `${wp.altFt} FT` : '30m HOVER';
      document.getElementById('spStar').value = 'HELI LOCAL';
    } else if (selectedSpawnMode === 'VFR') {
      document.getElementById('spAirway').value = 'VFR';
      document.getElementById('spLevel').value = isAir ? `${wp.altFt} FT` : depLevel;
      document.getElementById('spStar').value = isAir ? 'VFR ARR' : 'VFR DEP';
    } else {
      document.getElementById('spAirway').value = isAir ? 'UW73' : 'UN131';
      document.getElementById('spLevel').value = isAir ? `${wp.altFt} FT` : depLevel;
      const curDepRwy = spDepRwy ? spDepRwy.value : '03R';
      document.getElementById('spStar').value = isAir ? 'ESB1A' : `SID-${curDepRwy}`;
    }
  }

  if (spDepRwy) {
    spDepRwy.addEventListener('change', () => {
      const starInp = document.getElementById('spStar');
      if (starInp && /^SID-(03L|03R|21L|21R)$/i.test(starInp.value.trim())) {
        starInp.value = `SID-${spDepRwy.value}`;
      }
    });
  }

  spSelect.addEventListener('change', refreshSpawnAutoFields);

  // Live re-assign East (5500/7500/9500) vs West (6500/8500/10500) level if user changes Destination ICAO on departure!
  document.getElementById('spDest').addEventListener('change', () => {
    const isVeh = SIM.isGroundVehicleUnit(selectedSpawnMode);
    const wp = AIRPORT.WAYPOINT_MAP[spSelect.value];
    if (!isVeh && (!wp || wp.type === 'ground') && AIRPORT.pickDepartureLevelForDest) {
      const destCode = document.getElementById('spDest').value.trim().toUpperCase();
      if (destCode && destCode !== 'LTAC') {
        document.getElementById('spLevel').value = AIRPORT.pickDepartureLevelForDest(destCode, Math.random());
      }
    }
  });

  document.querySelectorAll('.preset-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      selectedSpawnMode = tab.dataset.utype;
      document.querySelectorAll('.preset-tab').forEach((t) => t.classList.toggle('active', t === tab));
      if (selectedSpawnMode === 'HELI') {
        if (!['EC35', 'A109', 'B412'].includes(spAcType.value)) spAcType.value = 'EC35';
      } else if (selectedSpawnMode === 'VFR' && ['B738', 'A320', 'A333', 'EC35', 'A109', 'B412'].includes(spAcType.value)) {
        spAcType.value = 'GLF4';
      } else if (selectedSpawnMode === 'IFR' && !['B738', 'A320', 'A333', 'DH8D', 'GLF5'].includes(spAcType.value)) {
        spAcType.value = 'B738';
      }
      if (selectedSpawnMode === 'FOLLOW_ME') spSelect.value = 'FM_BASE';
      refreshSpawnAutoFields();
    });
  });

  document.getElementById('btnPickSpawnOnMap').addEventListener('click', () => {
    placingPuddleMode = false;
    pickingSpawnPoint = true;
    spawnDrawer.classList.add('hidden');
    pickBannerText.textContent = '🎯 Unsurun doğacağı noktaya tıklayın (Geliş/Gidiş ICAO otomatik atanır)';
    spawnPickBanner.classList.remove('hidden');
  });

  document.getElementById('btnCreateTraffic').addEventListener('click', () => {
    const isVeh = SIM.isGroundVehicleUnit(selectedSpawnMode);
    sendNet({
      type: 'SPAWN_AIRCRAFT',
      config: {
        unitType: isVeh ? selectedSpawnMode : 'AIRCRAFT',
        aircraftType: spAcType.value,
        livery: spLivery ? spLivery.value : 'AUTO',
        rules: (selectedSpawnMode === 'VFR' || selectedSpawnMode === 'HELI') ? 'VFR' : 'IFR',
        callsign: document.getElementById('spCallsign').value,
        squawk: document.getElementById('spSquawk').value,
        origin: document.getElementById('spOrigin').value,
        dest: document.getElementById('spDest').value,
        gate: document.getElementById('spGate').value,
        airway: document.getElementById('spAirway').value,
        assignedLevel: document.getElementById('spLevel').value,
        star: document.getElementById('spStar').value,
        departureRunway: spDepRwy ? spDepRwy.value : '03R',
        waypointId: spSelect.value,
        initialAirAction: document.getElementById('spInitialAirAction').value
      }
    });
  });

  document.getElementById('btnPause').addEventListener('click', () => {
    sendNet({ type: 'SIM_CONTROL', simPaused: !serverState.simPaused });
  });
  document.querySelectorAll('.spd-btn[data-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      sendNet({ type: 'SIM_CONTROL', simPaused: false, simSpeed: Number(btn.dataset.speed) });
    });
  });
  document.getElementById('btnResetScenario').addEventListener('click', () => {
    deselectAircraft();
    etaLocal.clear();
    etaPlanned.clear();
    sendNet({ type: 'SIM_CONTROL', action: 'RESET_SCENARIO' });
    showToast('Varsayılan senaryo yüklendi.');
  });
  document.getElementById('btnQuickDefault').addEventListener('click', () => {
    if (window.confirm('Simülasyon varsayılan senaryoya döndürülsün mü? Mevcut trafik silinecek.')) {
      document.getElementById('btnResetScenario').click();
    }
  });
  document.getElementById('btnClearAllTraffic').addEventListener('click', () => {
    deselectAircraft();
    etaLocal.clear();
    etaPlanned.clear();
    sendNet({ type: 'SIM_CONTROL', action: 'CLEAR_ALL' });
    showToast('Sahadaki tüm unsurlar temizlendi.');
  });

  // ============================================================================
  // RADAR RENDERER
  // ============================================================================
  function drawPolygonWorld(pts, fillStyle, strokeStyle, lineWidth = 1) {
    if (!pts || pts.length < 3) return;
    ctx.beginPath();
    pts.forEach(([wx, wy], i) => {
      const p = worldToScreen(wx, wy);
      if (i === 0) ctx.moveTo(p.sx, p.sy);
      else ctx.lineTo(p.sx, p.sy);
    });
    ctx.closePath();
    if (fillStyle) {
      ctx.fillStyle = fillStyle;
      ctx.fill();
    }
    if (strokeStyle) {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function renderRadar(nowMs) {
    const W = cssW;
    const H = cssH;
    ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);

    // Kareli defter zemini (haritayla birlikte kayar; kapatılabilir)
    if (gridBgOn) {
      let stepPx = 0.25 * AIRPORT.NM_TO_M * camera.scale;
      while (stepPx < 16) stepPx *= 2;
      const org = worldToScreen(0, 0);
      const x0 = ((org.sx % stepPx) + stepPx) % stepPx;
      const y0 = ((org.sy % stepPx) + stepPx) % stepPx;
      ctx.save();
      ctx.beginPath();
      for (let gx = x0; gx <= W; gx += stepPx) { ctx.moveTo(Math.round(gx) + 0.5, 0); ctx.lineTo(Math.round(gx) + 0.5, H); }
      for (let gy = y0; gy <= H; gy += stepPx) { ctx.moveTo(0, Math.round(gy) + 0.5); ctx.lineTo(W, Math.round(gy) + 0.5); }
      ctx.strokeStyle = 'rgba(96, 150, 200, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    const datum = worldToScreen(0, -105);
    ctx.save();
    if (showRangeRings) [1, 2, 5, 10].forEach((nm) => {
      const rPx = nm * AIRPORT.NM_TO_M * camera.scale;
      if (rPx < 25) return;
      ctx.beginPath();
      ctx.arc(datum.sx, datum.sy, rPx, 0, Math.PI * 2);
      ctx.strokeStyle = nm >= 5 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(42, 74, 98, 0.24)';
      ctx.lineWidth = nm >= 5 ? 1.3 : 1;
      ctx.stroke();
      ctx.fillStyle = nm >= 5 ? 'rgba(125, 211, 252, 0.55)' : 'rgba(86, 128, 160, 0.42)';
      ctx.font = 'bold 10px Consolas, monospace';
      ctx.fillText(`${nm} NM`, datum.sx + 6, datum.sy - rPx + 12);
    });
    ctx.restore();

    ctx.save();
    getPatternLinesForDraw().forEach((pline) => {
      if (hide03L21R && RWY_03L21R_LINE_IDS.has(pline.id)) return;
      if (!showIlsLines && (pline.dashed || pline.longRange)) return;
      ctx.beginPath();
      pline.points.forEach(([wx, wy], i) => {
        const p = worldToScreen(wx, wy);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      if (pline.longRange) {
        ctx.setLineDash([8, 10]);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.26)';
        ctx.lineWidth = 1.25;
      } else {
        // Pattern çizgileri: ince gri kesikli
        ctx.setLineDash([6, 6]);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.6)';
        ctx.lineWidth = 0.9;
      }
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.restore();

    // --- APRONS, STAND SAFETY BOXES & TAXILANES ---
    AIRPORT.APRONS.forEach((ap) => {
      drawPolygonWorld(ap.polygon, '#1a2632', '#2f465b', 1.3);
      if (false && camera.scale > 0.16 && ap.taxilanePts && ap.taxilanePts.length > 1) { // apron sarı bitişik çizgi kapatıldı
        ctx.save();
        ctx.beginPath();
        ap.taxilanePts.forEach(([wx, wy], i) => {
          const p = worldToScreen(wx, wy);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.52)';
        ctx.lineWidth = Math.max(1.0, 1.4 * camera.scale * 2.2);
        ctx.stroke();
        ctx.restore();
      }
      if (camera.scale > 0.13) {
        const lp = worldToScreen(ap.labelPos[0], ap.labelPos[1]);
        ctx.fillStyle = 'rgba(239, 108, 92, 0.76)';
        ctx.font = `bold ${Math.max(9, Math.min(13, camera.scale * 38))}px Segoe UI, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(ap.name, lp.sx, lp.sy);
      }
    });

    // Equipment Restraint Area (ERA) Chamfered White & Red Safety Lines for EVERY parking stand (matching 1000248835.jpg!)
    if (camera.scale > 0.17) {
      ctx.save();
      AIRPORT.WAYPOINTS.forEach((wp) => {
        if (wp.category !== 'stand') return;
        const p = worldToScreen(wp.x, wp.y);
        const sc = camera.scale;
        const noseAng = typeof wp.standNoseAngleRad === 'number' ? wp.standNoseAngleRad : Math.PI * 0.5;
        ctx.save();
        ctx.translate(p.sx, p.sy);
        ctx.rotate(noseAng); // +X is toward nose/gate, +Y is starboard (right)

        // Chamfered octagonal White ERA safety envelope around aircraft
        const fL = 21 * sc;
        const rL = 23 * sc;
        const hW = 20 * sc;
        const nW = 9.5 * sc;
        const tW = 11 * sc;
        ctx.beginPath();
        ctx.moveTo(fL, -nW);
        ctx.lineTo(fL, nW);
        ctx.lineTo(7 * sc, hW);
        ctx.lineTo(-9 * sc, hW);
        ctx.lineTo(-rL, tW);
        ctx.lineTo(-rL, -tW);
        ctx.lineTo(-9 * sc, -hW);
        ctx.lineTo(7 * sc, -hW);
        ctx.closePath();
        ctx.fillStyle = 'rgba(15, 24, 36, 0.34)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.72)';
        ctx.lineWidth = Math.max(0.9, 1.4 * sc);
        ctx.stroke();

        // Inner red equipment restraint border (dashed)
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
        ctx.lineWidth = Math.max(0.8, 1.1 * sc);
        ctx.strokeRect(-rL * 0.85, -hW * 0.82, (fL + rL) * 0.84, hW * 1.64);
        ctx.setLineDash([]);

        // White GSE Equipment Staging Box safely to starboard-front of stand
        if (sc > 0.25) {
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.62)';
          ctx.lineWidth = 1.0;
          ctx.strokeRect(8 * sc, 11.5 * sc, 10 * sc, 6.5 * sc);
          // Yellow nosewheel stop-bar T
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = Math.max(1.2, 2.0 * sc);
          ctx.beginPath();
          ctx.moveTo(13 * sc, -3.5 * sc);
          ctx.lineTo(13 * sc, 3.5 * sc);
          ctx.stroke();
        }
        ctx.restore();
      });
      ctx.restore();
    }

    // Jetway Underpass Apron Service Roads (matching 1000248838.jpg!)
    if (camera.scale > 0.13 && AIRPORT.SERVICE_ROADS) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      AIRPORT.SERVICE_ROADS.forEach((sr) => {
        ctx.beginPath();
        sr.points.forEach(([wx, wy], i) => {
          const p = worldToScreen(wx, wy);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.strokeStyle = 'rgba(30, 41, 59, 0.92)';
        ctx.lineWidth = Math.max(3.0, sr.width * camera.scale);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.lineWidth = Math.max(0.9, 1.2 * camera.scale);
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      ctx.restore();
    }

    // --- FLARED TAXIWAY INTERSECTION FILLETS & TAXIWAYS ---
    if (AIRPORT.TAXIWAY_FILLETS) {
      AIRPORT.TAXIWAY_FILLETS.forEach((poly) => {
        drawPolygonWorld(poly, '#1f2b36', '#314556', Math.max(1.2, 3.0 * camera.scale));
      });
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    AIRPORT.TAXIWAYS.forEach((twy) => {
      ctx.beginPath();
      twy.points.forEach(([wx, wy], i) => {
        const p = worldToScreen(wx, wy);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = '#314556';
      ctx.lineWidth = Math.max(2.0, (twy.width + 5) * camera.scale);
      ctx.stroke();
    });
    // Re-fill fillet asphalt over shoulder strokes so junctions blend seamlessly!
    if (AIRPORT.TAXIWAY_FILLETS) {
      AIRPORT.TAXIWAY_FILLETS.forEach((poly) => {
        drawPolygonWorld(poly, '#1f2b36', null, 0);
      });
    }
    AIRPORT.TAXIWAYS.forEach((twy) => {
      ctx.beginPath();
      twy.points.forEach(([wx, wy], i) => {
        const p = worldToScreen(wx, wy);
        if (i === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = '#1f2b36';
      ctx.lineWidth = Math.max(1.4, twy.width * camera.scale);
      ctx.stroke();
    });
    ctx.restore();

    // --- TERMINAL BUILDINGS & JETBRIDGES (PASSENGER BOARDING BRIDGES) ---
    AIRPORT.BUILDINGS.forEach((b) => {
      drawPolygonWorld(b.polygon, b.color, '#2f5f8a', 1.3);
    });

    if (camera.scale > 0.14 && AIRPORT.JETBRIDGES) {
      ctx.save();
      AIRPORT.JETBRIDGES.forEach((jb) => {
        const p1 = worldToScreen(jb.x1, jb.y1);
        const p2 = worldToScreen(jb.x2, jb.y2);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = Math.max(2.2, 5.5 * camera.scale);
        ctx.stroke();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = Math.max(1.0, 2.5 * camera.scale);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p2.sx, p2.sy, Math.max(2.2, 4.2 * camera.scale), 0, Math.PI * 2);
        ctx.fillStyle = '#94a3b8';
        ctx.fill();
      });
      ctx.restore();
    }

    // --- PARALLEL RUNWAYS 03L/21R & 03R/21L ---
    AIRPORT.RUNWAYS.forEach((rwy) => {
      const p1 = worldToScreen(rwy.xStart, rwy.y);
      const p2 = worldToScreen(rwy.xEnd, rwy.y);
      const halfH = Math.max(2.5, (rwy.width * 0.5) * camera.scale);
      const rwyLenPx = p2.sx - p1.sx;

      ctx.fillStyle = '#253442';
      ctx.fillRect(p1.sx, p1.sy - halfH - 1.5, rwyLenPx, halfH * 2 + 3);
      ctx.fillStyle = '#2c3b48';
      ctx.fillRect(p1.sx, p1.sy - halfH, rwyLenPx, halfH * 2);
      ctx.strokeStyle = '#647d94';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(p1.sx, p1.sy - halfH, rwyLenPx, halfH * 2);

      // Threshold piano-key stripes & TDZ aiming blocks when zoomed in
      if (camera.scale > 0.16) {
        const stripeLen = Math.max(4, 38 * camera.scale);
        ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
        for (let s = -3; s <= 3; s++) {
          if (s === 0) continue;
          const syOff = p1.sy + (s / 4.2) * halfH;
          const barH = Math.max(1.0, 2.2 * camera.scale);
          ctx.fillRect(p1.sx + 4 * camera.scale, syOff - barH * 0.5, stripeLen, barH);
          ctx.fillRect(p2.sx - 4 * camera.scale - stripeLen, syOff - barH * 0.5, stripeLen, barH);
        }
        // Aiming point blocks at +/-1500m
        const tdz03 = worldToScreen(-1500, rwy.y);
        const tdz21 = worldToScreen(1500, rwy.y);
        const aimLen = Math.max(5, 48 * camera.scale);
        const aimH = Math.max(1.5, 5.5 * camera.scale);
        ctx.fillStyle = 'rgba(241, 245, 249, 0.65)';
        ctx.fillRect(tdz03.sx - aimLen * 0.5, p1.sy - halfH * 0.52, aimLen, aimH);
        ctx.fillRect(tdz03.sx - aimLen * 0.5, p1.sy + halfH * 0.52 - aimH, aimLen, aimH);
        ctx.fillRect(tdz21.sx - aimLen * 0.5, p1.sy - halfH * 0.52, aimLen, aimH);
        ctx.fillRect(tdz21.sx - aimLen * 0.5, p1.sy + halfH * 0.52 - aimH, aimLen, aimH);
      }

      if (camera.scale > 0.08) {
        ctx.save();
        ctx.beginPath();
        ctx.setLineDash([10, 8]);
        ctx.moveTo(p1.sx + 14, p1.sy);
        ctx.lineTo(p2.sx - 14, p2.sy);
        ctx.strokeStyle = 'rgba(241, 245, 249, 0.65)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#f8fafc';
        ctx.font = `bold ${Math.max(9, Math.min(14, camera.scale * 40))}px Consolas, monospace`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(rwy.thr03.name, p1.sx + 8, p1.sy);
        ctx.textAlign = 'right';
        ctx.fillText(rwy.thr21.name, p2.sx - 8, p2.sy);
      }
    });

    // --- CURVED YELLOW TAXIWAY LEAD-ON / LEAD-OFF ARCS & RUNWAY HOLD-SHORT BARS ---
    if (false && camera.scale > 0.14 && AIRPORT.YELLOW_TAXI_ARCS) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.82)';
      ctx.lineWidth = Math.max(1.1, Math.min(2.3, camera.scale * 3.5));
      AIRPORT.YELLOW_TAXI_ARCS.forEach((arc) => {
        if (!arc || arc.length < 2) return;
        ctx.beginPath();
        arc.forEach(([wx, wy], i) => {
          const p = worldToScreen(wx, wy);
          if (i === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.stroke();
      });
      ctx.restore();
    }

    if (camera.scale > 0.18 && AIRPORT.HOLD_SHORT_BARS) {
      ctx.save();
      AIRPORT.HOLD_SHORT_BARS.forEach((hb) => {
        const p1 = worldToScreen(hb.x1, hb.y1);
        const p2 = worldToScreen(hb.x2, hb.y2);
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.90)';
        ctx.lineWidth = Math.max(3.2, 5.5 * camera.scale);
        ctx.stroke();
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = Math.max(1.3, 2.2 * camera.scale);
        ctx.stroke();
      });
      ctx.restore();
    }

    if (showTwyNames && camera.scale > 0.14 && !layers.groundNodes) {
      ctx.save();
      ctx.font = `bold ${Math.max(8, Math.min(10.5, camera.scale * 29))}px Consolas, monospace`;
      ctx.lineJoin = 'round';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      AIRPORT.TAXIWAYS.forEach((twy) => {
        if (!twy.label) return;
        (twy.labelPositions || []).forEach(([lx, ly]) => {
          const p = worldToScreen(lx, ly);
          ctx.strokeStyle = 'rgba(5, 10, 15, 0.9)';
          ctx.lineWidth = 3;
          ctx.strokeText(twy.label, p.sx, p.sy);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(twy.label, p.sx, p.sy);
        });
      });
      ctx.restore();
    }

    if (serverState.puddles && serverState.puddles.length > 0) {
      ctx.save();
      serverState.puddles.forEach((pdl) => {
        const p = worldToScreen(pdl.x, pdl.y);
        const rPx = Math.max(4, pdl.radius * camera.scale);
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, rPx * 1.25, rPx * 0.85, 0.25, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.34)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.8)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      });
      ctx.restore();
    }

    if (serverState.constructionZones && serverState.constructionZones.length > 0) {
      ctx.save();
      const blinkOn = Math.floor((nowMs || 0) / 360) % 2 === 0;
      serverState.constructionZones.forEach((cz) => {
        const p = worldToScreen(cz.x, cz.y);
        const wPx = Math.max(14, cz.length * camera.scale);
        const hPx = Math.max(10, cz.width * camera.scale);
        ctx.save();
        ctx.translate(p.sx, p.sy);
        ctx.rotate(cz.angleRad || 0);

        ctx.fillStyle = 'rgba(234, 88, 12, 0.24)';
        ctx.fillRect(-wPx * 0.5, -hPx * 0.5, wPx, hPx);

        // Red-white hazard perimeter border
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.4;
        ctx.strokeRect(-wPx * 0.5, -hPx * 0.5, wPx, hPx);
        ctx.setLineDash([7, 7]);
        ctx.strokeStyle = '#f8fafc';
        ctx.lineWidth = 2.0;
        ctx.strokeRect(-wPx * 0.5, -hPx * 0.5, wPx, hPx);
        ctx.setLineDash([]);

        // Big yellow ICAO Closed Surface "X"
        const xHalf = Math.min(wPx * 0.28, hPx * 0.36);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = Math.max(2.2, Math.min(5, camera.scale * 12));
        ctx.beginPath();
        ctx.moveTo(-xHalf, -xHalf); ctx.lineTo(xHalf, xHalf);
        ctx.moveTo(xHalf, -xHalf); ctx.lineTo(-xHalf, xHalf);
        ctx.stroke();

        // Flashing amber corner warning beacons
        if (blinkOn) {
          ctx.fillStyle = '#fbbf24';
          [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
            ctx.beginPath();
            ctx.arc(sx * wPx * 0.5, sy * hPx * 0.5, 3.0, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // Mini animated construction vehicles inside the fenced boundary!
        const t = (nowMs || 0) * 0.00055;
        const truckX = Math.sin(t * 1.4) * (wPx * 0.30);
        const dozerX = Math.cos(t * 0.9) * (wPx * 0.22);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(truckX - 4, -hPx * 0.24 - 2.5, 8, 5);
        ctx.fillRect(dozerX - 3.5, hPx * 0.24 - 2.5, 7, 5);

        ctx.rotate(-(cz.angleRad || 0));
        ctx.fillStyle = '#fed7aa';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`🚧 ${cz.label || 'İNŞAAT KAPALI'}`, 0, -hPx * 0.5 - 6);
        ctx.restore();
      });
      ctx.restore();
    }

    if (camera.scale > 0.06) {
      const tp = worldToScreen(AIRPORT.TOWER.x, AIRPORT.TOWER.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(tp.sx, tp.sy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#0ea5e9';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#e0f2fe';
      ctx.stroke();
      if (camera.scale > 0.12) {
        ctx.fillStyle = '#bae6fd';
        ctx.font = 'bold 9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('TWR', tp.sx, tp.sy + 18);
      }
      ctx.restore();
    }

    // Seçili olmayan uçakların aktif komut rotaları: soluk gösterilir
    renderAcMap.forEach((oac) => {
      if (oac.id !== selectedAircraftId) drawFaintRoute(oac);
    });

    if (selectedAircraftId) {
      const selAc = renderAcMap.get(selectedAircraftId);
      if (selAc) {
        drawSelectedAircraftRoute(selAc);
      }
    }

    AIRPORT.WAYPOINTS.forEach((wp) => {
      if (wp.type === 'ground' && !layers.groundNodes) return;
      if (wp.type === 'air' && !layers.airNodes) return;
      const isHovered = false; // fare ile üzerine gelince sarı/isim gösterimi kapatıldı
      const inDraftIdx = draftRoute.indexOf(wp.id);

      if ((isHiddenAirDot(wp) || isHiddenGroundDot(wp)) && inDraftIdx < 0) return;
      if (wp.type === 'ground' && camera.scale < 0.055 && !isHovered && inDraftIdx < 0) return;
      if (wp.type === 'ground' && wp.isSubNode && camera.scale < 0.105 && !isHovered && inDraftIdx < 0) return;
      if ((wp.category === 'stand' || wp.category === 'pushback') && camera.scale < 0.13 && !isHovered && inDraftIdx < 0) return;

      const p = worldToScreen(wp.x, wp.y);
      if (p.sx < -30 || p.sx > W + 30 || p.sy < -30 || p.sy > H + 30) return;

      if (wp.type === 'ground') {
        const isPb = wp.category === 'pushback';
        const isStand = wp.category === 'stand';
        // Park pozisyonu noktaları eski boyutta kalır; diğer tüm hareket noktaları tek boyutta
        const baseR = isStand
          ? Math.max(2.8, Math.min(4.8, camera.scale * 13))
          : Math.max(2.4, Math.min(4.0, camera.scale * 11));
        const r = isHovered ? 6.5 : inDraftIdx >= 0 ? 5.8 : baseR;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#fde047' : isPb ? '#ca8a04' : wp.isSubNode ? 'rgba(248, 113, 113, 0.85)' : '#ef4444';
        ctx.fill();
        ctx.lineWidth = isStand ? 1.1 : 1.0;
        ctx.strokeStyle = inDraftIdx >= 0 ? '#fde047' : isPb ? '#422006' : '#450a0a';
        ctx.stroke();

        // Crisp stand number label when zoomed in on apron
        if (wp.category === 'stand' && wp.standNum && camera.scale > 0.24 && !isHovered && inDraftIdx < 0) {
          ctx.font = 'bold 9px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#86efac';
          ctx.fillText(wp.standNum, p.sx, p.sy + 12);
        }
      } else {
        const isOuterNm = wp.category === 'outer_nm';
        const baseR = wp.isSubNode ? 2.8 : isOuterNm ? 4.6 : 4;
        const r = isHovered ? 6.2 : inDraftIdx >= 0 ? 5.6 : baseR;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = isHovered ? '#bae6fd' : wp.isSubNode ? '#38bdf8' : isOuterNm ? '#38bdf8' : '#0ea5e9';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = inDraftIdx >= 0 ? '#fde047' : '#e0f2fe';
        ctx.stroke();
      }

      const showLbl =
        isHovered ||
        inDraftIdx >= 0 ||
        (!wp.isSubNode && layers.labels && (wp.category === 'outer_nm' || (wp.type === 'air' ? camera.scale > 0.08 : camera.scale > 0.36)));

      if (showLbl) {
        ctx.font = wp.category === 'outer_nm' || isHovered ? 'bold 10px Consolas, monospace' : '9.5px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillStyle = wp.type === 'air' ? '#7dd3fc' : '#fca5a5';
        const txt = wp.category === 'outer_nm' ? `${wp.label} (${wp.altFt}FT)` : wp.label;
        ctx.fillText(txt, p.sx, p.sy - 10);
      }
    });


    // Yer noktaları açıkken taxiway isimleri noktaların altında kalmasın: yola yan tarafa, noktaların ÜSTÜNE çiz
    if (showTwyNames && layers.groundNodes && camera.scale > 0.14) {
      ctx.save();
      ctx.font = `bold ${Math.max(8, Math.min(10.5, camera.scale * 29))}px Consolas, monospace`;
      ctx.lineJoin = 'round';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      AIRPORT.TAXIWAYS.forEach((twy) => {
        if (!twy.label) return;
        const pts = twy.points || [];
        (twy.labelPositions || []).forEach(([lx, ly]) => {
          let seg = null;
          let bestD = Infinity;
          for (let i = 0; i < pts.length - 1; i++) {
            const x0 = pts[i][0], y0 = pts[i][1], x1 = pts[i + 1][0], y1 = pts[i + 1][1];
            const sdx = x1 - x0, sdy = y1 - y0;
            const l2 = sdx * sdx + sdy * sdy || 1;
            const t = Math.max(0, Math.min(1, ((lx - x0) * sdx + (ly - y0) * sdy) / l2));
            const d = Math.hypot(lx - (x0 + t * sdx), ly - (y0 + t * sdy));
            if (d < bestD) { bestD = d; seg = [sdx, sdy]; }
          }
          let nx = 0, ny = -1;
          if (seg) {
            const len = Math.hypot(seg[0], seg[1]) || 1;
            nx = -seg[1] / len;
            ny = seg[0] / len;
            if (Math.abs(seg[1]) > Math.abs(seg[0]) * 1.5) {
              if (nx < 0) { nx = -nx; ny = -ny; }
            } else if (ny > 0) {
              nx = -nx; ny = -ny;
            }
          }
          const p = worldToScreen(lx, ly);
          const dist = ((twy.width || 24) / 2) * camera.scale + 11;
          const cx = p.sx + nx * dist;
          const cy = p.sy + ny * dist;
          // Kutusuz beyaz yazı; noktaların üstünde okunsun diye ince koyu kontur
          ctx.strokeStyle = 'rgba(5, 10, 15, 0.9)';
          ctx.lineWidth = 3;
          ctx.strokeText(twy.label, cx, cy);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(twy.label, cx, cy);
        });
      });
      ctx.restore();
    }

    // Interpolate aircraft positions & prepare label layout pass (Req #6: Overlap Prevention + Draggable Labels)
    const unitList = [];
    for (const ac of renderAcMap.values()) {
      ac.rx += (ac.x - ac.rx) * 0.28;
      ac.ry += (ac.y - ac.ry) * 0.28;
      let dH = ac.headingRad - ac.rHeading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      ac.rHeading += dH * 0.42;
      unitList.push(ac);
    }

    const tagLayout = computeLabelLayout(unitList, W, H);
    for (let i = 0; i < unitList.length; i++) {
      const dimUnit = focusMode && selectedAircraftId && unitList[i].id !== selectedAircraftId;
      if (dimUnit) ctx.globalAlpha = 0.2;
      drawUnitTarget(unitList[i], nowMs || 0, tagLayout.get(unitList[i].id));
      if (dimUnit) ctx.globalAlpha = 1;
    }

    // Live animate ATIS drawer wind rose needle when drawer is visible!
    if (!atisDrawer.classList.contains('hidden')) {
      const a = serverState.atis || {};
      const targetDir = a.liveWindDir ?? a.windDir ?? 30;
      const targetSpd = a.liveWindSpeed ?? a.windSpeed ?? 12;
      let dAng = ((targetDir - adminAnimWindDir + 540) % 360) - 180;
      adminAnimWindDir = ((adminAnimWindDir + dAng * 0.14) % 360 + 360) % 360;
      adminAnimWindSpd += (targetSpd - adminAnimWindSpd) * 0.14;
      drawAdminWindRose(adminAnimWindDir, adminAnimWindSpd, {
        baseDir: a.windDir ?? 30,
        varSpan: a.windVarSpan ?? 15,
        isVrb: !!a.windVariable,
        isGust: !!a.windGustOn,
        gustMax: a.windGustSpeed ?? 22
      });
    }

    updateRunwayIncursions(nowMs || performance.now());
    drawIncursionAlerts(W, nowMs || performance.now());
    drawCornerWindRose(W - 83, H - 83, serverState.atis || {});
    drawCornerExtras(serverState.atis || {});
    requestAnimationFrame(renderRadar);
  }

  function getUnitTagLines(ac) {
    const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
    const line1 = ac.callsign || '';
    const line2 = !isVeh ? (ac.aircraftType || '') : '';
    ctx.font = isVeh ? '8.5px Consolas, monospace' : 'bold 15px Consolas, monospace';
    const w1 = ctx.measureText(line1).width;
    let w2 = 0;
    if (!isVeh && line2) {
      ctx.font = '11px Consolas, monospace';
      w2 = ctx.measureText(line2).width;
    }
    const w = Math.max(w1, w2) + (isVeh ? 8 : 14);
    const h = isVeh ? 14 : (line2 ? 34 : 23);
    return { line1, line2, w, h, small: isVeh };
  }

  // Seçili unsur paneli = yasaklı bölge. Panelin o anki gerçek kutusu kullanılır:
  // "Bilgiler" alanı kapalıyken panel küçülür, yasaklı bölge de küçülür.
  // Rota taslağı penceresi: QNH kutusuyla aynı genişlikte, alt kenarı QNH'nin 4px üstünde,
  // üst kenarı komut panelinin üst kenarıyla aynı hizada.
  function positionRouteBox() {
    if (!routeStatusBox || !aircraftPanel || aircraftPanel.classList.contains('hidden')) return;
    const pr = aircraftPanel.getBoundingClientRect();
    const cr = canvas.getBoundingClientRect();
    if (pr.width < 2 || cr.width < 2) return;
    const lay = cornerLayout();
    const left = cr.left + lay.qnh.x;
    const bottomEdge = cr.top + lay.qnh.y - 4;
    let top = pr.top;
    let height = bottomEdge - top;
    if (window.innerWidth <= 1100) { // dar ekran: panelin hemen üstünde
      height = 40;
      top = pr.top - height - 6;
    } else if (height < 34) { // çok alçak panel: alt kenar QNH'de kalır, yukarı doğru uzar
      height = 34;
      top = bottomEdge - height;
    }
    const s = routeStatusBox.style;
    s.left = left + 'px';
    s.top = top + 'px';
    s.width = lay.qnh.w + 'px';
    s.height = height + 'px';
    s.right = 'auto';
    s.bottom = 'auto';
  }
  window.addEventListener('resize', positionRouteBox);

  let panelWall = null;
  function readPanelWall() {
    panelWall = null;
    if (!aircraftPanel || aircraftPanel.classList.contains('hidden')) return;
    const pr = aircraftPanel.getBoundingClientRect();
    if (pr.width < 2 || pr.height < 2) return;
    const cr = canvas.getBoundingClientRect();
    panelWall = { x: pr.left - cr.left, y: pr.top - cr.top, w: pr.width, h: pr.height };
  }

  // Etiketi panelin içine sokmaz; en yakın uygun kenara (sol / sağ / üst) kaydırır.
  function pushRectOutOfPanel(it, W, H) {
    const wall = panelWall;
    if (!wall) return false;
    const pad = 6;
    const wL = wall.x - pad;
    const wR = wall.x + wall.w + pad;
    const wT = wall.y - pad;
    const wB = wall.y + wall.h + pad;
    if (!(it.x + it.w > wL && it.x < wR && it.y + it.h > wT && it.y < wB)) return false;
    const maxX = W - it.w - 4;
    const maxY = H - it.h - 4;
    const cands = [
      { x: wL - it.w, y: it.y },
      { x: wR, y: it.y },
      { x: it.x, y: wT - it.h },
      { x: it.x, y: wB }
    ].filter((c) => c.x >= 4 && c.x <= maxX && c.y >= 4 && c.y <= maxY);
    if (cands.length) {
      cands.sort((a, b) => (Math.abs(a.x - it.x) + Math.abs(a.y - it.y)) - (Math.abs(b.x - it.x) + Math.abs(b.y - it.y)));
      it.x = cands[0].x;
      it.y = cands[0].y;
    } else {
      it.y = Math.max(4, wT - it.h);
    }
    return true;
  }

  // Sağ alt köşedeki yasaklı bölgeler (rüzgar gülü, yağmur düğmesi, QNH, saat) + seçili unsur paneli
  function labelWallRects() {
    const { cx, cy } = windWidgetCenter();
    const lay = cornerLayout();
    const pad = 4;
    const raw = [{ x: cx - 75, y: cy - 75, w: 150, h: 150 }, lay.rain, lay.qnh, lay.time];
    const rects = raw.map((r) => ({ L: r.x - pad, R: r.x + r.w + pad, T: r.y - pad, B: r.y + r.h + pad }));
    if (panelWall) {
      const pp = 6;
      rects.push({ L: panelWall.x - pp, R: panelWall.x + panelWall.w + pp, T: panelWall.y - pp, B: panelWall.y + panelWall.h + pp });
    }
    return rects;
  }

  function rectHitsWall(x, y, w, h, rects) {
    for (let k = 0; k < rects.length; k++) {
      const r = rects[k];
      if (x + w > r.L && x < r.R && y + h > r.T && y < r.B) return r;
    }
    return null;
  }

  // Etiket köşede duvarın içine sıkışırsa (en yakın çıkış ekran dışına düşer): ekranın içinde kalan,
  // hiçbir duvara değmeyen ve başlangıç yerine en yakın boş noktayı bulur.
  function findFreeLabelSpot(x0, y0, w, h, rects, W, H) {
    const minX = 4, maxX = W - w - 4, minY = 4, maxY = H - h - 4;
    let best = null;
    const visit = (x, y, depth) => {
      const hit = rectHitsWall(x, y, w, h, rects);
      if (!hit) {
        const cost = Math.abs(x - x0) + Math.abs(y - y0);
        if (!best || cost < best.cost) best = { x, y, cost };
        return;
      }
      if (depth >= 3) return;
      const cands = [[hit.L - w, y], [hit.R, y], [x, hit.T - h], [x, hit.B]];
      for (let k = 0; k < cands.length; k++) {
        const nx = cands[k][0], ny = cands[k][1];
        if (nx < minX || nx > maxX || ny < minY || ny > maxY) continue;
        visit(nx, ny, depth + 1);
      }
    };
    visit(x0, y0, 0);
    return best;
  }

  // Havalimanı yasaklı bölgesi (dünya koordinatı): uçak etiketleri içine giremez.
  // Muaf: FOLLOW ME, İTFAİYE, TIR, PUSHBACK, İNSAN, AMBULANS (hepsi yer aracı birimi).
  const LABEL_NOGO_WORLD = [[-1945,-320],[-1175,-350],[-465,-320],[320,-310],[735,-310],[815,-350],[815,-580],[855,-680],[965,-715],[1320,-695],[1385,-620],[1515,-575],[1760,-505],[1875,-410],[1895,-240],[1900,55],[1925,160],[1860,250],[1760,310],[1395,350],[980,340],[940,370],[935,470],[865,545],[610,560],[390,570],[345,615],[245,715],[120,815],[-100,1010],[-245,1130],[-345,1170],[-375,1105],[-415,985],[-475,925],[-685,920],[-760,875],[-955,800],[-1175,720],[-1395,630],[-1540,570],[-1760,570],[-1885,545],[-1945,470],[-1955,200],[-1975,-140]];
  let labelNoGoScreen = null;
  let labelNoGoBox = null;

  function updateLabelNoGoScreen() {
    const pts = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < LABEL_NOGO_WORLD.length; i++) {
      const s = worldToScreen(LABEL_NOGO_WORLD[i][0], LABEL_NOGO_WORLD[i][1]);
      pts.push([s.sx, s.sy]);
      if (s.sx < minX) minX = s.sx;
      if (s.sx > maxX) maxX = s.sx;
      if (s.sy < minY) minY = s.sy;
      if (s.sy > maxY) maxY = s.sy;
    }
    labelNoGoScreen = pts;
    labelNoGoBox = { minX, minY, maxX, maxY };
  }

  function noGoSegmentHitsRect(ax, ay, bx, by, L, T, R, B) {
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dy = by - ay;
    const p = [-dx, dx, -dy, dy];
    const q = [ax - L, R - ax, ay - T, B - ay];
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return false;
      } else {
        const t = q[i] / p[i];
        if (p[i] < 0) { if (t > t1) return false; if (t > t0) t0 = t; }
        else { if (t < t0) return false; if (t < t1) t1 = t; }
      }
    }
    return true;
  }

  function noGoContainsPoint(x, y) {
    const P = labelNoGoScreen;
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const xi = P[i][0], yi = P[i][1], xj = P[j][0], yj = P[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function rectHitsNoGo(x, y, w, h) {
    const P = labelNoGoScreen;
    const bb = labelNoGoBox;
    if (!P || x + w < bb.minX || x > bb.maxX || y + h < bb.minY || y > bb.maxY) return false;
    if (noGoContainsPoint(x + w * 0.5, y + h * 0.5)) return true;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      if (noGoSegmentHitsRect(P[j][0], P[j][1], P[i][0], P[i][1], x, y, x + w, y + h)) return true;
    }
    return false;
  }

  function pushRectOutOfNoGo(it, W, H) {
    // Meydan yasaklı bölgesi kaldırıldı: etiketler meydanın içinden geçebilir
    return;
    if (it.veh || !labelNoGoScreen) return;
    if (!rectHitsNoGo(it.x, it.y, it.w, it.h)) return;
    const walls = labelWallRects();
    const x0 = it.x, y0 = it.y;
    for (let r = 8; r <= 1400; r += 8) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const nx = x0 + Math.cos(ang) * r;
        const ny = y0 + Math.sin(ang) * r;
        if (nx < 4 || ny < 4 || nx > W - it.w - 4 || ny > H - it.h - 4) continue;
        if (rectHitsNoGo(nx, ny, it.w, it.h) || rectHitsWall(nx, ny, it.w, it.h, walls)) continue;
        it.x = nx;
        it.y = ny;
        return;
      }
    }
  }

  function pushRectOutOfCornerWalls(it, W, H) {
    const pad = 4;
    it.x = Math.max(4, Math.min(W - it.w - 4, it.x));
    it.y = Math.max(4, Math.min(H - it.h - 4, it.y));
    const startX = it.x;
    const startY = it.y;
    const { cx, cy } = windWidgetCenter();
    const lay = cornerLayout();
    const walls = [
      { x: cx - 75, y: cy - 75, w: 150, h: 150 },
      lay.rain,
      lay.qnh,
      lay.time
    ];
    for (let pass = 0; pass < 4; pass++) {
      let hit = false;
      for (let k = 0; k < walls.length; k++) {
        const wall = walls[k];
        const wL = wall.x - pad;
        const wR = wall.x + wall.w + pad;
        const wT = wall.y - pad;
        const wB = wall.y + wall.h + pad;
        if (it.x + it.w > wL && it.x < wR && it.y + it.h > wT && it.y < wB) {
          hit = true;
          const penLeft = (it.x + it.w) - wL;
          const penRight = wR - it.x;
          const penTop = (it.y + it.h) - wT;
          const penBottom = wB - it.y;
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) it.x = wL - it.w;
          else if (minPen === penRight) it.x = wR;
          else if (minPen === penTop) it.y = wT - it.h;
          else it.y = wB;
          it.x = Math.max(4, Math.min(W - it.w - 4, it.x));
          it.y = Math.max(4, Math.min(H - it.h - 4, it.y));
        }
      }
      if (pushRectOutOfPanel(it, W, H)) hit = true;
      if (!hit) break;
    }
    // Eski yöntem etiketi hâlâ yasaklı bölgenin içinde bıraktıysa (köşeye sıkışma), boş yere taşı
    const rects = labelWallRects();
    if (rectHitsWall(it.x, it.y, it.w, it.h, rects)) {
      const spot = findFreeLabelSpot(startX, startY, it.w, it.h, rects, W, H);
      if (spot) {
        it.x = spot.x;
        it.y = spot.y;
      }
    }
  }

  function computeLabelLayout(units, W, H) {
    readPanelWall();
    updateLabelNoGoScreen();
    const items = [];
    for (let i = 0; i < units.length; i++) {
      const ac = units[i];
      const p = worldToScreen(ac.rx, ac.ry);
      const info = getUnitTagLines(ac);
      const rawOff = labelOffsets.get(ac.id) || { dx: 13, dy: -30, pinned: false };
      const k = rawOff.s ? camera.scale / rawOff.s : 1;
      // Sürüklenen etiket: ofset kutu MERKEZİNE göre ölçeklenir (kutu piksel sabit, konum dünya/NM sabit)
      const off = rawOff.s
        ? { dx: (rawOff.dx + info.w * 0.5) * k - info.w * 0.5, dy: (rawOff.dy + info.h * 0.5) * k - info.h * 0.5, pinned: rawOff.pinned }
        : { dx: rawOff.dx, dy: rawOff.dy, pinned: rawOff.pinned };
      items.push({
        id: ac.id,
        sx: p.sx,
        sy: p.sy,
        x: p.sx + off.dx,
        y: p.sy + off.dy,
        baseX: p.sx + off.dx,
        baseY: p.sy + off.dy,
        w: info.w,
        h: info.h,
        pinned: !!off.pinned,
        veh: SIM.isGroundVehicleUnit(ac.unitType),
        info
      });
    }

    if (overlapPrevention && items.length > 1) {
      const pad = 5;
      for (let iter = 0; iter < 24; iter++) {
        let movedAny = false;
        // Yay: serbest etiketler çapaya doğru çekilir; ayrıştırma her turda bunun ARDINDAN yapılır
        if (iter > 0) {
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!it.pinned) {
              it.x += (it.baseX - it.x) * 0.08;
              it.y += (it.baseY - it.y) * 0.08;
            }
          }
        }
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            const a = items[i];
            const b = items[j];
            const ox = Math.min(a.x + a.w + pad, b.x + b.w + pad) - Math.max(a.x, b.x);
            const oy = Math.min(a.y + a.h + pad, b.y + b.h + pad) - Math.max(a.y, b.y);
            if (ox > 0 && oy > 0) {
              movedAny = true;
              const aDrag = !!(draggingTag && draggingTag.id === a.id);
              const bDrag = !!(draggingTag && draggingTag.id === b.id);
              // Elle çekilenler de birbirinin içinden geçmez; sürüklenen sabit kalır, diğeri kayar
              const wA = aDrag ? 0 : bDrag ? 1 : (a.pinned && !b.pinned) ? 0 : (b.pinned && !a.pinned) ? 1 : 0.5;
              const wB = 1 - wA;
              if (oy <= ox) {
                const dir = (a.y + a.h * 0.5) <= (b.y + b.h * 0.5) ? -1 : 1;
                a.y += dir * oy * wA;
                b.y -= dir * oy * wB;
              } else {
                const dir = (a.x + a.w * 0.5) <= (b.x + b.w * 0.5) ? -1 : 1;
                a.x += dir * ox * wA;
                b.x -= dir * ox * wB;
              }
            }
          }
        }
        for (let i = 0; i < items.length; i++) {
          pushRectOutOfCornerWalls(items[i], W, H);
        }
        if (!movedAny) break;
      }
    }

    for (let i = 0; i < items.length; i++) {
      pushRectOutOfCornerWalls(items[i], W, H);
      pushRectOutOfNoGo(items[i], W, H);
    }

    const out = new Map();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const prev = resolvedTagPos.get(it.id);
      let rx = it.x;
      let ry = it.y;
      if (prev && !it.pinned && !(draggingTag && draggingTag.id === it.id)) {
        rx = prev.x + (it.x - prev.x) * 0.38;
        ry = prev.y + (it.y - prev.y) * 0.38;
      }
      const clamped = { x: rx, y: ry, w: it.w, h: it.h, veh: it.veh };
      pushRectOutOfCornerWalls(clamped, W, H);
      pushRectOutOfNoGo(clamped, W, H);
      rx = clamped.x;
      ry = clamped.y;
      resolvedTagPos.set(it.id, { x: rx, y: ry });
      out.set(it.id, { x: rx, y: ry, info: it.info, pinned: it.pinned });
    }
    return out;
  }

  function drawFaintRoute(ac) {
    if (!ac || ac.crashed) return;
    const cmd = ac.activeCommand;
    const col = cmd === 'PUSHBACK' ? '#fb923c' : cmd === 'LINEUP' ? '#38bdf8' : cmd === 'TAXI' ? '#eab308' : '#22c55e';
    ctx.save();
    ctx.globalAlpha = 1;
    if (ac.splinePreview && ac.splinePreview.length > 1) {
      let startIdx = 0;
      let bestD = Infinity;
      ac.splinePreview.forEach(([wx, wy], i) => {
        const d = Math.hypot(wx - ac.rx, wy - ac.ry);
        if (d < bestD) { bestD = d; startIdx = i; }
      });
      const rest = ac.splinePreview.slice(startIdx + 1);
      if (rest.length) {
        const a0 = worldToScreen(ac.rx, ac.ry);
        ctx.beginPath();
        ctx.moveTo(a0.sx, a0.sy);
        rest.forEach(([wx, wy]) => {
          const p = worldToScreen(wx, wy);
          ctx.lineTo(p.sx, p.sy);
        });
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.stroke();
        const last = rest[rest.length - 1];
        const lp = worldToScreen(last[0], last[1]);
        ctx.beginPath();
        ctx.arc(lp.sx, lp.sy, 3, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.font = 'bold 9px Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(String(ac.callsign || '') + ' ' + String(cmd || ''), lp.sx + 6, lp.sy - 5);
      }
    } else if ((cmd === 'ORBIT_L' || cmd === 'ORBIT_R' || cmd === 'ORBIT') && ac.orbitCenter) {
      const oc = worldToScreen(ac.orbitCenter.x, ac.orbitCenter.y);
      ctx.beginPath();
      ctx.arc(oc.sx, oc.sy, ac.orbitCenter.radius * camera.scale, 0, Math.PI * 2);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawSelectedAircraftRoute(ac) {
    ctx.save();
    const acScreen = worldToScreen(ac.rx, ac.ry);

    if (draftRoute.length > 0) {
      const resolvedDraft = draftRoute.map(resolveRouteItem).filter(Boolean);
      const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
      const isAllGround = isVeh || (resolvedDraft.every((w) => w.type === 'ground') && ac.z < 3);
      const env = SIM.getEnvelope(ac);
      const draftSpline = SIM.buildFilletPath(
        { x: ac.rx, y: ac.ry, z: ac.z, type: ac.z > 3 ? 'air' : 'ground' },
        resolvedDraft,
        isAllGround,
        env
      );

      if (draftSpline && draftSpline.previewPoints.length > 1) {
        ctx.beginPath();
        draftSpline.previewPoints.forEach(([wx, wy], idx) => {
          const p = worldToScreen(wx, wy);
          if (idx === 0) ctx.moveTo(p.sx, p.sy);
          else ctx.lineTo(p.sx, p.sy);
        });
        ctx.setLineDash([8, 5]);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2.6;
        ctx.stroke();
        ctx.setLineDash([]);
      }

      resolvedDraft.forEach((w, idx) => {
        const p = worldToScreen(w.x, w.y);
        ctx.beginPath();
        ctx.arc(p.sx + 9, p.sy - 9, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
        ctx.fillStyle = '#091017';
        ctx.font = 'bold 10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), p.sx + 9, p.sy - 9);
      });
    } else if (ac.splinePreview && ac.splinePreview.length > 1) {
      let startIdx = 0;
      let bestD = Infinity;
      ac.splinePreview.forEach(([wx, wy], i) => {
        const d = Math.hypot(wx - ac.rx, wy - ac.ry);
        if (d < bestD) {
          bestD = d;
          startIdx = i;
        }
      });
      ctx.beginPath();
      ctx.moveTo(acScreen.sx, acScreen.sy);
      ac.splinePreview.slice(startIdx + 1).forEach(([wx, wy]) => {
        const p = worldToScreen(wx, wy);
        ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = ac.activeCommand === 'PUSHBACK' ? '#fb923c' : ac.activeCommand === 'LINEUP' ? '#38bdf8' : ac.activeCommand === 'TAXI' ? '#eab308' : '#22c55e';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if ((ac.activeCommand === 'ORBIT_L' || ac.activeCommand === 'ORBIT_R' || ac.activeCommand === 'ORBIT') && ac.orbitCenter) {
      const oc = worldToScreen(ac.orbitCenter.x, ac.orbitCenter.y);
      const rPx = ac.orbitCenter.radius * camera.scale;
      ctx.beginPath();
      ctx.arc(oc.sx, oc.sy, rPx, 0, Math.PI * 2);
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = '#60a5fa';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw directional Orbit badge (↺ SOL / ↻ SAĞ) at center
      ctx.fillStyle = '#93c5fd';
      ctx.font = 'bold 11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ac.orbitCenter.dir === -1 ? '↺ SOL ORBIT' : '↻ SAĞ ORBIT', oc.sx, oc.sy);
    }
    ctx.restore();
  }

  function drawUnitTarget(ac, nowMs, layoutItem) {
    const p = worldToScreen(ac.rx, ac.ry);
    const isSelected = ac.id === selectedAircraftId;
    const isHovered = ac.id === hoveredAircraftId;
    const isVeh = SIM.isGroundVehicleUnit(ac.unitType);

    const unitColors = {
      FOLLOW_ME: '#facc15',
      FIRE_TRUCK: '#ef4444',
      AMBULANCE: '#f8fafc',
      PUSHBACK: '#fb923c',
      PERSON: '#2dd4bf',
      TRUCK: '#a3e635'
    };
    const color = isVeh
      ? (unitColors[ac.unitType] || '#facc15')
      : ac.isHeli
      ? '#f87171'
      : ac.rules === 'VFR'
      ? '#4ade80'
      : '#38bdf8';

    // Draw attached Pushback Tug & Towbar right in front of aircraft nose when pushing back!
    if (ac.pushbackActive && ac.tugPos) {
      const tp = worldToScreen(ac.tugPos.x, ac.tugPos.y);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy);
      ctx.lineTo(tp.sx, tp.sy);
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.translate(tp.sx, tp.sy);
      ctx.rotate(ac.tugPos.headingRad);
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(-3.6, -2.1, 7.2, 4.2);
      ctx.strokeStyle = '#091017';
      ctx.lineWidth = 1;
      ctx.strokeRect(-3.6, -2.1, 7.2, 4.2);
      if (Math.floor(nowMs / 180) % 2 === 0) {
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(0, 0, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Render walking headset technician guiding the pushback right beside the nose/tug!
      if (ac.walkerPos) {
        const wp = worldToScreen(ac.walkerPos.x, ac.walkerPos.y);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(tp.sx, tp.sy);
        ctx.lineTo(wp.sx, wp.sy);
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = 'rgba(163, 230, 53, 0.72)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(wp.sx, wp.sy, 2.3, 0, Math.PI * 2);
        ctx.fillStyle = '#bef264';
        ctx.fill();
        ctx.strokeStyle = '#1a2e05';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.save();

    if (ac.fireOn || ac.smokeOn) {
      const pulseR = 14 + Math.sin(nowMs * 0.01) * 4;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, pulseR, 0, Math.PI * 2);
      ctx.fillStyle = ac.fireOn ? 'rgba(239, 68, 68, 0.28)' : 'rgba(148, 163, 184, 0.25)';
      ctx.fill();
      ctx.strokeStyle = ac.fireOn ? '#f97316' : '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    if (isHovered && !isSelected) {
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, isVeh ? 7 : 12, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    const vecLen = Math.max(12, Math.min(46, ac.speedKt * 0.22));
    if (ac.speedKt > 0.5) {
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy);
      ctx.lineTo(p.sx + Math.cos(ac.rHeading) * vecLen, p.sy + Math.sin(ac.rHeading) * vecLen);
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.translate(p.sx, p.sy);
    ctx.rotate(ac.rHeading);
    ctx.fillStyle = color;

    if (ac.unitType === 'PERSON') {
      ctx.beginPath();
      ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (isVeh) {
      const halfL = ac.unitType === 'TRUCK' ? 5.2 : 3.6;
      const halfW = 2.1;
      ctx.fillRect(-halfL, -halfW, halfL * 2, halfW * 2);
      ctx.strokeStyle = '#091017';
      ctx.lineWidth = 1;
      ctx.strokeRect(-halfL, -halfW, halfL * 2, halfW * 2);
      if (['FIRE_TRUCK', 'AMBULANCE', 'FOLLOW_ME'].includes(ac.unitType) && Math.floor(nowMs / 180) % 2 === 0) {
        ctx.fillStyle = ac.unitType === 'FOLLOW_ME' ? '#f59e0b' : '#38bdf8';
        ctx.beginPath();
        ctx.arc(0.9, 0, 1.3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (ac.isHeli) {
      // Helicopter symbol: Red-White fuselage + spinning 4-blade main rotor!
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(1.5, 0, 6.2, 3.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-9.5, -0.9, 8.5, 1.8);
      ctx.fillRect(-10.2, -3.0, 1.8, 6.0);
      const rotorAng = (nowMs * 0.018) % (Math.PI * 2);
      ctx.rotate(rotorAng);
      ctx.strokeStyle = '#fca5a5';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-9.5, 0); ctx.lineTo(9.5, 0);
      ctx.moveTo(0, -9.5); ctx.lineTo(0, 9.5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(9, 0);
      ctx.lineTo(2, 2.2);
      ctx.lineTo(-2, 8.5);
      ctx.lineTo(-4.5, 8.5);
      ctx.lineTo(-2.5, 2);
      ctx.lineTo(-7.5, 1.6);
      ctx.lineTo(-9.5, 4.5);
      ctx.lineTo(-10.5, 4.5);
      ctx.lineTo(-9, 0);
      ctx.lineTo(-10.5, -4.5);
      ctx.lineTo(-9.5, -4.5);
      ctx.lineTo(-7.5, -1.6);
      ctx.lineTo(-2.5, -2);
      ctx.lineTo(-4.5, -8.5);
      ctx.lineTo(-2, -8.5);
      ctx.lineTo(2, -2.2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    const info = layoutItem ? layoutItem.info : getUnitTagLines(ac);
    const tagX = layoutItem ? layoutItem.x : (p.sx + 13);
    const tagY = layoutItem ? layoutItem.y : (p.sy - 30);
    const { line1, line2, w: boxW, h: boxH } = info;

    const VEH_RED = '#ff1a1a';
    ctx.save();
    ctx.font = isVeh ? '8.5px Consolas, monospace' : 'bold 15px Consolas, monospace';

    // Connect leader line cleanly from aircraft symbol to nearest point on tag box!
    let nearX = Math.max(tagX, Math.min(tagX + boxW, p.sx));
    let nearY = Math.max(tagY, Math.min(tagY + boxH, p.sy));
    // Uçakta çizgi, çağrı adının üstündeki üçgenin tepe noktasına bağlanır
    const triSide = 7;
    const triH = triSide * Math.sqrt(3) / 2;
    const triCx = tagX + 7 + ctx.measureText(line1).width / 2;
    const triBase = tagY + 2;
    if (!isVeh) {
      nearX = triCx;
      nearY = triBase - triH;
    }
    ctx.beginPath();
    ctx.moveTo(p.sx, p.sy);
    ctx.lineTo(nearX, nearY);
    ctx.strokeStyle = isVeh ? 'rgba(255, 26, 26, 0.75)' : 'rgba(203, 213, 225, 0.62)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Uçak etiketinde kutu yok (araçlarda ve yangında kalır)
    if (isVeh || ac.fireOn) {
      ctx.fillStyle = ac.fireOn
        ? 'rgba(69, 15, 15, 0.92)'
        : 'rgba(28, 6, 8, 0.92)';
      ctx.fillRect(tagX, tagY, boxW, boxH);
      ctx.strokeStyle = ac.fireOn ? '#f97316' : VEH_RED;
      ctx.lineWidth = ac.fireOn ? 1.5 : 1;
      ctx.strokeRect(tagX, tagY, boxW, boxH);
    }

    // Yerden 4 metreden yüksekteki uçakların etiketi açık pembe
    const pink = !SIM.isGroundVehicleUnit(ac.unitType) && ac.z > 4 ? '#ffb6d9' : null;
    ctx.fillStyle = isVeh ? VEH_RED : (pink || color);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const tX = isVeh ? 4 : 7;
    ctx.fillText(line1, tagX + tX, tagY + (isVeh ? 2.5 : 4));

    if (!isVeh) {
      // Çağrı adının üstünde, yazıya ortalı, yazıyla aynı renkte dolu eşkenar üçgen
      ctx.beginPath();
      ctx.moveTo(triCx, triBase - triH);
      ctx.lineTo(triCx - triSide / 2, triBase);
      ctx.lineTo(triCx + triSide / 2, triBase);
      ctx.closePath();
      ctx.fill();
    }

    if (!isVeh && line2) {
      ctx.font = '11px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(line2, tagX + boxW / 2, tagY + 20);
    }
    if (isSelected) {
      // Seçim işaretçisi: etiketle aynı renk, ince; yazıların silüetini ip gibi sıkıca sarar
      ctx.strokeStyle = isVeh ? VEH_RED : (pink || color);
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      if (isVeh) {
        ctx.strokeRect(tagX - 2, tagY - 2, boxW + 4, boxH + 4);
      } else {
        const PAD = 2;
        ctx.font = 'bold 15px Consolas, monospace';
        const w1 = ctx.measureText(line1).width;
        ctx.font = '11px Consolas, monospace';
        const w2 = line2 ? ctx.measureText(line2).width : 0;
        const L1 = tagX + 7 - PAD, R1 = tagX + 7 + w1 + PAD;
        const cx2 = tagX + boxW / 2;
        const L2 = cx2 - w2 / 2 - PAD, R2 = cx2 + w2 / 2 + PAD;
        const T1 = tagY + 4;
        const Y1 = tagY + 19.5;
        const B = line2 ? tagY + 32 : Y1;
        const peakY = triBase - triH - 2;
        const pts = line2
          ? [[triCx, peakY, 1], [R1, T1, 3], [R1, Y1, 2], [R2, Y1, 2], [R2, B, 3], [L2, B, 3], [L2, Y1, 2], [L1, Y1, 2], [L1, T1, 3]]
          : [[triCx, peakY, 1], [R1, T1, 3], [R1, B, 3], [L1, B, 3], [L1, T1, 3]];
        const n = pts.length;
        ctx.beginPath();
        ctx.moveTo((pts[n - 1][0] + pts[0][0]) / 2, (pts[n - 1][1] + pts[0][1]) / 2);
        for (let i = 0; i < n; i++) {
          const a = pts[i], b = pts[(i + 1) % n];
          ctx.arcTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2]);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();

    ac._tagBox = { x: tagX, y: tagY, w: boxW, h: boxH };
  }

  // Sağ alt: kuledekiyle aynı rüzgar gülü
  function drawCornerWindRose(cx, cy, a) {
    const deg = (windDragDeg !== null) ? windDragDeg : (a.liveWindDir ?? a.windDir ?? 30);
    const kt = a.liveWindSpeed ?? a.windSpeed ?? 12;
    const rad = (d) => ((d - 90) * Math.PI) / 180;
    const at = (d, r) => [Math.cos(rad(d)) * r, Math.sin(rad(d)) * r];
    const line = (p, q, col, w) => { ctx.beginPath(); ctx.moveTo(...p); ctx.lineTo(...q); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke(); };
    ctx.save();
    ctx.translate(cx, cy);
    ctx.setLineDash([]);
    ctx.fillStyle = '#f3f4f6'; ctx.fillRect(-75, -75, 150, 150);
    ctx.beginPath(); ctx.arc(0, 0, 52, 0, Math.PI * 2); ctx.fillStyle = '#d7dbdf'; ctx.fill();
    ctx.fillStyle = '#111827'; ctx.font = 'bold 10px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let d = 30; d <= 360; d += 30) { ctx.fillText(String(d).padStart(3, '0'), ...at(d, 63)); line(at(d, 47), at(d, 52), '#000', 2); }
    line(at(213, 42), at(33, 42), '#111827', 4);
    line([0, 0], at(deg, 46), '#16a34a', 2);
    ctx.beginPath(); ctx.moveTo(...at(deg, 52)); ctx.lineTo(...at(deg - 5, 42)); ctx.lineTo(...at(deg + 5, 42)); ctx.closePath(); ctx.fillStyle = '#16a34a'; ctx.fill();
    const gust = a.windGustOn ? ` G${a.windGustSpeed}` : '';
    ctx.fillStyle = '#fff'; ctx.fillRect(-25, -9, 50, 18);
    ctx.fillStyle = '#111827'; ctx.fillText(`${Math.round(kt)}${gust} kt`, 0, 0);
    ctx.restore();
  }

  // ============================================================================
  // PİST İHLALİ (RUNWAY INCURSION) UYARISI
  // Pist doluyken (üzerinde uçak/araç var) başka biri piste girerse ya da
  // 2 NM içinde, pistle hizalı, alçak inişe gelirse uyarı çıkar.
  // ============================================================================
  const RWY_MARGIN_M = 6;
  const RWY_FINAL_ZONE_M = 2 * 1852;
  const rwyHolder = {};
  let activeIncursions = [];
  const reportedIncursions = new Set();
  let lastIncursionCheck = 0;

  function updateRunwayIncursions(nowMs) {
    if (nowMs - lastIncursionCheck < 200) return;
    lastIncursionCheck = nowMs;
    const found = [];
    const aircraftList = Array.from(renderAcMap.values()).filter((ac) => ac && !ac.crashed);

    for (const rwy of AIRPORT.RUNWAYS) {
      const half = rwy.width / 2 + RWY_MARGIN_M;
      const on = [];
      const finals = [];
      for (const ac of aircraftList) {
        const latOff = Math.abs(ac.y - rwy.y);
        if (latOff <= half && ac.x >= rwy.xStart && ac.x <= rwy.xEnd && ac.z <= 15) {
          on.push(ac);
          continue;
        }
        const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
        if (isVeh || ac.z <= 2.5 || (ac.altFt || 0) > 1800) continue;
        const hx = Math.cos(ac.headingRad);
        const hy = Math.sin(ac.headingRad);
        if (Math.abs(hy) > 0.42 || latOff > 150) continue;
        const approaching = hx > 0
          ? (ac.x < rwy.xStart && ac.x >= rwy.xStart - RWY_FINAL_ZONE_M)
          : (ac.x > rwy.xEnd && ac.x <= rwy.xEnd + RWY_FINAL_ZONE_M);
        if (approaching) finals.push(ac);
      }

      // Pisti ilk kullanan (holder) korunur; ayrılınca sıradaki devralır
      let holder = on.find((ac) => ac.id === rwyHolder[rwy.id]) || on[0] || null;
      rwyHolder[rwy.id] = holder ? holder.id : null;
      if (!holder) continue;

      const rwyName = `${rwy.thr03.name}/${rwy.thr21.name}`;
      for (const ac of on) {
        if (ac.id === holder.id) continue;
        found.push({
          key: `${rwy.id}|${ac.id}|ENTER`,
          offenderId: ac.id,
          text: `${rwyName}: ${ac.callsign} piste girdi — pist ${holder.callsign} tarafından dolu!`
        });
      }
      for (const ac of finals) {
        found.push({
          key: `${rwy.id}|${ac.id}|FINAL`,
          offenderId: ac.id,
          text: `${rwyName}: ${ac.callsign} inişe geldi — pist ${holder.callsign} tarafından dolu!`
        });
      }
    }

    activeIncursions = found;
    const activeKeys = new Set(found.map((f) => f.key));
    for (const f of found) {
      if (!reportedIncursions.has(f.key)) {
        reportedIncursions.add(f.key);
        showToast(`⚠ PİST İHLALİ — ${f.text}`, true);
      }
    }
    for (const k of Array.from(reportedIncursions)) {
      if (!activeKeys.has(k)) reportedIncursions.delete(k);
    }
  }

  function drawIncursionAlerts(W, nowMs) {
    if (!activeIncursions.length) return;
    const blink = Math.floor(nowMs / 450) % 2 === 0;
    ctx.save();
    ctx.setLineDash([]);

    // İhlal eden uçağın etrafına kırmızı halka
    for (const inc of activeIncursions) {
      const ac = renderAcMap.get(inc.offenderId);
      if (!ac) continue;
      const p = worldToScreen(ac.rx, ac.ry);
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 18, 0, Math.PI * 2);
      ctx.strokeStyle = blink ? '#ef4444' : '#fca5a5';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Üst orta uyarı bandı
    const lines = activeIncursions.slice(0, 3).map((i) => i.text);
    ctx.font = 'bold 13px Arial';
    const textW = Math.max(...lines.map((l) => ctx.measureText(l).width), ctx.measureText('⚠ PİST İHLALİ').width);
    const boxW = Math.min(W - 20, textW + 36);
    const boxH = 30 + lines.length * 18;
    const bx = W / 2 - boxW / 2;
    const by = 10;
    ctx.fillStyle = blink ? 'rgba(185, 28, 28, 0.95)' : 'rgba(127, 29, 29, 0.95)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 15px Arial';
    ctx.fillText('⚠ PİST İHLALİ', W / 2, by + 16);
    ctx.font = 'bold 13px Arial';
    lines.forEach((l, i) => ctx.fillText(l, W / 2, by + 36 + i * 18));
    ctx.restore();
  }

  function drawCornerExtras(a) {
    const lay = cornerLayout();
    const raining = !!(serverState.weather && serverState.weather.precip === 'RAIN');
    ctx.save();
    ctx.setLineDash([]);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Yağmur kısayolu: basılı (yağmur yağıyor) iken mavi ve çerçeveli
    const r = lay.rain;
    ctx.fillStyle = raining ? '#0ea5e9' : '#f3f4f6';
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.lineWidth = raining ? 2.5 : 1;
    ctx.strokeStyle = raining ? '#075985' : '#9ca3af';
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.font = '16px Arial, "Segoe UI Emoji", sans-serif';
    ctx.fillStyle = '#111827';
    ctx.fillText('🌧', r.x + r.w / 2, r.y + r.h / 2 + 1);

    // QNH ve saat kutuları
    const q = lay.qnh, t = lay.time;
    [[q, `QNH ${a.qnh ?? '----'}`], [t, `${(serverState.zTime && serverState.zTime.hhmmss) || '--:--:--'}`]].forEach(([b, txt]) => {
      ctx.fillStyle = '#f3f4f6';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#9ca3af';
      ctx.strokeRect(b.x, b.y, b.w, b.h);
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 12px Arial';
      ctx.fillText(txt, b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    });

    ctx.restore();
  }


  resizeCanvas();
  drawAdminWindRose(30, 12);
  refreshSpawnAutoFields();
  requestAnimationFrame(renderRadar);
})();;
    // Üst bar iki satıra geçince radar tuvalini yeniden boyutlandır
    if (window.ResizeObserver) new ResizeObserver(function () { window.dispatchEvent(new Event('resize')); }).observe(document.querySelector('.radar-stage'));
  ;
    if (new URLSearchParams(location.search).has('embed')) document.getElementById('linkOpenTower').addEventListener('click', function (e) {
      e.preventDefault();
      parent.postMessage('atc-kule', location.origin);
    });
  
