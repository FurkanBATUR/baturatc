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
