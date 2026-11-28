'use strict';

// csdm — content-only front-end for gridflow.
// A .csdm file lists CSDM entities and relationships; everything visual
// (grid placement, relationship labels/styles, colours, legend, key) is derived
// here from CSDM semantics and emitted as ordinary gridflow source.
//
//   layout cross|tiers|row|lanes         (default cross; see place())
//   layout reach <delivery> <consumption>  (each 0-2; presets are shorthands)
//   theme dark|light                     (default dark)
//   linecolors domain|plain              (default domain: relationships take the
//                                         colour of their domain, as on the slides)
//   title "..." / subtitle "..."
//   <TYPE>[(ci class)] [id:] Name[, Name2] [Variant, ...]
//                                         e.g.  BA o365: O365 E5
//                                               SI ea: *EA Prod [Dev, QA]
//   <TYPE> [id:] "Name"[, "Name2"] ["Variant", ...]
//                                         quoted: commas and brackets inside
//                                         the quotes are text; #quot; is a `"`
//                                         and #<code>; any character
//   a -> b [: label override]
//   link <id> "<url>"                    clicking the box opens the url (http/https)

const TYPES = {
  BC: { title: 'Business Capability', domain: 'design' },
  BA: { title: 'Business Application', domain: 'design' },
  SI: { title: 'Service Instance', domain: 'delivery' },
  TMS: { title: 'Tech Mgmt Service', domain: 'delivery' },
  TMSO: { title: 'Tech Mgmt Service Offering', domain: 'offering' },
  DCG: { title: 'Dynamic CI Group', domain: 'offering' },
  CI: { title: 'Infrastructure CI', domain: 'delivery' },
  BSO: { title: 'Business Service Offering', domain: 'consumption' },
  BS: { title: 'Business Service', domain: 'consumption' },
  SP: { title: 'Service Portfolio', domain: 'consumption' },
};

// Relationship semantics keyed "FROM>TO". kind: rel | ref | map | strategic.
const RELS = {
  'BC>BA': { label: 'Provided by', kind: 'rel' },
  'BA>SI': { label: 'Consumes', kind: 'rel' },
  'BA>BA': { label: 'References', kind: 'ref' },
  'BSO>SI': { label: 'Depends On', kind: 'rel' },
  'BSO>BS': { label: 'References', kind: 'ref' },
  'TMSO>TMS': { label: 'References', kind: 'ref' },
  'TMSO>SI': { label: 'Contains', kind: 'rel' },
  'TMSO>DCG': { label: 'Contains', kind: 'rel' },
  'TMSO>CI': { label: 'Contains', kind: 'rel' },
  'DCG>CI': { label: 'Query based Contains', kind: 'rel' },
  'SI>CI': { label: '', kind: 'map' },
  'CI>CI': { label: '', kind: 'map' },
  'SI>SI': { label: 'Depends On', kind: 'rel' },
  // a service instance populated by a dynamic CI group
  'SI>DCG': { label: 'Contains', kind: 'rel' },
  'TMS>SP': { label: 'References', kind: 'ref' },
  'BS>SP': { label: 'References', kind: 'ref' },
  'BC>TMS': { label: 'Provided by::Provides', kind: 'strategic' },
  'BC>BS': { label: 'Provided by::Provides', kind: 'strategic' },
};

// Relationship names that mean a data flow (ServiceNow "Sends data to::Receives data from").
const DATA_FLOW = /^(sends data (to|from)|receives data from)\b/i;

const THEMES = {
  dark: {
    background: '#112c40 #204242',
    edge: '#e9ebed', map: '#69aeef', strategic: '#a974e8',
    lines: { delivery: '#f0ac45', consumption: '#73c26a' },
    domains: {
      design: ['#5dbfcd', '#8fd6e0'],
      delivery: ['#f0ac45', '#f6c983'],
      offering: ['#b88c44', '#d2ad72'],
      consumption: ['#73c26a', '#a3d99c'],
    },
    text: '#0b0b0b',
  },
  light: {
    background: null,
    edge: '#4a4a4a', map: '#2f80d1', strategic: '#8a4fd6',
    lines: { delivery: '#e2711d', consumption: '#169873' },
    domains: {
      design: ['#d6f0f4', '#2a9fb1'],
      delivery: ['#fbe3d4', '#e2711d'],
      offering: ['#f1e2c6', '#a87a2c'],
      consumption: ['#d9ede4', '#169873'],
    },
    text: '#33322e',
  },
};

const LEGEND = [
  ['Ideation and Strategy', '#f3dc4b'],
  ['Design and Planning', '#5dbfcd'],
  ['Build & Integration', '#e9707f'],
  ['Service Delivery', '#f0ac45'],
  ['Service Consumption', '#73c26a'],
];

function csdmError(msg, ln) {
  const e = new Error(ln ? `line ${ln}: ${msg}` : msg);
  e.gridflow = true;
  return e;
}

