/* =====================================================================
 * BATURATC ortak motor dosyası (engine.js)
 * radar.html, tower.html ve strips.html bu dosyayı kullanır.
 * Havalimanı verisi, simülasyon motoru ve ağ adaptörü SADECE burada değişir.
 * Bölümler: 1) AIRPORT  2) SIM_ENGINE  3) NETWORK
 * ===================================================================== */

/* ---------- HAVALİMANI MODELİ (AIRPORT) ---------- */
/**
 * LTAC-inspired Parallel Runway Airport Model, Taxiway Fillets, Apron Details & Fleet Catalog (v5)
 *
 * Key Upgrades in v5:
 *  - Calibrated 3.0° Glideslope Altitudes (Short Final 130 FT, Outer Final 240 FT, Base 420 FT, Downwind 650 FT)
 *    so ANY aircraft on pattern/final can physically land smoothly on ANY runway/ground point even from higher speeds!
 *  - Authentic Taxiway Intersection Fillets (flared asphalt throats at every runway & taxiway junction)
 *  - Curved Yellow Taxiway Lead-In / Lead-Off Centerlines onto Runways & across Intersections + Hold-Short Bars
 *  - Realistic Apron Stand Safety Boxes, Curved Stand Lead-In Lines, Terminal Jetbridges & Apron Floodlight Masts
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.AIRPORT_DATA = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const FT_TO_M = 0.3048;
  const M_TO_FT = 1 / FT_TO_M;
  const NM_TO_M = 1852;

  // Calibrated realistic visual circuit altitude (650 FT AGL on Downwind -> ~3° smooth approach everywhere!)
  const PATTERN_ALT_FT = 650;
  const PATTERN_ALT_M = PATTERN_ALT_FT * FT_TO_M;

  const AIRCRAFT_TYPES = [
    { code: 'GLF4', name: 'Gulfstream IV', category: 'BIZJET', defaultRules: 'VFR', lengthM: 26.9, spanM: 23.7, rolloutM: 520 },
    { code: 'GLF5', name: 'Gulfstream V', category: 'BIZJET', defaultRules: 'VFR', lengthM: 29.4, spanM: 28.5, rolloutM: 560 },
    { code: 'BE20', name: 'Beechcraft King Air 200', category: 'TURBOPROP', defaultRules: 'VFR', lengthM: 13.4, spanM: 16.6, rolloutM: 280 },
    { code: 'BE40', name: 'Beechcraft Beechjet 400', category: 'BIZJET', defaultRules: 'VFR', lengthM: 14.8, spanM: 13.3, rolloutM: 410 },
    { code: 'C172', name: 'Cessna 172 Skyhawk', category: 'PROP', defaultRules: 'VFR', lengthM: 8.3, spanM: 11.0, rolloutM: 155 },
    { code: 'DH8D', name: 'Bombardier Dash 8 Q400', category: 'REGIONAL_TP', defaultRules: 'VFR', lengthM: 32.8, spanM: 28.4, rolloutM: 430 },
    { code: 'B738', name: 'Boeing 737-800', category: 'JET', defaultRules: 'IFR', lengthM: 39.5, spanM: 35.8, rolloutM: 710 },
    { code: 'A320', name: 'Airbus A320-200', category: 'JET', defaultRules: 'IFR', lengthM: 37.6, spanM: 35.8, rolloutM: 670 },
    { code: 'A333', name: 'Airbus A330-300', category: 'HEAVY_JET', defaultRules: 'IFR', lengthM: 63.6, spanM: 60.3, rolloutM: 880 },
    { code: 'EC35', name: 'Eurocopter EC135', category: 'HELI', isHeli: true, defaultRules: 'VFR', lengthM: 12.2, spanM: 10.2, rolloutM: 0 },
    { code: 'A109', name: 'Leonardo AW109', category: 'HELI', isHeli: true, defaultRules: 'VFR', lengthM: 13.0, spanM: 10.8, rolloutM: 0 },
    { code: 'B412', name: 'Bell 412EP', category: 'HELI', isHeli: true, defaultRules: 'VFR', lengthM: 17.1, spanM: 14.0, rolloutM: 0 }
  ];

  const AIRCRAFT_TYPE_MAP = {};
  AIRCRAFT_TYPES.forEach((t) => {
    AIRCRAFT_TYPE_MAP[t.code] = t;
  });

  const AIRLINE_LIVERIES = [
    { code: 'AUTO', name: 'Otomatik (Çağrı Adı)' },
    { code: 'THY', name: 'Turkish Airlines (THY)' },
    { code: 'PEGASUS', name: 'Pegasus (flypgs.com)' },
    { code: 'AJET', name: 'AJet (AnadoluJet)' },
    { code: 'EMIRATES', name: 'Emirates' },
    { code: 'LUFTHANSA', name: 'Lufthansa' },
    { code: 'DEFAULT', name: 'Standart (Beyaz/Mavi)' }
  ];

  const AIRLINE_LIVERY_MAP = {};
  AIRLINE_LIVERIES.forEach((l) => {
    AIRLINE_LIVERY_MAP[l.code] = l;
  });

  function resolveAircraftLivery(liveryCode, callsign) {
    // BATURATC-GIZLI: Bu satır yüzünden aşağıdaki livery seçimi çalışmıyor; her uçak THY boyasıyla çıkıyor.
    // Seçilen boyayı / çağrı koduna göre boyayı geri açmak için sadece alttaki `return 'THY';` satırını sil.
    return 'THY';
    const code = String(liveryCode || 'AUTO').trim().toUpperCase();
    if (code && code !== 'AUTO' && AIRLINE_LIVERY_MAP[code]) return code;
    const cs = String(callsign || '').trim().toUpperCase();
    if (cs.startsWith('THY') || cs.startsWith('TK')) return 'THY';
    if (cs.startsWith('PGT') || cs.startsWith('PC')) return 'PEGASUS';
    if (cs.startsWith('AJT') || cs.startsWith('VF')) return 'AJET';
    if (cs.startsWith('UAE') || cs.startsWith('EK')) return 'EMIRATES';
    if (cs.startsWith('DLH') || cs.startsWith('LH')) return 'LUFTHANSA';
    return 'DEFAULT';
  }

  const ICAO_SECTORS = {
    LEFT_SW: ['LTFC', 'LTAI', 'LTAN', 'LTBS', 'LTFE', 'LTFG'],
    BOTTOM_EAST: ['LTCG', 'LTCC', 'LTCR', 'LTCE', 'LTAJ', 'LTAU', 'LTAF', 'LTCI'],
    TOP_WEST: ['LTFM', 'LTFJ', 'LTBA', 'LTBJ', 'LTBY', 'LTBR', 'LTBU'],
    RIGHT_NORTH: ['LTFH', 'LTCM', 'LTAL', 'LTAS', 'LTAP', 'LTCB', 'LTAW'],
    ALL: [
      'LTFM', 'LTFJ', 'LTAI', 'LTFC', 'LTCG', 'LTCC', 'LTCR', 'LTBJ',
      'LTFH', 'LTCE', 'LTAJ', 'LTAU', 'LTAN', 'LTBS', 'LTFE', 'LTBY', 'LTCM'
    ]
  };

  // True geographic East vs West hemisphere relative to Ankara Esenboğa (LTAC, 32°59'E):
  //  - EAST of LTAC -> Odd thousands + 500: 5500 FT, 7500 FT, 9500 FT (11500 FT)
  //  - WEST of LTAC -> Even thousands + 500: 6500 FT, 8500 FT, 10500 FT (12500 FT)
  const EAST_OF_LTAC_ICAOS = new Set([
    'LTCG', 'LTCC', 'LTCR', 'LTCE', 'LTAJ', 'LTAU', 'LTAF', 'LTCI',
    'LTFH', 'LTCM', 'LTAL', 'LTAP', 'LTCB', 'LTAW', 'LTCA', 'LTAT',
    'LTCN', 'LTAR', 'LTAZ', 'LTCF', 'LTCK', 'LTCL', 'LTCP', 'LTCS',
    'LTCT', 'LTCU', 'LTCV', 'LTCW', 'LTDA', 'LTDB'
  ]);
  const WEST_OF_LTAC_ICAOS = new Set([
    'LTFM', 'LTFJ', 'LTBA', 'LTBJ', 'LTBY', 'LTBR', 'LTBU', 'LTFC',
    'LTAI', 'LTAN', 'LTBS', 'LTFE', 'LTFG', 'LTAS', 'LTAD', 'LTAE',
    'LTAG', 'LTAH', 'LTBI', 'LTBQ', 'LTBT', 'LTBX', 'LTFA', 'LTFB', 'LTFD'
  ]);

  const EAST_DEP_LEVELS = ['5500 FT', '7500 FT', '9500 FT'];
  const WEST_DEP_LEVELS = ['6500 FT', '8500 FT', '10500 FT'];

  function isAirportEastOfLTAC(icao) {
    const code = String(icao || '').trim().toUpperCase();
    if (EAST_OF_LTAC_ICAOS.has(code)) return true;
    if (WEST_OF_LTAC_ICAOS.has(code)) return false;
    // Fallback heuristic for unlisted Turkish/regional ICAOs: LTC* is Eastern Turkey
    if (code.startsWith('LTC') || code.startsWith('LTD') || code.startsWith('UB') || code.startsWith('UD') || code.startsWith('UG') || code.startsWith('OI')) {
      return true;
    }
    return false;
  }

  function pickDepartureLevelForDest(destIcao, seed = Math.random()) {
    const isEast = isAirportEastOfLTAC(destIcao);
    const levels = isEast ? EAST_DEP_LEVELS : WEST_DEP_LEVELS;
    const idx = Math.floor(Math.abs(seed) * 9973) % levels.length;
    return levels[idx];
  }


  // Türkiye meydanlarının yaklaşık koordinatları (enlem, boylam) — varış/kalkış meydanı seçimi için
  const AIRPORT_COORDS = {
    LTAF: [36.98, 35.28], LTAH: [38.73, 30.60], LTAI: [36.90, 30.80], LTAJ: [36.95, 37.48],
    LTAL: [41.31, 33.80], LTAN: [37.98, 32.56], LTAP: [40.83, 35.52], LTAR: [39.81, 36.90],
    LTAS: [41.51, 32.09], LTAT: [38.43, 38.09], LTAU: [38.77, 35.50], LTAV: [40.49, 34.99],
    LTAW: [40.31, 36.37], LTAY: [37.79, 29.70], LTAZ: [38.77, 34.53], LTBF: [39.62, 27.93],
    LTBG: [40.32, 27.98], LTBH: [40.14, 26.43], LTBI: [39.78, 30.58], LTBJ: [38.29, 27.16],
    LTBO: [38.68, 29.47], LTBQ: [40.74, 30.08], LTBR: [40.26, 29.56], LTBS: [36.71, 28.79],
    LTBU: [41.14, 27.92], LTBV: [37.14, 27.67], LTBZ: [39.11, 30.13], LTCA: [38.61, 39.29],
    LTCB: [40.97, 38.08], LTCC: [37.89, 40.20], LTCD: [39.71, 39.52], LTCE: [39.96, 41.17],
    LTCF: [40.56, 43.12], LTCG: [40.99, 39.79], LTCH: [39.98, 43.88], LTCI: [38.46, 43.33],
    LTCJ: [37.93, 41.12], LTCK: [38.75, 41.66], LTCL: [37.97, 41.84], LTCM: [42.02, 35.07],
    LTCN: [37.54, 36.95], LTCO: [39.65, 43.03], LTCP: [37.73, 38.47], LTCR: [37.22, 40.63],
    LTCS: [37.45, 38.90], LTCU: [38.86, 40.59], LTCV: [37.36, 42.06], LTDA: [36.36, 36.28],
    LTFC: [37.86, 30.37], LTFD: [39.55, 27.00], LTFE: [37.25, 27.66], LTFG: [36.30, 32.30],
    LTFH: [41.25, 36.57], LTFJ: [40.90, 29.31], LTFM: [41.26, 28.74], LTFO: [40.90, 40.86]
  };
  const LONG_APPROACH_ICAOS = ['LTFE', 'LTFC', 'LTAI', 'LTCM', 'LTCG', 'LTBS', 'LTAS', 'LTAL', 'LTAH', 'LTAN', 'LTAY'];

  function bearingFromLTAC(icao) {
    const p = AIRPORT_COORDS[icao];
    const toRad = (d) => (d * Math.PI) / 180;
    const lat1 = toRad(40.128), lat2 = toRad(p[0]), dLon = toRad(p[1] - 32.995);
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }
  function angDiffDeg(a, b) { return Math.abs((((a - b) % 360) + 540) % 360 - 180); }

  // Hava noktasında doğacak uçağın geldiği meydan: noktanın gerçek yönüne uyan, daha önce kullanılmamış meydan
  function pickOriginForAirWaypoint(wp, seed, avoid) {
    const avoidSet = avoid instanceof Set ? avoid : new Set(avoid || []);
    const spawnBearing = vectorToMagHeading(wp.x, wp.y + 105);
    const isLong = /^(N|S)_|^(NDW|SDW|NP|SP)_/.test(wp.id || '');
    const basePool = isLong ? LONG_APPROACH_ICAOS : Object.keys(AIRPORT_COORDS);
    const maxDiff = isLong ? 90 : 60;
    let free = basePool.filter((c) => !avoidSet.has(c));
    if (!free.length) free = basePool.slice();
    let cand = free.filter((c) => angDiffDeg(bearingFromLTAC(c), spawnBearing) <= maxDiff);
    if (!cand.length) {
      cand = free.slice().sort((a, b) => angDiffDeg(bearingFromLTAC(a), spawnBearing) - angDiffDeg(bearingFromLTAC(b), spawnBearing)).slice(0, 3);
    }
    return cand[Math.floor(Math.abs(seed) * 9973) % cand.length];
  }

  function pickAutoRouteForWaypoint(wp, seed = Math.random(), avoid = null) {
    const pick = (arr) => arr[Math.floor(seed * 9973) % arr.length];
    if (!wp || wp.type === 'ground') {
      const gate = wp && wp.category === 'stand' ? wp.id.replace(/^S/, '') : 'G01';
      const avoidSetG = avoid instanceof Set ? avoid : new Set(avoid || []);
      const destPool = Object.keys(AIRPORT_COORDS).filter((c) => !avoidSetG.has(c));
      const dest = pick(destPool.length ? destPool : ICAO_SECTORS.ALL);
      const depLevel = pickDepartureLevelForDest(dest, (seed * 7 + 0.37) % 1);
      return { origin: 'LTAC', dest, gate, depLevel, isEastDest: isAirportEastOfLTAC(dest) };
    }
    const arrivalGates = ['103', '106', '110', '114', '118', '201', '204', '1A', '2', '5', '9', '12', '18', '21'];
    return { origin: pickOriginForAirWaypoint(wp, seed, avoid), dest: 'LTAC', gate: pick(arrivalGates), depLevel: `${wp.altFt || 1350} FT`, isEastDest: false };
  }

  const TOWER = {
    id: 'TWR',
    name: 'ATC KULE (TOWER)',
    x: -430,
    y: 355,
    cabElevationM: 88,
    defaultHeadingDeg: 0
  };

  const RUNWAYS = [
    {
      id: '03L/21R',
      width: 45,
      shoulderWidth: 60,
      y: -210,
      xStart: -1875,
      xEnd: 1875,
      thr03: { name: '03L', x: -1875, y: -210, magHeading: 33 },
      thr21: { name: '21R', x: 1875, y: -210, magHeading: 213 }
    },
    {
      id: '03R/21L',
      width: 45,
      shoulderWidth: 60,
      y: 0,
      xStart: -1875,
      xEnd: 1875,
      thr03: { name: '03R', x: -1875, y: 0, magHeading: 33 },
      thr21: { name: '21L', x: 1875, y: 0, magHeading: 213 }
    }
  ];

  const NAVAIDS = [
    { id: 'LOC_21R', type: 'LOC', label: '21R LOCALISER', x: -2040, y: -210, orientation: 'V' },
    { id: 'LOC_21L', type: 'LOC', label: '21L LOCALISER', x: -2040, y: 0, orientation: 'V' },
    { id: 'LOC_03L', type: 'LOC', label: '03L LOCALISER', x: 2040, y: -210, orientation: 'V' },
    { id: 'LOC_03R', type: 'LOC', label: '03R LOCALISER', x: 2040, y: 0, orientation: 'V' },
    { id: 'GP_03L', type: 'GP', label: '03L GLIDE PATH/DME', x: -1460, y: -295 },
    { id: 'GP_03R', type: 'GP', label: '03R GLIDE PATH/DME', x: -1460, y: -88 },
    { id: 'GP_21R', type: 'GP', label: '21R GLIDE PATH/DME', x: 1460, y: -295 },
    { id: 'GP_21L', type: 'GP', label: '21L GLIDE PATH/DME', x: 1460, y: -88 }
  ];

  const TAXIWAYS = [
    {
      id: 'A',
      label: 'A',
      width: 24,
      points: [
        [-1800, 210], [-1490, 210], [-1180, 210], [-890, 210], [-460, 210],
        [-80, 210], [320, 210], [600, 210], [880, 210], [1640, 210],
        [1735, 196], [1785, 152], [1800, 85], [1800, 0]
      ],
      labelPositions: [
        [-1500, 210], [-1035, 210], [-675, 210], [-270, 210],
        [55, 210], [340, 210], [685, 210], [1280, 210]
      ]
    },
    { id: 'A2', label: 'A2', width: 24, points: [[-1800, -210], [-1800, 0], [-1800, 210]], labelPositions: [[-1800, -105]] },
    { id: 'A3', label: 'A3', width: 24, points: [[-1800, 210], [-1800, 325]], labelPositions: [[-1800, 265]] },
    { id: 'E', label: 'E', width: 24, points: [[-1180, -210], [-1180, 0]], labelPositions: [[-1180, -105]] },
    { id: 'E1', label: 'E1', width: 24, points: [[-1180, 0], [-1180, 210]], labelPositions: [[-1180, 105]] },
    { id: 'E2', label: 'E2', width: 24, points: [[-1180, 210], [-1180, 325]], labelPositions: [[-1180, 268]] },
    { id: 'D', label: 'D', width: 24, points: [[-450, -210], [-560, -145], [-760, 0]], labelPositions: [[-615, -105]] },
    { id: 'D1', label: 'D1', width: 24, points: [[-890, 0], [-890, 210]], labelPositions: [[-890, 105]] },
    { id: 'D2', label: 'D2', width: 24, points: [[-890, 210], [-890, 330]], labelPositions: [[-890, 268]] },
    { id: 'V', label: 'V', width: 20, points: [[-460, 0], [-460, 210]], labelPositions: [[-460, 105]] },
    { id: 'C', label: 'C', width: 24, points: [[120, -210], [-30, -135], [-230, 0]], labelPositions: [[-65, -108]] },
    { id: 'C1', label: 'C1', width: 24, points: [[-230, 0], [-80, 210], [225, 565]], labelPositions: [[-155, 105]] },
    { id: 'AP1_2_LANE', label: '', width: 22, points: [[225, 565], [-330, 995]], labelPositions: [] },
    { id: 'K2', label: 'AB', width: 22, points: [[320, 210], [320, 330]], labelPositions: [[320, 270]] },
    { id: 'B2', label: 'AC', width: 20, points: [[320, 265], [65, 378]], labelPositions: [[195, 318]] },
    { id: 'K1', label: 'AA', width: 22, points: [[600, 210], [600, 330]], labelPositions: [[600, 270]] },
    { id: 'AP3_E', label: 'B2', width: 22, points: [[880, 210], [810, 330]], labelPositions: [[845, 270]] },
    { id: 'B', label: 'B', width: 24, points: [[520, -210], [670, -140], [940, 0]], labelPositions: [[730, -105]] },
    { id: 'B1', label: 'B1', width: 24, points: [[940, 0], [1005, 65], [1012, 125], [965, 175], [880, 210]], labelPositions: [[1008, 105]] },
    { id: 'F', label: 'F', width: 24, points: [[980, -210], [1120, -145], [1360, 0]], labelPositions: [[1175, -105]] },
    { id: 'A1', label: 'A1', width: 24, points: [[1800, 0], [1800, -210]], labelPositions: [[1800, -105]] },
    {
      id: 'N5',
      label: 'G',
      width: 20,
      points: [[1800, -210], [1800, -340], [1765, -388], [1695, -405], [1310, -415], [1235, -445], [1220, -495]],
      labelPositions: [[1540, -410], [1800, -318]]
    }
  ];

  // ============================================================================
  // REALISTIC TAXIWAY INTERSECTION FILLETS, CURVED YELLOW LEAD-IN ARCS & HOLD BARS
  // ============================================================================
  const TAXIWAY_FILLETS = [];
  const YELLOW_TAXI_ARCS = [];
  const HOLD_SHORT_BARS = [];

  function makeQuadBezierPts(x0, y0, cx, cy, x1, y1, steps = 7) {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      pts.push([
        Math.round((mt * mt * x0 + 2 * mt * t * cx + t * t * x1) * 10) / 10,
        Math.round((mt * mt * y0 + 2 * mt * t * cy + t * t * y1) * 10) / 10
      ]);
    }
    return pts;
  }

  /**
   * Adds realistic flared asphalt fillet wedges + curved yellow centerline lead-on/off arcs
   * where a vertical/angled taxiway meets a horizontal runway or main taxiway!
   */
  function addJunctionFilletsAndArcs(jx, jy, dirY, halfMainW, halfTwyW, flareM, isRunwayJunction, allowLeft = true, allowRight = true) {
    const edgeY = jy + dirY * halfMainW;
    // Left flared asphalt fillet polygon
    if (allowLeft) {
      const curveL = makeQuadBezierPts(
        jx - halfTwyW - flareM, edgeY,
        jx - halfTwyW - 4, edgeY,
        jx - halfTwyW, edgeY + dirY * flareM,
        5
      );
      TAXIWAY_FILLETS.push([[jx - halfTwyW, edgeY], ...curveL]);

      // Smooth curved yellow centerline arc turning left onto runway / main taxiway!
      const leadDist = isRunwayJunction ? 58 : 34;
      YELLOW_TAXI_ARCS.push(
        makeQuadBezierPts(jx, jy + dirY * (halfMainW + 26), jx, jy, jx - leadDist, jy, 8)
      );
    }

    // Right flared asphalt fillet polygon
    if (allowRight) {
      const curveR = makeQuadBezierPts(
        jx + halfTwyW + flareM, edgeY,
        jx + halfTwyW + 4, edgeY,
        jx + halfTwyW, edgeY + dirY * flareM,
        5
      );
      TAXIWAY_FILLETS.push([[jx + halfTwyW, edgeY], ...curveR]);

      // Smooth curved yellow centerline arc turning right onto runway / main taxiway!
      const leadDist = isRunwayJunction ? 58 : 34;
      YELLOW_TAXI_ARCS.push(
        makeQuadBezierPts(jx, jy + dirY * (halfMainW + 26), jx, jy, jx + leadDist, jy, 8)
      );
    }

    // Add ICAO Yellow Runway Holding Position Marking (46m from runway centerline)
    if (isRunwayJunction) {
      HOLD_SHORT_BARS.push({
        x1: jx - halfTwyW + 1,
        y1: jy + dirY * 46,
        x2: jx + halfTwyW - 1,
        y2: jy + dirY * 46
      });
    }
  }

  // 1. Perpendicular Runway 03L/21R (y = -210) Junctions
  addJunctionFilletsAndArcs(-1800, -210, 1, 22.5, 12, 30, true, false, true);  // A2 -> 03L
  addJunctionFilletsAndArcs(-1180, -210, 1, 22.5, 12, 28, true, true, true);   // E -> 03L/21R
  addJunctionFilletsAndArcs(1800, -210, 1, 22.5, 12, 30, true, true, false);   // A1 -> 21R
  addJunctionFilletsAndArcs(1800, -210, -1, 22.5, 10, 26, true, true, false);  // N5 -> 21R

  // High-speed diagonal exits on 03L/21R (D, C, B, F)
  [
    { x: -450, tx: -560, ty: -145 },
    { x: 120, tx: -30, ty: -135 },
    { x: 520, tx: 670, ty: -140 },
    { x: 980, tx: 1120, ty: -145 }
  ].forEach((hs) => {
    const signX = hs.tx < hs.x ? -1 : 1;
    YELLOW_TAXI_ARCS.push(makeQuadBezierPts(hs.tx, hs.ty, hs.x, -210, hs.x - signX * 75, -210, 8));
    YELLOW_TAXI_ARCS.push(makeQuadBezierPts(hs.tx, hs.ty, hs.x, -210, hs.x + signX * 55, -210, 7));
    TAXIWAY_FILLETS.push([
      [hs.x - 42, -187.5], [hs.x + 42, -187.5],
      [(hs.x + hs.tx) * 0.5 + 16, (hs.ty - 210) * 0.45 - 210],
      [(hs.x + hs.tx) * 0.5 - 16, (hs.ty - 210) * 0.45 - 210]
    ]);
  });

  // 2. Runway 03R/21L (y = 0) Junctions (Both North side dirY=-1 and South side dirY=+1!)
  addJunctionFilletsAndArcs(-1800, 0, -1, 22.5, 12, 28, true, false, true);  // A2 N -> 03R
  addJunctionFilletsAndArcs(-1800, 0, 1, 22.5, 12, 28, true, false, true);   // A2 S -> 03R
  addJunctionFilletsAndArcs(-1180, 0, -1, 22.5, 12, 28, true, true, true);   // E -> 03R
  addJunctionFilletsAndArcs(-1180, 0, 1, 22.5, 12, 28, true, true, true);    // E1 -> 03R
  addJunctionFilletsAndArcs(-890, 0, 1, 22.5, 12, 28, true, true, true);     // D1 -> 03R
  addJunctionFilletsAndArcs(-460, 0, 1, 20, 10, 24, true, true, true);       // V -> 03R
  addJunctionFilletsAndArcs(1800, 0, -1, 22.5, 12, 28, true, true, false);   // A1 N -> 21L
  addJunctionFilletsAndArcs(1800, 0, 1, 22.5, 12, 28, true, true, false);    // A1 S -> 21L

  // Diagonal junctions on 03R/21L (D, C/C1, B/B1, F)
  [
    { x: -760, tx: -560, ty: -145, hx: -692.1, hdx: 155, hdy: -105 },   // D
    { x: -230, tx: -30, ty: -135, hx: -153.3, hdx: 175, hdy: -105 },    // C
    { x: -230, tx: -140, ty: 120, hx: -197.2, hdx: 75, hdy: 105 },      // C1
    { x: 940, tx: 670, ty: -140, hx: 848, hdx: -210, hdy: -105 },       // B
    { x: 940, tx: 1005, ty: 65, hx: 986, hdx: 62, hdy: 62 },            // B1
    { x: 1360, tx: 1120, ty: -145, hx: 1276.7, hdx: -190, hdy: -105 }   // F
  ].forEach((hs) => {
    YELLOW_TAXI_ARCS.push(makeQuadBezierPts(hs.tx, hs.ty, hs.x, 0, hs.x - 70, 0, 8));
    YELLOW_TAXI_ARCS.push(makeQuadBezierPts(hs.tx, hs.ty, hs.x, 0, hs.x + 70, 0, 8));
    const edgeY = hs.ty < 0 ? -22.5 : 22.5;
    TAXIWAY_FILLETS.push([
      [hs.x - 42, edgeY], [hs.x + 42, edgeY],
      [(hs.x + hs.tx) * 0.5 + 16, hs.ty * 0.42],
      [(hs.x + hs.tx) * 0.5 - 16, hs.ty * 0.42]
    ]);
    const dirSign = hs.ty < 0 ? -1 : 1;
    // Bekleme çizgisi taksiyolunun gerçek eksenine oturur ve eksene dik çizilir
    const hl = Math.hypot(hs.hdx, hs.hdy);
    const nx = -hs.hdy / hl;
    const ny = hs.hdx / hl;
    const hcy = dirSign * 46;
    HOLD_SHORT_BARS.push({
      x1: Math.round((hs.hx - nx * 13) * 10) / 10,
      y1: Math.round((hcy - ny * 13) * 10) / 10,
      x2: Math.round((hs.hx + nx * 13) * 10) / 10,
      y2: Math.round((hcy + ny * 13) * 10) / 10
    });
  });

  // 3. Main Parallel Taxiway A (y = 210) Intersection Fillets & Curved Turn Centerlines!
  addJunctionFilletsAndArcs(-1800, 210, -1, 12, 12, 24, false, false, true);
  addJunctionFilletsAndArcs(-1800, 210, 1, 12, 12, 22, false, false, true);
  addJunctionFilletsAndArcs(-1180, 210, -1, 12, 12, 24, false, true, true);
  addJunctionFilletsAndArcs(-1180, 210, 1, 12, 12, 22, false, true, true);
  addJunctionFilletsAndArcs(-890, 210, -1, 12, 12, 24, false, true, true);
  addJunctionFilletsAndArcs(-890, 210, 1, 12, 12, 22, false, true, true);
  addJunctionFilletsAndArcs(-460, 210, -1, 12, 10, 20, false, true, true);
  addJunctionFilletsAndArcs(320, 210, 1, 12, 11, 22, false, true, true);
  addJunctionFilletsAndArcs(600, 210, 1, 12, 11, 22, false, true, true);

  // Diagonal C1 & B1 fillets on Taxiway A
  YELLOW_TAXI_ARCS.push(makeQuadBezierPts(-155, 105, -80, 210, -150, 210, 7));
  YELLOW_TAXI_ARCS.push(makeQuadBezierPts(-155, 105, -80, 210, -10, 210, 7));
  YELLOW_TAXI_ARCS.push(makeQuadBezierPts(965, 175, 880, 210, 810, 210, 7));

  // ============================================================================
  // REALISTIC APRON POLYGONS, JETBRIDGES, FLOODLIGHT MASTS & STAND DETAILS
  // ============================================================================
  const APRONS = [
    {
      id: 'APRON_4',
      name: 'APRON 4',
      labelPos: [-1020, 475],
      // Exact taxilane passing dead-center through PB101..PB120!
      taxilanePts: [
        [-1820, 325], [-1748, 325], [-1676, 325], [-1604, 325], [-1532, 325],
        [-1460, 325], [-1388, 325], [-1316, 325], [-1244, 325], [-1172, 325],
        [-1086, 338], [-1018, 362], [-952, 392], [-888, 426], [-828, 464],
        [-772, 504], [-718, 544], [-668, 584], [-622, 624], [-578, 660]
      ],
      polygon: [
        [-1870, 285], [-870, 285],
        [-760, 232], [-375, 578],
        [-645, 785], [-815, 635], [-995, 510], [-1165, 444], [-1870, 444]
      ]
    },
    {
      id: 'APRON_1',
      name: 'APRON 1',
      labelPos: [30, 385],
      taxilanePts: [[-80, 210], [-46, 249], [-12, 289], [23, 330], [57, 370], [92, 410], [126, 450], [161, 490], [225, 565]],
      polygon: [[-155, 245], [-25, 245], [272, 568], [168, 632], [-180, 318]]
    },
    {
      id: 'APRON_2',
      name: 'APRON 2',
      labelPos: [-75, 765],
      taxilanePts: [[225, 565], [125, 642], [71, 684], [17, 726], [-37, 768], [-91, 810], [-146, 852], [-200, 894], [-254, 936], [-308, 978], [-330, 995]],
      polygon: [[180, 520], [272, 568], [-318, 1045], [-430, 930]]
    },
    {
      id: 'APRON_3',
      name: 'APRON 3',
      labelPos: [565, 362],
      taxilanePts: [[320, 330], [390, 330], [460, 330], [530, 330], [600, 330], [670, 330], [740, 330], [810, 330]],
      polygon: [[280, 298], [852, 298], [852, 432], [280, 432]]
    },
    {
      id: 'APRON_5',
      name: 'APRON 5',
      labelPos: [1120, -535],
      taxilanePts: [[1245, -440], [1220, -490], [1100, -490], [980, -490], [940, -490]],
      polygon: [[860, -565], [1310, -565], [1310, -475], [860, -475]]
    }
  ];

  // Passenger Boarding Jetbridges (Apron 4: 103..120, Apron 1 & Apron 2 cleanly aligned!)
  const JETBRIDGES = [
    { x1: -1676, y1: 444, x2: -1676, y2: 414 },
    { x1: -1604, y1: 444, x2: -1604, y2: 414 },
    { x1: -1532, y1: 444, x2: -1532, y2: 414 },
    { x1: -1460, y1: 444, x2: -1460, y2: 414 },
    { x1: -1388, y1: 444, x2: -1388, y2: 414 },
    { x1: -1316, y1: 444, x2: -1316, y2: 414 },
    { x1: -1244, y1: 444, x2: -1244, y2: 414 },
    { x1: -1172, y1: 444, x2: -1172, y2: 414 },
    { x1: -1115, y1: 452, x2: -1106, y2: 425 },
    { x1: -1056, y1: 472, x2: -1045, y2: 446 },
    { x1: -998,  y1: 498, x2: -986,  y2: 474 },
    { x1: -942,  y1: 528, x2: -928,  y2: 506 },
    { x1: -886,  y1: 564, x2: -872,  y2: 542 },
    { x1: -834,  y1: 602, x2: -818,  y2: 580 },
    { x1: -784,  y1: 642, x2: -768,  y2: 620 },
    { x1: -738,  y1: 682, x2: -722,  y2: 660 },
    { x1: -694,  y1: 720, x2: -678,  y2: 698 },
    { x1: -654,  y1: 754, x2: -638,  y2: 734 },
    // Apron 1 Jetbridges
    { x1: -128, y1: 318, x2: -102, y2: 298 },
    { x1: -94,  y1: 358, x2: -68,  y2: 338 },
    { x1: -59,  y1: 398, x2: -33,  y2: 378 },
    { x1: -24,  y1: 438, x2: 2,    y2: 418 },
    { x1: 10,   y1: 478, x2: 36,   y2: 458 },
    { x1: 45,   y1: 518, x2: 71,   y2: 498 },
    // Apron 2 Jetbridges
    { x1: 12,   y1: 604, x2: 28,   y2: 626 },
    { x1: -42,  y1: 646, x2: -26,  y2: 668 },
    { x1: -96,  y1: 688, x2: -80,  y2: 710 },
    { x1: -150, y1: 730, x2: -134, y2: 752 },
    { x1: -204, y1: 772, x2: -188, y2: 794 },
    { x1: -258, y1: 814, x2: -242, y2: 836 }
  ];

  // Tall Apron Floodlight Masts (24m poles illuminating all 5 Aprons)
  const FLOODLIGHTS = [
    [-1820, 435], [-1600, 435], [-1380, 435], [-1150, 440], [-950, 505], [-765, 625],
    [-750, 260], [-565, 415], [-405, 575],
    [-115, 345], [25, 495], [-95, 715], [-265, 865],
    [300, 428], [480, 428], [660, 428], [835, 428],
    [940, -562], [1120, -562], [1280, -562]
  ];

  // Apron Service Roads running directly underneath the elevated passenger jetbridges (matching 1000248838.jpg!)
  const SERVICE_ROADS = [
    {
      id: 'SVC_AP4_JETWAY',
      name: 'APRON 4 KÖRÜK ALTI SERVİS YOLU',
      width: 9.5,
      points: [
        [-1740, 430], [-1604, 430], [-1460, 430], [-1316, 430], [-1168, 430],
        [-1110, 440], [-1050, 460], [-992, 487], [-935, 518], [-879, 554],
        [-826, 592], [-776, 632], [-730, 672], [-686, 710], [-642, 748]
      ]
    },
    {
      id: 'SVC_AP1_2_JETWAY',
      name: 'APRON 1-2 KÖRÜK ALTI SERVİS YOLU',
      width: 9.0,
      points: [
        [-152, 294], [-115, 308], [-81, 348], [-46, 388], [-11, 428],
        [23, 468], [58, 508], [68, 545], [52, 586], [20, 615],
        [-34, 657], [-88, 699], [-142, 741], [-196, 783], [-250, 825], [-292, 858]
      ]
    }
  ];

  const BUILDINGS = [
    {
      id: 'TERM_DOM_INT',
      name: 'TERMINAL',
      height: 15,
      color: '#162c3f',
      polygon: [
        [-1700, 444], [-1160, 444], [-975, 495], [-810, 595], [-645, 745],
        [-725, 815], [-895, 665], [-1045, 565], [-1195, 515], [-1700, 515]
      ]
    },
    {
      id: 'TERM_CENTRAL',
      name: 'VIP / OPS',
      height: 11,
      color: '#15293b',
      polygon: [
        [-470, 385], [-240, 385], [-130, 505], [-330, 685], [-410, 610],
        [-275, 495], [-345, 435], [-470, 435]
      ]
    },
    {
      id: 'BLDG_AP3',
      name: 'TEKNIK / KARGO',
      height: 14,
      color: '#15293b',
      polygon: [[290, 436], [842, 436], [842, 480], [290, 480]]
    },
    {
      id: 'BLDG_AP5_A',
      name: 'HANGAR 5A',
      height: 13,
      color: '#15293b',
      polygon: [[870, -615], [1060, -615], [1060, -570], [870, -570]]
    },
    {
      id: 'BLDG_AP5_B',
      name: 'HANGAR 5B',
      height: 13,
      color: '#15293b',
      polygon: [[1090, -615], [1295, -615], [1295, -570], [1090, -570]]
    }
  ];

  const D_5NM = 5 * NM_TO_M;
  const D_10NM = 10 * NM_TO_M;

  // Pattern dikdörtgeni: 03R/21L eksenine (0,0) göre ortalı; köşeleri 2 NM çemberine değer.
  const PAT_Y = 1460;
  const PAT_X = Math.round(Math.sqrt((2 * NM_TO_M) ** 2 - PAT_Y ** 2)); // ≈3404

  const PATTERN_LINES = [
    {
      id: 'NORTH_PATTERN',
      name: 'NORTH TRAFFIC PATTERN',
      points: [[-PAT_X, 0], [-PAT_X, -PAT_Y], [PAT_X, -PAT_Y], [PAT_X, 0]]
    },
    {
      id: 'SOUTH_PATTERN',
      name: 'SOUTH TRAFFIC PATTERN',
      points: [[-PAT_X, 0], [-PAT_X, PAT_Y], [PAT_X, PAT_Y], [PAT_X, 0]]
    },
    { id: 'RWY_03R_EXT', dashed: true, points: [[-PAT_X, 0], [-1875, 0]] },
    { id: 'RWY_21L_EXT', dashed: true, points: [[1875, 0], [PAT_X, 0]] },
    { id: 'RWY_03L_21R_EXT', dashed: true, points: [[-PAT_X, -210], [-1875, -210]] },
    { id: 'RWY_21R_EXT', dashed: true, points: [[1875, -210], [PAT_X, -210]] },
    { id: 'AX_03L_10NM', dashed: true, longRange: true, points: [[-D_10NM - 1875, -210], [-PAT_X, -210]] },
    { id: 'AX_03R_10NM', dashed: true, longRange: true, points: [[-D_10NM - 1875, 0], [-PAT_X, 0]] },
    { id: 'AX_21R_10NM', dashed: true, longRange: true, points: [[PAT_X, -210], [D_10NM + 1875, -210]] },
    { id: 'AX_21L_10NM', dashed: true, longRange: true, points: [[PAT_X, 0], [D_10NM + 1875, 0]] },
    { id: 'AX_TOP_10NM', dashed: true, longRange: true, points: [[0, -D_10NM], [0, -PAT_Y]] },
    { id: 'AX_BOT_10NM', dashed: true, longRange: true, points: [[0, PAT_Y], [0, D_10NM]] }
  ];

  const WAYPOINTS = [];

  function addGround(id, label, x, y, category = 'taxi', extra = null) {
    WAYPOINTS.push({ id, label, x, y, z: 0, altFt: 0, type: 'ground', category, ...(extra || {}) });
  }

  function addAir(id, label, x, y, altFt, category = 'pattern') {
    WAYPOINTS.push({
      id,
      label,
      x,
      y,
      z: Math.round(altFt * FT_TO_M * 10) / 10,
      altFt,
      type: 'air',
      category
    });
  }

  // --- GROUND WAYPOINTS ---
  addGround('R03R_THR', '03R THR', -1800, 0, 'runway');
  addGround('R03R_TDZ', '03R TDZ', -1500, 0, 'runway');
  addGround('R03R_E', '03R-E', -1180, 0, 'runway');
  addGround('R03R_D1', '03R-D1', -890, 0, 'runway');
  addGround('R03R_D', '03R-D', -760, 0, 'runway');
  addGround('R03R_V', '03R-V', -460, 0, 'runway');
  addGround('R03R_C', '03R-C/C1', -230, 0, 'runway');
  addGround('R03R_MID', '03R MID', 350, 0, 'runway');
  addGround('R03R_B', '03R-B/B1', 940, 0, 'runway');
  addGround('R03R_F', '03R-F', 1360, 0, 'runway');
  addGround('R21L_TDZ', '21L TDZ', 1560, 0, 'runway');
  addGround('R21L_THR', '21L THR', 1800, 0, 'runway');

  addGround('R03L_THR', '03L THR', -1800, -210, 'runway');
  addGround('R03L_TDZ', '03L TDZ', -1500, -210, 'runway');
  addGround('R03L_E', '03L-E', -1180, -210, 'runway');
  addGround('R03L_D', '03L-D', -450, -210, 'runway');
  addGround('R03L_C', '03L-C', 120, -210, 'runway');
  addGround('R03L_B', '03L-B', 520, -210, 'runway');
  addGround('R03L_F', '03L-F', 980, -210, 'runway');
  addGround('R21R_TDZ', '21R TDZ', 1500, -210, 'runway');
  addGround('R21R_THR', '21R THR', 1800, -210, 'runway');

  addGround('TWY_A2_N', 'A2', -1800, -105, 'taxi');
  addGround('TWY_E_MID', 'E', -1180, -105, 'taxi');
  addGround('TWY_D_MID', 'D', -605, -105, 'taxi');
  addGround('TWY_C_MID', 'C', -55, -105, 'taxi');
  addGround('TWY_B_MID', 'B', 730, -105, 'taxi');
  addGround('TWY_F_MID', 'F', 1170, -105, 'taxi');
  addGround('TWY_A1_N', 'A1', 1800, -105, 'taxi');

  addGround('TWY_A2_S', 'A2-S', -1800, 105, 'taxi');
  addGround('TWY_E1', 'E1', -1180, 105, 'taxi');
  addGround('TWY_D1', 'D1', -890, 105, 'taxi');
  addGround('TWY_V1', 'V-N', -460, 75, 'taxi');
  addGround('TWY_V2', 'V-S', -460, 145, 'taxi');
  addGround('TWY_C1', 'C1', -155, 105, 'taxi');
  addGround('TWY_B1_N', 'B1-N', 1002, 62, 'taxi');
  addGround('TWY_B1', 'B1', 1011, 118, 'taxi');
  addGround('TWY_B1_S', 'B1-S', 965, 176, 'taxi');
  addGround('TWY_A1_S2', 'A1-M', 1800, 52, 'taxi');
  addGround('TWY_A1_S', 'A1-S', 1800, 98, 'taxi');

  addGround('A_A2', 'A-A2', -1800, 210, 'taxi');
  addGround('A_W1', 'A-W1', -1490, 210, 'taxi');
  addGround('A_E1', 'A-E1', -1180, 210, 'taxi');
  addGround('A_D1', 'A-D1', -890, 210, 'taxi');
  addGround('A_W2', 'A-W2', -675, 210, 'taxi');
  addGround('A_V', 'A-V', -460, 210, 'taxi');
  addGround('FM_BASE', 'FOLLOW ME', 430, 105, 'taxi');
  addGround('A_C1', 'A-C1', -80, 210, 'taxi');
  addGround('A_K2', 'A-AR', 320, 210, 'taxi');
  addGround('A_MID', 'A-MID', 460, 210, 'taxi');
  addGround('A_K1', 'A-AA', 600, 210, 'taxi');
  addGround('A_B1', 'A-B1', 880, 210, 'taxi');
  addGround('A_E_1', 'A-E1', 1260, 210, 'taxi');
  addGround('A_E_2', 'A-E2', 1640, 210, 'taxi');
  addGround('A_E_3', 'A-E3', 1726, 200, 'taxi');
  addGround('A_CRV', 'A-A1', 1776, 160, 'taxi');

  addGround('A3_ENT', 'A3', -1800, 325, 'apron');
  addGround('E2_ENT', 'E2', -1180, 325, 'apron');
  addGround('D2_ENT', 'D2', -890, 330, 'apron');

  // Helper to register an accurate Park Stand + its matching Pushback point on the taxilane!
  function addStandAndPushback(numLabel, sx, sy, pbx, pby, apronId) {
    const cleanKey = String(numLabel).toUpperCase();
    addGround(`S${cleanKey}`, `STAND ${cleanKey}`, Math.round(sx), Math.round(sy), 'stand', {
      standNum: cleanKey,
      apronId,
      leadX: Math.round(pbx),
      leadY: Math.round(pby),
      pbId: `PB${cleanKey}`
    });
    addGround(`PB${cleanKey}`, `PB ${cleanKey}`, Math.round(pbx), Math.round(pby), 'pushback', {
      standId: `S${cleanKey}`,
      standNum: cleanKey,
      apronId
    });
    YELLOW_TAXI_ARCS.push([[Math.round(pbx), Math.round(pby)], [Math.round(sx), Math.round(sy)]]);
  }

  // --- APRON 4: STANDS 101–120 (South/West Terminal Curve) + PUSHBACK POINTS PB101–PB120 ---
  // Straight section: 101..110
  for (let i = 0; i < 10; i++) {
    const num = 101 + i;
    const x = -1820 + i * 72;
    addStandAndPushback(num, x, 400, x, 325, 'APRON_4');
  }
  // Curved SE section: 111..120 (follows terminal arc smoothly toward SE corner)
  const ap4CurveStands = [
    [111, -1104, 412, -1086, 338],
    [112, -1042, 434, -1018, 362],
    [113, -982,  462, -952,  392],
    [114, -924,  495, -888,  426],
    [115, -868,  532, -828,  464],
    [116, -814,  570, -772,  504],
    [117, -764,  610, -718,  544],
    [118, -718,  650, -668,  584],
    [119, -674,  688, -622,  624],
    [120, -634,  724, -578,  660]
  ];
  ap4CurveStands.forEach(([num, sx, sy, pbx, pby]) => addStandAndPushback(num, sx, sy, pbx, pby, 'APRON_4'));

  // --- APRON 4 NE WING: STANDS 201–207 + SECOND PARALLEL TAXILANE FROM D2-2 -> D2-3 (matching image_d283d2.png!) ---
  const ap4NeTaxilanePts = [[-890, 330], [-890, 355], [-855, 376]];
  for (let i = 0; i < 7; i++) {
    const num = 201 + i;
    const t = i / 6;
    // Stands 201..207 spaced ~70m apart along NE edge
    const sx = -755 + t * 310;
    const sy = 295 + t * 280;
    // Pushback points sit directly on the new 2nd parallel taxilane (84m SW perpendicular)
    const pbx = Math.round(sx - 84 * 0.670);
    const pby = Math.round(sy + 84 * 0.742);
    ap4NeTaxilanePts.push([pbx, pby]);
    addStandAndPushback(num, sx, sy, pbx, pby, 'APRON_4');
  }
  // Draw the yellow 2nd parallel taxilane for 201–207 AND the D2-2 -> PB113 branch!
  YELLOW_TAXI_ARCS.push(ap4NeTaxilanePts);
  YELLOW_TAXI_ARCS.push([[-890, 355], [-922, 376], [-952, 392]]);

  // Apron 4 D2/E2 intermediate connector nodes
  addGround('AP4_D2_1', 'D2-1', -890, 270, 'apron');
  addGround('AP4_D2_2', 'D2-2', -890, 355, 'apron');
  addGround('AP4_D2_3', 'D2-3', -855, 376, 'apron');
  addGround('AP4_E2_1', 'E2-1', -1180, 270, 'apron');

  // --- APRON 1: STANDS 1A, 1, 2, 3, 4, 5, 6 + PUSHBACK POINTS (Expanded, Zero Overlap!) ---
  const ap1Labels = ['1A', '1', '2', '3', '4', '5', '6'];
  const ap1Dx = 225 - (-80);
  const ap1Dy = 565 - 210;
  const ap1Len = Math.hypot(ap1Dx, ap1Dy);
  const ap1SwX = -ap1Dy / ap1Len;
  const ap1SwY = ap1Dx / ap1Len;
  ap1Labels.forEach((lbl, idx) => {
    const t = 0.11 + (idx / (ap1Labels.length - 1)) * 0.68;
    const pbx = -80 + ap1Dx * t;
    const pby = 210 + ap1Dy * t;
    const sx = pbx + ap1SwX * 60;
    const sy = pby + ap1SwY * 60;
    addStandAndPushback(lbl, sx, sy, pbx, pby, 'APRON_1');
  });
  addGround('AP1_CRN', 'AP1/2', 225, 565, 'apron');

  // --- APRON 2: STANDS 7..14 & 345 + PUSHBACK POINTS (Expanded, >70m clearance from STAND 6!) ---
  const ap2Labels = ['7', '8', '9', '10', '11', '12', '13', '14', '345'];
  const ap2Dx = -330 - 225;
  const ap2Dy = 995 - 565;
  const ap2Len = Math.hypot(ap2Dx, ap2Dy);
  const ap2NwX = -ap2Dy / ap2Len;
  const ap2NwY = ap2Dx / ap2Len;
  ap2Labels.forEach((lbl, idx) => {
    const t = 0.18 + (idx / (ap2Labels.length - 1)) * 0.78;
    const pbx = 225 + ap2Dx * t;
    const pby = 565 + ap2Dy * t;
    const sx = pbx + ap2NwX * 60;
    const sy = pby + ap2NwY * 60;
    addStandAndPushback(lbl, sx, sy, pbx, pby, 'APRON_2');
  });

  // --- APRON 3: STANDS 22..15 + PUSHBACK POINTS (Shifted East x=320..810, Zero Overlap with Apron 1/2!) ---
  addGround('K2_MID', 'AB', 320, 270, 'apron');
  addGround('B2_MID', 'AC', 195, 318, 'apron');
  addGround('K1_MID', 'AA', 600, 270, 'apron');
  addGround('B2R_MID', 'B2', 845, 270, 'apron');
  const ap3Labels = ['22', '21', '20', '19', '18', '17', '16', '15'];
  ap3Labels.forEach((lbl, idx) => {
    const x = 320 + idx * 70;
    addStandAndPushback(lbl, x, 398, x, 330, 'APRON_3');
  });

  addGround('N5_1', 'G1', 1800, -320, 'taxi');
  addGround('N5_1B', 'G1B', 1768, -385, 'taxi');
  addGround('N5_2', 'G2', 1705, -404, 'taxi');
  addGround('N5_2B', 'G2B', 1600, -408, 'taxi');
  addGround('N5_3', 'G3', 1480, -411, 'taxi');
  addGround('N5_3B', 'G3B', 1310, -415, 'taxi');
  addGround('N5_4', 'G4', 1242, -444, 'apron');
  [
    ['289', 940, -520],
    ['285', 1033, -520],
    ['P5', 1127, -520],
    ['P3', 1220, -520]
  ].forEach(([num, x, y]) => {
    addStandAndPushback(num, x, y, x, -490, 'APRON_5');
  });

  // --- AIR WAYPOINTS (3.0° Glideslope Calibrated so ANY ground landing succeeds physically & smoothly!) ---
  // Short Final (130 FT) & Outer Final (240 FT) -> ~2.8°–4.3° gentle glideslope to ANY runway point!
  addAir('F03R_SHORT', '03R SHORT FINAL', -2320, 0, 130, 'final');
  addAir('F03R_OUTER', '03R FINAL / UPWIND', -PAT_X, 0, 240, 'final');
  addAir('F21L_SHORT', '21L SHORT FINAL', 2320, 0, 130, 'final');
  addAir('F21L_OUTER', '21L FINAL / UPWIND', PAT_X, 0, 240, 'final');

  addAir('F03L_SHORT', '03L SHORT FINAL', -2320, -210, 130, 'final');
  addAir('F03L_OUTER', '03L FINAL / UPWIND', -PAT_X, -210, 240, 'final');
  addAir('F21R_SHORT', '21R SHORT FINAL', 2320, -210, 130, 'final');
  addAir('F21R_OUTER', '21R FINAL / UPWIND', PAT_X, -210, 240, 'final');

  // Base / Crosswind Legs (420 FT)
  addAir('NP_W_MID', 'N-WEST BASE', -PAT_X, -792, 420, 'pattern');
  addAir('NP_E_MID', 'N-EAST BASE', PAT_X, -792, 420, 'pattern');
  addAir('NP_E_MID1', 'N-EAST BASE S', PAT_X, -643, 390, 'pattern');
  addAir('NP_E_MID2', 'N-EAST BASE N', PAT_X, -1064, 510, 'pattern');

  addAir('SP_W_MID', 'S-WEST BASE', -PAT_X, 730, 420, 'pattern');
  addAir('SP_E_MID', 'S-EAST BASE', PAT_X, 730, 420, 'pattern');
  addAir('SP_E_MID1', 'S-EAST BASE N', PAT_X, 520, 390, 'pattern');
  addAir('SP_E_MID2', 'S-EAST BASE S', PAT_X, 990, 510, 'pattern');

  // Downwind Legs (650 FT AGL — natural visual circuit altitude, never overly high!)
  const downwindXs = [-PAT_X, -2426, -1461, -557, 0, 557, 1461, 2426, PAT_X];
  downwindXs.forEach((x, idx) => {
    addAir(`NDW_${idx + 1}`, `BATI-DW ${idx + 1}`, x, -PAT_Y, PATTERN_ALT_FT, 'pattern');
  });
  downwindXs.forEach((x, idx) => {
    addAir(`SDW_${idx + 1}`, `DOĞU-DW ${idx + 1}`, x, PAT_Y, PATTERN_ALT_FT, 'pattern');
  });

  // 2.5 NM Straight-In Runway Fixes (520 FT)
  addAir('IFR_03L_3NM', '03L 2.5 NM', -4630, -210, 520, 'ifr');
  addAir('IFR_03R_3NM', '03R 2.5 NM', -4630, 0, 520, 'ifr');
  addAir('IFR_21R_3NM', '21R 2.5 NM', 4630, -210, 520, 'ifr');
  addAir('IFR_21L_3NM', '21L 2.5 NM', 4630, 0, 520, 'ifr');

  // 5 NM noktaları, (0,-105) merkezli 5 NM çemberinin tam üzerine oturur
  const RING5_X = (y) => Math.round(Math.sqrt(D_5NM ** 2 - (y + 105) ** 2));
  // 5 NM (1350 FT) & 10 NM (2600 FT) Laser-Straight Approaches
  addAir('W_03R_5NM', '03R 5 NM (GB)', -RING5_X(0), 0, 1350, 'outer_nm');
  addAir('W_03R_10NM', '03R 10 NM (GB)', -1875 - D_10NM, 0, 2600, 'outer_nm');
  addAir('W_03L_5NM', '03L 5 NM (GB)', -RING5_X(-210), -210, 1350, 'outer_nm');
  addAir('W_03L_10NM', '03L 10 NM (GB)', -1875 - D_10NM, -210, 2600, 'outer_nm');

  addAir('E_21L_5NM', '21L 5 NM (KUZEY)', RING5_X(0), 0, 1350, 'outer_nm');
  addAir('E_21L_10NM', '21L 10 NM (KUZEY)', 1875 + D_10NM, 0, 2600, 'outer_nm');
  addAir('E_21R_5NM', '21R 5 NM (KUZEY)', RING5_X(-210), -210, 1350, 'outer_nm');
  addAir('E_21R_10NM', '21R 10 NM (KUZEY)', 1875 + D_10NM, -210, 2600, 'outer_nm');

  addAir('N_5NM', 'BATI 5 NM', 0, -D_5NM, 1350, 'outer_nm');
  addAir('N_10NM', 'BATI 10 NM', 0, -D_10NM, 2600, 'outer_nm');

  addAir('S_5NM', 'DOĞU 5 NM', 0, D_5NM, 1350, 'outer_nm');
  addAir('S_10NM', 'DOĞU 10 NM', 0, D_10NM, 2600, 'outer_nm');


  // ============================================================================
  // HOLDING-POINT RUNWAY ENTRY HEADINGS + 2 EQUAL-INTERVAL INTERMEDIATE NODES
  // BETWEEN EVERY CONSECUTIVE POINT ON RUNWAYS, TAXIWAYS, APRON LANES & AIR LEGS
  // ============================================================================
  const _TMP_WP = {};
  WAYPOINTS.forEach((w) => { _TMP_WP[w.id] = w; });

  function setEntryHeading(id, rad, towardRwy) {
    const w = _TMP_WP[id];
    if (w) {
      w.entryHeadingRad = rad;
      w.isHoldEntry = true;
      if (towardRwy) w.entryRunwaySide = towardRwy;
    }
  }

  // Exact runway-entry headings on all existing holding/connector waypoints:
  // South connectors entering 03R/21L (y=0) from Taxiway A (y=210) -> North (-PI/2) or connector angle
  setEntryHeading('A_A2', -Math.PI / 2, '03R');
  setEntryHeading('TWY_A2_S', -Math.PI / 2, '03R');
  setEntryHeading('TWY_E1', -Math.PI / 2, '03R');
  setEntryHeading('TWY_D1', -Math.PI / 2, '03R');
  setEntryHeading('TWY_V1', -Math.PI / 2, '03R');
  setEntryHeading('TWY_V2', -Math.PI / 2, '03R');
  setEntryHeading('TWY_C1', Math.atan2(0 - 210, -230 - (-80)), '03R');
  setEntryHeading('TWY_B1_S', Math.atan2(118 - 176, 1011 - 965), '03R');
  setEntryHeading('TWY_B1', Math.atan2(62 - 118, 1002 - 1011), '03R');
  setEntryHeading('TWY_B1_N', Math.atan2(0 - 62, 940 - 1002), '03R');
  setEntryHeading('A_CRV', Math.atan2(98 - 160, 1800 - 1776), '21L');
  setEntryHeading('TWY_A1_S', -Math.PI / 2, '21L');
  setEntryHeading('TWY_A1_S2', -Math.PI / 2, '21L');

  // Inter-runway connectors between 03R/21L (y=0) and 03L/21R (y=-210) -> entering 03L/21R (North)
  setEntryHeading('TWY_A2_N', -Math.PI / 2, '03L');
  setEntryHeading('TWY_E_MID', -Math.PI / 2, '03L');
  setEntryHeading('TWY_D_MID', Math.atan2(-210 - 0, -450 - (-760)), '03L');
  setEntryHeading('TWY_C_MID', Math.atan2(-210 - 0, 120 - (-230)), '03L');
  setEntryHeading('TWY_B_MID', Math.atan2(-210 - 0, 520 - 940), '21R');
  setEntryHeading('TWY_F_MID', Math.atan2(-210 - 0, 980 - 1360), '21R');
  setEntryHeading('TWY_A1_N', -Math.PI / 2, '21R');

  // North Apron 5 connector N5 -> entering 21R (y=-210) heading South (+PI/2)
  setEntryHeading('N5_1', Math.PI / 2, '21R');

  // Yer zincirleri: taksi rotası hesaplayıcısı (taxi-route.js) bağlantı grafiğini buradan kurar.
  const GROUND_CHAINS = [];

  function addSubNodesAlongChain(idList, categoryOverride, isHoldConnector, rwySide) {
    if (_TMP_WP[idList[0]] && _TMP_WP[idList[0]].type !== 'air') GROUND_CHAINS.push(idList.slice());
    for (let i = 0; i < idList.length - 1; i++) {
      const a = _TMP_WP[idList[i]];
      const b = _TMP_WP[idList[i + 1]];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 18) continue;
      const segAng = Math.atan2(dy, dx);
      const isAirSeg = a.type === 'air' && b.type === 'air';

      for (let k = 1; k <= 2; k++) {
        const frac = k / 3;
        const nx = Math.round((a.x + dx * frac) * 10) / 10;
        const ny = Math.round((a.y + dy * frac) * 10) / 10;
        const subId = `${a.id}__${b.id}_${k}`;
        if (_TMP_WP[subId]) continue;

        if (isAirSeg) {
          const altFt = Math.round(a.altFt + (b.altFt - a.altFt) * frac);
          const wp = {
            id: subId,
            label: `${a.label}·${k}`,
            x: nx,
            y: ny,
            z: Math.round(altFt * FT_TO_M * 10) / 10,
            altFt,
            type: 'air',
            category: categoryOverride || a.category || 'pattern',
            isSubNode: true,
            segHeadingRad: segAng
          };
          WAYPOINTS.push(wp);
          _TMP_WP[subId] = wp;
        } else {
          const wp = {
            id: subId,
            label: `${a.label}·${k}`,
            x: nx,
            y: ny,
            z: 0,
            altFt: 0,
            type: 'ground',
            category: categoryOverride || a.category || 'taxi',
            isSubNode: true,
            segHeadingRad: segAng
          };
          if (isHoldConnector) {
            wp.entryHeadingRad = segAng;
            wp.isHoldEntry = true;
            if (rwySide) wp.entryRunwaySide = rwySide;
          }
          WAYPOINTS.push(wp);
          _TMP_WP[subId] = wp;
        }
      }
    }
  }

  // 1. Both Parallel Runways (2 equal-interval points between every consecutive runway node)
  addSubNodesAlongChain(['R03R_THR', 'R03R_TDZ', 'R03R_E', 'R03R_D1', 'R03R_D', 'R03R_V', 'R03R_C', 'R03R_MID', 'R03R_B', 'R03R_F', 'R21L_TDZ', 'R21L_THR'], 'runway', false);
  addSubNodesAlongChain(['R03L_THR', 'R03L_TDZ', 'R03L_E', 'R03L_D', 'R03L_C', 'R03L_B', 'R03L_F', 'R21R_TDZ', 'R21R_THR'], 'runway', false);

  // 2. Main Parallel Taxiway A (full length up to A1 curve)
  addSubNodesAlongChain(['A_A2', 'A_W1', 'A_E1', 'A_D1', 'A_W2', 'A_V', 'A_C1', 'A_K2', 'A_MID', 'A_K1', 'A_B1', 'A_E_1', 'A_E_2', 'A_E_3', 'A_CRV'], 'taxi', false);

  // 3. All Runway Connector Taxiways (oriented toward runway entry!)
  addSubNodesAlongChain(['A_A2', 'TWY_A2_S', 'R03R_THR'], 'taxi', true, '03R');
  addSubNodesAlongChain(['R03R_THR', 'TWY_A2_N', 'R03L_THR'], 'taxi', true, '03L');
  addSubNodesAlongChain(['A3_ENT', 'A_A2'], 'taxi', false);

  addSubNodesAlongChain(['A_E1', 'TWY_E1', 'R03R_E'], 'taxi', true, '03R');
  addSubNodesAlongChain(['R03R_E', 'TWY_E_MID', 'R03L_E'], 'taxi', true, '03L');
  addSubNodesAlongChain(['E2_ENT', 'A_E1'], 'taxi', false);

  addSubNodesAlongChain(['A_D1', 'TWY_D1', 'R03R_D1'], 'taxi', true, '03R');
  addSubNodesAlongChain(['D2_ENT', 'A_D1'], 'taxi', false);
  addSubNodesAlongChain(['R03R_D', 'TWY_D_MID', 'R03L_D'], 'taxi', true, '03L');

  addSubNodesAlongChain(['A_V', 'TWY_V2', 'TWY_V1', 'R03R_V'], 'taxi', true, '03R');

  addSubNodesAlongChain(['A_C1', 'TWY_C1', 'R03R_C'], 'taxi', true, '03R');
  addSubNodesAlongChain(['R03R_C', 'TWY_C_MID', 'R03L_C'], 'taxi', true, '03L');

  addSubNodesAlongChain(['A_B1', 'TWY_B1_S', 'TWY_B1', 'TWY_B1_N', 'R03R_B'], 'taxi', true, '03R');
  addSubNodesAlongChain(['R03R_B', 'TWY_B_MID', 'R03L_B'], 'taxi', true, '21R');

  addSubNodesAlongChain(['R03R_F', 'TWY_F_MID', 'R03L_F'], 'taxi', true, '21R');

  addSubNodesAlongChain(['A_CRV', 'TWY_A1_S', 'TWY_A1_S2', 'R21L_THR'], 'taxi', true, '21L');
  addSubNodesAlongChain(['R21L_THR', 'TWY_A1_N', 'R21R_THR'], 'taxi', true, '21R');

  addSubNodesAlongChain(['N5_4', 'N5_3B', 'N5_3', 'N5_2B', 'N5_2', 'N5_1B', 'N5_1'], 'taxi', false);
  addSubNodesAlongChain(['N5_1', 'R21R_THR'], 'taxi', true, '21R');

  // 4. Apron Connector Sub-Nodes (Stands already have exact 1-to-1 Pushback points!)
  addSubNodesAlongChain(['A_K2', 'K2_MID', 'PB22'], 'apron', false);
  addSubNodesAlongChain(['K2_MID', 'B2_MID', 'PB2'], 'apron', false);
  // AC taksiyolu ekseni üzerine taşındı (kullanıcı isteği)
  if (_TMP_WP['B2_MID__PB2_1']) { _TMP_WP['B2_MID__PB2_1'].x = 126; _TMP_WP['B2_MID__PB2_1'].y = 344.4; }
  addSubNodesAlongChain(['A_K1', 'K1_MID', 'PB18'], 'apron', false);
  addSubNodesAlongChain(['A_B1', 'B2R_MID', 'PB15'], 'apron', false);

  // 5. Air Final / Approach & Downwind Separation Points (2 equal-interval points per leg!)
  addSubNodesAlongChain(['W_03R_10NM', 'W_03R_5NM', 'IFR_03R_3NM', 'F03R_OUTER', 'F03R_SHORT'], 'ifr', false);
  addSubNodesAlongChain(['W_03L_10NM', 'W_03L_5NM', 'IFR_03L_3NM', 'F03L_OUTER', 'F03L_SHORT'], 'ifr', false);
  addSubNodesAlongChain(['E_21L_10NM', 'E_21L_5NM', 'IFR_21L_3NM', 'F21L_OUTER', 'F21L_SHORT'], 'ifr', false);
  addSubNodesAlongChain(['E_21R_10NM', 'E_21R_5NM', 'IFR_21R_3NM', 'F21R_OUTER', 'F21R_SHORT'], 'ifr', false);
  addSubNodesAlongChain(['N_10NM', 'N_5NM', 'NDW_5'], 'outer_nm', false);
  addSubNodesAlongChain(['S_10NM', 'S_5NM', 'SDW_5'], 'outer_nm', false);
  // 5 NM ile 10 NM çemberleri arasına 2 nokta: kesikli eksen çizgisi üzerinde, iki çembere ve birbirlerine eşit uzaklıkta (çemberler (0,-105) merkezli)
  [['W_03R', -1, 0], ['W_03L', -1, -210], ['E_21L', 1, 0], ['E_21R', 1, -210]].forEach(([k, s, y]) => {
    for (let i = 1; i <= 2; i++) {
      const wp = _TMP_WP[`${k}_10NM__${k}_5NM_${i}`];
      if (!wp) continue;
      const R = D_10NM - i * (D_10NM - D_5NM) / 3;
      wp.x = s * Math.round(Math.sqrt(R ** 2 - (y + 105) ** 2));
      wp.y = y;
    }
  });
  [['N', -1], ['S', 1]].forEach(([k, s]) => {
    for (let i = 1; i <= 2; i++) {
      const wp = _TMP_WP[`${k}_10NM__${k}_5NM_${i}`];
      if (!wp) continue;
      wp.x = 0;
      wp.y = -105 + s * Math.round(D_10NM - i * (D_10NM - D_5NM) / 3);
    }
  });
  addSubNodesAlongChain(['NDW_1', 'NDW_2', 'NDW_3', 'NDW_4', 'NDW_5', 'NDW_6', 'NDW_7', 'NDW_8', 'NDW_9'], 'pattern', false);
  addSubNodesAlongChain(['SDW_1', 'SDW_2', 'SDW_3', 'SDW_4', 'SDW_5', 'SDW_6', 'SDW_7', 'SDW_8', 'SDW_9'], 'pattern', false);

  // Tag every stand with exact nose-in heading & whether it has a passenger jetbridge vs open remote stand
  WAYPOINTS.forEach((wp) => {
    if (wp.category === 'stand') {
      if (wp.apronId === 'APRON_3') {
        wp.standNoseAngleRad = Math.PI / 2;
      } else if (wp.apronId === 'APRON_5') {
        wp.standNoseAngleRad = -Math.PI / 2;
      } else if (typeof wp.leadX === 'number' && typeof wp.leadY === 'number') {
        wp.standNoseAngleRad = Math.atan2(wp.y - wp.leadY, wp.x - wp.leadX);
      } else {
        wp.standNoseAngleRad = Math.PI / 2;
      }
      wp.hasJetbridge = JETBRIDGES.some((jb) => Math.hypot(jb.x2 - wp.x, jb.y2 - wp.y) <= 34);
    }
  });

  const WAYPOINT_MAP = {};
  WAYPOINTS.forEach((wp) => {
    WAYPOINT_MAP[wp.id] = wp;
  });

  function vectorToMagHeading(dx, dy) {
    const degFromPlusX = (Math.atan2(dy, dx) * 180) / Math.PI;
    let mag = (33 + degFromPlusX) % 360;
    if (mag <= 0) mag += 360;
    return mag;
  }

  function magHeadingToVector(magDeg) {
    const rad = ((magDeg - 33) * Math.PI) / 180;
    return { dx: Math.cos(rad), dy: Math.sin(rad) };
  }

  return {
    FT_TO_M,
    M_TO_FT,
    NM_TO_M,
    PATTERN_ALT_FT,
    PATTERN_ALT_M,
    PAT_X,
    PAT_Y,
    AIRCRAFT_TYPES,
    AIRCRAFT_TYPE_MAP,
    AIRLINE_LIVERIES,
    AIRLINE_LIVERY_MAP,
    resolveAircraftLivery,
    ICAO_SECTORS,
    EAST_DEP_LEVELS,
    WEST_DEP_LEVELS,
    isAirportEastOfLTAC,
    pickDepartureLevelForDest,
    pickAutoRouteForWaypoint,
    AIRPORT_COORDS,
    TOWER,
    RUNWAYS,
    NAVAIDS,
    TAXIWAYS,
    TAXIWAY_FILLETS,
    YELLOW_TAXI_ARCS,
    HOLD_SHORT_BARS,
    APRONS,
    JETBRIDGES: [],
    FLOODLIGHTS,
    SERVICE_ROADS,
    BUILDINGS,
    PATTERN_LINES,
    WAYPOINTS,
    WAYPOINT_MAP,
    GROUND_CHAINS,
    vectorToMagHeading,
    magHeadingToVector
  };
});

