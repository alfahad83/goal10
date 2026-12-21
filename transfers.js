// قسم الانتقالات: قوائم انتقالات ويكيبيديا الإنجليزية لكل دوري، تُقرأ وقت الفتح فتبقى محدثة.
// المصدر الرياضي (ESPN) توقف تسجيل انتقالاته عند 2025، لذلك لا نعتمد عليه هنا.
const WIKI = 'https://en.wikipedia.org/w/api.php?';
export const MARKETS = [
  ['ksa', 'السعودية', null],
  ['eng', 'إنجلترا', 'English'],
  ['esp', 'إسبانيا', 'Spanish'],
  ['ita', 'إيطاليا', 'Italian'],
  ['ger', 'ألمانيا', 'German'],
  ['fra', 'فرنسا', 'French'],
  ['ned', 'هولندا', 'Dutch'],
];

// النوافذ المرشحة، الأحدث أولًا: الشتوية تفتح في يناير، والصيفية في يونيو
export function windows(d = new Date()) {
  const y = d.getFullYear(), m = d.getMonth() + 1, w = a => `winter ${a}–${String(a + 1).slice(2)}`;
  if (m >= 12) return [[w(y), 'الانتقالات الشتوية ' + (y + 1)], [`summer ${y}`, 'الانتقالات الصيفية ' + y]];
  if (m <= 5) return [[w(y - 1), 'الانتقالات الشتوية ' + y], [`summer ${y - 1}`, 'الانتقالات الصيفية ' + (y - 1)]];
  return [[`summer ${y}`, 'الانتقالات الصيفية ' + y], [w(y - 1), 'الانتقالات الشتوية ' + y]];
}

// بداية النافذة ناقص خمسة أشهر، لأن بعض الصفقات تُعلن مبكرًا وبعض الصفحات تحمل بقايا الموسم السابق
const since = w => { const y = +/\d{4}/.exec(w)[0]; return new Date(y, w.startsWith('winter') ? 11 : 5, 1) - 150 * 864e5; };

