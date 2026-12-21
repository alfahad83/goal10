import { CHANNELS, LEAGUES, GROUPS, TEAM_AR, TEAM_LEAGUE } from './data.js?v=22';
import { arTeam } from './info.js?v=22';
import { makePlayer, squadPhotos } from './player.js?v=22';
import { makeTransfers } from './transfers.js?v=22';
import TN, { key as tkey, ID as TID } from './tnames.js?v=22';
import * as S5 from './s365.js?v=22';
const API = 'https://site.api.espn.com/apis';
const SITE = API + '/site/v2/sports/soccer/';
const POLL = 20000;
const $ = (s, r = document) => r.querySelector(s);
const main = $('#main');
const LG = Object.fromEntries(LEAGUES.map(l => [l.id, l]));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ic = (n, c = '') => `<svg class="ic ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return key(d); };
const fmt = o => { const f = new Intl.DateTimeFormat('ar-EG-u-nu-latn', o); return d => f.format(d); };
const fTime = fmt({ hour: 'numeric', minute: '2-digit' }), fDay = fmt({ weekday: 'long' }), fDM = fmt({ day: 'numeric', month: 'short' }), fLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const plural = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`;
const matchesN = n => plural(n, 'مباراة واحدة', 'مباراتان', 'مباريات', 'مباراة');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- التخزين ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('safra.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('safra.' + k, JSON.stringify(v)); } catch { /* وضع خاص */ } },
};
const favs = new Set(store.get('favs', []));
const state = { day: key(new Date()), live: false, lg: store.get('lg', 'ksa.1') };
if (!LG[state.lg]) state.lg = 'ksa.1';

/* ---------- جلب البيانات ---------- */
let lastOk = 0, failing = false;
// المصدر يرفض أحيانًا طلب المتصفح من نسخة مخزنة لديه، فنعيد المحاولة مرة برابط مختلف يتجاوزها
async function get(url) {
  try { return await get1(url); } catch { await sleep(600); return get1(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now()); }
}
let inFlight = 0; const waiting = [];
const slot = () => inFlight < 8 ? (inFlight++, Promise.resolve()) : new Promise(r => waiting.push(r));
const free = () => { const n = waiting.shift(); if (n) n(); else inFlight--; };
async function get1(url) {
  await slot();
  const c = new AbortController(), t = setTimeout(() => c.abort(), 15000);
  try {
    const r = await fetch(url, { signal: c.signal });
    if (!r.ok) throw new Error(r.status);
    const j = await r.json(); lastOk = Date.now(); failing = false; return j;
  } catch (e) { failing = true; throw e; } finally { clearTimeout(t); free(); stamp(); }
}
const cache = new Map();
function cached(url, ttl) {
  const h = cache.get(url);
  if (h && Date.now() - h.t < ttl) return h.p;
  const e = { t: Date.now() };
  e.p = get(url).catch(err => { if (cache.get(url) === e) cache.delete(url); throw err; });
  cache.set(url, e);
  return e.p;
}
const events = new Map();             // id -> مباراة
const logos = store.get('logos', {}); // بطولة -> شعار
const monthsAt = new Map();           // "lg|yyyymm" -> وقت آخر تحميل
const flashes = new Map(), gside = new Map(); // آخر هدف لكل مباراة، ومن سجّله
const DEAD = new Set(['STATUS_POSTPONED', 'STATUS_CANCELED', 'STATUS_ABANDONED', 'STATUS_SUSPENDED']);

function norm(e, lg) {
  const c = e.competitions[0], st = e.status || c.status;
  const side = h => {
    const t = c.competitors.find(x => x.homeAway === h) || {}, tm = t.team || {};
    return { id: tm.id, en: tm.displayName || 'TBD', logo: tm.logo || tm.logos?.[0]?.href, color: tm.color, alt: tm.alternateColor,
      score: t.score?.displayValue ?? t.score, pens: t.shootoutScore, win: t.winner, reds: (c.details || []).filter(d => d.redCard && d.team?.id === tm.id).length };
  };
  return { id: e.id, lg, date: new Date(e.date), tbd: c.timeValid === false, st: st.type.name, state: st.type.state, clock: st.displayClock, home: side('home'), away: side('away') };
}
function ingest(json, lg) {
  const l = json.leagues?.[0]?.logos?.[0]?.href;
  if (l && logos[lg] !== l) { logos[lg] = l; store.set('logos', logos); }
  for (const e of json.events || []) {
    let m; try { m = norm(e, lg); } catch { continue; }
    const o = events.get(m.id);
    if (o && m.state === 'in')
      for (const s of ['home', 'away']) if (+m[s].score > +(o[s].score || 0)) { flashes.set(m.id, Date.now()); gside.set(m.id, s); announce(m, s); }
    events.set(m.id, m);
  }
}
// فريق من المصدر الثاني: اسمه العربي يأتي جاهزًا، فيُضاف للأسماء والبحث
const team365 = (t, lg) => { if (t?.id && t.en) { TEAM_AR[t.id] ??= t.en; TEAM_LEAGUE[t.id] ??= lg; } };
function ingest365(j, lg) {
  const c = j.competitions?.find(x => x.id === LG[lg].s365);
  if (c) { const l = S5.lgLogo365(c.id, c.imageVersion); if (logos[lg] !== l) { logos[lg] = l; store.set('logos', logos); } }
  for (const g of j.games || []) {
    if (g.competitionId !== LG[lg].s365) continue;
    const m = S5.norm(g, lg), o = events.get(m.id); team365(m.home, lg); team365(m.away, lg);
    if (o && m.state === 'in') for (const s of ['home', 'away']) if (+m[s].score > +(o[s].score || 0)) { flashes.set(m.id, Date.now()); gside.set(m.id, s); announce(m, s); }
    events.set(m.id, m);
  }
}
async function loadMonth(lg, ym, ttl = 6e5) {
  const k = lg + '|' + ym, t = monthsAt.get(k);
  if (t && Date.now() - t < ttl) return;
  if (LG[lg].s365) ingest365(await cached(S5.monthUrl(LG[lg].s365, ym), 5000), lg);
  else ingest(await cached(`${SITE}${lg}/scoreboard?dates=${ym}&limit=300`, 5000), lg);
  monthsAt.set(k, Date.now());
}
// المصدر يقسّم الأيام بتوقيت أمريكا، فنحمّل الشهر المجاور عند أطراف الشهر
const monthsFor = k => [...new Set([addDays(k, -1), k, addDays(k, 1)].map(x => x.slice(0, 7).replace('-', '')))];
const monthsAround = () => { const mid = key(new Date()).slice(0, 8) + '15'; return [-31, 0, 31].map(n => addDays(mid, n).slice(0, 7).replace('-', '')); };
async function loadDay(k) {
  const r = await Promise.allSettled(LEAGUES.flatMap(l => monthsFor(k).filter(m => !l.months || l.months.includes(m)).map(m => loadMonth(l.id, m))));
  return r.filter(x => x.status === 'rejected').length;
}
const etF = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const etKey = d => etF.format(d).replace(/-/g, '');
const hot = m => m.state === 'in' || (m.state === 'pre' && !DEAD.has(m.st) && m.date - Date.now() < 12e4 && Date.now() - m.date < 4 * 36e5);
async function pollLive() {
  const want = new Set();
  for (const m of events.values()) if (hot(m)) want.add(m.lg + '|' + (m.src ? key(m.date) : etKey(m.date)));
  await Promise.allSettled([...want].map(async w => { const [lg, d] = w.split('|'); if (LG[lg].s365) ingest365(await get(S5.dayUrl(LG[lg].s365, d)), lg); else ingest(await get(`${SITE}${lg}/scoreboard?dates=${d}&limit=300`), lg); }));
}