/* ---------- SİMÜLASYON MOTORU (SIM_ENGINE) ---------- */
/**
 * Isomorphic ATC Simulation, Ground Vehicle & Real-Physics 3D Flight Engine (v6)
 *
 * Key Upgrades in v5:
 *  - Guaranteed Path Capture & Tight-Turn Auto-Slowdown (zero overshoot / stays glued to drawn route)
 *  - Departure Runway Selection (03R / 03L / 21L / 21R) + One-Click LINE UP from holding point
 *  - Ground Taxi Anti-Overlap Separation (taxiing aircraft & vehicles never overlap/stack)
 *  - Automatic Landing / High-Speed Runway Collision -> Instant Stop + Fire & Smoke (Kaza-Kırım)
 */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    const airport = require('./airportData.js');
    module.exports = factory(airport);
  } else {
    root.SIM_ENGINE = factory(root.AIRPORT_DATA);
  }
})(typeof self !== 'undefined' ? self : this, function (AIRPORT) {
  const KT_TO_MPS = 0.514444;
  const FT_TO_M = AIRPORT.FT_TO_M;
  const M_TO_FT = AIRPORT.M_TO_FT;
  const GRAVITY = 9.81;

  const GROUND_UNIT_TYPES = ['FOLLOW_ME', 'FIRE_TRUCK', 'AMBULANCE', 'PUSHBACK', 'PERSON', 'TRUCK'];

  const DEPARTURE_RUNWAYS = {
    '03R': { id: '03R', rwyY: 0,    thrX: -1800, dirX: 1,  headingRad: 0,       entryXs: [-1800, -1180, -890, -460, -230], upwindWp: 'F21L_OUTER', climbWp: 'IFR_21L_3NM' },
    '03L': { id: '03L', rwyY: -210, thrX: -1800, dirX: 1,  headingRad: 0,       entryXs: [-1800, -1180, -450],             upwindWp: 'F21R_OUTER', climbWp: 'IFR_21R_3NM' },
    '21L': { id: '21L', rwyY: 0,    thrX: 1800,  dirX: -1, headingRad: Math.PI, entryXs: [1800, 1360, 940],                upwindWp: 'F03R_OUTER', climbWp: 'IFR_03R_3NM' },
    '21R': { id: '21R', rwyY: -210, thrX: 1800,  dirX: -1, headingRad: Math.PI, entryXs: [1800, 980, 520],                 upwindWp: 'F03L_OUTER', climbWp: 'IFR_03L_3NM' }
  };

  function deepClone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    try {
      return JSON.parse(JSON.stringify(obj));
    } catch (_e) {
      return obj;
    }
  }

  function isGroundVehicleUnit(unitType) {
    return GROUND_UNIT_TYPES.includes(unitType);
  }

  function isHelicopterType(aircraftType) {
    const meta = AIRPORT.AIRCRAFT_TYPE_MAP[aircraftType];
    return !!(meta && meta.isHeli);
  }

  function isHelicopterUnit(ac) {
    return !!(ac && !isGroundVehicleUnit(ac.unitType) && isHelicopterType(ac.aircraftType));
  }

  function getUnitRadiusM(ac) {
    const ut = ac.unitType || 'AIRCRAFT';
    if (ut === 'PERSON') return 3.0;
    if (ut === 'FOLLOW_ME' || ut === 'AMBULANCE' || ut === 'PUSHBACK') return 6.0;
    if (ut === 'FIRE_TRUCK' || ut === 'TRUCK') return 8.0;
    const t = ac.aircraftType || (ac.rules === 'VFR' ? 'C172' : 'B738');
    if (t === 'C172' || t === 'EC35' || t === 'A109') return 9.0;
    if (t === 'B412') return 11.0;
    if (t === 'BE20' || t === 'BE40') return 12.0;
    if (t === 'GLF4' || t === 'GLF5' || t === 'DH8D') return 17.0;
    if (t === 'A333') return 33.0;
    return 22.0; // B738 / A320
  }

  function getCrashRadiusM(ac) {
    const ut = ac.unitType || 'AIRCRAFT';
    if (ut === 'PERSON') return 3.2;
    if (ut === 'FOLLOW_ME' || ut === 'AMBULANCE' || ut === 'PUSHBACK') return 5.5;
    if (ut === 'FIRE_TRUCK' || ut === 'TRUCK') return 7.0;
    const t = ac.aircraftType || (ac.rules === 'VFR' ? 'C172' : 'B738');
    if (t === 'C172' || t === 'EC35' || t === 'A109') return 7.5;
    if (t === 'B412') return 9.5;
    if (t === 'BE20' || t === 'BE40') return 10.5;
    if (t === 'GLF4' || t === 'GLF5' || t === 'DH8D') return 15.0;
    if (t === 'A333') return 28.0;
    return 19.0; // B738 / A320
  }

  function pointToSegmentClosest(px, py, ax, ay, bx, by) {
    const abx = bx - ax;
    const aby = by - ay;
    const abLenSq = abx * abx + aby * aby;
    if (abLenSq < 0.0001) {
      return { dist: Math.hypot(px - ax, py - ay), cx: ax, cy: ay, t: 0 };
    }
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
    const cx = ax + abx * t;
    const cy = ay + aby * t;
    return { dist: Math.hypot(px - cx, py - cy), cx, cy, t };
  }

  function computeZTime() {
    const now = new Date();
    const zHour = (now.getHours() + 24 - 3) % 24;
    const zMin = now.getMinutes();
    const zSec = now.getSeconds();
    const pad = (n) => String(n).padStart(2, '0');
    return {
      hhmm: `${pad(zHour)}:${pad(zMin)}`,
      hhmmss: `${pad(zHour)}:${pad(zMin)}:${pad(zSec)}`,
      compact: `${pad(zHour)}${pad(zMin)}Z`
    };
  }

  function angleDiff(target, current) {
    let d = target - current;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function parseLevelToMeters(levelStr, fallbackM) {
    if (!levelStr) return fallbackM;
    const s = String(levelStr).trim().toUpperCase();
    const flMatch = s.match(/^FL\s*(\d+)/);
    if (flMatch) {
      return Math.max(80, parseInt(flMatch[1], 10) * 100 * FT_TO_M);
    }
    const numMatch = s.match(/(\d+)/);
    if (numMatch) {
      const val = parseInt(numMatch[1], 10);
      if (val > 0) return val * FT_TO_M;
    }
    return fallbackM;
  }

  // Authentic envelopes per aircraftType with tight route-hugging turn radii & safe maneuver floor speeds
  // Tip bazlı performans çarpanları: accel/decel (kt/sn çarpanı), bank (yatış limiti), roll (yatış hızı)
  const TYPE_PERF = {
    C172: { accel: 0.80, decel: 0.75, bank: 1.00, roll: 1.25 },
    BE20: { accel: 1.05, decel: 0.90, bank: 1.00, roll: 1.05 },
    DH8D: { accel: 0.95, decel: 0.90, bank: 0.95, roll: 0.95 },
    BE40: { accel: 1.30, decel: 1.00, bank: 1.00, roll: 1.10 },
    GLF4: { accel: 1.25, decel: 1.00, bank: 0.98, roll: 1.00 },
    GLF5: { accel: 1.25, decel: 1.00, bank: 0.98, roll: 1.00 },
    B738: { accel: 1.00, decel: 1.00, bank: 0.95, roll: 0.90 },
    A333: { accel: 0.80, decel: 0.90, bank: 0.85, roll: 0.70 }
  };
  function getEnvelope(ac) {
    const env = getEnvelopeBase(ac);
    if (env.isVehicle || env.isHeli) {
      env.accelMul = 1; env.decelMul = 1; env.rollMul = 1;
      return env;
    }
    const type = ac.aircraftType || (ac.rules === 'VFR' ? 'C172' : 'B738');
    const p = TYPE_PERF[type] || TYPE_PERF.B738;
    env.accelMul = p.accel;
    env.decelMul = p.decel;
    env.rollMul = p.roll;
    env.maxBankDeg = Math.round(env.maxBankDeg * p.bank * 10) / 10;
    env.maxManeuverBankDeg = Math.round(env.maxManeuverBankDeg * p.bank * 10) / 10;
    return env;
  }

  function getEnvelopeBase(ac) {
    const ut = ac.unitType || 'AIRCRAFT';
    if (ut === 'PERSON') {
      return {
        isVehicle: true,
        taxiKt: 4,
        turnTaxiKt: 3,
        backtrackKt: 2.5,
        sliderMinKt: 0,
        sliderMaxKt: 14,
        taxiFilletRadiusM: 2.2,
        groundTurnRateRadSec: 1.5
      };
    }
    if (ut === 'PUSHBACK') {
      return {
        isVehicle: true,
        taxiKt: 12,
        turnTaxiKt: 7.5,
        backtrackKt: 5,
        sliderMinKt: 0,
        sliderMaxKt: 28,
        taxiFilletRadiusM: 8.5,
        groundTurnRateRadSec: 0.72
      };
    }
    if (ut === 'TRUCK') {
      return {
        isVehicle: true,
        taxiKt: 22,
        turnTaxiKt: 10,
        backtrackKt: 6,
        sliderMinKt: 0,
        sliderMaxKt: 55,
        taxiFilletRadiusM: 12,
        groundTurnRateRadSec: 0.55
      };
    }
    if (isGroundVehicleUnit(ut)) {
      return {
        isVehicle: true,
        taxiKt: ut === 'FIRE_TRUCK' ? 30 : 26,
        turnTaxiKt: 13,
        backtrackKt: 7.5,
        sliderMinKt: 0,
        sliderMaxKt: 65,
        taxiFilletRadiusM: 9.5,
        groundTurnRateRadSec: 0.80
      };
    }

    const type = ac.aircraftType || (ac.rules === 'VFR' ? 'C172' : 'B738');

    if (isHelicopterType(type)) {
      const isMedium = type === 'B412';
      return {
        isVehicle: false,
        isHeli: true,
        taxiKt: 26,
        hoverTaxiKt: isMedium ? 24 : 28,
        turnTaxiKt: 16,
        backtrackKt: 8,
        rotateKt: 0,
        liftoffKt: 0,
        climbKt: isMedium ? 75 : 85,
        cruiseKt: isMedium ? 115 : 128,
        patternTurnKt: 75,
        approachKt: 55,
        touchdownKt: 0,
        minAirKt: 0,
        minManeuverKt: 12,
        maxClimbMps: isMedium ? 4.8 : 5.5,
        maxDescentMps: 3.8,
        sliderMinKt: 0,
        sliderMaxKt: 165,
        idealTurnRadiusM: 88,
        taxiFilletRadiusM: 14,
        orbitRadiusM: 280,
        maxBankDeg: 20,
        maxManeuverBankDeg: 24,
        turnRateRadSec: 0.35,
        groundTurnRateRadSec: 0.70,
        takeoffRollMaxM: 0
      };
    }

    if (type === 'C172') {
      return {
        isVehicle: false,
        taxiKt: 13,
        turnTaxiKt: 7.2,
        backtrackKt: 4.2,
        rotateKt: 56,
        liftoffKt: 64,
        climbKt: 84,
        cruiseKt: 110,
        patternTurnKt: 86,
        approachKt: 68,
        touchdownKt: 55,
        minAirKt: 45,
        minManeuverKt: 42,
        maxClimbMps: 4.8,
        maxDescentMps: 4.5,
        sliderMinKt: 0,
        sliderMaxKt: 155,
        idealTurnRadiusM: 175,
        taxiFilletRadiusM: 12,
        orbitRadiusM: 350,
        maxBankDeg: 28,
        maxManeuverBankDeg: 36,
        turnRateRadSec: 0.22,
        groundTurnRateRadSec: 0.62,
        takeoffRollMaxM: 310
      };
    }

    if (type === 'BE20') {
      return {
        isVehicle: false,
        taxiKt: 15,
        turnTaxiKt: 8.0,
        backtrackKt: 4.5,
        rotateKt: 94,
        liftoffKt: 102,
        climbKt: 132,
        cruiseKt: 165,
        patternTurnKt: 120,
        approachKt: 106,
        touchdownKt: 92,
        minAirKt: 68,
        minManeuverKt: 58,
        maxClimbMps: 7.5,
        maxDescentMps: 5.5,
        sliderMinKt: 0,
        sliderMaxKt: 240,
        idealTurnRadiusM: 220,
        taxiFilletRadiusM: 14,
        orbitRadiusM: 440,
        maxBankDeg: 28,
        maxManeuverBankDeg: 36,
        turnRateRadSec: 0.18,
        groundTurnRateRadSec: 0.54,
        takeoffRollMaxM: 520
      };
    }

    if (type === 'DH8D') {
      return {
        isVehicle: false,
        taxiKt: 16,
        turnTaxiKt: 8.5,
        backtrackKt: 4.6,
        rotateKt: 112,
        liftoffKt: 120,
        climbKt: 148,
        cruiseKt: 180,
        patternTurnKt: 128,
        approachKt: 120,
        touchdownKt: 108,
        minAirKt: 76,
        minManeuverKt: 64,
        maxClimbMps: 8.0,
        maxDescentMps: 5.8,
        sliderMinKt: 0,
        sliderMaxKt: 260,
        idealTurnRadiusM: 250,
        taxiFilletRadiusM: 17,
        orbitRadiusM: 500,
        maxBankDeg: 28,
        maxManeuverBankDeg: 36,
        turnRateRadSec: 0.16,
        groundTurnRateRadSec: 0.50,
        takeoffRollMaxM: 680
      };
    }

    if (type === 'BE40' || type === 'GLF4' || type === 'GLF5') {
      const isHeavyBiz = type !== 'BE40';
      return {
        isVehicle: false,
        taxiKt: 17,
        turnTaxiKt: 8.6,
        backtrackKt: 4.6,
        rotateKt: isHeavyBiz ? 126 : 114,
        liftoffKt: isHeavyBiz ? 136 : 122,
        climbKt: isHeavyBiz ? 165 : 152,
        cruiseKt: isHeavyBiz ? 195 : 182,
        patternTurnKt: isHeavyBiz ? 132 : 124,
        approachKt: isHeavyBiz ? 132 : 122,
        touchdownKt: isHeavyBiz ? 120 : 110,
        minAirKt: 78,
        minManeuverKt: 65,
        maxClimbMps: 10.5,
        maxDescentMps: 6.2,
        sliderMinKt: 0,
        sliderMaxKt: 280,
        idealTurnRadiusM: 260,
        taxiFilletRadiusM: 16,
        orbitRadiusM: 540,
        maxBankDeg: 28,
        maxManeuverBankDeg: 36,
        turnRateRadSec: 0.16,
        groundTurnRateRadSec: 0.50,
        takeoffRollMaxM: isHeavyBiz ? 780 : 640
      };
    }

    const isWidebody = type === 'A333';
    return {
      isVehicle: false,
      taxiKt: 17,
      turnTaxiKt: isWidebody ? 8.2 : 8.8,
      backtrackKt: 4.5,
      rotateKt: isWidebody ? 142 : 134,
      liftoffKt: isWidebody ? 152 : 144,
      climbKt: 168,
      cruiseKt: isWidebody ? 200 : 190,
      patternTurnKt: 136,
      approachKt: isWidebody ? 142 : 136,
      touchdownKt: isWidebody ? 132 : 126,
      minAirKt: 82,
      minManeuverKt: 68,
      maxClimbMps: 10.0,
      maxDescentMps: 6.2,
      sliderMinKt: 0,
      sliderMaxKt: 290,
      idealTurnRadiusM: isWidebody ? 320 : 280,
      taxiFilletRadiusM: isWidebody ? 23 : 19,
      orbitRadiusM: isWidebody ? 660 : 590,
      maxBankDeg: 28,
      maxManeuverBankDeg: 36,
      turnRateRadSec: 0.15,
      groundTurnRateRadSec: 0.46,
      takeoffRollMaxM: isWidebody ? 1020 : 880
    };
  }

  // ============================================================================
  // DEPARTURE RUNWAY HOLDING-POINT & ONE-CLICK LINE-UP PLANNER
  // ============================================================================
  function getLineupPlan(ac) {
    if (!ac || isGroundVehicleUnit(ac.unitType)) {
      return { ready: false, reason: 'Yer araçları piste line-up yapamaz.' };
    }
    if (ac.crashed) {
      return { ready: false, reason: 'Kaza-kırım geçiren unsur hareket edemez!' };
    }
    if (ac.z > 2.5) {
      return { ready: false, reason: 'Havadaki uçak LINE UP yapamaz!' };
    }

    const rwyId = DEPARTURE_RUNWAYS[ac.departureRunway] ? ac.departureRunway : '03R';
    const rwy = DEPARTURE_RUNWAYS[rwyId];

    // Ignore aircraft still deep inside apron parking stands
    if (ac.y > 265 || ac.y < -445) {
      return {
        ready: false,
        rwyId,
        reason: `${ac.callsign} henüz ${rwyId} pist başı bekleme noktasında değil! Önce pist başına taksi yaptırın.`
      };
    }

    let matchedEntryX = null;
    const is03 = rwy.dirX > 0;
    const nearThrX = is03
      ? (ac.x >= -1930 && ac.x <= -1510)
      : (ac.x >= 1510 && ac.x <= 1930);
    const yRangeOk = rwy.rwyY === 0
      ? (ac.y >= -170 && ac.y <= 260)
      : (ac.y >= -435 && ac.y <= 260);

    if (nearThrX && yRangeOk) {
      matchedEntryX = rwy.thrX;
    } else {
      // Check intersection holding points along the selected departure runway
      let bestDist = Infinity;
      for (const ex of rwy.entryXs) {
        const dx = Math.abs(ac.x - ex);
        const dy = Math.abs(ac.y - rwy.rwyY);
        if (dx <= 165 && dy <= 245) {
          const d = Math.hypot(dx, dy);
          if (d < bestDist) {
            bestDist = d;
            matchedEntryX = ex;
          }
        }
      }
    }

    if (matchedEntryX === null) {
      return {
        ready: false,
        rwyId,
        reason: `${ac.callsign} henüz ${rwyId} pist başı bekleme noktasında değil! Önce ${is03 ? 'A2 / E1' : 'A1 / B1'} bekleme noktasına taksi yaptırın.`
      };
    }

    // Already cleanly lined up on this runway?
    const onCenterline = Math.abs(ac.y - rwy.rwyY) <= 8;
    const alignedHdg = Math.abs(angleDiff(rwy.headingRad, ac.headingRad)) <= 0.14;
    if (onCenterline && alignedHdg && Math.abs(ac.x - matchedEntryX) <= 160) {
      return {
        ready: true,
        alreadyAligned: true,
        rwyId,
        rwy,
        entryX: matchedEntryX,
        waypoints: []
      };
    }

    const waypoints = [];

    // Smooth asphalt approach along curved A -> A1 corner for 21L / 21R
    if (matchedEntryX === 1800 && ac.x < 1768 && ac.y > 135) {
      waypoints.push({ id: 'LU_CRV1', label: 'A-A1', x: 1780, y: 155, z: 0, type: 'ground' });
      waypoints.push({ id: 'LU_CRV2', label: 'A1-S', x: 1800, y: 95, z: 0, type: 'ground' });
    } else if (matchedEntryX === 1800 && ac.y < -310) {
      // Coming from Apron 5 via N5 onto 21R
      if (ac.x < 1765) {
        waypoints.push({ id: 'LU_N1B', label: 'N1B', x: 1775, y: -380, z: 0, type: 'ground' });
      }
      waypoints.push({ id: 'LU_N1', label: 'N1', x: 1800, y: -315, z: 0, type: 'ground' });
    }

    // Crossing inner runway 03R/21L cleanly when heading to outer parallel runway 03L/21R
    if (rwy.rwyY === -210 && ac.y > 25) {
      if (Math.abs(ac.x - matchedEntryX) > 25 && ac.y > 160) {
        waypoints.push({ id: 'LU_A_CORNER', label: 'TWY-A', x: matchedEntryX, y: 210, z: 0, type: 'ground' });
      }
      waypoints.push({ id: 'LU_CROSS_03R', label: 'PİST GEÇİŞ', x: matchedEntryX, y: 0, z: 0, type: 'ground' });
      waypoints.push({ id: 'LU_MID', label: 'ARA TAKSİ', x: matchedEntryX, y: -105, z: 0, type: 'ground' });
    } else if (rwy.rwyY === 0 && Math.abs(ac.x - matchedEntryX) > 35 && Math.abs(ac.y - 210) <= 45) {
      waypoints.push({ id: 'LU_A_TURN', label: 'TWY-A', x: matchedEntryX, y: 210, z: 0, type: 'ground' });
    }

    // Entry point onto runway centerline (if not already sitting on runway centerline)
    if (Math.abs(ac.y - rwy.rwyY) > 10 || Math.abs(ac.x - matchedEntryX) > 25) {
      const entryPointX = Math.abs(ac.y - rwy.rwyY) <= 10 ? ac.x : matchedEntryX;
      if (Math.hypot(entryPointX - ac.x, rwy.rwyY - ac.y) > 8) {
        waypoints.push({ id: 'LU_ENTER', label: `${rwyId} GİRİŞ`, x: entryPointX, y: rwy.rwyY, z: 0, type: 'ground' });
      }
    }

    // Final straight alignment point 78m down runway centerline -> guarantees exact nose alignment on centerline!
    const baseStopX = Math.abs(ac.y - rwy.rwyY) <= 10 ? ac.x : matchedEntryX;
    const stopX = Math.max(-1825, Math.min(1825, Math.round(baseStopX + rwy.dirX * 78)));
    waypoints.push({ id: 'LU_ALIGN', label: `${rwyId} LINE UP`, x: stopX, y: rwy.rwyY, z: 0, type: 'ground' });

    return {
      ready: true,
      alreadyAligned: false,
      rwyId,
      rwy,
      entryX: matchedEntryX,
      waypoints
    };
  }

  // ============================================================================
  // EXACT TANGENT CIRCULAR FILLET SPLINE + ROUTE-HUGGING CORNER SPEED PROFILE
  // ============================================================================
  function buildFilletPath(startXY, resolvedRoute, isTaxiMode, env) {
    const rawPts = [{ x: startXY.x, y: startXY.y, z: startXY.z, wpIndex: -1, type: startXY.type }];
    resolvedRoute.forEach((w, idx) => {
      const prev = rawPts[rawPts.length - 1];
      if (Math.hypot(w.x - prev.x, w.y - prev.y) > 2.0) {
        rawPts.push({
          x: w.x,
          y: w.y,
          z: w.z,
          wpIndex: idx,
          type: w.type,
          id: w.id,
          label: w.label,
          isTouchdownTarget: !!w.isTouchdownTarget,
          isRolloutStop: !!w.isRolloutStop
        });
      } else {
        prev.wpIndex = idx;
        prev.z = w.z;
        prev.type = w.type;
        if (w.isTouchdownTarget) prev.isTouchdownTarget = true;
        if (w.isRolloutStop) prev.isRolloutStop = true;
      }
    });

    if (rawPts.length < 2) return null;

    const expandedCorners = [{ x: rawPts[0].x, y: rawPts[0].y }];
    const loopR = isTaxiMode
      ? Math.max(6, env.taxiFilletRadiusM * 0.70)
      : Math.max(105, (env.idealTurnRadiusM || 240) * 0.55);

    for (let i = 1; i < rawPts.length - 1; i++) {
      const prev = expandedCorners[expandedCorners.length - 1];
      const curr = rawPts[i];
      const next = rawPts[i + 1];
      const a1 = Math.atan2(curr.y - prev.y, curr.x - prev.x);
      const a2 = Math.atan2(next.y - curr.y, next.x - curr.x);
      const turn = Math.abs(angleDiff(a2, a1));

      if (turn > Math.PI - 0.30) {
        const ux = Math.cos(a1);
        const uy = Math.sin(a1);
        const px = -uy;
        const py = ux;
        expandedCorners.push({ x: curr.x - ux * loopR * 0.35 + px * loopR * 1.15, y: curr.y - uy * loopR * 0.35 + py * loopR * 1.15 });
        expandedCorners.push({ x: curr.x + ux * loopR * 0.75 + px * loopR * 0.30, y: curr.y + uy * loopR * 0.75 + py * loopR * 0.30 });
        expandedCorners.push({ x: curr.x - ux * loopR * 1.1, y: curr.y - uy * loopR * 1.1 });
      } else if (turn > 0.03) {
        expandedCorners.push({ x: curr.x, y: curr.y });
      }
    }
    expandedCorners.push({ x: rawPts[rawPts.length - 1].x, y: rawPts[rawPts.length - 1].y });

    const corners = [expandedCorners[0]];
    for (let i = 1; i < expandedCorners.length; i++) {
      const p = corners[corners.length - 1];
      if (Math.hypot(expandedCorners[i].x - p.x, expandedCorners[i].y - p.y) > 2.2) {
        corners.push(expandedCorners[i]);
      }
    }
    if (corners.length < 2) return null;

    const numSegs = corners.length - 1;
    const segDirs = [];
    const segLens = [];
    for (let i = 0; i < numSegs; i++) {
      const dx = corners[i + 1].x - corners[i].x;
      const dy = corners[i + 1].y - corners[i].y;
      const len = Math.max(0.01, Math.hypot(dx, dy));
      segLens.push(len);
      segDirs.push({ ux: dx / len, uy: dy / len, angle: Math.atan2(dy, dx) });
    }

    const baseR = isTaxiMode ? env.taxiFilletRadiusM : (env.idealTurnRadiusM || 250);
    const cornerFillets = new Array(corners.length).fill(null);

    for (let k = 1; k < corners.length - 1; k++) {
      const dIn = segDirs[k - 1];
      const dOut = segDirs[k];
      const dot = Math.max(-1, Math.min(1, dIn.ux * dOut.ux + dIn.uy * dOut.uy));
      const dTheta = Math.acos(dot);

      if (dTheta < 0.03 || dTheta > Math.PI - 0.02) continue;

      const halfTan = Math.tan(dTheta * 0.5);
      // Tight lead caps (<= 0.36 * segment) so aircraft NEVER cuts wide chunks off the drawn polyline!
      const maxLeadIn = segLens[k - 1] * 0.36;
      const maxLeadOut = segLens[k] * 0.36;
      const maxLead = Math.min(maxLeadIn, maxLeadOut);

      const idealLead = baseR * halfTan;
      const lead = Math.min(idealLead, maxLead);
      const radius = Math.max(2.2, lead / halfTan);

      const cross = dIn.ux * dOut.uy - dIn.uy * dOut.ux;
      const dir = cross >= 0 ? 1 : -1;

      const tInX = corners[k].x - dIn.ux * lead;
      const tInY = corners[k].y - dIn.uy * lead;
      const perpX = -dIn.uy * dir;
      const perpY = dIn.ux * dir;
      const cx = tInX + perpX * radius;
      const cy = tInY + perpY * radius;
      const startAlpha = Math.atan2(tInY - cy, tInX - cx);
      const arcLen = radius * dTheta;

      let maxTurnKt = env.turnTaxiKt;
      if (isTaxiMode || env.isVehicle) {
        const latAccelMax = env.isVehicle ? 1.40 : 0.78;
        const maxGroundMps = Math.sqrt(latAccelMax * radius);
        maxTurnKt = Math.max(env.isVehicle ? 2.2 : 3.2, Math.min(env.turnTaxiKt, maxGroundMps / KT_TO_MPS));
      } else {
        // Compute exact speed that keeps aircraft strictly on the curved fillet arc without overshooting!
        const bankRad = ((env.maxManeuverBankDeg || 35) * Math.PI) / 180;
        const maxV_mps = Math.sqrt(radius * GRAVITY * Math.tan(bankRad));
        const physKt = maxV_mps / KT_TO_MPS;
        const minSafeFloor = Math.max(38, (env.minManeuverKt || 60) * 0.65);
        maxTurnKt = Math.max(minSafeFloor, Math.min(env.patternTurnKt, physKt));
      }

      cornerFillets[k] = { lead, radius, dir, dTheta, cx, cy, startAlpha, arcLen, maxTurnKt };
    }

    const pieces = [];
    let totalLen = 0;

    for (let i = 0; i < numSegs; i++) {
      const startTrim = i > 0 && cornerFillets[i] ? cornerFillets[i].lead : 0;
      const endTrim = i < numSegs - 1 && cornerFillets[i + 1] ? cornerFillets[i + 1].lead : 0;
      const lineLen = Math.max(0, segLens[i] - startTrim - endTrim);

      const x1 = corners[i].x + segDirs[i].ux * startTrim;
      const y1 = corners[i].y + segDirs[i].uy * startTrim;
      const x2 = x1 + segDirs[i].ux * lineLen;
      const y2 = y1 + segDirs[i].uy * lineLen;

      if (lineLen > 0.05) {
        pieces.push({
          kind: 'LINE',
          s0: totalLen,
          s1: totalLen + lineLen,
          len: lineLen,
          x1,
          y1,
          x2,
          y2,
          heading: segDirs[i].angle
        });
        totalLen += lineLen;
      }

      if (i < numSegs - 1 && cornerFillets[i + 1]) {
        const f = cornerFillets[i + 1];
        pieces.push({
          kind: 'ARC',
          s0: totalLen,
          s1: totalLen + f.arcLen,
          len: f.arcLen,
          cx: f.cx,
          cy: f.cy,
          radius: f.radius,
          startAlpha: f.startAlpha,
          dTheta: f.dTheta,
          dir: f.dir,
          maxTurnKt: f.maxTurnKt
        });
        totalLen += f.arcLen;
      }
    }

    const previewPoints = [];
    const sampleStep = Math.max(10, Math.min(80, totalLen / 110));
    for (let s = 0; s <= totalLen; s += sampleStep) {
      const pt = evalSpline2D(pieces, totalLen, s);
      previewPoints.push([Math.round(pt.x), Math.round(pt.y)]);
    }
    const endPt = evalSpline2D(pieces, totalLen, totalLen);
    previewPoints.push([Math.round(endPt.x), Math.round(endPt.y)]);

    const stations = [];
    let minSearchS = 0;
    const searchStep = Math.max(5, totalLen / 380);
    for (let i = 0; i < rawPts.length; i++) {
      if (i === 0) {
        stations.push({ s: 0, z: rawPts[0].z, wpIndex: -1, type: rawPts[0].type });
      } else if (i === rawPts.length - 1) {
        stations.push({
          s: totalLen,
          z: rawPts[i].z,
          wpIndex: rawPts[i].wpIndex,
          type: rawPts[i].type,
          isTouchdownTarget: !!rawPts[i].isTouchdownTarget,
          isRolloutStop: !!rawPts[i].isRolloutStop
        });
      } else {
        let bestS = minSearchS;
        let bestDist = Infinity;
        for (let s = minSearchS; s <= totalLen; s += searchStep) {
          const p = evalSpline2D(pieces, totalLen, s);
          const d = Math.hypot(p.x - rawPts[i].x, p.y - rawPts[i].y);
          if (d < bestDist) {
            bestDist = d;
            bestS = s;
          }
        }
        if (rawPts[i].isTouchdownTarget && rawPts[i].z <= 0.5) {
          for (const pc of pieces) {
            if (pc.kind === 'ARC' && bestS >= pc.s0 - 1 && bestS <= pc.s1 + 1) {
              bestS = Math.min(totalLen - 18, pc.s1 + 4);
              break;
            }
          }
        }
        minSearchS = bestS;
        stations.push({
          s: bestS,
          z: rawPts[i].z,
          wpIndex: rawPts[i].wpIndex,
          type: rawPts[i].type,
          isTouchdownTarget: !!rawPts[i].isTouchdownTarget,
          isRolloutStop: !!rawPts[i].isRolloutStop
        });
      }
    }

    let touchdownS = null;
    let rolloutSpanM = 0;
    for (let i = 1; i < stations.length; i++) {
      if (stations[i].z <= 1.0 && (stations[i].isTouchdownTarget || stations[i - 1].z > 2.5)) {
        touchdownS = stations[i].s;
        rolloutSpanM = Math.max(0, totalLen - touchdownS);
        break;
      }
    }

    return { pieces, totalLen, stations, previewPoints, touchdownS, rolloutSpanM };
  }

  /**
   * Look-ahead braking curve scanner: aircraft decelerates well BEFORE entering any tight turn
   * so it stays 100% locked onto the drawn path without overshooting!
   */
  function computeCurveBrakingLimitKt(pieces, curS, isGround) {
    let limitKt = Infinity;
    const scanDist = isGround ? 210 : 2400;
    const comfortDecelMps2 = isGround ? 1.55 : 4.2;

    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.kind !== 'ARC' || p.s1 < curS) continue;
      const dAhead = p.s0 - curS;
      if (dAhead > scanDist) break;

      if (dAhead <= 4.0) {
        limitKt = Math.min(limitKt, p.maxTurnKt);
      } else {
        const vArcMps = p.maxTurnKt * KT_TO_MPS;
        const allowMps = Math.sqrt(vArcMps * vArcMps + 2 * comfortDecelMps2 * (dAhead - 4.0));
        limitKt = Math.min(limitKt, allowMps / KT_TO_MPS);
      }
    }
    return limitKt;
  }

  function evalSpline2D(pieces, totalLen, s) {
    const clampedS = Math.max(0, Math.min(totalLen, s));
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (clampedS <= p.s1 || i === pieces.length - 1) {
        const localS = Math.max(0, Math.min(p.len, clampedS - p.s0));
        const t = p.len > 0.0001 ? localS / p.len : 1;
        if (p.kind === 'LINE') {
          return {
            x: p.x1 + (p.x2 - p.x1) * t,
            y: p.y1 + (p.y2 - p.y1) * t,
            heading: p.heading,
            curvature: 0,
            dir: 0,
            radius: Infinity,
            maxTurnKt: Infinity
          };
        } else {
          const alpha = p.startAlpha + p.dir * p.dTheta * t;
          return {
            x: p.cx + Math.cos(alpha) * p.radius,
            y: p.cy + Math.sin(alpha) * p.radius,
            heading: normalizeAngle(alpha + p.dir * (Math.PI * 0.5)),
            curvature: p.dir / p.radius,
            dir: p.dir,
            radius: p.radius,
            maxTurnKt: p.maxTurnKt
          };
        }
      }
    }
    return { x: 0, y: 0, heading: 0, curvature: 0, dir: 0, radius: Infinity, maxTurnKt: Infinity };
  }

  function evalDesiredAltitude(stations, s, env, currentSpeedKt) {
    if (env.isVehicle) {
      return {
        desiredZ: 0,
        distToStationEnd: 0,
        targetEndZ: 0,
        phase: 'GROUND',
        rotPitch: 0,
        hasLandingTarget: false,
        distToTouchdown: 0
      };
    }

    let tdStation = null;
    for (let i = 1; i < stations.length; i++) {
      if (stations[i].z <= 1.0 && (stations[i].isTouchdownTarget || stations[i - 1].z > 2.5)) {
        tdStation = stations[i];
        break;
      }
    }
    const hasLandingTarget = !!tdStation && stations[stations.length - 1].z <= 1.0;
    const distToTouchdown = tdStation ? Math.max(0, tdStation.s - s) : 0;

    let stA = stations[0];
    let stB = stations[stations.length - 1];
    for (let i = 0; i < stations.length - 1; i++) {
      if (s <= stations[i + 1].s + 0.01 || i === stations.length - 2) {
        stA = stations[i];
        stB = stations[i + 1];
        break;
      }
    }

    const segLen = Math.max(1, stB.s - stA.s);
    const localS = Math.max(0, Math.min(segLen, s - stA.s));
    const distRem = Math.max(0, segLen - localS);
    const u = localS / segLen;
    const dz = stB.z - stA.z;

    if (stA.z <= 1.5 && stB.z > 5) {
      const alreadyRollingFast = stA.s > 250 && currentSpeedKt >= env.rotateKt * 0.82;
      const rollDist = alreadyRollingFast
        ? Math.min(50, segLen * 0.08)
        : Math.min(env.takeoffRollMaxM, segLen * 0.38);

      if (localS < rollDist) {
        const rollFrac = localS / Math.max(1, rollDist);
        const rotPitch = rollFrac > 0.78 ? ((rollFrac - 0.78) / 0.22) * 8.0 : 0;
        return {
          desiredZ: 0,
          distToStationEnd: distRem,
          targetEndZ: 0,
          phase: 'TAKEOFF_ROLL',
          rotPitch,
          hasLandingTarget: false,
          distToTouchdown: 0
        };
      }

      const climbSpan = Math.max(1, segLen - rollDist);
      const uClimb = Math.max(0, Math.min(1, (localS - rollDist) / climbSpan));
      return {
        desiredZ: uClimb * stB.z,
        distToStationEnd: distRem,
        targetEndZ: stB.z,
        phase: 'CLIMB',
        rotPitch: 0,
        hasLandingTarget: false,
        distToTouchdown: 0
      };
    }

    if (stA.z > 2 && stB.z <= 1.5) {
      return {
        desiredZ: (1 - u) * stA.z,
        distToStationEnd: distRem,
        targetEndZ: 0,
        phase: 'APPROACH',
        rotPitch: 0,
        hasLandingTarget: true,
        distToTouchdown
      };
    }

    if (stA.z > 2 && stB.z > 2) {
      const smoothU = u * u * (3 - 2 * u);
      return {
        desiredZ: stA.z + smoothU * dz,
        distToStationEnd: distRem,
        targetEndZ: stB.z,
        phase: hasLandingTarget && distToTouchdown < 4500 ? 'APPROACH' : (dz < -5 ? 'DESCENT' : dz > 5 ? 'CLIMB' : 'CRUISE'),
        rotPitch: 0,
        hasLandingTarget,
        distToTouchdown
      };
    }

    return {
      desiredZ: 0,
      distToStationEnd: distRem,
      targetEndZ: 0,
      phase: hasLandingTarget ? 'ROLLOUT' : 'GROUND',
      rotPitch: 0,
      hasLandingTarget,
      distToTouchdown: 0
    };
  }

  function stepVerticalPhysics(ac, altGuide, env, dt) {
    if (env.isVehicle) {
      ac.z = 0;
      ac.vzMps = 0;
      ac.pitchDeg = 0;
      return;
    }

    if (altGuide.phase === 'TAKEOFF_ROLL' || ((altGuide.phase === 'GROUND' || altGuide.phase === 'ROLLOUT') && ac.z <= 0.15)) {
      ac.z = 0;
      ac.vzMps = 0;
      ac.pitchDeg += ((altGuide.rotPitch || 0) - ac.pitchDeg) * Math.min(1, 4.8 * dt);
      return;
    }

    const speedMps = Math.max(16, ac.speedKt * KT_TO_MPS);
    const maxClimbMps = Math.min(env.maxClimbMps || 8.5, speedMps * Math.tan((6.5 * Math.PI) / 180));

    const isLanding = !!altGuide.hasLandingTarget || altGuide.targetEndZ <= 1.0;
    const maxSinkAngleDeg = isLanding ? 11.2 : 4.2;
    const maxVertSinkCap = isLanding ? (env.maxDescentMps || 6.0) * 2.35 : (env.maxDescentMps || 6.0);
    let maxSinkMps = Math.min(maxVertSinkCap, speedMps * Math.tan((maxSinkAngleDeg * Math.PI) / 180));

    if (isLanding && altGuide.targetEndZ <= 1.0 && ac.z < 13 && ac.z > 0) {
      const flareT = Math.max(0.14, ac.z / 13);
      maxSinkMps = Math.min(maxSinkMps, 0.85 + flareT * 4.2);
    }

    let desiredVz = 0;
    if (isLanding && altGuide.phase === 'ROLLOUT' && ac.z > 0.15) {
      const remM = Math.max(18, altGuide.distToStationEnd * 0.45);
      const tRem = Math.max(0.6, remM / speedMps);
      desiredVz = Math.max(-maxSinkMps, -ac.z / tRem);
    } else if (altGuide.distToStationEnd > 15) {
      const timeRem = altGuide.distToStationEnd / speedMps;
      let rawGlideVz = (altGuide.targetEndZ - ac.z) / Math.max(0.75, timeRem);

      if (altGuide.hasLandingTarget && altGuide.distToTouchdown > 20) {
        const tdTimeRem = altGuide.distToTouchdown / speedMps;
        const totalTdGlideVz = (0 - ac.z) / Math.max(0.85, tdTimeRem);
        if (totalTdGlideVz < rawGlideVz) {
          rawGlideVz = totalTdGlideVz;
        }
      }
      desiredVz = Math.max(-maxSinkMps, Math.min(maxClimbMps, rawGlideVz));
    } else {
      const dz = altGuide.targetEndZ - ac.z;
      desiredVz = Math.max(-maxSinkMps, Math.min(maxClimbMps, dz * 0.65));
    }

    const maxVertAccel = (isLanding ? 4.2 : 3.2) * dt;
    const dvz = desiredVz - (ac.vzMps || 0);
    ac.vzMps = (ac.vzMps || 0) + (Math.abs(dvz) <= maxVertAccel ? dvz : Math.sign(dvz) * maxVertAccel);

    ac.z = Math.max(0, ac.z + ac.vzMps * dt);
    if (ac.z <= 0.12 && altGuide.targetEndZ <= 0.5) {
      ac.z = 0;
      ac.vzMps = 0;
    }

    const flightPathDeg = (Math.atan2(ac.vzMps, speedMps) * 180) / Math.PI;
    let targetPitch = 0;
    if (ac.z <= 0.12) {
      targetPitch = 0;
    } else if (isLanding && ac.z < 16) {
      targetPitch = 2.4 + (1 - ac.z / 16) * 2.4;
    } else if (isLanding && ac.vzMps < -1.0) {
      targetPitch = Math.max(-2.4, Math.min(4.5, flightPathDeg * 0.42 + 3.2));
    } else {
      targetPitch = Math.max(-2.2, Math.min(8.5, flightPathDeg + 2.2));
    }
    ac.pitchDeg += (targetPitch - ac.pitchDeg) * Math.min(1, 3.8 * dt);
  }

  // ============================================================================
  // SIMULATION WORLD INSTANCE
  // ============================================================================
  function createSimulationWorld() {
    let simSpeed = 1.0;
    let simPaused = false;
    let nextAcSeq = 10;
    let nextPuddleSeq = 1;
    let crashEventSeq = 0;
    let lastCrashEvent = null;
    let simElapsedSec = 0;
    let windClock = 0;

    // Ground taxi collision mode: false = taxiing units obey clearances & collide on wrong instructions!
    let autoTaxiYield = false;

    // Admin/Instructor Permissions for 3D Tower POV (locked by default until admin enables from Radar!)
    const towerPermissions = {
      allowPovHeight: false,
      allowBirdsEye: false
    };

    // Shared Digital Strip Holder Board (3 Columns: 0=Left, 1=Middle, 2=Right)
    const VALID_DIGITAL_STRIP_TYPES = ['IFR_DEP', 'IFR_ARR', 'VFR_DEP', 'VFR_ARR', 'RWY_VEH', 'IND_21L', 'IND_03R'];
    let digitalStrips = [];
    let digitalStripsVersion = 1;
    let nextDigitalStripSeq = 1;

    // Rewind & Full Scenario Replay Engine
    const MAX_HISTORY_FRAMES = 4500; // ~37.5 minutes at 0.5s intervals
    const RECORD_INTERVAL_SEC = 0.5;
    let historyFrames = [];
    let lastRecordedSimSec = -999;
    let replayMode = false;
    let replayPlaying = false;
    let replayTimeSec = 0;
    let replaySpeed = 1.0;
    let savedLiveEndFrame = null;

    const usedCallsigns = new Set();

    const atis = {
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

    const weather = { precip: 'NONE', wetGround: false, reflectionsOn: true };
    const puddles = [];
    const constructionZones = [];
    let nextConstrSeq = 1;
    const aircraftMap = new Map();
    // Ctrl+Z: verilen komutlardan önceki uçak durumları (en fazla 30)
    const commandUndoStack = [];

    function stepLiveWind(realDt) {
      windClock += Math.min(0.1, Math.max(0.001, realDt));
      const baseDir = atis.windDir || 360;
      const baseSpd = Math.max(0, atis.windSpeed || 0);
      const userSpan = Math.max(5, Math.min(90, Number(atis.windVarSpan) || 15));
      const effSpan = atis.windVariable ? Math.max(40, userSpan) : userSpan / 3;

      // Smooth organic AWOS wind oscillation (+/-15 deg default; wider when Variable VRB active)
      const dirWave =
        Math.sin(windClock * 0.52) * 0.56 +
        Math.sin(windClock * 1.31 + 1.25) * 0.29 +
        Math.sin(windClock * 2.37 + 2.60) * 0.15;

      let liveDir = ((baseDir + dirWave * effSpan) % 360 + 360) % 360;
      if (liveDir < 0.5) liveDir = 360;
      atis.liveWindDir = Math.round(liveDir * 10) / 10;

      if (atis.windGustOn) {
        const gustPeak = Math.max(baseSpd + 4, Number(atis.windGustSpeed) || (baseSpd + 10));
        const gPulse = Math.pow(
          Math.max(0, 0.5 + 0.5 * Math.sin(windClock * 0.78 + 0.6) * Math.cos(windClock * 0.34 - 0.3)),
          1.35
        );
        const micro = Math.sin(windClock * 2.9) * 0.8;
        atis.liveWindSpeed = Math.max(0, Math.round((baseSpd + (gustPeak - baseSpd) * gPulse + micro) * 10) / 10);
      } else if (baseSpd > 0) {
        const microSpd = Math.sin(windClock * 0.95) * 0.9 + Math.sin(windClock * 2.1 + 0.8) * 0.5;
        atis.liveWindSpeed = Math.max(0, Math.round((baseSpd + microSpd) * 10) / 10);
      } else {
        atis.liveWindSpeed = 0;
      }
    }

    // Aktif pist: rüzgar yönü 300°-120° (kuzey üzerinden, saat yönünde) ise 03R, 120°-300° ise 21L
    function isWind03Active() {
      const wd = (((Number(atis.windDir) || 360) % 360) + 360) % 360;
      return wd >= 300 || wd <= 120;
    }

    function getDefaultDepRunway() {
      return isWind03Active() ? '03R' : '21L';
    }

    // Rüzgar değişince, henüz piste girmemiş kalkış uçaklarının pistini otomatik ayarla
    function applyActiveRunwayToDepartures() {
      const rwy = getDefaultDepRunway();
      for (const ac of aircraftMap.values()) {
        if (ac.unitType !== 'AIRCRAFT' || ac.crashed) continue;
        if (ac.z > 1.5 || ac.linedUpRunway) continue;
        const o = String(ac.origin || 'LTAC').toUpperCase();
        const d = String(ac.dest || 'LTAC').toUpperCase();
        const isDep = ac.stripCategory === 'DEP' || (ac.stripCategory !== 'ARR' && o === 'LTAC' && d !== 'LTAC');
        if (!isDep) continue;
        if (DEPARTURE_RUNWAYS[rwy]) ac.departureRunway = rwy;
      }
    }

    function ensureUniqueCallsign(requestedCs, rules, unitType) {
      const activeSet = new Set();
      for (const a of aircraftMap.values()) activeSet.add(a.callsign);

      const clean = String(requestedCs || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
      if (clean && !activeSet.has(clean)) {
        usedCallsigns.add(clean);
        return clean;
      }

      if (isGroundVehicleUnit(unitType)) {
        const pfx = { FOLLOW_ME: 'FLW', FIRE_TRUCK: 'ITF', AMBULANCE: 'AMB', PUSHBACK: 'PSH', PERSON: 'PRS', TRUCK: 'TIR' }[unitType] || 'GND';
        for (let n = 1; n < 999; n++) {
          const cand = `${pfx}-${String(n).padStart(2, '0')}`;
          if (!activeSet.has(cand) && !usedCallsigns.has(cand)) {
            usedCallsigns.add(cand);
            return cand;
          }
        }
      }

      const AZ = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      let cand;
      do {
        cand = 'TC' + [0, 1, 2].map(() => AZ[Math.floor(Math.random() * 26)]).join('');
      } while (activeSet.has(cand) || usedCallsigns.has(cand));
      usedCallsigns.add(cand);
      return cand;
    }

    function generateUniqueSquawk(rules, requestedSq, isVehicle) {
      if (isVehicle) return '0000';
      const activeSq = new Set();
      for (const a of aircraftMap.values()) activeSq.add(a.squawk);

      const clean = String(requestedSq || '').trim();
      if (rules === 'VFR') {
        if (/^1[0-7]{3}$/.test(clean) && clean !== '1000' && !activeSq.has(clean)) {
          return clean;
        }
        for (let i = 0; i < 400; i++) {
          const d2 = Math.floor(Math.random() * 8);
          const d3 = Math.floor(Math.random() * 8);
          const d4 = Math.floor(Math.random() * 7) + 1;
          const cand = `1${d2}${d3}${d4}`;
          if (!activeSq.has(cand)) return cand;
        }
        return '1201';
      } else {
        if (/^[2-6][0-7]{3}$/.test(clean) && !activeSq.has(clean)) {
          return clean;
        }
        for (let i = 0; i < 400; i++) {
          const d1 = 2 + Math.floor(Math.random() * 4);
          const d2 = Math.floor(Math.random() * 8);
          const d3 = Math.floor(Math.random() * 8);
          const d4 = Math.floor(Math.random() * 7) + 1;
          const cand = `${d1}${d2}${d3}${d4}`;
          if (!activeSq.has(cand)) return cand;
        }
        return '4215';
      }
    }

    function getSmartHeadingForWaypoint(wp, ac) {
      if (!wp) return 0;
      const windFavors03 = isWind03Active();

      // 1. Explicit runway holding-point / connector entry heading (Req #5: face directly into runway!)
      if (typeof wp.entryHeadingRad === 'number') {
        // If between 03R/21L (y=0) and 03L/21R (y=-210), orient toward aircraft's selected departure runway!
        if (ac && wp.y < -15 && wp.y > -195 && (ac.departureRunway === '03R' || ac.departureRunway === '21L')) {
          return normalizeAngle(wp.entryHeadingRad + Math.PI);
        }
        return wp.entryHeadingRad;
      }

      if (wp.category === 'stand') {
        if (wp.apronId === 'APRON_3') return Math.PI / 2;
        if (wp.apronId === 'APRON_5') return -Math.PI / 2;
        if (typeof wp.leadX === 'number' && typeof wp.leadY === 'number') {
          // Face NOSE-IN toward the gate / terminal (ready for pushback!)
          return Math.atan2(wp.y - wp.leadY, wp.x - wp.leadX);
        }
        return wp.y > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      if (wp.category === 'runway') {
        if (wp.id.startsWith('R03') && wp.id.includes('THR')) return 0;
        if (wp.id.startsWith('R21') && wp.id.includes('THR')) return Math.PI;
        if (ac && DEPARTURE_RUNWAYS[ac.departureRunway]) {
          return DEPARTURE_RUNWAYS[ac.departureRunway].headingRad;
        }
        return windFavors03 ? 0 : Math.PI;
      }
      if (wp.type === 'air') {
        if (wp.id.startsWith('W_')) return 0;
        if (wp.id.startsWith('E_')) return Math.PI;
        if (wp.id.startsWith('N_')) return Math.PI / 2;
        if (wp.id.startsWith('S_')) return -Math.PI / 2;
        if (wp.id.includes('03L') || wp.id.includes('03R')) return 0;
        if (wp.id.includes('21L') || wp.id.includes('21R')) return Math.PI;
        if (wp.id.startsWith('NDW_') || wp.id.startsWith('SDW_')) {
          return windFavors03 ? Math.PI : 0;
        }
        if (wp.id.startsWith('NP_W')) return Math.PI / 2;
        if (wp.id.startsWith('SP_W')) return -Math.PI / 2;
        if (wp.id.startsWith('NP_E')) return Math.PI / 2;
        if (wp.id.startsWith('SP_E')) return -Math.PI / 2;
        if (typeof wp.segHeadingRad === 'number') return wp.segHeadingRad;
      }
      // Taxiway A / general taxiway points near holding entries
      if (wp.y > 10 && wp.y < 200) {
        return -Math.PI / 2;
      }
      if (wp.y < -225 && wp.x > 1650) {
        return Math.PI / 2;
      }
      return windFavors03 ? 0 : Math.PI;
    }

    function createAircraft(cfg) {
      nextAcSeq++;
      const unitType = cfg.unitType || 'AIRCRAFT';
      const isVeh = isGroundVehicleUnit(unitType);
      const wp = cfg.waypointId ? AIRPORT.WAYPOINT_MAP[cfg.waypointId] : null;
      const x = typeof cfg.x === 'number' ? cfg.x : (wp ? wp.x : 0);
      const y = typeof cfg.y === 'number' ? cfg.y : (wp ? wp.y : 210);
      const isAirSpawn = isVeh ? false : (cfg.airborne !== undefined ? cfg.airborne : (wp ? wp.type === 'air' : false));
      const rules = isVeh ? 'GND' : (cfg.rules === 'VFR' ? 'VFR' : 'IFR');
      const aircraftType = isVeh
        ? unitType
        : (AIRPORT.AIRCRAFT_TYPE_MAP[cfg.aircraftType] ? cfg.aircraftType : (rules === 'VFR' ? 'GLF4' : 'B738'));

      const usedIcaoNow = new Set();
      for (const other of aircraftMap.values()) { usedIcaoNow.add(other.origin); usedIcaoNow.add(other.dest); }
      usedIcaoNow.delete('LTAC');
      const autoRoute = AIRPORT.pickAutoRouteForWaypoint(wp, Math.random(), usedIcaoNow);
      const origin = isVeh ? 'LTAC' : (cfg.origin || autoRoute.origin).toUpperCase();
      const dest = isVeh ? 'LTAC' : (cfg.dest || autoRoute.dest).toUpperCase();
      const gate = isVeh ? '-' : (cfg.gate || autoRoute.gate).toUpperCase();

      const defaultAltFt = isAirSpawn ? (wp && wp.altFt ? wp.altFt : (rules === 'VFR' ? 650 : 1350)) : 0;
      const autoDepLevel = AIRPORT.pickDepartureLevelForDest
        ? AIRPORT.pickDepartureLevelForDest(dest, (nextAcSeq * 0.371) % 1)
        : (rules === 'VFR' ? '6500 FT' : '8500 FT');
      const assignedLevel = isVeh
        ? 'GND'
        : (cfg.assignedLevel || (isAirSpawn ? `${defaultAltFt} FT` : autoDepLevel));
      const z = isAirSpawn ? (typeof cfg.z === 'number' ? cfg.z : defaultAltFt * FT_TO_M) : 0;
      const headingRad = typeof cfg.headingRad === 'number' ? cfg.headingRad : getSmartHeadingForWaypoint(wp);

      const id = cfg.id || `AC_${nextAcSeq}`;
      const callsign = ensureUniqueCallsign(cfg.callsign, rules, unitType);
      const squawk = generateUniqueSquawk(rules, cfg.squawk, isVeh);
      const depRwy = isVeh
        ? ''
        : (DEPARTURE_RUNWAYS[cfg.departureRunway] ? cfg.departureRunway : getDefaultDepRunway());

      const ac = {
        id,
        unitType,
        callsign,
        rules,
        aircraftType,
        origin,
        dest,
        adepAdes: `${origin} / ${dest}`,
        gate,
        airway: cfg.airway || (isVeh ? 'GND' : rules === 'VFR' ? 'VFR' : 'UW73'),
        squawk,
        assignedLevel,
        star: cfg.star || (isVeh ? unitType : isAirSpawn ? (rules === 'VFR' ? 'VFR ARR' : 'ESB1A') : (rules === 'VFR' ? 'VFR DEP' : `SID-${depRwy}`)),
        livery: isVeh ? 'DEFAULT' : 'THY',
        departureRunway: depRwy,
        linedUpRunway: null,
        lineupTargetRunway: null,
        lineupFinalHeading: null,
        stripCategory: cfg.stripCategory || null,

        x,
        y,
        z,
        vzMps: 0,
        targetAirZ: z,
        headingRad,
        magHeading: Math.round(AIRPORT.vectorToMagHeading(Math.cos(headingRad), Math.sin(headingRad))),
        pitchDeg: isAirSpawn ? 2.0 : 0,
        bankDeg: 0,
        speedKt: 0,
        customSpeedKt: typeof cfg.customSpeedKt === 'number' ? cfg.customSpeedKt : null,
        verticalRateFpm: 0,

        smokeOn: !!cfg.smokeOn,
        fireOn: !!cfg.fireOn,
        crashed: false,
        taxiYielding: false,
        yieldToCallsign: '',
        isLandingPhase: false,
        pushbackActive: false,
        tugPos: null,
        walkerPos: null,
        pbWalkDist: 0,
        heliHoverTaxiMode: false,

        activeCommand: cfg.activeCommand || (isAirSpawn ? 'FLY' : 'IDLE'),
        activeRoute: [],
        routeIndex: 0,
        spline: null,
        splineS: 0,
        aligningToSpline: false,
        landingSettleActive: false,
        orbitCenter: null,
        holdAnchor: null,
        lastActionState: null
      };

      const env = getEnvelope(ac);
      if (isAirSpawn) ac.speedKt = env.cruiseKt;

      aircraftMap.set(id, ac);
      return ac;
    }

    function resolvePointInput(item) {
      if (!item) return null;
      if (typeof item === 'string') return AIRPORT.WAYPOINT_MAP[item] || null;
      if (typeof item === 'object' && typeof item.x === 'number' && typeof item.y === 'number') {
        return {
          id: item.id || 'FREE_PT',
          label: item.label || 'NOKTA',
          x: item.x,
          y: item.y,
          z: item.z || 0,
          altFt: item.altFt || 0,
          type: item.type || 'ground'
        };
      }
      return null;
    }

    function captureActionState(ac) {
      if (!ac || ac.crashed) return null;
      if (ac.activeCommand && ac.activeCommand !== 'IDLE' && ac.activeCommand !== 'CRASHED') {
        const remRoute = Array.isArray(ac.activeRoute)
          ? ac.activeRoute
              .slice(Math.min(ac.routeIndex || 0, ac.activeRoute.length))
              .filter((w) => w && w.id !== 'AUTO_ROLLOUT' && !String(w.id || '').startsWith('DESC_ORB_'))
          : [];
        return {
          command: ac.activeCommand,
          route: deepClone(remRoute),
          orbitDir: ac.orbitCenter ? ac.orbitCenter.dir : (ac.activeCommand === 'ORBIT_L' ? -1 : 1),
          targetAirZ: ac.targetAirZ || ac.z,
          customSpeedKt: ac.customSpeedKt
        };
      }
      return ac.lastActionState ? deepClone(ac.lastActionState) : null;
    }

    function teleportAircraft(ac, waypointInputs, keepSavedAction = true) {
      const list = Array.isArray(waypointInputs) ? waypointInputs : [waypointInputs];
      const valid = list.map(resolvePointInput).filter(Boolean);
      if (valid.length === 0) {
        return { ok: false, error: 'Işınlamak (IŞINLA) için önce harita üzerinden bir nokta seçin!' };
      }

      const targetWp = valid[valid.length - 1];
      const env = getEnvelope(ac);

      if (env.isVehicle && targetWp.type === 'air') {
        return { ok: false, error: 'Yer araçları ve personel mavi hava noktasına ışınlanamaz!' };
      }

      if (keepSavedAction) {
        const snapAct = captureActionState(ac);
        if (snapAct) ac.lastActionState = snapAct;
      }

      ac.x = targetWp.x;
      ac.y = targetWp.y;
      ac.vzMps = 0;
      ac.activeRoute = [];
      ac.routeIndex = 0;
      ac.spline = null;
      ac.splineS = 0;
      ac.aligningToSpline = false;
      ac.landingSettleActive = false;
      ac.isLandingPhase = false;
      ac.orbitCenter = null;
      ac.holdAnchor = null;
      ac.linedUpRunway = null;
      ac.lineupTargetRunway = null;
      ac.lineupFinalHeading = null;
      ac.taxiYielding = false;
      ac.yieldToCallsign = '';
      ac.pushbackActive = false;
      ac.tugPos = null;
      ac.walkerPos = null;
      if (ac.crashed) {
        ac.crashed = false;
        ac.fireOn = false;
        ac.smokeOn = false;
      }
      ac.bankDeg = 0;
      ac.verticalRateFpm = 0;

      // Req #5: Holding-point waypoints ALWAYS orient directly toward runway entry;
      // otherwise use 2-point vector if user selected multiple points, else smart waypoint heading!
      if (targetWp.isHoldEntry || valid.length < 2) {
        ac.headingRad = getSmartHeadingForWaypoint(targetWp, ac);
      } else {
        const prevWp = valid[valid.length - 2];
        ac.headingRad = Math.atan2(targetWp.y - prevWp.y, targetWp.x - prevWp.x);
      }

      if (targetWp.type === 'air' && !env.isVehicle) {
        ac.z = targetWp.z || AIRPORT.PATTERN_ALT_M;
        ac.targetAirZ = ac.z;
        ac.speedKt = ac.customSpeedKt !== null ? ac.customSpeedKt : env.patternTurnKt;
        ac.pitchDeg = 2.0;
        ac.activeCommand = 'FLY';
      } else {
        ac.z = 0;
        ac.targetAirZ = 0;
        ac.speedKt = 0;
        ac.pitchDeg = 0;
        ac.activeCommand = 'IDLE';
      }

      ac.magHeading = Math.round(AIRPORT.vectorToMagHeading(Math.cos(ac.headingRad), Math.sin(ac.headingRad)));
      return { ok: true, targetLabel: targetWp.label };
    }

    function teleportAndResumeAircraft(ac, waypointInputs) {
      const saved = captureActionState(ac);
      const list = Array.isArray(waypointInputs) ? waypointInputs : (waypointInputs ? [waypointInputs] : []);
      const valid = list.map(resolvePointInput).filter(Boolean);

      let targetLabel = '';
      if (valid.length > 0) {
        const tpRes = teleportAircraft(ac, valid, false);
        if (!tpRes.ok) return tpRes;
        targetLabel = tpRes.targetLabel || '';
      } else if (!saved) {
        return { ok: false, error: 'Önce haritadan hedef nokta seçin veya daha önce verilmiş bir aksiyon olsun!' };
      }

      if (!saved) {
        return { ok: true, targetLabel, resumedCommand: ac.activeCommand };
      }

      ac.lastActionState = deepClone(saved);
      const cmd = saved.command;
      const env = getEnvelope(ac);

      // Filter out route waypoints already right on top of the new teleport location (keep at least last)
      let remRoute = Array.isArray(saved.route) ? deepClone(saved.route) : [];
      if (remRoute.length > 1) {
        const skipDist = ac.z > 2.5 ? 65 : 18;
        while (remRoute.length > 1 && Math.hypot(remRoute[0].x - ac.x, remRoute[0].y - ac.y) < skipDist) {
          remRoute.shift();
        }
      }

      let resumeRes = { ok: false };
      if (cmd === 'LINEUP' && ac.z <= 2.5 && !env.isVehicle) {
        resumeRes = assignCommand(ac, 'LINEUP', []);
      } else if (cmd === 'TAXI' && ac.z <= 2.5 && remRoute.length > 0) {
        const groundOnly = remRoute.filter((w) => w.type === 'ground' || (w.z || 0) <= 1);
        if (groundOnly.length > 0) {
          resumeRes = assignCommand(ac, 'TAXI', groundOnly);
        }
      } else if (cmd === 'FLY' && !env.isVehicle) {
        if (remRoute.length > 0) {
          resumeRes = assignCommand(ac, 'FLY', remRoute);
        } else if (ac.z > 2.5) {
          resumeRes = assignCommand(ac, 'FLY', []);
        }
      } else if ((cmd === 'ORBIT_L' || cmd === 'ORBIT_R' || cmd === 'ORBIT') && !env.isVehicle) {
        if (ac.z > 2.5 || remRoute.some((w) => w.type === 'air')) {
          resumeRes = assignCommand(ac, cmd, remRoute);
        }
      } else if (cmd === 'HOLD') {
        resumeRes = assignCommand(ac, 'HOLD', ac.z > 2.5 ? remRoute : []);
      }

      if (saved.customSpeedKt !== null && saved.customSpeedKt !== undefined && resumeRes.ok) {
        ac.customSpeedKt = saved.customSpeedKt;
      }

      return {
        ok: true,
        targetLabel: targetLabel || 'KONUM',
        resumedCommand: resumeRes.ok ? ac.activeCommand : 'IDLE'
      };
    }

    function assignCommand(ac, command, waypointInputs) {
      const cmd = String(command || '').toUpperCase();
      if (cmd === 'TELEPORT') {
        return teleportAircraft(ac, waypointInputs, true);
      }
      if (cmd === 'TELEPORT_RESUME') {
        return teleportAndResumeAircraft(ac, waypointInputs);
      }

      if (ac.crashed) {
        return {
          ok: false,
          error: `${ac.callsign} kaza-kırım geçirdi ve hareket edemez! Kaldırmak için KILL veya kurtarmak için IŞINLA kullanın.`
        };
      }

      const validWaypoints = Array.isArray(waypointInputs)
        ? waypointInputs.map(resolvePointInput).filter(Boolean)
        : [];

      const isCurrentlyAirborne = ac.z > 3.0;
      const env = getEnvelope(ac);

      const isOrbitCmd = cmd === 'ORBIT' || cmd === 'ORBIT_R' || cmd === 'ORBIT_L';
      const orbitDir = cmd === 'ORBIT_L' ? -1 : 1;

      if (env.isVehicle && (cmd === 'FLY' || cmd === 'GOAROUND' || cmd === 'TOUCHGO' || isOrbitCmd || cmd === 'LINEUP' || cmd === 'PUSHBACK' || cmd === 'VTO_LOW' || cmd === 'VTO' || cmd === 'VLAND')) {
        return {
          ok: false,
          error: 'Yer aracı / personel yalnızca yerde TAXI, HOLD veya IŞINLA komutları ile yönlendirilebilir.'
        };
      }

      // Any non-pushback command detaches pushback tug & headset technician cleanly
      if (cmd !== 'PUSHBACK') {
        ac.pushbackActive = false;
        ac.tugPos = null;
        ac.walkerPos = null;
      }

      if (cmd !== 'TOUCHGO') ac.touchGo = null;

      // --- TOUCH AND GO (TAG): iniş yapar, ~3 sn pistte teker koyar, tekrar kalkıp devam eder ---
      if (cmd === 'TOUCHGO') {
        if (env.isHeli) {
          return { ok: false, error: 'Helikopterler touch and go yapmaz.' };
        }
        if (ac.z <= 2.0) {
          return { ok: false, error: `${ac.callsign} yerde; TAG yalnızca havadaki iniş yapan uçak için.` };
        }
        const tgLastWp = Array.isArray(ac.activeRoute) && ac.activeRoute.length > 0
          ? ac.activeRoute[ac.activeRoute.length - 1]
          : null;
        const tgInLanding = ac.isLandingPhase || ac.landingSettleActive || (tgLastWp && tgLastWp.z <= 0.5);
        if (!tgInLanding) {
          return { ok: false, error: `${ac.callsign} iniş safhasında değil; TAG yalnızca iniş yaklaşmasında kullanılır.` };
        }
        ac.touchGo = { phase: 'ARMED', t: 0 };
        return { ok: true, targetLabel: 'TOUCH AND GO' };
      }

      // --- PAS GEÇME (GO-AROUND): iniş safhasındaki uçak inişi iptal eder, mevcut yönde pattern irtifasına tırmanır ---
      if (cmd === 'GOAROUND') {
        if (env.isHeli) {
          return { ok: false, error: 'Helikopterler pas geçmez; V-TO veya FLY kullanın.' };
        }
        if (ac.z <= 2.0) {
          return { ok: false, error: `${ac.callsign} yerde; pas geçme yalnızca havadaki iniş yapan uçak için.` };
        }
        const lastRouteWp = Array.isArray(ac.activeRoute) && ac.activeRoute.length > 0
          ? ac.activeRoute[ac.activeRoute.length - 1]
          : null;
        const inLanding = ac.isLandingPhase || ac.landingSettleActive || (lastRouteWp && lastRouteWp.z <= 0.5);
        if (!inLanding) {
          return { ok: false, error: `${ac.callsign} iniş safhasında değil; pas geçme yalnızca iniş yaklaşmasında kullanılır.` };
        }
        const gaDist = 2600;
        const gaWp = {
          id: 'GA_CLIMB',
          label: 'PAS',
          x: ac.x + Math.cos(ac.headingRad) * gaDist,
          y: ac.y + Math.sin(ac.headingRad) * gaDist,
          z: AIRPORT.PATTERN_ALT_M,
          type: 'air'
        };
        ac.customSpeedKt = null;
        const gaRes = assignCommand(ac, 'FLY', [gaWp]);
        if (gaRes && gaRes.ok) gaRes.targetLabel = 'PAS GEÇME';
        return gaRes;
      }

      // --- HELICOPTER VERTICAL TAKEOFF (LOW 30m HOVER-TAXI & NORMAL 120m) & VERTICAL LANDING ---
      if (cmd === 'VTO_LOW' || cmd === 'VTO') {
        if (!env.isHeli) {
          return { ok: false, error: 'Dikey kalkış (V-TO) yalnızca helikopter modelleri içindir!' };
        }
        const targetM = cmd === 'VTO_LOW' ? 30 : 120;
        ac.targetAirZ = targetM;
        ac.heliHoverTaxiMode = cmd === 'VTO_LOW';
        ac.activeCommand = 'HOVER';
        ac.activeRoute = [];
        ac.routeIndex = 0;
        ac.spline = null;
        ac.splineS = 0;
        ac.aligningToSpline = false;
        ac.landingSettleActive = false;
        ac.isLandingPhase = false;
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true, targetLabel: cmd === 'VTO_LOW' ? '30m HOVER-TAKSİ' : '120m DİKEY KALKIŞ' };
      }

      if (cmd === 'VLAND') {
        if (!env.isHeli) {
          return { ok: false, error: 'Dikey iniş (V-LAND) yalnızca helikopter modelleri içindir!' };
        }
        ac.targetAirZ = 0;
        ac.heliHoverTaxiMode = false;
        ac.activeCommand = 'VLAND';
        ac.activeRoute = [];
        ac.routeIndex = 0;
        ac.spline = null;
        ac.splineS = 0;
        ac.aligningToSpline = false;
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true, targetLabel: 'DİKEY İNİŞ' };
      }

      // --- REALISTIC PUSHBACK WITH AUTOMATIC PUSHBACK TUG ---
      if (cmd === 'PUSHBACK') {
        if (env.isHeli) {
          return { ok: false, error: 'Helikopterler pushback yapmaz; V-TO AZ (30m) ile hover taksi yapabilirsiniz.' };
        }
        if (isCurrentlyAirborne) {
          return { ok: false, error: 'Havadaki uçağa PUSHBACK verilemez!' };
        }
        if (validWaypoints.some((w) => w.type === 'air')) {
          return { ok: false, error: 'PUSHBACK rotasında mavi hava noktası kullanılamaz! Park/pushback yer noktalarını seçin.' };
        }

        let pbWaypoints = validWaypoints;
        if (pbWaypoints.length === 0) {
          let bestStand = null;
          let bestD = 42;
          for (const wp of AIRPORT.WAYPOINTS) {
            if (wp.category === 'stand' && typeof wp.leadX === 'number' && typeof wp.leadY === 'number') {
              const d = Math.hypot(wp.x - ac.x, wp.y - ac.y);
              if (d < bestD) {
                bestD = d;
                bestStand = wp;
              }
            }
          }
          if (bestStand) {
            pbWaypoints = [{
              id: bestStand.pbId || `PB_${bestStand.id}`,
              label: `PB ${bestStand.standNum || bestStand.label}`,
              x: bestStand.leadX,
              y: bestStand.leadY,
              z: 0,
              type: 'ground'
            }];
          } else {
            return { ok: false, error: 'PUSHBACK için haritadan en az bir geri itme (PB) noktası seçin veya uçağı bir park standına alın.' };
          }
        }

        const resolvedRoute = pbWaypoints.map((w) => ({
          id: w.id,
          label: w.label,
          x: w.x,
          y: w.y,
          z: 0,
          type: 'ground'
        }));

        const spline = buildFilletPath({ x: ac.x, y: ac.y, z: 0, type: 'ground' }, resolvedRoute, true, env);
        if (!spline || spline.totalLen < 2.5) {
          return { ok: false, error: 'Uçak zaten seçilen pushback noktasında!' };
        }

        const typeMeta = AIRPORT.AIRCRAFT_TYPE_MAP[ac.aircraftType] || { lengthM: 36 };
        const noseDist = typeMeta.lengthM * 0.54 + 4.8;
        const leftX = Math.sin(ac.headingRad);
        const leftY = -Math.cos(ac.headingRad);
        ac.activeCommand = 'PUSHBACK';
        ac.pushbackActive = true;
        ac.pbWalkDist = 0;
        ac.tugPos = {
          x: Math.round((ac.x + Math.cos(ac.headingRad) * noseDist) * 10) / 10,
          y: Math.round((ac.y + Math.sin(ac.headingRad) * noseDist) * 10) / 10,
          headingRad: normalizeAngle(ac.headingRad + Math.PI)
        };
        ac.walkerPos = {
          x: Math.round((ac.x + Math.cos(ac.headingRad) * (noseDist + 1.4) + leftX * 4.6) * 10) / 10,
          y: Math.round((ac.y + Math.sin(ac.headingRad) * (noseDist + 1.4) + leftY * 4.6) * 10) / 10,
          headingRad: normalizeAngle(ac.headingRad + Math.PI - 0.35),
          walkPhase: 0
        };
        ac.activeRoute = resolvedRoute;
        ac.routeIndex = 0;
        ac.spline = spline;
        ac.splineS = 0;
        ac.aligningToSpline = false;
        ac.linedUpRunway = null;
        ac.lineupTargetRunway = null;
        ac.lineupFinalHeading = null;
        ac.isLandingPhase = false;
        ac.landingSettleActive = false;
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true, targetLabel: resolvedRoute[resolvedRoute.length - 1].label };
      }

      // --- ONE-CLICK LINE UP ONTO SELECTED DEPARTURE RUNWAY ---
      if (cmd === 'LINEUP') {
        const plan = getLineupPlan(ac);
        if (!plan.ready) {
          return { ok: false, error: plan.reason };
        }
        if (plan.alreadyAligned) {
          ac.y = plan.rwy.rwyY;
          ac.headingRad = plan.rwy.headingRad;
          ac.magHeading = Math.round(AIRPORT.vectorToMagHeading(Math.cos(ac.headingRad), Math.sin(ac.headingRad)));
          ac.speedKt = 0;
          ac.activeCommand = 'IDLE';
          ac.activeRoute = [];
          ac.spline = null;
          ac.linedUpRunway = plan.rwyId;
          return { ok: true, targetLabel: `${plan.rwyId} LINE UP HAZIR` };
        }

        const spline = buildFilletPath({ x: ac.x, y: ac.y, z: 0, type: 'ground' }, plan.waypoints, true, env);
        ac.activeCommand = 'LINEUP';
        ac.activeRoute = plan.waypoints;
        ac.routeIndex = 0;
        ac.spline = spline;
        ac.splineS = 0;
        ac.lineupTargetRunway = plan.rwyId;
        ac.lineupFinalHeading = plan.rwy.headingRad;
        ac.linedUpRunway = null;
        ac.isLandingPhase = false;
        ac.landingSettleActive = false;
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        if (spline && spline.pieces.length > 0) {
          const initTan = evalSpline2D(spline.pieces, spline.totalLen, 0).heading;
          ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.12;
        } else {
          ac.aligningToSpline = false;
        }
        return { ok: true, targetLabel: `${plan.rwyId} LINE UP` };
      }

      if (cmd === 'TAXI') {
        if (env.isHeli) {
          if (ac.z < 2.0) {
            return { ok: false, error: 'Helikopter yerde taksi yapamaz! Önce "V-TO AZ (30m)" ile yerden kaldırın, ardından rota verin.' };
          }
          if (validWaypoints.length === 0) {
            return { ok: false, error: 'Hover-Taksi için haritadan en az bir nokta seçmelisiniz.' };
          }
          const keepZ = Math.max(10, ac.targetAirZ || ac.z || 30);
          const resolvedRoute = validWaypoints.map((w) => ({
            id: w.id,
            label: w.label,
            x: w.x,
            y: w.y,
            z: w.type === 'air' ? (w.z || keepZ) : keepZ,
            type: 'air'
          }));
          const spline = buildFilletPath({ x: ac.x, y: ac.y, z: ac.z, type: 'air' }, resolvedRoute, false, env);
          ac.activeCommand = 'FLY';
          ac.heliHoverTaxiMode = keepZ <= 45;
          ac.activeRoute = resolvedRoute;
          ac.routeIndex = 0;
          ac.spline = spline;
          ac.splineS = 0;
          ac.targetAirZ = resolvedRoute[resolvedRoute.length - 1].z;
          ac.aligningToSpline = false;
          ac.isLandingPhase = false;
          ac.orbitCenter = null;
          ac.holdAnchor = null;
          return { ok: true, targetLabel: `HOVER-TAKSİ (${Math.round(keepZ)}m)` };
        }
        if (isCurrentlyAirborne) {
          return { ok: false, error: 'Havadaki uçağa doğrudan TAXI verilemez! İniş için yer noktası seçip FLY kullanın.' };
        }
        if (validWaypoints.some((w) => w.type === 'air')) {
          return { ok: false, error: 'TAXI rotasında mavi hava noktası kullanılamaz! Kırmızı yer noktalarını seçin.' };
        }
        if (validWaypoints.length === 0) {
          return { ok: false, error: 'TAXI hareketi için haritadan en az bir yer noktası seçmelisiniz.' };
        }

        const resolvedRoute = validWaypoints.map((w) => ({
          id: w.id,
          label: w.label,
          x: w.x,
          y: w.y,
          z: 0,
          type: 'ground'
        }));

        const spline = buildFilletPath({ x: ac.x, y: ac.y, z: 0, type: 'ground' }, resolvedRoute, true, env);
        ac.activeCommand = 'TAXI';
        ac.activeRoute = resolvedRoute;
        ac.routeIndex = 0;
        ac.spline = spline;
        ac.splineS = 0;
        ac.linedUpRunway = null;
        ac.lineupTargetRunway = null;
        ac.lineupFinalHeading = null;
        ac.isLandingPhase = false;
        if (spline && spline.pieces.length > 0) {
          const initTan = evalSpline2D(spline.pieces, spline.totalLen, 0).heading;
          ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.12;
        } else {
          ac.aligningToSpline = false;
        }
        ac.landingSettleActive = false;
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true };
      }

      if (cmd === 'FLY') {
        if (env.isHeli) {
          if (ac.z < 2.0) {
            return { ok: false, error: 'Helikopteri yatay uçurmadan önce "V-TO AZ (30m)" veya "V-TO (120m)" ile yerden kaldırın!' };
          }
          if (validWaypoints.length === 0) {
            ac.activeCommand = 'HOVER';
            ac.activeRoute = [];
            ac.routeIndex = 0;
            ac.spline = null;
            ac.splineS = 0;
            ac.targetAirZ = Math.max(10, ac.targetAirZ || ac.z);
            ac.orbitCenter = null;
            ac.holdAnchor = null;
            return { ok: true, targetLabel: 'HOVER' };
          }
          const curGoalZ = Math.max(10, ac.targetAirZ || ac.z || 30);
          const resolvedRoute = validWaypoints.map((w) => ({
            id: w.id,
            label: w.label,
            x: w.x,
            y: w.y,
            z: w.type === 'air' ? (w.z || curGoalZ) : curGoalZ,
            type: 'air'
          }));
          const spline = buildFilletPath({ x: ac.x, y: ac.y, z: ac.z, type: 'air' }, resolvedRoute, false, env);
          ac.activeCommand = 'FLY';
          ac.heliHoverTaxiMode = resolvedRoute[resolvedRoute.length - 1].z <= 45;
          ac.activeRoute = resolvedRoute;
          ac.routeIndex = 0;
          ac.spline = spline;
          ac.splineS = 0;
          ac.targetAirZ = resolvedRoute[resolvedRoute.length - 1].z;
          ac.aligningToSpline = false;
          ac.isLandingPhase = false;
          ac.landingSettleActive = false;
          ac.orbitCenter = null;
          ac.holdAnchor = null;
          return { ok: true };
        }
        let effectiveWaypoints = validWaypoints;

        // One-Click Takeoff after LINE UP: if aircraft is lined up on runway and user presses FLY with no waypoints,
        // automatically roll straight down the runway and climb out on runway heading!
        if (effectiveWaypoints.length === 0 && !isCurrentlyAirborne) {
          const depRwy = DEPARTURE_RUNWAYS[ac.linedUpRunway || ac.departureRunway];
          const onRwyAligned = depRwy &&
            Math.abs(ac.y - depRwy.rwyY) <= 14 &&
            Math.abs(ac.x) <= 1860 &&
            Math.abs(angleDiff(depRwy.headingRad, ac.headingRad)) <= 0.35;

          if (onRwyAligned) {
            const upWp = AIRPORT.WAYPOINT_MAP[depRwy.upwindWp];
            const clWp = AIRPORT.WAYPOINT_MAP[depRwy.climbWp];
            effectiveWaypoints = [upWp, clWp].filter(Boolean);
          } else {
            return { ok: false, error: 'Yerdeki uçağı kaldırmak için önce LINE UP yapın veya pist/hava rotası çizip FLY butonuna basın.' };
          }
        }

        if (effectiveWaypoints.length === 0) {
          ac.activeCommand = 'FLY';
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          ac.splineS = 0;
          ac.targetAirZ = ac.z;
          ac.isLandingPhase = false;
          ac.orbitCenter = null;
          ac.holdAnchor = null;
          return { ok: true };
        }

        const hasAnyAirNode = effectiveWaypoints.some((w) => w.type === 'air');
        const resolvedRoute = effectiveWaypoints.map((w, idx) => {
          if (w.type === 'air') {
            const targetZ = w.z || AIRPORT.PATTERN_ALT_M;
            return { id: w.id, label: w.label, x: w.x, y: w.y, z: targetZ, type: 'air' };
          } else {
            if (!hasAnyAirNode && !isCurrentlyAirborne && idx === effectiveWaypoints.length - 1) {
              const liftZ = Math.min(parseLevelToMeters(ac.assignedLevel, AIRPORT.PATTERN_ALT_M), AIRPORT.PATTERN_ALT_M);
              return { id: w.id, label: w.label, x: w.x, y: w.y, z: liftZ, type: 'air' };
            }
            return { id: w.id, label: w.label, x: w.x, y: w.y, z: 0, type: 'ground' };
          }
        });

        const isLandingRoute =
          (isCurrentlyAirborne || hasAnyAirNode) &&
          resolvedRoute.length > 0 &&
          resolvedRoute[resolvedRoute.length - 1].z <= 0.5;

        if (isLandingRoute) {
          let lastAirIdx = -1;
          for (let i = resolvedRoute.length - 1; i >= 0; i--) {
            if (resolvedRoute[i].z > 2.0) {
              lastAirIdx = i;
              break;
            }
          }
          let tdIdx = lastAirIdx + 1;
          if (tdIdx < resolvedRoute.length) {
            resolvedRoute[tdIdx].isTouchdownTarget = true;

            const startHighZ = lastAirIdx >= 0 ? resolvedRoute[lastAirIdx].z : ac.z;
            const prevAnchor = lastAirIdx >= 0 ? resolvedRoute[lastAirIdx] : { x: ac.x, y: ac.y };
            const tdNode = resolvedRoute[tdIdx];
            const directDist = Math.max(40, Math.hypot(tdNode.x - prevAnchor.x, tdNode.y - prevAnchor.y));

            if (startHighZ > 115 && startHighZ / directDist > 0.195) {
              const neededTotalDist = startHighZ / 0.105;
              const deficitM = Math.max(0, neededTotalDist - directDist);
              const rLoop = Math.max(320, (env.orbitRadiusM || 400) * 0.85);
              const loopCircum = 2 * Math.PI * rLoop;
              const numLoops = Math.min(3, Math.max(1, Math.ceil(deficitM / loopCircum)));

              const inAng = Math.atan2(tdNode.y - prevAnchor.y, tdNode.x - prevAnchor.x);
              const ux = Math.cos(inAng);
              const uy = Math.sin(inAng);
              const sideSign = prevAnchor.y < -105 ? -1 : 1;
              const px = -uy * sideSign;
              const py = ux * sideSign;

              const spiralPts = [];
              const cx = tdNode.x - ux * (rLoop * 2.0) + px * rLoop;
              const cy = tdNode.y - uy * (rLoop * 2.0) + py * rLoop;
              const totalCorners = numLoops * 4;
              for (let k = 0; k < totalCorners; k++) {
                const frac = (k + 1) / (totalCorners + 1);
                const zStep = Math.max(42, startHighZ * (1 - frac * 0.88));
                const ang = inAng - sideSign * (Math.PI * 0.5) + sideSign * ((k + 1) * (Math.PI * 0.5));
                spiralPts.push({
                  id: `DESC_ORB_${k + 1}`,
                  label: 'ALÇALIŞ',
                  x: Math.round(cx + Math.cos(ang) * rLoop),
                  y: Math.round(cy + Math.sin(ang) * rLoop),
                  z: Math.round(zStep),
                  type: 'air'
                });
              }
              resolvedRoute.splice(tdIdx, 0, ...spiralPts);
              tdIdx += spiralPts.length;
            }
          }

          const lastWp = resolvedRoute[resolvedRoute.length - 1];
          const typeMeta = AIRPORT.AIRCRAFT_TYPE_MAP[ac.aircraftType];
          const idealRolloutM = typeMeta && typeMeta.rolloutM ? typeMeta.rolloutM : 500;

          const onRwy03L = Math.abs(lastWp.y - (-210)) <= 28 && Math.abs(lastWp.x) <= 1875;
          const onRwy03R = Math.abs(lastWp.y - 0) <= 28 && Math.abs(lastWp.x) <= 1875;

          if (onRwy03L || onRwy03R) {
            const rwyY = onRwy03L ? -210 : 0;
            lastWp.y = rwyY;
            const refPt = resolvedRoute.length >= 2 ? resolvedRoute[resolvedRoute.length - 2] : { x: ac.x, y: ac.y };
            const dx = lastWp.x - refPt.x;
            let dirX;
            if (Math.abs(dx) >= 25) {
              dirX = dx >= 0 ? 1 : -1;
            } else if (Math.abs(Math.cos(ac.headingRad)) > 0.25) {
              dirX = Math.cos(ac.headingRad) >= 0 ? 1 : -1;
            } else {
              dirX = lastWp.x <= 0 ? 1 : -1;
            }

            const SAFE_STOP_X = 1835;
            const availRunwayM = dirX > 0 ? SAFE_STOP_X - lastWp.x : lastWp.x - (-SAFE_STOP_X);
            const wantedRollM = tdIdx === resolvedRoute.length - 1 ? idealRolloutM : Math.round(idealRolloutM * 0.55);

            let actualRollM;
            let stopX;
            if (availRunwayM > 20) {
              actualRollM = Math.min(wantedRollM, availRunwayM);
              stopX = Math.max(-1845, Math.min(1845, lastWp.x + dirX * actualRollM));
            } else {
              const emergencyAvail = dirX > 0 ? Math.max(8, 1852 - lastWp.x) : Math.max(8, lastWp.x - (-1852));
              actualRollM = Math.min(48, emergencyAvail);
              stopX = Math.max(-1852, Math.min(1852, lastWp.x + dirX * actualRollM));
            }

            if (Math.abs(stopX - lastWp.x) >= 6) {
              resolvedRoute.push({
                id: 'AUTO_ROLLOUT',
                label: 'DURUŞ',
                x: Math.round(stopX),
                y: rwyY,
                z: 0,
                type: 'ground',
                isRolloutStop: true
              });
            }
          } else if (tdIdx === resolvedRoute.length - 1) {
            const refPt = resolvedRoute.length >= 2 ? resolvedRoute[resolvedRoute.length - 2] : { x: ac.x, y: ac.y };
            const dx = lastWp.x - refPt.x;
            const dy = lastWp.y - refPt.y;
            const len = Math.hypot(dx, dy);
            let ux = len > 5 ? dx / len : Math.cos(ac.headingRad);
            let uy = len > 5 ? dy / len : Math.sin(ac.headingRad);
            if (Math.abs(lastWp.y - 210) <= 18 && Math.abs(ux) > 0.35) {
              uy = 0;
              ux = ux >= 0 ? 1 : -1;
            }
            const offRollM = Math.min(Math.round(idealRolloutM * 0.42), 210);
            const stopX = Math.max(-1815, Math.min(1815, Math.round(lastWp.x + ux * offRollM)));
            const stopY = Math.max(-580, Math.min(760, Math.round(lastWp.y + uy * offRollM)));
            if (Math.hypot(stopX - lastWp.x, stopY - lastWp.y) > 10) {
              resolvedRoute.push({
                id: 'AUTO_ROLLOUT',
                label: 'DURUŞ',
                x: stopX,
                y: stopY,
                z: 0,
                type: 'ground',
                isRolloutStop: true
              });
            }
          }
        }

        const spline = buildFilletPath(
          { x: ac.x, y: ac.y, z: ac.z, type: isCurrentlyAirborne ? 'air' : 'ground' },
          resolvedRoute,
          false,
          env
        );

        ac.activeCommand = 'FLY';
        ac.activeRoute = resolvedRoute;
        ac.routeIndex = 0;
        ac.spline = spline;
        ac.splineS = 0;
        ac.linedUpRunway = null;
        ac.lineupTargetRunway = null;
        ac.lineupFinalHeading = null;
        ac.isLandingPhase = isLandingRoute;
        ac.targetAirZ = resolvedRoute[resolvedRoute.length - 1].z;
        if (spline && spline.pieces.length > 0) {
          const initTan = evalSpline2D(spline.pieces, spline.totalLen, 0).heading;
          ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.11;
        } else {
          ac.aligningToSpline = false;
        }
        ac.landingSettleActive = false;
        ac.orbitCenter = null;
        ac.holdAnchor = null;
        return { ok: true };
      }

      if (isOrbitCmd) {
        if (!isCurrentlyAirborne && validWaypoints.length === 0) {
          return { ok: false, error: 'Yerdeki uçak ORBIT yapamaz! Havalandıktan sonra veya bir hava rotası sonunda ORBIT verebilirsiniz.' };
        }
        const canonicalCmd = orbitDir === -1 ? 'ORBIT_L' : 'ORBIT_R';
        ac.activeCommand = canonicalCmd;
        ac.orbitDirPref = orbitDir;
        ac.isLandingPhase = false;
        ac.holdAnchor = null;

        if (validWaypoints.length > 0) {
          const resolvedRoute = validWaypoints.map((w) => ({
            id: w.id,
            label: w.label,
            x: w.x,
            y: w.y,
            z: w.type === 'air' ? (w.z || AIRPORT.PATTERN_ALT_M) : 0,
            type: w.type
          }));
          ac.activeRoute = resolvedRoute;
          ac.routeIndex = 0;
          ac.targetAirZ = resolvedRoute[resolvedRoute.length - 1].z || ac.z;
          ac.spline = buildFilletPath(
            { x: ac.x, y: ac.y, z: ac.z, type: isCurrentlyAirborne ? 'air' : 'ground' },
            resolvedRoute,
            false,
            env
          );
          ac.splineS = 0;
          if (ac.spline && ac.spline.pieces.length > 0) {
            const initTan = evalSpline2D(ac.spline.pieces, ac.spline.totalLen, 0).heading;
            ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.11;
          }
          ac.orbitCenter = null;
        } else {
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          const r = orbitRadiusFor90(ac, env);
          const perpAngle = ac.headingRad + orbitDir * (Math.PI / 2);
          ac.orbitCenter = {
            x: ac.x + Math.cos(perpAngle) * r,
            y: ac.y + Math.sin(perpAngle) * r,
            z: ac.z,
            radius: r,
            dir: orbitDir
          };
        }
        return { ok: true };
      }

      if (cmd === 'HOLD') {
        ac.activeCommand = 'HOLD';
        ac.orbitCenter = null;
        ac.isLandingPhase = false;
        if (!isCurrentlyAirborne) {
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          ac.holdAnchor = { groundHold: true, x: ac.x, y: ac.y };
          return { ok: true };
        }
        if (validWaypoints.length > 0) {
          const resolvedRoute = validWaypoints.map((w) => ({
            id: w.id,
            label: w.label,
            x: w.x,
            y: w.y,
            z: w.z || ac.z,
            type: 'air'
          }));
          ac.activeRoute = resolvedRoute;
          ac.routeIndex = 0;
          ac.targetAirZ = resolvedRoute[resolvedRoute.length - 1].z;
          ac.spline = buildFilletPath({ x: ac.x, y: ac.y, z: ac.z, type: 'air' }, resolvedRoute, false, env);
          ac.splineS = 0;
          if (ac.spline && ac.spline.pieces.length > 0) {
            const initTan = evalSpline2D(ac.spline.pieces, ac.spline.totalLen, 0).heading;
            ac.aligningToSpline = Math.abs(angleDiff(initTan, ac.headingRad)) > 0.11;
          }
          ac.holdAnchor = null;
        } else {
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.spline = null;
          startRacetrackHold(ac, env);
        }
        return { ok: true };
      }

      return { ok: false, error: `Bilinmeyen komut: ${cmd}` };
    }

    // Orbit: tam bir 360° tur toplam 90 sn sürer (yarıçap hızdan türetilir)
    function orbitRadiusFor90(ac, env) {
      const kt = ac.customSpeedKt !== null && ac.customSpeedKt !== undefined
        ? Math.max(20, ac.customSpeedKt)
        : (env.patternTurnKt || 80);
      return Math.max(120, (kt * KT_TO_MPS * 90) / (2 * Math.PI));
    }

    // Havadaki HOLD: uçak yavaşlayıp olduğu yerde durur (irtifasını korur)
    function startRacetrackHold(ac, env) {
      ac.holdAnchor = {
        airFreeze: true,
        groundHold: false,
        fixX: ac.x,
        fixY: ac.y,
        z: ac.z,
        inboundRad: ac.headingRad,
        radius: env.orbitRadiusM * 0.78,
        legLenM: ac.rules === 'VFR' ? 900 : 1380,
        phase: 'TURN_OUTBOUND',
        turnProgress: 0,
        legProgressM: 0
      };
    }

    // ========================================================================
    // GROUND TAXI ANTI-OVERLAP SEPARATION (Prevents taxiing units from stacking)
    // ========================================================================
    function computeTaxiSeparationCap(ac, env) {
      ac.taxiYielding = false;
      ac.yieldToCallsign = '';
      if (!autoTaxiYield || ac.z > 2.5 || (ac.activeCommand !== 'TAXI' && ac.activeCommand !== 'LINEUP')) {
        return Infinity;
      }

      let lookX = Math.cos(ac.headingRad);
      let lookY = Math.sin(ac.headingRad);
      if (ac.spline && !ac.aligningToSpline && ac.splineS < ac.spline.totalLen - 2) {
        const aheadPt = evalSpline2D(ac.spline.pieces, ac.spline.totalLen, Math.min(ac.spline.totalLen, ac.splineS + 26));
        const adx = aheadPt.x - ac.x;
        const ady = aheadPt.y - ac.y;
        const alen = Math.hypot(adx, ady);
        if (alen > 1) {
          lookX = adx / alen;
          lookY = ady / alen;
        }
      }

      const myR = getUnitRadiusM(ac);
      let capKt = Infinity;

      for (const other of aircraftMap.values()) {
        if (other.id === ac.id || other.z > 5.0) continue;
        const otherR = getUnitRadiusM(other);
        const minSep = myR + otherR + 12;
        const dx = other.x - ac.x;
        const dy = other.y - ac.y;
        const dist = Math.hypot(dx, dy);

        if (dist > minSep + 55) continue;

        const along = dx * lookX + dy * lookY;
        const cross = Math.abs(-dx * lookY + dy * lookX);

        // Forward corridor or immediate frontal overlap danger
        const inForwardCorridor = along > 0 && cross < minSep * 0.82 && dist < minSep + 48;
        const immediateOverlap = along > -3 && dist < minSep * 0.98;

        if (inForwardCorridor || immediateOverlap) {
          if (dist <= minSep) {
            capKt = 0;
            ac.taxiYielding = true;
            ac.yieldToCallsign = other.callsign;
            break;
          } else {
            const frac = Math.max(0, (dist - minSep) / 48);
            const scaledKt = env.taxiKt * frac;
            if (scaledKt < capKt) {
              capKt = scaledKt;
              if (scaledKt < 3.0) {
                ac.taxiYielding = true;
                ac.yieldToCallsign = other.callsign;
              }
            }
          }
        }
      }
      return capKt;
    }

    function wouldTaxiOverlap(ac, nextX, nextY) {
      if (!autoTaxiYield || ac.z > 2.5 || (ac.activeCommand !== 'TAXI' && ac.activeCommand !== 'LINEUP')) return null;
      const myR = getUnitRadiusM(ac);
      for (const other of aircraftMap.values()) {
        if (other.id === ac.id || other.z > 5.0) continue;
        const minSep = (myR + getUnitRadiusM(other) + 10) * 0.90;
        const curD = Math.hypot(other.x - ac.x, other.y - ac.y);
        const nextD = Math.hypot(other.x - nextX, other.y - nextY);
        if (nextD < minSep && nextD < curD - 0.01) {
          return other;
        }
      }
      return null;
    }

    // ========================================================================
    // AUTOMATIC LANDING / HIGH-SPEED RUNWAY COLLISION -> STOP & BURN (KAZA-KIRIM)
    // ========================================================================
    function triggerUnitCrash(unit) {
      unit.crashed = true;
      unit.activeCommand = 'CRASHED';
      unit.speedKt = 0;
      unit.z = 0;
      unit.vzMps = 0;
      unit.pitchDeg = 0;
      unit.bankDeg = 0;
      unit.verticalRateFpm = 0;
      unit.spline = null;
      unit.splineS = 0;
      unit.activeRoute = [];
      unit.routeIndex = 0;
      unit.aligningToSpline = false;
      unit.landingSettleActive = false;
      unit.isLandingPhase = false;
      unit.customSpeedKt = null;
      unit.orbitCenter = null;
      unit.holdAnchor = null;
      unit.linedUpRunway = null;
      unit.taxiYielding = false;
      unit.yieldToCallsign = '';
      unit.fireOn = true;
      unit.smokeOn = true;
    }

    function checkAllCollisions(prevPos) {
      const units = Array.from(aircraftMap.values());
      for (let i = 0; i < units.length; i++) {
        const ac = units[i];
        if (ac.crashed) continue;

        const p0 = prevPos.get(ac.id) || { x: ac.x, y: ac.y, z: ac.z };
        const movedDist = Math.hypot(ac.x - p0.x, ac.y - p0.y);
        const isVeh = isGroundVehicleUnit(ac.unitType);

        // Landing / takeoff / high-speed runway movement OR active ground taxi/lineup movement
        const isHighSpeedOrLanding = !isVeh && ac.activeCommand === 'FLY' &&
          (ac.isLandingPhase || ac.landingSettleActive || (ac.z <= 12 && ac.speedKt >= 25));
        const isMovingOnGround = ac.z <= 3.0 &&
          (ac.activeCommand === 'TAXI' || ac.activeCommand === 'LINEUP' || ac.activeCommand === 'FLY') &&
          (ac.speedKt >= 1.2 || movedDist >= 0.08);

        if (!isHighSpeedOrLanding && !isMovingOnGround) continue;

        const minZ = Math.min(p0.z, ac.z);
        if (minZ > 14.0) continue;

        const acCrashR = getCrashRadiusM(ac);

        for (let j = 0; j < units.length; j++) {
          if (i === j) continue;
          const other = units[j];
          if (other.z > 8.5) continue;

          const targetHeight = other.unitType === 'PERSON'
            ? 4.2
            : isGroundVehicleUnit(other.unitType)
            ? 6.8
            : 11.5;

          if (minZ > other.z + targetHeight) continue;

          // Slightly tighter physical contact threshold for ground taxiing vs landing impact
          const scaleFactor = isHighSpeedOrLanding ? 0.96 : 0.78;
          const hitDist = (acCrashR + getCrashRadiusM(other)) * scaleFactor;
          const seg = pointToSegmentClosest(other.x, other.y, p0.x, p0.y, ac.x, ac.y);

          if (seg.dist <= hitDist) {
            ac.x = seg.cx;
            ac.y = seg.cy;
            triggerUnitCrash(ac);
            if (!other.crashed) {
              triggerUnitCrash(other);
            } else {
              other.fireOn = true;
              other.smokeOn = true;
            }
            lastCrashEvent = {
              id: ++crashEventSeq,
              time: Date.now(),
              callsigns: [ac.callsign, other.callsign],
              reason: isHighSpeedOrLanding ? 'PİST ÇARPIŞMASI' : 'YER TAKSİ ÇARPIŞMASI',
              x: Math.round(ac.x),
              y: Math.round(ac.y)
            };
            break;
          }
        }
      }
    }

    // ========================================================================
    // 3D KINEMATICS STEPPER (WITH GUARANTEED ROUTE CAPTURE & AUTO-SLOWDOWN)
    // ========================================================================
    function stepAircraft(ac, dt) {
      const env = getEnvelope(ac);
      const prevZ = ac.z;

      // 0. CRASHED (Stopped dead and burning)
      if (ac.crashed || ac.activeCommand === 'CRASHED') {
        ac.speedKt = 0;
        ac.z = 0;
        ac.vzMps = 0;
        ac.pitchDeg = 0;
        ac.bankDeg = 0;
        ac.fireOn = true;
        ac.smokeOn = true;
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 0a. TOUCH AND GO: temas sonrası ~3 sn pistte gider, sonra yeniden kalkıp devam eder
      if (ac.touchGo && !env.isVehicle) {
        const tg = ac.touchGo;
        if (tg.phase === 'ARMED' && ac.z <= 0.6) {
          if (ac.isLandingPhase || ac.landingSettleActive) {
            tg.phase = 'ROLL';
            tg.t = 0;
          } else {
            ac.touchGo = null;
          }
        }
        if (ac.touchGo && tg.phase === 'ROLL') {
          tg.t += dt;
          ac.isLandingPhase = false;
          ac.landingSettleActive = false;
          ac.spline = null;
          ac.splineS = 0;
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.aligningToSpline = false;
          ac.z = 0;
          ac.vzMps = 0;
          ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 5 * dt);
          ac.pitchDeg += (0 - ac.pitchDeg) * Math.min(1, 5 * dt);
          const tgTargetKt = Math.max(env.touchdownKt || 100, env.rotateKt || 0);
          ac.speedKt += (tgTargetKt - ac.speedKt) * Math.min(1, 0.6 * dt);
          const tgStep = ac.speedKt * KT_TO_MPS * dt;
          ac.x += Math.cos(ac.headingRad) * tgStep;
          ac.y += Math.sin(ac.headingRad) * tgStep;
          if (Math.abs(ac.y) <= 28 || Math.abs(ac.y - (-210)) <= 28) {
            ac.x = Math.max(-1855, Math.min(1855, ac.x));
          }
          if (tg.t >= 3) {
            ac.touchGo = null;
            const tgWp = {
              id: 'TAG_CLIMB',
              label: 'TAG',
              x: ac.x + Math.cos(ac.headingRad) * 2600,
              y: ac.y + Math.sin(ac.headingRad) * 2600,
              z: AIRPORT.PATTERN_ALT_M,
              type: 'air'
            };
            ac.customSpeedKt = null;
            assignCommand(ac, 'FLY', [tgWp]);
          }
          finalizeMetrics(ac, prevZ, dt);
          return;
        }
      }

      // 0b. REALISTIC PUSHBACK (Backwards tail-first with Pushback Tug in front of nose!)
      if (ac.activeCommand === 'PUSHBACK' && ac.spline && ac.splineS < ac.spline.totalLen) {
        const sp = ac.spline;
        const remTotal = sp.totalLen - ac.splineS;
        const cur2D = evalSpline2D(sp.pieces, sp.totalLen, ac.splineS);
        const isTightCurve = Number.isFinite(cur2D.radius) && cur2D.radius < 45;
        let desiredKt = isTightCurve ? 3.2 : 4.8;
        if (remTotal < 16) {
          desiredKt = Math.max(1.6, desiredKt * (remTotal / 16));
        }
        if (ac.customSpeedKt !== null) {
          desiredKt = Math.max(0, Math.min(8, ac.customSpeedKt));
        }

        if (ac.speedKt < desiredKt) {
          ac.speedKt = Math.min(desiredKt, ac.speedKt + 3.2 * dt);
        } else {
          ac.speedKt = Math.max(desiredKt, ac.speedKt - 6.0 * dt);
        }

        const stepM = ac.speedKt * KT_TO_MPS * dt;
        const nextS = Math.min(sp.totalLen, ac.splineS + stepM);
        const next2D = evalSpline2D(sp.pieces, sp.totalLen, nextS);

        ac.splineS = nextS;
        ac.x = next2D.x;
        ac.y = next2D.y;
        ac.z = 0;
        ac.vzMps = 0;
        ac.pitchDeg = 0;
        ac.bankDeg = 0;

        // Nose faces OPPOSITE to backward pushback velocity vector (realistic tail-first articulated steering!)
        const targetNoseHdg = normalizeAngle(next2D.heading + Math.PI);
        const hDiff = angleDiff(targetNoseHdg, ac.headingRad);
        const maxYawStep = Math.max(0.28, (stepM / 11.0)) * 1.45;
        ac.headingRad = normalizeAngle(
          ac.headingRad + (Math.abs(hDiff) <= maxYawStep ? hDiff : Math.sign(hDiff) * maxYawStep)
        );

        // Update attached Pushback Tug + walking Headset Technician right beside nose gear!
        const typeMeta = AIRPORT.AIRCRAFT_TYPE_MAP[ac.aircraftType] || { lengthM: 36 };
        const noseDist = typeMeta.lengthM * 0.54 + 4.8;
        const leftX = Math.sin(ac.headingRad);
        const leftY = -Math.cos(ac.headingRad);
        ac.pbWalkDist = (ac.pbWalkDist || 0) + stepM;
        ac.pushbackActive = true;
        ac.tugPos = {
          x: Math.round((ac.x + Math.cos(ac.headingRad) * noseDist) * 10) / 10,
          y: Math.round((ac.y + Math.sin(ac.headingRad) * noseDist) * 10) / 10,
          headingRad: normalizeAngle(ac.headingRad + Math.PI)
        };
        ac.walkerPos = {
          x: Math.round((ac.x + Math.cos(ac.headingRad) * (noseDist + 1.4) + leftX * 4.6) * 10) / 10,
          y: Math.round((ac.y + Math.sin(ac.headingRad) * (noseDist + 1.4) + leftY * 4.6) * 10) / 10,
          headingRad: normalizeAngle(ac.headingRad + Math.PI - 0.35),
          walkPhase: Math.round(ac.pbWalkDist * 100) / 100
        };

        let passedIdx = 0;
        for (const st of sp.stations) {
          if (st.wpIndex >= 0 && ac.splineS >= st.s - 12) passedIdx = st.wpIndex + 1;
        }
        ac.routeIndex = Math.min(ac.activeRoute.length, passedIdx);

        if (ac.splineS >= sp.totalLen - 0.5) {
          ac.spline = null;
          ac.splineS = 0;
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.speedKt = 0;
          ac.customSpeedKt = null;
          ac.pushbackActive = false;
          ac.tugPos = null;
          ac.walkerPos = null;
          ac.activeCommand = 'IDLE';
        }
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 0c. HELICOPTER VERTICAL TAKEOFF / HOVER / VERTICAL LANDING / HOVER-TAXI TRANSLATION
      if (env.isHeli && (ac.activeCommand === 'HOVER' || ac.activeCommand === 'VLAND' || (ac.activeCommand === 'FLY' && ac.spline))) {
        if (ac.activeCommand === 'HOVER' || ac.activeCommand === 'VLAND') {
          ac.speedKt = Math.max(0, ac.speedKt - 22 * dt);
          if (ac.speedKt > 0.1) {
            const stepM = ac.speedKt * KT_TO_MPS * dt;
            ac.x += Math.cos(ac.headingRad) * stepM;
            ac.y += Math.sin(ac.headingRad) * stepM;
          }
          const goalZ = ac.activeCommand === 'VLAND' ? 0 : Math.max(0, ac.targetAirZ || 0);
          const dz = goalZ - ac.z;
          const maxVz = dz >= 0 ? (env.maxClimbMps || 5.2) : (env.maxDescentMps || 3.8);
          const desiredVz = Math.max(-maxVz, Math.min(maxVz, dz * 0.85));
          const dvz = desiredVz - (ac.vzMps || 0);
          ac.vzMps = (ac.vzMps || 0) + Math.max(-4.5 * dt, Math.min(4.5 * dt, dvz));
          ac.z = Math.max(0, ac.z + ac.vzMps * dt);

          ac.pitchDeg += (0 - ac.pitchDeg) * Math.min(1, 5 * dt);
          ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 5 * dt);

          if (goalZ <= 0.1 && ac.z <= 0.15) {
            ac.z = 0;
            ac.vzMps = 0;
            ac.speedKt = 0;
            ac.pitchDeg = 0;
            ac.bankDeg = 0;
            ac.heliHoverTaxiMode = false;
            ac.activeCommand = 'IDLE';
          }
          finalizeMetrics(ac, prevZ, dt);
          return;
        }

        if (ac.activeCommand === 'FLY' && ac.spline && ac.splineS < ac.spline.totalLen) {
          const sp = ac.spline;
          const remTotal = sp.totalLen - ac.splineS;
          const cur2D = evalSpline2D(sp.pieces, sp.totalLen, ac.splineS);
          const isLowHoverTaxi = (ac.targetAirZ || ac.z) <= 45;
          let desiredKt = isLowHoverTaxi ? (env.hoverTaxiKt || 26) : (env.cruiseKt || 120);

          if (Number.isFinite(cur2D.radius) && cur2D.radius < 110) {
            desiredKt = Math.min(desiredKt, Math.max(14, cur2D.maxTurnKt));
          }
          const brakeDist = isLowHoverTaxi ? 90 : 320;
          if (remTotal < brakeDist) {
            desiredKt = Math.min(desiredKt, Math.max(5.5, desiredKt * (remTotal / brakeDist)));
          }
          if (ac.customSpeedKt !== null) {
            desiredKt = Math.max(0, Math.min(env.sliderMaxKt, ac.customSpeedKt));
            if (remTotal < 45 && desiredKt > 10) desiredKt = 10;
          }

          if (ac.speedKt < desiredKt) {
            ac.speedKt = Math.min(desiredKt, ac.speedKt + 12 * dt);
          } else {
            ac.speedKt = Math.max(desiredKt, ac.speedKt - 22 * dt);
          }

          const stepM = ac.speedKt * KT_TO_MPS * dt;
          const nextS = Math.min(sp.totalLen, ac.splineS + stepM);
          const next2D = evalSpline2D(sp.pieces, sp.totalLen, nextS);
          ac.splineS = nextS;
          ac.x = next2D.x;
          ac.y = next2D.y;

          const hDiff = angleDiff(next2D.heading, ac.headingRad);
          const maxYaw = 1.45 * dt;
          ac.headingRad = normalizeAngle(ac.headingRad + (Math.abs(hDiff) <= maxYaw ? hDiff : Math.sign(hDiff) * maxYaw));

          const goalZ = Math.max(2, ac.targetAirZ || ac.z || 30);
          const dz = goalZ - ac.z;
          const maxVz = dz >= 0 ? (env.maxClimbMps || 5.2) : (env.maxDescentMps || 3.8);
          const desiredVz = Math.max(-maxVz, Math.min(maxVz, dz * 0.85));
          const dvz = desiredVz - (ac.vzMps || 0);
          ac.vzMps = (ac.vzMps || 0) + Math.max(-4.5 * dt, Math.min(4.5 * dt, dvz));
          ac.z = Math.max(0.5, ac.z + ac.vzMps * dt);

          const targetPitch = -Math.min(8.5, ac.speedKt * 0.085);
          ac.pitchDeg += (targetPitch - ac.pitchDeg) * Math.min(1, 4.2 * dt);

          const vMps = ac.speedKt * KT_TO_MPS;
          let targetBank = 0;
          if (Math.abs(next2D.curvature) > 0.0001 && ac.speedKt > 8) {
            const idealBank = (Math.atan((vMps * vMps * Math.abs(next2D.curvature)) / GRAVITY) * 180) / Math.PI;
            targetBank = next2D.dir * Math.min(env.maxBankDeg || 20, idealBank);
          }
          ac.bankDeg += (targetBank - ac.bankDeg) * Math.min(1, 4.5 * (env.rollMul || 1) * dt);

          let passedIdx = 0;
          for (const st of sp.stations) {
            if (st.wpIndex >= 0 && ac.splineS >= st.s - 15) passedIdx = st.wpIndex + 1;
          }
          ac.routeIndex = Math.min(ac.activeRoute.length, passedIdx);

          if (ac.splineS >= sp.totalLen - 0.8) {
            ac.spline = null;
            ac.splineS = 0;
            ac.activeRoute = [];
            ac.routeIndex = 0;
            ac.activeCommand = 'HOVER';
          }
          finalizeMetrics(ac, prevZ, dt);
          return;
        }
      }

      // 1. IDLE or GROUND HOLD
      if (ac.activeCommand === 'IDLE' || (ac.activeCommand === 'HOLD' && ac.holdAnchor && ac.holdAnchor.groundHold)) {
        ac.speedKt = Math.max(0, ac.speedKt - 18 * dt);
        ac.vzMps = 0;
        ac.taxiYielding = false;
        ac.yieldToCallsign = '';
        ac.isLandingPhase = false;
        ac.pitchDeg += (0 - ac.pitchDeg) * Math.min(1, 5 * dt);
        ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 5 * dt);
        if (ac.speedKt > 0.1) {
          const stepM = ac.speedKt * KT_TO_MPS * dt;
          ac.x += Math.cos(ac.headingRad) * stepM;
          ac.y += Math.sin(ac.headingRad) * stepM;
        }
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 2. FOLLOWING EXACT FILLET SPLINE ROUTE (GUARANTEED CAPTURE + ZERO OVERSHOOT!)
      if (ac.spline && ac.splineS < ac.spline.totalLen) {
        const sp = ac.spline;
        const remTotal = sp.totalLen - ac.splineS;
        const cur2D = evalSpline2D(sp.pieces, sp.totalLen, ac.splineS);
        const altGuide = evalDesiredAltitude(sp.stations, ac.splineS, env, ac.speedKt);
        const isTaxiLike = ac.activeCommand === 'TAXI' || ac.activeCommand === 'LINEUP' || env.isVehicle;
        const isGroundMode = ac.z <= 2.5 || isTaxiLike;

        ac.isLandingPhase = !isTaxiLike && (
          altGuide.hasLandingTarget ||
          altGuide.phase === 'APPROACH' ||
          altGuide.phase === 'ROLLOUT'
        );

        const upcomingTurnLimitKt = Math.min(
          cur2D.maxTurnKt,
          computeCurveBrakingLimitKt(sp.pieces, ac.splineS, isGroundMode)
        );

        // Compute dynamic capture slowdown when aligning from an off-axis heading
        let captureSpeedLimitKt = Infinity;
        let captureTargetWp = null;
        let captureDistM = 0;
        let captureDiff = 0;
        let captureToAng = ac.headingRad;

        if (ac.aligningToSpline) {
          captureTargetWp = ac.activeRoute.length > 0
            ? ac.activeRoute[Math.min(ac.routeIndex, ac.activeRoute.length - 1)]
            : evalSpline2D(sp.pieces, sp.totalLen, Math.min(sp.totalLen, ac.splineS + (isGroundMode ? 24 : 180)));

          captureDistM = Math.hypot(captureTargetWp.x - ac.x, captureTargetWp.y - ac.y);
          captureToAng = Math.atan2(captureTargetWp.y - ac.y, captureTargetWp.x - ac.x);
          captureDiff = angleDiff(captureToAng, ac.headingRad);
          const absDiff = Math.abs(captureDiff);

          if (isGroundMode) {
            if (absDiff > 0.85 || captureDistM < 38) {
              captureSpeedLimitKt = env.isVehicle ? 2.8 : 3.4;
            } else {
              captureSpeedLimitKt = env.isVehicle ? 5.5 : 5.2;
            }
          } else {
            // Exact geometric radius required to hit captureTargetWp without overshooting!
            let reqR;
            if (absDiff <= Math.PI * 0.5) {
              reqR = captureDistM / Math.max(0.18, 2 * Math.sin(absDiff));
            } else {
              reqR = Math.min(captureDistM * 0.36, (env.idealTurnRadiusM || 250) * 0.58);
            }
            reqR = Math.max(46, Math.min(env.idealTurnRadiusM || 280, reqR));
            const maxBankRad = ((env.maxManeuverBankDeg || 36) * Math.PI) / 180;
            const maxV_mps = Math.sqrt(reqR * GRAVITY * Math.tan(maxBankRad));
            captureSpeedLimitKt = Math.max(42, Math.min(env.patternTurnKt || 125, maxV_mps / KT_TO_MPS));
          }
        }

        let desiredKt = env.taxiKt;
        let accelKtPerSec = 9;
        let decelKtPerSec = 18;

        if (ac.aligningToSpline && isGroundMode) {
          desiredKt = captureSpeedLimitKt;
          accelKtPerSec = 6.5;
          decelKtPerSec = 24;
        } else if (ac.aligningToSpline && !isGroundMode) {
          desiredKt = Math.min(captureSpeedLimitKt, upcomingTurnLimitKt);
          accelKtPerSec = 9;
          decelKtPerSec = 48; // Strong speedbrakes to guarantee tight turn capture!
        } else if (isTaxiLike) {
          const baseGroundKt = ac.activeCommand === 'LINEUP' ? Math.min(env.taxiKt, 13) : env.taxiKt;
          desiredKt = Math.min(baseGroundKt, upcomingTurnLimitKt);
          if (remTotal < 44) {
            desiredKt = Math.min(desiredKt, Math.max(Math.min(3.0, baseGroundKt), baseGroundKt * (remTotal / 44)));
          }
          accelKtPerSec = 6.8;
          decelKtPerSec = 20;
        } else {
          const hasFutureAir = sp.stations.some((st) => st.s > ac.splineS + 5 && st.z > 5);
          if (altGuide.phase === 'TAKEOFF_ROLL') {
            desiredKt = Math.min(env.liftoffKt, upcomingTurnLimitKt);
            accelKtPerSec = ac.rules === 'VFR' ? 10.5 : 13.0;
          } else if (altGuide.phase === 'CLIMB') {
            desiredKt = Math.min(env.climbKt, upcomingTurnLimitKt);
            accelKtPerSec = 8.5;
            decelKtPerSec = 36;
          } else if (altGuide.hasLandingTarget && ac.z > 0.6) {
            const distTD = Math.max(25, altGuide.distToTouchdown > 0 ? altGuide.distToTouchdown : remTotal);
            const grad = ac.z / distTD;
            let baseAppKt = env.cruiseKt;
            if (distTD < 520 || ac.z < 24) {
              baseAppKt = env.touchdownKt;
            } else if (distTD < 3800) {
              const tApp = (distTD - 520) / 3280;
              baseAppKt = env.touchdownKt + (env.approachKt - env.touchdownKt) * Math.min(1, tApp * 1.35);
            }
            const comfortSinkMps = (env.maxDescentMps || 5.8) * 1.06;
            const sinkCoupledKt = grad > 0.045 ? (comfortSinkMps / grad) / KT_TO_MPS : Infinity;
            desiredKt = Math.max(
              Math.min(env.minAirKt * 0.85, upcomingTurnLimitKt),
              Math.min(baseAppKt, upcomingTurnLimitKt, sinkCoupledKt)
            );
            accelKtPerSec = 7.5;
            decelKtPerSec = 38;
          } else if (altGuide.phase === 'APPROACH' || altGuide.phase === 'DESCENT') {
            desiredKt = ac.z < 20 ? env.touchdownKt : Math.min(env.approachKt, upcomingTurnLimitKt);
            accelKtPerSec = 7.5;
            decelKtPerSec = 36;
          } else if ((altGuide.phase === 'GROUND' || altGuide.phase === 'ROLLOUT') && !hasFutureAir && ac.z <= 2.0) {
            const rolloutRefM = Math.max(40, sp.rolloutSpanM || 450);
            const vTdMps = (env.touchdownKt || 110) * KT_TO_MPS;
            const nomBrakeMps2 = (vTdMps * vTdMps) / (2 * rolloutRefM);
            const kinMps = Math.sqrt(Math.max(0, 2 * nomBrakeMps2 * remTotal));
            const kinKt = kinMps / KT_TO_MPS;
            const minCreepKt = remTotal > 18 ? Math.min(9, env.taxiKt * 0.6) : Math.max(3.5, 8 * (remTotal / 18));
            desiredKt = Math.min(upcomingTurnLimitKt, Math.max(minCreepKt, kinKt));

            const curMps = ac.speedKt * KT_TO_MPS;
            const reqBrakeMps2 = (curMps * curMps) / (2 * Math.max(1.2, remTotal));
            decelKtPerSec = Math.max(12, (reqBrakeMps2 / KT_TO_MPS) * 1.15);
            accelKtPerSec = 5;
          } else if (altGuide.phase === 'GROUND' && hasFutureAir) {
            desiredKt = Math.min(env.rotateKt, upcomingTurnLimitKt);
            accelKtPerSec = 13.0;
          } else {
            // Terminal alan hız kademesi: 2200 FT üstünde seyir hızı, 1500 FT ve altında pattern hızı,
            // arası yumuşak geçiş. Yavaşlama/hızlanma gerçekçi (1-2.5 kt/sn); sadece dönüş limiti
            // gerektiriyorsa sert frenleme uygulanır.
            const altFtNow = ac.z * M_TO_FT;
            const tAlt = Math.max(0, Math.min(1, (altFtNow - 1500) / 700));
            const patternKt = Math.min(env.cruiseKt, env.patternTurnKt || env.cruiseKt);
            const scheduleKt = patternKt + (env.cruiseKt - patternKt) * tAlt;
            desiredKt = Math.min(scheduleKt, upcomingTurnLimitKt);
            accelKtPerSec = 2.2;
            decelKtPerSec = upcomingTurnLimitKt < scheduleKt ? 40 : 2.4;
          }
        }

        // Manual speed slider still respects curve/capture safety slowdown so aircraft never leaves the drawn path!
        if (ac.customSpeedKt !== null) {
          const hasFutureAir = sp.stations.some((st) => st.s > ac.splineS + 5 && st.z > 5);
          if ((altGuide.phase === 'ROLLOUT' || (altGuide.phase === 'GROUND' && !hasFutureAir)) && ac.z <= 2.0 && ac.activeCommand === 'FLY') {
            // Autobrakes override slider on landing rollout
          } else if (altGuide.hasLandingTarget && ac.z > 1.0) {
            const distTD = Math.max(20, altGuide.distToTouchdown > 0 ? altGuide.distToTouchdown : remTotal);
            const maxPhysSink = (env.maxDescentMps || 6.0) * 2.25;
            const maxLandableKt = Math.max(
              env.touchdownKt * 0.9,
              ((maxPhysSink / Math.max(0.025, ac.z / distTD)) / KT_TO_MPS) * 0.92
            );
            desiredKt = Math.min(ac.customSpeedKt, maxLandableKt, upcomingTurnLimitKt, captureSpeedLimitKt);
            decelKtPerSec = Math.max(decelKtPerSec, 42);
          } else {
            const manualRaw = ac.z > 3 ? Math.max(20, ac.customSpeedKt) : Math.max(0, ac.customSpeedKt);
            desiredKt = Math.min(manualRaw, upcomingTurnLimitKt, captureSpeedLimitKt);
            if (isTaxiLike && remTotal < 18 && desiredKt > 6) {
              desiredKt = 6;
            }
            decelKtPerSec = Math.max(decelKtPerSec, isGroundMode ? 22 : 44);
          }
        }

        // Ground Taxi Anti-Overlap Separation Cap!
        if (isTaxiLike && ac.z <= 2.5) {
          const trafficCapKt = computeTaxiSeparationCap(ac, env);
          if (trafficCapKt < desiredKt) {
            desiredKt = trafficCapKt;
            decelKtPerSec = Math.max(decelKtPerSec, 28);
          }
        }

        accelKtPerSec *= (env.accelMul || 1);
        decelKtPerSec *= (env.decelMul || 1);
        if (ac.speedKt < desiredKt) {
          ac.speedKt = Math.min(desiredKt, ac.speedKt + accelKtPerSec * dt);
        } else {
          ac.speedKt = Math.max(desiredKt, ac.speedKt - decelKtPerSec * dt);
        }

        const stepM = ac.speedKt * KT_TO_MPS * dt;

        if (ac.aligningToSpline) {
          const isGround = isGroundMode;
          const absDiff = Math.abs(captureDiff);

          // Check if we already clipped/reached the current target waypoint while turning
          const wpCaptureR = isGround ? 8.5 : Math.max(36, ac.speedKt * KT_TO_MPS * 0.55);
          if (captureDistM <= wpCaptureR && ac.activeRoute.length > 0 && ac.routeIndex < ac.activeRoute.length - 1) {
            ac.routeIndex++;
            const remRoute = ac.activeRoute.slice(ac.routeIndex);
            const reSpline = buildFilletPath(
              { x: ac.x, y: ac.y, z: isGround ? 0 : ac.z, type: isGround ? 'ground' : 'air' },
              remRoute,
              isTaxiLike,
              env
            );
            if (reSpline && reSpline.totalLen > (isGround ? 3 : 15)) {
              ac.activeRoute = remRoute;
              ac.routeIndex = 0;
              ac.spline = reSpline;
              ac.splineS = 0;
              const nextTan = evalSpline2D(reSpline.pieces, reSpline.totalLen, 0).heading;
              ac.aligningToSpline = Math.abs(angleDiff(nextTan, ac.headingRad)) > 0.11;
            }
            finalizeMetrics(ac, prevZ, dt);
            return;
          }

          if (isGround) {
            // Crisp ground nosewheel turn without drifting off asphalt
            const minWheelR = env.isVehicle
              ? 2.2
              : Math.max(4.5, Math.min((env.taxiFilletRadiusM || 15) * 0.42, captureDistM * 0.28));
            const maxWheelTurn = stepM > 0.002
              ? Math.max(stepM / minWheelR, Math.min(1.15, absDiff * 2.2) * dt)
              : 0;
            const nextHdg = normalizeAngle(
              ac.headingRad + (absDiff <= maxWheelTurn ? captureDiff : Math.sign(captureDiff) * maxWheelTurn)
            );
            const nextX = ac.x + Math.cos(nextHdg) * stepM;
            const nextY = ac.y + Math.sin(nextHdg) * stepM;

            const blocker = isTaxiLike ? wouldTaxiOverlap(ac, nextX, nextY) : null;
            if (blocker) {
              ac.speedKt = 0;
              ac.taxiYielding = true;
              ac.yieldToCallsign = blocker.callsign;
            } else if (stepM > 0.002) {
              ac.headingRad = nextHdg;
              ac.x = nextX;
              ac.y = nextY;
            }
            ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 6 * dt);
          } else {
            // Coordinated high-authority airborne turn with guaranteed waypoint capture
            const maxCapBank = env.maxManeuverBankDeg || 36;
            const desiredBank = Math.max(-maxCapBank, Math.min(maxCapBank, (captureDiff / 0.26) * maxCapBank));
            const maxRollStep = 34.0 * (env.rollMul || 1) * dt;
            const dBank = desiredBank - ac.bankDeg;
            ac.bankDeg += Math.abs(dBank) <= maxRollStep ? dBank : Math.sign(dBank) * maxRollStep;

            const vMps = Math.max(18, ac.speedKt * KT_TO_MPS);
            const coordOmega = (GRAVITY * Math.tan((ac.bankDeg * Math.PI) / 180)) / vMps;
            const minTurnR = (vMps * vMps) / (GRAVITY * Math.tan((maxCapBank * Math.PI) / 180));

            let omega = coordOmega;
            // Anti-orbit capture guarantee if waypoint is very close
            if (absDiff > 0.08 && captureDistM < minTurnR * 2.25) {
              const boostOmega = Math.min(0.68, absDiff * 1.75);
              if (Math.abs(omega) < boostOmega || Math.sign(omega) !== Math.sign(captureDiff)) {
                omega = Math.sign(captureDiff) * boostOmega;
              }
            }
            const dHdg = Math.abs(omega * dt) > absDiff ? captureDiff : omega * dt;
            if (stepM > 0.01) {
              ac.headingRad = normalizeAngle(ac.headingRad + dHdg);
              ac.x += Math.cos(ac.headingRad) * stepM;
              ac.y += Math.sin(ac.headingRad) * stepM;
            }
          }

          // Recompute alignment error after moving
          const newToAng = Math.atan2(captureTargetWp.y - ac.y, captureTargetWp.x - ac.x);
          const newAbsDiff = Math.abs(angleDiff(newToAng, ac.headingRad));
          const newDist = Math.hypot(captureTargetWp.x - ac.x, captureTargetWp.y - ac.y);

          const curAltGuide = evalDesiredAltitude(sp.stations, ac.splineS, env, ac.speedKt);
          stepVerticalPhysics(ac, curAltGuide, env, dt);

          // Lock cleanly onto the exact C1 drawn spline the instant nose points to the waypoint!
          if (newAbsDiff < (isGround ? 0.06 : 0.065) || newDist < (isGround ? 6.5 : 32)) {
            let startIdx = Math.min(ac.routeIndex, Math.max(0, ac.activeRoute.length - 1));
            if (newDist < (isGround ? 6.5 : 32) && startIdx < ac.activeRoute.length - 1) {
              startIdx++;
            }
            const remRoute = ac.activeRoute.slice(startIdx);
            const reSpline = buildFilletPath(
              { x: ac.x, y: ac.y, z: isGround ? 0 : ac.z, type: isGround ? 'ground' : 'air' },
              remRoute,
              isTaxiLike,
              env
            );
            if (reSpline && reSpline.totalLen > (isGround ? 2.5 : 14)) {
              ac.activeRoute = remRoute;
              ac.routeIndex = 0;
              ac.spline = reSpline;
              ac.splineS = 0;
              ac.aligningToSpline = false;
            } else {
              ac.aligningToSpline = false;
              ac.splineS = sp.totalLen;
            }
          }
        } else {
          // Riding strictly on the exact C1 tangent fillet spline (0.0m lateral deviation!)
          const nextSplineS = Math.min(sp.totalLen, ac.splineS + stepM);
          const next2D = evalSpline2D(sp.pieces, sp.totalLen, nextSplineS);

          const blocker = isTaxiLike ? wouldTaxiOverlap(ac, next2D.x, next2D.y) : null;
          if (blocker) {
            ac.speedKt = 0;
            ac.taxiYielding = true;
            ac.yieldToCallsign = blocker.callsign;
          } else {
            ac.splineS = nextSplineS;
            const nextAltGuide = evalDesiredAltitude(sp.stations, ac.splineS, env, ac.speedKt);

            ac.x = next2D.x;
            ac.y = next2D.y;

            if (nextAltGuide.phase === 'ROLLOUT' && ac.z <= 2.0) {
              if (Math.abs(ac.y) <= 28 || Math.abs(ac.y - (-210)) <= 28) {
                ac.x = Math.max(-1855, Math.min(1855, ac.x));
              }
            }

            stepVerticalPhysics(ac, nextAltGuide, env, dt);

            if (stepM > 0.001) {
              const hDiff = angleDiff(next2D.heading, ac.headingRad);
              const pathOmega = Number.isFinite(next2D.radius) && next2D.radius > 1
                ? (ac.speedKt * KT_TO_MPS) / next2D.radius
                : 0;
              const maxTrackRate = Math.max(2.6, pathOmega * 1.85) * dt;
              ac.headingRad += Math.abs(hDiff) <= maxTrackRate ? hDiff : Math.sign(hDiff) * maxTrackRate;
            }

            const vMps = ac.speedKt * KT_TO_MPS;
            const rollLeadS = Math.min(sp.totalLen, ac.splineS + vMps * 1.3);
            const lead2D = evalSpline2D(sp.pieces, sp.totalLen, rollLeadS);
            const activeCurv = Math.abs(next2D.curvature) > 0.0001
              ? next2D
              : (Math.abs(lead2D.curvature) > 0.0001 ? { ...lead2D, curvature: lead2D.curvature * 0.65 } : next2D);

            let targetBank = 0;
            if (!env.isVehicle && ac.z > 3.5 && Math.abs(activeCurv.curvature) > 0.00005) {
              const idealBankRad = Math.atan((vMps * vMps * Math.abs(activeCurv.curvature)) / GRAVITY);
              targetBank = activeCurv.dir * Math.min(env.maxManeuverBankDeg || 35, (idealBankRad * 180) / Math.PI);
            }
            const maxRollStep = 24.0 * (env.rollMul || 1) * dt;
            const dBank = targetBank - ac.bankDeg;
            ac.bankDeg += Math.abs(dBank) <= maxRollStep ? dBank : Math.sign(dBank) * maxRollStep;
          }
        }

        let passedIdx = 0;
        for (const st of sp.stations) {
          if (st.wpIndex >= 0 && ac.splineS >= st.s - 18) {
            passedIdx = st.wpIndex + 1;
          }
        }
        ac.routeIndex = Math.min(ac.activeRoute.length, passedIdx);

        if (ac.splineS >= sp.totalLen - 0.6) {
          const finalRouteTargetZ = ac.activeRoute.length > 0 ? ac.activeRoute[ac.activeRoute.length - 1].z : ac.z;
          const wasLineup = ac.activeCommand === 'LINEUP';
          const luRwyId = ac.lineupTargetRunway;
          const luHdg = ac.lineupFinalHeading;

          ac.spline = null;
          ac.splineS = 0;
          ac.activeRoute = [];
          ac.routeIndex = 0;
          ac.aligningToSpline = false;

          if (wasLineup) {
            const rwyObj = DEPARTURE_RUNWAYS[luRwyId];
            if (rwyObj) ac.y = rwyObj.rwyY;
            if (typeof luHdg === 'number') ac.headingRad = luHdg;
            ac.z = 0;
            ac.vzMps = 0;
            ac.speedKt = 0;
            ac.customSpeedKt = null;
            ac.pitchDeg = 0;
            ac.bankDeg = 0;
            ac.linedUpRunway = luRwyId || ac.departureRunway;
            ac.lineupTargetRunway = null;
            ac.lineupFinalHeading = null;
            ac.activeCommand = 'IDLE';
          } else if (ac.activeCommand === 'TAXI' || env.isVehicle || (ac.activeCommand === 'FLY' && finalRouteTargetZ <= 1.0 && ac.z <= 4.0)) {
            if (Math.abs(ac.y) <= 28 || Math.abs(ac.y - (-210)) <= 28) {
              ac.x = Math.max(-1855, Math.min(1855, ac.x));
            }
            ac.z = 0;
            ac.vzMps = 0;
            ac.speedKt = 0;
            ac.customSpeedKt = null;
            ac.pitchDeg = 0;
            ac.bankDeg = 0;
            ac.isLandingPhase = false;
            ac.activeCommand = 'IDLE';
          } else if (ac.activeCommand === 'FLY' && finalRouteTargetZ <= 1.0 && ac.z > 4.0) {
            ac.targetAirZ = 0;
            ac.landingSettleActive = true;
            ac.isLandingPhase = true;
          } else if (ac.activeCommand === 'ORBIT_L' || ac.activeCommand === 'ORBIT_R') {
            const dir = ac.activeCommand === 'ORBIT_L' ? -1 : 1;
            const r = orbitRadiusFor90(ac, env);
            const perpAngle = ac.headingRad + dir * (Math.PI / 2);
            ac.orbitCenter = {
              x: ac.x + Math.cos(perpAngle) * r,
              y: ac.y + Math.sin(perpAngle) * r,
              z: Math.max(ac.z, finalRouteTargetZ || 180),
              radius: r,
              dir
            };
          } else if (ac.activeCommand === 'HOLD') {
            startRacetrackHold(ac, env);
          } else {
            ac.targetAirZ = Math.max(90, finalRouteTargetZ || ac.z);
            ac.isLandingPhase = false;
          }
        }

        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 2b. FALLBACK FLARE SETTLE
      if (ac.activeCommand === 'FLY' && ac.landingSettleActive && !env.isVehicle) {
        ac.isLandingPhase = true;
        ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 5 * dt);
        if (ac.z > 0.2) {
          const flareSpd = Math.max(env.minAirKt * 0.88, env.touchdownKt * 0.92);
          ac.speedKt = Math.max(flareSpd, ac.speedKt - 18 * dt);
          stepVerticalPhysics(
            ac,
            { desiredZ: 0, distToStationEnd: Math.max(30, ac.z * 7), targetEndZ: 0, phase: 'APPROACH', hasLandingTarget: true, distToTouchdown: Math.max(30, ac.z * 7) },
            env,
            dt
          );
        } else {
          ac.z = 0;
          ac.vzMps = 0;
          ac.pitchDeg += (0 - ac.pitchDeg) * Math.min(1, 5 * dt);
          ac.speedKt = Math.max(0, ac.speedKt - 22 * dt);
        }
        const stepM = ac.speedKt * KT_TO_MPS * dt;
        ac.x += Math.cos(ac.headingRad) * stepM;
        ac.y += Math.sin(ac.headingRad) * stepM;
        if (Math.abs(ac.y) <= 28 || Math.abs(ac.y - (-210)) <= 28) {
          ac.x = Math.max(-1855, Math.min(1855, ac.x));
        }
        if (ac.z <= 0.05 && ac.speedKt <= 0.5) {
          ac.z = 0;
          ac.speedKt = 0;
          ac.customSpeedKt = null;
          ac.landingSettleActive = false;
          ac.isLandingPhase = false;
          ac.activeCommand = 'IDLE';
        }
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 3. CONTINUOUS FLIGHT AFTER FINISHING WAYPOINTS
      if (ac.activeCommand === 'FLY' && ac.z > 0.5 && !env.isVehicle) {
        ac.isLandingPhase = false;
        const targetSpd = ac.customSpeedKt !== null ? Math.max(20, ac.customSpeedKt) : env.cruiseKt;
        ac.speedKt += (targetSpd - ac.speedKt) * Math.min(1, 2.2 * dt);
        ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 3.8 * dt);
        const stepM = ac.speedKt * KT_TO_MPS * dt;
        ac.x += Math.cos(ac.headingRad) * stepM;
        ac.y += Math.sin(ac.headingRad) * stepM;

        const goalZ = ac.targetAirZ > 2 ? ac.targetAirZ : ac.z;
        stepVerticalPhysics(ac, { desiredZ: goalZ, distToStationEnd: 0, targetEndZ: goalZ, phase: 'CRUISE' }, env, dt);
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 4. CONTINUOUS 360° LEFT OR RIGHT ORBIT
      if ((ac.activeCommand === 'ORBIT_L' || ac.activeCommand === 'ORBIT_R' || ac.activeCommand === 'ORBIT') && ac.orbitCenter && !env.isVehicle) {
        ac.isLandingPhase = false;
        const oc = ac.orbitCenter;
        const maxOrbSpd = Math.sqrt(oc.radius * GRAVITY * Math.tan(((env.maxBankDeg || 28) * Math.PI) / 180)) / KT_TO_MPS;
        const rawTargetSpd = ac.customSpeedKt !== null ? Math.max(20, ac.customSpeedKt) : env.patternTurnKt;
        const targetSpd = Math.min(rawTargetSpd, maxOrbSpd * 1.05);
        ac.speedKt += (targetSpd - ac.speedKt) * Math.min(1, 2.0 * dt);
        const speedMps = ac.speedKt * KT_TO_MPS;
        const angularVel = (speedMps / oc.radius) * oc.dir;
        const radialAngle = Math.atan2(ac.y - oc.y, ac.x - oc.x) + angularVel * dt;

        ac.x = oc.x + Math.cos(radialAngle) * oc.radius;
        ac.y = oc.y + Math.sin(radialAngle) * oc.radius;
        stepVerticalPhysics(ac, { desiredZ: oc.z, distToStationEnd: 0, targetEndZ: oc.z, phase: 'CRUISE' }, env, dt);
        ac.headingRad = normalizeAngle(radialAngle + (Math.PI / 2) * oc.dir);
        const idealOrbBank = ((Math.atan((speedMps * speedMps) / (oc.radius * GRAVITY)) * 180) / Math.PI) * oc.dir;
        const dBank = idealOrbBank - ac.bankDeg;
        const maxRoll = 16.0 * (env.rollMul || 1) * dt;
        ac.bankDeg += Math.abs(dBank) <= maxRoll ? dBank : Math.sign(dBank) * maxRoll;
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 5a. HAVADA SABİT HOLD: yavaşla ve dur
      if (ac.activeCommand === 'HOLD' && ac.holdAnchor && ac.holdAnchor.airFreeze && !env.isVehicle) {
        ac.isLandingPhase = false;
        ac.speedKt = Math.max(0, ac.speedKt - 30 * dt);
        const frStep = ac.speedKt * KT_TO_MPS * dt;
        ac.x += Math.cos(ac.headingRad) * frStep;
        ac.y += Math.sin(ac.headingRad) * frStep;
        ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 3.8 * dt);
        const frZ = ac.holdAnchor.z > 2 ? ac.holdAnchor.z : ac.z;
        stepVerticalPhysics(ac, { desiredZ: frZ, distToStationEnd: 0, targetEndZ: frZ, phase: 'CRUISE' }, env, dt);
        finalizeMetrics(ac, prevZ, dt);
        return;
      }

      // 5. AIRBORNE RACETRACK HOLD
      if (ac.activeCommand === 'HOLD' && ac.holdAnchor && !ac.holdAnchor.groundHold && !env.isVehicle) {
        ac.isLandingPhase = false;
        const h = ac.holdAnchor;
        const targetSpd = ac.customSpeedKt !== null ? Math.max(20, ac.customSpeedKt) : env.patternTurnKt;
        ac.speedKt += (targetSpd - ac.speedKt) * Math.min(1, 2.2 * dt);
        const stepM = ac.speedKt * KT_TO_MPS * dt;
        const turnRate = stepM / h.radius;

        if (h.phase === 'TURN_OUTBOUND' || h.phase === 'TURN_INBOUND') {
          const dAng = Math.min(Math.PI - h.turnProgress, turnRate);
          ac.headingRad = normalizeAngle(ac.headingRad + dAng);
          h.turnProgress += dAng;
          ac.x += Math.cos(ac.headingRad) * stepM;
          ac.y += Math.sin(ac.headingRad) * stepM;
          ac.bankDeg += (21 - ac.bankDeg) * Math.min(1, 4 * dt);
          if (h.turnProgress >= Math.PI - 0.001) {
            h.turnProgress = 0;
            h.legProgressM = 0;
            if (h.phase === 'TURN_OUTBOUND') {
              ac.headingRad = normalizeAngle(h.inboundRad + Math.PI);
              h.phase = 'OUTBOUND';
            } else {
              ac.headingRad = normalizeAngle(h.inboundRad);
              h.phase = 'INBOUND';
            }
          }
        } else {
          ac.x += Math.cos(ac.headingRad) * stepM;
          ac.y += Math.sin(ac.headingRad) * stepM;
          h.legProgressM += stepM;
          ac.bankDeg += (0 - ac.bankDeg) * Math.min(1, 4 * dt);
          if (h.legProgressM >= h.legLenM) {
            h.legProgressM = 0;
            h.turnProgress = 0;
            h.phase = h.phase === 'OUTBOUND' ? 'TURN_INBOUND' : 'TURN_OUTBOUND';
          }
        }
        stepVerticalPhysics(ac, { desiredZ: h.z, distToStationEnd: 0, targetEndZ: h.z, phase: 'CRUISE' }, env, dt);
        finalizeMetrics(ac, prevZ, dt);
      }
    }

    function finalizeMetrics(ac, prevZ, dt) {
      ac.headingRad = normalizeAngle(ac.headingRad);
      ac.magHeading = Math.round(AIRPORT.vectorToMagHeading(Math.cos(ac.headingRad), Math.sin(ac.headingRad)));
      if (dt > 0.0001) {
        const dzMps = (ac.z - prevZ) / dt;
        const rawFpm = dzMps * M_TO_FT * 60;
        ac.verticalRateFpm = Math.abs(rawFpm) < 35 ? 0 : Math.round(rawFpm / 50) * 50;
      }
    }

    function loadDefaultScenario() {
      aircraftMap.clear();
      commandUndoStack.length = 0;
      usedCallsigns.clear();
      nextAcSeq = 10;
      lastCrashEvent = null;
      // Rastgele ATIS
      const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
      atis.windDir = atis.liveWindDir = rnd(1, 36) * 10;
      atis.windSpeed = atis.liveWindSpeed = rnd(0, 30);
      atis.windGustSpeed = atis.windSpeed + 10;
      atis.temp = rnd(0, 30);
      atis.dewPoint = rnd(0, atis.temp);
      atis.qnh = rnd(990, 1120);
      const TYPES = ['GLF4', 'GLF5', 'BE20', 'BE40', 'DH8D', 'C172'];
      // Meydan planı: kalkışlar hep farklı yere, gelenler hep farklı yerden, 10 NM konumları coğrafyaya uygun
      const AIRPORT_TABLE = AIRPORT.AIRPORT_COORDS;
      const LONG_APPROACH = ['LTFE', 'LTFC', 'LTAI', 'LTCM', 'LTCG', 'LTBS', 'LTAS', 'LTAL', 'LTAH', 'LTAN', 'LTAY'];
      const shuffle = (list) => {
        const a = list.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
      };
      // LTAC'tan gerçek yön (derece); pist ekseni 33° olduğu için 10 NM noktaları: E_21L=33, S=123, W_03R=213, N=303
      const bearingFromLTAC = (icao) => {
        const p = AIRPORT_TABLE[icao];
        const toRad = (d) => (d * Math.PI) / 180;
        const lat1 = toRad(40.128), lat2 = toRad(p[0]), dLon = toRad(p[1] - 32.995);
        const y = Math.sin(dLon) * Math.cos(lat2);
        const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      };
      const angDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
      const usedIcao = new Set();
      const pickFor = (spawnBearing, pool, maxDiff) => {
        const free = shuffle(pool.filter((c) => AIRPORT_TABLE[c] && !usedIcao.has(c)));
        let best = free.filter((c) => angDiff(bearingFromLTAC(c), spawnBearing) <= maxDiff)[0];
        if (!best) {
          best = free.slice().sort((a, b) => angDiff(bearingFromLTAC(a), spawnBearing) - angDiff(bearingFromLTAC(b), spawnBearing))[0];
        }
        usedIcao.add(best);
        return best;
      };
      const ALL_ICAO = Object.keys(AIRPORT_TABLE);
      const arrivalOrigin = {};
      // Kuzey ve güney: uzun yaklaşma uçakları (uzak meydanlar), yine de aynı yarım düzlemden gelir
      arrivalOrigin.N_10NM = pickFor(303, LONG_APPROACH, 90);
      arrivalOrigin.S_10NM = pickFor(123, LONG_APPROACH, 90);
      // Batı (03R) ve doğu (21L) düz yaklaşmalar: tüm meydanlardan, yönü uyanlar
      arrivalOrigin.W_03R_10NM = pickFor(213, ALL_ICAO, 55);
      arrivalOrigin.E_21L_10NM = pickFor(33, ALL_ICAO, 55);
      // Yerdeki 5 kalkış: hepsi farklı, gelenlerle de çakışmaz
      const departureDests = shuffle(ALL_ICAO.filter((c) => !usedIcao.has(c))).slice(0, 5);
      const pick = (list) => list[Math.floor(Math.random() * list.length)];
      const spawn = (cfg) => {
        const aircraftType = pick(TYPES);
        return createAircraft(Object.assign({ aircraftType, rules: aircraftType === 'C172' ? 'VFR' : 'IFR' }, cfg));
      };
      // Yerde 5 uçak: her apronda rastgele bir park yeri
      for (let n = 1; n <= 5; n++) {
        const wp = pick(AIRPORT.WAYPOINTS.filter((w) => w.category === 'stand' && w.apronId === `APRON_${n}`));
        spawn({ rules: 'VFR', origin: 'LTAC', dest: departureDests[n - 1], gate: wp.standNum, waypointId: wp.id });
      }
      // Havada 4 uçak: 10 NM kuzey, güney, batı, doğu
      [['N_10NM', Math.PI / 2], ['S_10NM', -Math.PI / 2], ['W_03R_10NM', 0], ['E_21L_10NM', Math.PI]].forEach(([waypointId, headingRad]) => {
        assignCommand(spawn({ rules: 'IFR', origin: arrivalOrigin[waypointId], dest: 'LTAC', waypointId, headingRad }), 'ORBIT_R', []);
      });
      createAircraft({ id: 'AC_FLW', unitType: 'FOLLOW_ME', callsign: 'FLW-01', waypointId: 'FM_BASE', headingRad: 0 });
    }

    function applyAction(msg) {
      if (!msg || typeof msg.type !== 'string') return { ok: false };

      switch (msg.type) {
        case 'UPDATE_ATIS': {
          const d = msg.data || {};
          if (d.windDir !== undefined && !Number.isNaN(Number(d.windDir))) {
            let wd = ((Math.round(Number(d.windDir)) % 360) + 360) % 360;
            if (wd === 0) wd = 360;
            atis.windDir = wd;
            applyActiveRunwayToDepartures();
          }
          if (d.windSpeed !== undefined && !Number.isNaN(Number(d.windSpeed))) {
            atis.windSpeed = Math.max(0, Math.min(99, Math.round(Number(d.windSpeed))));
          }
          if (d.temp !== undefined && !Number.isNaN(Number(d.temp))) {
            atis.temp = Math.max(-45, Math.min(55, Math.round(Number(d.temp))));
          }
          if (d.dewPoint !== undefined && !Number.isNaN(Number(d.dewPoint))) {
            atis.dewPoint = Math.max(-50, Math.min(50, Math.round(Number(d.dewPoint))));
          }
          if (d.qnh !== undefined && !Number.isNaN(Number(d.qnh))) {
            atis.qnh = Math.max(940, Math.min(1120, Math.round(Number(d.qnh))));
          }
          if (d.visibility !== undefined && !Number.isNaN(Number(d.visibility))) {
            atis.visibility = Math.max(100, Math.min(9999, Math.round(Number(d.visibility))));
          }
          if (typeof d.infoCode === 'string' && /^[A-Z]$/i.test(d.infoCode.trim())) {
            atis.infoCode = d.infoCode.trim().toUpperCase();
          }
          if (typeof d.windVariable === 'boolean') {
            atis.windVariable = d.windVariable;
          }
          if (d.windVarSpan !== undefined && !Number.isNaN(Number(d.windVarSpan))) {
            atis.windVarSpan = Math.max(5, Math.min(90, Math.round(Number(d.windVarSpan))));
          }
          if (typeof d.windGustOn === 'boolean') {
            atis.windGustOn = d.windGustOn;
          }
          if (d.windGustSpeed !== undefined && !Number.isNaN(Number(d.windGustSpeed))) {
            atis.windGustSpeed = Math.max(atis.windSpeed + 2, Math.min(99, Math.round(Number(d.windGustSpeed))));
          }
          return { ok: true };
        }

        case 'SET_WEATHER': {
          if (['NONE', 'RAIN', 'SNOW'].includes(msg.precip)) {
            weather.precip = msg.precip;
          }
          if (typeof msg.wetGround === 'boolean') {
            weather.wetGround = msg.wetGround;
          }
          if (typeof msg.reflectionsOn === 'boolean') {
            weather.reflectionsOn = msg.reflectionsOn;
          }
          return { ok: true };
        }

        case 'ADD_CONSTRUCTION_ZONE': {
          if (typeof msg.x === 'number' && typeof msg.y === 'number') {
            if (constructionZones.length >= 16) constructionZones.shift();
            const len = Math.max(30, Math.min(260, Number(msg.length) || 85));
            const wid = Math.max(22, Math.min(120, Number(msg.width) || 44));
            const ang = typeof msg.angleRad === 'number' ? msg.angleRad : 0;
            constructionZones.push({
              id: `WIP_${nextConstrSeq++}`,
              x: Math.round(msg.x),
              y: Math.round(msg.y),
              length: Math.round(len),
              width: Math.round(wid),
              angleRad: Math.round(ang * 1000) / 1000,
              label: String(msg.label || `İNŞAAT #${nextConstrSeq - 1}`).slice(0, 22)
            });
          }
          return { ok: true };
        }

        case 'REMOVE_LAST_CONSTRUCTION_ZONE': {
          constructionZones.pop();
          return { ok: true };
        }

        case 'CLEAR_CONSTRUCTION_ZONES': {
          constructionZones.length = 0;
          return { ok: true };
        }

        case 'ADD_PUDDLE': {
          if (typeof msg.x === 'number' && typeof msg.y === 'number') {
            if (puddles.length >= 60) puddles.shift();
            puddles.push({
              id: `PDL_${++nextPuddleSeq}`,
              x: Math.round(msg.x),
              y: Math.round(msg.y),
              radius: Math.max(10, Math.min(85, Number(msg.radius) || 28))
            });
          }
          return { ok: true };
        }

        case 'REMOVE_LAST_PUDDLE': {
          puddles.pop();
          return { ok: true };
        }

        case 'CLEAR_PUDDLES': {
          puddles.length = 0;
          return { ok: true };
        }

        case 'UPDATE_AIRCRAFT_INFO': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          const info = msg.info || {};
          if (typeof info.callsign === 'string' && info.callsign.trim()) {
            const candidate = info.callsign.trim().toUpperCase().slice(0, 12);
            const taken = Array.from(aircraftMap.values()).some((other) => other.id !== ac.id && other.callsign === candidate);
            if (!taken) {
              ac.callsign = candidate;
              usedCallsigns.add(candidate);
            }
          }
          if (ac.unitType === 'AIRCRAFT') {
            if (info.rules === 'VFR' || info.rules === 'IFR') {
              ac.rules = info.rules;
            }
            if (typeof info.aircraftType === 'string' && AIRPORT.AIRCRAFT_TYPE_MAP[info.aircraftType]) {
              ac.aircraftType = info.aircraftType;
            }
            if (typeof info.livery === 'string' && AIRPORT.AIRLINE_LIVERY_MAP && AIRPORT.AIRLINE_LIVERY_MAP[info.livery]) {
              ac.livery = info.livery;
            }
            if (typeof info.departureRunway === 'string' && DEPARTURE_RUNWAYS[info.departureRunway]) {
              ac.departureRunway = info.departureRunway;
              if (ac.linedUpRunway && ac.linedUpRunway !== ac.departureRunway) {
                ac.linedUpRunway = null;
              }
            }
          }
          if (typeof info.origin === 'string' && info.origin.trim()) {
            ac.origin = info.origin.trim().toUpperCase().slice(0, 8);
          }
          if (typeof info.dest === 'string' && info.dest.trim()) {
            ac.dest = info.dest.trim().toUpperCase().slice(0, 8);
          }
          ac.adepAdes = `${ac.origin} / ${ac.dest}`;
          if (typeof info.gate === 'string') ac.gate = info.gate.trim().toUpperCase().slice(0, 8);
          if (typeof info.airway === 'string') ac.airway = info.airway.trim().toUpperCase().slice(0, 16);
          if (typeof info.squawk === 'string' && info.squawk.trim()) ac.squawk = info.squawk.trim().slice(0, 4);
          if (typeof info.assignedLevel === 'string') ac.assignedLevel = info.assignedLevel.trim().toUpperCase().slice(0, 14);
          if (typeof info.star === 'string') ac.star = info.star.trim().toUpperCase().slice(0, 18);
          return { ok: true };
        }

        case 'HELI_ALT_DELTA': {
          const ac = aircraftMap.get(msg.id);
          if (!ac || !isHelicopterUnit(ac)) {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: '±10m irtifa ayarı yalnızca helikopterler içindir!' } };
          }
          const deltaM = Number(msg.deltaM) || 0;
          const curBase = ac.z < 1.5 && ac.activeCommand === 'IDLE' ? 0 : (ac.targetAirZ || ac.z || 0);
          const nextZ = Math.max(0, Math.min(1200, Math.round(curBase + deltaM)));
          ac.targetAirZ = nextZ;
          ac.heliHoverTaxiMode = nextZ > 0 && nextZ <= 45;
          if (nextZ <= 0.5) {
            ac.activeCommand = 'VLAND';
            ac.spline = null;
            ac.activeRoute = [];
          } else if (ac.activeCommand === 'IDLE' || ac.activeCommand === 'VLAND') {
            ac.activeCommand = 'HOVER';
          }
          return {
            ok: true,
            reply: {
              type: 'COMMAND_APPLIED',
              id: ac.id,
              command: deltaM >= 0 ? 'HELI_CLIMB' : 'HELI_DESC',
              targetLabel: `${nextZ}m`
            }
          };
        }

        case 'SET_UNIT_SPEED': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          if (msg.speedKt === null || msg.speedKt === undefined) {
            ac.customSpeedKt = null;
          } else {
            const env = getEnvelope(ac);
            ac.customSpeedKt = Math.max(env.sliderMinKt, Math.min(env.sliderMaxKt, Math.round(Number(msg.speedKt))));
          }
          return { ok: true };
        }

        case 'SET_STRIP_CATEGORY': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          const validCats = ['DEP', 'ARR', 'GND', 'LOCAL', null];
          const cat = msg.category || null;
          if (validCats.includes(cat)) {
            ac.stripCategory = cat;
          }
          return { ok: true };
        }

        case 'TOGGLE_UNIT_EFFECT': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false };
          if (typeof msg.smokeOn === 'boolean') ac.smokeOn = msg.smokeOn;
          if (typeof msg.fireOn === 'boolean') ac.fireOn = msg.fireOn;
          return { ok: true };
        }

        case 'ASSIGN_COMMAND': {
          const ac = aircraftMap.get(msg.id);
          if (!ac) return { ok: false, error: 'Unsur bulunamadı.' };
          const rawCmd = String(msg.command || '').toUpperCase();
          const undoSnap = deepClone(ac);
          const res = assignCommand(ac, rawCmd, msg.route);
          if (!res.ok) return { ok: false, reply: { type: 'COMMAND_ERROR', id: ac.id, message: res.error } };
          commandUndoStack.push({ id: ac.id, snap: undoSnap });
          if (commandUndoStack.length > 30) commandUndoStack.shift();
          if (rawCmd !== 'TELEPORT' && rawCmd !== 'TELEPORT_RESUME') {
            const snapAct = captureActionState(ac);
            if (snapAct) ac.lastActionState = snapAct;
          }
          return {
            ok: true,
            reply: {
              type: 'COMMAND_APPLIED',
              id: ac.id,
              command: rawCmd === 'TELEPORT'
                ? 'TELEPORT'
                : rawCmd === 'TELEPORT_RESUME'
                ? 'TELEPORT_RESUME'
                : rawCmd === 'LINEUP'
                ? 'LINEUP'
                : rawCmd === 'GOAROUND'
                ? 'GOAROUND'
                : rawCmd === 'TOUCHGO'
                ? 'TOUCHGO'
                : ac.activeCommand,
              resumedCommand: res.resumedCommand || '',
              routeCount: ac.activeRoute.length,
              targetLabel: res.targetLabel || ''
            }
          };
        }

        case 'UNDO_COMMAND': {
          // Ctrl+Z: yapılan son işlemi geri al (son komut veya silinen (KILL) uçak)
          let idx = -1;
          for (let i = commandUndoStack.length - 1; i >= 0; i--) {
            const en = commandUndoStack[i];
            if (en.kind === 'KILL') { idx = i; break; }
            if (!aircraftMap.has(en.id)) { commandUndoStack.splice(i, 1); continue; }
            idx = i;
            break;
          }
          if (idx < 0) return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Geri alınacak işlem yok.' } };
          const entry = commandUndoStack.splice(idx, 1)[0];
          if (entry.kind === 'KILL') {
            const restored = deepClone(entry.snap);
            aircraftMap.set(entry.id, restored);
            return {
              ok: true,
              reply: { type: 'COMMAND_APPLIED', id: restored.id, command: 'UNDO', resumedCommand: '', routeCount: restored.activeRoute ? restored.activeRoute.length : 0, targetLabel: '' }
            };
          }
          const target = aircraftMap.get(entry.id);
          const keep = deepClone(entry.snap);
          Object.keys(target).forEach((k) => { if (!(k in keep)) delete target[k]; });
          Object.assign(target, keep);
          return {
            ok: true,
            reply: { type: 'COMMAND_APPLIED', id: target.id, command: 'UNDO', resumedCommand: '', routeCount: target.activeRoute ? target.activeRoute.length : 0, targetLabel: '' }
          };
        }

        case 'KILL_AIRCRAFT': {
          const killed = aircraftMap.get(msg.id);
          if (killed) {
            commandUndoStack.push({ kind: 'KILL', id: killed.id, snap: deepClone(killed) });
            if (commandUndoStack.length > 30) commandUndoStack.shift();
          }
          aircraftMap.delete(msg.id);
          return { ok: true };
        }

        case 'SPAWN_AIRCRAFT': {
          const cfg = msg.config || {};
          const wp = AIRPORT.WAYPOINT_MAP[cfg.waypointId];
          if (!wp) {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Geçerli bir başlangıç noktası seçilmedi.' } };
          }
          if (isGroundVehicleUnit(cfg.unitType) && wp.type === 'air') {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Yer aracı veya insan yalnızca Kırmızı Yer Noktalarında oluşturulabilir!' } };
          }
          const created = createAircraft({
            unitType: cfg.unitType || 'AIRCRAFT',
            aircraftType: cfg.aircraftType,
            livery: cfg.livery || 'AUTO',
            callsign: cfg.callsign,
            rules: cfg.rules,
            origin: cfg.origin,
            dest: cfg.dest,
            gate: cfg.gate,
            airway: cfg.airway,
            squawk: cfg.squawk,
            assignedLevel: cfg.assignedLevel,
            star: cfg.star,
            departureRunway: cfg.departureRunway,
            waypointId: wp.id
          });
          if (wp.type === 'air' && !isGroundVehicleUnit(created.unitType)) {
            if (cfg.initialAirAction === 'ORBIT_R' || cfg.initialAirAction === 'ORBIT') {
              assignCommand(created, 'ORBIT_R', []);
            } else if (cfg.initialAirAction === 'ORBIT_L') {
              assignCommand(created, 'ORBIT_L', []);
            }
          }
          return { ok: true, reply: { type: 'AIRCRAFT_SPAWNED', aircraftId: created.id } };
        }

        case 'DIGITAL_STRIP_ADD': {
          const stType = String(msg.stripType || '').toUpperCase();
          if (!VALID_DIGITAL_STRIP_TYPES.includes(stType)) {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Geçersiz strip tipi!' } };
          }
          const col = [0, 1, 2].includes(Number(msg.col)) ? Number(msg.col) : 0;
          const id = `DSTR_${++nextDigitalStripSeq}_${Date.now() % 10000}`;
          const stripObj = {
            id,
            stripType: stType,
            col,
            strokes: [],
            createdAt: Date.now()
          };
          digitalStrips.push(stripObj);
          digitalStripsVersion++;
          return { ok: true, reply: { type: 'DIGITAL_STRIP_ADDED', stripId: id, stripType: stType } };
        }

        case 'DIGITAL_STRIP_MOVE': {
          const target = digitalStrips.find((s) => s.id === msg.id);
          if (!target) return { ok: false };
          const newCol = Math.max(0, Math.min(2, Number(msg.col) || 0));
          target.col = newCol;
          // Reorder within target column if targetIndex is given
          if (typeof msg.targetIndex === 'number' && !Number.isNaN(msg.targetIndex)) {
            digitalStrips = digitalStrips.filter((s) => s.id !== target.id);
            const colItems = digitalStrips.filter((s) => s.col === newCol);
            const clampedIdx = Math.max(0, Math.min(colItems.length, Math.round(msg.targetIndex)));
            if (clampedIdx >= colItems.length) {
              digitalStrips.push(target);
            } else {
              const refItem = colItems[clampedIdx];
              const insertPos = digitalStrips.indexOf(refItem);
              digitalStrips.splice(insertPos, 0, target);
            }
          } else {
            // Move to end of destination column
            digitalStrips = digitalStrips.filter((s) => s.id !== target.id);
            digitalStrips.push(target);
          }
          digitalStripsVersion++;
          return { ok: true };
        }

        case 'DIGITAL_STRIP_UPDATE_STROKES': {
          const target = digitalStrips.find((s) => s.id === msg.id);
          if (!target) return { ok: false };
          if (Array.isArray(msg.strokes)) {
            target.strokes = msg.strokes.slice(0, 600);
            digitalStripsVersion++;
          }
          return { ok: true };
        }

        case 'DIGITAL_STRIP_DELETE': {
          const prevLen = digitalStrips.length;
          digitalStrips = digitalStrips.filter((s) => s.id !== msg.id);
          if (digitalStrips.length !== prevLen) {
            digitalStripsVersion++;
          }
          return { ok: true };
        }

        case 'DIGITAL_STRIP_CLEAR_ALL': {
          digitalStrips = [];
          digitalStripsVersion++;
          return { ok: true };
        }

        case 'SET_TOWER_PERMISSIONS': {
          if (typeof msg.allowPovHeight === 'boolean') {
            towerPermissions.allowPovHeight = msg.allowPovHeight;
          }
          if (typeof msg.allowBirdsEye === 'boolean') {
            towerPermissions.allowBirdsEye = msg.allowBirdsEye;
          }
          return { ok: true };
        }

        case 'SIM_CONTROL': {
          if (typeof msg.simSpeed === 'number') {
            simSpeed = Math.max(0.5, Math.min(8, msg.simSpeed));
          }
          if (typeof msg.simPaused === 'boolean') {
            simPaused = msg.simPaused;
          }
          if (typeof msg.autoTaxiYield === 'boolean') {
            autoTaxiYield = msg.autoTaxiYield;
          }
          if (msg.action === 'RESET_SCENARIO') {
            loadDefaultScenario();
            resetHistoryTimeline();
          } else if (msg.action === 'CLEAR_ALL') {
            aircraftMap.clear();
      commandUndoStack.length = 0;
            lastCrashEvent = null;
            resetHistoryTimeline();
          }
          return { ok: true };
        }

        case 'REWIND_BY': {
          const secs = Math.max(1, Math.min(300, Number(msg.seconds) || 10));
          if (historyFrames.length === 0) {
            return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Henüz geri sarılacak kayıt yok!' } };
          }
          const baseT = replayMode ? replayTimeSec : simElapsedSec;
          const targetT = Math.max(0, baseT - secs);
          const kf = findNearestKeyframe(targetT);
          if (!kf) return { ok: false };
          restoreWorldKeyframe(kf, true);
          return {
            ok: true,
            reply: {
              type: 'REPLAY_NOTICE',
              message: `⏪ Senaryo ${secs} sn geri sarıldı (${formatMMSS(kf.simTimeSec)}) — Buradan devam ediliyor!`
            }
          };
        }

        case 'REPLAY_CONTROL': {
          const act = String(msg.action || '').toUpperCase();
          if (act === 'START_REPLAY') {
            if (!replayMode) {
              recordKeyframe(true);
              savedLiveEndFrame = captureWorldKeyframe();
            }
            if (historyFrames.length < 2) {
              return { ok: false, reply: { type: 'COMMAND_ERROR', message: 'Replay için en az birkaç saniyelik senaryo akışı gerekli!' } };
            }
            replayMode = true;
            replayPlaying = true;
            replayTimeSec = 0;
            return { ok: true, reply: { type: 'REPLAY_NOTICE', message: '🎬 Tam senaryo Replay başlatıldı (00:00)!' } };
          }
          if (act === 'TOGGLE_PLAY') {
            if (!replayMode) {
              recordKeyframe(true);
              savedLiveEndFrame = captureWorldKeyframe();
              replayMode = true;
              replayTimeSec = 0;
              replayPlaying = true;
            } else {
              const maxT = historyFrames.length > 0 ? historyFrames[historyFrames.length - 1].simTimeSec : 0;
              if (!replayPlaying && replayTimeSec >= maxT - 0.1) {
                replayTimeSec = 0;
              }
              replayPlaying = !replayPlaying;
            }
            return { ok: true };
          }
          if (act === 'SEEK') {
            if (!replayMode) {
              recordKeyframe(true);
              savedLiveEndFrame = captureWorldKeyframe();
              replayMode = true;
              replayPlaying = false;
            }
            const maxT = historyFrames.length > 0 ? historyFrames[historyFrames.length - 1].simTimeSec : 0;
            replayTimeSec = Math.max(0, Math.min(maxT, Number(msg.timeSec) || 0));
            return { ok: true };
          }
          if (act === 'SET_SPEED') {
            replaySpeed = Math.max(0.5, Math.min(8, Number(msg.speed) || 1));
            return { ok: true };
          }
          if (act === 'RESUME_LIVE_HERE') {
            if (!replayMode || historyFrames.length === 0) return { ok: false };
            const kf = findNearestKeyframe(replayTimeSec);
            if (!kf) return { ok: false };
            restoreWorldKeyframe(kf, true);
            simPaused = false;
            return {
              ok: true,
              reply: {
                type: 'REPLAY_NOTICE',
                message: `▶ ${formatMMSS(kf.simTimeSec)} anından canlı senaryoya devam ediliyor!`
              }
            };
          }
          if (act === 'EXIT_REPLAY') {
            if (replayMode && savedLiveEndFrame) {
              restoreWorldKeyframe(savedLiveEndFrame, false);
            }
            replayMode = false;
            replayPlaying = false;
            savedLiveEndFrame = null;
            return { ok: true, reply: { type: 'REPLAY_NOTICE', message: '⏹ Canlı simülasyona dönüldü.' } };
          }
          return { ok: false };
        }
      }
      return { ok: false };
    }

    function formatMMSS(sec) {
      const s = Math.max(0, Math.floor(sec || 0));
      const m = Math.floor(s / 60);
      const r = s % 60;
      return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }

    function captureWorldKeyframe() {
      const acList = [];
      for (const ac of aircraftMap.values()) {
        acList.push(deepClone(ac));
      }
      return {
        simTimeSec: Math.round(simElapsedSec * 100) / 100,
        nextAcSeq,
        atis: { ...atis },
        weather: { ...weather },
        puddles: deepClone(puddles),
        constructionZones: deepClone(constructionZones),
        lastCrashEvent: lastCrashEvent ? { ...lastCrashEvent } : null,
        aircraft: acList
      };
    }

    function recordKeyframe(force = false) {
      if (replayMode) return;
      if (!force && simElapsedSec - lastRecordedSimSec < RECORD_INTERVAL_SEC) return;
      lastRecordedSimSec = simElapsedSec;
      historyFrames.push(captureWorldKeyframe());
      if (historyFrames.length > MAX_HISTORY_FRAMES) {
        historyFrames.shift();
      }
    }

    function resetHistoryTimeline() {
      historyFrames = [];
      simElapsedSec = 0;
      lastRecordedSimSec = -999;
      replayMode = false;
      replayPlaying = false;
      replayTimeSec = 0;
      savedLiveEndFrame = null;
      recordKeyframe(true);
    }

    function findNearestKeyframe(targetSec) {
      if (historyFrames.length === 0) return null;
      let best = historyFrames[0];
      let bestDiff = Math.abs(best.simTimeSec - targetSec);
      for (let i = 1; i < historyFrames.length; i++) {
        const d = Math.abs(historyFrames[i].simTimeSec - targetSec);
        if (d <= bestDiff) {
          bestDiff = d;
          best = historyFrames[i];
        } else {
          break;
        }
      }
      return best;
    }

    function restoreWorldKeyframe(kf, truncateFuture) {
      if (!kf) return;
      simElapsedSec = kf.simTimeSec;
      nextAcSeq = kf.nextAcSeq || nextAcSeq;
      Object.assign(atis, kf.atis);
      Object.assign(weather, kf.weather);
      puddles.length = 0;
      (kf.puddles || []).forEach((p) => puddles.push({ ...p }));
      constructionZones.length = 0;
      (kf.constructionZones || []).forEach((cz) => constructionZones.push({ ...cz }));
      lastCrashEvent = kf.lastCrashEvent ? { ...kf.lastCrashEvent } : null;

      aircraftMap.clear();
      commandUndoStack.length = 0;
      (kf.aircraft || []).forEach((savedAc) => {
        aircraftMap.set(savedAc.id, deepClone(savedAc));
      });

      if (truncateFuture) {
        const cutoff = kf.simTimeSec + 0.001;
        historyFrames = historyFrames.filter((f) => f.simTimeSec <= cutoff);
        lastRecordedSimSec = simElapsedSec;
      }
      replayMode = false;
      replayPlaying = false;
      savedLiveEndFrame = null;
    }

    function tick(realDt) {
      stepLiveWind(realDt);
      persistMaybe();

      if (replayMode) {
        if (replayPlaying && historyFrames.length > 1) {
          const maxT = historyFrames[historyFrames.length - 1].simTimeSec;
          replayTimeSec += Math.min(0.1, realDt) * replaySpeed;
          if (replayTimeSec >= maxT) {
            replayTimeSec = maxT;
            replayPlaying = false;
          }
        }
        return;
      }

      if (!simPaused) {
        const dt = Math.min(0.1, realDt) * simSpeed;
        simElapsedSec += dt;
        const prevPos = new Map();
        for (const ac of aircraftMap.values()) {
          prevPos.set(ac.id, { x: ac.x, y: ac.y, z: ac.z });
        }
        for (const ac of aircraftMap.values()) {
          stepAircraft(ac, dt);
        }
        checkAllCollisions(prevPos);
        recordKeyframe(false);
      }
    }

    function formatAircraftForSnapshot(ac) {
      const luPlan = (!isGroundVehicleUnit(ac.unitType) && ac.z <= 2.5 && !ac.crashed)
        ? getLineupPlan(ac)
        : { ready: false, alreadyAligned: false };
      return {
        id: ac.id,
        unitType: ac.unitType || 'AIRCRAFT',
        callsign: ac.callsign,
        rules: ac.rules,
        aircraftType: ac.aircraftType,
        origin: ac.origin,
        dest: ac.dest,
        adepAdes: `${ac.origin} / ${ac.dest}`,
        gate: ac.gate,
        airway: ac.airway,
        squawk: ac.squawk,
        assignedLevel: ac.assignedLevel,
        star: ac.star,
        livery: ac.livery || 'AUTO',
        departureRunway: ac.departureRunway || '03R',
        linedUpRunway: ac.linedUpRunway || (luPlan.alreadyAligned ? luPlan.rwyId : null),
        lineupReady: !!luPlan.ready,
        stripCategory: ac.stripCategory || null,
        x: Math.round(ac.x * 10) / 10,
        y: Math.round(ac.y * 10) / 10,
        z: Math.round(ac.z * 10) / 10,
        altFt: Math.round(ac.z * M_TO_FT),
        headingRad: Math.round(ac.headingRad * 10000) / 10000,
        magHeading: ac.magHeading,
        pitchDeg: Math.round(ac.pitchDeg * 10) / 10,
        bankDeg: Math.round(ac.bankDeg * 10) / 10,
        speedKt: Math.round(ac.speedKt),
        customSpeedKt: ac.customSpeedKt,
        verticalRateFpm: ac.verticalRateFpm,
        smokeOn: !!ac.smokeOn,
        fireOn: !!ac.fireOn,
        crashed: !!ac.crashed,
        taxiYielding: !!ac.taxiYielding,
        yieldToCallsign: ac.yieldToCallsign || '',
        pushbackActive: !!ac.pushbackActive,
        tugPos: ac.tugPos ? { ...ac.tugPos } : null,
        walkerPos: ac.walkerPos ? { ...ac.walkerPos } : null,
        isHeli: isHelicopterUnit(ac),
        targetAirZ: Math.round((ac.targetAirZ || ac.z || 0) * 10) / 10,
        hasLastAction: !!(ac.lastActionState || (ac.activeCommand && ac.activeCommand !== 'IDLE' && ac.activeCommand !== 'CRASHED')),
        activeCommand: ac.activeCommand,
        activeRoute: ac.activeRoute,
        routeIndex: ac.routeIndex,
        splinePreview: ac.spline ? ac.spline.previewPoints : null,
        orbitCenter: ac.orbitCenter,
        holdAnchor: ac.holdAnchor
      };
    }

    function buildInterpolatedReplaySnapshot(connectedClients) {
      const totalDur = historyFrames.length > 0 ? historyFrames[historyFrames.length - 1].simTimeSec : 0;
      let idxA = 0;
      for (let i = 0; i < historyFrames.length - 1; i++) {
        if (historyFrames[i].simTimeSec <= replayTimeSec) idxA = i;
        else break;
      }
      const kfA = historyFrames[idxA];
      const kfB = historyFrames[Math.min(historyFrames.length - 1, idxA + 1)];
      const span = Math.max(0.001, kfB.simTimeSec - kfA.simTimeSec);
      const t = kfA === kfB ? 0 : Math.max(0, Math.min(1, (replayTimeSec - kfA.simTimeSec) / span));

      const mapB = new Map();
      (kfB.aircraft || []).forEach((b) => mapB.set(b.id, b));

      const interpList = (kfA.aircraft || []).map((a) => {
        const b = mapB.get(a.id);
        if (!b || t <= 0.001) return formatAircraftForSnapshot(a);
        const jump = Math.hypot(b.x - a.x, b.y - a.y);
        if (jump > 160) return formatAircraftForSnapshot(t < 0.5 ? a : b);
        const blended = {
          ...a,
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
          headingRad: normalizeAngle(a.headingRad + angleDiff(b.headingRad, a.headingRad) * t),
          pitchDeg: (a.pitchDeg || 0) + ((b.pitchDeg || 0) - (a.pitchDeg || 0)) * t,
          bankDeg: (a.bankDeg || 0) + ((b.bankDeg || 0) - (a.bankDeg || 0)) * t,
          speedKt: a.speedKt + (b.speedKt - a.speedKt) * t
        };
        blended.magHeading = Math.round(AIRPORT.vectorToMagHeading(Math.cos(blended.headingRad), Math.sin(blended.headingRad)));
        return formatAircraftForSnapshot(blended);
      });

      return {
        type: 'STATE_UPDATE',
        serverTime: Date.now(),
        zTime: computeZTime(),
        simSpeed,
        simPaused,
        autoTaxiYield,
        towerPermissions: { ...towerPermissions },
        digitalStripsVersion,
        digitalStrips,
        atis: { ...kfA.atis, liveWindDir: atis.liveWindDir, liveWindSpeed: atis.liveWindSpeed },
        weather: { ...kfA.weather },
        puddles: (kfA.puddles || []).slice(),
        constructionZones: (kfA.constructionZones || []).slice(),
        aircraft: interpList,
        lastCrashEvent: kfA.lastCrashEvent,
        replay: {
          active: true,
          playing: replayPlaying,
          currentTimeSec: Math.round(replayTimeSec * 10) / 10,
          totalDurationSec: Math.round(totalDur * 10) / 10,
          replaySpeed,
          frameCount: historyFrames.length
        },
        connectedClients
      };
    }

    function serializeSnapshot(connectedClients = { total: 1, tower: 0, radar: 1 }) {
      if (replayMode && historyFrames.length > 0) {
        return buildInterpolatedReplaySnapshot(connectedClients);
      }

      const list = [];
      for (const ac of aircraftMap.values()) {
        list.push(formatAircraftForSnapshot(ac));
      }
      const totalDur = Math.max(simElapsedSec, historyFrames.length > 0 ? historyFrames[historyFrames.length - 1].simTimeSec : 0);
      return {
        type: 'STATE_UPDATE',
        serverTime: Date.now(),
        zTime: computeZTime(),
        simSpeed,
        simPaused,
        autoTaxiYield,
        towerPermissions: { ...towerPermissions },
        digitalStripsVersion,
        digitalStrips,
        atis: { ...atis },
        weather: { ...weather },
        puddles: puddles.slice(),
        constructionZones: constructionZones.slice(),
        aircraft: list,
        lastCrashEvent,
        replay: {
          active: false,
          playing: false,
          currentTimeSec: Math.round(simElapsedSec * 10) / 10,
          totalDurationSec: Math.round(totalDur * 10) / 10,
          replaySpeed,
          frameCount: historyFrames.length
        },
        connectedClients
      };
    }

    // ---- Oturum kalıcılığı: sayfa yenilenince simülasyon sıfırlanmaz ----
    const PERSIST_KEY = 'atc_world_v1:' + ((typeof location !== 'undefined' && new URLSearchParams(location.search).get('room')) || 'local').toLowerCase();
    const PERSIST_MAX_AGE_MS = 90 * 1000; // yenileme = saniyeler; saatler sonra gelince varsayılan senaryo
    let lastPersistWall = 0;

    function persistSave() {
      try {
        if (replayMode) return;
        const st = {
          v: 1,
          savedAt: Date.now(),
          keyframe: captureWorldKeyframe(),
          usedCallsigns: Array.from(usedCallsigns),
          simSpeed, simPaused, autoTaxiYield,
          towerPermissions: { ...towerPermissions },
          digitalStrips: deepClone(digitalStrips),
          digitalStripsVersion, nextDigitalStripSeq, nextPuddleSeq, nextConstrSeq, windClock
        };
        localStorage.setItem(PERSIST_KEY, JSON.stringify(st));
      } catch (_e) {}
    }

    function persistRestore() {
      try {
        const raw = localStorage.getItem(PERSIST_KEY);
        if (!raw) return false;
        const st = JSON.parse(raw);
        if (!st || st.v !== 1 || !st.keyframe || Date.now() - st.savedAt > PERSIST_MAX_AGE_MS) {
          localStorage.removeItem(PERSIST_KEY);
          return false;
        }
        restoreWorldKeyframe(st.keyframe, false);
        usedCallsigns.clear();
        (st.usedCallsigns || []).forEach((c) => usedCallsigns.add(c));
        simSpeed = st.simSpeed || 1.0;
        simPaused = !!st.simPaused;
        autoTaxiYield = !!st.autoTaxiYield;
        Object.assign(towerPermissions, st.towerPermissions || {});
        digitalStrips = Array.isArray(st.digitalStrips) ? st.digitalStrips : digitalStrips;
        digitalStripsVersion = st.digitalStripsVersion || digitalStripsVersion;
        nextDigitalStripSeq = st.nextDigitalStripSeq || nextDigitalStripSeq;
        nextPuddleSeq = st.nextPuddleSeq || nextPuddleSeq;
        nextConstrSeq = st.nextConstrSeq || nextConstrSeq;
        windClock = st.windClock || windClock;
        historyFrames = [];
        lastRecordedSimSec = -999;
        recordKeyframe(true);
        return true;
      } catch (_e) {
        try { localStorage.removeItem(PERSIST_KEY); } catch (_e2) {}
        return false;
      }
    }

    function persistMaybe() {
      const now = Date.now();
      if (now - lastPersistWall < 1500) return;
      lastPersistWall = now;
      persistSave();
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pagehide', persistSave);
      window.addEventListener('beforeunload', persistSave);
    }

    loadDefaultScenario();
    resetHistoryTimeline();
    persistRestore();

    return {
      atis,
      weather,
      puddles,
      aircraftMap,
      createAircraft,
      teleportAircraft,
      assignCommand,
      stepAircraft,
      applyAction,
      tick,
      loadDefaultScenario,
      serializeSnapshot,
      computeZTime
    };
  }

  return {
    GROUND_UNIT_TYPES,
    DEPARTURE_RUNWAYS,
    isGroundVehicleUnit,
    isHelicopterType,
    isHelicopterUnit,
    getUnitRadiusM,
    getCrashRadiusM,
    getLineupPlan,
    computeZTime,
    getEnvelope,
    buildFilletPath,
    evalSpline2D,
    createSimulationWorld
  };
});

