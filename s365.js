// مصدر ثانٍ للبطولات التي لا يغطيها ESPN (الدوريات العربية والخليجية ودوري يلو ودوري جوّي).
// بيانات 365scores العامة، وأسماؤها بالعربية أصلًا. تُحوَّل هنا إلى الشكل الذي يستخدمه بقية التطبيق،
// وكل الأرقام تبدأ بحرف s حتى لا تختلط بأرقام ESPN.
const B = 'https://webws.365scores.com/web/';
const Q = 'appTypeId=5&langId=27&timezoneName=Asia/Riyadh&userCountryId=-1';
const IMG = 'https://imagecache.365scores.com/image/upload/f_png,w_96,h_96,c_limit,q_auto:eco,dpr_2,';
export const url = (path, q) => `${B}${path}/?${Q}&${q}`;
export const teamLogo = (id, v) => `${IMG}d_Competitors:default1.png/v${v || 1}/Competitors/${id}`;
export const lgLogo365 = (cid, v) => `${IMG}d_Competitions:default1.png/v${v || 1}/Competitions/${cid}`;
export const athLogo = (id, v) => `${IMG}d_Athletes:default.png/v${v || 1}/Athletes/${id}`;
const sid = x => x == null ? undefined : 's' + x;

// الشهر "YYYYMM" إلى مدى تواريخ بالصيغة التي يقبلها المصدر
export function monthUrl(cid, ym) {
  const y = +ym.slice(0, 4), m = +ym.slice(4), last = new Date(y, m, 0).getDate(), p = n => String(n).padStart(2, '0');
  return url('games', `competitions=${cid}&startDate=01/${p(m)}/${y}&endDate=${last}/${p(m)}/${y}`);
}
// يوم "YYYY-MM-DD" كاملًا، لمتابعة المباريات الجارية حتى نهايتها
export const dayUrl = (cid, k) => { const [y, m, d] = k.split('-'); return url('games', `competitions=${cid}&startDate=${d}/${m}/${y}&endDate=${d}/${m}/${y}`); };

function stOf(g) {
  const t = g.statusText || '', s = g.shortStatusText || '';
  if (/تأجل|مؤجل/.test(t)) return ['STATUS_POSTPONED', 'post'];
  if (/ألغي|ملغا|إلغاء/.test(t)) return ['STATUS_CANCELED', 'post'];
  if (/توقف|معلق|علّق/.test(t)) return ['STATUS_SUSPENDED', 'post'];
  if (g.statusGroup === 3) return [/استراحة|نهاية الشوط/.test(t + s) ? 'STATUS_HALFTIME' : 'STATUS_IN_PROGRESS', 'in'];
  if (g.statusGroup === 4) return [/ترجيح/.test(t) ? 'STATUS_FINAL_PEN' : /إضافي|تمديد/.test(t) ? 'STATUS_FINAL_AET' : 'STATUS_FULL_TIME', 'post'];
  return ['STATUS_SCHEDULED', 'pre'];
}
const side = c => ({ id: sid(c.id), en: c.name, logo: teamLogo(c.id, c.imageVersion), color: (c.color || '').replace('#', ''), alt: (c.awayColor || '').replace('#', ''),
  score: c.score >= 0 ? String(c.score) : undefined, win: !!c.isWinner, reds: c.redCards || 0, pens: c.penaltiesScore ?? undefined });

export function norm(g, lg) {
  const [st, state] = stOf(g);
  const clock = g.gameTimeDisplay || (g.gameTime > 0 ? Math.floor(g.gameTime) + "'" : '');
  return { id: sid(g.id), lg, date: new Date(g.startTime), tbd: false, st, state, clock, home: side(g.homeCompetitor), away: side(g.awayCompetitor), src: '365' };
}

// الترتيب: نفس شكل صفوف ESPN، مع منطقة جاهزة (z) لأن أسماء المناطق عربية من المصدر
export function standings(j) {
  return (j.standings || []).flatMap(st => {
    const dest = Object.fromEntries((st.destinations || []).map((d, i) => [d.num, ['z' + Math.min(i + 1, 6), d.name]]));
    const groups = st.groups?.length ? st.groups.map(g => ({ num: g.num, name: g.name })) : [{ num: undefined, name: st.displayName || '' }];
    return groups.map(gr => ({
      name: gr.name, ar: true,
      rows: (st.rows || []).filter(r => gr.num == null || r.groupNum === gr.num).map(r => ({
        t: { id: sid(r.competitor.id), en: r.competitor.name, logo: teamLogo(r.competitor.id, r.competitor.imageVersion) },
        z: dest[r.destinationNum], rank: r.position, p: r.gamePlayed, w: r.gamesWon, d: r.gamesEven, l: r.gamesLost, f: r.for, a: r.against,
        gd: (r.ratio > 0 ? '+' : '') + r.ratio, pts: r.points,
      })).sort((a, b) => a.rank - b.rank),
    })).filter(g => g.rows.length);
  });
}

// الهدافون وصناع الأهداف
export function scorers(j) {
  const T = Object.fromEntries((j.competitors || []).map(c => [c.id, c])), tables = j.stats?.athletesStats?.tables || [];
  const pick = re => (tables.find(t => re.test(t.name))?.rows || []).map(r => {
    const c = T[r.entity.competitorId] || { id: r.entity.competitorId };
    return { v: +r.stats?.[0]?.value || 0, a: { displayName: r.entity.name, photo: athLogo(r.entity.id, r.entity.imageVersion) }, t: { id: sid(c.id), en: c.name, logo: teamLogo(c.id, c.imageVersion) } };
  }).filter(x => x.v > 0);
  return { goals: pick(/^الأهداف$|هداف/), assists: pick(/صناع|تمريرات حاسمة|الأسيست|صناعة الأهداف/) };
}

