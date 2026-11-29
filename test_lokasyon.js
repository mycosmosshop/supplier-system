// Lokasyon ortak kayitta: ortak deger yereli yener, eski yerel kayit yalniz eksikse ve senkron hazir olunca tohumlanir.
//   node test_lokasyon.js
const fs = require('fs'), assert = require('assert');
const src = fs.readFileSync(__dirname + '/index.html', 'utf8');
const al = (bas, son) => { const i = src.indexOf(bas), j = src.indexOf(son, i); assert(i > 0 && j > i, bas); return src.slice(i, j); };
const kod = al('function normalizeName(name)', '// ========= ') + al('function _lokAnahtar(ad)', '// Lokasyonu IndexedDB');
const bekle = ms => new Promise(r => setTimeout(r, ms));

function ortam(idbLok) {
  const ls = {};
  const kayit = { result: idbLok ? { locations: idbLok } : null };
  const db = { transaction: () => ({ objectStore: () => ({ get: () => { const rq = { result: kayit.result }; setTimeout(() => rq.onsuccess && rq.onsuccess(), 1); return rq; } }) }) };
  const g = {
    localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); } },
    window: { __erpSyncPending: true }, db, LOCATION_STORE_NAME: 'x', console: { log() {}, error() {} }, setTimeout, Promise, JSON
  };
  const api = new Function('g', 'with (g) {' + kod + '; return { getSavedLocation, _lokAnahtar }; }')(g);
  return [g, ls, api];
}

(async () => {
  // 1) Ortak kayit varsa IndexedDB'deki eski deger kullanilmaz
  let [g, ls, api] = ortam(['Veliköy']);
  ls[api._lokAnahtar('KURŞUN AMBALAJ')] = JSON.stringify(['Veliköy', 'Sakarya']);
  assert.deepStrictEqual(await api.getSavedLocation('KURŞUN AMBALAJ'), ['Veliköy', 'Sakarya'], '1');

  // 2) Ortak kayit yoksa yerel okunur; senkron hazir olana dek tohum YAZILMAZ
  [g, ls, api] = ortam(['Eskişehir']);
  const k = api._lokAnahtar('ARCHROMA');
  assert.deepStrictEqual(await api.getSavedLocation('ARCHROMA'), ['Eskişehir'], '2a');
  assert.strictEqual(ls[k], undefined, '2b: senkron hazir degilken yazmamali');
  // ortak veri cekildi ve baska kullanicinin degeri geldi → tohum ezmemeli
  ls[k] = JSON.stringify(['Veliköy', 'Sakarya']); g.window.__erpSyncPending = false;
  await bekle(2100);
  assert.strictEqual(ls[k], JSON.stringify(['Veliköy', 'Sakarya']), '2c: ortak deger korunmali');

  // 3) Ortak kayitta hic yoksa senkron hazir olunca yereldeki tohumlanir
  [g, ls, api] = ortam(['Bursa']);
  await api.getSavedLocation('ATAFIBER');
  g.window.__erpSyncPending = false;
  await bekle(2100);
  assert.strictEqual(ls[api._lokAnahtar('ATAFIBER')], JSON.stringify(['Bursa']), '3');

  console.log('test_lokasyon: tum kontroller gecti');
})().catch(e => { console.error('HATA', e.message); process.exit(1); });
