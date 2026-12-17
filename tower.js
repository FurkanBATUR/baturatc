/* tower.html sayfasının betiği. engine.js'den SONRA yüklenir. */
/**
 * ATC Control Tower 3D POV & Front ATIS Display (v4)
 * Features:
 *  - Proportional, high-visibility 3D models for:
 *      GLF4 (Gulfstream IV), GLF5 (Gulfstream V),
 *      BE20 (Beechcraft King Air 200), BE40 (Beechcraft 400),
 *      DH8D (Bombardier Dash 8), C172 (Cessna 172),
 *      B738, A320, A333 (Commercial Jets)
 *  - 6 Ground Vehicle & Person 3D models, Rain/Snow, Reflective Water Puddles, Crash Smoke/Fire
 *  - Unobstructed Taxiway Alpha sightline + 10x Binoculars + 42 km Draw Distance
 */
(function () {
  const AIRPORT = window.AIRPORT_DATA;
  const SIM = window.SIM_ENGINE;
  const canvas = document.getElementById('tower3dCanvas');
  const IS_TOUCH = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
  const wxCanvas = document.getElementById('weatherFxCanvas');
  const wxCtx = wxCanvas.getContext('2d');
  const labelsLayer = document.getElementById('acLabelsLayer');

  if (!gl) {
    alert('Tarayıcınızda WebGL desteği bulunamadı.');
    return;
  }

  // Dürbün: 1x–14x = 62°/x, 1x altı geniş açı (0.2x = 110°)
  const fovOfZoom = (z) => (z >= 1 ? 62 / z : 62 + ((1 - z) / 0.8) * 48);
  const zoomOfFov = (f) => (f <= 62 ? 62 / f : 1 - ((f - 62) / 48) * 0.8);

  const cam = {
    mode: 'tower', // 'tower' | 'birdseye'
    x: AIRPORT.TOWER.x,
    y: AIRPORT.TOWER.cabElevationM,
    z: AIRPORT.TOWER.y,
    targetX: AIRPORT.TOWER.x,
    targetY: AIRPORT.TOWER.cabElevationM,
    targetZ: AIRPORT.TOWER.y,
    towerElevM: AIRPORT.TOWER.cabElevationM,
    liftM: 0,
    liftTarget: 0,
    birdsEyeElevM: 1280,
    birdsEyeX: 0,
    birdsEyeZ: 280,
    yaw: 0,
    pitch: -0.18,
    fovDeg: 110,
    baseFov: 62
  };

  let showCallsignTags = false;
  const keysDown = new Set();

  let atis = {
    infoCode: 'A',
    windDir: 30,
    windSpeed: 12,
    windVariable: false,
    windVarSpan: 15,
    windGustOn: false,
    windGustSpeed: 22,
    liveWindDir: 30,
    liveWindSpeed: 12,
    temp: 19,
    dewPoint: 8,
    qnh: 1016,
    visibility: 9999
  };
  let displayWindDir = 30;
  let displayWindKt = 12;
  let weather = { precip: 'NONE', wetGround: false, reflectionsOn: true };
  let puddles = [];
  let constructionZones = [];
  let towerPermissions = { allowPovHeight: false, allowBirdsEye: false };
  let zTimeStr = '--:--';
  let seenTowerCrashId = 0;
  let crashBannerTimer = null;
  const acRenderMap = new Map();

  const urlRoom = new URLSearchParams(location.search).get('room');
  if (urlRoom) {
    const pill = document.getElementById('twrRoomPill');
    pill.textContent = `ODA: ${urlRoom.toUpperCase()}`;
    pill.classList.remove('hidden');
    const stLnk = document.getElementById('linkTowerStrips');
    if (stLnk) stLnk.href = `./strips.html?room=${encodeURIComponent(urlRoom)}`;
  }

  // ============================================================================
  // ATIS DISPLAY & 360° WIND ROSE RENDERER
  // ============================================================================

  function renderTowerAtis(zTimeObj) {
    const liveDirInt = Math.round(displayWindDir || atis.windDir || 360) || 360;
    const wdStr = atis.windVariable
      ? `VRB ${String(liveDirInt).padStart(3, '0')}°`
      : `${String(liveDirInt).padStart(3, '0')}°`;
    const gustBadge = atis.windGustOn ? ` G${atis.windGustSpeed || (atis.windSpeed + 10)}` : '';
    document.getElementById('atisWindDegText').textContent = `${wdStr}${gustBadge}`;
    document.getElementById('atisInfoBadge').textContent = `INFO ${atis.infoCode || 'A'}`;
    document.getElementById('valTemp').textContent = String(atis.temp).padStart(2, '0');
    document.getElementById('valDew').textContent = String(atis.dewPoint).padStart(2, '0');
    document.getElementById('valQnh').textContent = String(atis.qnh);
    document.getElementById('valVis').textContent = String(atis.visibility);
    if (zTimeObj && zTimeObj.hhmm) {
      zTimeStr = zTimeObj.hhmm;
    }
    document.getElementById('valZulu').textContent = zTimeStr;
    drawTowerWindCircle(displayWindDir, displayWindKt);
  }

  function drawTowerWindCircle(windDeg, windKt) {
    document.getElementById('awosT').textContent = Number(atis.temp).toFixed(1);
    document.getElementById('awosTd').textContent = Number(atis.dewPoint).toFixed(1);
    document.getElementById('awosQnh').textContent = Number(atis.qnh).toFixed(2);
    const rad = (d) => ((d - 90) * Math.PI) / 180;
    const at = (d, r) => [75 + Math.cos(rad(d)) * r, 75 + Math.sin(rad(d)) * r];
    ['roseL', 'roseR'].forEach((id) => {
      const g = document.getElementById(id).getContext('2d');
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.clearRect(0, 0, 150, 150);
      g.beginPath(); g.arc(75, 75, 52, 0, Math.PI * 2); g.fillStyle = '#d7dbdf'; g.fill();
      g.fillStyle = '#111827'; g.font = 'bold 10px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let d = 30; d <= 360; d += 30) g.fillText(String(d).padStart(3, '0'), ...at(d, 63));
      // Her 30 derecede küçük siyah çentik
      g.strokeStyle = '#000'; g.lineWidth = 2;
      for (let d = 30; d <= 360; d += 30) { g.beginPath(); g.moveTo(...at(d, 47)); g.lineTo(...at(d, 52)); g.stroke(); }
      g.beginPath(); g.moveTo(...at(213, 42)); g.lineTo(...at(33, 42)); g.strokeStyle = '#111827'; g.lineWidth = 4; g.stroke();
      // Rüzgar oku: tam derecenin üstünde ince gösterge
      g.beginPath(); g.moveTo(75, 75); g.lineTo(...at(windDeg, 46)); g.strokeStyle = '#16a34a'; g.lineWidth = 2; g.stroke();
      g.beginPath(); g.moveTo(...at(windDeg, 52)); g.lineTo(...at(windDeg - 5, 42)); g.lineTo(...at(windDeg + 5, 42)); g.closePath(); g.fillStyle = '#16a34a'; g.fill();
      const gust = atis.windGustOn ? ` G${atis.windGustSpeed}` : '';
      g.fillStyle = '#fff'; g.fillRect(50, 66, 50, 18);
      g.fillStyle = '#111827'; g.fillText(`${Math.round(windKt)}${gust} kt`, 75, 75);
    });
  }

  function computeLocalFallbackZulu() {
    const now = new Date();
    const zh = String((now.getHours() + 24 - 3) % 24).padStart(2, '0');
    const zm = String(now.getMinutes()).padStart(2, '0');
    return `${zh}:${zm}`;
  }
  zTimeStr = computeLocalFallbackZulu();
  renderTowerAtis({ hhmm: zTimeStr });

  // ============================================================================
  // UNIFIED NETWORK CONNECTION
  // ============================================================================
  const twrWsDot = document.getElementById('twrWsDot');
  const btnTowerWet = document.getElementById('btnTowerWet');
  const btnTowerRefl = document.getElementById('btnTowerRefl');

  function syncTowerSurfaceButtons() {
    const isWet = !!(weather && weather.wetGround);
    const reflOn = weather && typeof weather.reflectionsOn === 'boolean' ? weather.reflectionsOn : true;
    if (btnTowerWet) {
      btnTowerWet.classList.toggle('active', isWet);
      btnTowerWet.textContent = isWet ? '💧 Zemin: Islak' : '☀ Zemin: Kuru';
    }
    if (btnTowerRefl) {
      btnTowerRefl.classList.toggle('active', reflOn);
      btnTowerRefl.textContent = reflOn ? '✨ Yansıma: Açık' : '🚫 Yansıma: Kapalı';
    }
  }

  const towerNet = window.ATC_NET.createATCNetwork('tower', {
    onStatus(st) {
      twrWsDot.classList.toggle('connected', !!st.connected);
    },
    onMessage(msg) {
      if (msg.type !== 'STATE_UPDATE') return;
      atis = msg.atis;
      if (msg.weather) {
        weather = {
          precip: msg.weather.precip || 'NONE',
          wetGround: !!msg.weather.wetGround,
          reflectionsOn: typeof msg.weather.reflectionsOn === 'boolean' ? msg.weather.reflectionsOn : true
        };
        syncTowerSurfaceButtons();
      }
      if (Array.isArray(msg.puddles)) puddles = msg.puddles;
      if (Array.isArray(msg.constructionZones)) constructionZones = msg.constructionZones;
      if (msg.towerPermissions) applyTowerPermissions(msg.towerPermissions);
      if (msg.lastCrashEvent && msg.lastCrashEvent.id > seenTowerCrashId) {
        seenTowerCrashId = msg.lastCrashEvent.id;
        const banner = document.getElementById('towerCrashBanner');
        if (banner) {
          const cs = msg.lastCrashEvent.callsigns || [];
          banner.textContent = `💥 KAZA-KIRIM ALARMI: ${cs[0] || '?'} ↔ ${cs[1] || '?'} ÇARPIŞTI!`;
          banner.classList.remove('hidden');
          clearTimeout(crashBannerTimer);
          crashBannerTimer = setTimeout(() => banner.classList.add('hidden'), 6500);
        }
      }
      const rplBanner = document.getElementById('towerReplayBanner');
      if (rplBanner) {
        if (msg.replay && msg.replay.active) {
          const fmt = (sec) => {
            const s = Math.max(0, Math.floor(sec || 0));
            return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
          };
          rplBanner.textContent = `🎬 REPLAY ${msg.replay.playing ? '▶' : '⏸'} • ${fmt(msg.replay.currentTimeSec)} / ${fmt(msg.replay.totalDurationSec)} (${msg.replay.replaySpeed || 1}x)`;
          rplBanner.classList.remove('hidden');
        } else {
          rplBanner.classList.add('hidden');
        }
      }
      renderTowerAtis(msg.zTime);

      const seen = new Set();
      for (const ac of msg.aircraft) {
        seen.add(ac.id);
        const cur = acRenderMap.get(ac.id);
        if (!cur) {
          acRenderMap.set(ac.id, {
            ...ac,
            rx: ac.x,
            ry: ac.y,
            rz: ac.z,
            rHeading: ac.headingRad,
            rPitch: ac.pitchDeg || 0,
            rBank: ac.bankDeg || 0
          });
        } else {
          const jumpDist = Math.hypot(ac.x - cur.rx, ac.y - cur.ry, ac.z - cur.rz);
          Object.assign(cur, ac);
          if (jumpDist > 160) {
            cur.rx = ac.x;
            cur.ry = ac.y;
            cur.rz = ac.z;
            cur.rHeading = ac.headingRad;
            cur.rPitch = ac.pitchDeg || 0;
            cur.rBank = ac.bankDeg || 0;
          }
        }
      }
      for (const id of acRenderMap.keys()) {
        if (!seen.has(id)) {
          const stale = acRenderMap.get(id);
          if (stale && stale._domEl) stale._domEl.remove();
          if (stale && stale._beacon) stale._beacon.remove();
          acRenderMap.delete(id);
        }
      }
    }
  });

  // ============================================================================
  // CAMERA CONTROLS (360° Free Look + 10x Binocular Zoom)
  // ============================================================================
  let dragging = false;
  let lastMx = 0;
  let lastMy = 0;

  // Minecraft tarzı bakış: kule modunda tıklayınca imleç kilitlenir, fare nereye giderse ekran oraya döner (Esc ile çıkış)
  const lookLocked = () => document.pointerLockElement === canvas;
  const crosshair = document.createElement('div');
  crosshair.id = 'towerCrosshair';
  crosshair.style.cssText = 'position:fixed;left:50%;top:50%;width:11px;height:11px;transform:translate(-50%,-50%);pointer-events:none;z-index:5;display:none;'
    + 'background:linear-gradient(#fff,#fff) center/1px 100% no-repeat,linear-gradient(#fff,#fff) center/100% 1px no-repeat;'
    + 'filter:drop-shadow(0 0 1px #000);opacity:.9;';
  document.body.appendChild(crosshair);
  document.addEventListener('pointerlockchange', () => {
    crosshair.style.display = lookLocked() ? 'block' : 'none';
    dragging = false;
  });

  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 0 && cam.mode !== 'birdseye' && !lookLocked() && canvas.requestPointerLock) {
      canvas.requestPointerLock();
      return;
    }
    if (e.button === 0 || e.button === 2) {
      dragging = true;
      lastMx = e.clientX;
      lastMy = e.clientY;
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  let dragBtn = 0;
  canvas.addEventListener('mousedown', (e) => { dragBtn = e.button; });

  window.addEventListener('mousemove', (e) => {
    if (lookLocked() && cam.mode !== 'birdseye') {
      const s = 0.0032 * (cam.fovDeg / cam.baseFov);
      cam.yaw -= e.movementX * s;
      cam.pitch = Math.max(-1.15, Math.min(0.95, cam.pitch - e.movementY * s));
      updateTopHud();
      return;
    }
    if (!dragging) return;
    const dx = e.clientX - lastMx;
    const dy = e.clientY - lastMy;
    lastMx = e.clientX;
    lastMy = e.clientY;

    if (cam.mode === 'birdseye' && dragBtn === 0) {
      // Left-drag pans horizontally over the airfield in Bird's-Eye Vision!
      const panScale = (cam.birdsEyeElevM / 550) * (cam.fovDeg / cam.baseFov);
      const cosY = Math.cos(cam.yaw);
      const sinY = Math.sin(cam.yaw);
      cam.birdsEyeX -= (dx * cosY + dy * sinY) * panScale;
      cam.birdsEyeZ -= (-dx * sinY + dy * cosY) * panScale;
      cam.birdsEyeX = Math.max(-5500, Math.min(5500, cam.birdsEyeX));
      cam.birdsEyeZ = Math.max(-4500, Math.min(4500, cam.birdsEyeZ));
      cam.targetX = cam.birdsEyeX;
      cam.targetZ = cam.birdsEyeZ;
      return;
    }

    const sens = 0.0032 * (cam.fovDeg / cam.baseFov);
    cam.yaw += dx * sens;
    const minPitch = cam.mode === 'birdseye' ? -1.52 : -1.15;
    cam.pitch = Math.max(minPitch, Math.min(0.95, cam.pitch + dy * sens));
  });

  window.addEventListener('mouseup', () => (dragging = false));

  let pinchDist0 = 0;
  let pinchFov0 = 62;

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (e.touches.length === 1) {
      dragging = true;
      lastMx = e.touches[0].clientX;
      lastMy = e.touches[0].clientY;
    } else if (e.touches.length >= 2) {
      dragging = false;
      pinchDist0 = Math.max(10, Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      ));
      pinchFov0 = cam.fovDeg;
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    if (dragging && e.touches.length === 1) {
      const dx = e.touches[0].clientX - lastMx;
      const dy = e.touches[0].clientY - lastMy;
      lastMx = e.touches[0].clientX;
      lastMy = e.touches[0].clientY;
      const sens = 0.0042 * (cam.fovDeg / cam.baseFov);
      cam.yaw -= dx * sens;
      cam.pitch = Math.max(-1.05, Math.min(0.95, cam.pitch - dy * sens));
      updateTopHud();
    } else if (e.touches.length >= 2 && pinchDist0 > 0) {
      const dist = Math.max(10, Math.hypot(
        e.touches[1].clientX - e.touches[0].clientX,
        e.touches[1].clientY - e.touches[0].clientY
      ));
      const newFov = Math.max(62 / 14, Math.min(110, pinchFov0 * (pinchDist0 / dist)));
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (newFov !== cam.fovDeg) zoomTowardCursor(midX, midY, newFov);
      cam.fovDeg = newFov;
      updateTopHud();
    }
  }, { passive: false });

  canvas.addEventListener('touchend', (e) => {
    if (e.touches.length === 0) {
      dragging = false;
      pinchDist0 = 0;
    }
  });

  // Fare imlecinin altındaki noktayı zoom sırasında sabit tutar (imlece doğru zoom)
  function zoomTowardCursor(clientX, clientY, newFov) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const aspect = canvas.width / Math.max(1, canvas.height);
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / rect.height) * 2;
    const tOld = Math.tan((cam.fovDeg * Math.PI) / 360);
    const tNew = Math.tan((newFov * Math.PI) / 360);

    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const f = [-sy * cp, sp, -cy * cp];
    const r = [cy, 0, -sy];
    const u = [sy * sp, cp, cy * sp];
    const ax = nx * tOld * aspect, ay = ny * tOld;
    const rayOld = [
      f[0] + ax * r[0] + ay * u[0],
      f[1] + ax * r[1] + ay * u[1],
      f[2] + ax * r[2] + ay * u[2]
    ];

    if (cam.mode === 'birdseye') {
      // Kuş bakışı: kamera yönü sabit, imlecin altındaki zemin noktası sabit kalacak şekilde kaydır
      const eye = [cam.birdsEyeX, cam.birdsEyeElevM, cam.birdsEyeZ];
      const bx = nx * tNew * aspect, by = ny * tNew;
      const rayNew = [
        f[0] + bx * r[0] + by * u[0],
        f[1] + bx * r[1] + by * u[1],
        f[2] + bx * r[2] + by * u[2]
      ];
      if (rayOld[1] >= -1e-4 || rayNew[1] >= -1e-4) return;
      const t0 = -eye[1] / rayOld[1];
      const t1 = -eye[1] / rayNew[1];
      const gx0 = eye[0] + rayOld[0] * t0, gz0 = eye[2] + rayOld[2] * t0;
      const gx1 = eye[0] + rayNew[0] * t1, gz1 = eye[2] + rayNew[2] * t1;
      cam.birdsEyeX = Math.max(-5500, Math.min(5500, cam.birdsEyeX + (gx0 - gx1)));
      cam.birdsEyeZ = Math.max(-4500, Math.min(4500, cam.birdsEyeZ + (gz0 - gz1)));
      cam.targetX = cam.birdsEyeX;
      cam.targetZ = cam.birdsEyeZ;
      return;
    }

    // Kule POV: kamera sabit, bakış yönünü imlecin altındaki yön sabit kalacak şekilde döndür
    const len = Math.hypot(rayOld[0], rayOld[1], rayOld[2]);
    const d = [rayOld[0] / len, rayOld[1] / len, rayOld[2] / len];
    const bx = nx * tNew * aspect, by = ny * tNew;
    const cl = Math.hypot(bx, by, 1);
    const cR = bx / cl, cU = by / cl, cF = 1 / cl;
    const m = Math.hypot(cU, cF);
    const phi = Math.atan2(cU, cF);
    let newPitch = Math.asin(Math.max(-1, Math.min(1, d[1] / m))) - phi;
    newPitch = Math.max(-1.15, Math.min(0.95, newPitch));
    const B = cU * Math.sin(newPitch) - cF * Math.cos(newPitch);
    cam.yaw = Math.atan2(d[0], d[2]) - Math.atan2(cR, B);
    cam.pitch = newPitch;
  }

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.13 : 1 / 1.13;
    const newFov = Math.max(62 / 14, Math.min(110, cam.fovDeg * factor));
    if (newFov !== cam.fovDeg) {
      if (lookLocked()) zoomTowardCursor(window.innerWidth / 2, window.innerHeight / 2, newFov);
      else zoomTowardCursor(e.clientX, e.clientY, newFov);
    }
    cam.fovDeg = newFov;
    updateTopHud();
  }, { passive: false });

  const povElevDock = document.getElementById('povElevDock');
  const inpPovElev = document.getElementById('inpPovElev');
  const lblPovElevVal = document.getElementById('lblPovElevVal');
  const lblPovModeTitle = document.getElementById('lblPovModeTitle');
  const btnBirdsEye = document.getElementById('btnBirdsEye');
  const controlsHintEl = document.getElementById('controlsHint');

  function applyTowerPermissions(perms) {
    const prevHeight = !!towerPermissions.allowPovHeight;
    const prevBirds = !!towerPermissions.allowBirdsEye;
    towerPermissions = {
      allowPovHeight: !!(perms && perms.allowPovHeight),
      allowBirdsEye: !!(perms && perms.allowBirdsEye)
    };

    if (povElevDock) {
      povElevDock.classList.toggle('hidden', !towerPermissions.allowPovHeight);
    }
    if (btnBirdsEye) {
      btnBirdsEye.classList.toggle('hidden', !towerPermissions.allowBirdsEye);
    }

    // If admin revokes Bird's-Eye while controller is using it, smoothly return to Tower POV
    if (!towerPermissions.allowBirdsEye && cam.mode === 'birdseye') {
      setCameraMode('tower');
    }

    // If admin revokes POV height control, smoothly reset elevation back to standard defaults
    if (prevHeight && !towerPermissions.allowPovHeight) {
      cam.towerElevM = AIRPORT.TOWER.cabElevationM;
      cam.birdsEyeElevM = 1280;
      cam.targetY = cam.mode === 'birdseye' ? cam.birdsEyeElevM : cam.towerElevM;
    }

    if (controlsHintEl) {
      let hint = '🖱 Sürükle / Kaydır: <b>360° Bakış</b> &nbsp;|&nbsp; Tekerlek: <b>Dürbün (1x–10x)</b>';
      if (towerPermissions.allowBirdsEye) hint += ' &nbsp;|&nbsp; <b>B</b>: Kuşbakışı';
      if (towerPermissions.allowPovHeight) hint += ' &nbsp;|&nbsp; Sağ Bar: <b>POV Yükseklik</b>';
      controlsHintEl.innerHTML = hint;
    }

    if (prevHeight !== towerPermissions.allowPovHeight || prevBirds !== towerPermissions.allowBirdsEye) {
      syncPovElevationDock();
      updateTopHud();
    }
  }

  function syncPovElevationDock() {
    if (!inpPovElev) return;
    if (povElevDock) {
      povElevDock.classList.toggle('hidden', !towerPermissions.allowPovHeight);
    }
    if (btnBirdsEye) {
      btnBirdsEye.classList.toggle('hidden', !towerPermissions.allowBirdsEye);
      btnBirdsEye.classList.toggle('active', cam.mode === 'birdseye');
      btnBirdsEye.textContent = cam.mode === 'birdseye' ? '🗼 Kule POV' : '🦅 Kuşbakışı';
    }
    if (cam.mode === 'birdseye') {
      inpPovElev.min = '300';
      inpPovElev.max = '3500';
      inpPovElev.step = '25';
      inpPovElev.value = String(Math.round(cam.birdsEyeElevM));
      lblPovElevVal.textContent = `${Math.round(cam.birdsEyeElevM)}m`;
      lblPovModeTitle.textContent = 'KUŞBAK';
    } else {
      inpPovElev.min = '35';
      inpPovElev.max = '260';
      inpPovElev.step = '2';
      inpPovElev.value = String(Math.round(cam.towerElevM));
      lblPovElevVal.textContent = `${Math.round(cam.towerElevM)}m`;
      lblPovModeTitle.textContent = 'POV YÜK';
    }
  }

  function setCameraMode(mode) {
    if (mode === 'birdseye' && !towerPermissions.allowBirdsEye) {
      return;
    }
    cam.mode = mode === 'birdseye' ? 'birdseye' : 'tower';
    if (cam.mode === 'birdseye' && document.pointerLockElement) document.exitPointerLock();
    if (cam.mode === 'birdseye') {
      cam.targetX = cam.birdsEyeX;
      cam.targetY = cam.birdsEyeElevM;
      cam.targetZ = cam.birdsEyeZ;
      cam.yaw = 0;
      cam.pitch = -1.24;
      cam.fovDeg = 64;
    } else {
      cam.targetX = AIRPORT.TOWER.x;
      cam.targetY = cam.towerElevM;
      cam.targetZ = AIRPORT.TOWER.y;
      cam.yaw = 0;
      cam.pitch = -0.18;
      cam.fovDeg = 110;
    }
    syncPovElevationDock();
    if (typeof updateLiftVisibility === 'function') updateLiftVisibility();
    updateTopHud();
  }

  function applyElevationFromSlider(val) {
    if (!towerPermissions.allowPovHeight) return;
    if (cam.mode === 'birdseye') {
      cam.birdsEyeElevM = Math.max(300, Math.min(3500, Number(val) || 1280));
      cam.targetY = cam.birdsEyeElevM;
    } else {
      cam.towerElevM = Math.max(35, Math.min(260, Number(val) || AIRPORT.TOWER.cabElevationM));
      cam.targetY = cam.towerElevM;
    }
    syncPovElevationDock();
    updateTopHud();
  }

  if (inpPovElev) {
    inpPovElev.addEventListener('input', () => applyElevationFromSlider(inpPovElev.value));
  }
  document.getElementById('btnPovUp').addEventListener('click', () => {
    const step = cam.mode === 'birdseye' ? 200 : 18;
    applyElevationFromSlider((cam.mode === 'birdseye' ? cam.birdsEyeElevM : cam.towerElevM) + step);
  });
  document.getElementById('btnPovDown').addEventListener('click', () => {
    const step = cam.mode === 'birdseye' ? 200 : 18;
    applyElevationFromSlider((cam.mode === 'birdseye' ? cam.birdsEyeElevM : cam.towerElevM) - step);
  });
  if (btnBirdsEye) {
    btnBirdsEye.addEventListener('click', () => setCameraMode(cam.mode === 'birdseye' ? 'tower' : 'birdseye'));
  }
  syncPovElevationDock();

  // Yükselme ibresi: kule POV'da bulunduğun konumdan yavaşça yukarı çıkar
  const LIFT_MAX_M = 900;
  const liftDock = document.getElementById('liftDock');
  const inpLift = document.getElementById('inpLift');
  const lblLiftVal = document.getElementById('lblLiftVal');
  if (inpLift) {
    inpLift.addEventListener('input', () => {
      cam.liftTarget = (Number(inpLift.value) / 100) * LIFT_MAX_M;
      cam.liftM = cam.liftTarget;
      cam.y = cam.targetY = cam.towerElevM + cam.liftM; // anında
      if (lblLiftVal) lblLiftVal.textContent = `+${Math.round(cam.liftTarget)}m`;
    });
  }
  function updateLiftVisibility() {
    if (liftDock) liftDock.classList.toggle('hidden', cam.mode === 'birdseye');
  }
  updateLiftVisibility();

  window.addEventListener('keydown', (e) => {
    keysDown.add(e.code);
    if (!e.repeat && (e.code === 'KeyG' || e.code === 'KeyF')) {
      const z = Math.round(zoomOfFov(cam.fovDeg) * 10) / 10;
      cam.fovDeg = fovOfZoom(e.code === 'KeyG' ? Math.min(14, z + 1.5) : Math.max(0.2, z - 2));
      updateTopHud();
    }
    if (e.code === 'KeyV') document.getElementById('btnResetPov').click();
    if (e.code === 'KeyR') {
      if (cam.mode === 'birdseye') {
        cam.birdsEyeX = 0;
        cam.birdsEyeZ = 280;
        cam.birdsEyeElevM = 1280;
        setCameraMode('birdseye');
      } else {
        cam.towerElevM = AIRPORT.TOWER.cabElevationM;
        setCameraMode('tower');
      }
    } else if (e.code === 'KeyB') {
      setCameraMode(cam.mode === 'birdseye' ? 'tower' : 'birdseye');
    } else if (e.code === 'KeyL') {
      toggleLabels();
    }
  });
  window.addEventListener('keyup', (e) => keysDown.delete(e.code));

  document.getElementById('btnResetPov').addEventListener('click', () => {
    if (cam.mode === 'birdseye') {
      cam.birdsEyeX = 0;
      cam.birdsEyeZ = 280;
      cam.birdsEyeElevM = 1280;
      setCameraMode('birdseye');
    } else {
      cam.towerElevM = AIRPORT.TOWER.cabElevationM;
      setCameraMode('tower');
    }
  });

  function toggleLabels() {
    showCallsignTags = !showCallsignTags;
    const btn = document.getElementById('btnToggleTags');
    btn.textContent = `🏷 Etiket: ${showCallsignTags ? 'Açık' : 'Kapalı'}`;
    btn.classList.toggle('active', showCallsignTags);
    if (!showCallsignTags) labelsLayer.innerHTML = '';
  }
  document.getElementById('btnToggleTags').addEventListener('click', toggleLabels);
  if (btnTowerWet) {
    btnTowerWet.addEventListener('click', () => {
      const nextWet = !(weather && weather.wetGround);
      weather.wetGround = nextWet;
      syncTowerSurfaceButtons();
      towerNet.send({ type: 'SET_WEATHER', wetGround: nextWet });
    });
  }
  if (btnTowerRefl) {
    btnTowerRefl.addEventListener('click', () => {
      const nextRefl = !(weather && weather.reflectionsOn);
      weather.reflectionsOn = nextRefl;
      syncTowerSurfaceButtons();
      towerNet.send({ type: 'SET_WEATHER', reflectionsOn: nextRefl });
    });
  }
  syncTowerSurfaceButtons();

  // ATIS monitörü dünyada sabit durur: Merkez bakışında alt ortada, başka yöne dönünce görüş dışında kalır
  function placeAtisMonitor() {
    const el = document.querySelector('.atis-desk-unit');
    const basis = (yaw, pitch) => {
      const f = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
      const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      return [r, u, f];
    };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // ATIS ekranı ekrana sabit: kamera nereye dönerse dönsün (ve zoom ne olursa olsun) aynı yerde, pistin altında kalır
    const [r0, u0, f0] = basis(0, -0.18);
    const [r, u, f] = [r0, u0, f0];
    const W = el.offsetWidth, H = el.offsetHeight;
    const hw = 1.15, hh = hw * H / W, tilt = 0; // 0 = ekrana dümdüz (yatık değil)
    const k = window.innerHeight / 2 / Math.tan((110 * Math.PI) / 360);
    // köşeler: sol üst, sağ üst, sağ alt, sol alt
    const pts = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([s, v]) => {
      const a = s * hw, b = (-1.36 + hh) + v * hh * Math.cos(tilt), c = 1 + v * hh * Math.sin(tilt);
      const P = [0, 1, 2].map((i) => r0[i] * a + u0[i] * b + f0[i] * c);
      const z = dot(P, f);
      return z > 0.05 ? [window.innerWidth / 2 + (dot(P, r) / z) * k, window.innerHeight / 2 - (dot(P, u) / z) * k] : null;
    });
    if (cam.mode !== 'tower' || pts.includes(null)) { el.style.visibility = 'hidden'; return; }
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = pts;
    const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
    const den = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
    const m = [(x1 - x0 + g * x1) / W, (y1 - y0 + g * y1) / W, 0, g / W,
      (x3 - x0 + h * x3) / H, (y3 - y0 + h * y3) / H, 0, h / H,
      0, 0, 1, 0, x0, y0, 0, 1];
    el.style.transform = `matrix3d(${m.join(',')})`;
    el.style.visibility = 'visible';
  }

  function updateTopHud() {
    const fx = -Math.sin(cam.yaw);
    const fy = -Math.cos(cam.yaw);
    let sector = 'AIRFIELD';
    if (fy < -0.55) sector = 'WEST';
    else if (fy > 0.55) sector = 'EAST';
    else if (fx < -0.55) sector = 'SOUTH';
    else if (fx > 0.55) sector = 'NORTH';

    const modeTag = cam.mode === 'birdseye' ? `🦅 KUŞBAKIŞI ${Math.round(cam.y)}m` : sector;
    document.getElementById('towerHdgReadout').textContent = modeTag;
    const zoom = zoomOfFov(cam.fovDeg).toFixed(1);
    document.getElementById('towerZoomReadout').textContent = `DÜRBÜN ${zoom}x`;
  }
  (function () {
    const hdg = document.getElementById('towerHdgReadout');
    if (hdg) hdg.style.fontSize = (parseFloat(getComputedStyle(hdg).fontSize) * 1.5) + 'px';
  })();
  updateTopHud();

  // ============================================================================
  // RAIN & SNOW PRECIPITATION CANVAS OVERLAY
  // ============================================================================
  const precipParticles = [];
  for (let i = 0; i < 250; i++) {
    precipParticles.push({
      x: Math.random(),
      y: Math.random(),
      spd: 0.5 + Math.random() * 0.85,
      size: 1 + Math.random() * 2.5,
      phase: Math.random() * Math.PI * 2
    });
  }

  function renderWeatherOverlay(dt, nowMs) {
    const W = wxCanvas.width;
    const H = wxCanvas.height;
    wxCtx.clearRect(0, 0, W, H);

    if (!weather || weather.precip === 'NONE') return;

    if (weather.precip === 'RAIN') {
      wxCtx.strokeStyle = 'rgba(186, 224, 255, 0.52)';
      wxCtx.lineWidth = 1.3;
      wxCtx.beginPath();
      const windDrift = (atis.windSpeed || 10) * 0.004;
      for (let i = 0; i < precipParticles.length; i++) {
        const p = precipParticles[i];
        p.y += dt * (1.25 + p.spd * 0.9);
        p.x += dt * windDrift;
        if (p.y > 1.05) {
          p.y = -0.05;
          p.x = Math.random();
        }
        if (p.x > 1.05) p.x -= 1.1;
        const sx = p.x * W;
        const sy = p.y * H;
        const len = 14 + p.spd * 16;
        wxCtx.moveTo(sx, sy);
        wxCtx.lineTo(sx + windDrift * 45, sy + len);
      }
      wxCtx.stroke();
    } else if (weather.precip === 'SNOW') {
      wxCtx.fillStyle = 'rgba(248, 250, 252, 0.82)';
      const windDrift = (atis.windSpeed || 8) * 0.002;
      for (let i = 0; i < 210; i++) {
        const p = precipParticles[i];
        p.y += dt * (0.14 + p.spd * 0.16);
        p.x += dt * (windDrift + Math.sin(nowMs * 0.0015 + p.phase) * 0.03);
        if (p.y > 1.03) {
          p.y = -0.03;
          p.x = Math.random();
        }
        if (p.x > 1.03) p.x -= 1.06;
        if (p.x < -0.03) p.x += 1.06;
        wxCtx.beginPath();
        wxCtx.arc(p.x * W, p.y * H, p.size * 1.15, 0, Math.PI * 2);
        wxCtx.fill();
      }
    }
  }

  // ============================================================================
  // 3D MATRIX MATH & WEBGL SHADERS
  // ============================================================================
  function mat4Identity() {
    return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function mat4LookDirection(eyeX, eyeY, eyeZ, yaw, pitch) {
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const fx = -sinY * cosP;
    const fy = sinP;
    const fz = -cosY * cosP;

    const rx = cosY;
    const ry = 0;
    const rz = -sinY;

    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;

    return new Float32Array([
      rx, ux, -fx, 0,
      ry, uy, -fy, 0,
      rz, uz, -fz, 0,
      -(rx * eyeX + ry * eyeY + rz * eyeZ),
      -(ux * eyeX + uy * eyeY + uz * eyeZ),
      fx * eyeX + fy * eyeY + fz * eyeZ,
      1
    ]);
  }

  function mat4AircraftTransform(x, y, z, chartHeadingRad, pitchDeg, bankDeg, scale = 1) {
    const ch = Math.cos(chartHeadingRad);
    const sh = Math.sin(chartHeadingRad);
    const cp = Math.cos((pitchDeg * Math.PI) / 180);
    const sp = Math.sin((pitchDeg * Math.PI) / 180);
    const cb = Math.cos((bankDeg * Math.PI) / 180);
    const sb = Math.sin((bankDeg * Math.PI) / 180);

    const fx = ch * cp;
    const fy = sp;
    const fz = sh * cp;

    const r0x = -sh;
    const r0y = 0;
    const r0z = ch;

    const u0x = r0y * fz - r0z * fy;
    const u0y = r0z * fx - r0x * fz;
    const u0z = r0x * fy - r0y * fx;

    const rx = r0x * cb - u0x * sb;
    const ry = r0y * cb - u0y * sb;
    const rz = r0z * cb - u0z * sb;

    const ux = u0x * cb + r0x * sb;
    const uy = u0y * cb + r0y * sb;
    const uz = u0z * cb + r0z * sb;

    return new Float32Array([
      fx * scale, fy * scale, fz * scale, 0,
      ux * scale, uy * scale, uz * scale, 0,
      rx * scale, ry * scale, rz * scale, 0,
      x, y, z, 1
    ]);
  }

  function mat4TranslateScale(x, y, z, sx, sy, sz) {
    return new Float32Array([
      sx, 0, 0, 0,
      0, sy, 0, 0,
      0, 0, sz, 0,
      x, y, z, 1
    ]);
  }

  // Exact planar shadow projection matrix onto horizontal plane y = yPlane from overhead sun direction (lx, ly, lz)
  function mat4PlanarShadow(yPlane, lx, ly, lz) {
    const kx = lx / ly;
    const kz = lz / ly;
    return new Float32Array([
      1, 0, 0, 0,
      -kx, 0, -kz, 0,
      0, 0, 1, 0,
      kx * yPlane, yPlane, kz * yPlane, 1
    ]);
  }

  // Exact planar mirror matrix about horizontal plane y = yPlane (y' = 2*yPlane - y) for wet-ground reflections!
  function mat4MirrorY(yPlane) {
    return new Float32Array([
      1, 0, 0, 0,
      0, -1, 0, 0,
      0, 0, 1, 0,
      0, 2 * yPlane, 0, 1
    ]);
  }

  const VS_SRC = `
    attribute vec3 aPos;
    attribute vec3 aNorm;
    attribute vec4 aColor;
    attribute vec2 aUV;

    uniform mat4 uViewProj;
    uniform mat4 uModel;

    varying vec3 vWorldPos;
    varying vec3 vNorm;
    varying vec4 vColor;
    varying vec2 vUV;

    void main() {
      vec4 wp = uModel * vec4(aPos, 1.0);
      vWorldPos = wp.xyz;
      vNorm = mat3(uModel) * aNorm;
      vColor = aColor;
      vUV = aUV;
      gl_Position = uViewProj * wp;
    }
  `;

  const FS_SRC = `
    precision mediump float;

    varying vec3 vWorldPos;
    varying vec3 vNorm;
    varying vec4 vColor;
    varying vec2 vUV;

    uniform vec3 uCamPos;
    uniform float uVisMeters;
    uniform float uUseTex;
    uniform float uUnlit;
    uniform float uOvercast;
    uniform float uShadowAlpha;
    uniform float uWetGround;
    uniform float uReflectPass;
    uniform float uFresnelR0;
    uniform sampler2D uTex;

    void main() {
      // In mirrored reflection pass, discard any fragment that pokes above the ground plane!
      if (uReflectPass > 0.5 && vWorldPos.y > 0.19) {
        discard;
      }

      float dist = length(vWorldPos - uCamPos);
      float effVis = uVisMeters >= 9500.0 ? 28500.0 : max(180.0, uVisMeters * 1.45);
      float fogFactor = clamp(1.0 - exp(-pow(dist / effVis, 1.55)), 0.0, 1.0);

      // Exact projected ground silhouette shadow pass (overhead sun)
      if (uShadowAlpha > 0.001) {
        float sAlpha = uShadowAlpha * (1.0 - 0.55 * uOvercast) * (1.0 - fogFactor);
        gl_FragColor = vec4(0.04, 0.06, 0.09, sAlpha);
        return;
      }

      vec4 base = vColor;
      if (uUseTex > 0.5) {
        vec4 texCol = texture2D(uTex, vUV);
        if (texCol.a < 0.06) discard;
        base *= texCol;
      }

      vec3 litColor;
      float outAlpha = base.a;
      vec3 N = normalize(vNorm);
      vec3 V = normalize(uCamPos - vWorldPos);

      if (uUnlit > 0.5) {
        litColor = base.rgb;
      } else {
        // Flip normal Y in reflection pass so mirrored surfaces match original daylight shading!
        vec3 shadeN = uReflectPass > 0.5 ? normalize(vec3(N.x, -N.y, N.z)) : N;
        vec3 sunDir = normalize(vec3(0.22, 0.94, 0.24));
        vec3 H = normalize(sunDir + V);

        vec3 surfColor = base.rgb;
        if (uUseTex < 0.5 && shadeN.y > 0.92 && dist < 4200.0 && uReflectPass < 0.5) {
          float g1 = sin(vWorldPos.x * 0.17 + cos(vWorldPos.z * 0.19) * 2.1);
          float g2 = sin(vWorldPos.x * 0.63 - vWorldPos.z * 0.57);
          float fade = clamp(1.0 - dist / 4200.0, 0.0, 1.0);
          surfColor *= (1.0 + (g1 * 0.018 + g2 * 0.010) * fade);
        }

        // Wet tarmac physically darkens porous asphalt/concrete & boosts glossy specular sheen!
        float isWetSurf = (uWetGround > 0.5 && shadeN.y > 0.92 && uReflectPass < 0.5) ? 1.0 : 0.0;
        if (isWetSurf > 0.5) {
          surfColor *= 0.68;
        }

        float sunVis = 1.0 - 0.40 * uOvercast;
        float ndl = max(dot(shadeN, sunDir), 0.0) * sunVis;
        vec3 hemiBounce = mix(vec3(0.62, 0.65, 0.68), vec3(0.86, 0.92, 0.99), shadeN.y * 0.5 + 0.5);
        vec3 sunLight = vec3(1.02, 0.99, 0.93) * (ndl * 0.42);

        float specPow = isWetSurf > 0.5 ? 64.0 : (shadeN.y > 0.92 ? 26.0 : 48.0);
        float specStrength = isWetSurf > 0.5 ? 0.30 : (shadeN.y > 0.92 ? (0.04 + 0.08 * uOvercast) : 0.15);
        float spec = pow(max(dot(shadeN, H), 0.0), specPow) * specStrength * sunVis;

        litColor = surfColor * (hemiBounce * 0.78 + sunLight) + vec3(1.0, 0.99, 0.95) * spec;
      }

      // Subtle height-attenuation & wet ripple tint during reflection pass
      if (uReflectPass > 0.5) {
        float hFade = clamp(exp(-max(0.0, 0.16 - vWorldPos.y) * 0.012), 0.25, 1.0);
        float ripple = 0.95 + 0.05 * sin(vWorldPos.x * 0.85 + vWorldPos.z * 0.73);
        litColor = mix(vec3(0.14, 0.18, 0.23), litColor * ripple, hFade);
      }

      // Physically-based Schlick Fresnel transparency on wet pavement when reflections are active!
      if (uFresnelR0 > 0.001 && uReflectPass < 0.5) {
        float cosTheta = max(dot(N, V), 0.0);
        float fresnel = uFresnelR0 + (1.0 - uFresnelR0) * pow(1.0 - cosTheta, 3.6);
        // Subtle wet-film variation across tarmac
        float film = 0.88 + 0.12 * sin(vWorldPos.x * 0.09 + cos(vWorldPos.z * 0.11) * 1.7);
        float reflStrength = clamp(fresnel * 0.74 * film, 0.08, 0.64);
        outAlpha = base.a * (1.0 - reflStrength);
      }

      vec3 clearFog = vec3(0.68, 0.80, 0.91);
      vec3 wxFog = vec3(0.60, 0.66, 0.72);
      vec3 fogColor = mix(clearFog, wxFog, max(uOvercast, clamp(1.0 - uVisMeters / 6000.0, 0.0, 1.0)));
      gl_FragColor = vec4(mix(litColor, fogColor, fogFactor), outAlpha);
    }
  `;

  function compileShader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  }

  const prog = gl.createProgram();
  gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VS_SRC));
  gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FS_SRC));
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const loc = {
    aPos: gl.getAttribLocation(prog, 'aPos'),
    aNorm: gl.getAttribLocation(prog, 'aNorm'),
    aColor: gl.getAttribLocation(prog, 'aColor'),
    aUV: gl.getAttribLocation(prog, 'aUV'),
    uViewProj: gl.getUniformLocation(prog, 'uViewProj'),
    uModel: gl.getUniformLocation(prog, 'uModel'),
    uCamPos: gl.getUniformLocation(prog, 'uCamPos'),
    uVisMeters: gl.getUniformLocation(prog, 'uVisMeters'),
    uUseTex: gl.getUniformLocation(prog, 'uUseTex'),
    uUnlit: gl.getUniformLocation(prog, 'uUnlit'),
    uOvercast: gl.getUniformLocation(prog, 'uOvercast'),
    uShadowAlpha: gl.getUniformLocation(prog, 'uShadowAlpha'),
    uWetGround: gl.getUniformLocation(prog, 'uWetGround'),
    uReflectPass: gl.getUniformLocation(prog, 'uReflectPass'),
    uFresnelR0: gl.getUniformLocation(prog, 'uFresnelR0'),
    uTex: gl.getUniformLocation(prog, 'uTex')
  };

  class MeshBuilder {
    constructor() {
      this.verts = [];
    }
    pushVert(x, y, z, nx, ny, nz, r, g, b, a = 1, u = 0, v = 0) {
      this.verts.push(x, y, z, nx, ny, nz, r, g, b, a, u, v);
    }
    addTri(p1, p2, p3, n, col, uv1 = [0, 0], uv2 = [0, 0], uv3 = [0, 0]) {
      const [r, g, b, a = 1] = col;
      this.pushVert(p1[0], p1[1], p1[2], n[0], n[1], n[2], r, g, b, a, uv1[0], uv1[1]);
      this.pushVert(p2[0], p2[1], p2[2], n[0], n[1], n[2], r, g, b, a, uv2[0], uv2[1]);
      this.pushVert(p3[0], p3[1], p3[2], n[0], n[1], n[2], r, g, b, a, uv3[0], uv3[1]);
    }
    addQuad(p1, p2, p3, p4, n, col, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      this.addTri(p1, p2, p3, n, col, uvs[0], uvs[1], uvs[2]);
      this.addTri(p1, p3, p4, n, col, uvs[0], uvs[2], uvs[3]);
    }
    addBox(cx, cy, cz, sx, sy, sz, col) {
      const hx = sx * 0.5;
      const hy = sy * 0.5;
      const hz = sz * 0.5;
      this.addQuad([cx - hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx + hx, cy + hy, cz - hz], [0, 1, 0], col);
      this.addQuad([cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz + hz], [cx - hx, cy - hy, cz + hz], [0, -1, 0], col);
      this.addQuad([cx - hx, cy - hy, cz - hz], [cx - hx, cy + hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx + hx, cy - hy, cz - hz], [0, 0, -1], col);
      this.addQuad([cx + hx, cy - hy, cz + hz], [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz], [cx - hx, cy - hy, cz + hz], [0, 0, 1], col);
      this.addQuad([cx - hx, cy - hy, cz + hz], [cx - hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz - hz], [cx - hx, cy - hy, cz - hz], [-1, 0, 0], col);
      this.addQuad([cx + hx, cy - hy, cz - hz], [cx + hx, cy + hy, cz - hz], [cx + hx, cy + hy, cz + hz], [cx + hx, cy - hy, cz + hz], [1, 0, 0], col);
    }
    addExtrudedPolygon(poly, y0, y1, wallCol, roofCol) {
      if (poly.length < 3) return;
      let cx = 0;
      let cz = 0;
      poly.forEach(([x, z]) => {
        cx += x;
        cz += z;
      });
      cx /= poly.length;
      cz /= poly.length;

      for (let i = 0; i < poly.length; i++) {
        const [x1, z1] = poly[i];
        const [x2, z2] = poly[(i + 1) % poly.length];
        this.addTri([cx, y1, cz], [x1, y1, z1], [x2, y1, z2], [0, 1, 0], roofCol);
        if (y1 > y0 + 0.01) {
          const dx = x2 - x1;
          const dz = z2 - z1;
          const len = Math.max(0.001, Math.hypot(dx, dz));
          const n = [dz / len, 0, -dx / len];
          this.addQuad([x1, y0, z1], [x2, y0, z2], [x2, y1, z2], [x1, y1, z1], n, wallCol);
        }
      }
    }
    addPolylineRibbon(pts, width, y, col) {
      const hw = width * 0.5;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[i + 1];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const nx = (-dz / len) * hw;
        const nz = (dx / len) * hw;
        this.addQuad([x1 - nx, y, z1 - nz], [x1 + nx, y, z1 + nz], [x2 + nx, y, z2 + nz], [x2 - nx, y, z2 - nz], [0, 1, 0], col);
        if (width > 4) {
          const segs = 8;
          for (let s = 0; s < segs; s++) {
            const a1 = (s / segs) * Math.PI * 2;
            const a2 = ((s + 1) / segs) * Math.PI * 2;
            this.addTri([x2, y, z2], [x2 + Math.cos(a1) * hw, y, z2 + Math.sin(a1) * hw], [x2 + Math.cos(a2) * hw, y, z2 + Math.sin(a2) * hw], [0, 1, 0], col);
          }
        }
      }
    }
    // Smooth elliptical/circular frustum along X axis with per-vertex smooth normals (for fuselages, radomes, nacelles!)
    addFrustumX(x1, y1, z1, ry1, rz1, x2, y2, z2, ry2, rz2, col, segs = 14, capStart = false, capEnd = false) {
      const [r, g, b, a = 1] = col;
      const dx = x2 - x1;
      const slopeY = Math.abs(dx) > 0.01 ? -(ry2 - ry1) / dx : 0;
      for (let i = 0; i < segs; i++) {
        const th1 = (i / segs) * Math.PI * 2;
        const th2 = ((i + 1) / segs) * Math.PI * 2;
        const c1 = Math.cos(th1);
        const s1 = Math.sin(th1);
        const c2 = Math.cos(th2);
        const s2 = Math.sin(th2);

        const p1 = [x1, y1 + s1 * ry1, z1 + c1 * rz1];
        const p2 = [x1, y1 + s2 * ry1, z1 + c2 * rz1];
        const p3 = [x2, y2 + s2 * ry2, z2 + c2 * rz2];
        const p4 = [x2, y2 + s1 * ry2, z2 + c1 * rz2];

        const n1Len = Math.max(0.001, Math.hypot(slopeY, s1, c1));
        const n2Len = Math.max(0.001, Math.hypot(slopeY, s2, c2));
        const n1 = [slopeY / n1Len, s1 / n1Len, c1 / n1Len];
        const n2 = [slopeY / n2Len, s2 / n2Len, c2 / n2Len];

        this.pushVert(p1[0], p1[1], p1[2], n1[0], n1[1], n1[2], r, g, b, a, 0, 0);
        this.pushVert(p2[0], p2[1], p2[2], n2[0], n2[1], n2[2], r, g, b, a, 0, 0);
        this.pushVert(p3[0], p3[1], p3[2], n2[0], n2[1], n2[2], r, g, b, a, 0, 0);

        this.pushVert(p1[0], p1[1], p1[2], n1[0], n1[1], n1[2], r, g, b, a, 0, 0);
        this.pushVert(p3[0], p3[1], p3[2], n2[0], n2[1], n2[2], r, g, b, a, 0, 0);
        this.pushVert(p4[0], p4[1], p4[2], n1[0], n1[1], n1[2], r, g, b, a, 0, 0);

        if (capStart && (ry1 > 0.01 || rz1 > 0.01)) {
          this.addTri([x1, y1, z1], p2, p1, [-1, 0, 0], col);
        }
        if (capEnd && (ry2 > 0.01 || rz2 > 0.01)) {
          this.addTri([x2, y2, z2], p4, p3, [1, 0, 0], col);
        }
      }
    }
    // Real 3D thick swept airfoil wing panel (upper camber, lower surface, leading/trailing edges & tip cap)
    addAirfoilWing(rxFront, rxRear, ry, rz, txFront, txRear, ty, tz, rootThick, tipThick, topCol, botCol) {
      const side = tz >= rz ? 1 : -1;
      const rTop = ry + rootThick * 0.58;
      const rBot = ry - rootThick * 0.42;
      const tTop = ty + tipThick * 0.58;
      const tBot = ty - tipThick * 0.42;

      const rLE = [rxFront, ry, rz];
      const tLE = [txFront, ty, tz];
      const rMidT = [rxFront * 0.65 + rxRear * 0.35, rTop, rz];
      const tMidT = [txFront * 0.65 + txRear * 0.35, tTop, tz];
      const rMidB = [rxFront * 0.65 + rxRear * 0.35, rBot, rz];
      const tMidB = [txFront * 0.65 + txRear * 0.35, tBot, tz];
      const rTE = [rxRear, ry - rootThick * 0.08, rz];
      const tTE = [txRear, ty - tipThick * 0.08, tz];

      if (side > 0) {
        this.addQuad(rLE, rMidT, tMidT, tLE, [0.25, 0.94, 0], topCol);
        this.addQuad(rMidT, rTE, tTE, tMidT, [-0.12, 0.98, 0], topCol);
        this.addQuad(tLE, tMidB, rMidB, rLE, [0.25, -0.94, 0], botCol);
        this.addQuad(tMidB, tTE, rTE, rMidB, [-0.12, -0.98, 0], botCol);
        this.addTri(tLE, tMidT, tTE, [0, 0, 1], topCol);
        this.addTri(tLE, tTE, tMidB, [0, 0, 1], botCol);
      } else {
        this.addQuad(tLE, tMidT, rMidT, rLE, [0.25, 0.94, 0], topCol);
        this.addQuad(tMidT, tTE, rTE, rMidT, [-0.12, 0.98, 0], topCol);
        this.addQuad(rLE, rMidB, tMidB, tLE, [0.25, -0.94, 0], botCol);
        this.addQuad(rMidB, rTE, tTE, tMidB, [-0.12, -0.98, 0], botCol);
        this.addTri(tLE, tTE, tMidT, [0, 0, -1], topCol);
        this.addTri(tLE, tMidB, tTE, [0, 0, -1], botCol);
      }
    }
    // 3D Vertical Stabilizer / Winglet Fin with aerodynamic thickness
    addFin3D(bxFront, bxRear, by, txFront, txRear, ty, bz, tz, halfThick, col) {
      const bLE = [bxFront, by, bz];
      const tLE = [txFront, ty, tz];
      const bMidR = [bxFront * 0.6 + bxRear * 0.4, by, bz + halfThick];
      const tMidR = [txFront * 0.6 + txRear * 0.4, ty, tz + halfThick * 0.65];
      const bMidL = [bxFront * 0.6 + bxRear * 0.4, by, bz - halfThick];
      const tMidL = [txFront * 0.6 + txRear * 0.4, ty, tz - halfThick * 0.65];
      const bTE = [bxRear, by, bz];
      const tTE = [txRear, ty, tz];

      this.addQuad(bLE, bMidR, tMidR, tLE, [0.35, 0.1, 0.92], col);
      this.addQuad(bMidR, bTE, tTE, tMidR, [-0.15, 0.1, 0.98], col);
      this.addQuad(tLE, tMidL, bMidL, bLE, [0.35, 0.1, -0.92], col);
      this.addQuad(tMidL, tTE, bTE, bMidL, [-0.15, 0.1, -0.98], col);
      this.addTri(tLE, tMidR, tTE, [0, 1, 0], col);
      this.addTri(tLE, tTE, tMidL, [0, 1, 0], col);
    }
    // Oleo landing gear strut + cylindrical dual/bogie rubber tires
    addLandingGearAssembly(x, yTop, yAxle, zCenter, wheelR, wheelW, twin, bogie) {
      const strutCol = [0.76, 0.80, 0.85, 1];
      const tireCol = [0.11, 0.12, 0.14, 1];
      const hubCol = [0.72, 0.75, 0.80, 1];
      this.addBox(x, (yTop + yAxle) * 0.5, zCenter, wheelR * 0.36, Math.max(0.2, yTop - yAxle), wheelR * 0.36, strutCol);

      const xOffsets = bogie ? [-wheelR * 1.15, wheelR * 1.15] : [0];
      const zOffsets = twin ? [-wheelW * 0.85, wheelW * 0.85] : [0];
      if (bogie) {
        this.addBox(x, yAxle, zCenter, wheelR * 2.5, wheelR * 0.28, wheelW * 0.5, strutCol);
      }
      xOffsets.forEach((ox) => {
        zOffsets.forEach((oz) => {
          const wz = zCenter + oz;
          const wx = x + ox;
          // Cylindrical rubber wheel along Z axis (approximated cleanly)
          const segs = 10;
          for (let i = 0; i < segs; i++) {
            const a1 = (i / segs) * Math.PI * 2;
            const a2 = ((i + 1) / segs) * Math.PI * 2;
            const py1 = yAxle + Math.sin(a1) * wheelR;
            const px1 = wx + Math.cos(a1) * wheelR;
            const py2 = yAxle + Math.sin(a2) * wheelR;
            const px2 = wx + Math.cos(a2) * wheelR;
            const hw = wheelW * 0.45;
            const n = [Math.cos(a1), Math.sin(a1), 0];
            this.addQuad([px1, py1, wz - hw], [px1, py1, wz + hw], [px2, py2, wz + hw], [px2, py2, wz - hw], n, tireCol);
            this.addTri([wx, yAxle, wz + hw], [px2, py2, wz + hw], [px1, py1, wz + hw], [0, 0, 1], i % 2 === 0 ? tireCol : hubCol);
            this.addTri([wx, yAxle, wz - hw], [px1, py1, wz - hw], [px2, py2, wz - hw], [0, 0, -1], i % 2 === 0 ? tireCol : hubCol);
          }
        });
      });
    }
    upload() {
      const data = new Float32Array(this.verts);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return { buf, count: data.length / 12 };
    }
  }

  function bindAndDrawMesh(mesh, modelMat, opts = {}) {
    if (!mesh || mesh.count === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = 12 * 4;
    gl.enableVertexAttribArray(loc.aPos);
    gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(loc.aNorm);
    gl.vertexAttribPointer(loc.aNorm, 3, gl.FLOAT, false, stride, 3 * 4);
    gl.enableVertexAttribArray(loc.aColor);
    gl.vertexAttribPointer(loc.aColor, 4, gl.FLOAT, false, stride, 6 * 4);
    gl.enableVertexAttribArray(loc.aUV);
    gl.vertexAttribPointer(loc.aUV, 2, gl.FLOAT, false, stride, 10 * 4);

    gl.uniformMatrix4fv(loc.uModel, false, modelMat);
    gl.uniform1f(loc.uUseTex, opts.tex ? 1.0 : 0.0);
    gl.uniform1f(loc.uUnlit, opts.unlit ? 1.0 : 0.0);
    gl.uniform1f(loc.uShadowAlpha, opts.shadowAlpha || 0.0);
    gl.uniform1f(loc.uReflectPass, opts.reflectPass ? 1.0 : 0.0);
    gl.uniform1f(loc.uFresnelR0, opts.fresnelR0 || 0.0);
    if (opts.tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, opts.tex);
      gl.uniform1i(loc.uTex, 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
  }

  function createRunwayTexture(leftName, rightName) {
    const tc = document.createElement('canvas');
    tc.width = 2048;
    tc.height = 512;
    const g = tc.getContext('2d');

    // Rich asphalt base with subtle longitudinal tone variation
    const baseGrad = g.createLinearGradient(0, 0, 0, tc.height);
    baseGrad.addColorStop(0, '#222830');
    baseGrad.addColorStop(0.5, '#2b323b');
    baseGrad.addColorStop(1, '#222830');
    g.fillStyle = baseGrad;
    g.fillRect(0, 0, tc.width, tc.height);

    // Subtle procedural asphalt aggregate grain & transverse pavement seams
    for (let i = 0; i < 4200; i++) {
      const gx = (i * 499) % tc.width;
      const gy = (i * 197 + Math.floor(i / 4) * 13) % tc.height;
      const bright = (i % 2 === 0);
      g.fillStyle = bright ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.055)';
      g.fillRect(gx, gy, 3 + (i % 5), 2);
    }
    g.strokeStyle = 'rgba(15, 18, 22, 0.22)';
    g.lineWidth = 1.5;
    for (let sx = 64; sx < tc.width; sx += 64) {
      g.beginPath();
      g.moveTo(sx, 16);
      g.lineTo(sx, tc.height - 16);
      g.stroke();
    }

    // Realistic dual-track rubber tire skid marks in both touchdown zones
    const gradL = g.createLinearGradient(135, 0, 620, 0);
    gradL.addColorStop(0, 'rgba(8,10,13,0)');
    gradL.addColorStop(0.32, 'rgba(8,10,13,0.58)');
    gradL.addColorStop(0.68, 'rgba(10,12,15,0.42)');
    gradL.addColorStop(1, 'rgba(8,10,13,0)');
    g.fillStyle = gradL;
    g.fillRect(135, 128, 485, 256);

    const gradR = g.createLinearGradient(tc.width - 620, 0, tc.width - 135, 0);
    gradR.addColorStop(0, 'rgba(8,10,13,0)');
    gradR.addColorStop(0.32, 'rgba(10,12,15,0.42)');
    gradR.addColorStop(0.68, 'rgba(8,10,13,0.58)');
    gradR.addColorStop(1, 'rgba(8,10,13,0)');
    g.fillStyle = gradR;
    g.fillRect(tc.width - 620, 128, 485, 256);

    // Crisp ICAO Runway Edge Lines
    g.fillStyle = '#e5ebf2';
    g.fillRect(10, 18, tc.width - 20, 10);
    g.fillRect(10, tc.height - 28, tc.width - 20, 10);

    // Threshold Piano Keys
    for (let i = 0; i < 10; i++) {
      const y = 48 + i * 42;
      if (i === 4 || i === 5) continue;
      g.fillRect(24, y, 56, 22);
      g.fillRect(tc.width - 80, y, 56, 22);
    }

    // Aiming Point Blocks & Touchdown Zone Bars
    g.fillRect(260, 92, 76, 66);
    g.fillRect(260, tc.height - 158, 76, 66);
    g.fillRect(tc.width - 336, 92, 76, 66);
    g.fillRect(tc.width - 336, tc.height - 158, 76, 66);

    [190, 365, 445].forEach((tx) => {
      g.fillRect(tx, 104, 34, 16);
      g.fillRect(tx, tc.height - 120, 34, 16);
      g.fillRect(tc.width - tx - 34, 104, 34, 16);
      g.fillRect(tc.width - tx - 34, tc.height - 120, 34, 16);
    });

    // Centerline Dashes
    for (let x = 195; x < tc.width - 215; x += 56) {
      g.fillRect(x, tc.height / 2 - 7, 34, 14);
    }

    // Runway Designators
    g.fillStyle = '#f8fafc';
    g.font = 'bold 84px Consolas, Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    g.save();
    g.translate(128, tc.height / 2);
    g.rotate(Math.PI / 2);
    g.fillText(leftName, 0, 0);
    g.restore();

    g.save();
    g.translate(tc.width - 128, tc.height / 2);
    g.rotate(-Math.PI / 2);
    g.fillText(rightName, 0, 0);
    g.restore();

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Enable Anisotropic Filtering if supported for razor-sharp grazing angles!
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
      || gl.getExtension('MOZ_EXT_texture_filter_anisotropic')
      || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    if (aniso) {
      const maxAniso = gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 4;
      gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, maxAniso));
    }
    return tex;
  }

  const texRwy03L = createRunwayTexture('03L', '21R');
  const texRwy03R = createRunwayTexture('03R', '21L');

  // ============================================================================
  // STATIC 3D WORLD
  // ============================================================================
  const terrainBuilder = new MeshBuilder();
  const pavementBuilder = new MeshBuilder();
  const buildingsBuilder = new MeshBuilder();
  const worldLightsBuilder = new MeshBuilder();
  const skyDomeBuilder = new MeshBuilder();

  (function buildSkyDome() {
    const R = 34000;
    const rings = 14;
    const sectors = 28;
    function skyCol(elevSin) {
      if (elevSin < 0) return [0.58, 0.70, 0.80, 1];
      const t = Math.pow(elevSin, 0.55);
      return [0.64 * (1 - t) + 0.14 * t, 0.78 * (1 - t) + 0.38 * t, 0.91 * (1 - t) + 0.72 * t, 1];
    }
    for (let r = 0; r < rings; r++) {
      const phi1 = -0.15 + (r / rings) * (Math.PI * 0.65);
      const phi2 = -0.15 + ((r + 1) / rings) * (Math.PI * 0.65);
      const y1 = Math.sin(phi1) * R;
      const y2 = Math.sin(phi2) * R;
      const rad1 = Math.cos(phi1) * R;
      const rad2 = Math.cos(phi2) * R;
      const c1 = skyCol(Math.max(0, Math.sin(phi1)));
      const c2 = skyCol(Math.max(0, Math.sin(phi2)));

      for (let s = 0; s < sectors; s++) {
        const th1 = (s / sectors) * Math.PI * 2;
        const th2 = ((s + 1) / sectors) * Math.PI * 2;
        const p1 = [Math.cos(th1) * rad1, y1, Math.sin(th1) * rad1];
        const p2 = [Math.cos(th2) * rad1, y1, Math.sin(th2) * rad1];
        const p3 = [Math.cos(th2) * rad2, y2, Math.sin(th2) * rad2];
        const p4 = [Math.cos(th1) * rad2, y2, Math.sin(th1) * rad2];

        skyDomeBuilder.pushVert(p1[0], p1[1], p1[2], 0, 1, 0, c1[0], c1[1], c1[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p2[0], p2[1], p2[2], 0, 1, 0, c1[0], c1[1], c1[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p3[0], p3[1], p3[2], 0, 1, 0, c2[0], c2[1], c2[2], 1, 0, 0);

        skyDomeBuilder.pushVert(p1[0], p1[1], p1[2], 0, 1, 0, c1[0], c1[1], c1[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p3[0], p3[1], p3[2], 0, 1, 0, c2[0], c2[1], c2[2], 1, 0, 0);
        skyDomeBuilder.pushVert(p4[0], p4[1], p4[2], 0, 1, 0, c2[0], c2[1], c2[2], 1, 0, 0);
      }
    }
  })();

  terrainBuilder.addQuad([-30000, -0.2, -30000], [-30000, -0.2, 30000], [30000, -0.2, 30000], [30000, -0.2, -30000], [0, 1, 0], [0.21, 0.34, 0.20, 1]);
  terrainBuilder.addQuad([-2500, 0.0, -750], [-2500, 0.0, 920], [2500, 0.0, 920], [2500, 0.0, -750], [0, 1, 0], [0.21, 0.34, 0.20, 1]);

  for (let i = 0; i < 36; i++) {
    const a1 = (i / 36) * Math.PI * 2;
    const a2 = ((i + 1) / 36) * Math.PI * 2;
    const rIn = 21500;
    const rPeak = 25000;
    const hPeak = 320 + 220 * Math.abs(Math.sin(i * 1.7 + 0.5));
    terrainBuilder.addTri(
      [Math.cos(a1) * rIn, 0, Math.sin(a1) * rIn],
      [Math.cos(a2) * rIn, 0, Math.sin(a2) * rIn],
      [Math.cos((a1 + a2) * 0.5) * rPeak, hPeak, Math.sin((a1 + a2) * 0.5) * rPeak],
      [0, 0.85, 0.5],
      [0.36, 0.41, 0.37, 1]
    );
  }

  const worldMarkingsBuilder = new MeshBuilder();

  // --- REALISTIC CONCRETE APRONS, TAXILANES & FULL ERA SAFETY CLEARANCE ENVELOPES (1000248835.jpg!) ---
  AIRPORT.APRONS.forEach((ap) => {
    pavementBuilder.addExtrudedPolygon(ap.polygon, 0, 0.05, [0.32, 0.35, 0.39, 1], [0.40, 0.43, 0.47, 1]);
    if (ap.taxilanePts && ap.taxilanePts.length > 1) {
      worldMarkingsBuilder.addPolylineRibbon(ap.taxilanePts, 1.05, 0.068, [0.12, 0.14, 0.17, 1]);
      worldMarkingsBuilder.addPolylineRibbon(ap.taxilanePts, 0.58, 0.072, [0.96, 0.78, 0.12, 1]);
    }
  });

  // Jetway Underpass Service Roads (dark road strip + white lane borders + dashed white centerline under jetbridges!)
  if (AIRPORT.SERVICE_ROADS) {
    AIRPORT.SERVICE_ROADS.forEach((sr) => {
      pavementBuilder.addPolylineRibbon(sr.points, sr.width, 0.064, [0.24, 0.27, 0.31, 1]);
      const hw = sr.width * 0.46;
      const leftEdge = [];
      const rightEdge = [];
      for (let i = 0; i < sr.points.length; i++) {
        const prev = sr.points[Math.max(0, i - 1)];
        const next = sr.points[Math.min(sr.points.length - 1, i + 1)];
        const dx = next[0] - prev[0];
        const dz = next[1] - prev[1];
        const len = Math.max(0.1, Math.hypot(dx, dz));
        const nx = -dz / len;
        const nz = dx / len;
        leftEdge.push([sr.points[i][0] + nx * hw, sr.points[i][1] + nz * hw]);
        rightEdge.push([sr.points[i][0] - nx * hw, sr.points[i][1] - nz * hw]);
      }
      worldMarkingsBuilder.addPolylineRibbon(leftEdge, 0.38, 0.073, [0.92, 0.94, 0.96, 1]);
      worldMarkingsBuilder.addPolylineRibbon(rightEdge, 0.38, 0.073, [0.92, 0.94, 0.96, 1]);
      // Dashed centerline along jetway underpass road
      for (let i = 0; i < sr.points.length - 1; i++) {
        const [x1, z1] = sr.points[i];
        const [x2, z2] = sr.points[i + 1];
        const segLen = Math.hypot(x2 - x1, z2 - z1);
        const dashes = Math.max(1, Math.floor(segLen / 10));
        for (let k = 0; k < dashes; k++) {
          const t0 = k / dashes;
          const t1 = Math.min(1, t0 + 0.45 / dashes);
          worldMarkingsBuilder.addPolylineRibbon(
            [[x1 + (x2 - x1) * t0, z1 + (z2 - z1) * t0], [x1 + (x2 - x1) * t1, z1 + (z2 - z1) * t1]],
            0.28,
            0.074,
            [0.95, 0.96, 0.98, 1]
          );
        }
      }
    });
  }

  // Equipment Restraint Area (ERA) Chamfered White + Red Safety Envelopes + GSE Staging Boxes for EVERY Stand!
  AIRPORT.WAYPOINTS.filter((w) => w.category === 'stand').forEach((st) => {
    const noseAng = typeof st.standNoseAngleRad === 'number' ? st.standNoseAngleRad : Math.PI * 0.5;
    const fx = Math.cos(noseAng); // +f points toward nose / gate
    const fz = Math.sin(noseAng);
    const rx = -fz;               // +r points starboard (right)
    const rz = fx;
    const pt = (f, r) => [st.x + fx * f + rx * r, st.y + fz * f + rz * r];

    const padPoly = [pt(-18, -15), pt(18, -15), pt(18, 15), pt(-18, 15)];
    pavementBuilder.addExtrudedPolygon(padPoly, 0.05, 0.058, [0.33, 0.36, 0.40, 1], [0.35, 0.38, 0.42, 1]);

    const whiteLine = [0.95, 0.96, 0.98, 1];
    const redLine = [0.88, 0.20, 0.20, 1];
    const yelLine = [0.96, 0.78, 0.12, 1];

    // Outer Chamfered Octagonal White ERA Safety Clearance Line (matching real apron photo 1000248835.jpg!)
    const eraPoly = [
      pt(20.5, -9.2), pt(20.5, 9.2),
      pt(6.5, 19.8),  pt(-8.8, 19.8),
      pt(-22.5, 10.5), pt(-22.5, -10.5),
      pt(-8.8, -19.8), pt(6.5, -19.8),
      pt(20.5, -9.2)
    ];
    worldMarkingsBuilder.addPolylineRibbon(eraPoly, 0.52, 0.074, whiteLine);

    // Inner Red Equipment Restraint Line
    const redEra = [
      pt(19.2, -8.5), pt(19.2, 8.5),
      pt(5.8, 18.4),  pt(-8.2, 18.4),
      pt(-21.2, 9.8), pt(-21.2, -9.8),
      pt(-8.2, -18.4), pt(5.8, -18.4),
      pt(19.2, -8.5)
    ];
    worldMarkingsBuilder.addPolylineRibbon(redEra, 0.34, 0.076, redLine);

    // White GSE Equipment Staging Box safely to starboard-front of stand
    const gseBox = [pt(8.0, 11.2), pt(17.5, 11.2), pt(17.5, 17.5), pt(8.0, 17.5), pt(8.0, 11.2)];
    worldMarkingsBuilder.addPolylineRibbon(gseBox, 0.35, 0.075, whiteLine);

    // If stand has jetbridge, draw red jetbridge wheel safety box on port-front side
    if (st.hasJetbridge && AIRPORT.JETBRIDGES.length) {
      const jbZone = [pt(6.5, -15.5), pt(18.0, -15.5), pt(18.0, -6.0), pt(6.5, -6.0), pt(6.5, -15.5)];
      worldMarkingsBuilder.addPolylineRibbon(jbZone, 0.38, 0.075, redLine);
      worldMarkingsBuilder.addPolylineRibbon([pt(6.5, -15.5), pt(18.0, -6.0)], 0.28, 0.075, redLine);
      worldMarkingsBuilder.addPolylineRibbon([pt(18.0, -15.5), pt(6.5, -6.0)], 0.28, 0.075, redLine);
    }

    // Yellow lead-in centerline & multi-type nosewheel stop-bars
    worldMarkingsBuilder.addPolylineRibbon([pt(-16, 0), pt(14.5, 0)], 1.08, 0.074, [0.12, 0.14, 0.16, 1]);
    worldMarkingsBuilder.addPolylineRibbon([pt(-16, 0), pt(14.5, 0)], 0.60, 0.078, yelLine);
    worldMarkingsBuilder.addPolylineRibbon([pt(13.5, -4.4), pt(13.5, 4.4)], 0.80, 0.079, yelLine);
    worldMarkingsBuilder.addPolylineRibbon([pt(10.0, -3.2), pt(10.0, 3.2)], 0.52, 0.079, whiteLine);
    worldMarkingsBuilder.addPolylineRibbon([pt(6.8, -2.6), pt(6.8, 2.6)], 0.45, 0.079, whiteLine);
  });

  // --- FLARED TAXIWAY INTERSECTION FILLETS & TAXIWAYS ---
  if (AIRPORT.TAXIWAY_FILLETS) {
    AIRPORT.TAXIWAY_FILLETS.forEach((poly) => {
      pavementBuilder.addExtrudedPolygon(poly, 0, 0.076, [0.22, 0.26, 0.30, 1], [0.17, 0.20, 0.24, 1]);
    });
  }

  AIRPORT.TAXIWAYS.forEach((twy) => {
    pavementBuilder.addPolylineRibbon(twy.points, twy.width + 4.5, 0.055, [0.22, 0.26, 0.30, 1]);
    pavementBuilder.addPolylineRibbon(twy.points, twy.width, 0.075, [0.17, 0.20, 0.24, 1]);
    worldMarkingsBuilder.addPolylineRibbon(twy.points, 1.05, 0.092, [0.10, 0.12, 0.15, 1]);
    worldMarkingsBuilder.addPolylineRibbon(twy.points, 0.58, 0.096, [0.97, 0.80, 0.12, 1]);
    for (let i = 0; i < twy.points.length - 1; i++) {
      const [x1, z1] = twy.points[i];
      const [x2, z2] = twy.points[i + 1];
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.floor(segLen / 45);
      for (let k = 1; k <= steps; k++) {
        const t = k / (steps + 1);
        worldLightsBuilder.addBox(x1 + (x2 - x1) * t, 0.22, z1 + (z2 - z1) * t, 0.65, 0.25, 0.65, [0.12, 0.92, 0.38, 1]);
      }
    }
  });

  // --- CURVED YELLOW TAXIWAY LEAD-ON / LEAD-OFF LINES ONTO RUNWAYS & APRONS ---
  if (AIRPORT.YELLOW_TAXI_ARCS) {
    AIRPORT.YELLOW_TAXI_ARCS.forEach((arc) => {
      if (arc && arc.length >= 2) {
        worldMarkingsBuilder.addPolylineRibbon(arc, 1.05, 0.134, [0.09, 0.11, 0.14, 1]);
        worldMarkingsBuilder.addPolylineRibbon(arc, 0.56, 0.138, [0.98, 0.82, 0.12, 1]);
      }
    });
  }

  // --- RUNWAY HOLD-SHORT BARS & ELEVATED WIG-WAG GUARD LIGHTS ---
  if (AIRPORT.HOLD_SHORT_BARS) {
    AIRPORT.HOLD_SHORT_BARS.forEach((hb) => {
      const dx = hb.x2 - hb.x1;
      const dz = hb.y2 - hb.y1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const px = -dz / len;
      const pz = dx / len;
      worldMarkingsBuilder.addPolylineRibbon([[hb.x1, hb.y1], [hb.x2, hb.y2]], 3.2, 0.133, [0.82, 0.14, 0.14, 1]);
      worldMarkingsBuilder.addPolylineRibbon(
        [[hb.x1 + px * 0.75, hb.y1 + pz * 0.75], [hb.x2 + px * 0.75, hb.y2 + pz * 0.75]],
        0.55,
        0.139,
        [0.98, 0.84, 0.12, 1]
      );
      worldMarkingsBuilder.addPolylineRibbon(
        [[hb.x1 - px * 0.75, hb.y1 - pz * 0.75], [hb.x2 - px * 0.75, hb.y2 - pz * 0.75]],
        0.55,
        0.139,
        [0.98, 0.84, 0.12, 1]
      );
      worldLightsBuilder.addBox(hb.x1 - (dx / len) * 1.6, 0.75, hb.y1 - (dz / len) * 1.6, 1.1, 0.9, 1.1, [1.0, 0.72, 0.08, 1]);
      worldLightsBuilder.addBox(hb.x2 + (dx / len) * 1.6, 0.75, hb.y2 + (dz / len) * 1.6, 1.1, 0.9, 1.1, [1.0, 0.72, 0.08, 1]);
    });
  }

  function buildRunwayMesh(rwy) {
    const mb = new MeshBuilder();
    const hw = rwy.width * 0.5;
    mb.addQuad(
      [rwy.xStart, 0.12, rwy.y - hw],
      [rwy.xStart, 0.12, rwy.y + hw],
      [rwy.xEnd, 0.12, rwy.y + hw],
      [rwy.xEnd, 0.12, rwy.y - hw],
      [0, 1, 0],
      [1, 1, 1, 1],
      [[0, 0], [0, 1], [1, 1], [1, 0]]
    );
    return mb.upload();
  }
  const meshRwy03L = buildRunwayMesh(AIRPORT.RUNWAYS[0]);
  const meshRwy03R = buildRunwayMesh(AIRPORT.RUNWAYS[1]);

  AIRPORT.RUNWAYS.forEach((rwy) => {
    const hw = rwy.width * 0.5 + 1.5;
    for (let x = rwy.xStart; x <= rwy.xEnd; x += 60) {
      worldLightsBuilder.addBox(x, 0.45, rwy.y - hw, 1.1, 0.7, 1.1, [1.0, 0.96, 0.84, 1]);
      worldLightsBuilder.addBox(x, 0.45, rwy.y + hw, 1.1, 0.7, 1.1, [1.0, 0.96, 0.84, 1]);
    }
    for (let z = rwy.y - hw + 2; z <= rwy.y + hw - 2; z += 4.5) {
      worldLightsBuilder.addBox(rwy.xStart + 2, 0.45, z, 1.2, 0.6, 1.2, [0.15, 0.95, 0.35, 1]);
      worldLightsBuilder.addBox(rwy.xEnd - 2, 0.45, z, 1.2, 0.6, 1.2, [0.15, 0.95, 0.35, 1]);
    }
    const papiZ = rwy.y - hw - 12;
    [0, 4, 8, 12].forEach((off, idx) => {
      const col = idx < 2 ? [1.0, 0.98, 0.92, 1] : [1.0, 0.16, 0.16, 1];
      worldLightsBuilder.addBox(rwy.xStart + 320, 0.8, papiZ - off, 1.8, 0.9, 1.8, col);
      worldLightsBuilder.addBox(rwy.xEnd - 320, 0.8, papiZ - off, 1.8, 0.9, 1.8, col);
    });
    for (let d = 50; d <= 450; d += 50) {
      worldLightsBuilder.addBox(rwy.xStart - d, 0.7, rwy.y, 1.2, 0.7, 9, [1.0, 0.95, 0.80, 1]);
      worldLightsBuilder.addBox(rwy.xEnd + d, 0.7, rwy.y, 1.2, 0.7, 9, [1.0, 0.95, 0.80, 1]);
    }
  });

  // --- TERMINAL BUILDINGS, ELEVATED 3D PASSENGER JETBRIDGES (Clearance for buses underneath!) & FLOODLIGHTS ---
  AIRPORT.BUILDINGS.forEach((b) => {
    buildingsBuilder.addExtrudedPolygon(b.polygon, 0, b.height, [0.22, 0.35, 0.48, 1], [0.30, 0.36, 0.42, 1]);
    if (b.height >= 14) {
      buildingsBuilder.addExtrudedPolygon(b.polygon, b.height * 0.38, b.height * 0.78, [0.14, 0.26, 0.38, 1], [0.30, 0.36, 0.42, 1]);
    }
  });

  if (AIRPORT.JETBRIDGES) {
    AIRPORT.JETBRIDGES.forEach((jb) => {
      const { x1, y1: z1, x2, y2: z2 } = jb;
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const nx = (-dz / len) * 1.8;
      const nz = (dx / len) * 1.8;
      // Elevated so passenger apron buses (3.0m tall) pass cleanly underneath the jetbridge tunnel!
      const yTerm = 6.2;
      const yCab = 5.2;
      const bridgeCol = [0.76, 0.80, 0.85, 1];
      const glassStrip = [0.18, 0.32, 0.46, 1];
      buildingsBuilder.addQuad([x1 - nx, yTerm + 1.4, z1 - nz], [x1 + nx, yTerm + 1.4, z1 + nz], [x2 + nx, yCab + 1.4, z2 + nz], [x2 - nx, yCab + 1.4, z2 - nz], [0, 1, 0], bridgeCol);
      buildingsBuilder.addQuad([x1 - nx, yTerm - 1.2, z1 - nz], [x2 - nx, yCab - 1.2, z2 - nz], [x2 - nx, yCab + 1.4, z2 - nz], [x1 - nx, yTerm + 1.4, z1 - nz], [-nx, 0, -nz], bridgeCol);
      buildingsBuilder.addQuad([x1 + nx, yTerm - 1.2, z1 + nz], [x1 + nx, yTerm + 1.4, z1 + nz], [x2 + nx, yCab + 1.4, z2 + nz], [x2 + nx, yCab - 1.2, z2 + nz], [nx, 0, nz], bridgeCol);
      // Terminal rotunda pillar + outer cab support column (keeps central underpass road 100% open!)
      buildingsBuilder.addBox(x1, 3.8, z1, 4.0, 7.6, 4.0, [0.64, 0.69, 0.75, 1]);
      buildingsBuilder.addBox(x2 * 0.95 + x1 * 0.05, (yCab - 1.0) * 0.5, z2 * 0.95 + z1 * 0.05, 0.85, yCab - 1.0, 2.5, [0.45, 0.50, 0.56, 1]);
      buildingsBuilder.addBox(x2, yCab + 0.1, z2, 4.4, 3.0, 4.4, glassStrip);
      buildingsBuilder.addBox(x2 + (dx / len) * 1.6, yCab, z2 + (dz / len) * 1.6, 2.6, 2.8, 2.6, [0.14, 0.16, 0.19, 1]);
    });
  }

  if (AIRPORT.FLOODLIGHTS) {
    AIRPORT.FLOODLIGHTS.forEach(([fx, fz]) => {
      buildingsBuilder.addFrustumX(fx, 0, fz, 0.45, 0.45, fx, 24, fz, 0.22, 0.22, [0.68, 0.72, 0.78, 1], 6);
      buildingsBuilder.addBox(fx, 12, fz, 0.55, 24, 0.55, [0.66, 0.70, 0.76, 1]);
      buildingsBuilder.addBox(fx, 24.2, fz, 4.6, 0.7, 1.4, [0.35, 0.40, 0.46, 1]);
      worldLightsBuilder.addBox(fx, 24.0, fz, 4.2, 0.9, 1.8, [1.0, 0.96, 0.84, 1]);
      worldLightsBuilder.addBox(fx, 25.0, fz, 0.6, 0.6, 0.6, [1.0, 0.14, 0.14, 1]);
    });
  }

  buildingsBuilder.addBox(AIRPORT.TOWER.x, 24, AIRPORT.TOWER.y, 3.6, 48, 3.6, [0.68, 0.72, 0.76, 1]);

  AIRPORT.NAVAIDS.forEach((nav) => {
    if (nav.type === 'LOC') {
      buildingsBuilder.addBox(nav.x, 1.6, nav.y, 1.2, 3.2, 32, [0.85, 0.18, 0.18, 1]);
    } else if (nav.type === 'GP') {
      buildingsBuilder.addBox(nav.x, 2.2, nav.y, 5, 4.4, 5, [0.86, 0.22, 0.20, 1]);
      buildingsBuilder.addBox(nav.x, 7.5, nav.y, 0.6, 15, 0.6, [0.92, 0.94, 0.96, 1]);
      worldLightsBuilder.addBox(nav.x, 15.3, nav.y, 0.9, 0.9, 0.9, [1.0, 0.15, 0.15, 1]);
    }
  });

  const WINDSOCK_POS = { x: -340, z: 105 };
  buildingsBuilder.addBox(WINDSOCK_POS.x, 4.5, WINDSOCK_POS.z, 0.35, 9, 0.35, [0.88, 0.90, 0.92, 1]);

  const meshSkyDome = skyDomeBuilder.upload();
  const meshTerrainOuter = terrainBuilder.upload();
  const meshWetPavement = pavementBuilder.upload();
  const meshBuildingsLit = buildingsBuilder.upload();
  const meshSurfaceMarkings = worldMarkingsBuilder.upload();
  const meshWorldLights = worldLightsBuilder.upload();

  const meshWindsock = (function () {
    const mb = new MeshBuilder();
    for (let i = 0; i < 5; i++) {
      const col = i % 2 === 0 ? [0.96, 0.38, 0.10, 1] : [0.96, 0.96, 0.98, 1];
      const x1 = 0.3 + i * 1.1;
      const w = 1.15 - i * 0.16;
      mb.addBox(x1 + 0.55, 0, 0, 1.1, w, w, col);
    }
    return mb.upload();
  })();

  const meshPuddleUnit = (function () {
    const mb = new MeshBuilder();
    const segs = 16;
    const innerCol = [0.22, 0.54, 0.78, 1];
    const rimCol = [0.35, 0.66, 0.88, 1];
    for (let i = 0; i < segs; i++) {
      const a1 = (i / segs) * Math.PI * 2;
      const a2 = ((i + 1) / segs) * Math.PI * 2;
      const r1 = (1.0 + 0.14 * Math.sin(a1 * 3 + 0.7)) * 1.18;
      const r2 = (1.0 + 0.14 * Math.sin(a2 * 3 + 0.7)) * 1.18;
      mb.addTri([0, 0.145, 0], [Math.cos(a1) * r1 * 0.85, 0.145, Math.sin(a1) * r1 * 0.68], [Math.cos(a2) * r2 * 0.85, 0.145, Math.sin(a2) * r2 * 0.68], [0, 1, 0], innerCol);
      mb.addQuad([Math.cos(a1) * r1 * 0.85, 0.144, Math.sin(a1) * r1 * 0.68], [Math.cos(a1) * r1, 0.144, Math.sin(a1) * r1 * 0.8], [Math.cos(a2) * r2, 0.144, Math.sin(a2) * r2 * 0.8], [Math.cos(a2) * r2 * 0.85, 0.144, Math.sin(a2) * r2 * 0.68], [0, 1, 0], rimCol);
    }
    return mb.upload();
  })();

  const meshSmokeCube = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.22, 0.24, 0.27, 1]);
    return mb.upload();
  })();
  const meshFireOrange = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [1.0, 0.45, 0.08, 1]);
    return mb.upload();
  })();
  const meshFireYellow = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [1.0, 0.86, 0.22, 1]);
    return mb.upload();
  })();

  // ============================================================================
  // HIGH-PRECISION REALISTIC 3D AIRCRAFT FLEET MODELS
  // (Smooth 20-Seg Fuselages, 6-Ring Ogive Radomes, Contoured Flush Cockpit Glass,
  //  Multi-Blade Propellers, ZERO Nose Light Cubes, & Retractable Gear!)
  // ============================================================================
  function buildNavLightsForSpan(wingX, halfSpanZ, wingY, dorsalY, tailX = -12, tailY = 4) {
    const mb = new MeshBuilder();
    // Subtle, flush, realistic aviation LED emitters ONLY at wingtips, dorsal spine & tailcone (NO nose light cube!)
    mb.addFrustumX(wingX - 0.18, wingY, -halfSpanZ, 0.16, 0.16, wingX + 0.18, wingY, -halfSpanZ, 0.10, 0.10, [1.0, 0.12, 0.12, 1], 8, true, true);
    mb.addFrustumX(wingX - 0.18, wingY, halfSpanZ, 0.16, 0.16, wingX + 0.18, wingY, halfSpanZ, 0.10, 0.10, [0.12, 1.0, 0.28, 1], 8, true, true);
    mb.addFrustumX(-0.22, dorsalY + 0.08, 0, 0.15, 0.12, 0.22, dorsalY + 0.08, 0, 0.15, 0.12, [1.0, 0.15, 0.06, 1], 8, true, true);
    mb.addFrustumX(tailX - 0.15, tailY, 0, 0.14, 0.14, tailX + 0.15, tailY, 0, 0.14, 0.14, [1.0, 0.99, 0.95, 1], 8, true, true);
    return mb.upload();
  }

  // Smooth 6-Ring Parabolic Ogive Nose Radome with natural downward aerodynamic droop
  function addOgiveRadome(mb, xBase, cy, rY, rZ, noseLen, droopY, bodyCol, tipCol, segs = 20) {
    const rings = 6;
    for (let i = 0; i < rings; i++) {
      const t1 = i / rings;
      const t2 = (i + 1) / rings;
      const x1 = xBase + t1 * noseLen;
      const x2 = xBase + t2 * noseLen;
      const y1 = cy - droopY * Math.pow(t1, 1.55);
      const y2 = cy - droopY * Math.pow(t2, 1.55);
      const prof1 = Math.pow(Math.max(0, 1 - t1 * t1), 0.56);
      const prof2 = i === rings - 1 ? 0.04 : Math.pow(Math.max(0, 1 - t2 * t2), 0.56);
      const col = i >= rings - 1 && tipCol ? tipCol : bodyCol;
      mb.addFrustumX(x1, y1, 0, rY * prof1, rZ * prof1, x2, y2, 0, rY * prof2, rZ * prof2, col, segs, false, i === rings - 1);
    }
  }

  // Smooth 4-Ring Tapered Rear Fuselage Tailcone curving upward to metallic APU exhaust nozzle
  function addSmoothTailCone(mb, xRearBase, cy, rY, rZ, tailLen, riseY, bodyCol, segs = 20) {
    const rings = 4;
    for (let i = 0; i < rings; i++) {
      const t1 = i / rings;
      const t2 = (i + 1) / rings;
      const xA = xRearBase - t2 * tailLen;
      const xB = xRearBase - t1 * tailLen;
      const yA = cy + riseY * Math.pow(t2, 1.35);
      const yB = cy + riseY * Math.pow(t1, 1.35);
      const sA = Math.max(0.14, 1 - Math.pow(t2, 1.18) * 0.86);
      const sB = Math.max(0.14, 1 - Math.pow(t1, 1.18) * 0.86);
      mb.addFrustumX(xA, yA, 0, rY * sA, rZ * sA * 0.92, xB, yB, 0, rY * sB, rZ * sB * 0.92, bodyCol, segs);
    }
    const apuX = xRearBase - tailLen;
    const apuY = cy + riseY;
    mb.addFrustumX(apuX - tailLen * 0.11, apuY + riseY * 0.05, 0, rY * 0.08, rZ * 0.08, apuX, apuY, 0, rY * 0.14, rZ * 0.13, [0.36, 0.40, 0.46, 1], 10, true, false);
  }

  // Flush Contoured Multi-Pane Cockpit Windshield (hugs upper radome contour without protruding!)
  function addContouredWindshield(mb, xStart, xEnd, cy, rY, rZ, glassCol) {
    const arcAngles = [-0.88, -0.52, -0.17, 0.17, 0.52, 0.88];
    const yCenterF = cy + rY * 0.10;
    const yCenterR = cy + rY * 0.24;
    for (let i = 0; i < arcAngles.length - 1; i++) {
      const a1 = arcAngles[i];
      const a2 = arcAngles[i + 1];
      const zR1 = Math.sin(a1) * rZ * 0.94;
      const yR1 = yCenterR + Math.cos(a1) * rY * 0.56;
      const zR2 = Math.sin(a2) * rZ * 0.94;
      const yR2 = yCenterR + Math.cos(a2) * rY * 0.56;

      const zF1 = Math.sin(a1) * rZ * 0.70;
      const yF1 = yCenterF + Math.cos(a1) * rY * 0.34;
      const zF2 = Math.sin(a2) * rZ * 0.70;
      const yF2 = yCenterF + Math.cos(a2) * rY * 0.34;

      const n = [0.42, 0.75, Math.sin((a1 + a2) * 0.5) * 0.52];
      mb.addQuad([xStart, yR1, zR1], [xStart, yR2, zR2], [xEnd, yF2, zF2], [xEnd, yF1, zF1], n, glassCol);
    }
  }

  // Flush Curved Cabin Window Strip & Entry Door Outlines on Cylindrical Fuselage Sides
  function addCabinWindowsAndDoors(mb, cylHalf, cy, rY, rZ, numWins, winLen, winH, glassCol, doorCol) {
    const span = cylHalf * 1.66;
    const step = numWins > 1 ? span / (numWins - 1) : 0;
    const yBot = cy + rY * 0.08;
    const yTop = yBot + winH;
    for (let s = -1; s <= 1; s += 2) {
      const zSide = s * (rZ * 0.992);
      const n = [0, 0.12, s];
      for (let w = 0; w < numWins; w++) {
        const wx = cylHalf * 0.80 - w * step;
        const p1 = [wx - winLen * 0.5, yBot, zSide];
        const p2 = [wx + winLen * 0.5, yBot, zSide];
        const p3 = [wx + winLen * 0.5, yTop, zSide];
        const p4 = [wx - winLen * 0.5, yTop, zSide];
        if (s > 0) mb.addQuad(p1, p2, p3, p4, n, glassCol);
        else mb.addQuad(p2, p1, p4, p3, n, glassCol);
      }
      // Forward & Aft Passenger Door Outlines
      if (doorCol) {
        [cylHalf * 0.91, -cylHalf * 0.89].forEach((dx) => {
          const dw = winLen * 1.45;
          const dBot = cy - rY * 0.24;
          const dTop = cy + rY * 0.44;
          const p1 = [dx - dw * 0.5, dBot, zSide];
          const p2 = [dx + dw * 0.5, dBot, zSide];
          const p3 = [dx + dw * 0.5, dTop, zSide];
          const p4 = [dx - dw * 0.5, dTop, zSide];
          if (s > 0) mb.addQuad(p1, p2, p3, p4, n, doorCol);
          else mb.addQuad(p2, p1, p4, p3, n, doorCol);
        });
      }
    }
  }

  // High-Detail 16-Segment Turbofan Engine Nacelle (Sculpted Inlet Lip, Fan Disc, Bypass Cowl & Core Nozzle)
  function addTurbofanNacelle(mb, cx, cy, cz, len, radius, cowlingCol) {
    const silver = [0.82, 0.86, 0.91, 1];
    const fanDark = [0.09, 0.12, 0.16, 1];
    const exhaustCol = [0.28, 0.32, 0.37, 1];
    const xFront = cx + len * 0.5;
    const xRear = cx - len * 0.5;
    // Contoured metallic inlet lip
    mb.addFrustumX(xFront - len * 0.12, cy, cz, radius, radius, xFront, cy, cz, radius * 0.86, radius * 0.86, silver, 16);
    mb.addFrustumX(xFront - len * 0.18, cy, cz, radius * 0.78, radius * 0.78, xFront, cy, cz, radius * 0.86, radius * 0.86, [0.45, 0.50, 0.56, 1], 16);
    // Dark recessed fan blades + polished titanium spinner cone
    mb.addFrustumX(xFront - len * 0.19, cy, cz, 0.01, 0.01, xFront - len * 0.16, cy, cz, radius * 0.79, radius * 0.79, fanDark, 16, false, true);
    mb.addFrustumX(xFront - len * 0.16, cy, cz, radius * 0.22, radius * 0.22, xFront - len * 0.04, cy, cz, 0.02, 0.02, silver, 10, false, true);
    // Sculpted outer bypass barrel (2 smooth stages)
    mb.addFrustumX(cx - len * 0.08, cy, cz, radius * 1.02, radius * 0.99, xFront - len * 0.12, cy, cz, radius, radius, cowlingCol, 16);
    mb.addFrustumX(xRear + len * 0.18, cy, cz, radius * 0.84, radius * 0.84, cx - len * 0.08, cy, cz, radius * 1.02, radius * 0.99, cowlingCol, 16);
    // Primary metallic core exhaust cone
    mb.addFrustumX(xRear - len * 0.10, cy, cz, radius * 0.44, radius * 0.44, xRear + len * 0.18, cy, cz, radius * 0.78, radius * 0.78, exhaustCol, 14, true, false);
  }

  // Real 3D Multi-Blade Propeller + Spinner Cone + Subtle Motion Disc
  function addPropellerAssembly(mb, xBase, py, pz, bladeRadius, numBlades, spinnerLen, spinnerR, spinnerCol) {
    const bladeDark = [0.13, 0.15, 0.18, 1];
    const tipYellow = [0.96, 0.80, 0.12, 1];
    mb.addFrustumX(xBase, py, pz, spinnerR, spinnerR, xBase + spinnerLen * 0.65, py, pz, spinnerR * 0.52, spinnerR * 0.52, spinnerCol, 12);
    mb.addFrustumX(xBase + spinnerLen * 0.65, py, pz, spinnerR * 0.52, spinnerR * 0.52, xBase + spinnerLen, py, pz, 0.02, 0.02, spinnerCol, 10, false, true);

    const bx = xBase + spinnerLen * 0.34;
    const halfChord = Math.max(0.07, bladeRadius * 0.075);
    for (let b = 0; b < numBlades; b++) {
      const ang = (b / numBlades) * Math.PI * 2 + 0.38;
      const dy = Math.sin(ang);
      const dz = Math.cos(ang);
      const pyIn = py + dy * (spinnerR * 0.7);
      const pzIn = pz + dz * (spinnerR * 0.7);
      const pyMid = py + dy * (bladeRadius * 0.86);
      const pzMid = pz + dz * (bladeRadius * 0.86);
      const pyTip = py + dy * bladeRadius;
      const pzTip = pz + dz * bladeRadius;

      const cyPerp = -dz * halfChord;
      const czPerp = dy * halfChord;
      const pitchX = halfChord * 0.45;

      const p1 = [bx - pitchX, pyIn - cyPerp * 0.7, pzIn - czPerp * 0.7];
      const p2 = [bx + pitchX, pyIn + cyPerp * 0.7, pzIn + czPerp * 0.7];
      const p3 = [bx + pitchX * 0.7, pyMid + cyPerp, pzMid + czPerp];
      const p4 = [bx - pitchX * 0.7, pyMid - cyPerp, pzMid - czPerp];
      mb.addQuad(p1, p2, p3, p4, [1, 0, 0], bladeDark);
      mb.addQuad(p4, p3, p2, p1, [-1, 0, 0], bladeDark);

      const t1 = [bx - pitchX * 0.5, pyTip - cyPerp * 0.65, pzTip - czPerp * 0.65];
      const t2 = [bx + pitchX * 0.5, pyTip + cyPerp * 0.65, pzTip + czPerp * 0.65];
      mb.addQuad(p4, p3, t2, t1, [1, 0, 0], tipYellow);
      mb.addQuad(t1, t2, p3, p4, [-1, 0, 0], tipYellow);
    }
    // Thin subtle motion-blur ring
    mb.addFrustumX(bx - 0.015, py, pz, bladeRadius, bladeRadius, bx + 0.015, py, pz, bladeRadius, bladeRadius, [0.78, 0.85, 0.92, 0.28], 16, true, true);
  }

  // 1. GULFSTREAM IV & GULFSTREAM V (20-Seg Fuselage, 6-Ring Ogive Nose, Panoramic Oval Windows & Rear Rolls-Royce Nacelles!)
  function buildGulfstreamMesh(isG5) {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const white = [0.97, 0.98, 1.0, 1];
    const belly = [0.85, 0.89, 0.93, 1];
    const stripe = [0.85, 0.09, 0.13, 1];
    const gold = [0.97, 0.98, 1.0, 1];
    const glass = [0.08, 0.15, 0.24, 1];
    const nacCol = [0.94, 0.96, 1.0, 1];

    const cylHalf = isG5 ? 10.2 : 8.8;
    const rY = 1.24;
    const rZ = 1.18;
    const cy = 2.05;
    const halfSpan = isG5 ? 14.2 : 11.8;
    const tailTopY = isG5 ? 7.9 : 7.2;

    mb.addFrustumX(-cylHalf, cy, 0, rY, rZ, cylHalf, cy, 0, rY, rZ, white, 20);
    addSmoothTailCone(mb, -cylHalf, cy, rY, rZ, 5.4, 0.56, white, 20);
    addOgiveRadome(mb, cylHalf, cy, rY, rZ, 5.0, 0.34, white, [0.22, 0.26, 0.30, 1], 20);

    // Executive double cheatline + flush contoured wraparound windshield + Gulfstream panoramic oval windows
    mb.addFrustumX(-cylHalf - 1.2, cy - 0.14, 0, 0.18, rZ * 0.96 + 0.018, cylHalf + 1.5, cy - 0.16, 0, 0.14, rZ * 0.84 + 0.018, stripe, 16);
    mb.addFrustumX(-cylHalf - 1.0, cy - 0.30, 0, 0.08, rZ * 0.95 + 0.016, cylHalf + 1.2, cy - 0.30, 0, 0.07, rZ * 0.80 + 0.016, gold, 16);
    addContouredWindshield(mb, cylHalf + 0.35, cylHalf + 2.15, cy, rY, rZ, glass);
    addCabinWindowsAndDoors(mb, cylHalf * 0.82, cy, rY, rZ, isG5 ? 7 : 6, 0.96, 0.48, glass, [0.76, 0.81, 0.87, 1]);

    // Wing-body fairing + Swept Low Airfoil Wings + Canted Gulfstream Winglets + Rear Turbofans
    mb.addFrustumX(-4.2, cy - 0.72, 0, 0.50, rZ * 1.12, 4.4, cy - 0.72, 0, 0.46, rZ * 1.08, belly, 14, true, true);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(3.8, -3.1, 1.42, s * 1.04, -3.2, -6.2, 1.94, s * halfSpan, 0.46, 0.16, white, belly);
      mb.addFin3D(-3.3, -6.1, 1.90, -4.5, -6.5, 4.38, s * halfSpan, s * (halfSpan + 0.48), 0.11, stripe);
      mb.addAirfoilWing(-6.2, -8.8, 2.52, s * 0.95, -6.4, -8.7, 2.58, s * 2.18, 0.24, 0.20, white, belly);
      addTurbofanNacelle(mb, -7.6, 2.62, s * 2.18, 5.1, 0.78, nacCol);
    }

    // Dorsal Fin Fillet + Swept Vertical Stabilizer + T-Tail Bullet & Swept Stabilizer
    mb.addFin3D(-5.5, -9.2, cy + rY * 0.85, -8.4, -9.4, cy + rY * 1.45, 0, 0, 0.14, white);
    mb.addFin3D(-8.2, -13.3, cy + 0.95, -12.4, -15.4, tailTopY, 0, 0, 0.22, stripe);
    mb.addFrustumX(-15.7, tailTopY, 0, 0.20, 0.20, -11.6, tailTopY, 0, 0.26, 0.26, white, 12, true, true);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(-12.0, -14.8, tailTopY, 0, -14.0, -15.8, tailTopY - 0.14, s * (isG5 ? 4.4 : 3.9), 0.22, 0.09, white, belly);
    }

    gb.addLandingGearAssembly(cylHalf + 1.2, 1.35, 0.36, 0, 0.36, 0.20, true, false);
    gb.addLandingGearAssembly(-1.3, 1.38, 0.45, -2.15, 0.45, 0.26, true, false);
    gb.addLandingGearAssembly(-1.3, 1.38, 0.45, 2.15, 0.45, 0.26, true, false);

    return {
      mesh: mb.upload(),
      gear: gb.upload(),
      fixedGear: false,
      lights: buildNavLightsForSpan(-4.7, halfSpan + 0.15, 1.95, cy + rY, -cylHalf - 5.4, cy + 0.56)
    };
  }

  // 2. BEECHCRAFT KING AIR 200 (Smooth Pressurized Cabin, PT6A Nacelles + Real 4-Blade Propellers & T-Tail!)
  function buildBeech200Mesh() {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const white = [0.97, 0.98, 1.0, 1];
    const belly = [0.85, 0.88, 0.92, 1];
    const navy = [0.85, 0.09, 0.13, 1];
    const gold = [0.97, 0.98, 1.0, 1];
    const glass = [0.09, 0.18, 0.27, 1];

    const cy = 1.72;
    const rY = 0.98;
    const rZ = 0.92;
    mb.addFrustumX(-4.8, cy, 0, rY, rZ, 4.8, cy, 0, rY, rZ, white, 18);
    addSmoothTailCone(mb, -4.8, cy, rY, rZ, 3.1, 0.34, white, 18);
    addOgiveRadome(mb, 4.8, cy, rY, rZ, 3.3, 0.26, white, [0.18, 0.22, 0.26, 1], 18);

    mb.addFrustumX(-5.2, cy - 0.14, 0, 0.14, rZ + 0.015, 5.8, cy - 0.16, 0, 0.11, rZ * 0.78 + 0.015, navy, 14);
    mb.addFrustumX(-5.0, cy - 0.27, 0, 0.07, rZ + 0.014, 5.5, cy - 0.27, 0, 0.06, rZ * 0.75 + 0.014, gold, 14);
    addContouredWindshield(mb, 4.35, 5.95, cy, rY, rZ, glass);
    addCabinWindowsAndDoors(mb, 3.6, cy, rY, rZ, 5, 0.56, 0.42, glass, null);

    // Straight Low Airfoil Wings + Sculpted PT6A Turboprop Nacelles + Chrome Exhaust Stacks + 4-Blade Props!
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(2.1, -0.7, 1.22, s * 0.84, 1.4, -0.4, 1.64, s * 8.65, 0.36, 0.14, white, belly);
      mb.addFrustumX(-0.6, 1.32, s * 3.25, 0.36, 0.34, 1.4, 1.32, s * 3.25, 0.54, 0.50, white, 14, true, false);
      mb.addFrustumX(1.4, 1.32, s * 3.25, 0.54, 0.50, 3.85, 1.34, s * 3.25, 0.44, 0.42, white, 14);
      // Lower chin air scoop on PT6 nacelle
      mb.addFrustumX(2.4, 1.02, s * 3.25, 0.22, 0.24, 3.75, 1.08, s * 3.25, 0.18, 0.22, navy, 10, true, true);
      addPropellerAssembly(mb, 3.85, 1.34, s * 3.25, 1.36, 4, 0.72, 0.26, [0.86, 0.90, 0.95, 1]);
    }

    mb.addFin3D(-3.0, -5.0, cy + 0.75, -4.6, -5.2, cy + 1.25, 0, 0, 0.10, white);
    mb.addFin3D(-4.5, -7.2, cy + 0.72, -6.2, -8.2, 5.45, 0, 0, 0.16, navy);
    mb.addFrustumX(-8.3, 5.44, 0, 0.16, 0.16, -5.9, 5.44, 0, 0.20, 0.20, white, 10, true, true);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(-6.1, -7.8, 5.42, 0, -6.8, -8.1, 5.42, s * 2.85, 0.18, 0.08, white, belly);
    }

    gb.addLandingGearAssembly(5.9, 1.15, 0.34, 0, 0.34, 0.18, false, false);
    gb.addLandingGearAssembly(0.9, 1.18, 0.40, -3.25, 0.40, 0.20, true, false);
    gb.addLandingGearAssembly(0.9, 1.18, 0.40, 3.25, 0.40, 0.20, true, false);

    return {
      mesh: mb.upload(),
      gear: gb.upload(),
      fixedGear: false,
      lights: buildNavLightsForSpan(0.8, 8.72, 1.64, cy + rY, -7.9, cy + 0.34)
    };
  }

  // 3. BEECHCRAFT BEECHJET 400A (Smooth Ogive Light Jet + Flush Windshield + Rear JT15D Turbofans!)
  function buildBeech400Mesh() {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const white = [0.97, 0.98, 1.0, 1];
    const belly = [0.85, 0.88, 0.92, 1];
    const accent = [0.85, 0.09, 0.13, 1];
    const glass = [0.09, 0.17, 0.26, 1];

    const cy = 1.68;
    const rY = 0.96;
    const rZ = 0.92;
    mb.addFrustumX(-5.4, cy, 0, rY, rZ, 5.4, cy, 0, rY, rZ, white, 18);
    addSmoothTailCone(mb, -5.4, cy, rY, rZ, 3.1, 0.38, white, 18);
    addOgiveRadome(mb, 5.4, cy, rY, rZ, 3.6, 0.28, white, [0.20, 0.24, 0.28, 1], 18);

    mb.addFrustumX(-5.8, cy - 0.14, 0, 0.15, rZ + 0.015, 6.4, cy - 0.16, 0, 0.12, rZ * 0.76 + 0.015, accent, 14);
    addContouredWindshield(mb, 4.85, 6.55, cy, rY, rZ, glass);
    addCabinWindowsAndDoors(mb, 4.1, cy, rY, rZ, 5, 0.54, 0.40, glass, null);

    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(2.3, -1.8, 1.12, s * 0.84, -1.4, -3.5, 1.46, s * 7.35, 0.34, 0.13, white, belly);
      mb.addAirfoilWing(-3.4, -5.2, 2.12, s * 0.82, -3.5, -5.1, 2.16, s * 1.62, 0.20, 0.16, white, belly);
      addTurbofanNacelle(mb, -4.3, 2.18, s * 1.62, 3.5, 0.54, [0.92, 0.95, 0.99, 1]);
    }

    mb.addFin3D(-4.9, -7.8, cy + 0.72, -6.8, -8.8, 5.25, 0, 0, 0.16, accent);
    mb.addFrustumX(-8.9, 5.24, 0, 0.16, 0.16, -6.5, 5.24, 0, 0.20, 0.20, white, 10, true, true);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(-6.7, -8.4, 5.22, 0, -7.5, -8.8, 5.18, s * 2.55, 0.18, 0.08, white, belly);
    }

    gb.addLandingGearAssembly(6.4, 1.1, 0.32, 0, 0.32, 0.16, false, false);
    gb.addLandingGearAssembly(-0.6, 1.12, 0.38, -1.75, 0.38, 0.20, true, false);
    gb.addLandingGearAssembly(-0.6, 1.12, 0.38, 1.75, 0.38, 0.20, true, false);

    return {
      mesh: mb.upload(),
      gear: gb.upload(),
      fixedGear: false,
      lights: buildNavLightsForSpan(-2.5, 7.42, 1.48, cy + rY, -8.5, cy + 0.38)
    };
  }

  // 4. BOMBARDIER DASH 8 Q400 (20-Seg Slender Regional Airframe + PW150A Nacelles + 6-Blade Scimitar Props!)
  function buildDash8Mesh() {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const white = [0.96, 0.98, 1.0, 1];
    const belly = [0.84, 0.88, 0.92, 1];
    const teal = [0.85, 0.09, 0.13, 1];
    const glass = [0.09, 0.18, 0.28, 1];

    const cy = 2.15;
    const rY = 1.36;
    const rZ = 1.32;
    mb.addFrustumX(-12.2, cy, 0, rY, rZ, 12.8, cy, 0, rY, rZ, white, 20);
    addSmoothTailCone(mb, -12.2, cy, rY, rZ, 5.0, 0.64, white, 20);
    addOgiveRadome(mb, 12.8, cy, rY, rZ, 4.7, 0.38, white, [0.16, 0.20, 0.24, 1], 20);

    mb.addFrustumX(-12.8, cy - 0.28, 0, 0.20, rZ + 0.018, 14.0, cy - 0.30, 0, 0.16, rZ * 0.82 + 0.018, teal, 16);
    addContouredWindshield(mb, 13.0, 15.1, cy, rY, rZ, glass);
    addCabinWindowsAndDoors(mb, 11.2, cy, rY, rZ, 16, 0.44, 0.44, glass, [0.74, 0.80, 0.86, 1]);

    // Aerodynamic High-Wing Saddle Fairing + High Straight Wings + Long PW150A Nacelles + 6-Blade Props!
    mb.addFrustumX(-1.4, cy + rY * 0.92, 0, 0.38, 1.48, 3.8, cy + rY * 0.92, 0, 0.36, 1.42, white, 12, true, true);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(3.3, -0.3, 3.56, s * 1.22, 2.1, 0.1, 3.66, s * 14.25, 0.46, 0.17, white, belly);
      mb.addFrustumX(-1.4, 2.92, s * 4.85, 0.42, 0.40, 2.2, 2.86, s * 4.85, 0.68, 0.64, teal, 14, true, false);
      mb.addFrustumX(2.2, 2.86, s * 4.85, 0.68, 0.64, 5.85, 2.86, s * 4.85, 0.56, 0.54, teal, 14);
      addPropellerAssembly(mb, 5.85, 2.86, s * 4.85, 2.05, 6, 0.96, 0.36, [0.92, 0.95, 0.98, 1]);
    }

    // Long Q400 Dorsal Fin Fillet + Swept Vertical Tail + Bullet T-Tail
    mb.addFin3D(-7.2, -11.4, cy + rY * 0.82, -10.8, -11.6, cy + rY * 1.65, 0, 0, 0.16, teal);
    mb.addFin3D(-10.8, -15.6, cy + 1.05, -13.6, -16.8, 8.45, 0, 0, 0.24, teal);
    mb.addFrustumX(-17.1, 8.45, 0, 0.24, 0.24, -13.1, 8.45, 0, 0.28, 0.28, white, 12, true, true);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(-13.4, -16.2, 8.42, 0, -14.4, -16.6, 8.42, s * 4.65, 0.24, 0.10, white, belly);
    }

    gb.addLandingGearAssembly(13.6, 1.35, 0.38, 0, 0.38, 0.20, true, false);
    gb.addLandingGearAssembly(1.1, 2.65, 0.48, -4.85, 0.48, 0.24, true, false);
    gb.addLandingGearAssembly(1.1, 2.65, 0.48, 4.85, 0.48, 0.24, true, false);

    return {
      mesh: mb.upload(),
      gear: gb.upload(),
      fixedGear: false,
      lights: buildNavLightsForSpan(1.5, 14.32, 3.68, cy + rY + 0.25, -17.2, cy + 0.64)
    };
  }

  // 5. CESSNA 172 SKYHAWK (Sculpted Cowling, Panoramic Cabin Glass, Wing V-Struts, 2-Blade Prop & Wheel Spats!)
  function buildC172Mesh() {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const white = [0.97, 0.99, 1.0, 1];
    const belly = [0.86, 0.90, 0.94, 1];
    const trim = [0.85, 0.09, 0.13, 1];
    const glass = [0.10, 0.21, 0.31, 1];

    // Sculpted Cabin + Tapered Lycoming Engine Cowling + Empennage Tailcone
    mb.addFrustumX(-1.8, 1.48, 0, 0.86, 0.80, 2.4, 1.48, 0, 0.86, 0.80, white, 16);
    mb.addFrustumX(2.4, 1.42, 0, 0.80, 0.78, 3.8, 1.38, 0, 0.66, 0.72, white, 16);
    mb.addFrustumX(3.8, 1.38, 0, 0.66, 0.72, 4.65, 1.36, 0, 0.44, 0.56, white, 16, false, true);
    mb.addFrustumX(-7.2, 1.62, 0, 0.20, 0.16, -1.8, 1.48, 0, 0.82, 0.76, white, 16, true, false);
    mb.addFrustumX(-6.8, 1.38, 0, 0.12, 0.20, 4.4, 1.24, 0, 0.15, 0.81, trim, 12);

    // Flush Contoured Windshield + Side Cabin Windows + Rear Omni-Vision Window
    addContouredWindshield(mb, 1.55, 2.85, 1.54, 0.88, 0.80, glass);
    addCabinWindowsAndDoors(mb, 1.15, 1.55, 0.82, 0.79, 2, 1.15, 0.52, glass, null);

    // High Cambered Airfoil Wing + Wing Struts + 2-Blade Propeller & Chrome Spinner
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(2.35, 0.05, 2.56, s * 0.55, 2.15, 0.42, 2.72, s * 6.22, 0.26, 0.13, white, belly);
      const stPts = [[1.25, 0.98, s * 0.72], [1.38, 0.98, s * 0.72], [1.48, 2.56, s * 3.40], [1.35, 2.56, s * 3.40]];
      mb.addQuad(stPts[0], stPts[1], stPts[2], stPts[3], [0, 0, s], white);
      mb.addQuad(stPts[3], stPts[2], stPts[1], stPts[0], [0, 0, -s], white);
    }

    mb.addFin3D(-3.8, -5.6, 1.56, -5.4, -5.8, 2.05, 0, 0, 0.08, trim);
    mb.addFin3D(-5.3, -7.4, 1.62, -6.6, -7.8, 3.85, 0, 0, 0.12, trim);
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(-6.0, -7.4, 1.68, 0, -6.4, -7.5, 1.68, s * 2.35, 0.14, 0.07, white, belly);
    }
    addPropellerAssembly(mb, 4.65, 1.36, 0, 1.24, 2, 0.68, 0.25, trim);

    gb.addLandingGearAssembly(3.5, 1.02, 0.30, 0, 0.28, 0.16, false, false);
    gb.addLandingGearAssembly(0.5, 1.05, 0.32, -1.42, 0.30, 0.18, false, false);
    gb.addLandingGearAssembly(0.5, 1.05, 0.32, 1.42, 0.30, 0.18, false, false);
    gb.addFrustumX(3.05, 0.36, 0, 0.20, 0.16, 3.95, 0.36, 0, 0.14, 0.12, white, 10, true, true);
    gb.addFrustumX(0.05, 0.38, -1.42, 0.22, 0.17, 0.95, 0.38, -1.42, 0.14, 0.12, trim, 10, true, true);
    gb.addFrustumX(0.05, 0.38, 1.42, 0.22, 0.17, 0.95, 0.38, 1.42, 0.14, 0.12, trim, 10, true, true);

    return {
      mesh: mb.upload(),
      gear: gb.upload(),
      fixedGear: true,
      lights: buildNavLightsForSpan(1.3, 6.26, 2.72, 2.62, -7.4, 1.65)
    };
  }

  // 6. PROCEDURAL HIGH-RES AIRLINE LIVERY TEXTURES & COMMERCIAL JET AIRLINERS
  //    (THY, Pegasus, AJet, Emirates, Lufthansa, Default — matching uploaded reference photos!)
  function uploadCanvasTexture(tc) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tc);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function createAirlineLiveryPack(code) {
    // 1. Fuselage Side Billboard Texture (1024x256, transparent background for crisp hull wrap!)
    const sc = document.createElement('canvas');
    sc.width = 1024;
    sc.height = 256;
    const g = sc.getContext('2d');
    g.clearRect(0, 0, 1024, 256);

    // 2. Vertical Tail Fin Texture (512x512, opaque vibrant airline tail!)
    const tc = document.createElement('canvas');
    tc.width = 512;
    tc.height = 512;
    const tg = tc.getContext('2d');

    let wingletCol = [0.12, 0.48, 0.86, 1];
    let bellyAccentCol = null;

    if (code === 'THY') {
      // TURKISH AIRLINES (1000248846.jpg): Bold dark navy "TURKISH AIRLINES" + subtle grey tulip + red bird tail
      g.fillStyle = '#0f2747';
      g.font = '900 58px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('TURKISH AIRLINES', 125, 92);
      // Red/white miniature globe badge ahead of title
      g.fillStyle = '#dc2626';
      g.beginPath();
      g.arc(92, 92, 22, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#ffffff';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(92, 92, 16, 0, Math.PI * 2);
      g.stroke();
      // Subtle grey curved belly-tulip swoosh along lower rear fuselage
      g.fillStyle = 'rgba(148, 163, 184, 0.42)';
      g.beginPath();
      g.moveTo(460, 256);
      g.quadraticCurveTo(720, 170, 990, 215);
      g.lineTo(1024, 256);
      g.closePath();
      g.fill();

      // Tail: iconic crimson red with white circular THY goose emblem!
      tg.fillStyle = '#d91620';
      tg.fillRect(0, 0, 512, 512);
      tg.strokeStyle = '#ffffff';
      tg.lineWidth = 22;
      tg.beginPath();
      tg.arc(265, 255, 132, 0, Math.PI * 2);
      tg.stroke();
      tg.fillStyle = '#ffffff';
      tg.beginPath();
      tg.moveTo(185, 325);
      tg.quadraticCurveTo(235, 235, 335, 175);
      tg.quadraticCurveTo(288, 252, 345, 290);
      tg.quadraticCurveTo(255, 292, 185, 325);
      tg.fill();
      wingletCol = [0.86, 0.10, 0.14, 1];
    } else if (code === 'PEGASUS') {
      // PEGASUS (1000248850.jpg): Bold red "flypgs.com" + bright golden-yellow tail with diagonal red "PEGASUS"
      g.fillStyle = '#dc2626';
      g.font = '900 84px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('flypgs.com', 108, 118);
      // Red door outlines matching photo
      g.strokeStyle = '#dc2626';
      g.lineWidth = 6;
      g.strokeRect(58, 72, 34, 110);
      g.strokeRect(510, 88, 26, 72);
      g.strokeRect(548, 88, 26, 72);

      // Tail: Vivid golden yellow with diagonal bold red "PEGASUS" lettering!
      const yGrad = tg.createLinearGradient(0, 0, 512, 512);
      yGrad.addColorStop(0, '#facc15');
      yGrad.addColorStop(1, '#f59e0b');
      tg.fillStyle = yGrad;
      tg.fillRect(0, 0, 512, 512);
      tg.save();
      tg.translate(275, 265);
      tg.rotate(-0.88);
      tg.fillStyle = '#d91620';
      tg.font = '900 90px "Segoe UI", Arial, sans-serif';
      tg.textAlign = 'center';
      tg.textBaseline = 'middle';
      tg.fillText('PEGASUS', 0, 0);
      tg.restore();
      wingletCol = [0.97, 0.72, 0.06, 1];
    } else if (code === 'AJET') {
      // AJET (1000248848.jpg): Bold blue/navy "AJet" + blue aft sweep + cobalt blue tail with crisp white "A"
      g.fillStyle = '#0369a1';
      g.beginPath();
      g.moveTo(118, 165);
      g.lineTo(175, 42);
      g.lineTo(222, 165);
      g.lineTo(192, 165);
      g.lineTo(172, 108);
      g.lineTo(148, 165);
      g.closePath();
      g.fill();
      g.fillStyle = '#0c2340';
      g.font = '900 104px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('Jet', 228, 116);
      // Blue aft fuselage sweep near tail
      g.fillStyle = '#0284c7';
      g.beginPath();
      g.moveTo(760, 256);
      g.lineTo(940, 120);
      g.lineTo(1024, 120);
      g.lineTo(1024, 256);
      g.closePath();
      g.fill();
      g.fillStyle = '#0c2340';
      g.font = 'bold 28px "Segoe UI", Arial, sans-serif';
      g.fillText('AnadoluJet', 690, 215);

      // Tail: Vibrant cobalt blue with bold white stylized "A"
      const bGrad = tg.createLinearGradient(0, 0, 512, 512);
      bGrad.addColorStop(0, '#0284c7');
      bGrad.addColorStop(1, '#1d4ed8');
      tg.fillStyle = bGrad;
      tg.fillRect(0, 0, 512, 512);
      tg.strokeStyle = '#ffffff';
      tg.lineWidth = 34;
      tg.lineJoin = 'miter';
      tg.beginPath();
      tg.moveTo(130, 415);
      tg.lineTo(260, 95);
      tg.lineTo(395, 415);
      tg.stroke();
      tg.beginPath();
      tg.moveTo(175, 310);
      tg.lineTo(335, 250);
      tg.stroke();
      wingletCol = [0.04, 0.48, 0.84, 1];
    } else if (code === 'EMIRATES') {
      // EMIRATES (1000248844.jpg): Large metallic gold "Emirates" + red lower belly + UAE tricolor flag tail!
      const goldGrad = g.createLinearGradient(0, 40, 0, 185);
      goldGrad.addColorStop(0, '#e5c158');
      goldGrad.addColorStop(0.5, '#b8860b');
      goldGrad.addColorStop(1, '#d4af37');
      g.fillStyle = goldGrad;
      g.font = '900 108px Georgia, "Times New Roman", serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('Emirates', 92, 110);
      // Signature red belly strip
      g.fillStyle = '#c8102e';
      g.fillRect(360, 205, 520, 51);
      g.fillStyle = '#f8fafc';
      g.font = 'italic bold 28px Georgia, serif';
      g.fillText('Emirates', 530, 232);

      // Tail: Flowing UAE Flag ribbons (Red, Green, White, Black)
      tg.fillStyle = '#f8fafc';
      tg.fillRect(0, 0, 512, 512);
      tg.fillStyle = '#c8102e';
      tg.fillRect(0, 0, 145, 512);
      tg.fillStyle = '#007a3d';
      tg.beginPath();
      tg.moveTo(145, 0); tg.lineTo(512, 0); tg.lineTo(512, 175);
      tg.quadraticCurveTo(320, 210, 145, 165); tg.closePath(); tg.fill();
      tg.fillStyle = '#111827';
      tg.beginPath();
      tg.moveTo(145, 345); tg.quadraticCurveTo(320, 315, 512, 345);
      tg.lineTo(512, 512); tg.lineTo(145, 512); tg.closePath(); tg.fill();
      wingletCol = [0.78, 0.08, 0.16, 1];
      bellyAccentCol = [0.78, 0.08, 0.16, 1];
    } else if (code === 'LUFTHANSA') {
      // LUFTHANSA: Deep navy "Lufthansa" + yellow welcome accent + deep navy tail with white circle & crane
      g.fillStyle = '#05164d';
      g.font = '900 66px "Segoe UI", Arial, sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('Lufthansa', 120, 96);
      // Iconic small yellow rectangle accent near forward door
      g.fillStyle = '#facc15';
      g.fillRect(72, 108, 28, 12);
      // Deep navy sweeping aft fuselage
      g.fillStyle = '#05164d';
      g.beginPath();
      g.moveTo(740, 256);
      g.lineTo(915, 95);
      g.lineTo(1024, 95);
      g.lineTo(1024, 256);
      g.closePath();
      g.fill();

      // Tail: Deep Lufthansa Navy with crisp white circle & stylized flying crane!
      tg.fillStyle = '#05164d';
      tg.fillRect(0, 0, 512, 512);
      tg.strokeStyle = '#ffffff';
      tg.lineWidth = 20;
      tg.beginPath();
      tg.arc(262, 258, 134, 0, Math.PI * 2);
      tg.stroke();
      tg.fillStyle = '#ffffff';
      tg.beginPath();
      tg.moveTo(155, 255);
      tg.lineTo(365, 225);
      tg.lineTo(275, 268);
      tg.lineTo(320, 325);
      tg.lineTo(235, 282);
      tg.closePath();
      tg.fill();
      wingletCol = [0.04, 0.10, 0.34, 1];
    } else {
      // DEFAULT: Clean modern blue-silver executive/airliner stripe
      g.fillStyle = '#0284c7';
      g.fillRect(60, 152, 920, 14);
      g.fillStyle = '#38bdf8';
      g.fillRect(60, 170, 920, 7);
      tg.fillStyle = '#0369a1';
      tg.fillRect(0, 0, 512, 512);
      tg.fillStyle = '#38bdf8';
      tg.beginPath();
      tg.moveTo(0, 390); tg.lineTo(512, 180); tg.lineTo(512, 260); tg.lineTo(0, 465); tg.closePath(); tg.fill();
      wingletCol = [0.08, 0.52, 0.82, 1];
    }

    return {
      code,
      sideTex: uploadCanvasTexture(sc),
      tailTex: uploadCanvasTexture(tc),
      wingletCol,
      bellyAccentCol
    };
  }

  const LIVERY_PACKS = {
    THY: createAirlineLiveryPack('THY'),
    PEGASUS: createAirlineLiveryPack('PEGASUS'),
    AJET: createAirlineLiveryPack('AJET'),
    EMIRATES: createAirlineLiveryPack('EMIRATES'),
    LUFTHANSA: createAirlineLiveryPack('LUFTHANSA'),
    DEFAULT: createAirlineLiveryPack('DEFAULT')
  };

  function getLiveryPackForAc(ac) {
    const code = AIRPORT.resolveAircraftLivery ? AIRPORT.resolveAircraftLivery(ac.livery, ac.callsign) : 'DEFAULT';
    return LIVERY_PACKS[code] || LIVERY_PACKS.DEFAULT;
  }

  function buildAirlinerMesh(lengthScale = 1.0, isWidebody = false) {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const tailMb = new MeshBuilder();
    const sideMb = new MeshBuilder();
    const white = [0.96, 0.98, 1.0, 1];
    const belly = [0.80, 0.84, 0.89, 1];
    const glass = [0.08, 0.15, 0.24, 1];
    const engineCol = [0.93, 0.95, 0.99, 1];

    const cylHalf = 12.8 * lengthScale;
    const rY = (isWidebody ? 2.05 : 1.92) * lengthScale * (isWidebody ? 0.86 : 1.0);
    const rZ = (isWidebody ? 1.98 : 1.84) * lengthScale * (isWidebody ? 0.86 : 1.0);
    const cy = 2.55 * lengthScale;
    const span = 17.8 * lengthScale;

    mb.addFrustumX(-cylHalf, cy, 0, rY, rZ, cylHalf, cy, 0, rY, rZ, white, 20);
    mb.addFrustumX(-5.2 * lengthScale, cy - rY * 0.64, 0, rY * 0.46, rZ * 1.07, 5.4 * lengthScale, cy - rY * 0.64, 0, rY * 0.43, rZ * 1.04, belly, 14, true, true);

    addOgiveRadome(mb, cylHalf, cy, rY, rZ, 5.5 * lengthScale, 0.52 * lengthScale, white, [0.88, 0.91, 0.95, 1], 20);
    addContouredWindshield(mb, cylHalf + 0.55 * lengthScale, cylHalf + 2.75 * lengthScale, cy, rY, rZ, glass);
    addCabinWindowsAndDoors(
      mb,
      cylHalf,
      cy,
      rY,
      rZ,
      isWidebody ? 28 : 20,
      0.34 * lengthScale,
      0.38 * lengthScale,
      glass,
      [0.72, 0.78, 0.85, 1]
    );
    addSmoothTailCone(mb, -cylHalf, cy, rY, rZ, 6.8 * lengthScale, rY * 0.40, white, 20);

    // Curved Left & Right Fuselage Livery Billboard Panels (properly UV-mapped left-to-right on BOTH sides!)
    const xF = cylHalf * 0.96;
    const xR = -cylHalf * 0.98;
    const bbSegs = 4;
    for (let s = -1; s <= 1; s += 2) {
      for (let k = 0; k < bbSegs; k++) {
        // Angle from upper cabin (+52 deg) down to lower fuselage (-42 deg)
        const a1 = (0.90 - (k / bbSegs) * 1.62);
        const a2 = (0.90 - ((k + 1) / bbSegs) * 1.62);
        const y1 = cy + Math.sin(a1) * (rY + 0.045);
        const z1 = s * Math.cos(a1) * (rZ + 0.045);
        const y2 = cy + Math.sin(a2) * (rY + 0.045);
        const z2 = s * Math.cos(a2) * (rZ + 0.045);
        const v1 = k / bbSegs;
        const v2 = (k + 1) / bbSegs;
        const n = [0, Math.sin((a1 + a2) * 0.5), s * Math.cos((a1 + a2) * 0.5)];
        if (s > 0) {
          // Starboard (+Z): nose is to the right when viewed from outside -> u=0 at nose (xF), u=1 at rear (xR)
          sideMb.addQuad([xF, y1, z1], [xR, y1, z1], [xR, y2, z2], [xF, y2, z2], n, [1, 1, 1, 1], [[0, v1], [1, v1], [1, v2], [0, v2]]);
        } else {
          // Port (-Z): nose is to the left when viewed from outside -> u=0 at nose (xF), u=1 at rear (xR)
          sideMb.addQuad([xR, y1, z1], [xF, y1, z1], [xF, y2, z2], [xR, y2, z2], n, [1, 1, 1, 1], [[1, v1], [0, v1], [0, v2], [1, v2]]);
        }
      }
    }

    // Swept 3D Cambered Airfoil Wings + Flap Track Fairings + Winglets + High-Bypass Turbofans
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(
        5.1 * lengthScale,
        -3.3 * lengthScale,
        cy - rY * 0.32,
        s * rZ * 0.86,
        -2.8 * lengthScale,
        -6.8 * lengthScale,
        cy + rY * 0.28,
        s * span,
        0.74 * lengthScale,
        0.21 * lengthScale,
        [0.92, 0.95, 0.98, 1],
        belly
      );
      // Winglets carry tail texture color cleanly!
      tailMb.addFin3D(
        -3.0 * lengthScale,
        -6.6 * lengthScale,
        cy + rY * 0.25,
        -4.5 * lengthScale,
        -7.1 * lengthScale,
        cy + rY * 1.68,
        s * span,
        s * (span + 0.58 * lengthScale),
        0.13 * lengthScale,
        [1, 1, 1, 1]
      );
      [0.34, 0.54, 0.74].forEach((f) => {
        const fx = (-2.2 - f * 3.5) * lengthScale;
        const fz = s * span * f;
        const fy = cy - rY * 0.32 + f * rY * 0.52 - 0.24 * lengthScale;
        mb.addFrustumX(fx - 1.5 * lengthScale, fy, fz, 0.13 * lengthScale, 0.11 * lengthScale, fx + 0.8 * lengthScale, fy, fz, 0.17 * lengthScale, 0.14 * lengthScale, belly, 8, true, true);
      });
      const engZ = s * 5.9 * lengthScale;
      const engY = cy - rY * 0.70;
      mb.addFin3D(3.4 * lengthScale, -0.5 * lengthScale, engY + 0.45 * lengthScale, 2.2 * lengthScale, -1.3 * lengthScale, cy - rY * 0.16, engZ, engZ, 0.18 * lengthScale, belly);
      addTurbofanNacelle(mb, 2.3 * lengthScale, engY, engZ, 4.9 * lengthScale, 1.10 * lengthScale, engineCol);
    }

    // Swept 3D Horizontal Tailplane
    for (let s = -1; s <= 1; s += 2) {
      mb.addAirfoilWing(
        -cylHalf - 0.8 * lengthScale,
        -cylHalf - 4.9 * lengthScale,
        cy + rY * 0.26,
        s * 0.45,
        -cylHalf - 3.9 * lengthScale,
        -cylHalf - 6.3 * lengthScale,
        cy + rY * 0.64,
        s * 6.5 * lengthScale,
        0.34 * lengthScale,
        0.11 * lengthScale,
        [0.90, 0.93, 0.97, 1],
        belly
      );
    }

    // UV-Mapped Vertical Tail Fin (BOTH sides textured crisply with THY / Pegasus / AJet / Emirates / Lufthansa tail logo!)
    const bxF = -cylHalf * 0.74;
    const bxR = -cylHalf - 5.3 * lengthScale;
    const by = cy + rY * 0.72;
    const txF = -cylHalf - 3.7 * lengthScale;
    const txR = -cylHalf - 6.6 * lengthScale;
    const ty = cy + rY + 7.1 * lengthScale;
    const ht = 0.27 * lengthScale;

    // Starboard (+Z) & Port (-Z) textured tail fin faces + leading/trailing/top caps
    tailMb.addQuad([bxF, by, ht], [bxR, by, ht], [txR, ty, ht * 0.6], [txF, ty, ht * 0.6], [0, 0.08, 1], [1, 1, 1, 1], [[0.06, 0.98], [0.96, 0.98], [0.96, 0.04], [0.16, 0.04]]);
    tailMb.addQuad([bxR, by, -ht], [bxF, by, -ht], [txF, ty, -ht * 0.6], [txR, ty, -ht * 0.6], [0, 0.08, -1], [1, 1, 1, 1], [[0.96, 0.98], [0.06, 0.98], [0.16, 0.04], [0.96, 0.04]]);
    tailMb.addQuad([bxF, by, -ht], [bxF, by, ht], [txF, ty, ht * 0.6], [txF, ty, -ht * 0.6], [0.85, 0.5, 0], [1, 1, 1, 1], [[0.05, 0.95], [0.08, 0.95], [0.08, 0.05], [0.05, 0.05]]);
    tailMb.addQuad([bxR, by, ht], [bxR, by, -ht], [txR, ty, -ht * 0.6], [txR, ty, ht * 0.6], [-0.95, 0.1, 0], [1, 1, 1, 1], [[0.95, 0.95], [0.98, 0.95], [0.98, 0.05], [0.95, 0.05]]);
    tailMb.addQuad([txF, ty, -ht * 0.6], [txF, ty, ht * 0.6], [txR, ty, ht * 0.6], [txR, ty, -ht * 0.6], [0, 1, 0], [1, 1, 1, 1], [[0.1, 0.04], [0.1, 0.06], [0.9, 0.06], [0.9, 0.04]]);

    gb.addLandingGearAssembly(cylHalf + 1.4 * lengthScale, cy - rY * 0.75, 0.45 * lengthScale, 0, 0.44 * lengthScale, 0.24 * lengthScale, true, false);
    gb.addLandingGearAssembly(-1.4 * lengthScale, cy - rY * 0.55, 0.58 * lengthScale, -3.1 * lengthScale, 0.56 * lengthScale, 0.30 * lengthScale, true, isWidebody);
    gb.addLandingGearAssembly(-1.4 * lengthScale, cy - rY * 0.55, 0.58 * lengthScale, 3.1 * lengthScale, 0.56 * lengthScale, 0.30 * lengthScale, true, isWidebody);

    return {
      mesh: mb.upload(),
      tailMesh: tailMb.upload(),
      sideMesh: sideMb.upload(),
      gear: gb.upload(),
      isLiveryAirliner: true,
      fixedGear: false,
      lights: buildNavLightsForSpan(
        -4.8 * lengthScale,
        span + 0.15 * lengthScale,
        cy + rY * 0.28,
        cy + rY,
        -cylHalf - 6.9 * lengthScale,
        cy + rY * 0.40
      )
    };
  }

  // 7. RED & WHITE 3D HELICOPTER MODELS (EC35 Eurocopter EC135, A109 Leonardo AW109, B412 Bell 412EP)
  function buildHeliRotorMesh(bladeRadius, numBlades) {
    const mb = new MeshBuilder();
    const hub = [0.22, 0.25, 0.29, 1];
    const bladeDark = [0.14, 0.16, 0.20, 1];
    const tipRed = [0.92, 0.14, 0.16, 1];
    mb.addBox(0, 0, 0, 0.65, 0.30, 0.65, hub);
    for (let i = 0; i < numBlades; i++) {
      const a = (i / numBlades) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = -sa * 0.20;
      const pz = ca * 0.20;
      const rMid = bladeRadius * 0.84;
      const p1 = [ca * 0.3 - px, 0.04, sa * 0.3 - pz];
      const p2 = [ca * 0.3 + px, 0.04, sa * 0.3 + pz];
      const p3 = [ca * rMid + px, 0.04, sa * rMid + pz];
      const p4 = [ca * rMid - px, 0.04, sa * rMid - pz];
      mb.addQuad(p1, p2, p3, p4, [0, 1, 0], bladeDark);
      mb.addQuad(p4, p3, p2, p1, [0, -1, 0], bladeDark);

      const t1 = [ca * bladeRadius - px * 0.85, 0.04, sa * bladeRadius - pz * 0.85];
      const t2 = [ca * bladeRadius + px * 0.85, 0.04, sa * bladeRadius + pz * 0.85];
      mb.addQuad(p4, p3, t2, t1, [0, 1, 0], tipRed);
      mb.addQuad(t1, t2, p3, p4, [0, -1, 0], tipRed);
    }
    return mb.upload();
  }

  function buildHelicopterMesh(variant) {
    const mb = new MeshBuilder();
    const gb = new MeshBuilder();
    const white = [0.97, 0.98, 1.0, 1];
    const red = [0.88, 0.12, 0.15, 1];
    const darkRed = [0.68, 0.09, 0.12, 1];
    const glass = [0.09, 0.19, 0.29, 1];
    const metal = [0.35, 0.40, 0.46, 1];

    const isEC35 = variant === 'EC35';
    const isA109 = variant === 'A109';
    const isB412 = variant === 'B412';

    const scaleL = isB412 ? 1.25 : isA109 ? 1.08 : 1.0;
    const cy = isB412 ? 1.85 : 1.58;
    const rY = (isB412 ? 1.15 : 0.98) * (isA109 ? 0.92 : 1.0);
    const rZ = (isB412 ? 1.12 : 0.96) * (isA109 ? 0.88 : 1.0);
    const cabHalf = 2.55 * scaleL;

    // Lower Red Fuselage Hull + Upper White Cabin Cowling (Signature Red & White EMS/VIP Livery!)
    mb.addFrustumX(-cabHalf, cy, 0, rY, rZ, cabHalf * 0.65, cy, 0, rY, rZ, white, 16);
    mb.addFrustumX(-cabHalf * 1.02, cy - rY * 0.34, 0, rY * 0.68, rZ * 1.02, cabHalf * 0.88, cy - rY * 0.36, 0, rY * 0.62, rZ * 0.98, red, 16, true, true);
    // Sculpted Nose (A109 sharper executive nose, EC135/B412 rounded panoramic nose)
    addOgiveRadome(mb, cabHalf * 0.65, cy - 0.06, rY * 0.98, rZ * 0.96, (isA109 ? 2.85 : 2.15) * scaleL, 0.38, red, white, 16);
    addContouredWindshield(mb, cabHalf * 0.25, cabHalf * 1.12, cy + 0.05, rY, rZ, glass);
    addCabinWindowsAndDoors(mb, cabHalf * 0.72, cy + 0.06, rY, rZ, isB412 ? 3 : 2, 0.92 * scaleL, 0.56, glass, null);

    // Upper Twin-Turbine Engine Doghouse & Rotor Mast Housing (Red-White)
    mb.addFrustumX(-cabHalf * 0.95, cy + rY * 0.82, 0, 0.42, 0.62, cabHalf * 0.35, cy + rY * 0.86, 0, 0.46, 0.64, red, 12, true, true);
    const mastY = cy + rY + 0.95;
    mb.addBox(0, (cy + rY + mastY) * 0.5, 0, 0.34, 1.0, 0.34, metal);

    // Slender Tapered Tail Boom (White with Red Racing Stripe)
    const tailLen = (isB412 ? 6.8 : 5.6) * scaleL;
    mb.addFrustumX(-cabHalf - tailLen, cy + 0.58, 0, 0.24, 0.22, -cabHalf, cy + 0.22, 0, 0.62, 0.56, white, 12);
    mb.addFrustumX(-cabHalf - tailLen * 0.9, cy + 0.50, 0, 0.14, 0.24, -cabHalf + 0.2, cy + 0.16, 0, 0.20, 0.59, red, 10);

    // Horizontal Tail Stabilizer
    const stabX = -cabHalf - tailLen * 0.62;
    mb.addAirfoilWing(stabX + 0.45, stabX - 0.35, cy + 0.48, 0, stabX + 0.25, stabX - 0.35, cy + 0.48, 1.55 * scaleL, 0.12, 0.06, red, darkRed);
    mb.addAirfoilWing(stabX + 0.45, stabX - 0.35, cy + 0.48, 0, stabX + 0.25, stabX - 0.35, cy + 0.48, -1.55 * scaleL, 0.12, 0.06, red, darkRed);

    // Tail Fin & Rotor: EC135 has iconic shrouded Fenestron ring; A109/B412 have swept vertical fin + tail rotor!
    const tailX = -cabHalf - tailLen;
    if (isEC35) {
      mb.addFin3D(tailX + 0.95, tailX - 0.75, cy + 0.15, tailX + 0.10, tailX - 1.05, cy + 2.55, 0, 0, 0.16, red);
      mb.addBox(tailX - 0.15, cy + 1.05, 0, 0.95, 0.95, 0.36, white);
      mb.addBox(tailX - 0.15, cy + 1.05, 0, 0.62, 0.62, 0.42, [0.10, 0.14, 0.18, 1]);
    } else {
      mb.addFin3D(tailX + 0.85, tailX - 0.45, cy + 0.32, tailX + 0.05, tailX - 0.85, cy + 2.45 * scaleL, 0, 0, 0.14, red);
      mb.addBox(tailX - 0.25, cy + 1.85 * scaleL, 0.34, 0.20, 1.65, 0.10, [0.14, 0.16, 0.20, 1]);
      mb.addBox(tailX - 0.25, cy + 1.85 * scaleL, 0.34, 1.65, 0.20, 0.10, [0.14, 0.16, 0.20, 1]);
    }

    // Landing Gear: A109 has sleek wheeled gear; EC135 & B412 have twin tubular skids!
    if (isA109) {
      gb.addLandingGearAssembly(cabHalf * 1.15, cy - rY * 0.65, 0.28, 0, 0.26, 0.15, false, false);
      gb.addLandingGearAssembly(-0.55, cy - rY * 0.60, 0.30, -1.25, 0.28, 0.16, false, false);
      gb.addLandingGearAssembly(-0.55, cy - rY * 0.60, 0.30, 1.25, 0.28, 0.16, false, false);
    } else {
      const skidZ = isB412 ? 1.38 : 1.18;
      const skidLen = isB412 ? 4.8 : 3.9;
      [-skidZ, skidZ].forEach((sz) => {
        gb.addBox(0.2, 0.16, sz, skidLen, 0.14, 0.14, metal);
        gb.addBox(1.1, (cy - rY * 0.65) * 0.5, sz * 0.86, 0.14, cy - rY * 0.55, 0.14, metal);
        gb.addBox(-1.0, (cy - rY * 0.65) * 0.5, sz * 0.86, 0.14, cy - rY * 0.55, 0.14, metal);
      });
    }

    const rotorR = isB412 ? 7.0 : isA109 ? 5.5 : 5.15;
    return {
      mesh: mb.upload(),
      gear: gb.upload(),
      rotor: buildHeliRotorMesh(rotorR, 4),
      rotorY: mastY,
      isHeli: true,
      fixedGear: !isA109,
      lights: buildNavLightsForSpan(0.2, rZ + 0.3, cy, mastY + 0.12, tailX - 0.6, cy + 2.3)
    };
  }

  // THY kaplaması: küçük uçaklara gövde yazısı ve kuyruk dokusu
  function addThyPanels(entry, xF, xR, cy, rY, rZ, fin) {
    const tail = new MeshBuilder();
    const side = new MeshBuilder();
    for (let s = -1; s <= 1; s += 2) {
      for (let k = 0; k < 4; k++) {
        const a1 = 0.9 - (k / 4) * 1.62, a2 = 0.9 - ((k + 1) / 4) * 1.62;
        const y1 = cy + Math.sin(a1) * (rY + 0.045), z1 = s * Math.cos(a1) * (rZ + 0.045);
        const y2 = cy + Math.sin(a2) * (rY + 0.045), z2 = s * Math.cos(a2) * (rZ + 0.045);
        const v1 = k / 4, v2 = (k + 1) / 4, n = [0, Math.sin((a1 + a2) / 2), s * Math.cos((a1 + a2) / 2)];
        if (s > 0) side.addQuad([xF, y1, z1], [xR, y1, z1], [xR, y2, z2], [xF, y2, z2], n, [1, 1, 1, 1], [[0, v1], [1, v1], [1, v2], [0, v2]]);
        else side.addQuad([xR, y1, z1], [xF, y1, z1], [xF, y2, z2], [xR, y2, z2], n, [1, 1, 1, 1], [[1, v1], [0, v1], [0, v2], [1, v2]]);
      }
    }
    const [bF, bR, by, tF, tR, ty, t] = fin;
    const z = t + 0.04;
    tail.addQuad([bF, by, z], [bR, by, z], [tR, ty, z], [tF, ty, z], [0, 0, 1], [1, 1, 1, 1], [[0.06, 0.98], [0.96, 0.98], [0.96, 0.04], [0.16, 0.04]]);
    tail.addQuad([bR, by, -z], [bF, by, -z], [tF, ty, -z], [tR, ty, -z], [0, 0, -1], [1, 1, 1, 1], [[0.96, 0.98], [0.06, 0.98], [0.16, 0.04], [0.96, 0.04]]);
    Object.assign(entry, { tailMesh: tail.upload(), sideMesh: side.upload(), isLiveryAirliner: true });
  }

  const fleetModels = {
    GLF4: buildGulfstreamMesh(false),
    GLF5: buildGulfstreamMesh(true),
    BE20: buildBeech200Mesh(),
    BE40: buildBeech400Mesh(),
    C172: buildC172Mesh(),
    DH8D: buildDash8Mesh(),
    B738: buildAirlinerMesh(1.0, false),
    A320: buildAirlinerMesh(0.96, false),
    A333: buildAirlinerMesh(1.48, true),
    EC35: buildHelicopterMesh('EC35'),
    A109: buildHelicopterMesh('A109'),
    B412: buildHelicopterMesh('B412')
  };

  addThyPanels(fleetModels.GLF4, 8.4, -8.6, 2.05, 1.24, 1.18, [-8.2, -13.3, 3.0, -12.4, -15.4, 7.2, 0.22]);
  addThyPanels(fleetModels.GLF5, 9.8, -10.0, 2.05, 1.24, 1.18, [-8.2, -13.3, 3.0, -12.4, -15.4, 7.9, 0.22]);
  addThyPanels(fleetModels.BE20, 4.6, -4.7, 1.72, 0.98, 0.92, [-4.5, -7.2, 2.44, -6.2, -8.2, 5.45, 0.16]);
  addThyPanels(fleetModels.BE40, 5.2, -5.3, 1.68, 0.96, 0.92, [-4.9, -7.8, 2.4, -6.8, -8.8, 5.25, 0.16]);
  addThyPanels(fleetModels.DH8D, 12.2, -11.8, 2.15, 1.36, 1.32, [-10.8, -15.6, 3.2, -13.6, -16.8, 8.45, 0.24]);
  addThyPanels(fleetModels.C172, 2.3, -1.8, 1.48, 0.86, 0.8, [-5.3, -7.4, 1.62, -6.6, -7.8, 3.85, 0.12]);

  function selectAircraftModelEntry(ac) {
    const t = ac.aircraftType || (ac.rules === 'VFR' ? 'GLF4' : 'B738');
    return fleetModels[t] || fleetModels.B738;
  }

  // GROUND VEHICLES & PERSON MESHES
  const meshFollowMe = (function () {
    const mb = new MeshBuilder();
    const yellow = [0.98, 0.80, 0.08, 1];
    const black = [0.12, 0.14, 0.16, 1];
    mb.addBox(0, 0.8, 0, 5.2, 1.0, 2.2, yellow);
    mb.addBox(-0.3, 1.6, 0, 2.8, 0.85, 2.0, yellow);
    mb.addBox(0.8, 1.6, 0, 0.8, 0.7, 1.9, [0.14, 0.24, 0.34, 1]);
    mb.addBox(-1.5, 2.35, 0, 0.25, 0.75, 1.7, black);
    mb.addBox(-1.45, 2.35, -0.45, 0.28, 0.35, 0.45, yellow);
    mb.addBox(-1.45, 2.35, 0.45, 0.28, 0.35, 0.45, yellow);
    [-1.6, 1.6].forEach((wx) => [-1.05, 1.05].forEach((wz) => mb.addBox(wx, 0.4, wz, 0.85, 0.8, 0.35, black)));
    return mb.upload();
  })();

  const meshFireTruck = (function () {
    const mb = new MeshBuilder();
    const red = [0.88, 0.12, 0.12, 1];
    const white = [0.95, 0.96, 0.98, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    mb.addBox(0, 1.7, 0, 11.2, 2.4, 3.0, red);
    mb.addBox(0, 1.5, 0, 11.25, 0.45, 3.04, white);
    mb.addBox(4.8, 2.2, 0, 1.7, 1.1, 2.85, [0.12, 0.22, 0.32, 1]);
    mb.addBox(3.5, 3.25, 0, 2.2, 0.55, 0.55, white);
    [-3.8, 0, 3.8].forEach((wx) => [-1.45, 1.45].forEach((wz) => mb.addBox(wx, 0.6, wz, 1.25, 1.2, 0.45, dark)));
    return mb.upload();
  })();

  const meshAmbulance = (function () {
    const mb = new MeshBuilder();
    const white = [0.96, 0.98, 1.0, 1];
    const red = [0.88, 0.14, 0.16, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    mb.addBox(-0.5, 1.55, 0, 5.4, 2.2, 2.35, white);
    mb.addBox(-0.5, 1.4, 0, 5.45, 0.42, 2.4, red);
    mb.addBox(2.8, 1.15, 0, 1.6, 1.4, 2.25, white);
    mb.addBox(2.6, 1.85, 0, 1.0, 0.75, 2.15, [0.14, 0.24, 0.34, 1]);
    [-2.0, 2.2].forEach((wx) => [-1.15, 1.15].forEach((wz) => mb.addBox(wx, 0.45, wz, 0.9, 0.9, 0.35, dark)));
    return mb.upload();
  })();

  // Sleek Towbarless Pushback Towcar (matching 1000248840.jpg!)
  const meshPushback = (function () {
    const mb = new MeshBuilder();
    const white = [0.94, 0.96, 0.98, 1];
    const yellow = [0.96, 0.74, 0.08, 1];
    const dark = [0.14, 0.16, 0.19, 1];
    const glass = [0.12, 0.22, 0.32, 1];
    mb.addBox(0, 0.78, 0, 6.8, 0.96, 3.1, white);
    mb.addBox(0, 0.42, 0, 6.9, 0.28, 3.18, yellow);
    mb.addBox(-1.6, 0.92, 0, 2.0, 0.45, 2.2, dark); // Nose-wheel cradle bay
    mb.addBox(1.7, 1.48, 0, 2.1, 0.76, 2.3, glass);
    mb.addBox(1.7, 1.90, 0, 2.2, 0.14, 2.35, white);
    [-2.1, 2.1].forEach((wx) => [-1.45, 1.45].forEach((wz) => mb.addBox(wx, 0.48, wz, 1.05, 0.96, 0.42, dark)));
    return mb.upload();
  })();

  // --- AMBIENT JETWAY UNDERPASS & APRON GROUND HANDLING 3D MODELS ---
  // Passenger Apron Bus (3.0m tall -> clears 4.3m elevated jetbridge tunnels cleanly!)
  const meshApronBus = (function () {
    const mb = new MeshBuilder();
    const white = [0.95, 0.97, 0.99, 1];
    const blue = [0.06, 0.44, 0.76, 1];
    const glass = [0.11, 0.20, 0.30, 1];
    const dark = [0.14, 0.16, 0.19, 1];
    mb.addBox(0, 1.55, 0, 11.4, 2.45, 2.75, white);
    mb.addBox(0, 0.78, 0, 11.48, 0.65, 2.80, blue);
    mb.addBox(0.3, 1.95, 0, 10.6, 0.92, 2.80, glass);
    mb.addBox(5.65, 1.95, 0, 0.18, 1.15, 2.55, glass);
    mb.addBox(0, 2.86, 0, 4.8, 0.24, 1.8, [0.82, 0.86, 0.90, 1]); // Roof AC pod
    [-3.6, 3.6].forEach((wx) => [-1.35, 1.35].forEach((wz) => mb.addBox(wx, 0.48, wz, 1.0, 0.96, 0.38, dark)));
    return mb.upload();
  })();

  // Baggage Tractor + 2 Coupled Luggage Carts (for jetway service road & parked aircraft handling!)
  const meshBaggageTrain = (function () {
    const mb = new MeshBuilder();
    const yel = [0.96, 0.76, 0.10, 1];
    const wht = [0.92, 0.95, 0.98, 1];
    const dark = [0.16, 0.18, 0.22, 1];
    // Tug
    mb.addBox(4.2, 0.72, 0, 3.0, 0.85, 1.7, yel);
    mb.addBox(4.4, 1.45, 0, 1.5, 0.85, 1.55, [0.14, 0.22, 0.32, 1]);
    // 2 luggage carts with colorful bags
    [0.6, -3.4].forEach((cx) => {
      mb.addBox(cx + 1.8, 0.45, 0, 0.9, 0.12, 0.14, dark);
      mb.addBox(cx, 0.55, 0, 2.9, 0.22, 1.75, [0.64, 0.68, 0.74, 1]);
      mb.addBox(cx, 1.72, 0, 2.9, 0.12, 1.75, wht);
      mb.addBox(cx - 0.6, 1.05, -0.32, 0.85, 0.68, 0.62, [0.76, 0.16, 0.18, 1]);
      mb.addBox(cx + 0.5, 1.02, 0.35, 0.78, 0.62, 0.58, [0.12, 0.44, 0.78, 1]);
      mb.addBox(cx + 0.1, 1.08, -0.35, 0.70, 0.72, 0.55, [0.16, 0.58, 0.38, 1]);
      [-0.95, 0.95].forEach((ox) => [-0.85, 0.85].forEach((oz) => mb.addBox(cx + ox, 0.30, oz, 0.52, 0.52, 0.22, dark)));
    });
    return mb.upload();
  })();

  // TGS Passenger Boarding Stair Truck (matching 1000248842.jpg!)
  // Local coords: +X points toward the aircraft cabin door (top platform at x=+4.2, y=3.65m; bottom steps at x=-4.4, y=0.25m)
  const meshStairTruck = (function () {
    const mb = new MeshBuilder();
    const white = [0.96, 0.98, 1.0, 1];
    const red = [0.86, 0.14, 0.16, 1];
    const blue = [0.08, 0.32, 0.64, 1];
    const dark = [0.15, 0.17, 0.20, 1];
    // Truck chassis & cab
    mb.addBox(-0.2, 0.88, 0, 6.2, 0.68, 2.25, white);
    mb.addBox(1.5, 1.65, 0, 2.2, 1.18, 2.15, white);
    mb.addBox(2.2, 1.78, 0, 0.95, 0.75, 2.05, [0.12, 0.22, 0.32, 1]);
    [-2.2, 2.0].forEach((wx) => [-1.1, 1.1].forEach((wz) => mb.addBox(wx, 0.45, wz, 0.88, 0.88, 0.34, dark)));
    // Sloped stair steps & TGS side panels climbing from x=-4.4,y=0.25 -> x=+2.9,y=3.55
    const steps = 11;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const sx = -4.2 + t * 7.1;
      const sy = 0.35 + t * 3.18;
      mb.addBox(sx, sy, 0, 0.78, 0.24, 1.68, [0.76, 0.80, 0.85, 1]);
      // White TGS handrail side walls with red TGS stripe
      mb.addBox(sx, sy + 0.58, -0.88, 0.82, 0.92, 0.12, white);
      mb.addBox(sx, sy + 0.58, 0.88, 0.82, 0.92, 0.12, white);
      if (i >= 2 && i <= 6) {
        mb.addBox(sx, sy + 0.55, -0.95, 0.76, 0.42, 0.06, i < 4 ? red : blue);
        mb.addBox(sx, sy + 0.55, 0.95, 0.76, 0.42, 0.06, i < 4 ? red : blue);
      }
    }
    // Top boarding platform docking right to cabin door
    mb.addBox(3.65, 3.55, 0, 1.75, 0.26, 2.05, white);
    mb.addBox(3.65, 4.18, -1.0, 1.75, 0.95, 0.12, white);
    mb.addBox(3.65, 4.18, 1.0, 1.75, 0.95, 0.12, white);
    mb.addBox(3.65, 4.15, -1.07, 0.9, 0.45, 0.06, red);
    mb.addBox(3.65, 4.15, 1.07, 0.9, 0.45, 0.06, red);
    return mb.upload();
  })();

  // Baggage Belt Loader docked to starboard cargo hold
  const meshBeltLoader = (function () {
    const mb = new MeshBuilder();
    const yel = [0.95, 0.74, 0.10, 1];
    const dark = [0.16, 0.18, 0.22, 1];
    mb.addBox(0, 0.68, 0, 5.4, 0.78, 1.65, yel);
    for (let i = 0; i < 6; i++) {
      const t = i / 5;
      mb.addBox(-2.8 + t * 6.0, 0.85 + t * 1.45, 0, 1.15, 0.22, 0.95, dark);
    }
    [-1.8, 1.8].forEach((wx) => [-0.82, 0.82].forEach((wz) => mb.addBox(wx, 0.35, wz, 0.66, 0.66, 0.26, dark)));
    return mb.upload();
  })();

  // Articulated Person Parts (for animated Walking Pushback Technician, Marshaller with Glowing Wands & Boarding Passengers!)
  const meshUnitBoxWhite = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.94, 0.96, 0.98, 1]);
    return mb.upload();
  })();
  const meshUnitBoxVest = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.80, 0.98, 0.10, 1]); // Bright hi-vis yellow vest
    return mb.upload();
  })();
  const meshUnitBoxOrange = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.98, 0.46, 0.08, 1]); // Construction orange vest
    return mb.upload();
  })();
  const meshUnitBoxDark = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.14, 0.18, 0.25, 1]); // Trousers / boots
    return mb.upload();
  })();
  const meshUnitBoxSkin = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0, 0, 1, 1, 1, [0.92, 0.74, 0.60, 1]); // Head
    return mb.upload();
  })();
  const meshWandGlow = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0.34, 0, 0.12, 0.68, 0.12, [1.0, 0.34, 0.04, 1]); // Glowing orange/red marshalling wand!
    return mb.upload();
  })();

  function drawArticulatedPerson(wx, wy, wz, headingRad, opts) {
    const walkPhase = opts.walkPhase || 0;
    const isMoving = !!opts.isMoving;
    const vestMesh = opts.vestMesh || meshUnitBoxVest;
    const scale = opts.scale || 1.15;
    const strideDeg = isMoving ? Math.sin(walkPhase * 2.6) * 30 : 0;

    // Torso & head
    const baseMat = mat4AircraftTransform(wx, wy, wz, headingRad, 0, 0, scale);
    bindAndDrawMesh(vestMesh, mat4Multiply(baseMat, mat4TranslateScale(0, 1.24, 0, 0.42, 0.72, 0.62)));
    bindAndDrawMesh(meshUnitBoxSkin, mat4Multiply(baseMat, mat4TranslateScale(0, 1.80, 0, 0.34, 0.36, 0.34)));
    if (opts.headset) {
      bindAndDrawMesh(meshUnitBoxDark, mat4Multiply(baseMat, mat4TranslateScale(0, 1.82, 0, 0.24, 0.18, 0.44)));
    }
    // Animated swinging legs
    const legL = mat4Multiply(baseMat, mat4AircraftTransform(0, 0.88, -0.17, 0, strideDeg, 0, 1));
    const legR = mat4Multiply(baseMat, mat4AircraftTransform(0, 0.88, 0.17, 0, -strideDeg, 0, 1));
    bindAndDrawMesh(meshUnitBoxDark, mat4Multiply(legL, mat4TranslateScale(0, -0.44, 0, 0.24, 0.86, 0.24)));
    bindAndDrawMesh(meshUnitBoxDark, mat4Multiply(legR, mat4TranslateScale(0, -0.44, 0, 0.24, 0.86, 0.24)));

    // Articulated arms (for marshaller wands OR normal walking swing!)
    if (opts.marshallerMode) {
      const lRoll = opts.leftArmRollDeg || 0;
      const rRoll = opts.rightArmRollDeg || 0;
      const lPitch = opts.armPitchDeg || 0;
      const armL = mat4Multiply(baseMat, mat4AircraftTransform(0.05, 1.50, -0.38, 0, lPitch, lRoll, 1));
      const armR = mat4Multiply(baseMat, mat4AircraftTransform(0.05, 1.50, 0.38, 0, lPitch, rRoll, 1));
      bindAndDrawMesh(vestMesh, mat4Multiply(armL, mat4TranslateScale(0, 0.34, 0, 0.18, 0.68, 0.18)));
      bindAndDrawMesh(vestMesh, mat4Multiply(armR, mat4TranslateScale(0, 0.34, 0, 0.18, 0.68, 0.18)));
      // Glowing wands held at hands!
      bindAndDrawMesh(meshWandGlow, mat4Multiply(armL, mat4TranslateScale(0, 0.64, 0, 1.15, 1.15, 1.15)), { unlit: true });
      bindAndDrawMesh(meshWandGlow, mat4Multiply(armR, mat4TranslateScale(0, 0.64, 0, 1.15, 1.15, 1.15)), { unlit: true });
    } else {
      const armL = mat4Multiply(baseMat, mat4AircraftTransform(0, 1.48, -0.38, 0, -strideDeg * 0.8, 0, 1));
      const armR = mat4Multiply(baseMat, mat4AircraftTransform(0, 1.48, 0.38, 0, strideDeg * 0.8, 0, 1));
      bindAndDrawMesh(vestMesh, mat4Multiply(armL, mat4TranslateScale(0, -0.32, 0, 0.18, 0.64, 0.18)));
      bindAndDrawMesh(vestMesh, mat4Multiply(armR, mat4TranslateScale(0, -0.32, 0, 0.18, 0.64, 0.18)));
    }
  }

  // --- CONSTRUCTION ZONE 3D MODELS (Dump Truck, Bulldozer, Rotating Excavator, Jersey Barriers, ICAO "X") ---
  const meshBarrierRed = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0.55, 0, 3.6, 1.1, 0.72, [0.88, 0.14, 0.14, 1]);
    return mb.upload();
  })();
  const meshBarrierWhite = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0.55, 0, 3.6, 1.1, 0.72, [0.95, 0.96, 0.98, 1]);
    return mb.upload();
  })();
  const meshClosedXUnit = (function () {
    const mb = new MeshBuilder();
    const yel = [0.98, 0.82, 0.08, 1];
    // Unit-sized bright yellow ICAO "X" lying flat at y=0.175m
    const ptsA = [[-0.45, -0.35], [-0.35, -0.45], [0.45, 0.35], [0.35, 0.45]];
    const ptsB = [[0.35, -0.45], [0.45, -0.35], [-0.35, 0.45], [-0.45, 0.35]];
    mb.addQuad([ptsA[0][0], 0.175, ptsA[0][1]], [ptsA[1][0], 0.175, ptsA[1][1]], [ptsA[2][0], 0.175, ptsA[2][1]], [ptsA[3][0], 0.175, ptsA[3][1]], [0, 1, 0], yel);
    mb.addQuad([ptsB[0][0], 0.175, ptsB[0][1]], [ptsB[1][0], 0.175, ptsB[1][1]], [ptsB[2][0], 0.175, ptsB[2][1]], [ptsB[3][0], 0.175, ptsB[3][1]], [0, 1, 0], yel);
    return mb.upload();
  })();

  const meshDumpTruck = (function () {
    const mb = new MeshBuilder();
    const yel = [0.96, 0.70, 0.06, 1];
    const bed = [0.84, 0.42, 0.08, 1];
    const dirt = [0.42, 0.34, 0.24, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    mb.addBox(3.4, 1.85, 0, 2.5, 2.2, 2.6, yel);
    mb.addBox(4.3, 2.25, 0, 0.8, 0.9, 2.45, [0.12, 0.22, 0.32, 1]);
    mb.addBox(-1.4, 2.15, 0, 6.2, 1.85, 2.75, bed);
    mb.addBox(-1.4, 3.15, 0, 5.2, 0.55, 2.35, dirt);
    mb.addBox(0.5, 0.85, 0, 8.8, 0.48, 2.2, dark);
    [-3.2, -1.6, 3.2].forEach((wx) => [-1.3, 1.3].forEach((wz) => mb.addBox(wx, 0.62, wz, 1.25, 1.25, 0.48, dark)));
    return mb.upload();
  })();

  const meshBulldozer = (function () {
    const mb = new MeshBuilder();
    const yel = [0.96, 0.72, 0.06, 1];
    const dark = [0.15, 0.17, 0.19, 1];
    const steel = [0.56, 0.60, 0.65, 1];
    // Caterpillar tracks
    [-1.45, 1.45].forEach((tz) => mb.addBox(0, 0.65, tz, 5.2, 1.25, 0.72, dark));
    // Engine hood & ROPS cab
    mb.addBox(0.8, 1.65, 0, 3.2, 1.35, 2.1, yel);
    mb.addBox(-1.1, 2.55, 0, 2.1, 1.65, 2.0, [0.14, 0.24, 0.34, 1]);
    mb.addBox(-1.1, 3.45, 0, 2.3, 0.18, 2.2, yel);
    // Heavy steel front dozer blade & push arms
    mb.addBox(3.4, 1.15, 0, 0.48, 1.75, 4.1, steel);
    mb.addBox(2.2, 0.85, -1.55, 2.4, 0.28, 0.28, yel);
    mb.addBox(2.2, 0.85, 1.55, 2.4, 0.28, 0.28, yel);
    return mb.upload();
  })();

  const meshExcavatorTracks = (function () {
    const mb = new MeshBuilder();
    const dark = [0.15, 0.17, 0.20, 1];
    [-1.4, 1.4].forEach((tz) => mb.addBox(0, 0.58, tz, 5.0, 1.15, 0.72, dark));
    mb.addBox(0, 0.85, 0, 3.2, 0.55, 2.2, dark);
    return mb.upload();
  })();
  const meshExcavatorCab = (function () {
    const mb = new MeshBuilder();
    const yel = [0.96, 0.74, 0.08, 1];
    const glass = [0.12, 0.22, 0.32, 1];
    mb.addBox(-0.8, 1.95, 0, 4.2, 1.45, 2.75, yel);
    mb.addBox(0.6, 2.55, -0.65, 1.9, 1.55, 1.25, glass);
    mb.addBox(0.6, 3.38, -0.65, 2.0, 0.16, 1.35, yel);
    return mb.upload();
  })();
  const meshExcavatorBoom = (function () {
    const mb = new MeshBuilder();
    const yel = [0.96, 0.74, 0.08, 1];
    const steel = [0.24, 0.28, 0.32, 1];
    // Boom + dipper stick + digging bucket pivoted at (0, 0, 0)
    mb.addBox(2.4, 1.35, 0.55, 5.2, 0.55, 0.45, yel);
    mb.addBox(5.2, 0.25, 0.55, 0.48, 3.4, 0.42, yel);
    mb.addBox(5.45, -1.65, 0.55, 1.45, 1.05, 1.15, steel);
    return mb.upload();
  })();

  // --- AUTONOMOUS JETWAY UNDERPASS TRAFFIC GENERATOR (1000248838.jpg!) ---
  const AMBIENT_TRAFFIC_ON = false; // kendiliğinden hareket eden otobüs/bagaj/van kapalı (FPS)
  const ambientServiceUnits = [];
  (function initAmbientServiceVehicles() {
    if (!AIRPORT.SERVICE_ROADS || !AMBIENT_TRAFFIC_ON) return;
    AIRPORT.SERVICE_ROADS.forEach((road, rIdx) => {
      const segs = [];
      let totalLen = 0;
      for (let i = 0; i < road.points.length - 1; i++) {
        const [x1, z1] = road.points[i];
        const [x2, z2] = road.points[i + 1];
        const len = Math.max(0.1, Math.hypot(x2 - x1, z2 - z1));
        segs.push({ x1, z1, x2, z2, len, s0: totalLen, s1: totalLen + len, ang: Math.atan2(z2 - z1, x2 - x1) });
        totalLen += len;
      }
      const count = rIdx === 0 ? 7 : 5;
      const kinds = ['BUS', 'BAG', 'BUS', 'VAN', 'BAG', 'BUS', 'VAN'];
      for (let k = 0; k < count; k++) {
        ambientServiceUnits.push({
          segs,
          totalLen,
          kind: kinds[k % kinds.length],
          s: (k / count) * totalLen,
          dir: k % 2 === 0 ? 1 : -1,
          speedMps: 5.5 + ((k * 2.3 + rIdx * 1.7) % 5.8)
        });
      }
    });
  })();

  function evalServiceRoadPos(unit) {
    const clampedS = Math.max(0, Math.min(unit.totalLen, unit.s));
    for (let i = 0; i < unit.segs.length; i++) {
      const sg = unit.segs[i];
      if (clampedS <= sg.s1 || i === unit.segs.length - 1) {
        const t = (clampedS - sg.s0) / sg.len;
        const heading = unit.dir > 0 ? sg.ang : sg.ang + Math.PI;
        // Right-hand lane offset (+/- 2.0m) so oncoming buses pass smoothly without colliding!
        const laneOff = 1.95;
        const rx = -Math.sin(heading) * laneOff;
        const rz = Math.cos(heading) * laneOff;
        return {
          x: sg.x1 + (sg.x2 - sg.x1) * t + rx,
          z: sg.z1 + (sg.z2 - sg.z1) * t + rz,
          heading
        };
      }
    }
    return { x: 0, z: 0, heading: 0 };
  }

  const meshPerson = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 0.48, -0.22, 0.32, 0.95, 0.32, [0.14, 0.20, 0.30, 1]);
    mb.addBox(0, 0.48, 0.22, 0.32, 0.95, 0.32, [0.14, 0.20, 0.30, 1]);
    mb.addBox(0, 1.28, 0, 0.42, 0.72, 0.68, [0.72, 0.96, 0.12, 1]);
    mb.addBox(0, 1.28, 0, 0.44, 0.14, 0.70, [0.92, 0.95, 0.98, 1]);
    mb.addBox(0, 1.84, 0, 0.36, 0.38, 0.36, [0.94, 0.76, 0.62, 1]);
    mb.addBox(0, 2.02, 0, 0.40, 0.16, 0.40, [0.98, 0.82, 0.10, 1]);
    return mb.upload();
  })();

  const meshTruck = (function () {
    const mb = new MeshBuilder();
    const cabCol = [0.14, 0.42, 0.76, 1];
    const trailerCol = [0.92, 0.94, 0.97, 1];
    const dark = [0.14, 0.16, 0.18, 1];
    mb.addBox(5.6, 1.75, 0, 3.2, 2.7, 2.55, cabCol);
    mb.addBox(6.8, 2.15, 0, 0.9, 1.0, 2.4, [0.12, 0.20, 0.30, 1]);
    mb.addBox(-2.2, 2.25, 0, 11.8, 3.1, 2.6, trailerCol);
    mb.addBox(0.5, 0.75, 0, 14.5, 0.4, 2.2, dark);
    [-6.5, -4.8, 2.8, 5.8].forEach((wx) => [-1.25, 1.25].forEach((wz) => mb.addBox(wx, 0.55, wz, 1.05, 1.1, 0.4, dark)));
    return mb.upload();
  })();

  const meshBeaconAmber = (function () {
    const mb = new MeshBuilder();
    mb.addBox(0, 2.8, 0, 0.9, 0.55, 1.4, [1.0, 0.76, 0.08, 1]);
    return mb.upload();
  })();
  const meshBeaconRedBlue = (function () {
    const mb = new MeshBuilder();
    mb.addBox(3.8, 3.3, -0.7, 0.9, 0.55, 0.9, [1.0, 0.12, 0.12, 1]);
    mb.addBox(3.8, 3.3, 0.7, 0.9, 0.55, 0.9, [0.15, 0.55, 1.0, 1]);
    return mb.upload();
  })();

  // Overhead sun planar shadow projection matrix onto y = 0.165m (cleanly above runway 0.12, arcs 0.138, puddles 0.145)
  const PLANAR_SHADOW_MAT = mat4PlanarShadow(0.165, 0.22, 0.94, 0.24);

  function drawExactPlanarShadow(mesh, modelMat, alpha, extraMesh, extraMat) {
    if (!mesh || alpha <= 0.01) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xFF);
    gl.stencilFunc(gl.EQUAL, 0, 0xFF);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);

    const shMat = mat4Multiply(PLANAR_SHADOW_MAT, modelMat);
    bindAndDrawMesh(mesh, shMat, { shadowAlpha: alpha });
    if (extraMesh && extraMat) {
      const exShMat = mat4Multiply(PLANAR_SHADOW_MAT, extraMat);
      bindAndDrawMesh(extraMesh, exShMat, { shadowAlpha: alpha });
    }

    gl.disable(gl.STENCIL_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // ============================================================================
  // 3D CRASH SMOKE & FIRE PARTICLE SYSTEM
  // ============================================================================
  const fxParticles = [];
  let fxSpawnAccum = 0;

  function updateAndDrawCrashFx(dt) {
    fxSpawnAccum += dt;
    const blowVec = AIRPORT.magHeadingToVector((atis.windDir + 180) % 360);
    const windMps = (atis.windSpeed || 8) * 0.45;

    if (fxSpawnAccum >= 0.045) {
      fxSpawnAccum = 0;
      for (const ac of acRenderMap.values()) {
        if (!ac.smokeOn && !ac.fireOn) continue;
        const crashBoost = ac.crashed ? 1.45 : 1.0;
        const baseScale = (ac.unitType === 'PERSON' ? 0.35 : SIM.isGroundVehicleUnit(ac.unitType) ? 0.65 : 1.0) * crashBoost;

        if (ac.fireOn && fxParticles.length < 440) {
          const fireBurst = ac.crashed ? 3 : 2;
          for (let k = 0; k < fireBurst; k++) {
            fxParticles.push({
              kind: Math.random() < 0.45 ? 'FIRE_Y' : 'FIRE_O',
              x: ac.rx + (Math.random() - 0.5) * 6 * baseScale,
              y: ac.rz + 1.5 + Math.random() * 2.5,
              z: ac.ry + (Math.random() - 0.5) * 6 * baseScale,
              vx: blowVec.dx * windMps * 0.35 + (Math.random() - 0.5) * 3,
              vy: 7 + Math.random() * 7,
              vz: blowVec.dy * windMps * 0.35 + (Math.random() - 0.5) * 3,
              size: (2.2 + Math.random() * 2.8) * baseScale,
              age: 0,
              maxAge: 0.55 + Math.random() * 0.45
            });
          }
        }

        if ((ac.smokeOn || ac.fireOn) && fxParticles.length < 380) {
          fxParticles.push({
            kind: 'SMOKE',
            x: ac.rx + (Math.random() - 0.5) * 5 * baseScale,
            y: ac.rz + (ac.fireOn ? 4.5 : 2.0),
            z: ac.ry + (Math.random() - 0.5) * 5 * baseScale,
            vx: blowVec.dx * windMps + (Math.random() - 0.5) * 2.2,
            vy: 8.5 + Math.random() * 5.5,
            vz: blowVec.dy * windMps + (Math.random() - 0.5) * 2.2,
            size: (3.2 + Math.random() * 3.0) * baseScale,
            age: 0,
            maxAge: 3.4 + Math.random() * 1.8
          });
        }
      }
    }

    for (let i = fxParticles.length - 1; i >= 0; i--) {
      const p = fxParticles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        fxParticles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.kind === 'SMOKE') {
        p.size += dt * 3.4;
        const m = mat4TranslateScale(p.x, p.y, p.z, p.size, p.size * 0.88, p.size);
        bindAndDrawMesh(meshSmokeCube, m);
      } else {
        const shrink = Math.max(0.25, 1 - p.age / p.maxAge);
        const s = p.size * shrink;
        const m = mat4TranslateScale(p.x, p.y, p.z, s, s * 1.35, s);
        bindAndDrawMesh(p.kind === 'FIRE_Y' ? meshFireYellow : meshFireOrange, m, { unlit: true });
      }
    }
  }

  function projectWorldToScreen(wx, wy, wz, viewProj) {
    const cx = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
    const cy = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
    const cw = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
    if (cw <= 0.1) return null;
    const ndcX = cx / cw;
    const ndcY = cy / cw;
    if (ndcX < -1.15 || ndcX > 1.15 || ndcY < -1.15 || ndcY > 1.15) return null;
    return {
      sx: (ndcX * 0.5 + 0.5) * window.innerWidth,
      sy: (-ndcY * 0.5 + 0.5) * window.innerHeight
    };
  }

  // Netlik: dokunmatik cihazda DPR tavanı 2; kare süresi çok uzarsa çözünürlük en fazla %15 düşer
  let resScale = 1;
  function resizeAllCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, IS_TOUCH ? 2 : 2) * resScale;
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    if (wxCanvas.width !== window.innerWidth || wxCanvas.height !== window.innerHeight) {
      wxCanvas.width = window.innerWidth;
      wxCanvas.height = window.innerHeight;
    }
  }
  window.addEventListener('resize', resizeAllCanvases);
  resizeAllCanvases();

  let dwXCache = null;
  let lastFrameTime = performance.now();
  let slowAccumMs = 0, fastAccumMs = 0;

  function renderFrame(now) {
    if (window.__radarOverlayOn) { lastFrameTime = now; requestAnimationFrame(renderFrame); return; }
    const rawMs = Math.min(100, now - lastFrameTime);
    const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    if (rawMs > 34) { slowAccumMs += rawMs; fastAccumMs = 0; }
    else if (rawMs < 20) { fastAccumMs += rawMs; slowAccumMs = 0; }
    if (slowAccumMs > 1500 && resScale > 0.85) {
      resScale = Math.max(0.85, resScale - 0.05); slowAccumMs = 0; resizeAllCanvases();
    } else if (fastAccumMs > 8000 && resScale < 1) {
      resScale = Math.min(1, resScale + 0.1); fastAccumMs = 0; resizeAllCanvases();
    }

    const rotSpd = 4.6 * dt * Math.min(1.25, cam.fovDeg / cam.baseFov);
    let movedCam = false;
    if (cam.mode === 'birdseye') {
      const panSpd = Math.max(450, cam.birdsEyeElevM * 0.95) * dt;
      const cosY = Math.cos(cam.yaw);
      const sinY = Math.sin(cam.yaw);
      if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) { cam.birdsEyeX -= cosY * panSpd; cam.birdsEyeZ += sinY * panSpd; movedCam = true; }
      if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) { cam.birdsEyeX += cosY * panSpd; cam.birdsEyeZ -= sinY * panSpd; movedCam = true; }
      if (keysDown.has('ArrowUp') || keysDown.has('KeyW')) { cam.birdsEyeX -= sinY * panSpd; cam.birdsEyeZ -= cosY * panSpd; movedCam = true; }
      if (keysDown.has('ArrowDown') || keysDown.has('KeyS')) { cam.birdsEyeX += sinY * panSpd; cam.birdsEyeZ += cosY * panSpd; movedCam = true; }
      cam.birdsEyeX = Math.max(-5500, Math.min(5500, cam.birdsEyeX));
      cam.birdsEyeZ = Math.max(-4500, Math.min(4500, cam.birdsEyeZ));
      cam.targetX = cam.birdsEyeX;
      cam.targetY = cam.birdsEyeElevM;
      cam.targetZ = cam.birdsEyeZ;
    } else {
      if (keysDown.has('ArrowLeft') || keysDown.has('KeyA')) { cam.yaw += rotSpd; movedCam = true; }
      if (keysDown.has('ArrowRight') || keysDown.has('KeyD')) { cam.yaw -= rotSpd; movedCam = true; }
      if (keysDown.has('ArrowUp') || keysDown.has('KeyW')) { cam.pitch = Math.min(0.95, cam.pitch + rotSpd * 0.7); movedCam = true; }
      if (keysDown.has('ArrowDown') || keysDown.has('KeyS')) { cam.pitch = Math.max(-1.15, cam.pitch - rotSpd * 0.7); movedCam = true; }
      cam.targetX = AIRPORT.TOWER.x;
      cam.targetY = cam.towerElevM + cam.liftM;
      cam.targetZ = AIRPORT.TOWER.y;
    }

    // Smooth camera position transition between Tower POV, Elevation slider changes, and Bird's-Eye Vision
    const camLerp = Math.min(1, dt * 7.5);
    cam.x += (cam.targetX - cam.x) * camLerp;
    cam.y += (cam.targetY - cam.y) * camLerp;
    cam.z += (cam.targetZ - cam.z) * camLerp;
    if (movedCam || dragging || Math.abs(cam.targetY - cam.y) > 0.5) updateTopHud();

    // Smooth 60 FPS animated AWOS Wind Needle (±15° / VRB / Gusting)
    const targetWDir = atis.liveWindDir ?? atis.windDir ?? 30;
    const targetWSpd = atis.liveWindSpeed ?? atis.windSpeed ?? 12;
    const dWDir = ((targetWDir - displayWindDir + 540) % 360) - 180;
    displayWindDir = ((displayWindDir + dWDir * Math.min(1, dt * 4.2)) % 360 + 360) % 360;
    if (displayWindDir < 0.5) displayWindDir = 360;
    displayWindKt += (targetWSpd - displayWindKt) * Math.min(1, dt * 4.2);
    const liveDirInt = Math.round(displayWindDir) || 360;
    const gustTxt = atis.windGustOn ? ` G${atis.windGustSpeed || (atis.windSpeed + 10)}` : '';
    document.getElementById('atisWindDegText').textContent = atis.windVariable
      ? `VRB ${String(liveDirInt).padStart(3, '0')}°${gustTxt}`
      : `${String(liveDirInt).padStart(3, '0')}°${gustTxt}`;
    drawTowerWindCircle(displayWindDir, displayWindKt);

    const isOvercast = weather && weather.precip !== 'NONE' ? 1.0 : 0.0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(isOvercast ? 0.52 : 0.58, isOvercast ? 0.60 : 0.72, isOvercast ? 0.68 : 0.86, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const aspect = canvas.width / Math.max(1, canvas.height);
    const proj = mat4Perspective((cam.fovDeg * Math.PI) / 180, aspect, 2.0, 42000.0);
    const view = mat4LookDirection(cam.x, cam.y, cam.z, cam.yaw, cam.pitch);
    const viewProj = mat4Multiply(proj, view);
    placeAtisMonitor();

    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.uViewProj, false, viewProj);
    gl.uniform3f(loc.uCamPos, cam.x, cam.y, cam.z);
    gl.uniform1f(loc.uVisMeters, Math.max(150, atis.visibility));
    gl.uniform1f(loc.uOvercast, isOvercast);

    const isWet = !!(weather && weather.wetGround);
    const useReflections = isWet && (weather && typeof weather.reflectionsOn === 'boolean' ? weather.reflectionsOn : true);
    gl.uniform1f(loc.uWetGround, isWet ? 1.0 : 0.0);

    // Advance ambient jetway underpass buses & GSE vehicles smoothly
    for (let i = 0; i < ambientServiceUnits.length; i++) {
      const u = ambientServiceUnits[i];
      u.s += u.dir * u.speedMps * dt;
      if (u.s >= u.totalLen - 4) { u.s = u.totalLen - 4; u.dir = -1; }
      else if (u.s <= 4) { u.s = 4; u.dir = 1; }
    }

    // Smoothly interpolate all active aircraft/vehicles once per frame before reflection + real passes
    const acSnapshots = [];
    for (const ac of acRenderMap.values()) {
      ac.rx += (ac.x - ac.rx) * 0.28;
      ac.ry += (ac.y - ac.ry) * 0.28;
      ac.rz += (ac.z - ac.rz) * 0.28;

      let dH = ac.headingRad - ac.rHeading;
      while (dH > Math.PI) dH -= Math.PI * 2;
      while (dH < -Math.PI) dH += Math.PI * 2;
      ac.rHeading += dH * 0.42;
      ac.rPitch += ((ac.pitchDeg || 0) - ac.rPitch) * 0.26;
      ac.rBank += ((ac.bankDeg || 0) - ac.rBank) * 0.28;

      const distToTower = Math.hypot(ac.rx - cam.x, ac.rz - cam.y, ac.ry - cam.z);
      const isVeh = SIM.isGroundVehicleUnit(ac.unitType);
      let visualScale = 1.28;
      if (ac.unitType === 'PERSON') {
        visualScale = distToTower > 250 ? Math.min(2.6, 1.15 + (distToTower - 250) / 700) : 1.15;
      } else if (isVeh) {
        visualScale = distToTower > 600 ? Math.min(1.85, 1.08 + (distToTower - 600) / 1600) : 1.08;
      } else if (distToTower > 900) {
        visualScale = Math.min(2.9, 1.28 + (distToTower - 900) / 4200);
      }

      // Check if aircraft is parked at or approaching a stand (for Marshaller + TGS Boarding Stairs & Ground Handling!)
      let nearStand = null;
      let nearStandDist = 9999;
      if (!isVeh && !ac.isHeli && ac.rz < 4.0) {
        for (let w = 0; w < AIRPORT.WAYPOINTS.length; w++) {
          const wp = AIRPORT.WAYPOINTS[w];
          if (wp.category !== 'stand') continue;
          const d = Math.hypot(ac.rx - wp.x, ac.ry - wp.y);
          if (d < nearStandDist) {
            nearStandDist = d;
            nearStand = wp;
          }
        }
      }
      acSnapshots.push({ ac, isVeh, visualScale, nearStand, nearStandDist });
    }

    const strobeOn = Math.floor(now / 140) % 6 === 0;
    const emgFlash = Math.floor(now / 160) % 2 === 0;
    const identity = mat4Identity();
    const MIRROR_MAT = mat4MirrorY(0.12);

    // Helper: Draws ALL 3D objects (Buildings, Jetbridges, Lights, Aircraft with Airline Skins, Vehicles,
    //         Jetway Buses, Marshallers, TGS Boarding Stairs & Passengers, Construction Zones)
    //         Supports BOTH normal real pass AND exact upside-down mirror reflection pass!
    function renderAll3DEntities(isReflect) {
      const wrapM = (m) => (isReflect ? mat4Multiply(MIRROR_MAT, m) : m);
      const baseOpts = isReflect ? { reflectPass: true } : {};

      // 1. Static Buildings, Jetbridges, Floodlight Masts, Runway Lights & Windsock
      bindAndDrawMesh(meshBuildingsLit, wrapM(identity), baseOpts);
      bindAndDrawMesh(meshWorldLights, wrapM(identity), { unlit: true, reflectPass: isReflect });
      {
        const blowToVec = AIRPORT.magHeadingToVector((displayWindDir + 180) % 360);
        const sockAngle = Math.atan2(blowToVec.dy, blowToVec.dx);
        const droopDeg = -Math.max(2, 35 - displayWindKt * 1.5);
        const sockMat = mat4AircraftTransform(WINDSOCK_POS.x, 8.8, WINDSOCK_POS.z, sockAngle, droopDeg, 0, 1.0);
        bindAndDrawMesh(meshWindsock, wrapM(sockMat), baseOpts);
      }

      // 2. Ambient Jetway Underpass Passenger Buses & Ground Service Vehicles (1000248838.jpg!)
      for (let i = 0; i < ambientServiceUnits.length; i++) {
        const u = ambientServiceUnits[i];
        const pos = evalServiceRoadPos(u);
        const uMat = mat4AircraftTransform(pos.x, 0.07, pos.z, pos.heading, 0, 0, 1.0);
        const mesh = u.kind === 'BUS' ? meshApronBus : u.kind === 'BAG' ? meshBaggageTrain : meshFollowMe;
        if (!isReflect) drawExactPlanarShadow(mesh, uMat, 0.34);
        bindAndDrawMesh(mesh, wrapM(uMat), baseOpts);
      }

      // 3. Construction Zones (Closed Maneuvering Areas with Jersey Barriers, ICAO "X", Dump Truck, Bulldozer & Excavator!)
      for (let ci = 0; ci < constructionZones.length; ci++) {
        const cz = constructionZones[ci];
        const czMat = mat4AircraftTransform(cz.x, 0, cz.y, cz.angleRad || 0, 0, 0, 1.0);
        const halfL = (cz.length || 95) * 0.5;
        const halfW = (cz.width || 44) * 0.5;

        // Yellow ICAO "X" closed surface marker (real pass only)
        if (!isReflect) {
          const xSz = Math.min(cz.length * 0.55, cz.width * 0.78);
          const xMat = mat4Multiply(czMat, mat4TranslateScale(0, 0, 0, xSz, 1, xSz));
          bindAndDrawMesh(meshClosedXUnit, xMat, { unlit: true });
        }

        // Red-and-white perimeter jersey barriers & flashing amber corner beacons
        const stepX = 8.5;
        let bIdx = 0;
        for (let bx = -halfL + 2; bx <= halfL - 2; bx += stepX) {
          const bMesh = (bIdx++ % 2 === 0) ? meshBarrierRed : meshBarrierWhite;
          bindAndDrawMesh(bMesh, wrapM(mat4Multiply(czMat, mat4TranslateScale(bx, 0.08, -halfW, 1, 1, 1))), baseOpts);
          bindAndDrawMesh(bMesh, wrapM(mat4Multiply(czMat, mat4TranslateScale(bx, 0.08, halfW, 1, 1, 1))), baseOpts);
        }
        for (let bz = -halfW + 3; bz <= halfW - 3; bz += 7.5) {
          const bMesh = (bIdx++ % 2 === 0) ? meshBarrierRed : meshBarrierWhite;
          const mL = mat4Multiply(czMat, mat4AircraftTransform(-halfL, 0.08, bz, Math.PI * 0.5, 0, 0, 1));
          const mR = mat4Multiply(czMat, mat4AircraftTransform(halfL, 0.08, bz, Math.PI * 0.5, 0, 0, 1));
          bindAndDrawMesh(bMesh, wrapM(mL), baseOpts);
          bindAndDrawMesh(bMesh, wrapM(mR), baseOpts);
        }
        if (emgFlash) {
          [[-halfL, -halfW], [halfL, -halfW], [halfL, halfW], [-halfL, halfW]].forEach(([cx, czOff]) => {
            bindAndDrawMesh(meshBeaconAmber, wrapM(mat4Multiply(czMat, mat4TranslateScale(cx, -1.2, czOff, 1.1, 1.1, 1.1))), { unlit: true, reflectPass: isReflect });
          });
        }

        // Active Construction Machinery moving strictly inside the fenced closed area!
        const t = now * 0.00055 + ci * 2.1;
        // 3a. Dump Truck driving back and forth
        const dtSpan = Math.max(8, halfL - 12);
        const dtPos = Math.sin(t * 1.15) * dtSpan;
        const dtDir = Math.cos(t * 1.15) >= 0 ? 0 : Math.PI;
        const dtMat = mat4Multiply(czMat, mat4AircraftTransform(dtPos, 0.08, -halfW * 0.42, dtDir, 0, 0, 1.05));
        if (!isReflect) drawExactPlanarShadow(meshDumpTruck, dtMat, 0.36);
        bindAndDrawMesh(meshDumpTruck, wrapM(dtMat), baseOpts);

        // 3b. Bulldozer pushing earth/asphalt back and forth
        const bdSpan = Math.max(6, halfL * 0.58);
        const bdPos = Math.cos(t * 0.85) * bdSpan;
        const bdDir = -Math.sin(t * 0.85) >= 0 ? 0 : Math.PI;
        const bdMat = mat4Multiply(czMat, mat4AircraftTransform(bdPos, 0.08, halfW * 0.40, bdDir, 0, 0, 1.05));
        if (!isReflect) drawExactPlanarShadow(meshBulldozer, bdMat, 0.36);
        bindAndDrawMesh(meshBulldozer, wrapM(bdMat), baseOpts);

        // 3c. Articulated Rotating Excavator (Kepçe) digging continuously!
        const exBase = mat4Multiply(czMat, mat4AircraftTransform(0, 0.08, 0, 0.3, 0, 0, 1.08));
        const swingAng = Math.sin(t * 1.45) * 1.1;
        const exCabMat = mat4Multiply(exBase, mat4AircraftTransform(0, 0, 0, swingAng, 0, 0, 1.0));
        const digPitch = 14 + Math.sin(t * 2.9) * 18;
        const exBoomMat = mat4Multiply(exCabMat, mat4AircraftTransform(1.2, 2.2, 0, 0, digPitch, 0, 1.0));
        if (!isReflect) {
          drawExactPlanarShadow(meshExcavatorTracks, exBase, 0.36);
          drawExactPlanarShadow(meshExcavatorCab, exCabMat, 0.36, meshExcavatorBoom, exBoomMat);
        }
        bindAndDrawMesh(meshExcavatorTracks, wrapM(exBase), baseOpts);
        bindAndDrawMesh(meshExcavatorCab, wrapM(exCabMat), baseOpts);
        bindAndDrawMesh(meshExcavatorBoom, wrapM(exBoomMat), baseOpts);

        // 3d. 2 Construction Workers walking safely inside fenced zone (real pass)
        if (!isReflect) {
          for (let wk = 0; wk < 2; wk++) {
            const wAngle = t * 1.2 + wk * Math.PI;
            const lx = Math.cos(wAngle) * (halfL * 0.28);
            const lz = Math.sin(wAngle) * (halfW * 0.25) + (wk === 0 ? -halfW * 0.15 : halfW * 0.15);
            const ca = Math.cos(cz.angleRad || 0);
            const sa = Math.sin(cz.angleRad || 0);
            const wx = cz.x + lx * ca - lz * sa;
            const wz = cz.y + lx * sa + lz * ca;
            drawArticulatedPerson(wx, 0.08, wz, (cz.angleRad || 0) + wAngle + Math.PI * 0.5, {
              vestMesh: meshUnitBoxOrange,
              isMoving: true,
              walkPhase: now * 0.003 + wk * 2,
              scale: 1.2
            });
          }
        }
      }

      // 4. All Simulation Aircraft (with Airline Skins!), Ground Vehicles, Pushback Technician,
      //    Open-Stand Marshaller & Parked Ground Handling Activities!
      for (let i = 0; i < acSnapshots.length; i++) {
        const { ac, visualScale, nearStand, nearStandDist } = acSnapshots[i];
        const modelMat = mat4AircraftTransform(ac.rx, ac.rz, ac.ry, ac.rHeading, ac.rPitch, ac.rBank, visualScale);

        if (ac.unitType === 'FOLLOW_ME') {
          if (!isReflect) drawExactPlanarShadow(meshFollowMe, modelMat, 0.36);
          bindAndDrawMesh(meshFollowMe, wrapM(modelMat), baseOpts);
          if (emgFlash) bindAndDrawMesh(meshBeaconAmber, wrapM(modelMat), { unlit: true, reflectPass: isReflect });
        } else if (ac.unitType === 'FIRE_TRUCK') {
          if (!isReflect) drawExactPlanarShadow(meshFireTruck, modelMat, 0.38);
          bindAndDrawMesh(meshFireTruck, wrapM(modelMat), baseOpts);
          if (emgFlash) bindAndDrawMesh(meshBeaconRedBlue, wrapM(modelMat), { unlit: true, reflectPass: isReflect });
        } else if (ac.unitType === 'AMBULANCE') {
          if (!isReflect) drawExactPlanarShadow(meshAmbulance, modelMat, 0.36);
          bindAndDrawMesh(meshAmbulance, wrapM(modelMat), baseOpts);
          if (emgFlash) bindAndDrawMesh(meshBeaconRedBlue, wrapM(modelMat), { unlit: true, reflectPass: isReflect });
        } else if (ac.unitType === 'PUSHBACK') {
          if (!isReflect) drawExactPlanarShadow(meshPushback, modelMat, 0.36);
          bindAndDrawMesh(meshPushback, wrapM(modelMat), baseOpts);
          if (emgFlash) bindAndDrawMesh(meshBeaconAmber, wrapM(modelMat), { unlit: true, reflectPass: isReflect });
        } else if (ac.unitType === 'PERSON') {
          if (!isReflect) drawExactPlanarShadow(meshPerson, modelMat, 0.34);
          bindAndDrawMesh(meshPerson, wrapM(modelMat), baseOpts);
        } else if (ac.unitType === 'TRUCK') {
          if (!isReflect) drawExactPlanarShadow(meshTruck, modelMat, 0.38);
          bindAndDrawMesh(meshTruck, wrapM(modelMat), baseOpts);
        } else {
          const entry = selectAircraftModelEntry(ac);
          let rotMat = null;
          if (entry.isHeli && entry.rotor) {
            const rotorSpin = (now * (ac.rz > 0.5 ? 0.022 : 0.008)) % (Math.PI * 2);
            rotMat = mat4AircraftTransform(
              ac.rx,
              ac.rz + entry.rotorY * visualScale,
              ac.ry,
              ac.rHeading + rotorSpin,
              ac.rPitch,
              ac.rBank,
              visualScale
            );
          }

          // Exact 3D silhouette planar shadow (real pass only)
          if (!isReflect && ac.rz < 180) {
            const altFade = Math.max(0, 1 - ac.rz / 180);
            const shAlpha = 0.42 * altFade * altFade + 0.06 * altFade;
            drawExactPlanarShadow(entry.mesh, modelMat, shAlpha, entry.isHeli ? entry.rotor : entry.tailMesh, entry.isHeli ? rotMat : modelMat);
          }

          bindAndDrawMesh(entry.mesh, wrapM(modelMat), baseOpts);

          // Airline Skin Tail Fin + Fuselage Billboard (THY, Pegasus, AJet, Emirates, Lufthansa, Default!)
          if (entry.isLiveryAirliner) {
            const liv = getLiveryPackForAc(ac);
            bindAndDrawMesh(entry.tailMesh, wrapM(modelMat), { tex: liv.tailTex, reflectPass: isReflect });
            if (entry.sideMesh) {
              gl.enable(gl.BLEND);
              gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
              bindAndDrawMesh(entry.sideMesh, wrapM(modelMat), { tex: liv.sideTex, reflectPass: isReflect });
              gl.disable(gl.BLEND);
            }
          }

          const gearDown = entry.fixedGear || ac.rz < 32 || (ac.rz < 130 && (ac.verticalRateFpm || 0) < -80);
          if (gearDown && entry.gear) {
            bindAndDrawMesh(entry.gear, wrapM(modelMat), baseOpts);
          }
          if (entry.isHeli && entry.rotor && rotMat) {
            bindAndDrawMesh(entry.rotor, wrapM(rotMat), baseOpts);
          }
          if (strobeOn || ac.rz > 1 || ac.speedKt > 5) {
            bindAndDrawMesh(entry.lights, wrapM(modelMat), { unlit: true, reflectPass: isReflect });
          }

          // Pushback Towcar + Walking Headset Technician guiding EVERY pushback (1000248840.jpg!)
          if (ac.pushbackActive && ac.tugPos) {
            const tugMat = mat4AircraftTransform(ac.tugPos.x, 0.06, ac.tugPos.y, ac.tugPos.headingRad, 0, 0, 1.12);
            if (!isReflect) drawExactPlanarShadow(meshPushback, tugMat, 0.36);
            bindAndDrawMesh(meshPushback, wrapM(tugMat), baseOpts);
            if (emgFlash) bindAndDrawMesh(meshBeaconAmber, wrapM(tugMat), { unlit: true, reflectPass: isReflect });

            if (!isReflect && ac.walkerPos) {
              drawArticulatedPerson(ac.walkerPos.x, 0.07, ac.walkerPos.y, ac.walkerPos.headingRad, {
                vestMesh: meshUnitBoxVest,
                headset: true,
                isMoving: ac.speedKt > 0.3,
                walkPhase: ac.walkerPos.walkPhase || 0,
                scale: 1.25
              });
            }
          }

          // Open Park Stand Animated Marshaller with Glowing Wands when aircraft taxis into / parks on remote stand!
          if (false && !isReflect && nearStand && !nearStand.hasJetbridge && nearStandDist < 95 && !ac.pushbackActive && !ac.crashed) { // marshaller kapalı (FPS)
            const nAng = typeof nearStand.standNoseAngleRad === 'number' ? nearStand.standNoseAngleRad : Math.PI * 0.5;
            const mx = nearStand.x + Math.cos(nAng) * 23.5;
            const mz = nearStand.y + Math.sin(nAng) * 23.5;
            const faceAcAng = Math.atan2(ac.ry - mz, ac.rx - mx);
            const isTaxiingIn = ac.activeCommand === 'TAXI' && ac.speedKt > 0.3;
            const isCloseStop = nearStandDist < 7.5 || ac.speedKt < 0.8;

            if (isTaxiingIn || nearStandDist < 12) {
              let lRoll, rRoll, armPitch;
              if (isCloseStop) {
                // Crossed wands overhead in crisp "X" -> STOP!
                lRoll = -36;
                rRoll = 36;
                armPitch = 14;
              } else if (nearStandDist < 18) {
                // Slow-down gentle downward signal
                const slowOsc = Math.sin(now * 0.008) * 18;
                lRoll = 128 + slowOsc;
                rRoll = -128 - slowOsc;
                armPitch = 28;
              } else {
                // Energetic "COME AHEAD" inward/overhead beckoning wave!
                const wave = Math.sin(now * 0.011) * 34;
                lRoll = 18 + wave;
                rRoll = -18 - wave;
                armPitch = 22 + Math.cos(now * 0.011) * 16;
              }
              drawArticulatedPerson(mx, 0.07, mz, faceAcAng, {
                vestMesh: meshUnitBoxVest,
                headset: true,
                marshallerMode: true,
                leftArmRollDeg: lRoll,
                rightArmRollDeg: rRoll,
                armPitchDeg: armPitch,
                scale: 1.32
              });
            }
          }

          // Parked Aircraft Ground Handling: TGS Boarding Stairs + Walking Passengers + Baggage Loader + Ground Crew (1000248842.jpg!)
          // Strictly ONLY when aircraft is parked IDLE on stand (never during pushback, taxi, or flight!)
          const isParkedAtStand = !ac.crashed && !ac.pushbackActive && ac.activeCommand === 'IDLE' && ac.speedKt < 0.5 && ac.rz < 0.5 && nearStand && nearStandDist < 22;
          if (isParkedAtStand) {
            const typeMeta = AIRPORT.AIRCRAFT_TYPE_MAP[ac.aircraftType] || { lengthM: 38 };
            const isLarge = typeMeta.lengthM >= 22;
            const fx = Math.cos(ac.rHeading);
            const fz = Math.sin(ac.rHeading);
            const rx = -fz; // Starboard (+right)
            const rz = fx;
            const acLocalPt = (f, r) => [ac.rx + fx * f + rx * r, ac.ry + fz * f + rz * r];

            // 1. Starboard Baggage Belt Loader + Baggage Cart + Ground Crew (inside ERA!)
            if (isLarge) {
              const [bx, bz] = acLocalPt(-4.5, 6.8);
              const beltMat = mat4AircraftTransform(bx, 0.06, bz, ac.rHeading - Math.PI * 0.5, 0, 0, 1.0);
              if (!isReflect) drawExactPlanarShadow(meshBeltLoader, beltMat, 0.34);
              bindAndDrawMesh(meshBeltLoader, wrapM(beltMat), baseOpts);

              if (!isReflect) {
                const crewPhase = now * 0.0022 + i * 1.7;
                const cOff = Math.sin(crewPhase) * 3.2;
                const [cx, cz] = acLocalPt(-4.5 + cOff, 11.4);
                drawArticulatedPerson(cx, 0.07, cz, ac.rHeading + (Math.cos(crewPhase) >= 0 ? 0 : Math.PI), {
                  vestMesh: meshUnitBoxVest,
                  isMoving: true,
                  walkPhase: crewPhase * 2.2,
                  scale: 1.18
                });
              }
            }

            // 2. Open Remote Stands (!hasJetbridge): TGS Passenger Boarding Stair Truck + Waiting Apron Bus + Boarding/Deboarding Passengers!
            if (!nearStand.hasJetbridge && isLarge) {
              const doorFwd = typeMeta.lengthM * 0.28;
              // Dock stair truck top platform neatly at forward port (-left) door!
              const [sx, sz] = acLocalPt(doorFwd, -7.2);
              const stairHdg = ac.rHeading + Math.PI * 0.5; // +X of stair truck points toward aircraft door
              const stairMat = mat4AircraftTransform(sx, 0.06, sz, stairHdg, 0, 0, 1.02);
              if (!isReflect) drawExactPlanarShadow(meshStairTruck, stairMat, 0.36);
              bindAndDrawMesh(meshStairTruck, wrapM(stairMat), baseOpts);

              // Waiting Passenger Apron Bus safely inside stand staging side
              const [busX, busZ] = acLocalPt(doorFwd - 4.0, -15.4);
              const busMat = mat4AircraftTransform(busX, 0.06, busZ, ac.rHeading, 0, 0, 0.96);
              if (!isReflect) drawExactPlanarShadow(meshApronBus, busMat, 0.34);
              bindAndDrawMesh(meshApronBus, wrapM(busMat), baseOpts);

              // Animated Passengers climbing up the TGS boarding stairs & walking from the apron bus (real pass)
              if (false) { // otonom yolcu animasyonu kapalı (FPS)
                const paxOutfits = [meshUnitBoxWhite, meshUnitBoxDark, meshUnitBoxOrange, meshUnitBoxWhite];
                for (let pk = 0; pk < 4; pk++) {
                  const u = ((now * 0.00018 + pk * 0.25 + i * 0.13) % 1.0);
                  let px, py, pz, pHdg;
                  if (u < 0.38) {
                    // Walking from apron bus door to bottom of stairs
                    const wu = u / 0.38;
                    const [x0, z0] = acLocalPt(doorFwd - 2.0, -13.4);
                    const [x1, z1] = acLocalPt(doorFwd, -11.6);
                    px = x0 + (x1 - x0) * wu;
                    pz = z0 + (z1 - z0) * wu;
                    py = 0.07;
                    pHdg = Math.atan2(z1 - z0, x1 - x0);
                  } else {
                    // Climbing smoothly up the TGS stair ramp right into the forward door!
                    const su = (u - 0.38) / 0.62;
                    const rDist = -11.6 + su * 7.8;
                    [px, pz] = acLocalPt(doorFwd, rDist);
                    py = 0.35 + su * 3.22;
                    pHdg = stairHdg;
                  }
                  drawArticulatedPerson(px, py, pz, pHdg, {
                    vestMesh: paxOutfits[pk % paxOutfits.length],
                    isMoving: true,
                    walkPhase: now * 0.004 + pk * 1.9,
                    scale: 1.05
                  });
                }
              }
            }
          }
        }
      }
    }

    // =========================================================================
    // PASS 1: SKY DOME + OUTER GRASS/MOUNTAINS (NON-REFLECTIVE)
    // =========================================================================
    gl.depthMask(false);
    const skyModel = mat4Identity();
    skyModel[12] = cam.x;
    skyModel[13] = 0;
    skyModel[14] = cam.z;
    bindAndDrawMesh(meshSkyDome, skyModel, { unlit: true });
    gl.depthMask(true);

    bindAndDrawMesh(meshTerrainOuter, identity);

    // =========================================================================
    // PASS 2: PHYSICALLY-BASED WET GROUND PLANAR REFLECTIONS (STENCIL MASKED, ZERO DOUBLE-BLEND!)
    // =========================================================================
    if (useReflections) {
      // 2a. Mark reflective wet pavement (aprons, taxiways, fillets, runways, puddles) into Stencil = 1
      gl.colorMask(false, false, false, false);
      gl.depthMask(false);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilMask(0xFF);
      gl.stencilFunc(gl.ALWAYS, 1, 0xFF);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);

      bindAndDrawMesh(meshWetPavement, identity);
      bindAndDrawMesh(meshRwy03L, identity);
      bindAndDrawMesh(meshRwy03R, identity);
      for (let i = 0; i < puddles.length; i++) {
        const pdl = puddles[i];
        bindAndDrawMesh(meshPuddleUnit, mat4TranslateScale(pdl.x, 0, pdl.y, pdl.radius, 1, pdl.radius));
      }

      // 2b. Render OPAQUE upside-down mirrored sky & 3D world strictly where Stencil == 1!
      gl.colorMask(true, true, true, true);
      gl.stencilFunc(gl.EQUAL, 1, 0xFF);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);

      // Mirrored sky reflection
      gl.depthMask(false);
      bindAndDrawMesh(meshSkyDome, mat4Multiply(MIRROR_MAT, skyModel), { unlit: true, reflectPass: true });

      // Mirrored buildings, jetbridges, lights, aircraft, liveries, buses & construction machinery (opaque with depth!)
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      renderAll3DEntities(true);

      // Clear depth & stencil, re-stamp outer terrain depth, then blend Fresnel wet pavement cleanly on top!
      gl.disable(gl.STENCIL_TEST);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      bindAndDrawMesh(meshTerrainOuter, identity);
      gl.colorMask(true, true, true, true);

      // 2c. Blend wet pavement with Schlick Fresnel grazing-angle reflectivity!
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      bindAndDrawMesh(meshWetPavement, identity, { fresnelR0: 0.18 });
      bindAndDrawMesh(meshRwy03L, identity, { tex: texRwy03L, fresnelR0: 0.22 });
      bindAndDrawMesh(meshRwy03R, identity, { tex: texRwy03R, fresnelR0: 0.22 });
      bindAndDrawMesh(meshSurfaceMarkings, identity, { fresnelR0: 0.10 });
      for (let i = 0; i < puddles.length; i++) {
        const pdl = puddles[i];
        bindAndDrawMesh(meshPuddleUnit, mat4TranslateScale(pdl.x, 0, pdl.y, pdl.radius, 1, pdl.radius), { fresnelR0: 0.42 });
      }
      gl.disable(gl.BLEND);
    } else {
      // Dry ground OR Wet ground with reflections toggled OFF
      bindAndDrawMesh(meshWetPavement, identity);
      bindAndDrawMesh(meshRwy03L, identity, { tex: texRwy03L });
      bindAndDrawMesh(meshRwy03R, identity, { tex: texRwy03R });
      bindAndDrawMesh(meshSurfaceMarkings, identity);
      for (let i = 0; i < puddles.length; i++) {
        const pdl = puddles[i];
        bindAndDrawMesh(meshPuddleUnit, mat4TranslateScale(pdl.x, 0, pdl.y, pdl.radius, 1, pdl.radius));
      }
    }

    // =========================================================================
    // PASS 3: REAL 3D SCENE (EXACT PLANAR SHADOWS + ALL 3D OBJECTS & ACTIVITIES!)
    // =========================================================================
    renderAll3DEntities(false);

    // Update optional 3D Callsign Labels
    // [gövde arkasına uzaklık, kuyruk yüksekliği]
    const TAIL = { GLF4: [13.5, 7.4], GLF5: [13.5, 8.1], BE20: [7.2, 5.7], BE40: [7.8, 5.5], DH8D: [15.5, 8.7], C172: [7, 4.1] };
    if (dwXCache === null) dwXCache = Math.max(...AIRPORT.WAYPOINTS.filter((w) => /^[NS]DW_/.test(w.id)).map((w) => Math.abs(w.x))) + 400;
    const dwX = dwXCache;
    for (let i = 0; i < acSnapshots.length; i++) {
      const { ac, isVeh, visualScale } = acSnapshots[i];
      if (!isVeh) {
        // Havadaki ışık downwind'e gelince başlar (düz finalden gelenlerde finalde)
        if (ac.rz <= 4) { ac._wasGround = true; ac._dw = false; }
        else if (!ac._dw) {
          const onDownwind = Math.abs(Math.abs(ac.ry) - (AIRPORT.PAT_Y || 1460)) < 350 && Math.abs(ac.rx) < dwX;
          const straightFinal = !ac._wasGround && Math.abs(ac.ry) < 500 && Math.abs(ac.rx) < 4000;
          ac._dw = onDownwind || straightFinal;
        }
        if (!ac._beacon) {
          ac._beacon = document.createElement('div');
          ac._beacon.className = 'ac-beacon';
          labelsLayer.appendChild(ac._beacon);
        }
        const [len, top] = TAIL[ac.aircraftType] || [14, 8];
        const p = projectWorldToScreen(ac.rx - Math.cos(ac.rHeading) * len * visualScale, ac.rz + top * visualScale, ac.ry - Math.sin(ac.rHeading) * len * visualScale, viewProj);
        const bAir = ac.rz > 4;
        if (ac._bAir !== bAir) { ac._bAir = bAir; ac._beacon.classList.toggle('air', bAir); }
        const bDisp = p && (ac.rz <= 4 || ac._dw) ? 'block' : 'none';
        if (ac._bDisp !== bDisp) { ac._bDisp = bDisp; ac._beacon.style.display = bDisp; }
        if (p) {
          const bx = Math.round(p.sx), by = Math.round(p.sy);
          if (ac._bx !== bx) { ac._bx = bx; ac._beacon.style.left = `${bx}px`; }
          if (ac._by !== by) { ac._by = by; ac._beacon.style.top = `${by}px`; }
        }
      }
      if (showCallsignTags) {
        if (!ac._domEl) {
          const el = document.createElement('div');
          el.className = `ac-3d-tag${isVeh ? ' gnd' : ac.rules === 'VFR' ? ' vfr' : ''}`;
          labelsLayer.appendChild(el);
          ac._domEl = el;
        }
        const tagH = isVeh ? 4.5 : 10;
        const scr = projectWorldToScreen(ac.rx, ac.rz + tagH * visualScale, ac.ry, viewProj);
        if (scr) {
          ac._domEl.style.display = 'block';
          ac._domEl.style.left = `${scr.sx}px`;
          ac._domEl.style.top = `${scr.sy}px`;
          ac._domEl.textContent = isVeh
            ? `${ac.callsign} • ${ac.speedKt}KT`
            : ac.isHeli
            ? `${ac.callsign} [${ac.aircraftType}] • ${Math.round(ac.rz)}m (${ac.altFt}FT) • ${ac.speedKt}KT`
            : `${ac.callsign} [${ac.aircraftType}] • ${ac.altFt}FT • ${ac.speedKt}KT`;
        } else {
          ac._domEl.style.display = 'none';
        }
      } else if (ac._domEl) {
        ac._domEl.remove();
        ac._domEl = null;
      }
    }

    updateAndDrawCrashFx(dt);
    renderWeatherOverlay(dt, now);

    requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);
})();;
  (function () {
    const btn = document.getElementById('btnGoRadar');
    const room = new URLSearchParams(location.search).get('room');
    let frame = null;
    function show(on) {
      if (!frame) {
        frame = document.createElement('iframe');
        frame.src = './radar.html?embed=1' + (room ? '&room=' + encodeURIComponent(room) : '');
        frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:1000;background:#07131f';
        document.body.appendChild(frame);
      }
      window.__radarOverlayOn = !!on;
      frame.style.visibility = on ? 'visible' : 'hidden';
      if (on) frame.focus(); else window.focus();
    }
    btn.addEventListener('click', () => { btn.blur(); show(true); });
    window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data === 'atc-kule') show(false); });
  })();
  ;
  (function () {
    const tick = () => { document.getElementById('awosZ').textContent = new Date().toISOString().slice(11, 19); };
    tick();
    setInterval(tick, 500);
  })();
  
