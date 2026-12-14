/* =====================================================================
 * BATURATC otomatik taksi rotası (taxi-route.js)
 * engine.js'den SONRA yüklenir. Radar'daki "OTO ROTA" butonu bunu kullanır.
 * Grafik: engine.js'deki GROUND_CHAINS + apron şeritleri (aşağıdaki EXTRA_CHAINS).
 * Yeni bir taksi bağlantısı eklenirse buraya zincir olarak yaz.
 * ===================================================================== */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory;
  else root.TAXI_ROUTE = factory(root.AIRPORT_DATA);
})(typeof window !== 'undefined' ? window : globalThis, function (AIRPORT) {
  'use strict';
  const MAP = AIRPORT.WAYPOINT_MAP;

  // Her stand: stand <-> pushback noktası
  const EXTRA_CHAINS = [];
  AIRPORT.WAYPOINTS.forEach((w) => {
    if (w.category === 'stand' && w.pbId && MAP[w.pbId]) EXTRA_CHAINS.push([w.id, w.pbId]);
  });

  const ids = (prefix, list) => list.map((n) => prefix + n);
  // Apron 1 + 2 şeridi: C1 hattından AP1/2 köşesi üzerinden Apron 2'ye
  EXTRA_CHAINS.push(['A_C1', ...ids('PB', ['1A', '1', '2', '3', '4', '5', '6']), 'AP1_CRN', ...ids('PB', ['7', '8', '9', '10', '11', '12', '13', '14', '345'])]);
  // Apron 3 şeridi (AB, AA, B2 bağlantıları zaten zincirlerde; PB'leri birbirine bağla)
  EXTRA_CHAINS.push(ids('PB', [22, 21, 20, 19, 18, 17, 16, 15]));
  // Apron 4: A3 / E2 / D2 girişleri ve şeritleri
  EXTRA_CHAINS.push(['A3_ENT', ...ids('PB', [101, 102, 103, 104, 105, 106, 107, 108, 109, 110]), 'E2_ENT']);
  EXTRA_CHAINS.push(['A_E1', 'AP4_E2_1', 'E2_ENT']);
  EXTRA_CHAINS.push(['E2_ENT', ...ids('PB', [111, 112, 113, 114, 115, 116, 117, 118, 119, 120])]);
  EXTRA_CHAINS.push(['A_D1', 'AP4_D2_1', 'D2_ENT', 'AP4_D2_2', 'AP4_D2_3', ...ids('PB', [201, 202, 203, 204, 205, 206, 207])]);
  EXTRA_CHAINS.push(['AP4_D2_2', 'PB113']);
  // Apron 5 (kuzey): G hattı sonundan stand şeridine
  EXTRA_CHAINS.push(['N5_4', 'PBP3', 'PBP5', 'PB285', 'PB289']);

  // Taksiden kaçınılması gereken yerler: pist düğümleri ağır maliyetli (geçiş mümkün, tercih edilmez)
  const RUNWAY_PENALTY = 6;

  const adj = new Map(); // id -> Map(neighborId -> cost)
  function link(a, b) {
    const A = MAP[a], B = MAP[b];
    if (!A || !B || A.type === 'air' || B.type === 'air') return;
    const d = Math.hypot(A.x - B.x, A.y - B.y);
    const put = (p, q, node) => {
      if (!adj.has(p)) adj.set(p, new Map());
      const cost = d * (node.category === 'runway' ? RUNWAY_PENALTY : 1);
      const cur = adj.get(p).get(q);
      if (cur === undefined || cost < cur) adj.get(p).set(q, cost);
    };
    put(a, b, B);
    put(b, a, A);
  }

  function expandChain(chain) {
    const seq = [];
    for (let i = 0; i < chain.length - 1; i++) {
      const a = chain[i], b = chain[i + 1];
      seq.push(a);
      for (let k = 1; k <= 2; k++) {
        const sid = `${a}__${b}_${k}`;
        if (MAP[sid]) seq.push(sid);
      }
    }
    seq.push(chain[chain.length - 1]);
    for (let i = 0; i < seq.length - 1; i++) link(seq[i], seq[i + 1]);
  }
  (AIRPORT.GROUND_CHAINS || []).forEach(expandChain);
  EXTRA_CHAINS.forEach(expandChain);

  function dijkstra(from, to) {
    if (!adj.has(from) || !adj.has(to)) return null;
    const dist = new Map([[from, 0]]);
    const prev = new Map();
    const open = new Set([from]);
    const done = new Set();
    while (open.size) {
      let u = null, best = Infinity;
      for (const n of open) { const d = dist.get(n); if (d < best) { best = d; u = n; } }
      open.delete(u);
      if (u === to) break;
      done.add(u);
      for (const [v, c] of adj.get(u)) {
        if (done.has(v)) continue;
        const nd = best + c;
        if (nd < (dist.has(v) ? dist.get(v) : Infinity)) { dist.set(v, nd); prev.set(v, u); open.add(v); }
      }
    }
    if (!dist.has(to)) return null;
    const path = [to];
    while (path[0] !== from) path.unshift(prev.get(path[0]));
    return { path, cost: dist.get(to) };
  }

  function nearestNodes(x, y, maxDist, count) {
    const list = [];
    for (const id of adj.keys()) {
      const w = MAP[id];
      const d = Math.hypot(w.x - x, w.y - y);
      if (d <= maxDist) list.push({ id, d });
    }
    list.sort((p, q) => p.d - q.d);
    return list.slice(0, count);
  }

  /**
   * Uçağın (x, y, headingRad) bulunduğu yerden hedef noktaya en kısa taksi rotası.
   * Dönüş: { ids: [...waypointId], lengthM } veya { error: '...' }
   */
  function findRoute(x, y, headingRad, destId) {
    if (!adj.has(destId)) return { error: 'Bu nokta taksi ağına bağlı değil (hedef olarak stand, taksi veya pist noktası seçin).' };
    // Uçak bir stand'ın üzerindeyse (≤30 m) rota o stand'dan (pushback noktası üzerinden) başlasın
    let starts = nearestNodes(x, y, 30, 6).filter((n) => MAP[n.id].category === 'stand').slice(0, 1);
    if (!starts.length) starts = nearestNodes(x, y, 160, 4);
    if (!starts.length) return { error: 'Uçak taksi ağından uzakta; önce bir taksi noktasına ışınlayın.' };
    let best = null;
    const hx = Math.cos(headingRad || 0), hy = Math.sin(headingRad || 0);
    for (const s of starts) {
      const r = dijkstra(s.id, destId);
      if (!r) continue;
      const w = MAP[s.id];
      const behind = (w.x - x) * hx + (w.y - y) * hy < -4;
      const score = s.d + r.cost + (behind && r.path.length > 1 ? 60 : 0);
      if (!best || score < best.score) best = { score, r, startId: s.id };
    }
    if (!best) return { error: 'Bu hedefe taksi bağlantısı bulunamadı.' };
    // Doğrusal ara düğümleri ele: yalnız başlangıç, hedef ve dönüş/kavşak noktalarını bırak
    const full = best.r.path;
    const out = full.filter((id, i) => i === 0 || i === full.length - 1 || !MAP[id].isSubNode);
    let len = 0;
    for (let i = 0; i < full.length - 1; i++) len += Math.hypot(MAP[full[i]].x - MAP[full[i + 1]].x, MAP[full[i]].y - MAP[full[i + 1]].y);
    // Uçak zaten başlangıç düğümündeyse (≤12 m) onu rotaya katma
    if (out.length > 1 && Math.hypot(MAP[out[0]].x - x, MAP[out[0]].y - y) <= 12) out.shift();
    if (!out.length || (out.length === 1 && Math.hypot(MAP[out[0]].x - x, MAP[out[0]].y - y) <= 12)) return { error: 'Uçak zaten bu noktada.' };
    return { ids: out, lengthM: Math.round(len) };
  }

  return { findRoute, _adj: adj, _chains: EXTRA_CHAINS };
});