// Mermaid-style text escapes inside quotes: #quot; or a decimal code like #35;
const unescapeText = s => s.replace(/#(quot|\d+);/g, (_, c) => c === 'quot' ? '"' : String.fromCodePoint(+c));

// The text after `<TYPE> [id:]` when it starts with a quote: one or more quoted
// names (several = instances), then an optional [variant, ...] list whose items
// may be quoted too. Inside quotes nothing is special, so names straight from a
// CMDB ("Payroll, Benefits", "SAP [Prod]") stay one box with that name.
function parseQuotedName(s, ln) {
  let i = 0;
  const ws = () => { while (/\s/.test(s[i] || '')) i++; };
  const quoted = () => {
    const end = s.indexOf('"', i + 1);
    if (end < 0) throw csdmError(`unterminated quote in ${s}`, ln);
    const text = unescapeText(s.slice(i + 1, end));
    i = end + 1;
    return text;
  };
  const instances = [quoted()];
  for (ws(); s[i] === ','; ws()) {
    i++; ws();
    if (s[i] !== '"') throw csdmError(`expected a quoted name after "," in ${s}`, ln);
    instances.push(quoted());
  }
  let variants = [];
  if (s[i] === '[') {
    const items = [];
    for (i++, ws(); s[i] !== ']'; ws()) {
      if (i >= s.length) throw csdmError(`unterminated variant list in ${s}`, ln);
      if (s[i] === '"') items.push(quoted());
      else {
        const m = /^[^,\]"]*/.exec(s.slice(i));
        items.push(m[0].trim());
        i += m[0].length;
      }
      ws();
      if (s[i] === ',') i++;
      else if (s[i] !== ']' && i < s.length) throw csdmError(`expected "," or "]" in ${s}`, ln);
    }
    i++;
    variants = items.filter(Boolean);
    if (!variants.length) throw csdmError('empty variant list "[]"', ln);
  }
  ws();
  if (i < s.length) throw csdmError(`unexpected text after the quoted name: "${s.slice(i)}"`, ln);
  return { name: instances.join(', '), instances, variants };
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parseCsdm(source) {
  const opts = { reach: PRESETS.cross, lanes: false, theme: 'dark', linecolors: 'domain', title: null, subtitle: null, warnings: [] };
  const ents = new Map();
  const rels = [];
  const links = [];
  const typeAlt = Object.keys(TYPES).join('|');
  const entRe = new RegExp(`^(${typeAlt})(?:\\(([^)]*)\\))?\\s+(?:([a-z0-9][a-z0-9-]*):\\s*)?(.+)$`);

  source.split(/\r?\n/).forEach((raw, i) => {
    const ln = i + 1;
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    let m;
    if ((m = /^layout\s+(cross|tiers|row|lanes)$/.exec(line))) { opts.reach = PRESETS[m[1]]; opts.lanes = m[1] === 'lanes'; return; }
    if ((m = /^layout\s+reach\s+([0-2])\s+([0-2])$/.exec(line))) { opts.reach = [+m[1], +m[2]]; opts.lanes = false; return; }
    if ((m = /^orientation\s+(horizontal|vertical)$/.exec(line))) {
      // pre-`layout` spelling
      opts.reach = m[1] === 'vertical' ? PRESETS.tiers : PRESETS.cross;
      opts.lanes = false;
      opts.warnings.push(`line ${ln}: "orientation ${m[1]}" is deprecated; use "layout ${m[1] === 'vertical' ? 'tiers' : 'cross'}"`);
      return;
    }
    if (/^layout\b/.test(line)) throw csdmError(`layout must be cross, tiers, row, lanes or "reach <0-2> <0-2>"`, ln);
    if ((m = /^theme\s+(dark|light)$/.exec(line))) { opts.theme = m[1]; return; }
    if ((m = /^linecolors\s+(domain|plain)$/.exec(line))) { opts.linecolors = m[1]; return; }
    if ((m = /^(title|subtitle)\s+"([^"]*)"$/.exec(line))) { opts[m[1]] = unescapeText(m[2]); return; }
    if ((m = /^([a-z0-9][a-z0-9-]*)\s*->\s*([a-z0-9][a-z0-9-]*)\s*(?::\s*(.+))?$/.exec(line))) {
      rels.push({ from: m[1], to: m[2], label: m[3] ? m[3].trim() : null, ln });
      return;
    }
    if ((m = /^link\s+([a-z0-9][a-z0-9-]*)\s+"([^"]*)"$/.exec(line))) {
      const url = unescapeText(m[2]);
      // only web links: a model can arrive in a shared link, and a javascript:
      // url would run on whatever page draws it
      if (!/^https?:\/\/[^\s]+$/i.test(url)) throw csdmError(`link: only http and https urls, not "${url}"`, ln);
      links.push({ id: m[1], url, ln });
      return;
    }
    if ((m = entRe.exec(line))) {
      let name = m[4].trim();
      let variants = [];
      let instances;
      if (name.startsWith('"')) ({ name, instances, variants } = parseQuotedName(name, ln));
      else {
        // trailing [A, B]: variants of this entity (environments, locations)
        const vm = /^(.*?)\s*\[([^\]]*)\]$/.exec(name);
        if (vm) {
          name = vm[1].trim();
          variants = vm[2].split(',').map(v => v.trim()).filter(Boolean);
          if (!variants.length) throw csdmError('empty variant list "[]"', ln);
        }
        instances = name.split(/\s*,\s*/);
      }
      const id = m[3] || slug(name);
      if (ents.has(id)) throw csdmError(`duplicate id "${id}" — give one of them an explicit id ("${m[1]} myid: ${name}")`, ln);
      ents.set(id, { id, type: m[1], ciClass: m[2] ? unescapeText(m[2]) : null, name, instances, variants, order: ents.size, ln });
      return;
    }
    throw csdmError(`unrecognised line: "${line}"`, ln);
  });

  for (const r of rels) {
    for (const id of [r.from, r.to]) {
      if (!ents.has(id)) throw csdmError(`unknown entity "${id}"`, r.ln);
    }
    const a = ents.get(r.from), b = ents.get(r.to);
    let sem = RELS[`${a.type}>${b.type}`];
    if (!sem && RELS[`${b.type}>${a.type}`]) {
      // written against the CSDM direction: flip it
      [r.from, r.to] = [r.to, r.from];
      sem = RELS[`${b.type}>${a.type}`];
    }
    r.sem = sem || { label: '', kind: 'rel', unknown: true };
    // data flows ("Sends data to::Receives data from") have their own line
    // style on the reference slides, whatever the two types are
    if (r.label && DATA_FLOW.test(r.label)) r.sem = { label: r.label, kind: 'data' };
  }
  for (const l of links) {
    if (!ents.has(l.id)) throw csdmError(`unknown entity "${l.id}"`, l.ln);
    ents.get(l.id).href = l.url;
  }
  return { opts, ents, rels };
}