// تفاصيل المباراة بالشكل الذي تقرؤه دوال التشكيلة والأحداث والإحصائيات
export function summary(g, st) {
  const mem = Object.fromEntries((g.members || []).map(p => [p.id, p]));
  const who = id => { const p = mem[id]; return p ? { displayName: p.name } : null; };
  const evs = (g.events || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const tally = {}; const add = (id, k) => { if (id == null) return; (tally[id] ??= {})[k] = (tally[id][k] || 0) + 1; };
  const keyEvents = [];
  for (const e of evs) {
    const n = e.eventType?.name || '', sub = e.eventType?.subTypeName || '', team = { id: sid(e.competitorId) }, clock = { displayValue: e.gameTimeDisplay || (e.gameTime ? e.gameTime + "'" : '') };
    const a = who(e.playerId), b = (e.extraPlayers || []).map(who).filter(Boolean);
    if (e.eventType?.id === 1 || /^هدف/.test(n)) {
      const og = /عكسي|ذاتي|في مرماه/.test(sub + n), pen = /جزاء/.test(sub + n), miss = /ضائع|أهدر|مهدر/.test(sub + n);
      if (miss) { keyEvents.push({ type: { type: 'penalty---missed' }, team, clock, participants: [a].filter(Boolean).map(x => ({ athlete: x })) }); continue; }
      add(e.playerId, og ? 'ownGoals' : 'totalGoals');
      keyEvents.push({ scoringPlay: !og, type: { type: og ? 'own-goal' : pen ? 'penalty---scored' : 'goal' }, team, clock, participants: [a, og ? null : b[0]].filter(Boolean).map(x => ({ athlete: x })) });
    } else if (/حمراء|طرد/.test(n) || e.eventType?.id === 3) { add(e.playerId, 'redCards'); keyEvents.push({ type: { type: 'red-card' }, team, clock, participants: [a].filter(Boolean).map(x => ({ athlete: x })) }); }
    else if (/صفراء/.test(n) || e.eventType?.id === 2) { add(e.playerId, 'yellowCards'); keyEvents.push({ type: { type: 'yellow-card' }, team, clock, participants: [a].filter(Boolean).map(x => ({ athlete: x })) }); }
    else if (e.eventType?.id === 1000 || /Substitution|تبديل/.test(n)) {
      if (e.playerId != null) (tally[e.playerId] ??= {}).in = true; if (e.extraPlayers?.[0] != null) (tally[e.extraPlayers[0]] ??= {}).out = true;
      keyEvents.push({ type: { type: 'substitution' }, team, clock, participants: [a, b[0]].filter(Boolean).map(x => ({ athlete: x })) });
    }
  }
  // التشكيلة: نرتب الأساسيين حسب الخط ثم الجانب، ونعطيهم رموز مراكز تحفظ هذا الترتيب في دالة lines
  const LINE = ['', 'G', 'CB', 'DM', 'CM', 'AM', 'F'];
  const roster = (c, h) => {
    const L = c.lineups; if (!L?.members?.length) return null;
    const ms = L.members.filter(x => x.status === 1 || x.status === 2).map(x => {
      const p = mem[x.id] || {}, t = tally[x.id] || {}, line = x.yardFormation?.line || 0;
      return { starter: x.status === 1, jersey: p.jerseyNumber ?? '', subbedIn: !!t.in || !!x.substitution && x.status === 2, subbedOut: !!t.out, side: x.yardFormation?.fieldSide ?? 50, line,
        position: { abbreviation: x.status === 1 ? LINE[Math.min(line, 6)] || 'M' : '' }, athlete: { displayName: p.name || '' },
        stats: Object.entries(t).filter(([k]) => !['in', 'out'].includes(k)).map(([name, value]) => ({ name, value })) };
    }).sort((a, b) => a.line - b.line || a.side - b.side);
    return { homeAway: h, formation: L.formation, roster: ms };
  };
  const rosters = [roster(g.homeCompetitor, 'home'), roster(g.awayCompetitor, 'away')].filter(Boolean);
  // الإحصائيات بأسمائها العربية من المصدر، بالترتيب الذي يعرضه
  const S = (st?.statistics || []), ids = [...new Set(S.map(x => x.id))];
  const WANT = [10, 3, 4, 24, 8, 19, 51, 41, 23, 12, 9, 1, 2];
  const rows365 = WANT.filter(id => ids.includes(id)).map(id => {
    const v = c => S.find(x => x.id === id && x.competitorId === c)?.value;
    return { n: S.find(x => x.id === id).name.replace(/[\u200e\u200f\u202a-\u202e]/g, ''), h: v(g.homeCompetitor.id), a: v(g.awayCompetitor.id) };
  }).filter(r => r.h != null && r.a != null);
  return { keyEvents, rosters, rows365, gameInfo: { venue: g.venue ? { fullName: g.venue.name } : null } };
}

// قائمة لاعبي الفريق
export function squad(j) {
  const s = j.squads?.[0]; if (!s) return [];
  const P = { 1: 'G', 2: 'D', 3: 'M', 4: 'F' };
  return (s.athletes || []).filter(a => P[a.position?.id]).map(a => ({ a: { displayName: a.name, photo: athLogo(a.id, a.imageVersion) }, no: a.jerseyNum, age: a.age, pos: P[a.position.id], role: a.formationPosition?.name || a.position?.name, s: {} }));
}
