import { firebaseConfig } from './config.js';
import { initializeApp, getAuth, signInAnonymously, onAuthStateChanged, initializeFirestore, persistentLocalCache, persistentSingleTabManager, doc, collection, setDoc, deleteDoc, onSnapshot } from './firebase.js';

const $ = id => document.getElementById(id);
const fmt = n => (Math.round(n * 10) / 10).toLocaleString('nb-NO', { maximumFractionDigits: 1 });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const dagNavn = s => { const [y, m, d] = String(s).split('-').map(Number); if (!y) return s; return new Date(y, m - 1, d).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' }); };
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const nyKode = () => { const a = '23456789abcdefghjkmnpqrstuvwxyz'; const b = crypto.getRandomValues(new Uint8Array(24)); return [...b].map(x => a[x % a.length]).join(''); };
const rate = () => meta.kurs || live || 0.29;
const kr = n => '≈ ' + Math.round(n * rate()).toLocaleString('nb-NO') + ' kr';
async function hentKurs() {
  if (live && Date.now() - liveTid < 6 * 3600e3) return;
  const kilder = [
    ['https://open.er-api.com/v6/latest/THB', j => j?.rates?.NOK],
    ['https://api.frankfurter.dev/v1/latest?base=THB&symbols=NOK', j => j?.rates?.NOK],
  ];
  for (const [url, pick] of kilder) {
    try { const v = +pick(await (await fetch(url)).json()); if (v > 0 && v < 10) { live = v; liveTid = Date.now(); store.set('kursLive', v); store.set('kursTid', liveTid); render(); fyllSet(); return; } } catch {}
  }
}
const KAT = [['mat', 'Mat'], ['dagligvarer', 'Dagligvarer'], ['transport', 'Transport'], ['hotell', 'Hotell'], ['aktiviteter', 'Aktiviteter'], ['annet', 'Annet']];
const katNavn = k => (KAT.find(x => x[0] === k) || KAT[KAT.length - 1])[1];
let kat = '';
const gyldig = k => /^[a-z0-9]{20,64}$/.test(k || '');

let live = +store.get('kursLive') || 0, liveTid = +store.get('kursTid') || 0;
let fs, kode = null, meta = { n1: 'Person 1', n2: 'Person 2', kurs: 0 }, posts = [], kind = 'delt', sure = null, unsub = [];

function vis(v) { for (const id of ['vStart', 'vKasse', 'vSet']) $(id).classList.toggle('hide', id !== v);  scrollTo(0, 0); }
const lenke = () => location.origin + location.pathname + '?k=' + kode;

// ---------- oppstart ----------
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentSingleTabManager() }) });

const fraUrl = new URLSearchParams(location.search).get('k');
if (gyldig(fraUrl)) { kode = fraUrl; store.set('kassekode', kode); }
else if (gyldig(store.get('kassekode'))) { kode = store.get('kassekode'); history.replaceState(null, '', lenke()); }

let klar;
const innlogget = new Promise(r => (klar = r));
onAuthStateChanged(auth, u => { if (u) klar(u); });
signInAnonymously(auth).catch(e => { if (!auth.currentUser) $(kode ? 'status' : 'startMsg').textContent = 'Får ikke kontakt. Sjekk nettet og åpne appen igjen.'; console.warn(e); });

$('f-dato').value = today();
if (kode) aapne(); else vis('vStart');
hentKurs();
addEventListener('visibilitychange', () => { if (!document.hidden) hentKurs(); });