/* ---------- أدوات العرض ---------- */
const ST = { STATUS_HALFTIME: 'استراحة', STATUS_FULL_TIME: 'انتهت', STATUS_FINAL: 'انتهت', STATUS_FINAL_AET: 'بعد التمديد', STATUS_FINAL_PEN: 'ركلات ترجيح', STATUS_POSTPONED: 'تأجلت', STATUS_CANCELED: 'أُلغيت', STATUS_ABANDONED: 'توقفت', STATUS_SUSPENDED: 'عُلّقت', STATUS_DELAYED: 'تأخرت', STATUS_SHOOTOUT: 'ركلات الترجيح', STATUS_END_OF_REGULATION: 'نهاية الوقت الأصلي', STATUS_HALFTIME_ET: 'استراحة التمديد' };
const live = m => m.state === 'in';
const played = m => m.state !== 'pre' && !DEAD.has(m.st);
const statusText = m => ST[m.st] || (live(m) ? m.clock : m.state === 'post' ? 'انتهت' : m.tbd ? 'لم يحدد' : fTime(m.date));
// أسماء اللاعبين العربية (names.js): رقم اللاعب -> الاسم. من لا اسم له يبقى بالإنجليزية
let AR = {}, TOK = null, IDX = null;
const tokens = s => s.normalize('NFD').replace(/[\u0300-\u036f'’`]/g, '').toLowerCase().replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/đ/g, 'd').replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/\babd(ul|ol|el|al)?[ -]?(allah|ullah|ulla)\b/g, 'abdullah').replace(/\b(al|el)[ -]+(?=[a-z])/g, 'al_').replace(/\babd[ -]?(ul|ol|el|al|ur|ulr|er)[ -_]+(?=[a-z])/g, 'abdul_').replace(/[^a-z_]+/g, ' ').trim().split(' ');
const compose = n => { if (!TOK || !n) return ''; const w = tokens(n); return w.length && w.every(t => TOK[t]) ? w.map(t => TOK[t]).join(' ').replace(/_/g, ' ') : ''; };
const arName = a => AR[a?.id] || compose(a?.displayName);
const flat = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*\(.*?\)/g, '').replace(/[^a-z ]/g, '').trim();
const byLink = l => l && IDX?.link[l.replace(/_/g, ' ')] || '';
const byName = n => IDX?.name[flat(n)] || '';
const pname = a => { const n = arName(a), e = esc(a?.displayName); const b = n ? `<b><bdi>${esc(n)}</bdi></b><small class="en"><bdi>${e}</bdi></small>` : `<b><bdi>${e}</bdi></b>`; return a?.id ? `<a class="pa" href="#/player/${esc(a.id)}">${b}</a>` : b; };
const pline = a => `<bdi>${esc(arName(a) || a?.displayName)}</bdi>`;
const tname = t => TEAM_AR[t.id] || (t.en === 'TBD' ? 'يُحدد لاحقًا' : arTeam(t.en) || t.en || '');
const img = (u, s) => u && u.startsWith('https://a.espncdn.com/i/') ? `https://a.espncdn.com/combiner/i?img=${new URL(u).pathname}&h=${s * 2}&w=${s * 2}` : /^https:/.test(u || '') ? u : '';
function crest(t, s = 28) {
  const u = img(t.logo, s), f = (tname(t) || '؟').replace(/^ال/, '')[0];
  return `<span class="crest" style="--s:${s}px"><b aria-hidden="true">${esc(f)}</b>${u ? `<img src="${esc(u)}" alt="" width="${s}" height="${s}" loading="lazy" onload="this.previousElementSibling.hidden=true" onerror="this.remove()">` : ''}</span>`;
}
// شعارات محلية للبطولات التي يعرض المصدر شعارها القديم أو لا يوفره
const LOCAL = { 'fra.1': 1, 'afc.champions': 1, 'ita.1': 1, 'uefa.europa': 1, 'afc.asian.cup': 1, 'ksa.kings.cup': 1 };
const lgLogo = (id, s = 28) => `<span class="lgl" style="--s:${s}px">${LOCAL[id] || logos[id] ? `<img src="${LOCAL[id] ? `logos/${id}${s < 40 ? "-s" : ""}.png` : esc(img(logos[id], s))}" alt="" width="${s}" height="${s}" onerror="this.remove()">` : ic('cup')}</span>`;
const reds = t => t.reds ? `<i class="rc"><span class="vh">بطاقات حمراء: ${t.reds}</span>${t.reds > 1 ? `<span aria-hidden="true">${t.reds}</span>` : ''}</i>` : '';
const chan = m => CHANNELS[LG[m.lg].ch];
const chTag = c => !c ? '' : `<span class="ch">${ic('tv')}<bdi>${c.name}</bdi></span>`;
const lead = (a, b) => { const x = parseFloat(a), y = parseFloat(b); return isNaN(x) || isNaN(y) || x === y ? '' : x > y ? 'win' : 'lose'; };
const scCls = (m, k) => played(m) ? lead(m[k].score, m[k === 'home' ? 'away' : 'home'].score) : '';
function row(m, { date = false, lg = false } = {}) {
  const fl = Date.now() - (flashes.get(m.id) || 0) < 15000;
  const pop = Date.now() - (flashes.get(m.id) || 0) < 4000 && gside.get(m.id);
  const sc = t => { const k = t === m.home ? 'home' : 'away'; return `<b class="${scCls(m, k)}${pop === k ? ' pop' : ''}">${esc(t.score ?? 0)}</b>`; };
  const mn = live(m) && !ST[m.st] ? parseInt(m.clock) : NaN, soon = m.state === 'pre' && !m.tbd && m.date - Date.now() > 0 && m.date - Date.now() < 6 * 3600e3;
  const subs = [date && `<span>${fDay(m.date)} ${fDM(m.date)}</span>`, lg && `<span>${LG[m.lg].short}</span>`, m.state !== 'post' && chTag(chan(m))].filter(Boolean);
  return `<a class="row ${live(m) ? 'is-live' : ''} ${fl ? 'flash' : ''}" href="#/match/${m.lg}/${m.id}">
    <span class="t h"><span class="n">${esc(tname(m.home))}</span>${reds(m.home)}${crest(m.home)}</span>
    <span class="mid">${played(m) ? `<span class="sc">${sc(m.home)}<i>-</i>${sc(m.away)}</span><span class="st"><bdi dir="${live(m) && !ST[m.st] ? 'ltr' : 'rtl'}">${esc(statusText(m))}</bdi>${m.home.pens != null ? ` ${m.home.pens} - ${m.away.pens}` : ''}</span>${mn > 0 ? `<i class="lbar" style="--p:${Math.min(100, Math.round(mn / 90 * 100))}%"></i>` : ''}` : `<span class="tm ${DEAD.has(m.st) ? 'dead' : ''}">${statusText(m)}</span>${soon ? `<small class="cd" data-t="${+m.date}"></small>` : ''}`}</span>
    <span class="t a">${crest(m.away)}${reds(m.away)}<span class="n">${esc(tname(m.away))}</span></span>
    ${subs.length ? `<span class="sub">${subs.join('')}</span>` : ''}
  </a>`;
}
const card = (title, body, { sub = '', icon = '', more = '' } = {}) => `<section class="card"><header class="gh">${icon}<div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>${more}</header>${body}</section>`;
const empty = (t, p, a = '') => `<div class="empty">${ic('whistle')}<h3>${t}</h3><p>${p}</p>${a}</div>`;
const oops = () => empty('تعذّر تحميل البيانات', 'تحقق من اتصال الإنترنت ثم أعد المحاولة.', '<button class="btn" data-act="retry">إعادة المحاولة</button>');
const skel = (n = 6) => `<div class="card" aria-busy="true"><span class="vh">جارٍ التحميل</span>${'<div class="sk"></div>'.repeat(n)}</div>`;
const tabs = (list, cur, href) => `<nav class="tabs" aria-label="أقسام الصفحة">${list.map(([k, n]) => `<a href="${href(k)}" ${k === cur ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav>`;
const leagueBar = (cur, href) => `<nav class="lgbar" aria-label="البطولات"><a href="#/leagues">${ic('cup')}<span>كل البطولات</span></a>${LEAGUES.filter(l => l.g === LG[cur]?.g).map(l => `<a href="${href(l.id)}" ${l.id === cur ? 'aria-current="page"' : ''}>${lgLogo(l.id, 22)}<span>${l.short}</span></a>`).join('')}</nav>`;
const upPast = (up, past, o) => `<div class="grid2">${[['القادمة', up], ['النتائج السابقة', past]].map(([t, a]) => card(t, a.map(m => row(m, o)).join('') || '<p class="nil">لا توجد مباريات في هذه الفترة.</p>')).join('')}</div>`;

/* ---------- المباريات ---------- */
const sortM = (a, b) => a.date - b.date || a.id - b.id;
const isFav = m => favs.has(m.home.id) || favs.has(m.away.id);
function dayStrip() {
  const today = key(new Date()), names = { [addDays(today, -1)]: 'أمس', [today]: 'اليوم', [addDays(today, 1)]: 'غدًا' };
  return `<div class="strip"><div class="days" role="group" aria-label="اختر اليوم">${[-3, -2, -1, 0, 1, 2, 3].map(n => { const k = addDays(state.day, n), d = fromKey(k); return `<button data-day="${k}" ${n === 0 ? 'aria-current="date"' : ''}><span>${names[k] || fDay(d)}</span><b>${fDM(d)}</b></button>`; }).join('')}</div>
  <label class="pick" title="اختر تاريخًا">${ic('cal')}<span class="vh">اختر تاريخًا</span><input type="date" id="pick" value="${state.day}"></label></div>`;
}
// ترتيب البطولات في مباريات كل يوم: السعودية، ثم إنجلترا وإسبانيا وإيطاليا وفرنسا وألمانيا (الدوري ثم كؤوس البلد)، ثم بقية البطولات، ثم الخليجية، ثم العربية
const DAY_RANK = l => l.g === 'ksa' ? 0 : l.g === 'gulf' ? 7 : l.g === 'arab' ? 8 : ({ eng: 1, esp: 2, ita: 3, fra: 4, ger: 5 })[l.id.split('.')[0]] ?? 6;
const DAY_ORDER = LEAGUES.map((l, i) => [l, i]).sort((a, b) => DAY_RANK(a[0]) - DAY_RANK(b[0]) || a[1] - b[1]).map(x => x[0]);
async function vHome() {
  const day = state.day, me = token; let bad = 0, done = false;
  const draw = () => {
    if (me !== token) return;
    const isToday = day === key(new Date()), all = [...events.values()].filter(m => key(m.date) === day || (isToday && live(m))).sort(sortM), liveN = [...events.values()].filter(live).length;
    const ms = state.live ? [...events.values()].filter(live).sort(sortM) : all, favM = ms.filter(isFav);
    let body = '';
    if (favM.length) body += card('فرقي المفضلة', favM.map(m => row(m, { lg: true })).join(''), { icon: ic('star', 'on') });
    for (const l of DAY_ORDER) {
      const g = ms.filter(m => m.lg === l.id);
      if (g.length) body += card(`<a href="#/league/${l.id}">${l.name}</a>`, g.map(m => row(m)).join(''), { sub: l.country, icon: lgLogo(l.id), more: l.cup ? '' : `<a class="more" href="#/league/${l.id}/table" aria-label="ترتيب ${l.name}">الترتيب ${ic('next')}</a>` });
    }
    if (!body) {
      if (!done) body = skel(8);
      else if (bad && !all.length) body = oops();
      else if (state.live) body = empty('لا توجد مباريات مباشرة الآن', 'ستظهر هنا فور انطلاقها، والصفحة تتحدث وحدها.', '<button class="btn" data-act="live">عرض كل مباريات اليوم</button>');
      else {
        const nx = [...events.values()].filter(m => key(m.date) > day && m.state === 'pre').sort(sortM)[0];
        body = empty('لا توجد مباريات في هذا اليوم', nx ? `أقرب مباراة ${fLong(nx.date)}: ${esc(tname(nx.home))} ضد ${esc(tname(nx.away))}.` : 'جرّب يومًا آخر.', nx ? `<button class="btn" data-day="${key(nx.date)}">الانتقال إلى ${fDM(nx.date)}</button>` : '');
      }
    }
    paint(`<h1 class="vh">مباريات ${fLong(fromKey(day))}</h1>${dayStrip()}
      <div class="cols"><div class="list"><div class="bar"><button class="chip${liveN ? " pulse" : ""}" data-act="live" aria-pressed="${state.live}"><i></i>مباشر الآن <b>${liveN}</b></button><span class="cnt">${all.length ? matchesN(all.length) : ''}</span></div>${day === key(new Date()) && !state.live ? `<div id="hero">${heroHtml}</div>` : ''}${body}${day === key(new Date()) && !state.live ? `<div id="otd">${otdHtml}</div>` : ''}</div>
      <aside class="side" aria-label="الترتيب والهدافون">${sideHtml}</aside></div>`);
  };
  draw();
  const p = (day === key(new Date()) ? Promise.all([loadDay(day), loadDay(addDays(day, -1))]).then(([a, b]) => a + b) : loadDay(day)).then(b => { bad = b; done = true; });
  while (!done && me === token) { await Promise.race([p, sleep(400)]); draw(); } // ارسم تدريجيًا مع وصول البطولات
}
let sideHtml = '', heroHtml = '', otdHtml = '', otdDay = '';
async function loadOtd() {
  const d = key(new Date()); if (otdDay === d) return; otdDay = d;
  try { otdHtml = await vPlayer.onThisDay(new Date()); } catch { otdDay = ''; return; }
  const el = $('#otd'); if (el && el.innerHTML !== otdHtml) el.innerHTML = otdHtml;
}
// بطاقة «فريقي» في أعلى الصفحة الرئيسية: المباراة القادمة مع العد التنازلي، وآخر نتيجة، والمركز، وآخر 5 مباريات
const myTeam = () => { const m = store.get('myteam', ''); return m && favs.has(m) ? m : [...favs][0] || ''; };
async function loadHero() {
  const id = myTeam(); if (!id) { heroHtml = ''; $('#hero')?.replaceChildren(); return; }
  let lg = TEAM_LEAGUE[id] || [...events.values()].find(m => (m.home.id === id || m.away.id === id) && !LG[m.lg].cup)?.lg;
  if (!LG[lg]) return;
  await Promise.allSettled((LG[lg].months || monthsAround()).map(m => loadMonth(lg, m)));
  const ms = [...events.values()].filter(m => m.home.id === id || m.away.id === id).sort(sortM);
  const nx = ms.find(m => m.state !== 'post' && !DEAD.has(m.st)), ls = ms.filter(m => m.state === 'post' && played(m)).at(-1);
  let sp = null; try { sp = await seasonPath(lg, id); } catch { /* يكفي ما توفر */ }
  const t = findTeam(id).en ? findTeam(id) : sp?.row?.t || { id };
  const box = (m, label) => { if (!m) return ''; const home = m.home.id === id, o = home ? m.away : m.home, lv = live(m);
    const mid = played(m) ? `<b class="hsc"><span class="${scCls(m, 'home')}">${esc(m.home.score)}</span> - <span class="${scCls(m, 'away')}">${esc(m.away.score)}</span></b>` : `<b class="hcd">${left(m.date)}</b>`;
    return `<a class="hbx ${lv ? 'is-live' : ''}" href="#/match/${m.lg}/${esc(m.id)}"><small>${lv ? '<i class="pl"></i> مباشر الآن' : label}</small><span class="hvs">${crest(o, 34)}<span><b>${home ? 'ضد' : 'عند'} ${esc(tname(o))}</b><small>${fDay(m.date)} ${fDM(m.date)}، ${fTime(m.date)}، ${esc(LG[m.lg].short)}</small></span></span>${mid}</a>`; };
  heroHtml = `<section class="card hero"><div class="hme"><a href="#/team/${lg}/${esc(id)}">${crest(t, 60)}</a><div><small>${ic('star', 'on')} فريقي</small><h2><a href="#/team/${lg}/${esc(id)}">${esc(tname(t))}</a></h2><p>${sp?.row ? `المركز <b>${sp.row.rank}</b> في ${esc(LG[lg].name)}، ${sp.row.pts} نقطة` : esc(LG[lg].name)}</p></div>${favs.size > 1 ? `<label class="sel hsw"><span class="vh">اختر فريقك</span><select id="myt">${[...favs].map(f => `<option value="${esc(f)}" ${f === id ? 'selected' : ''}>${esc(tname(findTeam(f)))}</option>`).join('')}</select></label>` : ''}</div>
    <div class="hbs">${box(nx, 'المباراة القادمة بعد')}${box(ls && ls !== nx ? ls : null, 'آخر نتيجة')}</div>${sp?.path.length ? `<div class="hfm"><small>آخر المباريات</small>${formHtml(sp.path)}<a class="more" href="#/team/${lg}/${esc(id)}/season">مسار الموسم ${ic('next')}</a></div>` : ''}</section>`;
  const el = $('#hero'); if (el && el.innerHTML !== heroHtml) el.innerHTML = heroHtml;
}
async function loadSide() {
  if (innerWidth < 1000) return;
  const lg = LG[state.lg].cup ? 'ksa.1' : state.lg;
  try {
    const [t, s] = await Promise.all([standings(lg), scorers(lg)]);
    sideHtml = card(LG[lg].name, table(liveTable(t[0]), { mini: true, n: 8 }) + `<a class="foot" href="#/league/${lg}/table">الترتيب الكامل</a>`, { icon: lgLogo(lg), sub: 'الترتيب' })
      + (s.goals.length ? card('الهدافون', people(s.goals.slice(0, 5), 'هدف') + `<a class="foot" href="#/league/${lg}/scorers">كل الهدافين</a>`, { icon: ic('ball'), sub: LG[lg].name }) : '');
  } catch { return; }
  const el = $('.side'); if (el && el.innerHTML !== sideHtml) el.innerHTML = sideHtml;
}

/* ---------- الترتيب والهدافون ---------- */
async function standings(lg) {
  if (LG[lg].s365) { const g = S5.standings(await cached(S5.url('standings', 'competitions=' + LG[lg].s365), 45000)); for (const x of g) for (const r of x.rows) team365(r.t, lg); return g; }
  const j = await cached(`${API}/v2/sports/soccer/${lg}/standings`, 45000);
  return (j.children || []).map(c => ({
    name: c.name, rows: (c.standings?.entries || []).map(e => {
      const s = Object.fromEntries(e.stats.map(x => [x.name, x.displayValue]));
      return { t: { id: e.team.id, en: e.team.displayName, logo: e.team.logos?.[0]?.href }, note: e.note?.description, rank: +s.rank, p: s.gamesPlayed, w: s.wins, d: s.ties, l: s.losses, f: s.pointsFor, a: s.pointsAgainst, gd: s.pointDifferential, pts: s.points };
    }).sort((a, b) => a.rank - b.rank),
  })).filter(g => g.rows.length);
}
function zone(n = '') {
  const t = n.toLowerCase(), q = /play-?off|qualif(ying|ication)/.test(t);
  if (!t) return null;
  if (t.includes('relegation')) return q ? ['z5', 'ملحق الهبوط'] : ['z4', 'الهبوط'];
  if (t.includes('mls cup')) return t.includes('wild') ? ['z2', 'مباراة الملحق للأدوار الإقصائية'] : ['z1', 'الأدوار الإقصائية'];
  if (t.includes('round of 32')) return ['z1', 'التأهل إلى دور الـ32'];
  if (t.includes('best 8')) return ['z2', 'أفضل 8 ثوالث'];
  if (t.includes('qualifies for qfs')) return /playoff/.test(t) ? ['z2', 'ملحق الصعود، أو ربع النهائي للمستوى A'] : ['z1', 'الصعود، أو ربع النهائي للمستوى A'];
  if (t.includes('third-placed')) return ['z2', 'أفضل الثوالث'];
  if (t.includes('round of 16')) return /play-?off/.test(t) ? ['z2', 'ملحق دور الـ16'] : ['z1', 'التأهل إلى دور الـ16'];
  if (t.includes('champions league')) return q ? ['z2', 'تصفيات دوري الأبطال'] : ['z1', 'دوري الأبطال'];
  if (t.includes('europa')) return ['z3', 'الدوري الأوروبي'];
  if (t.includes('conference')) return ['z6', 'دوري المؤتمر'];
  if (t.includes('eliminated')) return ['z4', 'الخروج'];
  if (q) return ['z2', 'الملحق'];
  return ['z3', n];
}
const GN = { A: 'الأولى', B: 'الثانية', C: 'الثالثة', D: 'الرابعة', E: 'الخامسة', F: 'السادسة', G: 'السابعة', H: 'الثامنة' };
const gname = n => n.replace(/^Group ([A-D])(\d)$/, 'المستوى $1، المجموعة $2').replace('Eastern Conference', 'القسم الشرقي').replace('Western Conference', 'القسم الغربي').replace(/^Group (\w+)$/, (_, g) => 'المجموعة ' + (GN[g] || g)).replace('East Region', 'منطقة الشرق').replace('West Region', 'منطقة الغرب').replace('League Phase', 'مرحلة الدوري');
// الترتيب المباشر: نضيف نتائج المباريات الجارية إلى الجدول كأنها انتهت الآن، ونعيد الترتيب
function liveTable(g) {
  if (!g) return g;
  const ids = new Set(g.rows.map(r => r.t.id)), ms = [...events.values()].filter(m => live(m) && played(m) && ids.has(m.home.id) && ids.has(m.away.id));
  if (!ms.length) return g;
  const n = v => parseInt(String(v).replace('+', ''), 10) || 0, by = new Map(g.rows.map(r => [r.t.id, { ...r, old: r.rank }]));
  for (const m of ms) for (const [s, o] of [['home', 'away'], ['away', 'home']]) {
    const r = by.get(m[s].id), f = n(m[s].score), a = n(m[o].score), res = f > a ? 'w' : f < a ? 'l' : 'd';
    Object.assign(r, { p: n(r.p) + 1, w: n(r.w) + (res === 'w'), d: n(r.d) + (res === 'd'), l: n(r.l) + (res === 'l'), f: n(r.f) + f, a: n(r.a) + a, pts: n(r.pts) + (res === 'w' ? 3 : res === 'd' ? 1 : 0), lv: [f, a, res] });
    const gd = n(r.gd) + f - a; r.gd = gd > 0 ? '+' + gd : String(gd);
  }
  const rows = [...by.values()].sort((x, y) => y.pts - x.pts || n(y.gd) - n(x.gd) || n(y.f) - n(x.f) || x.old - y.old);
  // نُبقي لون منطقة كل مركز في مكانه (المركز الأول يبقى منطقة البطولة)
  const zAt = g.rows.map(r => r.z || zone(r.note) || null), notes = g.rows.map(r => r.note);
  rows.forEach((r, i) => { r.rank = i + 1; r.z = zAt[i]; r.note = notes[i]; });
  return { ...g, rows, live: ms.length };
}
function table(g, { mini = false, n = 99, hi = [] } = {}) {
  if (!g) return '';
  const playing = new Set([...events.values()].filter(live).flatMap(m => [m.home.id, m.away.id])), zs = new Map();
  const body = g.rows.slice(0, n).map(r => {
    const z = r.z || zone(r.note); if (z) zs.set(z.join(), z);
    return `<tr class="${hi.includes(r.t.id) ? 'hi' : ''}"><td class="rk ${z ? z[0] : ''}">${r.rank}${r.old && r.old !== r.rank ? `<i class="mv ${r.old > r.rank ? 'up' : 'dn'}" title="${r.old > r.rank ? 'صعد' : 'هبط'} من المركز ${r.old}">${r.old > r.rank ? '▲' : '▼'}</i>` : ''}</td><th scope="row"><a href="#/team/${TEAM_LEAGUE[r.t.id] || 'ksa.1'}/${r.t.id}">${crest(r.t, 24)}<span>${esc(tname(r.t))}</span>${r.lv ? `<i class="lsc ${r.lv[2]}" title="نتيجته الآن"><bdi dir="ltr">${r.lv[0]}-${r.lv[1]}</bdi></i>` : playing.has(r.t.id) ? '<i class="pl" title="يلعب الآن"></i>' : ''}</a></th><td>${r.p}</td>${mini ? '' : `<td class="x">${r.w}</td><td class="x">${r.d}</td><td class="x">${r.l}</td><td class="x">${r.f}</td><td class="x">${r.a}</td>`}<td><bdi dir="ltr">${esc(r.gd)}</bdi></td><td class="pts">${r.pts}</td></tr>`;
  }).join('');
  return `<table class="tb"><thead><tr><th scope="col"><span class="vh">المركز</span><span aria-hidden="true">#</span></th><th scope="col">الفريق</th><th scope="col">لعب</th>${mini ? '' : '<th scope="col" class="x">فاز</th><th scope="col" class="x">تعادل</th><th scope="col" class="x">خسر</th><th scope="col" class="x">له</th><th scope="col" class="x">عليه</th>'}<th scope="col">فارق</th><th scope="col">نقاط</th></tr></thead><tbody>${body}</tbody></table>${!mini && zs.size ? `<ul class="legend">${[...zs.values()].map(z => `<li class="${z[0]}">${esc(z[1])}</li>`).join('')}</ul>` : ''}`;
}
async function scorers(lg) {
  if (LG[lg].s365) return S5.scorers(await cached(S5.url('stats', 'competitions=' + LG[lg].s365), 3e5));
  const j = await cached(`${SITE}${lg}/statistics`, 3e5);
  const pick = n => (j.stats?.find(s => s.name === n)?.leaders || []).map(l => ({ v: l.value, mp: /Matches: (\d+)/.exec(l.displayValue)?.[1], a: l.athlete, t: { id: l.athlete.team?.id, en: l.athlete.team?.displayName, logo: l.athlete.team?.logos?.[0]?.href } }));
  return { goals: pick('goalsLeaders'), assists: pick('assistsLeaders') };
}
const people = (list, unit) => `<ol class="ppl">${list.map((p, i) => `<li><span class="no">${1 + list.findIndex(x => x.v === p.v)}</span>${crest(p.t, 32)}<div>${pname(p.a)}<span>${esc(tname(p.t))}${p.mp ? `، ${matchesN(+p.mp)}` : ''}</span></div><strong>${p.v}<small>${unit}</small></strong></li>`).join('')}</ol>`;

async function vLeague([lg = state.lg, tab = 'table']) {
  if (!LG[lg]) lg = 'ksa.1';
  state.lg = lg; store.set('lg', lg);
  const l = LG[lg], me = token, ok = () => me === token; if (l.cup && tab === 'table') tab = 'matches';
  const list = [['table', 'الترتيب'], ['matches', 'المباريات'], ['scorers', 'الهدافون'], ['teams', l.nat ? 'المنتخبات' : 'الفرق'], ['players', 'اللاعبون']].filter(([k]) => !(l.cup && k === 'table') && !(l.s365 && k === 'players'));
  const shell = b => paint(`${leagueBar(lg, k => `#/league/${k}/${tab}`)}<header class="ph">${lgLogo(lg, 52)}<div><h1>${l.name}</h1><p>${l.country} ${chTag(CHANNELS[l.ch])}</p></div></header>${tabs(list, tab, k => `#/league/${lg}/${k}`)}${b}`);
  if (route.fresh) shell(skel(10));
  try {
    if (tab === 'table') {
      if (l.s365 && tab === 'players') tab = 'table';
      const [g0] = await Promise.all([standings(lg), ...monthsFor(key(new Date())).map(m => loadMonth(lg, m).catch(() => {}))]); if (!ok()) return;
      const g = g0.map(liveTable), many = g.length > 1, lv = g.reduce((s, x) => s + (x.live || 0), 0);
      shell((lv ? `<p class="lvb"><i></i><b>الترتيب المباشر</b><span>يتغير مع نتائج ${lv === 1 ? 'المباراة الجارية' : `${lv} مباريات جارية`} الآن، والأسهم تبيّن من صعد ومن هبط</span></p>` : '') + (g.length ? `<div class="${many ? 'grid2' : ''}">${g.map(x => many ? card(esc(gname(x.name)), table(x)) : `<section class="card">${table(x)}</section>`).join('')}</div>` : empty('لا يوجد ترتيب بعد', 'سيظهر عند انطلاق البطولة.')));
    } else if (tab === 'matches') {
      const rs = await Promise.allSettled((l.months || monthsAround()).map(m => loadMonth(lg, m))); if (!ok()) return;
      if (rs.every(r => r.status === 'rejected')) throw new Error('matches');
      const all = [...events.values()].filter(m => m.lg === lg).sort(sortM), up = all.filter(m => m.state !== 'post' && !DEAD.has(m.st)).slice(0, 40), past = all.filter(m => m.state === 'post').reverse().slice(0, l.months ? 110 : 30);
      const by = a => { const o = new Map(); for (const m of a) { const k = key(m.date); o.set(k, [...o.get(k) || [], m]); } return [...o].map(([k, v]) => `<h3 class="dh">${fLong(fromKey(k))}</h3>${v.map(m => row(m)).join('')}`).join(''); };
      shell(`<div class="grid2">${[['القادمة', up], ['النتائج السابقة', past]].map(([t, a]) => card(t, by(a) || '<p class="nil">لا توجد مباريات في هذه الفترة.</p>')).join('')}</div>`);
    } else if (tab === 'scorers') {
      const s = await scorers(lg); if (!ok()) return;
      shell(s.goals.length ? `<div class="grid2">${card('الهدافون', people(s.goals.slice(0, 25), 'هدف'), { icon: ic('ball') })}${card('صنّاع الأهداف', people(s.assists.slice(0, 25), 'تمريرة'), { icon: ic('boot') })}</div>` : empty('لا توجد إحصائيات بعد', 'تظهر قائمة الهدافين بعد انطلاق البطولة.'));
    } else if (tab === 'players') {
      if (!route.fresh) return;
      await allPlayers(lg, l, shell, ok);
    } else {
      const ts = await teamsOf(lg); if (!ok()) return;
      shell(`<p class="hint">اختر فريقًا لعرض لاعبيه ومبارياته.</p>${teamGrid(ts, lg)}`);
    }
  } catch (e) { console.warn(e); if (ok() && route.fresh) shell(oops()); }
}
// قائمة كل لاعبي البطولة: تُجمع من قوائم الفرق وتُرسم تدريجيًا، والفرز والبحث يحدثان القائمة وحدها حتى لا يضيع مكان الكتابة
const rosters = new Map();
// موسم الدوري الأمريكي سنة ميلادية واحدة، وبعد نهايته تأتي الإحصائيات فارغة ما لم نحدد السنة
const rosterQ = lg => { const d = new Date(); return lg === 'usa.1' ? `?season=${d.getFullYear() - (d.getMonth() < 1 ? 1 : 0)}` : ''; };
async function allPlayers(lg, l, shell, ok) {
  const ts = await teamsOf(lg); if (!ok()) return;
  const f = { q: '', t: '', p: '', s: 'g', n: 60 }, got = rosters.get(lg) || new Map(); rosters.set(lg, got);
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  shell(`<div class="sels pls"><label class="sel ps">${ic('search')}<input id="pq" type="search" placeholder="ابحث باسم اللاعب" aria-label="اسم اللاعب" autocomplete="off"></label>
    <label class="sel"><span>${l.nat ? 'المنتخب' : 'الفريق'}</span><select id="pt">${opt('', 'الكل')}${ts.map(t => opt(t.id, tname(t))).join('')}</select></label>
    <label class="sel"><span>المركز</span><select id="pp">${opt('', 'الكل')}${Object.entries(POS).map(([k, n]) => opt(k, n)).join('')}</select></label>
    <label class="sel"><span>الترتيب</span><select id="ps">${opt('g', 'الأهداف')}${opt('a', 'الصناعة')}${opt('m', 'المباريات')}${opt('n', 'الاسم')}${opt('y', 'الأصغر سنًا')}</select></label></div><p class="hint" id="pc" role="status"></p><section class="card"><ol class="ppl" id="pl"></ol><button class="foot more2" id="pm" hidden>عرض المزيد</button></section>`);
  if (!$('#pl')) return;
  let miss = '';
  const draw = () => {
    if (!ok() || !$('#pl')) return;
    const w = plain(f.q.trim()).split(/\s+/).filter(Boolean), N = p => arName(p.a) || p.a.displayName;
    const all = [...got.values()].flat(), list = all.filter(p => (!f.t || p.t.id === f.t) && (!f.p || p.pos === f.p) && w.every(x => p.k.includes(x)));
    const by = { g: (a, b) => b.g - a.g || b.m - a.m, a: (a, b) => b.as - a.as || b.m - a.m, m: (a, b) => b.m - a.m || b.g - a.g, n: () => 0, y: (a, b) => (a.age || 99) - (b.age || 99) }[f.s];
    list.sort((a, b) => by(a, b) || N(a).localeCompare(N(b), 'ar'));
    const val = p => f.s === 'a' ? [p.as, 'صناعة'] : f.s === 'm' ? [p.m, 'مباراة'] : f.s === 'y' ? [p.age ?? '-', 'سنة'] : [p.g, 'هدف'];
    $('#pc').textContent = `عدد اللاعبين: ${list.length}${miss ? `. قوائم غير متاحة الآن: ${miss}` : got.size < ts.length ? `، جارٍ تحميل الفرق (${got.size} من ${ts.length})` : ''}`;
    $('#pl').innerHTML = list.slice(0, f.n).map(p => { const [v, u] = val(p); return `<li>${crest(p.t, 32)}<div>${pname(p.a)}<span>${[esc(tname(p.t)), ROLE1[p.pos], p.age && `${p.age} سنة`, f.s !== 'm' && p.m && matchesN(p.m)].filter(Boolean).join('، ')}</span></div><strong>${v}<small>${u}</small></strong></li>`; }).join('') || (got.size < ts.length ? '' : '<li>لا يوجد لاعب بهذه الشروط.</li>');
    $('#pm').hidden = list.length <= f.n;
  };
  for (const [id, k, ev] of [['pq', 'q', 'input'], ['pt', 't', 'change'], ['pp', 'p', 'change'], ['ps', 's', 'change']]) $('#' + id).addEventListener(ev, e => { f[k] = e.target.value; f.n = 60; draw(); });
  $('#pm').addEventListener('click', () => { f.n += 60; draw(); });
  draw(); const q = ts.filter(t => !got.has(t.id)); const bad = [];
  await Promise.all([1, 2, 3, 4, 5, 6].map(async () => { while (q.length && ok()) {
    const t = q.shift();
    try {
      const j = await cached(`${SITE}${lg}/teams/${t.id}/roster${rosterQ(lg)}`, 36e5);
      got.set(t.id, (j.athletes || []).map(a => { const s = {}; for (const c of a.statistics?.splits?.categories || []) for (const x of c.stats) s[x.name] = x.value; return { a: { id: a.id, displayName: a.displayName }, t, pos: a.position?.abbreviation?.[0], age: a.age, g: s.totalGoals || 0, as: s.goalAssists || 0, m: s.appearances || 0, k: plain(`${arName(a)} ${a.displayName.normalize('NFD').replace(/[\u0300-\u036f]/g, '')}`) }; }));
      draw();
    } catch { bad.push(t); }
  } }));
  miss = bad.map(tname).join('، '); draw();
}
async function teamsOf(lg) {
  // من جدول الترتيب لا من رابط /teams، لأن الأخير يرفض طلبات المتصفح. كأس الملك بلا ترتيب فقائمته من data.js
  if (LG[lg].cup && lg !== 'ksa.kings.cup') {
    await Promise.allSettled([...(LG[lg].months || []), ...monthsAround()].map(m => loadMonth(lg, m)));
    const u = new Map(); for (const m of events.values()) if (m.lg === lg) for (const t of [m.home, m.away]) if (t.id && t.en !== 'TBD') u.set(t.id, t);
    return [...u.values()].sort((a, b) => tname(a).localeCompare(tname(b), 'ar'));
  }
  const ts = LG[lg].cup
    ? Object.keys(TEAM_AR).filter(id => ['ksa.1', lg].includes(TEAM_LEAGUE[id])).map(id => ({ id, logo: `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png` }))
    : (await standings(lg)).flatMap(g => g.rows.map(r => r.t));
  return ts.sort((a, b) => tname(a).localeCompare(tname(b), 'ar'));
}
async function vTeams([lg = state.lg]) {
  if (!LG[lg]) lg = 'ksa.1';
  state.lg = lg; store.set('lg', lg);
  const me = token, shell = b => paint(`<header class="ph plain"><div><h1>الفرق واللاعبون</h1><p>اختر البطولة ثم الفريق لعرض لاعبيه ومبارياته</p></div><div class="hbtn"><a class="favb" href="#/legends">${ic('star')}<span>النجوم القدامى والمعتزلون</span></a><a class="favb" href="#/compare">${ic('swap')}<span>قارن بين لاعبين</span></a><button class="favb" data-act="search">${ic('search')}<span>ابحث عن فريق</span></button></div></header>${leagueBar(lg, k => `#/teams/${k}`)}${b}`);
  if (route.fresh) shell(skel(6));
  try { const ts = await teamsOf(lg); if (me === token) shell(ts.length ? teamGrid(ts, lg) : empty('لا توجد فرق بعد', 'ستظهر الفرق بعد إعلان المشاركين في البطولة.')); }
  catch (e) { console.warn(e); if (me === token && route.fresh) shell(oops()); }
}
const teamGrid = (ts, lg) => `<div class="teams">${ts.map(t => `<a href="#/team/${lg || TEAM_LEAGUE[t.id] || 'ksa.1'}/${esc(t.id)}">${crest(t, 48)}<span>${esc(tname(t))}</span></a>`).join('')}</div>`;
const findTeam = id => { for (const m of events.values()) { if (m.home.id === id) return m.home; if (m.away.id === id) return m.away; } return { id }; };

/* ---------- الفريق واللاعبون ---------- */
const ROLE1 = { G: 'حارس مرمى', D: 'مدافع', M: 'لاعب وسط', F: 'مهاجم' };
const POS = { G: 'حراس المرمى', D: 'المدافعون', M: 'لاعبو الوسط', F: 'المهاجمون' };
/* ---------- مسار الفريق في الموسم ---------- */
// نعيد بناء الترتيب مباراة بعد مباراة من نتائج الموسم. نعرف بداية الموسم من عدد مباريات كل فريق في جدول الترتيب
const ymBack = n => { const d = new Date(); d.setDate(15); d.setMonth(d.getMonth() - n); return `${d.getFullYear()}${pad(d.getMonth() + 1)}`; };
async function seasonPath(lg, id) {
  if (!LG[lg] || LG[lg].cup) return null;
  const grp = (await standings(lg)).find(x => x.rows.some(r => r.t.id === id)); if (!grp) return null;
  const P = new Map(grp.rows.map(r => [r.t.id, parseInt(r.p, 10) || 0])), mine = P.get(id);
  const pool = () => [...events.values()].filter(m => m.lg === lg && m.state === 'post' && played(m) && P.has(m.home.id) && P.has(m.away.id));
  for (let b = 0; b < 12; b += 3) {
    if (pool().filter(m => m.home.id === id || m.away.id === id).length >= mine) break;
    await Promise.allSettled([b, b + 1, b + 2].map(n => loadMonth(lg, ymBack(n), 36e5)));
  }
  const all = pool().sort(sortM), S = new Set();
  for (const [t, p] of P) { const ms = all.filter(m => m.home.id === t || m.away.id === t); for (const m of ms.slice(Math.max(0, ms.length - p))) S.add(m); }
  const T = new Map([...P.keys()].map(t => [t, { pts: 0, gd: 0, gf: 0 }])), path = [];
  const better = (a, b) => a.pts - b.pts || a.gd - b.gd || a.gf - b.gf;
  for (const m of [...S].sort(sortM)) {
    const h = +m.home.score, a = +m.away.score, H = T.get(m.home.id), A = T.get(m.away.id);
    H.gf += h; A.gf += a; H.gd += h - a; A.gd += a - h; H.pts += h > a ? 3 : h === a ? 1 : 0; A.pts += a > h ? 3 : h === a ? 1 : 0;
    if (m.home.id === id || m.away.id === id) {
      const me = T.get(id), rank = 1 + [...T.values()].filter(o => o !== me && better(o, me) > 0).length, f = m.home.id === id ? h : a, g = m.home.id === id ? a : h;
      path.push({ m, rank, pts: me.pts, res: f > g ? 'w' : f < g ? 'l' : 'd', f, g, opp: m.home.id === id ? m.away : m.home });
    }
  }
  return { path, n: P.size, row: grp.rows.find(r => r.t.id === id), complete: path.length >= mine };
}
const RES = { w: 'فوز', d: 'تعادل', l: 'خسارة' };
const formHtml = (path, k = 5) => `<ol class="form">${path.slice(-k).reverse().map(p => `<li><a class="${p.res}" href="#/match/${p.m.lg}/${esc(p.m.id)}" title="${RES[p.res]} ${p.f}-${p.g} أمام ${esc(tname(p.opp))}">${crest(p.opp, 26)}<b>${p.res === 'w' ? 'ف' : p.res === 'd' ? 'ت' : 'خ'}</b><small dir="ltr">${p.f}-${p.g}</small></a></li>`).join('')}</ol>`;
function pathChart(sp) {
  const { path, n } = sp, W = 640, H = 240, L = 14, R = 34, T = 14, B = 26, x = i => W - R - (path.length < 2 ? (W - L - R) / 2 : i * (W - L - R) / (path.length - 1)), y = k => T + (k - 1) * (H - T - B) / Math.max(1, n - 1);
  const ticks = [...new Set([1, Math.ceil(n / 4), Math.ceil(n / 2), Math.ceil(n * 3 / 4), n])];
  return `<svg class="pch" viewBox="0 0 ${W} ${H}" role="img" aria-label="مركز الفريق بعد كل مباراة، من المركز ${path[0].rank} إلى المركز ${path.at(-1).rank}">
    ${ticks.map(k => `<line x1="${L}" x2="${W - R}" y1="${y(k)}" y2="${y(k)}" class="gl"/><text x="${W - R + 8}" y="${y(k) + 4}" text-anchor="start">${k}</text>`).join('')}
    <text x="${W - R}" y="${H - 6}" text-anchor="end">الجولة 1</text><text x="${L}" y="${H - 6}" text-anchor="start">الجولة ${path.length}</text>
    <polyline points="${path.map((p, i) => `${x(i)},${y(p.rank)}`).join(' ')}" class="ln"/>
    ${path.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.rank)}" r="${path.length > 30 ? 3.5 : 5}" class="${p.res}"><title>الجولة ${i + 1}: ${RES[p.res]} ${p.f}-${p.g} أمام ${esc(tname(p.opp))}، المركز ${p.rank}</title></circle>`).join('')}
  </svg>`;
}
function seasonHtml(sp) {
  if (!sp || !sp.path.length) return empty('لا يوجد مسار بعد', 'يظهر مسار الفريق بعد أن يلعب مباريات في الدوري هذا الموسم.');
  const { path, row } = sp, rk = path.map(p => p.rank), c = k => path.filter(p => p.res === k).length;
  return `<div class="tkp"><div>${ic('cup')}<b>${row?.rank ?? path.at(-1).rank}</b><span>المركز الحالي من ${sp.n}</span></div><div>${ic('star')}<b>${Math.min(...rk)}</b><span>أفضل مركز هذا الموسم</span></div><div>${ic('ball')}<b>${c('w')} - ${c('d')} - ${c('l')}</b><span>فوز - تعادل - خسارة</span></div><div>${ic('target')}<b>${row?.pts ?? path.at(-1).pts}</b><span>نقطة</span></div></div>
    ${card('آخر 5 مباريات', formHtml(path), { icon: ic('ball'), sub: 'الأحدث أولًا' })}
    ${card('مركز الفريق بعد كل جولة', pathChart(sp) + `<ul class="legend pl2"><li class="w">فوز</li><li class="d">تعادل</li><li class="l">خسارة</li></ul>`, { icon: ic('swap'), sub: sp.complete ? 'محسوب من نتائج الموسم' : 'محسوب من النتائج المتاحة، وقد ينقص أول الموسم' })}`;
}
async function vTeam([lg = 'ksa.1', id, tab = 'squad']) {
  if (!LG[lg]) lg = TEAM_LEAGUE[id] || 'ksa.1';
  const me = token; let t = findTeam(id), ph = {};
  const shell = b => paint(`<header class="ph">${crest(t, 64)}<div><h1>${esc(tname(t))}</h1><p><a href="#/league/${lg}">${LG[lg].name}</a></p></div><button class="favb" data-fav="${esc(id)}" aria-pressed="${favs.has(id)}">${ic('star', favs.has(id) ? 'on' : '')}<span>${favs.has(id) ? 'في المفضلة' : 'أضف للمفضلة'}</span></button><button class="favb" data-my="${esc(id)}" aria-pressed="${myTeam() === id}">${ic('shirt')}<span>${myTeam() === id ? 'فريقي' : 'اجعله فريقي'}</span></button></header>${tabs([['squad', 'اللاعبون'], ['matches', 'المباريات'], ...(LG[lg].cup ? [] : [['season', 'مسار الموسم']])], tab, k => `#/team/${lg}/${id}/${k}`)}${b}`);
  if (route.fresh) shell(skel(10));
  try {
    if (tab === 'squad' && String(id).startsWith('s')) {
      const ps = S5.squad(await cached(S5.url('squads', 'competitors=' + id.slice(1)), 36e5)); if (me !== token) return;
      const g = ([k, n]) => { const x = ps.filter(p => p.pos === k).sort((a, b) => (+a.no || 999) - (+b.no || 999)); return x.length ? `<section class="card"><table class="tb sq"><caption>${n}</caption><thead><tr><th scope="col">رقم</th><th scope="col">اللاعب</th><th scope="col">المركز</th><th scope="col" class="y">العمر</th></tr></thead><tbody>${x.map(p => `<tr><td class="no">${esc(p.no ?? '-')}</td><th scope="row"><span class="pn"><span class="av"><img src="${esc(p.a.photo)}" alt="" width="38" height="38" loading="lazy" onerror="this.remove()"></span><span class="nm"><b><bdi>${esc(p.a.displayName)}</bdi></b></span></span></th><td>${esc(p.role || '')}</td><td class="y">${p.age ?? '-'}</td></tr>`).join('')}</tbody></table></section>` : ''; };
      shell(Object.entries(POS).map(g).join('') || empty('قائمة اللاعبين غير متوفرة', 'لم ينشر المصدر قائمة هذا الفريق بعد.'));
    } else if (tab === 'squad') {
      const j = await cached(`${SITE}${lg}/teams/${encodeURIComponent(id)}/roster${rosterQ(lg)}`, 36e5); if (me !== token) return;
      t = { ...t, en: j.team?.displayName || t.en, logo: t.logo || j.team?.logo || j.team?.logos?.[0]?.href };
      const ps = (j.athletes || []).map(p => { const s = {}; for (const c of p.statistics?.splits?.categories || []) for (const x of c.stats) s[x.name] = x.value; return { a: p, no: p.jersey, age: p.age, flag: p.flag?.href, nat: p.citizenship, pos: p.position?.abbreviation?.[0], s }; });
      const squad = ([k, n]) => {
        const g = ps.filter(p => p.pos === k).sort((a, b) => (+a.no || 999) - (+b.no || 999)), gk = k === 'G'; if (!g.length) return '';
        return `<section class="card"><table class="tb sq"><caption>${n}</caption><thead><tr><th scope="col">رقم</th><th scope="col">اللاعب</th><th scope="col" class="y">العمر</th><th scope="col">لعب</th><th scope="col">${gk ? 'تصديات' : 'أهداف'}</th><th scope="col">${gk ? 'عليه' : 'صناعة'}</th><th scope="col" class="y"><i class="yc"></i><span class="vh">بطاقات صفراء</span></th><th scope="col" class="y"><i class="rc"></i><span class="vh">بطاقات حمراء</span></th></tr></thead><tbody>${g.map(p => `<tr><td class="no">${esc(p.no || '-')}</td><th scope="row"><span class="pn"><span class="av">${ph[p.a.id] ? `<img src="${esc(ph[p.a.id])}" alt="" width="38" height="38" loading="lazy" onerror="this.remove()">` : ic('shirt')}${p.flag ? `<img class="fl" src="${esc(img(p.flag, 20))}" alt="" title="${esc(p.nat)}" width="20" height="20" loading="lazy" onerror="this.remove()">` : ''}</span><span class="nm">${pname(p.a)}</span></span></th><td class="y">${p.age ?? '-'}</td><td>${p.s.appearances ?? '-'}</td><td class="pts">${(gk ? p.s.saves : p.s.totalGoals) ?? '-'}</td><td>${(gk ? p.s.goalsConceded : p.s.goalAssists) ?? '-'}</td><td class="y">${p.s.yellowCards ?? '-'}</td><td class="y">${p.s.redCards ?? '-'}</td></tr>`).join('')}</tbody></table></section>`;
      };
      const list = () => shell(Object.entries(POS).map(squad).join('') || empty('قائمة اللاعبين غير متوفرة', 'لم ينشر المصدر قائمة هذا الفريق بعد.'));
      list(); ph = await squadPhotos(ps.map(p => p.a.id)).catch(() => ({})); if (me === token) list();
    } else if (tab === 'season') {
      const sp = await seasonPath(lg, id); if (me !== token) return;
      t = findTeam(id); if (!t.en && sp?.row) t = sp.row.t;
      shell(seasonHtml(sp));
    } else {
      await Promise.allSettled(LEAGUES.flatMap(l => (l.months || monthsAround()).map(k => loadMonth(l.id, k)))); if (me !== token) return;
      t = findTeam(id); const all = [...events.values()].filter(m => m.home.id === id || m.away.id === id).sort(sortM);
      shell(upPast(all.filter(m => m.state !== 'post'), all.filter(m => m.state === 'post').reverse(), { date: true, lg: true }));
    }
  } catch (e) { console.warn(e); if (me === token && route.fresh) shell(oops()); }
}

/* ---------- صفحة المباراة ---------- */
const rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const c = rgb(h).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const hex = (c, d) => /^[0-9a-f]{6}$/i.test(c || '') ? c : d;
const ink = h => lum(h) > .18 ? '#10201a' : '#fff';
const dist = (a, b) => { const x = rgb(a), y = rgb(b); return Math.hypot(...x.map((v, i) => v - y[i])); };
const depth = a => /^G/.test(a) ? 0 : /^(SW|CD|CB|LB|RB|D$|LWB|RWB|WB)/.test(a) ? 1 : /^DM/.test(a) ? 2 : /^(CM|LM|RM|M)/.test(a) ? 3 : /^(AM|LAM|RAM)/.test(a) ? 4 : 5;
const lat = a => /-L$/.test(a) ? -1 : /-R$/.test(a) ? 1 : /^L/.test(a) ? -2 : /^R/.test(a) ? 2 : 0;
function lines(r) {
  const st = r.roster.filter(p => p.starter).map(p => ({ p, a: p.position?.abbreviation || 'M' })).sort((x, y) => depth(x.a) - depth(y.a));
  const f = (r.formation || '').split('-').map(Number), sizes = [1, ...(f.reduce((a, b) => a + b, 0) === 10 ? f : [4, 3, 3])], out = [];
  let i = 0; for (const n of sizes) { out.push(st.slice(i, i + n).sort((x, y) => lat(x.a) - lat(y.a)).map(x => x.p)); i += n; }
  return out.filter(x => x.length);
}
const pst = (p, n) => p.stats?.find(s => s.name === n)?.value || 0;
const badges = p => `${ic('ball').repeat(Math.min(pst(p, 'totalGoals'), 4))}${pst(p, 'ownGoals') ? ic('ball', 'og') : ''}${pst(p, 'redCards') ? '<i class="rc"></i>' : pst(p, 'yellowCards') ? '<i class="yc"></i>' : ''}${p.subbedOut ? ic('out', 'dn') : ''}${p.subbedIn ? ic('in', 'up') : ''}`;
const last = (a, s = arName(a) || a.displayName || '') => { const w = s.split(/(?<!^عبد|\sعبد|^أبو) /); return s.length <= 11 || w.length < 2 ? s : w.slice(1).join(' '); };
function lineup(s, m) {
  const R = h => s.rosters?.find(r => r.homeAway === h), H = R('home'), A = R('away'), has = r => r?.roster?.some(p => p.starter);
  if (!has(H) && !has(A)) return empty('لم تُعلن التشكيلة بعد', m.state === 'pre' ? 'تُنشر عادة قبل انطلاق المباراة بنحو ساعة، وستظهر هنا تلقائيًا.' : 'لم يوفّر المصدر تشكيلة هذه المباراة.');
  const hc = hex(m.home.color, '1f6feb'); let ac = hex(m.away.color, 'd1495b');
  if (dist(hc, ac) < 110) ac = hex(m.away.alt, 'ffffff'); if (dist(hc, ac) < 110) ac = lum(hc) > .4 ? '1b2a33' : 'ffffff';
  const man = c => p => `<a class="pp" href="#/player/${esc(p.athlete.id)}"><span class="sh" style="background:#${c};color:${ink(c)}">${esc(p.jersey)}</span><span class="bd">${badges(p)}</span><bdi>${esc(last(p.athlete))}</bdi>${arName(p.athlete) ? `<bdi class="en">${esc(last(p.athlete, p.athlete.displayName))}</bdi>` : ''}</a>`;
  // المضيف في الأعلى ويهاجم للأسفل، فيمينه يقع على يسار الشاشة
  const half = (r, c, top) => { if (!has(r)) return '<div class="half"></div>'; const ls = lines(r); return `<div class="half">${(top ? ls : ls.reverse()).map(l => `<div class="ln">${(top ? [...l].reverse() : l).map(man(c)).join('')}</div>`).join('')}</div>`; };
  const head = (t, r) => `<div class="fh">${crest(t, 24)}<b>${esc(tname(t))}</b><bdi dir="ltr">${esc(r?.formation)}</bdi></div>`;
  const bench = (t, r) => card(`بدلاء ${esc(tname(t))}`, `<ul class="bench">${(r?.roster || []).filter(p => !p.starter).sort((a, b) => b.subbedIn - a.subbedIn).map(p => `<li><span class="no">${esc(p.jersey)}</span><span class="nm">${pname(p.athlete)}</span><span class="bd">${badges(p)}</span></li>`).join('') || '<li>لا توجد قائمة بدلاء.</li>'}</ul>`, { icon: crest(t) });
  return `<div class="lu"><div class="pitchw">${head(m.home, H)}<div class="pitch" dir="ltr">${half(H, hc, true)}${half(A, ac, false)}</div>${head(m.away, A)}</div><div>${bench(m.home, H)}${bench(m.away, A)}</div></div>`;
}
function evKind(k) {
  const t = k.type?.type || '';
  if (/own-goal/.test(t)) return ['ball', 'هدف عكسي', 'og'];
  if (/penalty-+(missed|saved)/.test(t)) return ['miss', 'ركلة جزاء ضائعة', ''];
  if (k.scoringPlay) return ['ball', /penalty/.test(t) ? 'ركلة جزاء' : /header/.test(t) ? 'بالرأس' : /free-kick/.test(t) ? 'ركلة حرة' : '', 'goal'];
  if (/red/.test(t) && /card|yellow/.test(t)) return ['rc', 'طرد', ''];
  if (/yellow-card/.test(t)) return ['yc', 'إنذار', ''];
  if (/substitution/.test(t)) return ['sub', '', ''];
  return null;
}
function timeline(s, m) {
  const out = [];
  for (const k of s.keyEvents || []) {
    if (k.shootout) continue;
    if (k.type?.type === 'halftime') { out.push('<li class="br">نهاية الشوط الأول</li>'); continue; }
    const e = evKind(k); if (!e) continue;
    const n = (k.participants || []).map(p => p.athlete), home = k.team?.id === m.home.id;
    const icon = e[0] === 'yc' || e[0] === 'rc' ? `<i class="${e[0]}"></i>` : ic(e[0], e[2]);
    const note = e[0] === 'sub' ? (n[1] ? `خرج ${pline(n[1])}` : '') : [e[1], e[2] === 'goal' && n[1] && `صناعة ${pline(n[1])}`].filter(Boolean).join('، ');
    out.push(`<li class="ev ${home ? 'h' : 'a'} ${e[2]}"><div>${n[0] ? pname(n[0]) : `<b>${esc(tname(home ? m.home : m.away))}</b>`}<span>${note}</span></div><span class="ei">${icon}</span><time><bdi dir="ltr">${esc(k.clock?.displayValue)}</bdi></time></li>`);
  }
  if (m.state === 'post' && out.length) out.push('<li class="br">نهاية المباراة</li>');
  return out.length ? `<section class="card"><ol class="tl">${(live(m) ? out.reverse() : out).join('')}</ol></section>` : '';
}
const STATS = [['possessionPct', 'الاستحواذ', '%'], ['totalShots', 'التسديدات'], ['shotsOnTarget', 'على المرمى'], ['blockedShots', 'تسديدات محجوبة'], ['wonCorners', 'الركنيات'], ['accuratePasses', 'تمريرات صحيحة'], ['effectiveTackles', 'تدخلات ناجحة'], ['interceptions', 'اعتراضات'], ['saves', 'تصديات الحارس'], ['foulsCommitted', 'الأخطاء'], ['offsides', 'التسلل'], ['yellowCards', 'بطاقات صفراء'], ['redCards', 'بطاقات حمراء']];
function stats(s, m) {
  if (s.rows365) {
    if (m.state === 'pre' || !s.rows365.length) return empty('لا توجد إحصائيات بعد', m.state === 'pre' ? 'تظهر الإحصائيات بعد انطلاق المباراة.' : 'لم يوفّر المصدر إحصائيات هذه المباراة.');
    return `<section class="card stats"><div class="sh2"><span>${crest(m.home, 24)}${esc(tname(m.home))}</span><span>${esc(tname(m.away))}${crest(m.away, 24)}</span></div>${s.rows365.map(r => { const x = parseFloat(r.h) || 0, y = parseFloat(r.a) || 0, p = x + y ? x / (x + y) * 100 : 50; return `<div class="s"><b class="${x > y ? 'w' : ''}"><bdi>${esc(r.h)}</bdi></b><span>${esc(r.n)}</span><b class="${y > x ? 'w' : ''}"><bdi>${esc(r.a)}</bdi></b><div class="bars"><i style="width:${p}%"></i><i style="width:${100 - p}%"></i></div></div>`; }).join('')}</section>`;
  }
  const g = id => Object.fromEntries((s.boxscore?.teams?.find(t => t.team.id === id)?.statistics || []).map(x => [x.name, x.displayValue])), h = g(m.home.id), a = g(m.away.id);
  const r = m.state === 'pre' ? [] : STATS.filter(([k]) => h[k] != null && a[k] != null);
  if (!r.length) return empty('لا توجد إحصائيات بعد', m.state === 'pre' ? 'تظهر الإحصائيات بعد انطلاق المباراة.' : 'لم يوفّر المصدر إحصائيات هذه المباراة.');
  return `<section class="card stats"><div class="sh2"><span>${crest(m.home, 24)}${esc(tname(m.home))}</span><span>${esc(tname(m.away))}${crest(m.away, 24)}</span></div>${r.map(([k, n, u = '']) => { const x = parseFloat(h[k]) || 0, y = parseFloat(a[k]) || 0, p = x + y ? x / (x + y) * 100 : 50; return `<div class="s"><b class="${x > y ? 'w' : ''}">${Math.round(x)}${u}</b><span>${n}</span><b class="${y > x ? 'w' : ''}">${Math.round(y)}${u}</b><div class="bars"><i style="width:${p}%"></i><i style="width:${100 - p}%"></i></div></div>`; }).join('')}</section>`;
}
const chCard = (c, extra) => `<a class="chl" href="${c.url}" target="_blank" rel="noopener"><b><bdi>${c.name}</bdi></b><span>${c.app} ${ic('ext')}</span></a>${extra}`;
function info(s, m) {
  const l = LG[m.lg], v = s.gameInfo?.venue, G = { W: ['w', 'ف', 'فوز'], D: ['d', 'ت', 'تعادل'], L: ['l', 'خ', 'خسارة'] };
  const form = (s.lastFiveGames || []).map(x => { const t = x.team.id === m.home.id ? m.home : m.away; return `<div class="fm"><span>${crest(t, 24)}${esc(tname(t))}</span><span class="fr">${(x.events || []).slice(0, 5).map(e => { const r = G[e.gameResult]; return r ? `<i class="${r[0]}" title="${r[2]} أمام ${esc(tname({ id: e.opponent?.id, en: e.opponent?.displayName }))}">${r[1]}</i>` : ''; }).join('')}</span></div>`; }).join('');
  return (chan(m) ? card('القناة الناقلة', chCard(chan(m), '<p class="nil s13">الناقل الرسمي لهذه البطولة في الشرق الأوسط. رقم القناة والمعلق يُعلنان يوم المباراة.</p>'), { icon: ic('tv') }) : '')
    + `<section class="card inf"><dl><div><dt>${ic('cal')}الموعد</dt><dd>${fLong(m.date)}، ${m.tbd ? 'الوقت لم يحدد' : fTime(m.date)}</dd></div>${v?.fullName ? `<div><dt>${ic('pin')}الملعب</dt><dd><bdi>${esc(v.fullName)}</bdi></dd></div>` : ''}<div><dt>${ic('cup')}البطولة</dt><dd><a href="#/league/${m.lg}">${l.name}</a></dd></div></dl></section>${form ? card('آخر 5 مباريات', form) : ''}${h2h(s, m)}`;
}
// المواجهات المباشرة: آخر خمس مباريات بين الفريقين في كل البطولات
function h2h(s, m) {
  const ev = (s.seasonseries || []).find(x => x.type === 'head-to-head')?.events || [];
  const rows = ev.map(e => { const c = k => e.competitors?.find(x => x.homeAway === k) || {}, H = c('home'), A = c('away'), sc = x => x.score?.displayValue ?? x.score ?? ''; return { d: new Date(e.date), h: { id: H.team?.id, en: H.team?.displayName, logo: H.team?.logo }, a: { id: A.team?.id, en: A.team?.displayName, logo: A.team?.logo }, hs: sc(H), as: sc(A), hw: H.winner, aw: A.winner }; }).filter(x => x.hs !== '' && x.as !== '').sort((x, y) => y.d - x.d);
  if (!rows.length) return '';
  const w = id => rows.filter(x => (x.h.id === id && x.hw) || (x.a.id === id && x.aw)).length, hw = w(m.home.id), aw = w(m.away.id), dr = rows.length - hw - aw;
  return card('المواجهات المباشرة', `<div class="hh"><span><b>${hw}</b>${esc(tname(m.home))}</span><span><b>${dr}</b>تعادل</span><span><b>${aw}</b>${esc(tname(m.away))}</span></div><ul class="hl">${rows.map(x => `<li><time>${fDM(x.d)} ${x.d.getFullYear()}</time><span class="t h"><span class="n">${esc(tname(x.h))}</span>${crest(x.h, 22)}</span><b class="sc"><span class="${lead(x.hs, x.as)}">${esc(x.hs)}</span> - <span class="${lead(x.as, x.hs)}">${esc(x.as)}</span></b><span class="t a">${crest(x.a, 22)}<span class="n">${esc(tname(x.a))}</span></span></li>`).join('')}</ul>`, { sub: `آخر ${rows.length === 1 ? 'مواجهة' : rows.length + ' مواجهات'}` });
}
// تقويم: ملف ics بسيط للمباراة
const icsDate = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
function ics(m) {
  const t = `${tname(m.home)} ضد ${tname(m.away)}`, c = chan(m);
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//goal10//ar', 'BEGIN:VEVENT', `UID:${m.id}@goal10`, `DTSTAMP:${icsDate(new Date())}`, `DTSTART:${icsDate(m.date)}`, `DTEND:${icsDate(new Date(+m.date + 2 * 36e5))}`, `SUMMARY:${t}`, `DESCRIPTION:${LG[m.lg].name}${c ? '، ' + c.name : ''}`, 'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', `DESCRIPTION:${t}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'));
}
const left = d => { const n = Math.max(0, d - Date.now()), h = Math.floor(n / 36e5), mi = Math.floor(n % 36e5 / 6e4), dd = Math.floor(h / 24); return dd >= 1 ? plural(dd, 'يوم واحد', 'يومين', 'أيام', 'يومًا') : h ? `${h} س ${mi} د` : `${mi} دقيقة`; };
async function vMatch([lg, id, tab = 'events']) {
  if (!LG[lg] || !id) { location.hash = '#/'; return; }
  const me = token; if (route.fresh) paint(skel(8));
  try {
    let s, m; const prev = events.get(id);
    if (LG[lg].s365) {
      const n = String(id).slice(1), [j, st] = await Promise.all([cached(S5.url('game', 'gameId=' + n), 8000), cached(S5.url('game/stats', 'games=' + n), 8000).catch(() => null)]); if (me !== token) return;
      m = S5.norm(j.game, lg); s = S5.summary(j.game, st); team365(m.home, lg); team365(m.away, lg);
    } else {
    s = await cached(`${SITE}${lg}/summary?event=${encodeURIComponent(id)}`, 8000); if (me !== token) return;
    const c = s.header.competitions[0]; m = norm({ id, date: c.date, competitions: [c], status: c.status }, lg);
    }
    for (const k of ['home', 'away']) { const o = prev?.[k], b = s.boxscore?.teams?.find(t => t.team.id === m[k].id)?.team; m[k].logo ||= o?.logo || b?.logo; m[k].color ||= o?.color || b?.color; m[k].alt ||= o?.alt || b?.alternateColor; }
    if (!prev) events.set(id, m); // ليتابعها التحديث المباشر عند فتح الرابط مباشرة
    const goals = k => (s.keyEvents || []).filter(e => e.scoringPlay && !e.shootout && e.team?.id === m[k].id).map(e => `<li><bdi>${esc(last(e.participants?.[0]?.athlete || {}))}</bdi> <bdi dir="ltr">${esc(e.clock?.displayValue)}</bdi>${/own-goal/.test(e.type?.type) ? ' (عكسي)' : /penalty/.test(e.type?.type) ? ' (ركلة جزاء)' : ''}</li>`).join('');
    const sh = played(m), gh = goals('home'), ga = goals('away');
    const tm = k => { const t = m[k], on = favs.has(t.id); return `<div class="bt"><a href="#/team/${TEAM_LEAGUE[t.id] || lg}/${t.id}">${crest(t, 72)}<b>${esc(tname(t))}</b></a><button class="fs" data-fav="${esc(t.id)}" aria-pressed="${on}" aria-label="مفضلة: ${esc(tname(t))}">${ic('star', on ? 'on' : '')}</button></div>`; };
    const list = [['events', 'الأحداث'], ['lineup', 'التشكيلة'], ['stats', 'الإحصائيات'], ...(LG[lg].cup ? [] : [['table', 'الترتيب']])];
    let b;
    if (tab === 'lineup') b = lineup(s, m);
    else if (tab === 'stats') b = stats(s, m);
    else if (tab === 'table') {
      const g = await standings(lg); if (me !== token) return;
      const ids = [m.home.id, m.away.id], f = g.filter(x => x.rows.some(r => ids.includes(r.t.id)));
      b = (f.length ? f : g).map(x => `<section class="card">${table(x, { hi: ids })}</section>`).join('') || empty('لا يوجد ترتيب بعد', 'سيظهر عند انطلاق البطولة.');
    } else b = `<div class="grid2 ev2"><div>${timeline(s, m) || empty(m.state === 'pre' ? 'لم تبدأ المباراة بعد' : 'لا توجد أحداث بعد', 'تظهر الأهداف والبطاقات والتبديلات هنا أثناء المباراة.')}</div><div>${info(s, m)}</div></div>`;
    paint(`<article class="board"><p class="bl"><a href="#/league/${lg}">${lgLogo(lg, 22)}${LG[lg].name}</a></p><h1 class="vh">${esc(tname(m.home))} ضد ${esc(tname(m.away))}</h1><div class="bb">${tm('home')}<div class="bs">${sh ? `<div class="big"><b class="${scCls(m, 'home')}">${esc(m.home.score)}</b><i>-</i><b class="${scCls(m, 'away')}">${esc(m.away.score)}</b></div>` : `<div class="big tm">${m.tbd ? 'لم يحدد' : fTime(m.date)}</div>`}<span class="${live(m) ? 'lv' : ''}"><bdi dir="${live(m) && !ST[m.st] ? 'ltr' : 'rtl'}">${sh || DEAD.has(m.st) ? esc(statusText(m)) : fLong(m.date)}</bdi></span>${m.home.pens != null ? `<span>الترجيح ${m.home.pens} - ${m.away.pens}</span>` : ''}${chTag(chan(m))}</div>${tm('away')}</div><div class="acts">${m.state === 'pre' && !DEAD.has(m.st) && !m.tbd ? `<span class="cd">${ic('cal')}تنطلق بعد ${left(m.date)}</span><a class="ab" href="${ics(m)}" download="match-${esc(m.id)}.ics">أضف للتقويم</a>` : ''}<button class="ab" data-act="share">مشاركة</button></div>${sh && (gh || ga) ? `<div class="gl"><ul>${gh}</ul>${ic('ball')}<ul>${ga}</ul></div>` : ''}</article>${tabs(list, tab, k => `#/match/${lg}/${id}/${k}`)}${b}`);
    document.title = `${tname(m.home)} ${sh ? `${m.home.score} - ${m.away.score}` : 'ضد'} ${tname(m.away)} | Goal10`;
  } catch (e) { console.warn(e); if (me === token && route.fresh) paint(oops()); }
}

/* ---------- كل البطولات ---------- */
function vLeagues() {
  paint(`<header class="ph plain"><div><h1>الدوريات والبطولات</h1><p>${LEAGUES.length} بطولة، والنتائج والترتيب يتحدثان تلقائيًا</p></div><button class="favb" data-act="search">${ic('search')}<span>ابحث عن بطولة</span></button></header>${GROUPS.map(([g, n]) => { const ls = LEAGUES.filter(l => l.g === g); return ls.length ? card(n, `<ul class="lgx">${ls.map(l => `<li><a href="#/league/${l.id}">${lgLogo(l.id, 36)}<span><b>${l.name}</b><small>${l.country}</small></span></a></li>`).join('')}</ul>`) : ''; }).join('')}`);
  // شعارات البطولات تأتي مع بياناتها، فنحمّل الشهر الحالي لما لم يُعرض بعد ثم نعيد الرسم
  const miss = LEAGUES.filter(l => !LOCAL[l.id] && !logos[l.id]);
  if (miss.length) { const me = token; Promise.allSettled(miss.map(l => loadMonth(l.id, monthsAround()[1] || monthsAround()[0]))).then(() => { if (me === token && miss.some(l => logos[l.id])) vLeagues(); }); }
}

/* ---------- القنوات والمفضلة ---------- */
function vChannels() {
  paint(`<header class="ph plain"><div><h1>القنوات الناقلة</h1><p>الناقل الرسمي لكل بطولة في الشرق الأوسط، موسم 2026-2027</p></div></header><div class="grid2">${Object.entries(CHANNELS).map(([k, c]) => `<section class="card">${chCard(c, `<ul class="cl">${LEAGUES.filter(l => l.ch === k).map(l => `<li><a href="#/league/${l.id}">${lgLogo(l.id, 24)}${l.name}</a></li>`).join('')}</ul>`)}</section>`).join('')}</div><p class="hint">رقم القناة والمعلق يُعلنان يوم المباراة لدى الناقل نفسه.</p>`);
}
async function vFav() {
  const me = token, draw = loading => {
    const ms = [...events.values()].filter(isFav).sort(sortM);
    const lists = loading && !ms.length ? skel() : upPast(ms.filter(m => m.state !== 'post').slice(0, 20), ms.filter(m => m.state === 'post').reverse().slice(0, 15), { date: true, lg: true });
    const on = store.get('notify', false) && 'Notification' in window && Notification.permission === 'granted';
    paint(`<header class="ph plain"><div><h1>المفضلة</h1><p>مباريات الفرق التي تتابعها</p></div>${'Notification' in window ? `<button class="favb" data-act="notify" aria-pressed="${on}">${ic('ball', on ? 'on' : '')}<span>${on ? 'تنبيهات الأهداف مفعلة' : 'نبّهني بأهداف فرقي'}</span></button>` : ''}</header>${favs.size ? teamGrid([...favs].map(findTeam)) + lists : empty('لم تضف فرقًا بعد', 'افتح صفحة أي فريق واضغط النجمة، لتظهر مبارياته هنا وفي أعلى جدول اليوم.', '<button class="btn" data-act="search">ابحث عن فريق</button>')}`);
  };
  draw(true); if (favs.size) { await loadDay(key(new Date())); if (me === token) draw(false); }
}

/* ---------- التحدي: توقّع النتيجة ---------- */
const PLG = ['ksa.1', 'eng.1', 'esp.1', 'uefa.champions', 'ita.1', 'ger.1', 'fra.1', 'afc.champions', 'egy.1'].filter(k => LG[k]);
const preds = store.get('preds', {});
const savePreds = () => store.set('preds', preds);
// 3 نقاط للنتيجة الصحيحة، ونقطة لمعرفة الفائز أو التعادل
const ptsOf = (p, h, a) => p.h === h && p.a === a ? 3 : Math.sign(p.h - p.a) === Math.sign(h - a) ? 1 : 0;
function settle() {
  let ch = false;
  for (const [id, p] of Object.entries(preds)) { const m = events.get(id); if (p.r == null && m && m.state === 'post' && played(m)) { const h = +m.home.score, a = +m.away.score; Object.assign(p, { fh: h, fa: a, r: ptsOf(p, h, a) }); ch = true; } }
  if (ch) savePreds();
}
const playTop = tab => `<header class="ph plain trh"><div><h1>${ic('target')}التحدي</h1><p>توقّع نتائج المباريات واجمع النقاط، وخمّن لاعب اليوم</p></div></header>${tabs([['predict', 'توقّع النتيجة'], ['guess', 'من هو اللاعب؟']], tab, k => `#/play/${k}`)}`;
async function vPlay([tab = 'predict', ...rest]) {
  if (tab === 'guess') return vPlayer.guess(rest, playTop('guess'));
  const me = token, ok = () => me === token;
  let lg = LG[rest[0]] ? rest[0] : store.get('plg', 'ksa.1'); if (LG[lg]?.cup && !PLG.includes(lg)) lg = 'ksa.1';
  store.set('plg', lg);
  if (route.fresh) paint(playTop('predict') + skel(6));
  // نحمّل الشهر الحالي والقادم للبطولة المختارة، وأشهر التوقعات التي لم تُحسب بعد
  const now = key(new Date()), mo = [now, addDays(now, 30)].map(k => k.slice(0, 7).replace('-', ''));
  const old = Object.values(preds).filter(p => p.r == null && p.d < Date.now()).map(p => [p.lg, key(new Date(p.d)).slice(0, 7).replace('-', '')]);
  await Promise.allSettled([...mo.map(m => loadMonth(lg, m)), ...old.map(([l, m]) => LG[l] && loadMonth(l, m))]); if (!ok()) return;
  settle();
  const all = Object.values(preds), done = all.filter(p => p.r != null), pts = done.reduce((s, p) => s + p.r, 0), ex = done.filter(p => p.r === 3).length, hit = done.filter(p => p.r >= 1).length;
  const lvl = pts >= 150 ? 'خبير تكتيكي' : pts >= 60 ? 'محلل' : pts >= 20 ? 'متابع ذكي' : 'مبتدئ';
  const up = [...events.values()].filter(m => m.lg === lg && m.state === 'pre' && !DEAD.has(m.st) && !m.tbd && m.date > Date.now() && m.date - Date.now() < 14 * 864e5).sort(sortM).slice(0, 30);
  const by = new Map(); for (const m of up) { const k = key(m.date); by.set(k, [...by.get(k) || [], m]); }
  const inp = (m, s) => `<input type="number" inputmode="numeric" min="0" max="20" data-pm="${esc(m.id)}" data-ps="${s}" value="${preds[m.id]?.[s] ?? ''}" aria-label="أهداف ${esc(tname(m[s === 'h' ? 'home' : 'away']))}">`;
  const prow = m => `<li class="pr"><span class="t h"><span class="n">${esc(tname(m.home))}</span>${crest(m.home)}</span><span class="pin">${inp(m, 'h')}<i>-</i>${inp(m, 'a')}</span><span class="t a">${crest(m.away)}<span class="n">${esc(tname(m.away))}</span></span><span class="sub"><span>${fTime(m.date)}</span><span class="ok" data-ok="${esc(m.id)}">${preds[m.id]?.h != null && preds[m.id]?.a != null ? 'تم حفظ توقعك' : ''}</span></span></li>`;
  const hist = all.filter(p => p.d < Date.now()).sort((a, b) => b.d - a.d).slice(0, 40);
  const hrow = p => `<li class="ph2 ${p.r == null ? '' : 'r' + p.r}"><span class="pt"><bdi>${esc(p.hn)}</bdi> - <bdi>${esc(p.an)}</bdi><small>${fDM(new Date(p.d))}، ${esc(LG[p.lg]?.short || '')}</small></span><span class="pg"><small>توقعك</small><b class="two"><span>${p.h}</span>-<span>${p.a}</span></b></span><span class="pg"><small>النتيجة</small><b class="two">${p.r == null ? '…' : `<span>${p.fh}</span>-<span>${p.fa}</span>`}</b></span><strong>${p.r == null ? 'لم تنتهِ' : p.r === 3 ? '+3 نتيجة صحيحة' : p.r === 1 ? '+1 الفائز صحيح' : '0'}</strong></li>`;
  const lgs = [...new Set([...PLG, lg])];
  paint(playTop('predict') + `<div class="tkp pkp"><div>${ic('star')}<b>${pts}</b><span>نقاطك، مستواك: ${lvl}</span></div><div>${ic('target')}<b>${ex}</b><span>نتيجة صحيحة بالضبط</span></div><div>${ic('ball')}<b>${done.length ? Math.round(hit / done.length * 100) + '%' : '-'}</b><span>نسبة توقع الفائز</span></div><div>${ic('cal')}<b>${all.length}</b><span>عدد توقعاتك</span></div></div>
    <p class="hint">النتيجة الصحيحة تمامًا بـ3 نقاط، ومعرفة الفائز أو التعادل بنقطة. يُغلق التوقع عند صافرة البداية، ويُحفظ على جهازك.</p>
    <nav class="lgbar" aria-label="البطولة">${lgs.map(k => `<a href="#/play/predict/${k}" ${k === lg ? 'aria-current="page"' : ''}>${lgLogo(k, 20)}<span>${LG[k].short}</span></a>`).join('')}<label class="sel lgo"><span class="vh">بطولة أخرى</span><select id="plg"><option value="">بطولات أخرى</option>${LEAGUES.filter(l => !lgs.includes(l.id)).map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></label></nav>
    <div class="grid2 pgr"><div>${by.size ? [...by].map(([k, ms]) => card(fLong(fromKey(k)), `<ol class="prl">${ms.map(prow).join('')}</ol>`, { icon: lgLogo(lg) })).join('') : card('المباريات القادمة', empty('لا توجد مباريات قادمة قريبًا', 'جرّب بطولة أخرى، أو عد لاحقًا.'))}</div>
    <div>${card('توقعاتي السابقة', hist.length ? `<ol class="phl">${hist.map(hrow).join('')}</ol>` : '<p class="nil">ستظهر هنا نتائج توقعاتك بعد نهاية المباريات.</p>', { icon: ic('cup') })}</div></div>`);
}
document.addEventListener('input', e => {
  const t = e.target; if (!t.dataset?.pm) return;
  const m = events.get(t.dataset.pm); if (!m) return;
  if (m.state !== 'pre' || m.date <= Date.now()) { t.disabled = true; toast('بدأت المباراة، أُغلق باب التوقع.'); return; }
  const v = t.value === '' ? null : Math.max(0, Math.min(20, parseInt(t.value, 10) || 0));
  const p = preds[m.id] ??= { lg: m.lg, d: +m.date, hn: tname(m.home), an: tname(m.away), h: null, a: null };
  p[t.dataset.ps] = v; p.d = +m.date;
  if (p.h == null && p.a == null) delete preds[m.id];
  savePreds();
  const o = document.querySelector(`[data-ok="${CSS.escape(m.id)}"]`); if (o) o.textContent = p.h != null && p.a != null ? 'تم حفظ توقعك' : 'أكمل النتيجة';
});

/* ---------- التنقل والتحديث ---------- */
let painted = '', token = 0, rendering = 0, route = { name: 'home', args: [], fresh: true };
const SCROLLERS = '.lgbar,.days,.tabs';
function paint(h) {
  if (h === painted) return;
  const a = document.activeElement; let k = '';
  if (a && main.contains(a)) { const f = ['href', 'data-act', 'data-day', 'data-fav'].find(x => a.hasAttribute(x)); if (f) k = `[${f}="${CSS.escape(a.getAttribute(f))}"]`; }
  const sx = [...main.querySelectorAll(SCROLLERS)].map(e => e.scrollLeft);
  const dayMove = route.name === 'home' && paint.day && paint.day !== state.day ? (state.day > paint.day ? 1 : -1) : 0;
  const enter = route.fresh;
  painted = h; main.innerHTML = h;
  if (enter) { main.querySelectorAll('.card').forEach((c, i) => { c.classList.add('in'); c.style.animationDelay = Math.min(i, 8) * 55 + 'ms'; c.addEventListener('animationend', () => { c.classList.remove('in'); c.style.animationDelay = ''; }, { once: true }); }); }
  if (dayMove) main.querySelector('.days')?.classList.add(dayMove > 0 ? 'go-n' : 'go-p');
  if (route.name === 'home') paint.day = state.day;
  countdown();
  main.querySelectorAll(SCROLLERS).forEach((e, i) => {
    if (!route.fresh && sx[i] != null) { e.scrollLeft = sx[i]; return; }
    const c = e.querySelector('[aria-current]'); if (!c) return;
    const r = c.getBoundingClientRect(), p = e.getBoundingClientRect(); e.scrollLeft += r.left + r.width / 2 - p.left - p.width / 2;
  });
  if (k) main.querySelector(k)?.focus({ preventScroll: true });
}
const vPlayer = makePlayer({ nameOf: id => AR[id] || '', findCurrent: (w, n) => { const o = []; for (const id in AR) { if (o.length >= n) break; const t = plain(AR[id]); if (w.every(v => t.includes(v))) o.push({ id, ar: AR[id] }); } return o; }, esc, ic, crest, card, empty, oops, skel, tabs, paint: h => paint(h), arName, tname, TEAM_AR, TEAM_LEAGUE, LG, lgLogo, img, guard: () => { const me = token; return () => me === token; }, fresh: () => route.fresh });
const vTransfers = makeTransfers({ esc, ic, card, empty, oops, skel, paint: h => paint(h), guard: () => { const me = token; return () => me === token; }, fresh: () => route.fresh, arTeam: n => n ? arTeam(n) || TN[tkey(n)] || '' : '', arPlayer: (id, n) => AR[id] || compose(n), findPlayer: x => byLink(x.link) || byName(x.p), crest, tid: n => n ? TID[tkey(n)] || '' : '', photos: squadPhotos });
const VIEWS = { compare: vPlayer.compare, play: vPlay, legend: vPlayer.legend, legends: vPlayer.legends, transfers: vTransfers, leagues: vLeagues, player: vPlayer, home: vHome, league: vLeague, teams: vTeams, team: vTeam, match: vMatch, channels: vChannels, fav: vFav };
const TITLES = { compare: 'مقارنة لاعبين', play: 'التحدي', legend: 'لاعب سابق', legends: 'نجوم الكرة القدامى والمعتزلون', transfers: 'الانتقالات', leagues: 'الدوريات والبطولات', player: 'اللاعب', home: 'مباريات اليوم والنتائج المباشرة', league: 'الترتيب والهدافون', teams: 'الفرق واللاعبون', team: 'الفريق', match: 'المباراة', channels: 'القنوات الناقلة', fav: 'المفضلة' };
async function render(fresh) {
  const me = ++token; route.fresh = fresh; if (fresh) { painted = ''; if (route.name !== 'match') document.title = `Goal10 | ${TITLES[route.name]}`; }
  rendering++;
  try { await VIEWS[route.name](route.args); } finally { rendering--; if (me === token) route.fresh = false; }
}
let prevPage = '';
function nav() {
  const [n = 'home', ...args] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  route = { name: Object.hasOwn(VIEWS, n) ? n : 'home', args, fresh: true };
  document.querySelectorAll('[data-nav]').forEach(a => a.dataset.nav === (['team', 'player', 'legend', 'legends', 'compare'].includes(route.name) ? 'teams' : route.name === 'league' ? 'leagues' : route.name) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const page = route.name + (route.name === 'league' || route.name === 'teams' || route.name === 'transfers' || route.name === 'play' ? '' : route.name === 'player' ? args[0] : args[1] || ''); if (page !== prevPage) scrollTo(0, 0); prevPage = page;
  render(true); if (route.name === 'home') { loadSide(); loadHero(); loadOtd(); }
  navInd();
}
addEventListener('hashchange', nav);
// العد التنازلي للمباريات القريبة، يُحدَّث كل ثانية دون إعادة رسم الصفحة
function countdown() {
  for (const e of main.querySelectorAll('.cd')) { const d = Math.max(0, Math.floor((+e.dataset.t - Date.now()) / 1000)); e.textContent = d ? 'بعد ' + [Math.floor(d / 3600), Math.floor(d % 3600 / 60), d % 60].map((v, i) => i ? String(v).padStart(2, '0') : v).join(':') : 'تبدأ الآن'; }
}
setInterval(countdown, 1000);
// مؤشر القائمة الرئيسية ينزلق إلى القسم الحالي
function navInd() {
  const n = $('.nav'), a = n?.querySelector('[aria-current]'); if (!n) return;
  let i = n.querySelector('.nind'); if (!i) { i = document.createElement('span'); i.className = 'nind'; n.append(i); }
  if (!a) { i.style.opacity = 0; return; }
  i.style.opacity = 1; i.style.width = a.offsetWidth + 'px'; i.style.transform = `translateX(${a.offsetLeft}px)`;
}
addEventListener('resize', navInd);
let busy = false, ticks = 0;
let today0 = key(new Date());
async function tick() {
  const nowK = key(new Date());
  if (nowK !== today0) { if (state.day === today0) state.day = nowK; today0 = nowK; if (route.name === 'home') { render(true); loadHero(); loadOtd(); } }
  if (document.hidden || busy || rendering) return;
  busy = true; ticks++;
  try {
    await pollLive();
    if (rendering) return;
    const m = route.name === 'match' && events.get(route.args[1]);
    // المباراة المنتهية لا تتغير، والتي لم تقترب بعد نفحصها كل دقيقة
    if (route.name === 'match') { if (!m || hot(m) || ticks % 3 === 0) await render(false); }
    else if (!['channels', 'team', 'teams', 'player', 'transfers', 'leagues', 'legend', 'legends', 'play', 'compare'].includes(route.name)) await render(false);
    if (route.name === 'home' && ticks % 3 === 0) { loadSide(); loadHero(); }
  } finally { busy = false; }
}
setInterval(tick, POLL);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
addEventListener('online', tick);
function stamp() {
  const e = $('#stamp'); e.classList.toggle('bad', failing);
  $('span', e).textContent = failing ? (lastOk ? `تعذر التحديث، آخر بيانات ${fTime(lastOk)}` : 'لا يوجد اتصال بالمصدر') : `تحديث تلقائي، آخره ${fTime(lastOk)}`;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('goal'); t.classList.add('on'); clearTimeout(announce.t); announce.t = setTimeout(() => t.classList.remove('on'), 4000); }
function announce(m, s) {
  const t = $('#toast');
  t.innerHTML = `${ic('ball')}<a href="#/match/${m.lg}/${m.id}"><b>هدف! ${esc(tname(m[s]))}</b><span>${esc(tname(m.home))} ${esc(m.home.score)} - ${esc(m.away.score)} ${esc(tname(m.away))}</span></a>`;
  if (isFav(m) && document.hidden && store.get('notify', false) && 'Notification' in window && Notification.permission === 'granted') try { new Notification(`هدف! ${tname(m[s])}`, { body: `${tname(m.home)} ${m.home.score} - ${m.away.score} ${tname(m.away)}`, tag: 'g' + m.id, icon: 'icon.svg' }); } catch { /* بعض المتصفحات تمنعها خارج عامل الخدمة */ }
  t.classList.remove('goal'); void t.offsetWidth; t.classList.add('on', 'goal'); clearTimeout(announce.t); announce.t = setTimeout(() => t.classList.remove('on', 'goal'), 7000);
}

/* ---------- البحث ---------- */
const dlg = $('#search'), q = $('#q');
const plain = s => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064b-\u0652]/g, '');
let LEGS = null;
function find() {
  if (!LEGS) vPlayer.legendList().then(l => { LEGS = l; if (q.value.trim()) find(); }).catch(() => {});
  const v = plain(q.value.trim()), r = [];
  if (v) {
    for (const l of LEAGUES) if (plain(l.name).includes(v)) r.push(`<a href="#/league/${l.id}">${lgLogo(l.id)}<span>${l.name}</span><small>بطولة</small></a>`);
    for (const [id, n] of Object.entries(TEAM_AR)) if (plain(n).includes(v)) r.push(`<a href="#/team/${TEAM_LEAGUE[id]}/${id}">${crest(findTeam(id))}<span>${n}</span><small>${LG[TEAM_LEAGUE[id]].short}</small></a>`);
  }
  if (v.length > 1) { const w = v.split(/\s+/); for (const id in AR) { const n = plain(AR[id]); if (w.every(x => n.includes(x))) { r.push(`<a href="#/player/${id}"><span class="crest" style="--s:28px">${ic('shirt')}</span><span>${esc(AR[id])}</span><small>لاعب</small></a>`); if (r.length >= 20) break; } } }
  if (v.length > 1 && LEGS) { const w = v.split(/\s+/); let k = 0; for (const x of LEGS) { if (k >= 8) break; const n = x.pk ??= plain(`${x.ar} ${x.en || ''}`); if (w.every(y => n.includes(y))) { k++; r.push(`<a href="#/legend/${x.q}"><span class="crest" style="--s:28px">${ic('star')}</span><span>${esc(x.ar)}</span><small>${x.d ? 'أسطورة سابقة' : 'لاعب سابق'}</small></a>`); } } }
  $('#res').innerHTML = !v ? '<p class="nil">اكتب اسم فريق أو لاعب أو بطولة.</p>' : r.slice(0, 20).join('') || '<p class="nil">لا توجد نتيجة بهذا الاسم.</p>';
}
q.addEventListener('input', find);
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('a,[data-close]')) dlg.close(); });
$('form', dlg).addEventListener('submit', e => { e.preventDefault(); const a = $('#res a'); if (a) { dlg.close(); location.hash = a.getAttribute('href'); } });