/* ---------- AĞ ADAPTÖRÜ (NETWORK) ---------- */
/**
 * Unified Network Adapter for ATC Simulator
 * Automatically supports 3 seamless operating modes:
 *   1. ONLINE P2P ROOM MODE (?room=KOD&host=1 or ?room=KOD):
 *      Serverless WebRTC DataChannel multiplayer via PeerJS — works directly from GitHub Pages
 *      and mobile browsers (iOS/Android 4G/5G/Wi-Fi) across distant cities with ZERO backend PC!
 *   2. LOCAL NODE SERVER MODE (Baslat_ATC_Simulator.bat / node server.js):
 *      Connects over LAN/localhost WebSocket when local server is detected.
 *   3. SERVERLESS SOLO / MULTI-TAB MODE (GitHub Pages without room code):
 *      Runs SIM_ENGINE directly in-browser and syncs tabs via BroadcastChannel!
 */
(function (root) {
  const PEERJS_CDNS = [
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'
  ];

  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' }
  ];

  function sanitizeRoomCode(raw) {
    if (!raw) return '';
    return String(raw)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 18);
  }

  function roomToPeerId(roomCode) {
    return `ltac-kopya-v1-${roomCode.toLowerCase()}`;
  }

  function loadPeerJsScript() {
    if (root.Peer) return Promise.resolve(root.Peer);
    return new Promise((resolve, reject) => {
      let idx = 0;
      function tryNext() {
        if (idx >= PEERJS_CDNS.length) {
          reject(new Error('PeerJS kütüphanesi yüklenemedi (İnternet bağlantınızı kontrol edin).'));
          return;
        }
        const s = document.createElement('script');
        s.src = PEERJS_CDNS[idx++];
        s.async = true;
        s.onload = () => (root.Peer ? resolve(root.Peer) : tryNext());
        s.onerror = tryNext;
        document.head.appendChild(s);
      }
      tryNext();
    });
  }

  // Unthrottled 25Hz background ticker using inline Web Worker (prevents mobile/tab sleep throttling)
  function createSteadyTicker(intervalMs, callback) {
    try {
      const blob = new Blob(
        [`setInterval(() => postMessage(1), ${intervalMs});`],
        { type: 'application/javascript' }
      );
      const worker = new Worker(URL.createObjectURL(blob));
      worker.onmessage = callback;
      return () => worker.terminate();
    } catch (_e) {
      const id = setInterval(callback, intervalMs);
      return () => clearInterval(id);
    }
  }

  // Bağlantı kopma uyarı bandı (tüm ekranlarda ortak, CSS gerektirmez)
  function showConnBanner(text, ok) {
    if (typeof document === 'undefined') return;
    let el = document.getElementById('atcConnBanner');
    if (!text) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'atcConnBanner';
      el.style.cssText = 'position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:99999;padding:8px 18px;border-radius:0 0 8px 8px;font:bold 13px Consolas,monospace;color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.5);pointer-events:none;';
      (document.body || document.documentElement).appendChild(el);
    }
    el.style.background = ok ? '#15803d' : '#b91c1c';
    el.textContent = text;
  }

  function createATCNetwork(role, callbacks) {
    const onMessageRaw = callbacks.onMessage || (() => {});
    const onStatusRaw = callbacks.onStatus || (() => {});
    let lastMsgAt = Date.now();
    let wasConnected = false;
    let bannerTimer = null;
    const onMessage = (msg) => { lastMsgAt = Date.now(); onMessageRaw(msg); };
    const onStatus = (st) => {
      if (st && st.connected) {
        if (wasConnected === 'lost') {
          showConnBanner('✔ Bağlantı yeniden kuruldu', true);
          clearTimeout(bannerTimer);
          bannerTimer = setTimeout(() => showConnBanner(null), 2500);
        } else {
          showConnBanner(null);
        }
        wasConnected = true;
        lastMsgAt = Date.now();
      } else if (st && (wasConnected === true || wasConnected === 'lost')) {
        wasConnected = 'lost';
        clearTimeout(bannerTimer);
        showConnBanner('⚠ BAĞLANTI KOPTU — yeniden bağlanılıyor...', false);
      }
      onStatusRaw(st);
    };

    const params = new URLSearchParams(location.search);
    const roomCode = sanitizeRoomCode(params.get('room'));
    const wantsHost = params.get('host') === '1';

    let sendFn = () => {};

    // ========================================================================
    // MODE 1: ONLINE MULTIPLAYER ROOM (WebRTC P2P — GitHub Pages & Mobile Ready)
    // ========================================================================
    if (roomCode) {
      onStatus({ connected: false, mode: 'webrtc', roomCode, label: `ODA BAĞLANIYOR: ${roomCode}...` });

      loadPeerJsScript()
        .then(() => {
          if (wantsHost) {
            startWebRtcHost(roomCode);
          } else {
            startWebRtcGuest(roomCode);
          }
        })
        .catch((err) => {
          onStatus({ connected: false, mode: 'error', roomCode, label: err.message });
          onMessage({ type: 'COMMAND_ERROR', message: err.message });
        });

      function startWebRtcHost(code) {
        const world = root.SIM_ENGINE.createSimulationWorld();
        const remoteConns = new Map(); // conn -> { role }
        const peerId = roomToPeerId(code);

        const peer = new root.Peer(peerId, {
          config: { iceServers: ICE_SERVERS }
        });

        function getCounts() {
          let tower = role === 'tower' ? 1 : 0;
          let radar = role === 'radar' ? 1 : 0;
          let strips = role === 'strips' ? 1 : 0;
          for (const info of remoteConns.values()) {
            if (info.role === 'tower') tower++;
            else if (info.role === 'radar') radar++;
            else if (info.role === 'strips') strips++;
          }
          return { total: 1 + remoteConns.size, tower, radar, strips };
        }

        function broadcastSnapshot() {
          const snap = world.serializeSnapshot(getCounts());
          onMessage(snap);
          for (const conn of remoteConns.keys()) {
            if (conn.open) {
              try { conn.send(snap); } catch (_e) {}
            }
          }
        }

        function handleActionFromAnyClient(msg, replyCallback) {
          if (msg.type === 'REGISTER_ROLE') return;
          const res = world.applyAction(msg);
          if (res && res.reply && replyCallback) {
            replyCallback(res.reply);
          }
          broadcastSnapshot();
        }

        // Local host actions go straight to in-browser SIM_ENGINE
        sendFn = (msg) => {
          handleActionFromAnyClient(msg, (reply) => onMessage(reply));
        };

        let lastTick = performance.now();
        const stopTicker = createSteadyTicker(40, () => {
          const now = performance.now();
          const dt = Math.min(0.1, (now - lastTick) / 1000);
          lastTick = now;
          world.tick(dt);
          broadcastSnapshot();
        });

        peer.on('open', () => {
          onStatus({
            connected: true,
            mode: 'webrtc-host',
            roomCode: code,
            label: `ONLINE ODA (KURUCU): ${code}`
          });
          broadcastSnapshot();
        });

        peer.on('connection', (conn) => {
          remoteConns.set(conn, { role: 'unknown' });

          conn.on('open', () => {
            try { conn.send(world.serializeSnapshot(getCounts())); } catch (_e) {}
          });

          conn.on('data', (data) => {
            if (!data || typeof data !== 'object') return;
            if (data.type === 'REGISTER_ROLE') {
              remoteConns.set(conn, { role: data.role || 'unknown' });
              broadcastSnapshot();
              return;
            }
            handleActionFromAnyClient(data, (reply) => {
              if (conn.open) conn.send(reply);
            });
          });

          const cleanup = () => {
            remoteConns.delete(conn);
            broadcastSnapshot();
          };
          conn.on('close', cleanup);
          conn.on('error', cleanup);
        });

        peer.on('error', (err) => {
          // If Host opened a second tab on same device (e.g. Dual view or new tab), seamlessly join existing Host!
          if (err && err.type === 'unavailable-id') {
            stopTicker();
            try { peer.destroy(); } catch (_e) {}
            startWebRtcGuest(code);
          } else {
            onStatus({
              connected: true,
              mode: 'webrtc-host',
              roomCode: code,
              label: `ODA AKTİF (${code})`
            });
          }
        });
      }

      function startWebRtcGuest(code) {
        const peer = new root.Peer({
          config: { iceServers: ICE_SERVERS }
        });
        let activeConn = null;
        let retryTimer = null;

        function connectToHost() {
          if (peer.destroyed) { startWebRtcGuest(code); return; }
          if (peer.disconnected) { try { peer.reconnect(); } catch (_e) {} }
          try { if (activeConn && activeConn !== null) activeConn.close(); } catch (_e) {}
          const conn = peer.connect(roomToPeerId(code), { reliable: true });
          activeConn = conn;

          conn.on('open', () => {
            onStatus({
              connected: true,
              mode: 'webrtc-guest',
              roomCode: code,
              label: `ONLINE ODA: ${code}`
            });
            conn.send({ type: 'REGISTER_ROLE', role });
          });

          conn.on('data', (msg) => {
            if (msg && typeof msg === 'object') {
              onMessage(msg);
            }
          });

          const scheduleRetry = () => {
            if (activeConn !== conn) return; // eski bağlantının kapanışı yeni denemeyi bozmasın
            onStatus({
              connected: false,
              mode: 'webrtc-guest',
              roomCode: code,
              label: `YENİDEN BAĞLANILIYOR (${code})...`
            });
            clearTimeout(retryTimer);
            retryTimer = setTimeout(connectToHost, 2000);
          };
          conn.__retry = scheduleRetry;

          conn.on('close', scheduleRetry);
          conn.on('error', scheduleRetry);
        }

        sendFn = (msg) => {
          if (activeConn && activeConn.open) {
            activeConn.send(msg);
          }
        };

        peer.on('open', connectToHost);
        peer.on('disconnected', () => {
          onStatus({ connected: false, mode: 'webrtc-guest', roomCode: code, label: `YENİDEN BAĞLANILIYOR (${code})...` });
          try { peer.reconnect(); } catch (_e) {}
        });
        peer.on('error', () => {
          onStatus({ connected: false, mode: 'webrtc-guest', roomCode: code, label: `YENİDEN BAĞLANILIYOR (${code})...` });
          clearTimeout(retryTimer);
          retryTimer = setTimeout(connectToHost, 2200);
        });

        // Sessiz kopma: host'tan 6 sn veri gelmezse bağlantıyı düşür ve yeniden dene
        const watchdog = setInterval(() => {
          if (peer.destroyed) { clearInterval(watchdog); return; }
          if (activeConn && activeConn.open && Date.now() - lastMsgAt > 6000) {
            lastMsgAt = Date.now();
            try { activeConn.close(); } catch (_e) {}
            if (activeConn.__retry) activeConn.__retry();
          }
        }, 2000);
      }

      return {
        send: (msg) => sendFn(msg),
        roomCode,
        isOnlineRoom: true
      };
    }

    // ========================================================================
    // PROBE LOCAL NODE SERVER vs STATIC GITHUB PAGES / SOLO BROWSER MODE
    // ========================================================================
    const isFileProto = location.protocol === 'file:';
    if (isFileProto || /\.github\.io$/i.test(location.hostname)) {
      // file:// ve GitHub Pages'te sunucu yok: ./api/info isteği atmadan doğrudan tarayıcı modu
      startLocalBrowserEngine();
    } else {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 550);
      fetch('./api/info', { signal: ctrl.signal })
        .then((r) => {
          clearTimeout(timer);
          if (r.ok) {
            startLocalWebSocket();
          } else {
            startLocalBrowserEngine();
          }
        })
        .catch(() => {
          clearTimeout(timer);
          startLocalBrowserEngine();
        });
    }

    // ========================================================================
    // MODE 2: LOCAL NODE.JS WEBSOCKET SERVER (LAN / Desktop .bat)
    // ========================================================================
    function startLocalWebSocket() {
      let ws = null;
      function connect() {
        const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(`${proto}//${location.host}`);

        ws.addEventListener('open', () => {
          onStatus({ connected: true, mode: 'ws', roomCode: '', label: 'YEREL SUNUCU AKTİF' });
          ws.send(JSON.stringify({ type: 'REGISTER_ROLE', role }));
        });

        ws.addEventListener('message', (ev) => {
          try {
            onMessage(JSON.parse(ev.data));
          } catch (_e) {}
        });

        ws.addEventListener('close', () => {
          onStatus({ connected: false, mode: 'ws', roomCode: '', label: 'SUNUCU BEKLENİYOR...' });
          setTimeout(connect, 1500);
        });
        ws.addEventListener('error', () => { try { ws.close(); } catch (_e) {} });
      }
      sendFn = (msg) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify(msg));
        }
      };
      connect();
    }

    // ========================================================================
    // MODE 3: SERVERLESS BROWSER ENGINE + BROADCASTCHANNEL (GitHub Pages Solo/Dual)
    // ========================================================================
    function startLocalBrowserEngine() {
      const chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ltac_atc_local_bus') : null;
      let isLeader = true;
      let leaderSeenAt = 0;
      let world = null;

      // Quick leader election so if /dual opens /tower + /radar side-by-side on GitHub Pages,
      // one iframe runs the physics engine and syncs the other at 25Hz!
      const myId = `${role}_${Math.random().toString(36).slice(2, 8)}`;

      if (chan) {
        chan.onmessage = (ev) => {
          const m = ev.data;
          if (!m) return;
          if (m.type === 'STATE_UPDATE' && m._leaderId !== myId) {
            leaderSeenAt = Date.now();
            if (isLeader && myId < m._leaderId) {
              // Keep deterministic higher ID as leader
            } else {
              isLeader = false;
            }
            onMessage(m);
          } else if (m._toLeader && isLeader && world) {
            const res = world.applyAction(m.payload);
            if (res && res.reply) {
              chan.postMessage({ _directTo: m._fromId, reply: res.reply });
            }
          } else if (m._directTo === myId && m.reply) {
            onMessage(m.reply);
          }
        };
        chan.postMessage({ _pingLeader: true, _fromId: myId });
      }

      setTimeout(() => {
        if (Date.now() - leaderSeenAt > 160) {
          isLeader = true;
          world = root.SIM_ENGINE.createSimulationWorld();
          let lastTick = performance.now();
          createSteadyTicker(40, () => {
            if (!isLeader) return;
            const now = performance.now();
            const dt = Math.min(0.1, (now - lastTick) / 1000);
            lastTick = now;
            world.tick(dt);
            const snap = world.serializeSnapshot({ total: 1, tower: role === 'tower' ? 1 : 0, radar: role === 'radar' ? 1 : 0, strips: role === 'strips' ? 1 : 0 });
            snap._leaderId = myId;
            onMessage(snap);
            if (chan) chan.postMessage(snap);
          });
        }
        onStatus({
          connected: true,
          mode: 'serverless-local',
          roomCode: '',
          label: 'TARAYICI MODU (SUNUCUSUZ)'
        });
      }, 180);

      sendFn = (msg) => {
        if (isLeader && world) {
          const res = world.applyAction(msg);
          if (res && res.reply) onMessage(res.reply);
        } else if (chan) {
          chan.postMessage({ _toLeader: true, _fromId: myId, payload: msg });
        }
      };
    }

    return {
      send: (msg) => sendFn(msg),
      roomCode: '',
      isOnlineRoom: false
    };
  }

  root.ATC_NET = {
    createATCNetwork,
    sanitizeRoomCode
  };
})(typeof self !== 'undefined' ? self : this);

