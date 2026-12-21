// صفحة اللاعب: البيانات والإحصائيات والمباريات من ESPN، والصورة والمسيرة والألقاب من ويكيبيديا وويكيميديا كومنز.
import { COMPS, NATIONS, arTeam } from './info.js?v=21';
const WEB = 'https://site.web.api.espn.com/apis/common/v3/sports/soccer/', CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/';

/* ---------- جلب ---------- */
const mem = new Map();
// 4xx تعني أن المصدر لا يملك هذه البيانات فنرجع null، أما انقطاع الشبكة فيرمي خطأ
function pull(url, ttl = 36e5) {
  const h = mem.get(url); if (h && Date.now() - h.t < ttl) return h.p;
  const go = async n => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (r.status === 400 || r.status === 404) return null;
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } catch (e) { if (n) throw e; await new Promise(r => setTimeout(r, 700)); return go(1); }
  };
  const e = { t: Date.now(), p: go(0) }; e.p.catch(() => mem.delete(url)); mem.set(url, e); return e.p;
}
async function pool(list, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k]).catch(() => null); } })); return out; }

/* ---------- ويكيبيديا ---------- */
const api = (lang, p) => `https://${lang}.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1', ...p });
async function wikiPage(id, a) {
  const { default: IDX } = await import('./people.js?v=21').catch(() => ({ default: {} }));
  const known = IDX[id], lang = known?.startsWith('ar:') ? 'ar' : 'en';
  const q = titles => pull(api(lang, { prop: 'revisions|pageimages', rvprop: 'content', rvslots: 'main', piprop: 'thumbnail|name', pithumbsize: '500', pilicense: 'free', titles }));
  const open = p => { const t = p?.revisions?.[0]?.slots?.main?.content; return t ? { lang, title: p.title, text: t, thumb: p.thumbnail?.source, file: p.pageimage } : null; };
  if (known) return open((await q(known.replace(/^ar:/, '')))?.query?.pages?.[0]);
  // لاعب غير مفهرس: نجرب اسمه ونقبل الصفحة فقط إذا طابق تاريخ الميلاد
  const d = dob(a); if (!d || !a.displayName) return null;
  for (const t of [a.displayName, a.displayName + ' (footballer)', `${a.displayName} (footballer, born ${d.y})`]) {
    const w = open((await q(t))?.query?.pages?.[0]), m = w && /\{\{\s*birth[ -]date[^}]*?\|\s*(\d{4})\s*\|\s*(\d+)\s*\|\s*(\d+)/i.exec(w.text);
    if (m && +m[1] === d.y && +m[2] === d.m && +m[3] === d.d) return w;
  }
  return null;
}
const dob = a => { const m = /^(\d+)\/(\d+)\/(\d{4})$/.exec(a.displayDOB || ''); return m && { d: +m[1], m: +m[2], y: +m[3] }; };
const shortAr = t => t.replace(/\s*\([^)]*\)/g, '').replace(/^نادي (?=ال|\S{4})/, '').replace(/^منتخب (.+?) (?:الوطني )?لكرة القدم/, '$1').replace(/ لكرة القدم$/, '').trim();
async function arabic(titles) {
  const out = new Map(), list = [...new Set(titles.filter(Boolean))], ch = []; for (let i = 0; i < list.length; i += 50) ch.push(list.slice(i, i + 50));
  await pool(ch, 3, async c => {
    const q = (await pull(api('en', { prop: 'langlinks', lllang: 'ar', lllimit: '500', titles: c.join('|') })))?.query; if (!q) return;
    const to = {}; for (const x of [...q.normalized || [], ...q.redirects || []]) to[x.from] = x.to;
    const ar = Object.fromEntries((q.pages || []).map(p => [p.title, p.langlinks?.[0]?.title]));
    for (const t of c) { let k = t; for (let i = 0; i < 4 && to[k]; i++) k = to[k]; if (ar[k]) out.set(t, shortAr(ar[k])); }
  });
  return out;
}
const noRefs = t => t.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[\s\S]*?<\/ref>/gi, '');
const keepText = /^(nowrap|nobr|small|lang|abbr|nobold|no wrap|sortname)$/i, keepList = /^(hlist|ubl|unbulleted list|plainlist|flatlist|cslist)$/i;
function untpl(t) {
  for (let i = 0; i < 8 && t.includes('{{'); i++) t = t.replace(/\{\{([^{}]*)\}\}/g, (_, b) => {
    const p = b.replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '[[$1\u0001$2]]').split('|').map(x => x.trim()), n = p[0], back = s => s.replace(/\u0001/g, '|');
    const v = p.slice(1).filter(x => !/^\w+\s*=/.test(x));
    return keepList.test(n) ? back(v.join(', ')) : keepText.test(n) ? back((/^lang$/i.test(n) ? v[1] : v[0]) || '') : '';
  });
  return t;
}
const text = t => t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:\S+ ([^\]]*)\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const link = t => /\[\[([^\]|#]+)/.exec(t)?.[1].trim();
function infobox(raw) {
  const t = untpl(noRefs(raw).replace(/\{\{\s*(?:Infobox|صندوق|معلومات)/gi, '[Infobox')), P = {};
  const re = /\|\s*(youth_?years|youth_?clubs|years|clubs|caps|goals|national_?years|national_?team|national_?caps|national_?goals)(\d+)\s*=((?:\[\[[^\]]*\]\]|[^|\[\n])*)/gi;
  const end = t.search(/\n==/); let m; while ((m = re.exec(t.slice(0, end < 0 ? undefined : end)))) (P[m[1].toLowerCase().replace(/_/g, '')] ??= {})[+m[2]] ??= m[3].trim();
  const rows = (y, c, a, g) => Object.keys(P[c] || {}).map(Number).sort((x, z) => x - z).map(n => ({ years: text(P[y]?.[n] || ''), name: text(P[c][n]).replace(/^→\s*/, '').replace(/\((?:on )?loan\)|\(O\.P\.\)/gi, '').trim(), link: link(P[c][n]), loan: /→|loan/i.test(P[c][n]), apps: num(P[a]?.[n]), goals: num(P[g]?.[n]) })).filter(r => r.name);
  return { clubs: rows('years', 'clubs', 'caps', 'goals'), nat: rows('nationalyears', 'nationalteam', 'nationalcaps', 'nationalgoals'), youth: rows('youthyears', 'youthclubs'), birth: link(/\|\s*birth_place\s*=([^\n]*)/i.exec(t)?.[1] || '') };
}
const num = v => /\d+/.exec(text(v || ''))?.[0] ?? null;
const YEARS = /\b(?:19|20)\d\d(?:\s?[–\-\/]\s?\d{2,4})?\b/g;
function honours(raw) {
  const t = noRefs(raw), s = t.search(/\n==\s*(?:Career )?(?:Honou?rs|Achievements|Titles)[^=\n]*==[^=]/i); if (s < 0) return [];
  let body = t.slice(s + 1).replace(/^==.*?==/, ''); const e = body.search(/\n==[^=]/); if (e > 0) body = body.slice(0, e);
  const gs = []; let g = null;
  for (const ln of untpl(body).split('\n')) {
    const l = ln.trim(), h = /^(?:;\s*(.+)|'''(.+?)'''.*|={3,}\s*(.+?)\s*={3,})$/.exec(l);
    if (h) { const x = h[1] || h[2] || h[3]; g = { name: text(x).replace(/:$/, ''), link: link(x), items: [] }; gs.push(g); continue; }
    if (!/^\*/.test(l)) continue; if (!g) gs.push(g = { name: '', items: [] });
    const b = l.replace(/^\*+\s*/, ''), flat = b.replace(/\[\[[^\]]*\]\]/g, x => x.replace(/:/g, '\u0002')), i = flat.indexOf(':');
    const nm = (i < 0 ? b : b.slice(0, i)), rest = i < 0 ? '' : text(b.slice(i + 1)), k = /runners?[- ]up|finalist/i.test(nm) ? 'وصيف' : /third|bronze/i.test(nm) ? 'المركز الثالث' : /fourth/i.test(nm) ? 'المركز الرابع' : '';
    const parts = rest.split(/;|(?=runners?[- ]up|third[- ]place|fourth[- ]place|bronze)/i), win = [], other = [];
    for (const p of parts) { const y = (p.match(YEARS) || []).map(v => v.replace(/\s/g, '').replace('–', '-')), o = /runners?[- ]up/i.test(p) ? 'وصيف' : /third|bronze/i.test(p) ? 'المركز الثالث' : /fourth/i.test(p) ? 'المركز الرابع' : k; if (y.length) (o ? other : win).push(o ? [o, y] : y); }
    const name = text(nm).replace(/\s*(runners?[- ]up|third[- ]place|fourth[- ]place|bronze medal).*$/i, '').trim(); let w = win.flat();
    if (i < 0) w = (name.match(YEARS) || []).map(v => v.replace('–', '-'));
    if (name && (w.length || other.length || i < 0)) g.items.push({ name, link: link(nm), full: text(/\[\[[^\]]*\]\]/.exec(nm)?.[0] || '') === name, rest: text(nm.replace(/\[\[[^\]]*\]\]/, '')).replace(/^[:\s]+/, ''), win: w, other, one: i < 0 });
  }
  return gs.filter(x => x.items.length && !/^(records?|orders?|decorations?|state|other|performances?|notes?)\b/i.test(x.name));
}

/* ---------- الإحصائيات ---------- */
const NAT = /^(fifa\.(friendly|world|olympics|confed|wcq|concacaf)|uefa\.(nations|euro(?!pa))|caf\.(nations|championship)|afc\.(asian|cupq)|aff\.|conmebol\.(america|sudamericano)|concacaf\.(gold|nations)|global\.toulon)/;
const CAL = /^(fifa\.(?!worldq)|conmebol|bra|arg|usa|nor|swe|jpn|chn|col|chi|uru|ecu|per|par|uefa\.(euro|euro_u21|euro\.u19)$|caf\.(nations|championship)$|afc\.asian|concacaf\.(gold|leagues)|global|friendly|club\.)/;
const FRIENDLY = /friendly|champs_cup|joan_gamper|emirates_cup|asia_trophy|world_football|world_challenge/;
const NEUTRAL = /^(fifa\.(world(?!q)|cwc|olympics|intercontinental)|uefa\.(euro|euro_u21|euro\.u19)$|afc\.asian\.cup$|caf\.nations$|conmebol\.america|concacaf\.gold|.*super_cup|eng\.charity)/;
const span = y => `${y}-${+y + 1}`, when = (lg, y) => CAL.test(lg) ? String(y) : span(y);
const seasonOf = r => /seasons\/(\d+)/.exec(r)?.[1], lgOf = r => /leagues\/([^/?]+)/.exec(r)?.[1], teamOf = r => /teams\/(\d+)/.exec(r || '')?.[1];
async function statLog(id) {
  const j = await pull(`${CORE}athletes/${id}/statisticslog`, 6e5), out = [];
  for (const e of j?.entries || []) {
    const per = e.statistics.filter(s => s.type === 'team'), use = per.length ? per : e.statistics.filter(s => s.type === 'total');
    for (const s of use) out.push({ year: +seasonOf(e.season.$ref), lg: lgOf(e.season.$ref), team: teamOf(s.team?.$ref), ref: s.statistics.$ref.replace(/^http:/, 'https:') });
  }
  return out;
}
async function fill(rows) {
  const r = await pool(rows, 12, x => pull(x.ref, 3e5));
  return rows.map((x, i) => ({ ...x, s: Object.fromEntries((r[i]?.splits?.categories || []).flatMap(c => c.stats.map(v => [v.name, v.value || 0]))) })).filter(x => x.s.appearances);
}
const sum = rows => { const o = {}; for (const r of rows) for (const k in r.s) o[k] = (o[k] || 0) + r.s[k]; return o; };
const GROUPS = [
  ['المشاركة', [['appearances', 'مباريات'], ['starts', 'أساسيًا'], ['subIns', 'بديلًا'], ['subOuts', 'استُبدل'], ['minutes', 'دقائق اللعب']]],
  ['الهجوم', [['totalGoals', 'أهداف'], ['goalAssists', 'تمريرات حاسمة'], ['totalShots', 'تسديدات'], ['shotsOnTarget', 'على المرمى'], ['shotsOffTarget', 'خارج المرمى'], ['shotsOnPost', 'في القائم'], ['headedGoals', 'أهداف بالرأس'], ['leftFootedShots', 'تسديدات باليسرى'], ['rightFootedShots', 'تسديدات باليمنى'], ['freeKickGoals', 'أهداف من ركلات حرة'], ['penaltyKickGoals', 'أهداف من ركلات جزاء'], ['penaltyKicksMissed', 'ركلات جزاء ضائعة'], ['bigChanceCreated', 'فرص محققة صنعها'], ['bigChanceMissed', 'فرص محققة أضاعها'], ['touchesInOppBox', 'لمسات في منطقة الخصم'], ['offsides', 'تسلل']]],
  ['التمرير', [['totalPasses', 'تمريرات'], ['accuratePasses', 'تمريرات صحيحة'], ['totalCrosses', 'عرضيات'], ['accurateCrosses', 'عرضيات صحيحة'], ['totalLongBalls', 'كرات طويلة'], ['accurateLongBalls', 'كرات طويلة صحيحة'], ['totalThroughBalls', 'كرات بينية'], ['shotAssists', 'تمريرات أدت إلى تسديد']]],
  ['الدفاع', [['totalTackles', 'تدخلات'], ['effectiveTackles', 'تدخلات ناجحة'], ['interceptions', 'اعتراضات'], ['totalClearance', 'إبعاد الكرة'], ['blockedShots', 'تسديدات صدّها'], ['recoveries', 'استرجاع الكرة'], ['duelsWon', 'صراعات فاز بها'], ['ownGoals', 'أهداف عكسية']]],
  ['الانضباط', [['foulsCommitted', 'أخطاء ارتكبها'], ['foulsSuffered', 'أخطاء نالها'], ['yellowCards', 'بطاقات صفراء'], ['redCards', 'بطاقات حمراء']]],
];
const KEEPER = ['حراسة المرمى', [['saves', 'تصديات'], ['goalsConceded', 'أهداف استقبلها'], ['cleanSheet', 'شباك نظيفة'], ['shotsFaced', 'تسديدات واجهها'], ['penaltyKicksFaced', 'ركلات جزاء واجهها'], ['penaltyKicksSaved', 'ركلات جزاء صدّها'], ['punches', 'إبعاد بالقبضة'], ['crossesCaught', 'عرضيات التقطها']]];
const ROLE = { G: 'حارس مرمى', D: 'مدافع', M: 'لاعب وسط', F: 'مهاجم' };
const KINDS = { Fee: 'انتقال بمقابل مادي', Loan: 'إعارة', Free: 'انتقال حر', 'End of Loan': 'نهاية إعارة' };

/* ---------- العرض ---------- */
export function makePlayer(h) {
  const { esc, ic, crest, card, empty, oops, skel, tabs, paint, arName, tname, TEAM_AR, TEAM_LEAGUE, LG, lgLogo, img } = h;
  const n0 = v => Math.round(v || 0).toLocaleString('en-US');
  const comp = lg => COMPS[lg] || LG[lg]?.name || lg;
  const compCell = lg => `${LG[lg] ? lgLogo(lg, 22) : `<span class="lgl" style="--s:22px">${ic('cup')}</span>`}<span>${LG[lg] ? `<a href="#/league/${lg}">${esc(comp(lg))}</a>` : esc(comp(lg))}</span>`;
  const club = t => ({ ...t, logo: t.logo || (t.id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${t.id}.png` : '') });
  const label = (id, map) => tname({ id, en: map[id] || '' });
  const bidi = s => `<bdi dir="ltr">${esc(s)}</bdi>`;
  const strip = (s, keeper) => `<dl class="kpi">${[['appearances', 'المباريات'], ...(keeper ? [['saves', 'التصديات'], ['goalsConceded', 'أهداف عليه'], ['cleanSheet', 'شباك نظيفة']] : [['totalGoals', 'الأهداف'], ['goalAssists', 'الصناعة']]), ['minutes', 'الدقائق']].map(([k, n]) => `<div><dt>${n}</dt><dd>${n0(s[k])}</dd></div>`).join('')}</dl>`;
  const compTable = (rows, map, keeper, year) => `<table class="tb pt"><thead><tr><th scope="col">${year ? 'الموسم والبطولة' : 'البطولة'}</th><th scope="col">لعب</th><th scope="col">${keeper ? 'تصديات' : 'أهداف'}</th><th scope="col">${keeper ? 'عليه' : 'صناعة'}</th><th scope="col" class="y">دقائق</th><th scope="col" class="y"><i class="yc"></i><span class="vh">صفراء</span></th><th scope="col" class="y"><i class="rc"></i><span class="vh">حمراء</span></th></tr></thead><tbody>${rows.map(r => `<tr><th scope="row"><div class="cm">${compCell(r.lg)}</div><small>${[bidi(when(r.lg, r.year)), r.team && esc(label(r.team, map))].filter(Boolean).join('، ')}</small></th><td>${n0(r.s.appearances)}</td><td><b>${n0(keeper ? r.s.saves : r.s.totalGoals)}</b></td><td>${n0(keeper ? r.s.goalsConceded : r.s.goalAssists)}</td><td class="y">${n0(r.s.minutes)}</td><td class="y">${n0(r.s.yellowCards)}</td><td class="y">${n0(r.s.redCards)}</td></tr>`).join('')}</tbody></table>`;
  const detail = (s, keeper) => {
    const g = (keeper ? [GROUPS[0], KEEPER, ...GROUPS.slice(1)] : GROUPS).map(([n, l]) => [n, l.filter(([k]) => s[k] > 0).map(([k, t]) => [t, n0(s[k])])]);
    if (s.totalPasses > 0) g.find(x => x[0] === 'التمرير')[1].push(['دقة التمرير', Math.round(s.accuratePasses / s.totalPasses * 100) + '%']);
    if (s.totalGoals > 0) g.find(x => x[0] === 'الهجوم')[1].push(['معدل الأهداف في المباراة', (s.totalGoals / s.appearances).toFixed(2)], ...(s.minutes ? [['دقيقة لكل هدف', n0(s.minutes / s.totalGoals)]] : []));
    return `<div class="grid2">${g.filter(x => x[1].length).map(([n, l]) => card(n, `<dl class="kv">${l.map(([t, v]) => `<div><dt>${t}</dt><dd>${bidi(v)}</dd></div>`).join('')}</dl>`)).join('')}</div><p class="hint">تظهر الأرقام التي يسجلها المصدر فقط، وتختلف تفاصيلها من بطولة لأخرى.</p>`;
  };
  const RES = { W: ['w', 'ف', 'فوز'], D: ['d', 'ت', 'تعادل'], L: ['l', 'خ', 'خسارة'] };
  const DF = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });
  // سجل المباريات: جدول الفريق للنتيجة، وسجل اللاعب لمعرفة المباريات التي شارك فيها فعلًا وأرقامه فيها
  async function games(id, lg, year, teams, n = 99) {
    const [log, ...sch] = await Promise.all([pull(`${CORE}leagues/${lg}/seasons/${year}/athletes/${id}/eventlog?limit=100`, 3e5), ...teams.map(t => pull(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lg}/teams/${t}/schedule?season=${year}`, 3e5).catch(() => null))]);
    const mine = new Map((log?.events?.items || []).filter(x => x.played).map(x => [/events\/(\d+)/.exec(x.event.$ref)[1], x]));
    const ev = new Map(sch.flatMap(x => x?.events || []).filter(x => mine.has(x.id)).map(x => [x.id, x])), list = [...ev.values()].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, n);
    const st = await pool(list, 12, x => pull(mine.get(x.id).statistics?.$ref.replace(/^http:/, 'https:'), 36e5));
    return list.map((e, i) => {
      const s = Object.fromEntries((st[i]?.splits?.categories || []).flatMap(c => c.stats.map(v => [v.name, v.value || 0]))), cs = e.competitions[0].competitors, me = cs.find(c => c.team.id === mine.get(e.id).teamId), ot = cs.find(c => c !== me); if (!me || !ot) return '';
      const a = me.score?.displayValue, b = ot.score?.displayValue, r = RES[me.winner ? 'W' : ot.winner ? 'L' : 'D'], o = club({ id: ot.team.id, en: ot.team.displayName, logo: ot.team.logos?.[0]?.href }), tag = LG[lg] ? 'a' : 'div';
      const bits = [s.totalGoals && `${ic('ball', 'goal')}${s.totalGoals}`, s.goalAssists && `${ic('boot')}${s.goalAssists}`, s.yellowCards && '<i class="yc"></i>', s.redCards && '<i class="rc"></i>'].filter(Boolean);
      return `<${tag} class="gm" ${LG[lg] ? `href="#/match/${lg}/${esc(e.id)}"` : ''}>${crest(o, 30)}<span class="go"><b>${esc(tname(o))}</b><small>${DF.format(new Date(e.date))}${NEUTRAL.test(lg) || e.competitions[0].neutralSite ? '' : me.homeAway === 'home' ? '، على أرضه' : '، خارج أرضه'}${s.minutes ? `، ${s.minutes} د` : ''}</small></span><span class="gb">${bits.map(x => `<span>${x}</span>`).join('')}</span><span class="gs">${a ?? '-'} - ${b ?? '-'}</span><i class="rs ${r[0]}" title="${r[2]}">${r[1]}</i></${tag}>`;
    }).join('');
  }
  // قائمة الألقاب من ويكيبيديا، تستخدمها صفحة اللاعب وصفحة اللاعب المعتزل
  async function honoursHtml(w, gs, map) {
    const m = await arabic(gs.flatMap(g => [g.link || g.name, ...g.items.map(i => i.link || i.name)]));
          const en = Object.fromEntries(Object.entries(map).map(([i, n]) => [n, i])), solo = g => /individual|personal|award/i.test(g.name);
          const gn = g => solo(g) ? 'الجوائز الفردية' : TEAM_AR[en[g.name]] || arTeam(g.name) || m.get(g.link || g.name) || g.name || 'الألقاب';
          const chips = y => `<span class="ys">${y.map(v => `<bdi dir="ltr">${esc(v)}</bdi>`).join('')}</span>`;
          const AW = [[/top (goal)?-?scorer|golden boot|golden shoe/i, 'هداف'], [/top assist/i, 'أفضل صانع أهداف'], [/young player of the (season|year)/i, 'أفضل لاعب شاب'], [/player of the month/i, 'لاعب الشهر'], [/player of the (season|year)|best player|most valuable|MVP/i, 'أفضل لاعب'], [/player of the (tournament|final|match)|man of the match/i, 'أفضل لاعب'], [/(team|squad|XI|eleven) of the/i, 'التشكيلة المثالية'], [/goal of the/i, 'أجمل هدف'], [/goalkeeper|golden glove/i, 'أفضل حارس']];
          const an = i => {
            const t = m.get(i.link || i.name), page = i.link && (i.link === i.name || AW.some(([x]) => x.test(i.link))); if (!t) return '';
            if (!solo.g) return i.full || !i.link ? t : '';
            const k = AW.find(([x]) => x.test(i.name)), known = /جائزة|هداف|أفضل|لاعب|كرة ذهبية|الكرة الذهبية|حذاء|تشكيلة|فريق/.test(t);
            return known && (i.full || page) ? t : k && i.link ? `${k[1]}، ${t.replace(/^(قائمة )?(هدافي|جوائز) /, '')}` : '';
          };
          const item = i => `<li><div><b><bdi>${esc(an(i) || i.name)}</bdi></b>${an(i) && solo.g && !i.full ? `<small class="en"><bdi>${esc(i.name)}</bdi></small>` : ''}${i.win.length && !i.one ? chips(i.win) : ''}${i.other.map(([o, y]) => `<span class="ot">${o} ${chips(y)}</span>`).join('')}</div>${i.win.length ? `<strong>${i.win.length}</strong>` : ''}</li>`;
          const team = gs.filter(g => !solo(g)), n = team.reduce((s, g) => s + g.items.reduce((x, i) => x + i.win.length, 0), 0);
    return `${n ? `<p class="tot">${ic('cup')}<b>${n}</b> ${n === 1 ? 'لقب مع فرقه' : n === 2 ? 'لقبان مع فرقه' : n <= 10 ? 'ألقاب مع فرقه' : 'لقبًا مع فرقه'}</p>` : ''}<div class="hg">${[...team, ...gs.filter(solo)].map(g => (solo.g = solo(g), card(esc(gn(g)), `<ul class="hon">${g.items.map(item).join('')}</ul>`, { icon: ic(solo(g) ? 'star' : 'cup') }))).join('')}</div><p class="hint">القائمة من <a href="https://en.wikipedia.org/wiki/${encodeURIComponent(w.title)}" target="_blank" rel="noopener">ويكيبيديا</a>، وبعض الجوائز تبقى بالإنجليزية إذا لم يكن لها اسم عربي هناك.</p>`;
  }
  const timeline = all => all.length ? `<ol class="cr2">${all.map(r => `<li><bdi dir="${/الآن/.test(r.years) ? 'rtl' : 'ltr'}" class="yr">${esc(r.years)}</bdi><span class="cn"><b>${esc(r.ar || r.name)}</b>${r.ar && r.ar !== r.name ? `<small class="en"><bdi>${esc(r.name)}</bdi></small>` : ''}</span>${r.loan ? '<em>إعارة</em>' : ''}<span class="cg">${r.apps != null ? `<span>لعب <b>${r.apps}</b></span><span>أهداف <b>${r.goals ?? 0}</b></span>` : ''}</span></li>`).join('')}</ol>` : '';
  async function careerRows(box, map = {}, now = true) {
    const all = [...box.clubs, ...box.nat, ...box.youth], m = await arabic(all.map(r => r.link));
    const en = Object.fromEntries(Object.entries(map).map(([i, n]) => [n, i]));
    const tr1 = r => ({ ...r, years: r.years.replace(/–$/, now ? ' - الآن' : '').replace(/–/g, '-'), ar: TEAM_AR[en[r.name]] || arTeam(r.name) || m.get(r.link) || '' });
    return { clubs: box.clubs.map(tr1).reverse(), nat: box.nat.map(tr1).reverse(), youth: box.youth.map(tr1) };
  }
  const select = (name, list, cur, href) => `<label class="sel"><span>${name}</span><select data-go>${list.map(([v, t]) => `<option value="${esc(href(v))}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

  /* ---------- اللاعبون القدامى والمعتزلون (من ويكي بيانات وويكيبيديا) ---------- */
  let LEG = null;
  const legends = () => LEG ??= import('./legends.js?v=21').then(m => m.default.map(([q, ar, en, arw, sl, b, d, nat, pos, bd, dd]) => ({ q, ar, en, arw, sl, b, d, nat, pos, bd, dd })));
  const life = x => x.d ? `${x.b} - ${x.d}` : `مواليد ${x.b}`;
  // صور مجموعة من اللاعبين بطلب واحد لكل 50
  const shots = new Map();
  async function legendPhotos(list) {
    const need = list.filter(x => x.en && !shots.has(x.q)); for (const x of need) shots.set(x.q, '');
    for (let i = 0; i < need.length; i += 50) {
      const c = need.slice(i, i + 50), by = Object.fromEntries(c.map(x => [x.en, x.q]));
      const q = (await pull(api('en', { prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '200', pilimit: '50', pilicense: 'free', titles: c.map(x => x.en).join('|') })).catch(() => null))?.query, to = {};
      for (const x of [...q?.normalized || [], ...q?.redirects || []]) to[x.to] = x.from;
      for (const p of q?.pages || []) if (p.thumbnail) { let t = p.title; for (let k = 0; k < 3 && !by[t] && to[t]; k++) t = to[t]; if (by[t]) shots.set(by[t], p.thumbnail.source); }
    }
  }
  const face = (x, s) => `<span class="tav" style="--s:${s}px">${shots.get(x.q) ? `<img src="${esc(shots.get(x.q))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<b aria-hidden="true">${esc(x.ar.replace(/^ال/, '')[0] || '؟')}</b></span>`;
  const ARAB = /السعودية|مصر|المغرب|تونس|الجزائر|العراق|الأردن|الإمارات|قطر|الكويت|البحرين|عمان|عُمان|سوريا|لبنان|ليبيا|السودان|اليمن|فلسطين/;
  const lf = { q: '', c: '', n: 48 };
  async function vLegends() {
    const ok = h.guard(); if (h.fresh()) paint(skel(8));
    let all; try { all = await legends(); } catch (e) { console.warn(e); if (ok()) paint(oops()); return; } if (!ok()) return;
    const plain = t => t.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
    for (const x of all) x.k ??= plain(`${x.ar} ${x.en || ''} ${x.nat || ''}`);
    const cs = Object.entries(all.reduce((o, x) => (x.nat && (o[x.nat] = (o[x.nat] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1]).map(([c]) => c);
    paint(`<header class="ph plain trh"><div><h1>${ic('star')}نجوم الكرة القدامى والمعتزلون</h1><p>${all.length.toLocaleString('en-US')} لاعب من أساطير الكرة العالمية والعربية، مع المسيرة والألقاب</p></div></header>
      <div class="tfl pls"><label class="sel ps">${ic('search')}<input id="lq" type="search" placeholder="ابحث: مارادونا، ماجد عبدالله، زيدان..." aria-label="اسم اللاعب" autocomplete="off" value="${esc(lf.q)}"></label><div class="chips" role="group" aria-label="المنطقة">${[['', 'الكل'], ['arab', 'العرب'], ['السعودية', 'السعودية']].map(([v, t]) => `<button type="button" class="chip" data-lc="${v}" aria-pressed="${lf.c === v}">${t}</button>`).join('')}</div><label class="sel"><span>الدولة</span><select id="lc"><option value="">كل الدول</option>${cs.map(c => `<option ${lf.c === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label></div><p class="hint" id="lcn" role="status"></p><div class="lgd" id="lgd"></div><button class="foot more2 card" id="lm" hidden>عرض المزيد</button><p class="hint">الأسماء والبيانات من ويكي بيانات وويكيبيديا، مرتبة حسب شهرة اللاعب.</p>`);
    const draw = () => {
      if (!ok() || !document.getElementById('lgd')) return;
      const w = plain(lf.q).split(/\s+/).filter(Boolean), list = all.filter(x => (!lf.c || (lf.c === 'arab' ? ARAB.test(x.nat || '') : x.nat === lf.c)) && w.every(y => x.k.includes(y)));
      document.getElementById('lcn').textContent = `${list.length.toLocaleString('en-US')} لاعب`;
      const shown = list.slice(0, lf.n);
      document.getElementById('lgd').innerHTML = shown.map(x => `<a class="lgc" href="#/legend/${x.q}">${face(x, 72)}<b><bdi>${esc(x.ar)}</bdi></b>${x.en ? `<small class="en"><bdi>${esc(x.en.replace(/ \(.*\)$/, ''))}</bdi></small>` : ''}<span>${[x.nat, x.pos].filter(Boolean).map(esc).join('، ')}</span><em><bdi>${life(x)}</bdi>${x.d ? ' <i title="رحل عن عالمنا">رحمه الله</i>' : ''}</em></a>`).join('') || '<p class="nil">لا يوجد لاعب بهذا الاسم في القائمة.</p>';
      document.getElementById('lm').hidden = list.length <= lf.n;
      legendPhotos(shown).then(() => { if (ok()) for (const a of document.querySelectorAll('#lgd .lgc')) { const q = a.getAttribute('href').split('/').pop(), u = shots.get(q), t = a.querySelector('.tav'); if (u && !t.querySelector('img')) t.insertAdjacentHTML('afterbegin', `<img src="${esc(u)}" alt="" loading="lazy" onerror="this.remove()">`); } });
    };
    document.getElementById('lq').addEventListener('input', e => { lf.q = e.target.value; lf.n = 48; draw(); });
    document.getElementById('lc').addEventListener('change', e => { lf.c = e.target.value; lf.n = 48; for (const b of document.querySelectorAll('[data-lc]')) b.setAttribute('aria-pressed', b.dataset.lc === lf.c); draw(); });
    for (const b of document.querySelectorAll('[data-lc]')) b.addEventListener('click', () => { lf.c = b.dataset.lc; lf.n = 48; document.getElementById('lc').value = ARAB.test(lf.c) || !lf.c || lf.c === 'arab' ? (lf.c === 'السعودية' ? lf.c : '') : lf.c; for (const c of document.querySelectorAll('[data-lc]')) c.setAttribute('aria-pressed', c === b); draw(); });
    document.getElementById('lm').addEventListener('click', () => { lf.n += 48; draw(); });
    draw();
  }
  async function vLegend([q, tab = 'info']) {
    const ok = h.guard(); if (h.fresh()) paint(skel(8));
    try {
      const x = (await legends()).find(y => y.q === q); if (!ok()) return;
      if (!x) { paint(empty('اللاعب غير موجود', 'لم نجد هذا اللاعب في قائمة النجوم القدامى.', '<a class="btn" href="#/legends">كل النجوم</a>')); return; }
      const lang = x.en ? 'en' : 'ar', title = x.en || x.arw;
      const [pg, ex] = await Promise.all([title ? pull(api(lang, { prop: 'revisions|pageimages', rvprop: 'content', rvslots: 'main', piprop: 'thumbnail|name', pithumbsize: '500', pilicense: 'free', titles: title })) : null, x.arw ? pull(`https://ar.wikipedia.org/w/api.php?` + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', redirects: '1', prop: 'extracts', exintro: '1', explaintext: '1', titles: x.arw })).catch(() => null) : null]); if (!ok()) return;
      const p = pg?.query?.pages?.[0], w = p?.revisions ? { lang, title: p.title, text: p.revisions[0].slots.main.content, thumb: p.thumbnail?.source } : null;
      const mkHead = () => `<article class="board pb"><div class="pf"><b aria-hidden="true">${esc(x.ar.replace(/^ال/, '')[0])}</b>${w?.thumb ? `<img src="${esc(w.thumb)}" alt="صورة ${esc(x.ar)}" onerror="this.remove()">` : ''}</div><div class="pi"><h1>${esc(x.ar)}</h1>${x.en ? `<p class="pe"><bdi>${esc(x.en.replace(/ \(.*\)$/, ''))}</bdi></p>` : ''}<p class="pl1">${x.nat ? `<span>${esc(x.nat)}</span>` : ''}${x.pos ? `<span>${esc(x.pos)}</span>` : ''}<span><bdi>${life(x)}</bdi></span><span>${x.d ? 'رحل عن عالمنا' : 'لاعب سابق'}</span></p><a class="cmpb" href="#/compare/${x.q}">${ic('swap')}قارنه بلاعب آخر</a></div></article>`;
      const tb = tabs([['info', 'نبذة ومسيرة'], ['honours', 'البطولات والجوائز']], tab, k => `#/legend/${q}/${k}`);
      let head = mkHead();
      document.title = `${x.ar} | Goal10`;
      if (tab === 'honours') {
        const gs = w?.lang === 'en' ? honours(w.text) : [];
        const body = gs.length ? await honoursHtml(w, gs, {}) : empty('لا توجد ألقاب موثقة', 'لم نجد قائمة ألقاب لهذا اللاعب في ويكيبيديا.'); if (!ok()) return;
        paint(head + tb + body); return;
      }
      const box = w?.lang === 'en' ? infobox(w.text) : null, rows = box ? await careerRows(box, {}, !x.d && +x.b > 1985) : { clubs: [], nat: [], youth: [] }; if (!ok()) return;
      const sumOf = l => l.reduce((o, r) => ({ a: o.a + (+r.apps || 0), g: o.g + (+r.goals || 0) }), { a: 0, g: 0 }), cl = sumOf(rows.clubs), nt = sumOf(rows.nat.filter(r => !/U-?\d|under|youth|olympic|B$/i.test(r.name)));
      const bd = /\{\{\s*birth[ _]date(?: and age)?\s*\|(?:[^|}]*=[^|}]*\|)*\s*(\d{4})\s*\|\s*(\d+)\s*\|\s*(\d+)/i.exec(w?.text || ''), dd = /\{\{\s*death[ _]date(?: and age)?\s*\|(?:[^|}]*=[^|}]*\|)*\s*(\d{4})\s*\|\s*(\d+)\s*\|\s*(\d+)/i.exec(w?.text || '');
      const fd = m => m && DF.format(new Date(+m[1], +m[2] - 1, +m[3]));
      if (bd) x.b = bd[1]; if (dd) x.d = dd[1];
      let place = box?.birth ? (await arabic([box.birth])).get(box.birth) : ''; if (!ok()) return;
      head = mkHead();
      const facts = [['تاريخ الميلاد', fd(bd) || x.b], ['مكان الميلاد', place], ['تاريخ الوفاة', x.d && (fd(dd) || x.d)], ['الجنسية', x.nat], ['المركز', x.pos], ['مع الأندية', cl.a && `${cl.a} مباراة، ${cl.g} هدفًا في الدوري`], ['مع المنتخب', nt.a && `${nt.a} مباراة دولية، ${nt.g} هدفًا`]].filter(f => f[1]);
      const intro = (ex?.query?.pages?.[0]?.extract || '').split('\n').filter(t => t.trim().length > 40).slice(0, 3);
      const kp = `<dl class="kpi">${[['الأندية', rows.clubs.length], ['مباريات الدوري', cl.a], ['أهداف الدوري', cl.g], ['مباريات دولية', nt.a], ['أهداف دولية', nt.g]].filter(k => k[1]).map(([n, v]) => `<div><dt>${n}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
      paint(head + tb + `<div class="grid2 ev2"><div>${intro.length ? card('نبذة', `<div class="bio">${intro.map(t => `<p>${esc(t)}</p>`).join('')}<a class="foot" href="https://ar.wikipedia.org/wiki/${encodeURIComponent(x.arw)}" target="_blank" rel="noopener">اقرأ المزيد في ويكيبيديا</a></div>`, { icon: ic('star') }) : ''}${rows.clubs.length ? card('الأندية', kp + timeline(rows.clubs), { icon: ic('shirt'), sub: 'المباريات والأهداف في الدوري فقط، بحسب ويكيبيديا' }) : ''}</div><div>${card('بيانات اللاعب', `<div class="inf"><dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>`, { icon: ic('shirt') })}${rows.nat.length ? card('المنتخبات', timeline(rows.nat), { icon: ic('star') }) : ''}${rows.youth.length ? card('فرق الناشئين', timeline(rows.youth), { icon: ic('whistle') }) : ''}</div></div>`);
    } catch (e) { console.warn(e); if (ok() && h.fresh()) paint(oops()); }
  }
  /* ---------- لعبة: من هو اللاعب؟ (لاعب واحد لكل يوم، بتوقيت الرياض) ---------- */
  const dayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('safra.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('safra.' + k, JSON.stringify(v)); } catch { /* وضع خاص */ } } };
  const plainG = t => t.normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').toLowerCase();
  const MAXT = 6;
  // يجلب مسيرة اللاعب من ويكيبيديا؛ يُرجع null إن لم تكفِ الأندية لصنع لغز
  async function puzzle(x) {
    const p = (await pull(api('en', { prop: 'revisions|pageimages', rvprop: 'content', rvslots: 'main', piprop: 'thumbnail', pithumbsize: '500', pilicense: 'free', titles: x.en })))?.query?.pages?.[0];
    if (!p?.revisions) return null;
    const box = infobox(p.revisions[0].slots.main.content), rows = await careerRows(box, {}, false);
    const clubs = rows.clubs.slice().reverse(), nat = rows.nat.find(r => !/U-?\d|under|youth|olympic|B$/i.test(r.name));
    return clubs.length >= 3 ? { clubs, nat, thumb: p.thumbnail?.source } : null;
  }
  const PZ = new Map();
  async function pickFor(seed, list) {
    for (let i = 0; i < 8; i++) { const x = list[(seed * 7919 + i * 104729) % list.length], z = PZ.get(x.q) || await puzzle(x).catch(() => null); if (z) { PZ.set(x.q, z); return x; } }
    return null;
  }
  async function vGuess([mode], top) {
    const ok = h.guard(); if (h.fresh()) paint(top + skel(6));
    const free = mode === 'free', day = dayKey();
    let all, x;
    try {
      all = await legends(); if (!ok()) return;
      const n = Math.floor(Date.parse(day) / 864e5), arab = all.filter(y => y.en && ARAB.test(y.nat || '') && y.sl >= 14), world = all.filter(y => y.en && y.sl >= 45);
      let st = free ? vGuess.free : ls.get('guess', null);
      if (!st || (!free && st.day !== day)) {
        x = await pickFor(free ? Math.floor(Math.random() * 1e6) : n, free ? (Math.random() < .5 ? arab : world) : n % 2 ? arab : world);
        st = { day, q: x?.q, tries: [], done: false, win: false };
        if (free) vGuess.free = st; else ls.set('guess', st);
      }
      x = all.find(y => y.q === st.q); if (!x) throw new Error('no player');
      const z = PZ.get(x.q) || await puzzle(x); if (!ok()) return; if (!z) throw new Error('no puzzle'); PZ.set(x.q, z);
      const draw = () => {
        if (!ok()) return;
        const wrong = st.tries.filter(t => t !== x.q).length, over = st.done, nC = wrong >= 1 || over ? z.clubs.length : Math.ceil(z.clubs.length / 2);
        const hints = [[2, 'الجنسية', x.nat], [3, 'المركز', x.pos], [3, 'سنة الميلاد', x.b], [4, 'مع المنتخب', z.nat && z.nat.apps != null ? `${z.nat.apps} مباراة، ${z.nat.goals ?? 0} هدفًا` : ''], [5, 'أول حرف من اسمه', [...x.ar.replace(/^ال/, '')][0] + '…']].filter(([, , v]) => v);
        const clubs = z.clubs.map((c, i) => i < nC ? `<li><bdi dir="ltr" class="yr">${esc(c.years)}</bdi><b>${esc(c.ar || c.name)}</b>${c.loan ? '<em>إعارة</em>' : ''}${c.apps != null ? `<span>${c.apps} مباراة، ${c.goals ?? 0} هدفًا</span>` : ''}</li>` : '<li class="hid"><bdi class="yr">????</bdi><b>نادٍ مخفي</b></li>').join('');
        const hs = hints.map(([at, k, v]) => `<li class="${wrong >= at || over ? '' : 'lk'}"><span>${k}</span><b>${wrong >= at || over ? esc(String(v)) : (at === 2 ? 'يظهر بعد محاولتين خاطئتين' : `يظهر بعد ${at} محاولات خاطئة`)}</b></li>`).join('');
        const dots = Array.from({ length: MAXT }, (_, i) => `<i class="${i < st.tries.length ? (st.tries[i] === x.q ? 'w' : 'x') : ''}"></i>`).join('');
        const tried = st.tries.filter(t => t !== x.q).map(t => all.find(y => y.q === t)?.ar).filter(Boolean);
        const stats = ls.get('guessStats', { p: 0, w: 0, s: 0, b: 0 });
        const end = over ? `<section class="card gend ${st.win ? 'won' : 'lost'}"><div class="gres">${z.thumb ? `<img src="${esc(z.thumb)}" alt="صورة ${esc(x.ar)}">` : face(x, 120)}<div><p>${st.win ? `أحسنت! عرفته في ${st.tries.length === 1 ? 'المحاولة الأولى' : `${st.tries.length} محاولات`}` : 'انتهت المحاولات. اللاعب هو:'}</p><h2>${esc(x.ar)}</h2><p class="en"><bdi>${esc(x.en.replace(/ \(.*\)$/, ''))}</bdi></p><div class="acts"><a class="btn" href="#/legend/${x.q}">صفحة اللاعب</a><button class="btn ghost" id="gsh">مشاركة النتيجة</button>${free ? '<a class="btn ghost" href="#/play/guess/free" id="gnx">لاعب آخر</a>' : '<a class="btn ghost" href="#/play/guess/free">تحدٍّ إضافي</a>'}</div></div></div>${free ? '' : `<dl class="kpi"><div><dt>لعبت</dt><dd>${stats.p}</dd></div><div><dt>فزت</dt><dd>${stats.w}</dd></div><div><dt>أيام متتالية</dt><dd>${stats.s}</dd></div><div><dt>أفضل سلسلة</dt><dd>${stats.b}</dd></div></dl><p class="hint">لاعب جديد غدًا.</p>`}</section>` : '';
        paint(top + `<div class="gwrap"><section class="card gq"><header class="gh">${ic('shirt')}<div><h2>${free ? 'تحدٍّ إضافي' : `لاعب اليوم، ${DF.format(new Date(day))}`}</h2><p>خمّن اللاعب من مسيرته. كل محاولة خاطئة تكشف معلومة جديدة، ولديك ${MAXT} محاولات.</p></div></header>
          <div class="gdots" aria-label="المحاولات">${dots}</div>
          <ol class="gcl">${clubs}</ol><ul class="ghn">${hs}</ul>
          ${over ? '' : `<div class="gin"><label class="sel ps">${ic('search')}<input id="gq" type="search" placeholder="اكتب اسم اللاعب..." aria-label="اسم اللاعب" autocomplete="off"></label><div id="gsg" class="gsg" role="listbox" aria-label="اقتراحات"></div></div>`}
          ${tried.length ? `<p class="gtr">محاولاتك: ${tried.map(t => `<s>${esc(t)}</s>`).join('، ')}</p>` : ''}</section>${end}</div>`);
        const gq = document.getElementById('gq');
        if (gq) {
          gq.addEventListener('input', () => {
            const w = plainG(gq.value).split(/\s+/).filter(Boolean), out = [];
            if (w.join('').length >= 2) for (const y of all) { if (out.length >= 6) break; const k = y.gk ??= plainG(`${y.ar} ${y.en || ''}`); if (!st.tries.includes(y.q) && w.every(v => k.includes(v))) out.push(y); }
            document.getElementById('gsg').innerHTML = out.map(y => `<button type="button" data-gq="${y.q}"><b>${esc(y.ar)}</b><small>${esc([y.nat, y.b].filter(Boolean).join('، '))}</small></button>`).join('') || (w.length ? '<p class="nil">لا يوجد لاعب بهذا الاسم في القائمة</p>' : '');
          });
          document.getElementById('gsg').addEventListener('click', e => {
            const b = e.target.closest('[data-gq]'); if (!b) return;
            st.tries.push(b.dataset.gq);
            if (b.dataset.gq === x.q || st.tries.length >= MAXT) {
              st.done = true; st.win = b.dataset.gq === x.q;
              if (!free) { const S = ls.get('guessStats', { p: 0, w: 0, s: 0, b: 0, last: '' }), y = new Date(Date.parse(day) - 864e5).toISOString().slice(0, 10); S.p++; if (st.win) { S.w++; S.s = S.last === y ? S.s + 1 : 1; S.b = Math.max(S.b, S.s); S.last = day; } else S.s = 0; ls.set('guessStats', S); }
            }
            if (!free) ls.set('guess', st);
            draw(); document.getElementById('gq')?.focus();
          });
          if (!h.fresh()) gq.focus({ preventScroll: true });
        }
        document.getElementById('gsh')?.addEventListener('click', () => {
          const t = `Goal10 | من هو اللاعب؟ ${day}\n${st.tries.map(q => q === x.q ? '🟩' : '🟥').join('')} ${st.win ? `(${st.tries.length}/${MAXT})` : '(X/6)'}\n${location.origin + location.pathname}#/play/guess`;
          if (navigator.share) navigator.share({ text: t }).catch(() => {}); else navigator.clipboard?.writeText(t).then(() => { document.getElementById('gsh').textContent = 'نُسخت النتيجة'; }, () => {});
        });
        document.getElementById('gnx')?.addEventListener('click', e => { e.preventDefault(); vGuess.free = null; vGuess(['free'], top); });
      };
      draw();
    } catch (e) { console.warn(e); if (ok()) paint(top + oops()); }
  }
  // في مثل هذا اليوم: نجوم وُلدوا أو رحلوا في هذا اليوم من السنة
  async function onThisDay(day = new Date()) {
    const all = await legends(), p2 = n => String(n).padStart(2, '0'), md = `${p2(day.getMonth() + 1)}-${p2(day.getDate())}`, y = day.getFullYear();
    const pick = (k, n) => all.filter(x => x[k] === md).sort((a, b) => b.sl - a.sl).slice(0, n);
    const born = pick('bd', 8), died = pick('dd', 4); if (!born.length && !died.length) return '';
    await legendPhotos([...born, ...died]).catch(() => {});
    const yrs = n => n === 1 ? 'عامًا واحدًا' : n === 2 ? 'عامين' : n % 100 >= 3 && n % 100 <= 10 ? `${n} أعوام` : `${n} عامًا`;
    const item = (x, t) => `<a class="otdi" href="#/legend/${x.q}">${face(x, 64)}<b><bdi>${esc(x.ar)}</bdi></b><small>${t}</small></a>`;
    return card('في مثل هذا اليوم', `${born.length ? `<h3 class="dh">وُلدوا في مثل هذا اليوم</h3><div class="otd">${born.map(x => item(x, x.d ? `وُلد عام ${x.b}، ورحل عام ${x.d}` : `يكمل اليوم ${yrs(y - +x.b)}`)).join('')}</div>` : ''}${died.length ? `<h3 class="dh">رحلوا في مثل هذا اليوم</h3><div class="otd">${died.map(x => item(x, `رحل عام ${x.d}، رحمه الله`)).join('')}</div>` : ''}`, { icon: ic('cal'), sub: `${DF.format(day).replace(/ \d{4}$/, '')}، من نجوم الكرة القدامى` });
  }
  /* ---------- مقارنة لاعبين (من صناديق ويكيبيديا، للقدامى والحاليين) ---------- */
  const PF = new Map();
  async function profile(id) {
    if (PF.has(id)) return PF.get(id);
    let o;
    if (/^Q\d+$/.test(id)) { const x = (await legends()).find(y => y.q === id); if (!x) return null; o = { id, ar: x.ar, title: x.en, nat: x.nat, pos: x.pos, b: x.b, d: x.d, href: `#/legend/${id}`, x }; }
    else { const { default: IDX } = await import('./people.js?v=21'), t = IDX[id]; if (!t) return null; o = { id, ar: h.nameOf(id) || t.replace(/^ar:/, '').replace(/ \(.*\)$/, ''), title: t.startsWith('ar:') ? '' : t, href: `#/player/${id}` }; }
    o.en = (o.title || '').replace(/ \(.*\)$/, '');
    if (o.title) {
      const p = (await pull(api('en', { prop: 'revisions|pageimages', rvprop: 'content', rvslots: 'main', piprop: 'thumbnail', pithumbsize: '400', pilicense: 'free', titles: o.title })))?.query?.pages?.[0];
      const text = p?.revisions?.[0]?.slots?.main?.content || ''; o.thumb = p?.thumbnail?.source;
      if (text) {
        const box = infobox(text), rows = await careerRows(box, {}, !o.d), sen = rows.nat.filter(r => !/U-?\d|under|youth|olympic|B$/i.test(r.name)), sum = (l, k) => l.reduce((s, r) => s + (+r[k] || 0), 0);
        const gs = honours(text), solo = g => /individual|personal|award/i.test(g.name), cnt = f => gs.filter(f).reduce((s, g) => s + g.items.reduce((x, i) => x + i.win.length, 0), 0);
        const bd = /\{\{\s*birth[ _]date(?: and age)?\s*\|(?:[^|}]*=[^|}]*\|)*\s*(\d{4})/i.exec(text);
        const C = rows.clubs.length, N = sen.length;
        Object.assign(o, { clubs: C || undefined, apps: C ? sum(rows.clubs, 'apps') : undefined, goals: C ? sum(rows.clubs, 'goals') : undefined, caps: N ? sum(sen, 'apps') : undefined, ig: N ? sum(sen, 'goals') : undefined, titles: cnt(g => !solo(g)), awards: cnt(solo), b: o.b || bd?.[1], nat: o.nat || sen[0]?.ar || '', team: rows.clubs[0]?.ar || rows.clubs[0]?.name });
      }
    }
    PF.set(id, o); return o;
  }
  async function vCompare([a, b]) {
    const ok = h.guard(); if (h.fresh()) paint(skel(8));
    let all; try { all = await legends(); } catch { if (ok()) paint(oops()); return; } if (!ok()) return;
    const [A, B] = await Promise.all([a, b].map(i => i ? profile(i).catch(() => null) : null)); if (!ok()) return;
    const M = [['مباريات الدوري', 'apps'], ['أهداف الدوري', 'goals'], ['معدل الأهداف في المباراة', 'gpg'], ['المباريات الدولية', 'caps'], ['الأهداف الدولية', 'ig'], ['الألقاب مع الفرق', 'titles'], ['الجوائز الفردية', 'awards'], ['عدد الأندية', 'clubs']];
    for (const P of [A, B]) if (P && P.apps) P.gpg = +(P.goals / P.apps).toFixed(2);
    const side = (P, slot) => P ? `<div class="cmh"><a href="${P.href}"><span class="tav" style="--s:96px">${P.thumb ? `<img src="${esc(P.thumb)}" alt="">` : ''}<b aria-hidden="true">${esc(P.ar.replace(/^ال/, '')[0])}</b></span></a><h2><a href="${P.href}">${esc(P.ar)}</a></h2>${P.en && P.en !== P.ar ? `<small class="en"><bdi>${esc(P.en)}</bdi></small>` : ''}<p>${[P.nat, P.pos, P.b && (P.d ? `${P.b} - ${P.d}` : `مواليد ${P.b}`)].filter(Boolean).map(esc).join('، ')}</p><a class="chg" href="#/compare/${slot ? `${esc(a || '')}` : `_/${esc(b || '')}`}">تغيير اللاعب</a></div>`
      : `<div class="cmh pick"><span class="tav" style="--s:96px"><b>؟</b></span><h2>${slot ? 'اللاعب الثاني' : 'اللاعب الأول'}</h2><label class="sel ps">${ic('search')}<input data-slot="${slot}" type="search" placeholder="ابحث: ميسي، ماجد عبدالله..." aria-label="اسم اللاعب" autocomplete="off"></label><div class="gsg" data-sg="${slot}"></div></div>`;
    const bar = (k, lab) => { const x = A?.[k] ?? null, y = B?.[k] ?? null; if (x == null && y == null) return ''; const mx = Math.max(+x || 0, +y || 0) || 1, neu = k === 'clubs', wa = !neu && x != null && (+x || 0) > (+y || 0), wb = !neu && y != null && (+y || 0) > (+x || 0);
      return `<li><span class="cv ${wa ? 'win' : ''}">${x ?? '-'}</span><div class="cb"><i style="--w:${(+x || 0) / mx * 100}%" class="${wa ? 'win' : ''}"></i></div><b>${lab}</b><div class="cb r"><i style="--w:${(+y || 0) / mx * 100}%" class="${wb ? 'win' : ''}"></i></div><span class="cv ${wb ? 'win' : ''}">${y ?? '-'}</span></li>`; };
    let score = '';
    if (A && B) { const S = M.filter(([, k]) => k !== 'clubs'), wa = S.filter(([, k]) => (+A[k] || 0) > (+B[k] || 0)).length, wb = S.filter(([, k]) => (+B[k] || 0) > (+A[k] || 0)).length; score = `<p class="cms"><b>${wa}</b> تفوق للأول، و<b>${wb}</b> للثاني، من ${S.length} مقاييس</p>`; }
    document.title = A && B ? `${A.ar} ضد ${B.ar} | Goal10` : 'مقارنة لاعبين | Goal10';
    paint(`<header class="ph plain trh"><div><h1>${ic('swap')}مقارنة لاعبين</h1><p>قارن بين نجمين، من اللاعبين الحاليين أو القدامى</p></div></header>
      <section class="card cmp"><div class="cmhs">${side(A, 0)}<span class="vs">ضد</span>${side(B, 1)}</div>${A || B ? `${score}<ol class="cml">${M.map(([l, k]) => bar(k, l)).join('')}</ol><p class="hint">الأرقام من صناديق معلومات ويكيبيديا: مباريات الدوري وأهدافه فقط، والمنتخب الأول فقط. قد لا تكون أرقام اللاعبين الحاليين محدّثة.</p>` : ''}</section>`);
    for (const inp of document.querySelectorAll('[data-slot]')) {
      const sg = document.querySelector(`[data-sg="${inp.dataset.slot}"]`);
      inp.addEventListener('input', () => {
        const w = plainG(inp.value).split(/\s+/).filter(Boolean); if (w.join('').length < 2) { sg.innerHTML = ''; return; }
        const out = h.findCurrent(w, 4).map(p => ({ id: p.id, ar: p.ar, sub: 'لاعب حالي' }));
        for (const y of all) { if (out.length >= 9) break; const k = y.gk ??= plainG(`${y.ar} ${y.en || ''}`); if (w.every(v => k.includes(v))) out.push({ id: y.q, ar: y.ar, sub: [y.nat, y.b].filter(Boolean).join('، ') }); }
        sg.innerHTML = out.map(p => `<a href="#/compare/${inp.dataset.slot === '0' ? `${p.id}/${esc(b || '')}` : `${esc(a || '_')}/${p.id}`}"><b>${esc(p.ar)}</b><small>${esc(p.sub)}</small></a>`).join('') || '<p class="nil">لا يوجد لاعب بهذا الاسم</p>';
      });
    }
    document.querySelector('[data-slot]')?.focus({ preventScroll: true });
  }
  vPlayer.compare = ([a, b]) => vCompare([a === '_' ? '' : a, b === '_' ? '' : b]);
  vPlayer.onThisDay = onThisDay;
  vPlayer.guess = vGuess;
  vPlayer.legend = vLegend; vPlayer.legends = vLegends; vPlayer.legendList = legends;
  return vPlayer;
  async function vPlayer([id, tab = 'info', p1, p2]) {
    const ok = h.guard(); if (!/^\d+$/.test(id || '')) { location.hash = '#/'; return; }
    let a = null, wiki, body = skel(8), map = {}, credit = '', team = null;
    const base = `#/player/${id}`, ar = () => arName({ id });
    const head = () => {
      const nm = ar() || a?.displayName || '', en = a?.displayName, pos = ROLE[a?.position?.abbreviation?.[0]], nat = a?.citizenship && (NATIONS[a.citizenship] || a.citizenship), ini = esc((nm || '؟').replace(/^ال/, '')[0]);
      return `<article class="board pb"><div class="pf"><b aria-hidden="true">${a?.jersey ? esc(a.jersey) : ini}</b>${wiki?.thumb ? `<img src="${esc(wiki.thumb)}" alt="صورة ${esc(nm)}" onerror="this.remove()">` : ''}</div>
        <div class="pi"><h1>${esc(nm)}</h1>${ar() && en ? `<p class="pe"><bdi>${esc(en)}</bdi></p>` : ''}<p class="pl1">${team ? `<a href="#/team/${TEAM_LEAGUE[team.id] || 'ksa.1'}/${esc(team.id)}">${crest(team, 24)}${esc(tname(team))}</a>` : ''}${nat ? `<span>${a.flag?.href ? `<img src="${esc(img(a.flag.href, 20))}" alt="" width="20" height="20" onerror="this.remove()">` : ''}${esc(nat)}</span>` : ''}${pos ? `<span>${pos}</span>` : ''}${a?.jersey ? `<span>رقم ${esc(a.jersey)}</span>` : ''}${a?.age ? `<span>${a.age} سنة</span>` : ''}</p><a class="cmpb" href="#/compare/${esc(id)}">${ic('swap')}قارنه بلاعب آخر</a></div></article>`;
    };
    const draw = () => { if (!ok()) return; paint(head() + tabs([['info', 'نظرة عامة'], ['stats', 'الإحصائيات'], ['matches', 'المباريات'], ['career', 'المسيرة والانتقالات'], ['honours', 'البطولات والجوائز']], tab, k => `${base}/${k}`) + body + (credit ? `<p class="hint cr">${credit}</p>` : '')); const n = ar() || a?.displayName; if (n) document.title = `${n} | Goal10`; };
    if (h.fresh()) draw();
    try {
      const [j, bio] = await Promise.all([pull(`${WEB}all/athletes/${id}`), pull(`${WEB}all/athletes/${id}/bio`).catch(() => null)]); if (!ok()) return;
      a = j?.athlete; if (!a) { body = empty('بيانات اللاعب غير متوفرة', 'لا يملك المصدر صفحة لهذا اللاعب حتى الآن.'); draw(); return; }
      for (const t of bio?.teamHistory || []) map[t.id] = t.displayName;
      if (a.team?.id) { map[a.team.id] ??= a.team.displayName; team = club({ id: a.team.id, en: a.team.displayName, logo: a.team.logos?.[0]?.href }); }
      const keeper = /^G/.test(a.position?.abbreviation || '');
      const wp = wikiPage(id, a).catch(() => null).then(w => {
        wiki = w; if (!ok() || !w) return w; draw();
        if (w.thumb && w.file) pull('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', prop: 'imageinfo', iiprop: 'extmetadata', titles: 'File:' + w.file })).then(c => {
          const m = c?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata || {}, by = /unknown/i.test(m.Artist?.value || '') ? '' : text(m.Artist?.value || '').slice(0, 80), lic = text(m.LicenseShortName?.value || '');
          credit = `الصورة: <a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(w.file)}" target="_blank" rel="noopener">${[by && `<bdi>${esc(by)}</bdi>`, 'ويكيميديا كومنز', lic && `<bdi>${esc(lic)}</bdi>`].filter(Boolean).join('، ')}</a>`; draw();
        }).catch(() => {});
        return w;
      });
      draw();

      if (tab === 'info') {
        const d = dob(a), ft = /(\d+)' (\d+)/.exec(a.displayHeight || ''), lb = /(\d+)/.exec(a.displayWeight || '')?.[1];
        const log = await statLog(id), yr = Math.max(...log.map(x => x.year)), cur = await fill(log.filter(x => x.year === yr)); if (!ok()) return;
        const facts = b => [['الاسم الكامل', a.fullName && a.fullName !== a.displayName && `<bdi>${esc(a.fullName)}</bdi>`], ['تاريخ الميلاد', d && `${DF.format(new Date(d.y, d.m - 1, d.d))}${a.age ? ` (${a.age} سنة)` : ''}`], ['مكان الميلاد', b || esc(NATIONS[a.displayBirthPlace] || '')], ['الجنسية', esc(NATIONS[a.citizenship] || a.citizenship || '')], ['المركز', ROLE[a.position?.abbreviation?.[0]]], ['رقم القميص', esc(a.jersey || '')], ['الطول', ft && `${Math.round((+ft[1] * 12 + +ft[2]) * 2.54)} سم`], ['الوزن', lb && `${Math.round(lb * .4536)} كجم`], ['النادي', team && `<a href="#/team/${TEAM_LEAGUE[team.id] || 'ksa.1'}/${esc(team.id)}">${esc(tname(team))}</a>`]].filter(x => x[1]);
        const main = cur.filter(x => !FRIENDLY.test(x.lg) && !NAT.test(x.lg)), kp = main.length ? main : cur;
        cur.sort((x, z) => NAT.test(x.lg) - NAT.test(z.lg) || z.s.appearances - x.s.appearances);
        const top = cur[0]; let g = '';
        const build = b => {
          body = `<div class="grid2 ev2"><div>${cur.length ? card(`موسم ${bidi(span(yr))}`, strip(sum(kp), keeper) + compTable(cur, map, keeper) + `<a class="foot" href="${base}/stats">الإحصائيات التفصيلية</a>`, { icon: ic('ball'), sub: main.length ? 'المجموع مع النادي فقط، والجدول يشمل المنتخب' : '' }) : empty('لا توجد إحصائيات مسجلة', 'لم يسجل المصدر مشاركات لهذا اللاعب بعد.')}${g ? card('آخر المباريات', g + `<a class="foot" href="${base}/matches/${yr}/${top.lg}">كل المباريات</a>`, { icon: ic('cal'), sub: esc(comp(top.lg)) }) : ''}</div><div>${card('بيانات اللاعب', `<div class="inf"><dl>${facts(b).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl></div>`, { icon: ic('shirt') })}</div></div>`; draw();
        };
        let birth; build(); if (top) games(id, top.lg, yr, [top.team], 6).then(x => { if (ok() && x) { g = x; build(birth); } }).catch(() => {});
        const w = await wp, bl = w?.lang === 'en' && infobox(w.text).birth;
        if (bl) { const t = (await arabic([bl])).get(bl); if (t && ok()) build(birth = [esc(t), esc(NATIONS[a.displayBirthPlace] || '')].filter((x, i, l) => x && l.indexOf(x) === i).join('، ')); }
      } else if (tab === 'stats') {
        const log = await statLog(id), years = [...new Set(log.map(x => x.year))].sort((x, y) => y - x); if (!ok()) return;
        if (!years.length) { body = empty('لا توجد إحصائيات مسجلة', 'لم يسجل المصدر مشاركات لهذا اللاعب بعد.'); draw(); return; }
        const y = p1 === 'all' ? 'all' : years.includes(+p1) ? +p1 : years[0], rows = await fill(y === 'all' ? log : log.filter(x => x.year === y)); if (!ok()) return;
        rows.sort((x, z) => z.year - x.year || z.s.appearances - x.s.appearances);
        const off = rows.filter(x => !FRIENDLY.test(x.lg)), s = sum(off.length ? off : rows), c = sum(off.filter(x => !NAT.test(x.lg))), n = sum(off.filter(x => NAT.test(x.lg)));
        const part = (t, v) => v.appearances ? card(t, strip(v, keeper)) : '';
        body = `<div class="sels">${select('الموسم', [['all', 'كل المواسم المسجلة'], ...years.map(v => [v, span(v)])], y, v => `${base}/stats/${v}`)}</div>${rows.length ? `<div class="grid2">${part('مع الأندية', c)}${part('مع المنتخب', n)}</div>${detail(s, keeper)}${card(y === 'all' ? 'كل المواسم' : 'حسب البطولة', compTable(rows, map, keeper, y === 'all'), { icon: ic('cup'), sub: y === 'all' ? 'يبدأ من أول موسم وثّقه المصدر، وقد لا يشمل كل بدايات اللاعب' : 'المجموع أعلاه لا يشمل المباريات الودية' })}` : empty('لم يشارك في هذا الموسم', 'اختر موسمًا آخر من القائمة.')}`; draw();
      } else if (tab === 'matches') {
        const log = await statLog(id), years = [...new Set(log.map(x => x.year))].sort((x, y) => y - x); if (!ok()) return;
        if (!years.length) body = empty('لا يوجد سجل مباريات', 'لم ينشر المصدر مباريات هذا اللاعب بعد.');
        else {
          const y = years.includes(+p1) ? +p1 : years[0], rows = (await fill(log.filter(x => x.year === y))).sort((x, z) => NAT.test(x.lg) - NAT.test(z.lg) || z.s.appearances - x.s.appearances), lgs = [...new Set(rows.map(x => x.lg))], l = lgs.includes(p2) ? p2 : lgs[0]; if (!ok()) return;
          const g = l ? await games(id, l, y, rows.filter(x => x.lg === l && x.team).map(x => x.team)) : ''; if (!ok()) return;
          body = `<div class="sels">${select('الموسم', years.map(v => [v, span(v)]), y, v => `${base}/matches/${v}`)}${lgs.length ? select('البطولة', lgs.map(v => [v, comp(v)]), l, v => `${base}/matches/${y}/${v}`) : ''}</div>${g ? `<section class="card">${g}</section>` : empty('لا توجد تفاصيل مباريات هنا', 'لم ينشر المصدر مباريات هذه البطولة، اختر بطولة أو موسمًا آخر.')}`;
        }
        draw();
      } else if (tab === 'career') {
        const [w, tr] = await Promise.all([wp, pull(`${CORE}athletes/${id}/transactions`).catch(() => null)]); if (!ok()) return;
        const box = w?.lang === 'en' ? infobox(w.text) : null, hist = bio?.teamHistory || [], isNat = n => !!NATIONS[n.replace(/ (U|Under-)\d\d$/, '')];
        const tl = timeline;
        let clubs, nat, youth = [], src;
        if (box?.clubs.length) {
          ({ clubs, nat, youth } = await careerRows(box, map)); if (!ok()) return; src = 'المباريات والأهداف هنا في الدوري فقط، بحسب ويكيبيديا';
        } else {
          const tr1 = t => ({ years: t.seasons.replace(/-CURRENT/g, ' - الآن').replace(/(\d{4})-\1/g, '$1'), name: t.displayName, ar: TEAM_AR[t.id] || arTeam(t.displayName) });
          clubs = hist.filter(t => !isNat(t.displayName)).map(tr1); nat = hist.filter(t => isNat(t.displayName)).map(tr1); src = 'المواسم التي سجلها المصدر لكل فريق';
        }
        const items = [...tr?.items || []].sort((x, y) => new Date(x.date) - new Date(y.date)); let prev = null; const moves = [];
        for (const t of items) {
          const yy = +t.date.slice(0, 4), inY = x => !isNat(x.displayName) && x.seasons.split(', ').some(q => { const [a, b] = q.split('-'); return +a <= yy && (b === 'CURRENT' || +b >= yy); }); let to = teamOf(t.to?.$ref); const from = teamOf(t.from?.$ref) || prev || hist.find(x => x.id !== to && inY(x))?.id;
          to ||= hist.find(x => !isNat(x.displayName) && x.id !== from && new RegExp(`(^|, )(${yy}|${yy - 1})-`).test(x.seasons))?.id; if (!to) continue;
          moves.push({ date: t.date, from, to, type: t.type }); if (t.type !== 'Loan') prev = to;
        }
        await pool([...new Set(moves.flatMap(x => [x.from, x.to]))].filter(i => i && !map[i] && !TEAM_AR[i]), 6, async i => { const t = await pull(`${CORE}teams/${i}`); if (t) map[i] = t.displayName; }); if (!ok()) return;
        const side = i => i ? `<span>${crest(club({ id: i, en: map[i] }), 28)}<b>${esc(label(i, map) || 'نادٍ غير مسجل')}</b></span>` : '<span><b>غير مسجل</b></span>';
        const mv = moves.reverse().map(x => `<li><time>${DF.format(new Date(x.date))}</time><div class="mv">${side(x.from)}${ic('next')}${side(x.to)}</div><em>${KINDS[x.type] || 'انتقال'}</em></li>`).join('');
        body = `<div class="grid2"><div>${clubs.length ? card('الأندية', tl(clubs), { icon: ic('shirt'), sub: src }) : ''}${mv ? card('سجل الانتقالات', `<ol class="trs">${mv}</ol>`, { icon: ic('sub') }) : ''}</div><div>${nat.length ? card('المنتخبات', tl(nat), { icon: ic('star') }) : ''}${youth.length ? card('فرق الناشئين', tl(youth), { icon: ic('whistle') }) : ''}</div></div>`;
        if (!clubs.length && !nat.length && !mv) body = empty('لا توجد بيانات مسيرة', 'لم نجد سجلًا موثقًا لأندية هذا اللاعب.');
        draw();
      } else {
        const w = await wp; if (!ok()) return; const gs = w?.lang === 'en' ? honours(w.text) : [];
        if (!gs.length) body = empty('لا توجد ألقاب موثقة', 'لم نجد قائمة ألقاب لهذا اللاعب في المصدر.');
        else {
          body = await honoursHtml(w, gs, map); if (!ok()) return;
        }
        draw();
      }
    } catch (e) { console.warn(e); if (ok() && h.fresh()) { body = oops(); draw(); } }
  }
}
document.addEventListener('change', e => { if (e.target.matches?.('select[data-go]')) location.hash = e.target.value; });
// صور قائمة الفريق في طلب واحد
export async function squadPhotos(ids) {
  const { default: IDX } = await import('./people.js?v=21'), out = {}, by = { en: {}, ar: {} };
  for (const id of ids) if (IDX[id]) { const ar = IDX[id].startsWith('ar:'); by[ar ? 'ar' : 'en'][IDX[id].replace(/^ar:/, '')] = id; }
  for (const lang of ['en', 'ar']) { const t = Object.keys(by[lang]); for (let i = 0; i < t.length; i += 50) { const q = (await pull(api(lang, { prop: 'pageimages', piprop: 'thumbnail', pithumbsize: '120', pilimit: '50', pilicense: 'free', titles: t.slice(i, i + 50).join('|') })))?.query, to = {}; for (const x of q?.redirects || []) to[x.to] = x.from; for (const p of q?.pages || []) if (p.thumbnail) { const id = by[lang][p.title] || by[lang][to[p.title]]; if (id) out[id] = p.thumbnail.source; } } }
  return out;
}
