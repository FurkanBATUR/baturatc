# BATURATC sürüm notları

Güncel sürüm: **v1.2.0** (16 Aralık 2026)

## Sürümler

### v1.2.0
- **PAS (pas geçme / go-around):** iniş yaklaşmasındaki uçak inişi iptal eder, mevcut yönde pattern irtifasına (650 ft) tırmanır. Yerdeki veya iniş safhasında olmayan uçakta uyarı verir. Komut kutusunda TAXI/FLY'ın solundaki ince düğme.
- Komut kutularında kısayol harfleri (T, G, F, H) küçük ve saydam olarak sağ altta gösterilir.
- GitHub Pages'te gereksiz `./api/info` isteği kaldırıldı (doğrudan tarayıcı modu); yerel sunucuda eskisi gibi denenir.
- Temizlik, uçak listesi ve yasaklı bölge düzeltmeleri bu sürüme dahildir (v1.1.1'den beri).

### v1.1.1
- Radar uçak listesi minimal hale getirildi: Havada / Yerde / Follow Me & Araç grupları, kalkış (🛫) ve varış (🛬) simgesi.

### v1.1.0
- Kule: mobilde iki parmakla zoom, parmakların ortasına doğru çalışır.
- CSS ve JS ayrı dosyalara bölündü (`tower.css/js`, `radar.css/js`).
- Telefonda akıcılık: düşük çözünürlük tavanı ve otomatik çözünürlük ayarı.
- Radar: **OTO ROTA** (hedef noktaya en kısa taksi rotası), **✈ LİSTE** (uçak ve araç listesi).
- PWA: telefona uygulama olarak yüklenebilir, tam ekran açılır (`manifest.webmanifest`, `sw.js`, `pwa.js`, ikonlar).

### v1.0.0
- Bu güncellemeden önceki canlı sürüm.

## Sürüm etiketi nasıl koyulur (GitHub, tarayıcıdan)
1. Repo sayfasında sağdaki **Releases** ➔ **Create a new release**.
2. **Choose a tag** kutusuna `v1.1.0` yaz ➔ **Create new tag**.
3. Target: `main`. Başlığa sürüm adını yaz, **Publish release**.

İlk etiketi, yeni dosyaları yüklemeden **önce** o anki hâl için `v1.0.0` olarak koy. Böylece bir şey bozulursa dönebileceğin sağlam bir nokta olur.

## Eski sürüme dönmek
- **Release'ten:** Releases ➔ istediğin sürüm ➔ **Source code (zip)** indir ➔ içindekileri repoya yükle (aynı adlı dosyaların üstüne yaz).
- **Tek değişikliği geri almak:** repo ➔ **Commits** ➔ ilgili commit ➔ **Revert**.

## Yeni sürüm çıkarırken kontrol listesi
1. `pwa.js` içindeki `BATURATC_VERSION` ve `sw.js` içindeki `CACHE_VERSION` aynı olsun.
2. Değiştirdiğin dosyanın HTML içindeki `?v=` numarasını artır (tarayıcı eski dosyayı tutmasın).
3. Release etiketi koy ve bu dosyaya bir satır ekle.

## Dosya haritası
| Dosya | Ne işe yarar |
|---|---|
| `index.html` | Ana sayfa, oda kurma/katılma |
| `tower.html`, `tower.css`, `tower.js` | 3D kule ekranı |
| `radar.html`, `radar.css`, `radar.js` | Yönetici radar paneli |
| `strips.html` | Strip holder |
| `dual.html` | Çift ekran test |
| `engine.js` | Ortak motor: havalimanı verisi, simülasyon, ağ |
| `taxi-route.js` | Oto rota (taksi bağlantı grafiği) |
| `pwa.js`, `sw.js`, `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png` | Telefona yükleme (PWA) |
