// Canli senkron eski veriyle ortak kaydi ezmesin mi?   node test_senkron.js
// Iki/uc "tarayici" ayni sahte Supabase satirini paylasir (ayni kullanici hesabi).
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const kod = fs.readFileSync(__dirname + '/supplier-sync.js', 'utf8');
const bekle = (ms = 0) => new Promise(r => setTimeout(r, ms));

const sunucu = { satir: null, aboneler: [], gecikme: 5 };   // gecikme: buyuk satirin cekilme suresi
function sahteSupabase(uid) {
  const tablo = ad => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => {
      await bekle(ad === 'supplier_sync' ? sunucu.gecikme : 5);
      if (ad !== 'supplier_sync') return { data: null };
      return { data: sunucu.satir ? { data: JSON.parse(JSON.stringify(sunucu.satir.data)) } : null };
    } }) }),
    upsert: async obj => {
      await bekle(5);
      sunucu.satir = JSON.parse(JSON.stringify(obj));
      sunucu.aboneler.forEach(cb => setTimeout(() => cb({ new: JSON.parse(JSON.stringify(obj)) }), 1));
      return { error: null };
    }
  });
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: uid, email: 'x@y' } } } }) },
    from: tablo,
    channel: () => { const ch = { on: (_a, _b, cb) => { ch.cb = cb; return ch; }, subscribe: () => { sunucu.aboneler.push(ch.cb); } }; return ch; }
  };
}
function tarayici(ad, yerel, uid = 'ayni-kullanici') {
  const depo = Object.assign({}, yerel), oturum = {};
  const ls = {
    getItem: k => (k in depo ? depo[k] : null), setItem: (k, v) => { depo[k] = String(v); },
    removeItem: k => { delete depo[k]; }, key: i => Object.keys(depo)[i], get length() { return Object.keys(depo).length; }
  };
  const g = {
    localStorage: ls, sessionStorage: { getItem: k => oturum[k] || null, setItem: (k, v) => { oturum[k] = v; }, removeItem: k => { delete oturum[k]; } },
    location: { search: '', reload: () => { g.yenilendi = (g.yenilendi || 0) + 1; } },
    document: { readyState: 'complete', body: { setAttribute() {} }, activeElement: null },
    CustomEvent: function () {}, console: { log() {}, warn() {} }, setTimeout, clearTimeout, Promise, Object, JSON, Math, Date,
    supabase: { createClient: () => sahteSupabase(uid) }, applySyncedDataInPlace: () => { g.yerinde = (g.yerinde || 0) + 1; }
  };
  g.window = g; g.window.dispatchEvent = () => {};
  vm.createContext(g); vm.runInContext(kod, g);
  g.ad = ad; g.depo = depo;
  return g;
}
const PPM = 'ppmTarget_kursun', HATA = 'hataHedefi_kursun';

(async () => {
  // Ortak kayit: kullanici hedefi 10000/4 yapmis
  sunucu.satir = { data: { [PPM]: '10000', [HATA]: '4', selectedSuppliers: '[guncel]' } };

  // 1) Eski verili tarayici acilir; uzak veri (2,5 MB) 2 sn'de gelir, sayfa bu arada kendi eski verisini yazar
  sunucu.gecikme = 2000;
  const B = tarayici('B', { [PPM]: '1000', [HATA]: '2', selectedSuppliers: '[eski]' });
  B.localStorage.setItem('selectedSuppliers', '[eski-yeniden-yazildi]');   // acilis yazmasi
  B.localStorage.setItem(PPM, '1000');
  await bekle(1500);
  assert.strictEqual(sunucu.satir.data[PPM], '10000', '1a0: cekme bitmeden yazilmamali');
  await bekle(1000);
  sunucu.gecikme = 5;
  assert.strictEqual(sunucu.satir.data[PPM], '10000', '1a: acilis yazmasi ortak hedefi ezmemeli');
  assert.strictEqual(sunucu.satir.data.selectedSuppliers, '[guncel]', '1b: eski liste gitmemeli');
  assert.strictEqual(B.depo[PPM], '10000', '1c: B ortak degeri almali');
  assert.strictEqual(B.yenilendi, 1, '1d: B bir kez yenilenmeli');
  assert.strictEqual(B.window.__erpSyncPending, true, '1e: yenilenirken Drive yedegi hala beklemede');

  // 2) Ayni hesap iki tarayicida: A degistirir, C (ayni kullanici) aninda alir
  const A = tarayici('A', { ...sunucu.satir.data });
  const C = tarayici('C', { ...sunucu.satir.data });
  await bekle(50);
  assert.strictEqual(A.window.__erpSyncPending, false, '2a: A hazir');
  A.localStorage.setItem(HATA, '5');
  await bekle(1400);
  assert.strictEqual(sunucu.satir.data[HATA], '5', '2b: A yazdi');
  assert.strictEqual(C.depo[HATA], '5', '2c: ayni hesabin obur tarayicisi degisikligi almali');
  assert.strictEqual(A.yerinde, undefined, '2d: A kendi yazimini yeniden uygulamamali');

  // 3) Kopuk/uyuyan sekme: baskasinin duzeltmesini kacirdi, sonra kendi anahtarini degistirir
  sunucu.satir.data['ppmTarget_ayka'] = '7000';           // abonelige dusmeyen uzak duzeltme
  C.localStorage.setItem('supplierInfoMap', '{"x":1}');
  await bekle(1400);
  assert.strictEqual(sunucu.satir.data['ppmTarget_ayka'], '7000', '3a: C yalniz kendi degistirdigini yazmali');
  assert.strictEqual(sunucu.satir.data.supplierInfoMap, '{"x":1}', '3b: C nin duzenlemesi gitti');
  assert.strictEqual(sunucu.satir.data[HATA], '5', '3c: A nin elle duzeltmesi korundu');

  // 4) Gonderilmemis yerel duzenleme, gelen eski degerle ezilmez
  A.localStorage.setItem(PPM, '12000');                   // henuz gonderilmedi (1,2 sn bekliyor)
  sunucu.aboneler.forEach(cb => cb({ new: { data: { [PPM]: '10000', __sekme: 'baska' } } }));
  assert.strictEqual(A.depo[PPM], '12000', '4a: bekleyen duzenleme korunmali');
  await bekle(1400);
  assert.strictEqual(sunucu.satir.data[PPM], '12000', '4b: duzenleme gonderildi');

  // 5) Silinen anahtar uzaktan da silinir; zorla gonderim yalniz degisenleri yazar
  A.localStorage.removeItem('ppmTarget_ayka');
  const r = await A.window.__erpForcePush();
  assert(r.ok, '5a: zorla gonderim');
  assert(!('ppmTarget_ayka' in sunucu.satir.data), '5b: silinen anahtar uzaktan da silindi');
  assert.strictEqual(sunucu.satir.data.supplierInfoMap, '{"x":1}', '5c: baskasinin anahtari durdu');

  console.log('test_senkron: tum kontroller gecti');
  process.exit(0);
})().catch(e => { console.error('HATA', e.message); process.exit(1); });
