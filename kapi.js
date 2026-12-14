// Şifre kapısı: giriş yapılmadıysa sayfa yüklenmeden şifre ekranına gider.
(function () {
  var ok = false;
  try { ok = sessionStorage.getItem('atc_giris') === '4160f0b8f74053c8c07e8d581fde9d9086d1f54f569c67ef4630989d1bd274d5'; } catch (e) {}
  if (!ok) {
    window.stop();
    location.replace('sifre.html?git=' + encodeURIComponent(location.pathname.split('/').pop() + location.search));
  }
})();

// Sunucu anahtarı: durum.json içinde "acik": false ise herkes kapalı sayfasına gider.
(function () {
  function kontrol() {
    fetch('durum.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) { if (d.acik === false) location.replace('kapali.html'); })
      .catch(function () {});
  }
  kontrol();
  setInterval(kontrol, 30000);
})();