/* ---------- التفاعل ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const { day, fav, act, my } = b.dataset;
  if (my) { favs.add(my); store.set('favs', [...favs]); store.set('myteam', my); heroHtml = ''; toast('أصبح فريقك، وستظهر بطاقته في أعلى صفحة المباريات.'); render(false); return; }
  if (day) { state.day = day; state.live = false; render(true); }
  else if (fav) { favs.has(fav) ? favs.delete(fav) : favs.add(fav); store.set('favs', [...favs]); heroHtml = ''; render(false); }
  else if (act === 'live') { state.live = !state.live; if (state.live) state.day = key(new Date()); render(false); }
  else if (act === 'retry') { cache.clear(); monthsAt.clear(); render(true); }
  else if (act === 'notify') { if (store.get('notify', false) && Notification.permission === 'granted') { store.set('notify', false); render(false); } else Notification.requestPermission().then(p => { store.set('notify', p === 'granted'); render(false); if (p === 'denied') toast('التنبيهات محظورة في إعدادات المتصفح لهذا الموقع.'); }); }
  else if (act === 'share') { const u = location.href, t = document.title; if (navigator.share) navigator.share({ title: t, url: u }).catch(() => {}); else navigator.clipboard?.writeText(u).then(() => toast('نُسخ رابط المباراة.'), () => {}); }
  else if (act === 'search') { q.value = ''; find(); dlg.showModal(); q.focus(); }
  else if (act === 'color') { const d = document.documentElement.dataset; if (d.color) delete d.color; else d.color = 'navy'; store.set('color', d.color || 'green'); barColor(); }
  else if (act === 'theme') { const d = document.documentElement.dataset; d.theme = d.theme === 'dark' ? 'light' : 'dark'; store.set('theme', d.theme); barColor(); }
});
document.addEventListener('change', e => { if (e.target.id === 'myt') { store.set('myteam', e.target.value); loadHero(); } if (e.target.id === 'plg' && e.target.value) location.hash = '#/play/predict/' + e.target.value; if (e.target.id === 'pick' && e.target.value) { state.day = e.target.value; state.live = false; render(true); } });
const barColor = () => { $('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(); };
barColor();
nav(); document.fonts?.ready.then(navInd); addEventListener("load", navInd);
import('./names.js?v=22').then(m => { AR = m.default; render(route.fresh); }, () => { /* تبقى الأسماء بالإنجليزية */ });
import('./tokens.js?v=22').then(m => { TOK = m.default; render(route.fresh); }, () => {});
// فهرس الأسماء الإنجليزية وصفحات ويكيبيديا إلى رقم اللاعب، لربط صفقات الانتقالات بصفحات اللاعبين
Promise.all([import('./ids.js?v=22'), import('./people.js?v=22')]).then(([a, b]) => { const link = {}; for (const [id, t] of Object.entries(b.default)) if (!t.startsWith('ar:')) link[t] = id; IDX = { name: a.default, link }; if (route.name === 'transfers') render(true); }, () => {});
if ('serviceWorker' in navigator && location.protocol === 'https:' && !/Goal10App/.test(navigator.userAgent)) navigator.serviceWorker.register('sw.js');
// نؤخر فتح الفريق لحظة قصيرة حتى يظهر أثر الضغط
main.addEventListener('click', e => {
  const a = e.target.closest('.teams a');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
  e.preventDefault();
  if (main.querySelector('.picked')) return;
  a.classList.add('picked');
  setTimeout(() => { a.classList.remove('picked'); if (a.isConnected) location.hash = a.getAttribute('href'); }, 200);
});