// --- placement ---------------------------------------------------------------
//
// Every slide in the reference deck keeps the same skeleton: business
// applications (and capabilities) above their service instances, tech
// offerings to the LEFT of what they contain, business offerings to the RIGHT,
// infrastructure below. What varies is how far each side's chain runs sideways
// before it turns downward:
//
//   Tech Mgmt Service <- Tech Mgmt Offering <- [Service Instance] -> Business Offering -> Business Service
//
// `reach` is that distance per side, [delivery, consumption], each 0..2:
//   2  both boxes beside the instance row
//   1  the offering beside the instance, its service stacked below it
//   0  the offering one tier below the instance, its service below that
// Presets: cross = 2 1 (most slides), tiers = 0 0, row = 2 2.
// With consumption reach 2 and several instances, the application stacks become
// rows instead of columns (applications left of their instance), mirroring `tiers`.
// `lanes` is reach 2 2 without that switch: application stacks stay columns, so
// every type keeps a lane of its own, and portfolios cap their service's lane
// from above (the basic-diagram slides 15, 16, 67, 68).
//
// Everything else is derived: positions follow the median of already-placed
// neighbours. Portfolios continue their service's direction.

const PRESETS = { cross: [2, 1], tiers: [0, 0], row: [2, 2], lanes: [2, 2] };

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