/* ---------- قراءة جداول ويكي ---------- */
const MONTHS = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
function day(s) {
  s = s.trim();
  let m = /^(\d{1,2}) ([A-Za-z]+) (\d{4})/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()] != null) return new Date(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);
  m = /^([A-Za-z]+) (\d{1,2}),? (\d{4})/.exec(s);
  if (m && MONTHS[m[1].toLowerCase()] != null) return new Date(+m[3], MONTHS[m[1].toLowerCase()], +m[2]);
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
// يحوّل نص الخلية إلى نص عادي، ويحتفظ برمز الدولة ورابط الصفحة. القوالب تُحل من الداخل إلى الخارج
const FLAG = /\{\{\s*(?:#invoke:)?flag(?:g|icon|country)?\s*\|(?:\s*main\s*\|)?(?:\s*c[a-z]*\s*\|)?\s*([A-Z]{3})\b/;
const MN = Object.keys(MONTHS);
function tpl(b, ctx) {
  const p = b.split('|').map(x => x.trim()), n = p[0].toLowerCase(), pos = p.slice(1).filter(x => !/^[a-z]+\s*=/i.test(x)), kw = k => p.find(x => new RegExp('^' + k + '\\s*=', 'i').test(x))?.split('=')[1]?.trim();
  if (n === 'sortname') { if (!ctx.link && !/^(y|1|yes)$/i.test(kw('nolink') || '')) { const d = kw('dab'); ctx.link = pos[2] || `${pos[0]} ${pos[1]}${d ? ` (${d})` : ''}`; } return `${pos[0] || ''} ${pos[1] || ''}`; }
  if (n === 'sort') return pos[1] ?? pos[0] ?? '';
  if (n === 'dts') { const v = pos.filter(x => /^\d+$/.test(x)); return v.length >= 3 ? `${+v[2]} ${MN[+v[1] - 1]} ${v[0]}` : pos.join(' '); }
  if (/^(nowrap|small|nobr|nts|ntsh)$/.test(n)) return n.startsWith('nts') ? '' : pos[0] || '';
  return '';
}
function cell(raw) {
  let s = raw.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const ctx = { flag: FLAG.exec(s)?.[1], link: /\[\[([^\]|#]+)/.exec(s)?.[1]?.trim() };
  for (let i = 0; i < 6; i++) { const t = s.replace(/\{\{([^{}]*)\}\}/g, (_, b) => tpl(b, ctx)); if (t === s) break; s = t; }
  s = s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\S+ ([^\]]*)\]/g, '$1').replace(/<[^>]+>/g, '').replace(/'''?/g, '').replace(/&nbsp;/g, ' ');
  return { t: s.replace(/\s+/g, ' ').trim(), flag: ctx.flag, link: ctx.link };
}
// يقسم سطر الخلايا ويستخرج rowspan
function cellsOf(line) {
  return line.replace(/^\|/, '').split(/\s*\|\|\s*/).map(c => {
    const m = /^\s*((?:[a-z-]+\s*=\s*(?:"[^"]*"|[^\s|"]+)\s*)+)\|(?!\|)([\s\S]*)$/i.exec(c);
    const attrs = m ? m[1] : '', body = m ? m[2] : c;
    return { span: +(/rowspan\s*=\s*"?(\d+)/i.exec(attrs)?.[1] || 1), ...cell(body) };
  });
}
// يعيد قوالب {{...}} المتوازنة التي تبدأ بالاسم المعطى
function templates(wt, name) {
  const out = [], re = new RegExp('\\{\\{\\s*' + name, 'gi'); let m;
  while ((m = re.exec(wt))) {
    let i = m.index, depth = 0;
    for (; i < wt.length; i++) { if (wt.startsWith('{{', i)) { depth++; i++; } else if (wt.startsWith('}}', i)) { depth--; i++; if (!depth) break; } }
    out.push({ at: m.index, end: i + 1, body: wt.slice(m.index + 2, i - 1) });
    re.lastIndex = i;
  }
  return out;
}
// يقسم معاملات القالب عند | الخارجية فقط
function params(body) {
  const o = {}, parts = []; let d = 0, cur = '';
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '{{' || two === '[[') { d++; cur += two; i++; continue; }
    if (two === '}}' || two === ']]') { d--; cur += two; i++; continue; }
    if (body[i] === '|' && !d) { parts.push(cur); cur = ''; continue; }
    cur += body[i];
  }
  parts.push(cur);
  for (const p of parts.slice(1)) { const k = p.indexOf('='); if (k > 0) o[p.slice(0, k).trim().toLowerCase()] = p.slice(k + 1).trim(); }
  return o;
}
const SAUDI = /\b(al[- ]?(hilal|nassr|ittihad|ahli|qadsiah|qadisiyah|ettifaq|shabab|fateh|fayha|feiha|taawoun|taawon|khaleej|kholood|riyadh|hazem|hazm|okhdood|akhdoud|najma|wehda|raed|orobah|diriyah|faisaly|ula|zulfi|adalah|jandal|bukiryah|arabi|jabalain|batin)|neom|damac|abha)\b/i;
const kindOf = t => (t = t.replace(/,?\s*(previously|was|having been|after (a )?(spell|stint)) on loan[^,;]*/gi, ''), /loan return|returned? from loan|end of (the )?loan|back from loan/i.test(t) ? 'back' : /on loan|loaned/i.test(t) ? 'loan' : /free|released|end of contract|unattached|without (a )?club|contract (expired|terminated)|retire/i.test(t) ? 'free' : 'buy');
// الصيغة الثانية: قسم لكل نادٍ فيه قوالب fs player، والطرف الآخر في المعامل other ("from" أو "to")
function parseClubs(wt) {
  const refDate = {};
  for (const m of wt.matchAll(/<ref\s+name\s*=\s*"?([^">/]+?)"?\s*>([\s\S]*?)<\/ref>/g)) { const d = /\|\s*date\s*=\s*([^|}]+)/.exec(m[2]); if (d) refDate[m[1].trim()] = d[1].trim(); }
  const heads = [...wt.matchAll(/\n===\s*([^=\n]+?)\s*===\s*\n/g)].map(m => ({ at: m.index, club: cell(m[1]) }));
  const out = [], seen = new Set();
  for (const t of templates(wt, 'fs player')) {
    const h = heads.filter(x => x.at < t.at).pop(); if (!h) continue;
    const p = params(t.body), nm = cell(p.name || ''); if (!nm.t) continue;
    const other = p.other || '', lead = other.split(/\[\[|\{\{/)[0].toLowerCase(), dir = /\bto\b/.test(lead) ? 'out' : 'in';
    const first = other.split(/,|;| previously | after /i)[0], oc = cell(first.replace(/^[^[{]*/, '')), kind = kindOf(other);
    const after = wt.slice(t.end, t.end + 1500), ref = /^\s*<ref([^>]*?)(\/?)>([\s\S]*?)(<\/ref>|$)/.exec(after);
    let ds = ''; if (ref) { ds = ref[2] ? refDate[/name\s*=\s*"?([^">/]+?)"?\s*$/.exec(ref[1])?.[1]?.trim()] : /\|\s*date\s*=\s*([^|}]+)/.exec(ref[3])?.[1]; }
    const d = ds ? day(ds) : null;
    const otherName = oc.t || (kind === 'free' ? '' : first.replace(/^(on loan )?(from|to)\s*/i, '').trim());
    const x = { d, p: nm.t, link: nm.link, nat: p.nat, loan: kind === 'loan', fee: kind === 'back' ? 'end of loan' : kind === 'free' ? 'free' : (/[£€$]\s*[\d.,]+\s*(m|million|bn|k)?/i.exec(other)?.[0] || 'undisclosed') };
    if (dir === 'in') Object.assign(x, { from: otherName, fromC: oc.flag || (SAUDI.test(otherName) ? 'KSA' : undefined), to: h.club.t });
    else Object.assign(x, { from: h.club.t, to: otherName, toC: oc.flag || (SAUDI.test(otherName) ? 'KSA' : undefined) });
    const key = [x.p, ...[x.from, x.to].map(c => c.toLowerCase().replace(/[^a-z]/g, '').slice(0, 8)).sort()].join('|');
    if (seen.has(key)) continue; seen.add(key); out.push(x);
  }
  return out;
}
export function parseTransfers(wt) {
  if (/\{\{\s*fs player/i.test(wt)) return parseClubs(wt);
  const out = [];
  let section = '';
  const parts = wt.split(/(\n==+[^=\n]+==+\s*\n|\{\|[\s\S]*?\n\|\})/);
  for (const p of parts) {
    if (/^\n==/.test(p)) { section = p.replace(/=/g, '').trim().toLowerCase(); continue; }
    if (!p.startsWith('{|')) continue;
    const lines = p.split('\n');
    const head = [];
    for (const l of lines) if (l.startsWith('!')) head.push(...l.slice(1).split('!!').map(h => cell(h.replace(/^[^|]*\|(?!\|)/, (x) => /=/.test(x) ? '' : x)).t.toLowerCase()));
    const col = re => head.findIndex(h => re.test(h));
    const ci = { date: col(/date|start/), end: col(/end|until|return/), p: col(/player|name/), from: col(/from/), to: col(/\bto\b|moving to/), fee: col(/fee|type/) };
    if (ci.p < 0 || ci.from < 0 || ci.to < 0) continue;
    const loan = /loan/.test(section) || ci.end >= 0;
    const rows = p.split(/\n\|-[^\n]*/).slice(1), carry = [];
    for (const r of rows) {
      const cells = [];
      for (const l of r.split('\n')) if (l.startsWith('|') && !l.startsWith('|}') && !l.startsWith('|+')) cells.push(...cellsOf(l));
      if (!cells.length) continue;
      const row = []; let k = 0;
      for (let c = 0; c < head.length; c++) {
        if (carry[c]?.n > 0) { row[c] = carry[c].v; carry[c].n--; continue; }
        const v = cells[k++]; if (!v) break;
        row[c] = v; if (v.span > 1) carry[c] = { v, n: v.span - 1 };
      }
      const pl = row[ci.p], d = row[ci.date] && day(row[ci.date].t);
      if (!pl?.t || !d) continue;
      out.push({ d, p: pl.t, link: pl.link, nat: pl.flag, from: row[ci.from]?.t || '', fromC: row[ci.from]?.flag, to: row[ci.to]?.t || '', toC: row[ci.to]?.flag, fee: row[ci.fee]?.t || '', loan, end: ci.end >= 0 ? row[ci.end]?.t : '' });
    }
  }
  return out;
}

/* ---------- قيمة الصفقة ---------- */
const CUR = { '£': 'جنيه إسترليني', '€': 'يورو', '$': 'دولار' }, RATE = { '£': 1.17, '€': 1, '$': 0.92 };
export function fee(x) {
  const t = x.fee.toLowerCase();
  if (/end of loan|loan return|returned/.test(t)) return { k: 'back', s: 'عودة من إعارة' };
  if (x.loan || /\bloan\b/.test(t)) return { k: 'loan', s: 'إعارة' + (/option|obligation/.test(t) ? ' مع خيار الشراء' : '') };
  if (/free|released|^$/.test(t) && !/\d/.test(t)) return { k: 'free', s: t ? 'انتقال حر' : 'لم يُعلن' };
  if (/undisclosed|unknown|n\/a/.test(t)) return { k: 'buy', s: 'مبلغ غير معلن' };
  const m = /([£€$])\s*([\d.,]+)\s*(m|million|bn|k)?/i.exec(x.fee);
  if (m) {
    let v = parseFloat(/^\d+,\d{1,2}$/.test(m[2]) && m[3] ? m[2].replace(',', '.') : m[2].replace(/,/g, '')); const u = (m[3] || '').toLowerCase();
    if (u.startsWith('m')) v *= 1e6; else if (u === 'bn') v *= 1e9; else if (u === 'k') v *= 1e3;
    const n = v >= 1e6 ? `${+(v / 1e6).toFixed(1)} مليون` : v >= 1e3 ? `${Math.round(v / 1e3)} ألف` : String(v);
    return { k: 'buy', s: `${n} ${CUR[m[1]]}`, v: v * RATE[m[1]] };
  }
  return { k: 'buy', s: x.fee };
}

/* ---------- الصفحة ---------- */
const CC = { KSA: 'السعودية', ENG: 'إنجلترا', ESP: 'إسبانيا', ITA: 'إيطاليا', GER: 'ألمانيا', FRA: 'فرنسا', TUR: 'تركيا', NED: 'هولندا', POR: 'البرتغال', BEL: 'بلجيكا', SCO: 'اسكتلندا', WAL: 'ويلز', USA: 'أمريكا', CAN: 'كندا', MEX: 'المكسيك', QAT: 'قطر', UAE: 'الإمارات', EGY: 'مصر', MAR: 'المغرب', TUN: 'تونس', ALG: 'الجزائر', BRA: 'البرازيل', ARG: 'الأرجنتين', URU: 'الأوروغواي', COL: 'كولومبيا', GRE: 'اليونان', AUT: 'النمسا', SUI: 'سويسرا', DEN: 'الدنمارك', NOR: 'النرويج', SWE: 'السويد', RUS: 'روسيا', UKR: 'أوكرانيا', CRO: 'كرواتيا', SRB: 'صربيا', CZE: 'التشيك', POL: 'بولندا', CYP: 'قبرص', ISR: 'إسرائيل', JPN: 'اليابان', KOR: 'كوريا', CHN: 'الصين', AUS: 'أستراليا', IRL: 'أيرلندا', IRE: 'أيرلندا', ROU: 'رومانيا', BUL: 'بلغاريا', HUN: 'المجر', SVK: 'سلوفاكيا', SVN: 'سلوفينيا', NIR: 'أيرلندا الشمالية', KUW: 'الكويت', BHR: 'البحرين', OMA: 'عُمان', IRQ: 'العراق', JOR: 'الأردن', LBY: 'ليبيا', RSA: 'جنوب أفريقيا', CHI: 'تشيلي', PAR: 'باراغواي', ECU: 'الإكوادور', PER: 'بيرو', AZE: 'أذربيجان', KAZ: 'كازاخستان', FIN: 'فنلندا', ISL: 'آيسلندا', ISR2: '' };
export function makeTransfers(h) {
  const { esc, ic, card, empty, oops, skel, paint, guard, fresh, arTeam, arPlayer, findPlayer, crest, tid, photos } = h;
  const norm = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const lists = new Map();
  async function load(code) {
    if (lists.has(code)) return lists.get(code);
    const p = (async () => {
      const nat = MARKETS.find(m => m[0] === code)[2];
      for (const [w, label] of windows()) {
        const r = await fetch(WIKI + new URLSearchParams({ action: 'parse', format: 'json', formatversion: '2', redirects: '1', origin: '*', prop: 'wikitext', page: `List of ${nat} football transfers ${w}` }));
        if (!r.ok) throw new Error(r.status);
        const j = await r.json();
        if (j.parse?.wikitext) { const from = since(w), soon = Date.now() + 864e5, a = parseTransfers(j.parse.wikitext).map(x => x.d > soon ? { ...x, d: null } : x).filter(x => !x.d || x.d >= from); if (a.length) return { label, list: a }; }
      }
      return { label: windows()[0][1], list: [] };
    })();
    lists.set(code, p); p.catch(() => lists.delete(code));
    return p;
  }
  // السعودية بلا قائمة خاصة، فنجمع الصفقات التي طرفها نادٍ سعودي من القوائم الأوروبية
  async function loadKsa() {
    const all = await Promise.allSettled(MARKETS.filter(m => m[2]).map(m => load(m[0])));
    const ok = all.filter(x => x.status === 'fulfilled').map(x => x.value);
    if (!ok.length) throw new Error('none');
    const seen = new Set(), list = [];
    for (const o of ok) for (const x of o.list) if ((x.fromC === 'KSA' || x.toC === 'KSA') && !seen.has(x.p + x.d)) { seen.add(x.p + x.d); list.push(x); }
    return { label: ok[0].label, list, partial: ok.length < all.length };
  }
  // النادي: شعار واسم عربي ودولة الدوري
  const clubOf = n => { const id = tid(n), ar = arTeam(n); return { id, en: ar || n || '', logo: id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png` : '' }; };
  const club = (n, c, dir) => { const t = clubOf(n); return `<div class="tcl ${dir}">${n ? crest(t, 34) : `<span class="crest nc" style="--s:34px">${ic('shirt')}</span>`}<span class="tcn"><b><bdi>${esc(t.en || 'بلا نادٍ')}</bdi></b>${c && CC[c] ? `<small>${esc(CC[c])}</small>` : ''}</span></div>`; };
  const KIND = { buy: ['coin', 'انتقال نهائي'], loan: ['loan', 'إعارة'], free: ['free', 'انتقال حر'], back: ['back', 'عودة من إعارة'] };
  const badge = x => { const k = KIND[x.f.k] || KIND.buy; return `<span class="tf ${x.f.k}">${ic(k[0])}<span><b>${esc(x.f.s)}</b>${x.f.s !== k[1] ? `<small>${k[1]}</small>` : ''}</span></span>`; };
  const money = e => { const v = e / 1e6; return v >= 1000 ? `${(v / 1000).toFixed(2).replace(/\.?0+$/, '')} مليار يورو` : `${Math.round(v)} مليون يورو`; };
  const DF = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });
  const f = { q: '', t: '', s: 'new', n: 40 };
  let ph = {};
  return async function vTransfers([code = 'ksa']) {
    if (!MARKETS.some(m => m[0] === code)) code = 'ksa';
    const ok = guard();
    const bar = `<nav class="lgbar" aria-label="الدوري">${MARKETS.map(([k, n]) => `<a href="#/transfers/${k}" ${k === code ? 'aria-current="page"' : ''}><span>${n}</span></a>`).join('')}</nav>`;
    const shell = b => paint(`<header class="ph plain trh"><div><h1>${ic('swap')}الانتقالات</h1><p>من أين جاء كل لاعب وإلى أين ذهب، في فترة الانتقالات الحالية أو الأخيرة</p></div></header>${bar}${b}`);
    if (fresh()) shell(skel(10));
    let data;
    try { data = await (code === 'ksa' ? loadKsa() : load(code)); } catch (e) { console.warn(e); if (ok() && fresh()) shell(oops()); return; }
    if (!ok() || !fresh()) return;
    for (const k in f) if (k !== 's') f[k] = k === 'n' ? 40 : '';
    const rows = data.list.map(x => ({ ...x, f: fee(x), id: findPlayer(x) }));
    for (const x of rows) x.k = norm(`${(arPlayer(x.id, x.p) || '')} ${x.p} ${x.from} ${x.to} ${arTeam(x.from) || ''} ${arTeam(x.to) || ''}`);
    // ملخص الفترة: عدد الصفقات وقيمتها المعلنة وأغلاها
    const paid = rows.filter(x => x.f.v), total = paid.reduce((s, x) => s + x.f.v, 0), cnt = k => rows.filter(x => x.f.k === k).length;
    const top = [...paid].sort((a, b) => b.f.v - a.f.v).slice(0, 5);
    const pname = x => arPlayer(x.id, x.p) || x.p;
    const av = (x, s) => `<span class="tav" style="--s:${s}px">${ph[x.id] ? `<img src="${esc(ph[x.id])}" alt="" loading="lazy" onerror="this.remove()">` : ''}<b aria-hidden="true">${esc(pname(x).replace(/^ال/, '')[0] || '؟')}</b></span>`;
    const kpis = `<div class="tkp"><div>${ic('swap')}<b>${rows.length}</b><span>صفقة</span></div><div>${ic('coin')}<b>${paid.length ? money(total) : '-'}</b><span>قيمة الصفقات المعلنة</span></div><div>${ic('loan')}<b>${cnt('loan')}</b><span>إعارة</span></div><div>${ic('free')}<b>${cnt('free')}</b><span>انتقال حر</span></div></div>`;
    const topCards = () => top.length ? `<section class="card ttop"><header class="gh">${ic('coin')}<div><h2>أغلى الصفقات</h2><p>بحسب المبالغ المعلنة، محوّلة تقريبًا إلى اليورو للمقارنة</p></div></header><ol>${top.map((x, i) => { const T = clubOf(x.to), F = clubOf(x.from), inner = `<span class="rk">${i + 1}</span>${av(x, 56)}<b><bdi>${esc(pname(x))}</bdi></b><span class="tw">${crest(F, 22)}${ic('arrow', 'ar')}${crest(T, 22)}</span><small><bdi>${esc(T.en)}</bdi></small><strong>${esc(x.f.s)}</strong>`; return `<li>${x.id ? `<a href="#/player/${esc(x.id)}">${inner}</a>` : `<div>${inner}</div>`}</li>`; }).join('')}</ol></section>` : '';
    const chips = [['', 'الكل'], ['buy', 'نهائية'], ['loan', 'إعارات'], ['free', 'حرة'], ...(code === 'ksa' ? [['in', 'قادمون إلى السعودية'], ['out', 'راحلون عن السعودية']] : [])];
    const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
    shell(`${kpis}<div id="ttop"></div><div class="tfl pls"><label class="sel ps">${ic('search')}<input id="tq" type="search" placeholder="ابحث باسم اللاعب أو النادي" aria-label="اسم اللاعب أو النادي" autocomplete="off"></label><div class="chips" role="group" aria-label="نوع الصفقة">${chips.map(([v, t]) => `<button type="button" class="chip" data-tt="${v}" aria-pressed="${v === ''}">${t}</button>`).join('')}</div><label class="sel"><span>الترتيب</span><select id="ts">${opt('new', 'الأحدث')}${opt('big', 'الأعلى قيمة')}</select></label></div>
      <p class="hint" id="tc" role="status"></p><section class="card trc"><div class="trhd" aria-hidden="true"><span>اللاعب</span><span>من</span><span></span><span>إلى</span><span>الصفقة</span></div><ol class="trl" id="tl"></ol><button class="foot more2" id="tm" hidden>عرض المزيد</button></section>
      <p class="hint">${code === 'ksa' ? 'صفقات الأندية السعودية مع أندية إنجلترا وإسبانيا وإيطاليا وألمانيا وفرنسا وهولندا. ' : ''}المصدر: قوائم الانتقالات في ويكيبيديا، وقد تتأخر بعض الصفقات أيامًا. المبالغ كما نُشرت بعملتها.</p>`);
    const draw = () => {
      if (!ok() || !document.getElementById('tl')) return;
      document.getElementById('ttop').innerHTML = f.q || f.t ? '' : topCards();
      const w = norm(f.q).split(/\s+/).filter(Boolean);
      const list = rows.filter(x => (!f.t || (f.t === 'in' ? x.toC === 'KSA' : f.t === 'out' ? x.fromC === 'KSA' : x.f.k === f.t)) && w.every(y => x.k.includes(y)));
      list.sort(f.s === 'big' ? (a, b) => (b.f.v || 0) - (a.f.v || 0) || b.d - a.d : (a, b) => b.d - a.d);
      document.getElementById('tc').textContent = `${data.label}: ${list.length} صفقة${data.partial ? '. تعذّر تحميل بعض القوائم، أعد فتح الصفحة لاحقًا.' : ''}`;
      let day = '';
      document.getElementById('tl').innerHTML = list.slice(0, f.n).map(x => {
        const ar = arPlayer(x.id, x.p), d = x.d ? DF.format(x.d) : 'تاريخ غير معلن', head = f.s === 'new' && d !== day ? `<li class="tdh"><time>${d}</time></li>` : ''; day = d;
        const name = `${av(x, 44)}<span class="tpn"><b><bdi>${esc(ar || x.p)}</bdi></b>${ar ? `<small class="en"><bdi>${esc(x.p)}</bdi></small>` : ''}${f.s !== 'new' && x.d ? `<small>${d}</small>` : ''}</span>`;
        return `${head}<li class="tr2 ${x.f.k}">${x.id ? `<a class="tp" href="#/player/${esc(x.id)}">${name}</a>` : `<div class="tp">${name}</div>`}${club(x.from, x.fromC, 'fr')}<span class="tar">${ic('arrow')}</span>${club(x.to, x.toC, 'to')}${badge(x)}</li>`;
      }).join('') || `<li class="nil">${data.list.length ? 'لا توجد صفقة بهذه الشروط.' : 'لم تُسجل صفقات بعد في هذه الفترة.'}</li>`;
      document.getElementById('tm').hidden = list.length <= f.n;
      // صور اللاعبين المعروضين، دفعة واحدة ثم إعادة الرسم
      const need = [...new Set([...list.slice(0, f.n), ...top].map(x => x.id).filter(i => i && !(i in ph)))];
      if (need.length) { for (const i of need) ph[i] = ''; photos(need).then(p => { Object.assign(ph, p); if (Object.keys(p).length) draw(); }).catch(() => {}); }
    };
    document.getElementById('tq').addEventListener('input', e => { f.q = e.target.value; f.n = 40; draw(); });
    document.getElementById('ts').addEventListener('change', e => { f.s = e.target.value; f.n = 40; draw(); });
    for (const b of document.querySelectorAll('[data-tt]')) b.addEventListener('click', () => { f.t = b.dataset.tt; f.n = 40; for (const c of document.querySelectorAll('[data-tt]')) c.setAttribute('aria-pressed', c === b); draw(); });
    document.getElementById('ts').value = f.s;
    document.getElementById('tm').addEventListener('click', () => { f.n += 40; draw(); });
    draw();
  };
}