// ---------- start-skjema ----------
$('fNy').addEventListener('submit', async e => {
  e.preventDefault();
  const n1 = $('n1').value.trim().slice(0, 20), n2 = $('n2').value.trim().slice(0, 20);
  const s1 = +$('s1').value || 0, s2 = +$('s2').value || 0;
  if (!n1 || !n2) return;
  $('startMsg').textContent = 'Lager kassen …';
  e.submitter && (e.submitter.disabled = true);
  try {
    await innlogget;
    const k = nyKode();
    await setDoc(doc(fs, 'kasser', k), { n1, n2, laget: Date.now() });
    if (s1 || s2) await setDoc(doc(collection(fs, 'kasser', k, 'poster')), { type: 'inn', deling: 'inn', tekst: 'Startkasse', a: s1, b: s2, dato: today(), laget: Date.now() });
    kode = k; store.set('kassekode', k); history.replaceState(null, '', lenke());
    $('startMsg').textContent = '';
    aapne(true);
  } catch (err) { $('startMsg').textContent = 'Kunne ikke lage kassen. Sjekk nettet og prøv igjen.'; console.warn(err); }
});
$('fBli').addEventListener('submit', e => {
  e.preventDefault();
  let v = $('kode').value.trim();
  const m = v.match(/[?&]k=([a-z0-9]+)/i); if (m) v = m[1];
  v = v.toLowerCase();
  if (!gyldig(v)) { $('startMsg').textContent = 'Koden ser ikke riktig ut. Lim inn hele lenken eller koden.'; return; }
  kode = v; store.set('kassekode', v); history.replaceState(null, '', lenke()); aapne();
});

// ---------- kassen ----------
async function aapne(ny) {
  vis('vKasse');
  if (ny) $('status').textContent = 'Kassen er laget! Send lenken til den andre under Innstillinger.';
  fyllSet(); render();
  const timer = setTimeout(() => { if (!posts.length) $('status').textContent = 'Venter på nett … Tallene vises når appen får kontakt.'; }, 10000);
  await innlogget;
  unsub.forEach(f => f()); unsub = [];
  unsub.push(onSnapshot(doc(fs, 'kasser', kode), s => {
    if (s.exists()) { const d = s.data(); meta = { n1: String(d.n1 || 'Person 1'), n2: String(d.n2 || 'Person 2'), kurs: +d.kurs > 0 ? +d.kurs : 0, dager: +d.dager > 0 ? Math.round(+d.dager) : 0, start: /^\d{4}-\d{2}-\d{2}$/.test(d.start || '') ? d.start : '' }; fyllSet(); render(); }
    else if (!s.metadata.fromCache) $('status').textContent = 'Fant ingen kasse med denne koden. Sjekk lenken i Innstillinger.';
  }, err => { $('status').textContent = 'Fikk ikke åpnet kassen.'; console.warn(err); }));
  unsub.push(onSnapshot(collection(fs, 'kasser', kode, 'poster'), { includeMetadataChanges: true }, s => {
    posts = s.docs.map(d => ({ id: d.id, ...d.data(), venter: d.metadata.hasPendingWrites }));
    clearTimeout(timer);
    $('status').textContent = s.metadata.fromCache ? 'Uten nett: viser det som er lagret på telefonen.' : '';
    render();
  }, err => { clearTimeout(timer); $('status').textContent = 'Mistet kontakten med kassen. Åpne appen igjen.'; console.warn(err); }));
}

function calc() {
  let i1 = 0, i2 = 0, b1 = 0, b2 = 0;
  for (const p of posts) { const a = +p.a || 0, b = +p.b || 0; if (p.type === 'inn') { i1 += a; i2 += b; } else { b1 += a; b2 += b; } }
  return { i1, i2, b1, b2, g1: i1 - b1, g2: i2 - b2 };
}