function place(model) {
  const { ents, rels, opts } = model;
  const [dReach, cReach] = opts.reach;
  const adj = new Map([...ents.keys()].map(id => [id, []]));
  for (const r of rels) {
    adj.get(r.from).push(r.to);
    adj.get(r.to).push(r.from);
  }
  const order = [...ents.values()].sort((a, b) => a.order - b.order);
  const ofType = (...ts) => order.filter(e => ts.includes(e.type));
  const nbrs = (e, ...ts) => adj.get(e.id).map(id => ents.get(id)).filter(n => !ts.length || ts.includes(n.type));

  const cells = new Map(); // "row|col" -> id
  const pos = new Map(); // id -> {row, col}
  const free = (r, c) => !cells.has(`${r}|${c}`);
  const occupy = (e, r, c) => { cells.set(`${r}|${c}`, e.id); pos.set(e.id, { row: r, col: c }); };
  const placedCols = list => list.map(n => pos.get(n.id)).filter(Boolean).map(p => p.col);
  const placedRows = list => list.map(n => pos.get(n.id)).filter(Boolean).map(p => p.row);
  const cols = () => [...pos.values()].map(p => p.col);
  const rows = () => [...pos.values()].map(p => p.row);
  const nextCol = () => (pos.size ? Math.max(...cols()) + 1 : 0);

  // nearest free column in a row (ties go right), optionally bounded
  const putInRow = (e, row, want, lo = -Infinity, hi = Infinity) => {
    for (let d = 0; ; d++) {
      for (const c of d ? [want + d, want - d] : [want]) {
        if (c >= lo && c <= hi && free(row, c)) return occupy(e, row, c);
      }
      if (want + d > hi && want - d < lo) throw new Error('csdm: no free cell');
    }
  };
  // nearest free row in a column at or below `min`, preferring `want`
  const putInCol = (e, col, want, min = 0) => {
    want = Math.max(want, min);
    for (let d = 0; ; d++) {
      for (const r of d ? [want + d, want - d] : [want]) {
        if (r >= min && free(r, col)) return occupy(e, r, col);
      }
    }
  };
  // shelf rows: try the preferred row near `want`, then the rows below it
  const putOnShelf = (e, row, want, lo, hi) => {
    for (let r = row; ; r++) {
      for (let d = 0; d <= 2; d++) {
        for (const c of d ? [want + d, want - d] : [want]) {
          if (c >= lo && c <= hi && free(r, c)) return occupy(e, r, c);
        }
      }
    }
  };
  const colWant = (e, fallback, ...ts) => { const m = median(placedCols(nbrs(e, ...ts))); return m === null ? fallback : m; };
  const rowWant = (e, fallback, ...ts) => { const m = median(placedRows(nbrs(e, ...ts))); return m === null ? fallback : m; };
  const lowest = list => { const r = placedRows(list); return r.length ? Math.max(...r) : null; };

  // When consumption runs fully sideways (reach 2) every application stack
  // becomes a row: instances stack vertically and applications sit to their
  // left (slides 37, 55). Otherwise stacks are columns: instances share one row
  // with applications above them.
  const stackRows = !opts.lanes && cReach === 2 && ofType('SI').length > 1;
  const BC = 0, BA = 1, SI = 2;

  // Keep SIs owned by the same BA contiguous (preserving first-seen order so
  // hand-authored slides stay in their intended order while scrambled exports
  // don't interleave unrelated instances inside one application).
  const orderedSIs = (() => {
    const raw = ofType('SI');
    const baOf = si => { const bas = nbrs(si, 'BA'); return bas.length === 1 ? bas[0].id : null; };
    const seen = new Set();
    const out = [];
    for (const si of raw) {
      if (seen.has(si.id)) continue;
      seen.add(si.id);
      out.push(si);
      const ba = baOf(si);
      if (ba) {
        for (const other of raw) {
          if (!seen.has(other.id) && baOf(other) === ba) { seen.add(other.id); out.push(other); }
        }
      }
    }
    return out;
  })();

  // --- app zone ---
  if (stackRows) {
    orderedSIs.forEach((e, i) => occupy(e, SI + i, 0));
    for (const e of ofType('BA')) {
      const own = placedRows(nbrs(e, 'SI'));
      if (own.length) putInCol(e, -1, median(own), SI);
      else putInRow(e, BA, -1); // platform host: above the applications that reference it, below BC
    }
  } else {
    orderedSIs.forEach((e, i) => occupy(e, SI, i));
    // applications sit over their own instance; a platform host (no instance of
    // its own) sits over the applications that reference it, or beside sibling
    // applications sharing a Business Capability
    const bas = ofType('BA');
    const withSi = bas.filter(e => placedCols(nbrs(e, 'SI')).length);
    const withoutSi = bas.filter(e => !placedCols(nbrs(e, 'SI')).length);
    for (const e of withSi) putInRow(e, BA, median(placedCols(nbrs(e, 'SI'))));
    for (const e of withoutSi) {
      const direct = median(placedCols(nbrs(e, 'BA', 'SI')));
      const viaBc = median(placedCols(nbrs(e, 'BC').flatMap(bc => nbrs(bc, 'BA'))));
      putInRow(e, BA, direct !== null ? direct : viaBc !== null ? viaBc : nextCol(), 0);
    }
  }
  const appLo = 0;
  const appHi = Math.max(0, nextCol() - 1);

  // --- no instances at all (e.g. end-user software, slide 61): the business
  // offerings anchor the columns, services and portfolios go below them ---
  const noInstances = ofType('SI').length === 0;
  if (noInstances) {
    const seeds = ofType('BSO').length ? ofType('BSO') : ofType('BS');
    const seedRow = ofType('BSO').length ? SI + 1 : SI + 2;
    seeds.forEach((e, i) => occupy(e, seedRow, i));
    for (const e of ofType('BS').filter(b => !pos.has(b.id))) putInRow(e, SI + 2, colWant(e, nextCol(), 'BSO'));
    for (const e of ofType('SP').filter(sp => nbrs(sp, 'BS').length)) putInRow(e, SI + 3, colWant(e, nextCol(), 'BS'));
  }

  // --- consumption, reach 0: offerings tier under their instance, then down ---
  if (cReach === 0 && !noInstances) {
    for (const e of ofType('BSO')) putInRow(e, SI + 1, colWant(e, nextCol(), 'SI'));
    for (const e of ofType('BS')) putInRow(e, SI + 2, colWant(e, nextCol(), 'BSO'));
    for (const e of ofType('SP').filter(sp => nbrs(sp, 'BS').length)) putInRow(e, SI + 3, colWant(e, nextCol(), 'BS'));
  }

  // --- infrastructure: below the instances (and below a stacked consumption tier) ---
  const ciTop = (cReach === 0 || stackRows || noInstances) && pos.size ? Math.max(...rows()) + 1 : SI + 1;
  // Service mapping runs downward on the reference slides: each hop from the
  // instance (app -> server -> database -> switch ...) is one row lower, and
  // CIs at the same depth spread sideways under their parent. A hop between
  // two CIs of the same named class (app -> app) is a peer link and stays level.
  const depth = new Map();
  const mapRels = rels.filter(r => r.sem.kind === 'map' || ents.get(r.to).type === 'CI');
  const peer = (a, b) => a.type === 'CI' && b.type === 'CI' && Boolean(a.ciClass) && a.ciClass === b.ciClass;
  const frontier = ofType('SI').map(e => e.id);
  frontier.forEach(id => depth.set(id, 0));
  while (frontier.length) {
    const id = frontier.shift();
    for (const r of mapRels) {
      if (r.from !== id || ents.get(r.to).type !== 'CI') continue;
      const d = depth.get(id) + (peer(ents.get(id), ents.get(r.to)) ? 0 : 1);
      if (depth.has(r.to) && depth.get(r.to) <= d) continue;
      depth.set(r.to, d);
      frontier.push(r.to);
    }
  }
  const parentsOf = e => mapRels.filter(r => r.to === e.id && depth.has(r.from) && depth.get(r.from) <= (depth.get(e.id) ?? Infinity) && r.from !== e.id)
    .map(r => ents.get(r.from));
  const mean = xs => xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  // Place reachable CIs depth by depth. Within a depth, if roots head multi-hop
  // peer chains (e.g. fiori -> backend -> hana), keep each chain contiguous;
  // otherwise place all non-peer roots first (sorted by mean parent column) so
  // single-hop peer leaves (e.g. front-end -> network-gear) never steal another
  // root's column directly under its parent.
  const reachableCis = ofType('CI').filter(e => depth.has(e.id));
  const maxDepth = reachableCis.length ? Math.max(...reachableCis.map(e => depth.get(e.id))) : 0;
  for (let d = 1; d <= maxDepth; d++) {
    const level = reachableCis.filter(e => depth.get(e.id) === d);
    const inLevel = new Set(level.map(e => e.id));
    const peerChildren = id => mapRels
      .filter(r => r.from === id && inLevel.has(r.to) && r.to !== id)
      .map(r => ents.get(r.to));
    const hasPeerChain = level.some(e => peerChildren(e.id).some(ch => peerChildren(ch.id).length > 0));
    const roots = level.filter(e => parentsOf(e).some(p => depth.get(p.id) < d));
    const placeNode = e => {
      if (pos.has(e.id)) return;
      const want = median(placedCols(parentsOf(e)));
      putInRow(e, ciTop + d - 1, want === null ? colWant(e, appLo, 'SI', 'CI') : want);
    };
    const placeChain = e => {
      if (pos.has(e.id)) return;
      placeNode(e);
      for (const ch of peerChildren(e.id)) placeChain(ch);
    };
    if (hasPeerChain) {
      for (const e of roots) placeChain(e);
      for (const e of level) placeChain(e);
    } else {
      for (const e of roots) placeNode(e);
      // Place remaining peers in topological order (parents before children)
      let rest = level.filter(e => !pos.has(e.id));
      while (rest.length) {
        const ready = rest.filter(e => parentsOf(e).some(p => pos.has(p.id)));
        const batch = ready.length ? ready : [rest[0]];
        for (const e of batch) placeNode(e);
        rest = rest.filter(e => !pos.has(e.id));
      }
    }
  }
  const cis = ofType('CI');
  // Dynamic CI groups an instance links to (it depends on them, or one
  // populates it) belong to its downward tree like its mapped CIs: side by side
  // in the tier below the instance, each group's members underneath it. Groups
  // that hang off tech offerings only stay on the delivery side, as on the
  // reference slides.
  const instanceGroups = ofType('DCG').filter(g => nbrs(g, 'SI').length);
  const dcgMembers = g => nbrs(g, 'CI').filter(c => !pos.has(c.id) && nbrs(c).every(n => n.type === 'DCG'));
  const byWantCol = new Map();
  for (const g of instanceGroups) {
    const want = median(placedCols(nbrs(g, 'SI')));
    const key = want === null ? appLo : want;
    if (!byWantCol.has(key)) byWantCol.set(key, []);
    byWantCol.get(key).push(g);
  }
  const blockFree = (r, c0, span, withBelow) => {
    for (let k = 0; k < span; k++) {
      if (!free(r, c0 + k)) return false;
      if (withBelow && !free(r + 1, c0 + k)) return false;
    }
    return true;
  };
  const findBlock = (r, center, span, withBelow) => {
    const start0 = center - Math.floor((span - 1) / 2);
    for (let d = 0; ; d++) {
      for (const c0 of d ? [start0 + d, start0 - d] : [start0]) {
        if (blockFree(r, c0, span, withBelow)) return c0;
      }
    }
  };
  for (const [wantCol, groupList] of [...byWantCol.entries()].sort((a, b) => a[0] - b[0])) {
    // a group a tech offering also links to goes first: nearest the delivery
    // side on the left, so the offering's line comes in from the side rather
    // than merging into the instance's lines from above
    const own = groupList.sort((a, b) => (nbrs(b, 'TMSO').length > 0) - (nbrs(a, 'TMSO').length > 0) || a.order - b.order);
    const spans = own.map(g => Math.max(1, dcgMembers(g).length));
    const totalSpan = spans.reduce((a, b) => a + b, 0);
    const hasMembers = own.some(g => dcgMembers(g).length > 0);
    let cursor = findBlock(ciTop, wantCol, totalSpan, hasMembers);
    own.forEach((g, i) => {
      const sp = spans[i];
      const members = dcgMembers(g);
      occupy(g, ciTop, cursor + Math.floor((sp - 1) / 2));
      members.forEach((ci, k) => occupy(ci, ciTop + 1, cursor + k));
      cursor += sp;
    });
  }
  // CIs only reachable via groups or other CIs: shelf below the mapped tree
  const treeBottom = Math.max(ciTop - 1, ...cis.filter(e => pos.has(e.id)).map(e => pos.get(e.id).row));
  let pending = ofType('CI').filter(e => !pos.has(e.id));
  // CIs that hang off offerings or services instead of an instance (laptops an
  // offering depends on, a computer software is installed on): when there are
  // no instances, they anchor the SI tier above BSO/TMSO instead of colliding
  // with the BS tier below BSO; otherwise one row below what points at them.
  for (const e of pending) {
    const others = nbrs(e).filter(n => n.type !== 'CI' && n.type !== 'DCG' && pos.has(n.id));
    if (!others.length || placedCols(nbrs(e, 'SI', 'CI')).length) continue;
    const targetRow = noInstances ? SI : median(placedRows(others)) + 1;
    putInRow(e, targetRow, median(placedCols(others)));
  }
  pending = pending.filter(e => !pos.has(e.id));
  // A group's members sit in the group's row (the group is placed later, in
  // the row of its members): members of different groups get a shelf row each,
  // or their groups would all want the same row and stack up around it.
  const groupKey = e => {
    const n = nbrs(e);
    return n.length && n.every(x => x.type === 'DCG') ? n.map(x => x.id).sort().join('|') : null;
  };
  const groupShelf = new Map(); // group key -> its shelf row, below the first
  while (pending.length) {
    const ready = pending.filter(e => placedCols(nbrs(e, 'SI', 'CI')).length);
    for (const e of ready.length ? ready : [pending[0]]) {
      const key = groupKey(e);
      if (key !== null && !groupShelf.has(key)) groupShelf.set(key, treeBottom + 1 + groupShelf.size);
      putOnShelf(e, key === null ? treeBottom + 1 : groupShelf.get(key), colWant(e, appLo, 'SI', 'CI'), appLo, Math.max(appHi, appLo + 2));
    }
    pending = pending.filter(e => !pos.has(e.id));
  }
  const lo = Math.min(...cols());
  const hi = Math.max(...cols());

  // --- consumption, reach 1-2: flank to the right of the app zone ---
  const parentOrder = (e, pType) => {
    const ps = nbrs(e, pType);
    return ps.length ? Math.min(...ps.map(p => p.order)) : Infinity;
  };
  const avgRowWant = (e, fallback, ...ts) => {
    const m = mean(placedRows(nbrs(e, ...ts)));
    return m === null ? fallback : m;
  };
  const byRowWant = (list, fallback, groupType, ...ts) => [...list].sort((a, b) =>
    rowWant(a, fallback, ...ts) - rowWant(b, fallback, ...ts)
    || avgRowWant(a, fallback, ...ts) - avgRowWant(b, fallback, ...ts)
    || (groupType ? parentOrder(a, groupType) - parentOrder(b, groupType) : 0)
    || a.order - b.order);
  if (cReach > 0 && !noInstances) {
    const bsoCol = hi + 1;
    for (const e of byRowWant(ofType('BSO'), SI, 'BS', 'SI')) putInCol(e, bsoCol, rowWant(e, SI, 'SI'), SI);
    if (cReach === 2) {
      for (const e of byRowWant(ofType('BS'), SI, null, 'BSO')) putInCol(e, bsoCol + 1, rowWant(e, SI, 'BSO'), SI);
    } else {
      // service stacked under its offering(s), same column
      for (const e of byRowWant(ofType('BS'), SI + 1, null, 'BSO')) {
        const under = lowest(nbrs(e, 'BSO'));
        putInCol(e, bsoCol, under === null ? SI + 1 : under + 1, SI + 1);
      }
    }
    for (const e of ofType('SP').filter(sp => nbrs(sp, 'BS').length)) {
      const bs = nbrs(e, 'BS').find(n => pos.has(n.id));
      const p = bs ? pos.get(bs.id) : { row: SI, col: bsoCol };
      if (opts.lanes) putInCol(e, p.col, BA, 0);
      else if (cReach === 2) putInCol(e, p.col + 1, p.row, SI);
      else putInCol(e, p.col, p.row + 1, p.row + 1);
    }
  }

  // --- delivery: flank to the left of everything placed so far ---
  const dcgs = ofType('DCG').filter(e => !pos.has(e.id));
  if (dReach > 0) {
    const dcgCol = lo - 1;
    const tmsoCol = lo - (dcgs.length ? 2 : 1);
    // Prefer placing a DCG at or above its members' row rather than below them
    const putDcgInCol = (e, col, want, min) => {
      want = Math.max(want, min);
      for (let d = 0; ; d++) {
        for (const r of d ? [want - d, want + d] : [want]) {
          if (r >= min && free(r, col)) return occupy(e, r, col);
        }
      }
    };
    for (const e of byRowWant(dcgs, SI + 1, null, 'CI')) putDcgInCol(e, dcgCol, rowWant(e, SI + 1, 'CI'), SI);
    for (const e of byRowWant(ofType('TMSO'), SI, 'TMS', 'SI', 'CI', 'DCG')) {
      putInCol(e, tmsoCol, rowWant(e, SI, 'SI', 'CI', 'DCG'), SI);
      // reach 1: a service owned by this offering alone goes straight under it
      if (dReach === 1) {
        for (const t of nbrs(e, 'TMS')) {
          if (!pos.has(t.id) && nbrs(t, 'TMSO').length === 1) putInCol(t, tmsoCol, pos.get(e.id).row + 1, pos.get(e.id).row + 1);
        }
      }
    }
    if (dReach === 2) {
      for (const e of byRowWant(ofType('TMS'), SI, null, 'TMSO')) putInCol(e, tmsoCol - 1, rowWant(e, SI, 'TMSO'), SI);
    } else {
      for (const e of byRowWant(ofType('TMS').filter(t => !pos.has(t.id)), SI + 1, null, 'TMSO')) {
        const under = lowest(nbrs(e, 'TMSO'));
        putInCol(e, tmsoCol, under === null ? SI + 1 : under + 1, SI + 1);
      }
    }
  } else {
    // offerings tier. A tech offering sits directly under the leftmost
    // instance it contains when nothing else hangs below that instance (no
    // business offering, no mapped CIs) — slides 19, 21, 33, 35, 51. Otherwise
    // it takes its own column left of the app zone (slides 27, 29).
    const hangsBelow = si => rels.some(r =>
      (r.to === si.id && ents.get(r.from).type === 'BSO') ||
      (r.from === si.id && ents.get(r.to).type === 'CI'));
    const leftZone = [];
    for (const e of ofType('TMSO')) {
      const sis = nbrs(e, 'SI').filter(n => pos.has(n.id));
      const first = sis.sort((a, b) => pos.get(a.id).col - pos.get(b.id).col)[0];
      const p = first && pos.get(first.id);
      if (p && !hangsBelow(first) && free(p.row + 1, p.col)) occupy(e, p.row + 1, p.col);
      else leftZone.push(e);
    }
    // Order leftZone offerings by their target column (leftmost target on the
    // left, rightmost closest to the app zone) and pack flush against the
    // leftmost occupied cell in rows SI+1..SI+2.
    leftZone.sort((a, b) => colWant(a, appLo, 'SI', 'CI', 'DCG') - colWant(b, appLo, 'SI', 'CI', 'DCG') || a.order - b.order);
    const tierCols = [...pos.values()].filter(p => p.row === SI + 1 || p.row === SI + 2).map(p => p.col);
    const leftEdge = Math.min(appLo, ...(tierCols.length ? tierCols : [appLo]));
    const left = leftEdge - leftZone.length;
    leftZone.forEach((e, k) => occupy(e, SI + 1, left + k));
    for (const e of ofType('TMS')) {
      const under = placedCols(nbrs(e, 'TMSO'));
      const inApp = under.length && Math.min(...under) >= leftEdge;
      if (inApp) putInRow(e, SI + 2, median(under));
      else putInRow(e, SI + 2, colWant(e, left, 'TMSO'), -Infinity, leftEdge - 1);
    }
    for (const e of dcgs) {
      const ciRow = median(placedRows(nbrs(e, 'CI')));
      putInRow(e, ciRow === null ? SI + 3 : ciRow, colWant(e, left, 'TMSO'), -Infinity, leftEdge - 1);
    }
  }
  for (const e of ofType('SP').filter(sp => !pos.has(sp.id) && nbrs(sp, 'TMS').length)) {
    const tms = nbrs(e, 'TMS').find(n => pos.has(n.id));
    const p = tms ? pos.get(tms.id) : { row: SI, col: lo - 1 };
    if (dReach === 2) putInCol(e, p.col - 1, p.row, SI);
    else putInCol(e, p.col, p.row + 1, p.row + 1);
  }

  // --- capabilities: above their applications, else above whatever they are
  // strategically linked to (business or tech services) ---
  for (const e of ofType('BC')) {
    const viaBA = placedCols(nbrs(e, 'BA'));
    const any = placedCols(nbrs(e));
    const want = median(viaBA.length ? viaBA : any);
    putInRow(e, BC, want === null ? nextCol() : want);
  }

  // anything of an unexpected shape that is still unplaced: match its type's tier
  const fallbackRow = type => {
    const peers = placedRows(ofType(type));
    if (peers.length) return median(peers);
    if (type === 'SP') return cReach === 0 ? SI + 3 : SI + 2;
    if (type === 'BS' || type === 'TMS') return SI + 2;
    return SI + 1;
  };
  for (const e of order) if (!pos.has(e.id)) putInRow(e, fallbackRow(e.type), nextCol());

  // normalise to a 0-based grid
  const minC = Math.min(...cols());
  for (const p of pos.values()) p.col -= minC;
  return pos;
}

// --- emit gridflow -----------------------------------------------------------

// Text goes into gridflow inside quotes, where `"` would end it and `|` splits
// a box's title from its name: spell those (and `#`) as gridflow entity codes.
const q = s => s.replace(/#/g, '#35;').replace(/"/g, '#quot;').replace(/\|/g, '#124;');

function compileCsdm(source) {
  const model = parseCsdm(source);
  const { opts, ents, rels } = model;
  const theme = THEMES[opts.theme];
  const pos = place(model);
  const warnings = [...opts.warnings, ...rels.filter(r => r.sem.unknown).map(r =>
    `line ${r.ln}: no CSDM relationship known for ${ents.get(r.from).type} -> ${ents.get(r.to).type}; drawn unlabeled`)];
  const stacked = opts.reach[0] === 0 && opts.reach[1] === 0;
  const grid = [];
  for (const [id, p] of pos) (grid[p.row] = grid[p.row] || [])[p.col] = id;
  const nCols = Math.max(...grid.filter(Boolean).map(r => r.length));

  const out = ['# generated by csdm.js — edit the .csdm source, not this file'];
  if (theme.background) out.push(`background ${theme.background}`);
  if (opts.title) out.push(`title "${q(opts.title)}"`);
  // `|` in a subtitle starts a new line, so it stays as it is
  if (opts.subtitle) out.push(`subtitle "${q(opts.subtitle).replace(/#124;/g, '|')}"`);
  out.push('font 11', 'box 112', stacked ? 'gap 56 56' : 'gap 74 56');

  // legend: only domains present
  const usedDomains = new Set([...ents.values()].map(e => TYPES[e.type].domain));
  const domainLegend = { design: 1, delivery: 3, offering: 3, consumption: 4 };
  const legendIdx = new Set([...usedDomains].map(d => domainLegend[d]));
  out.push('legend "Domains"');
  LEGEND.forEach(([t, c], i) => { if (legendIdx.has(i)) out.push(`legend "${t}" ${c}`); });

  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] || [];
    const cells = [];
    for (let c = 0; c < nCols; c++) {
      const id = row[c];
      if (!id) { cells.push('.'); continue; }
      const e = ents.get(id);
      const title = e.type === 'CI' && e.ciClass ? e.ciClass : TYPES[e.type].title;
      cells.push(`${id}["${q(title)}|${q(e.name)}"]`);
    }
    if (cells.every(c => c === '.')) continue;
    out.push('row ' + cells.join(' '));
  }

  // edge styles + key: only kinds present
  const kinds = new Set(rels.map(r => r.sem.kind));
  out.push(`linkclass rel stroke=${theme.edge}`);
  out.push(`linkclass rel-delivery stroke=${theme.lines.delivery}`);
  out.push(`linkclass rel-consumption stroke=${theme.lines.consumption}`);
  out.push(`linkclass ref stroke=${theme.edge} dashed=yes`);
  out.push(`linkclass data stroke=${theme.edge} dash=dashdot`);
  out.push(`linkclass map stroke=${theme.map}`);
  out.push(`linkclass strategic stroke=${theme.strategic} both=yes`);
  if (kinds.has('strategic')) out.push('key "Strategic Relationship (Provides)" strategic');
  if (kinds.has('rel')) out.push('key "Relationship" rel');
  if (kinds.has('map')) out.push('key "Service Mapping" map');
  if (kinds.has('ref')) out.push('key "References" ref');
  if (kinds.has('data')) out.push('key "Sends data to" data');

  const instanceGroup = id => ents.get(id).type === 'DCG' &&
    rels.some(r => (r.from === id && ents.get(r.to).type === 'SI') || (r.to === id && ents.get(r.from).type === 'SI'));

  // Strategic edges go around the outside, on the side their far end sits.
  const center = (nCols - 1) / 2;
  // Edges route in declaration order, and earlier edges claim the best ports:
  // main relationships and mappings first, references next, strategic last.
  const rank = { rel: 0, map: 1, ref: 2, data: 2, strategic: 3 };
  const routed = [...rels].sort((x, y) => rank[x.sem.kind] - rank[y.sem.kind] || x.ln - y.ln);
  for (const r of routed) {
    const a = r.from, b = r.to;
    const label = r.label !== null ? r.label : r.sem.label;
    const lab = label ? ` : ${label}` : '';
    const k = r.sem.kind;
    const op = k === 'ref' ? '-.->' : k === 'strategic' ? '<-->' : '-->';
    let attrs = k;
    if (k === 'rel' && opts.linecolors === 'domain') attrs = relLineClass(ents.get(r.from), ents.get(r.to));
    if (k === 'strategic') {
      attrs += ` via=${pos.get(r.to).col <= center ? 'left' : 'right'} exit=bottom`;
    }
    // A group an instance links to, which a tech offering also contains: the
    // offering's "Contains" and the instance's line look alike, so they would
    // merge into one trunk with two labels. A lane of their own keeps them apart.
    if (ents.get(a).type === 'TMSO' && instanceGroup(b)) attrs += ' lane=offering';
    out.push(`${a} ${op} ${b}${lab} {${attrs}}`);
  }

  for (const e of ents.values()) if (e.href) out.push(`link ${e.id} "${q(e.href)}"`);

  // variants: labelled back cards (environments, locations)
  for (const e of ents.values()) {
    if (e.variants.length) out.push(`variants ${e.id} ${e.variants.map(v => `"${q(v)}"`).join(' ')}`);
  }

  // stacks for multi-instance entities
  const stacks = [...ents.values()].filter(e => e.instances.length > 1).map(e => e.id);
  if (stacks.length) out.push('stack ' + stacks.join(' '));

  // classes by domain
  const byDomain = {};
  for (const e of ents.values()) (byDomain[TYPES[e.type].domain] = byDomain[TYPES[e.type].domain] || []).push(e.id);
  for (const [d, ids] of Object.entries(byDomain)) {
    const [fill, stroke] = theme.domains[d];
    out.push(`class ${d} fill=${fill} stroke=${stroke} text=${theme.text} ${ids.join(' ')}`);
  }
  return { gf: out.join('\n') + '\n', warnings };
}

// Relationship line colour by domain (slides 41, 43, 56): consumption-side
// relationships (business offering -> instance) are green, relationships inside
// Delivery (offering contains instance/CI, instance -> instance, group -> CI)
// are orange, anything from the Design side (Consumes, Provided by) stays plain.
const DELIVERY = new Set(['SI', 'TMS', 'TMSO', 'DCG', 'CI']);
function relLineClass(from, to) {
  if (TYPES[from.type].domain === 'consumption') return 'rel-consumption';
  if (DELIVERY.has(from.type) && DELIVERY.has(to.type)) return 'rel-delivery';
  return 'rel';
}

module.exports = { compileCsdm, parseCsdm, TYPES, RELS };