function setKind(k) {
  kind = k;
  document.querySelectorAll('#seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k));
  $('katWrap').classList.toggle('hide', k === 'inn');
  const two = k === 'hver' || k === 'inn';
  $('rTo').classList.toggle('hide', !two);
  $('lBelop').classList.toggle('hide', two);
  $('f-tekst').placeholder = k === 'inn' ? 'F.eks. nytt uttak i minibank' : 'F.eks. middag, taxi, hotell';
}
document.querySelectorAll('#seg button').forEach(b => b.addEventListener('click', () => setKind(b.dataset.k)));
$('katSeg').innerHTML = KAT.map(([k, n]) => `<button type="button" data-kat="${k}" aria-pressed="false">${n}</button>`).join('');
function setKat(k) { kat = kat === k ? '' : k; document.querySelectorAll('#katSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.kat === kat)); }
$('katSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setKat(b.dataset.kat); });

function render() {
  const { n1, n2 } = meta, c = calc(), inn = c.i1 + c.i2, igjen = inn - c.b1 - c.b2;
  for (const [id, v] of [['pn1', n1], ['pn2', n2], ['l1', n1], ['l2', n2]]) $(id).textContent = v;
  $('kb1').textContent = 'Bare ' + n1; $('kb2').textContent = 'Bare ' + n2;
  $('kasse').firstChild.nodeValue = fmt(igjen) + ' ';
  $('kasseKr').textContent = kr(igjen);
  $('kasseSub').textContent = inn ? `av ${fmt(inn)} baht lagt inn. Brukt til sammen ${fmt(c.b1 + c.b2)} baht. Kurs: 100 baht = ${(rate() * 100).toLocaleString('nb-NO', { maximumFractionDigits: 2 })} kr${meta.kurs ? ' (egen)' : live ? ' (dagens)' : ' (omtrentlig)'}.` : 'Kassen er tom. Legg inn pengene med «Fyll på kassen».';
  $('bar1').style.width = inn ? Math.max(0, c.g1) / inn * 100 + '%' : '0';
  $('bar2').style.width = inn ? Math.max(0, c.g2) / inn * 100 + '%' : '0';
  $('ig1').textContent = fmt(c.g1); $('ig1').classList.toggle('neg', c.g1 < 0);
  $('ig2').textContent = fmt(c.g2); $('ig2').classList.toggle('neg', c.g2 < 0);
  $('ps1').textContent = `${kr(c.g1)} · brukt ${fmt(c.b1)} av ${fmt(c.i1)}`;
  $('ps2').textContent = `${kr(c.g2)} · brukt ${fmt(c.b2)} av ${fmt(c.i2)}`;
  let txt, sm = '';
  if (c.g1 < 0) { txt = `${n1} skylder ${n2} ${fmt(-c.g1)} baht (${kr(-c.g1)})`; sm = `${n1} har brukt mer enn sin del av kassen.`; }
  else if (c.g2 < 0) { txt = `${n2} skylder ${n1} ${fmt(-c.g2)} baht (${kr(-c.g2)})`; sm = `${n2} har brukt mer enn sin del av kassen.`; }
  else { txt = 'Ingen skylder noe'; const d = c.b1 - c.b2; sm = Math.abs(d) < 0.05 ? 'Dere har brukt like mye.' : `${d > 0 ? n1 : n2} har brukt ${fmt(Math.abs(d))} baht mer. Deler dere kassen nå, får ${n1} ${fmt(c.g1)} og ${n2} ${fmt(c.g2)}.`; }
  // Budsjett per dag
  const bd = $('perDag');
  if (meta.dager) {
    const kjop = posts.filter(p => p.type !== 'inn').map(p => String(p.dato)).sort();
    const start = meta.start || kjop[0] || '';
    const dagNr = d => { const [y, m, dd] = String(d).split('-').map(Number); return Date.UTC(y, m - 1, dd) / 864e5; };
    const brukteDager = start ? Math.max(0, dagNr(today()) - dagNr(start)) : 0;
    const igjenDager = Math.max(1, meta.dager - brukteDager);
    const iDag = posts.filter(p => p.type !== 'inn' && p.dato === today()).reduce((t, p) => t + (+p.a || 0) + (+p.b || 0), 0);
    const pd = Math.max(0, igjen) / igjenDager;
    bd.classList.remove('hide');
    bd.innerHTML = `<div class="pdTop"><span>Dere kan bruke</span><b>${esc(fmt(Math.floor(pd)))} baht per dag</b><span>${esc(kr(pd))} · ${esc(fmt(Math.floor(pd / 2)))} baht hver</span></div><div class="pdSub">${esc(igjenDager)} ${igjenDager === 1 ? 'dag' : 'dager'} igjen av ${esc(meta.dager)}. Brukt i dag: ${esc(fmt(iDag))} baht${iDag > pd ? ' – over dagsbudsjettet' : ''}.</div>`;
    bd.classList.toggle('over', iDag > pd);
  } else bd.classList.add('hide');

  const s = $('settle'); s.className = 'settle' + (c.g1 < 0 || c.g2 < 0 ? ' owe' : '');
  s.innerHTML = esc(txt) + '<span>' + esc(sm) + '</span>';
  s.dataset.txt = txt;

  // Søylediagram: forbruk per dag
  {
    const dn = d => { const [y, m, dd] = String(d).split('-').map(Number); return Date.UTC(y, m - 1, dd) / 864e5; };
    const fra = n => { const t = new Date(n * 864e5); return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0'); };
    const perDag = {};
    for (const p of posts) if (p.type !== 'inn') perDag[p.dato] = (perDag[p.dato] || 0) + (+p.a || 0) + (+p.b || 0);
    const datoer = Object.keys(perDag).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    const el = $('sylerWrap');
    if (!datoer.length) { el.innerHTML = '<p class="empty">Søylene dukker opp når dere legger inn det første kjøpet.</p>'; }
    else {
      const s0 = dn(meta.start || datoer[0]);
      const slutt = Math.max(dn(datoer[datoer.length - 1]), meta.dager ? s0 + meta.dager - 1 : dn(today()));
      const n = Math.min(60, Math.max(1, slutt - s0 + 1));
      const budsjett = meta.dager ? inn / meta.dager : 0;
      const dager = Array.from({ length: n }, (_, i) => { const d = fra(s0 + i); return { d, v: perDag[d] || 0, i: i + 1 }; });
      const maks = Math.max(budsjett, ...dager.map(x => x.v)) || 1;
      const iDag = today();
      el.innerHTML = `<div class="syler scroll">${budsjett ? `<div class="bline" style="bottom:calc(${(budsjett / maks * 100).toFixed(1)}% * .78 + 22px)"><span>Budsjett ${esc(fmt(Math.floor(budsjett)))}</span></div>` : ''}${dager.map(x => `<div class="sy${x.d === iDag ? ' idag' : ''}${budsjett && x.v > budsjett ? ' over' : ''}" title="${esc(dagNavn(x.d))}: ${esc(fmt(x.v))} baht"><span class="sv">${x.v ? esc(x.v >= 1000 ? (Math.round(x.v / 100) / 10).toLocaleString('nb-NO') + 'k' : fmt(x.v)) : ''}</span><i style="height:${(x.v / maks * 78).toFixed(1)}%"></i><span class="sd">${x.i}</span></div>`).join('')}</div><p class="sylInfo">Dag 1 = ${esc(dagNavn(fra(s0)))}.${budsjett ? ' Stiplet linje = dagsbudsjett. Svarte søyler = over budsjett.' : ''}</p>`;
    }
  }

  const tot = {}; let sumAlle = 0;
  for (const p of posts) if (p.type !== 'inn') { const v = (+p.a || 0) + (+p.b || 0); const k = KAT.some(x => x[0] === p.kat) ? p.kat : 'annet'; tot[k] = (tot[k] || 0) + v; sumAlle += v; }
  const rows = KAT.filter(([k]) => tot[k]).sort((x, y) => tot[y[0]] - tot[x[0]]);
  const FARGER = ['#ec5b24', '#141414', '#f6a27f', '#8a8580', '#7a2e12', '#c9c5bf'];
  let acc = 0;
  const kake = rows.map(([k], i) => { const fra = acc / sumAlle * 360; acc += tot[k]; return `${FARGER[i]} ${fra.toFixed(2)}deg ${(acc / sumAlle * 360).toFixed(2)}deg`; }).join(',');
  const kakeHtml = rows.length ? `<div class="kake"><div class="pie" style="background:conic-gradient(${kake})" role="img" aria-label="Kakediagram over kategorier"></div><ul class="leg">${rows.map(([k, n], i) => `<li><span class="sw" style="background:${FARGER[i]}"></span><span>${n}</span><b>${Math.round(tot[k] / sumAlle * 100)} %</b></li>`).join('')}</ul></div>` : '';
  $('katListe').innerHTML = kakeHtml + (rows.length ? rows.map(([k, n]) => `<div class="krow"><div class="khead"><span>${n}</span><span><b>${esc(fmt(tot[k]))} baht</b> · ${esc(kr(tot[k]))} · ${Math.round(tot[k] / sumAlle * 100)} %</span></div><div class="kbar"><i style="width:${(tot[k] / tot[rows[0][0]] * 100).toFixed(1)}%"></i></div></div>`).join('') : '<p class="empty">Når dere legger inn kjøp med kategori, ser dere her hva pengene går til.</p>');

  const sorted = [...posts].sort((a, b) => String(b.dato).localeCompare(String(a.dato)) || (b.laget || 0) - (a.laget || 0));
  if (!sorted.length) { $('liste').innerHTML = '<p class="empty">Ingen poster ennå.</p>'; return; }
  const days = {}; for (const p of sorted) (days[p.dato] ??= []).push(p);
  $('liste').innerHTML = Object.entries(days).map(([d, ps]) => {
    const sum = ps.filter(p => p.type !== 'inn').reduce((t, p) => t + (+p.a || 0) + (+p.b || 0), 0);
    return `<div class="day"><h3><span>${esc(dagNavn(d))}</span><span>${sum ? esc(fmt(sum)) + ' baht · ' + esc(kr(sum)) : ''}</span></h3><ul>${ps.map(p => {
      const inn = p.type === 'inn', a = +p.a || 0, b = +p.b || 0;
      const chip = (v, n, cl) => v ? `<span class="chip ${inn ? 'inn' : cl}">${inn ? '+' : ''}${esc(n)} ${esc(fmt(v))}</span>` : '';
      return `<li><div class="w"><div>${esc(p.tekst || (inn ? 'Påfyll' : 'Kjøp'))}${p.venter ? ' <small class="sub">(synkes)</small>' : ''}</div><div class="krl">${inn ? '' : esc(katNavn(p.kat)) + ' · '}${esc(fmt(a + b))} baht · ${esc(kr(a + b))}</div><div class="chips">${chip(a, n1, 'c1')}${chip(b, n2, 'c2')}</div></div><button type="button" class="x${sure === p.id ? ' sure' : ''}" data-id="${esc(p.id)}" aria-label="Slett ${esc(p.tekst || 'post')}">${sure === p.id ? 'Slett?' : '✕'}</button></li>`;
    }).join('')}</ul></div>`;
  }).join('');
}

$('liste').addEventListener('click', e => {
  const b = e.target.closest('.x'); if (!b) return;
  const id = b.dataset.id;
  if (sure !== id) { sure = id; render(); setTimeout(() => { if (sure === id) { sure = null; render(); } }, 4000); return; }
  sure = null;
  deleteDoc(doc(fs, 'kasser', kode, 'poster', id)).catch(err => { $('status').textContent = 'Kunne ikke slette.'; console.warn(err); });
});

$('f').addEventListener('submit', e => {
  e.preventDefault();
  const msg = $('msg');
  let a = 0, b = 0;
  if (kind === 'hver' || kind === 'inn') { a = +$('f-1').value || 0; b = +$('f-2').value || 0; }
  else { const v = +$('f-belop').value || 0; if (kind === 'delt') { a = v / 2; b = v / 2; } else if (kind === 'p1') a = v; else b = v; }
  if (a < 0 || b < 0 || !(a + b)) { msg.textContent = 'Skriv inn et beløp.'; return; }
  const d = { type: kind === 'inn' ? 'inn' : 'kjop', deling: kind, kat: kind === 'inn' ? '' : (kat || 'annet'), tekst: $('f-tekst').value.trim().slice(0, 120), a, b, dato: $('f-dato').value || today(), laget: Date.now() };
  // Lagres lokalt med en gang og synkes når telefonen er på nett.
  setDoc(doc(collection(fs, 'kasser', kode, 'poster')), d).catch(err => { msg.textContent = 'Kunne ikke lagre. Prøv igjen.'; console.warn(err); });
  msg.textContent = `Lagret: ${d.tekst || 'post'} (${fmt(a + b)} baht).`;
  ['f-tekst', 'f-belop', 'f-1', 'f-2'].forEach(i => ($(i).value = ''));
  setKat(''); $('fKr').textContent = '';
  $('f-dato').value = today();
});

// ---------- innstillinger ----------
function fyllSet() {
  $('delLenke').value = kode ? lenke() : ''; $('e1').value = meta.n1; $('e2').value = meta.n2;
  if (document.activeElement !== $('dagInp')) $('dagInp').value = meta.dager || '';
  if (document.activeElement !== $('startInp')) $('startInp').value = meta.start || '';
  if (document.activeElement !== $('kursInp')) $('kursInp').value = meta.kurs ? +(meta.kurs * 100).toFixed(3) : '';
  $('kursInfo').textContent = live ? `Dagens kurs: 100 baht = ${(live * 100).toLocaleString('nb-NO', { maximumFractionDigits: 2 })} kr. La feltet stå tomt for å bruke den.` : 'Fant ikke dagens kurs ennå. Skriv inn din egen, eller la feltet stå tomt for omtrent 29 kr.';
}
$('fKurs').addEventListener('submit', e => {
  e.preventDefault();
  const v = parseFloat(String($('kursInp').value).replace(',', '.'));
  const k = v > 0 ? v / 100 : null;
  setDoc(doc(fs, 'kasser', kode), { kurs: k }, { merge: true }).catch(err => console.warn(err));
  $('kursMsg').textContent = k ? 'Egen kurs lagret.' : 'Bruker dagens kurs.';
});
$('fDager').addEventListener('submit', e => {
  e.preventDefault();
  const n = Math.round(+$('dagInp').value) || 0, st = $('startInp').value || '';
  setDoc(doc(fs, 'kasser', kode), { dager: n > 0 ? n : null, start: st || null }, { merge: true }).catch(err => console.warn(err));
  $('dagMsg').textContent = n > 0 ? 'Lagret.' : 'Dagsbudsjett slått av.';
});
const forhånd = () => {
  let t = 0;
  if (kind === 'hver' || kind === 'inn') t = (+$('f-1').value || 0) + (+$('f-2').value || 0); else t = +$('f-belop').value || 0;
  $('fKr').textContent = t ? kr(t) : '';
};
for (const i of ['f-belop', 'f-1', 'f-2']) $(i).addEventListener('input', forhånd);
$('visSet').addEventListener('click', () => { $('setMsg').textContent = ''; fyllSet(); vis('vSet'); });
$('tilbake').addEventListener('click', () => vis('vKasse'));
$('tilbakeTopp').addEventListener('click', () => vis('vKasse'));
const kopier = async (t, ut) => { try { await navigator.clipboard.writeText(t); ut.textContent = 'Kopiert.'; } catch { ut.textContent = t; } };
$('kopier').addEventListener('click', () => kopier(lenke(), $('setMsg')));
const sum = ut => {
  const c = calc(), { n1, n2 } = meta;
  kopier(`Felleskassen: ${fmt(c.i1 + c.i2 - c.b1 - c.b2)} baht igjen.\n${n1}: brukt ${fmt(c.b1)}, igjen ${fmt(c.g1)} (${kr(c.g1)}).\n${n2}: brukt ${fmt(c.b2)}, igjen ${fmt(c.g2)} (${kr(c.g2)}).\n${$('settle').dataset.txt || ''}.`, ut);
};
$('kopierSum').addEventListener('click', () => sum($('setMsg')));
$('kopierSum2').addEventListener('click', () => sum($('status2')));
$('fNavn').addEventListener('submit', e => {
  e.preventDefault();
  const n1 = $('e1').value.trim().slice(0, 20), n2 = $('e2').value.trim().slice(0, 20);
  if (!n1 || !n2) return;
  setDoc(doc(fs, 'kasser', kode), { n1, n2 }, { merge: true }).catch(err => console.warn(err));
  $('setMsg').textContent = 'Navn lagret.';
});
$('forlat').addEventListener('click', () => {
  unsub.forEach(f => f()); unsub = []; posts = [];
  store.set('kassekode', null); kode = null;
  history.replaceState(null, '', location.pathname); vis('vStart');
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
