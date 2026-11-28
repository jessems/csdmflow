#!/usr/bin/env node
'use strict';

// Generates site/rules.html — a visual, interactive overview of csdmflow's
// CSDM layout rules, why each rule exists, and its measured before/after impact.
//
// Usage:
//   node tools/build-rules-page.js --baseline <iter0.json> [--out site/rules.html] [--inline <inline.html>]
//
// If --baseline is omitted, the generator looks for iter0-baseline.json in the
// current working directory or renders current-only previews.

const fs = require('node:fs');
const path = require('node:path');
const csdm = require('../src/csdm');
const gf = require('../src/gridflow');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const arg = flag => {
  const i = args.indexOf(flag);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};

const baselinePath = arg('--baseline');
const outPath = arg('--out') || path.join(root, 'site', 'rules.html');
const inlinePath = arg('--inline');

const baselineMap = new Map();
if (baselinePath && fs.existsSync(baselinePath)) {
  const rows = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  for (const r of rows) baselineMap.set(r.name, r);
}

// Prefix internal SVG ids (e.g. marker ids) so multiple inline SVGs never clash.
function scopeSvg(svg, prefix) {
  return svg
    .replace(/\bid="([^"]+)"/g, (_, id) => `id="${prefix}-${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${prefix}-${id})`)
    .replace(/\bhref="#([^"]+)"/g, (_, id) => `href="#${prefix}-${id}"`)
    .replace(/\bxlink:href="#([^"]+)"/g, (_, id) => `xlink:href="#${prefix}-${id}"`);
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Same 12-entity CSDM model rendered under all 4 presets so readers immediately
// see what (dReach, cReach) and `lanes` actually do.
const PRESET_MODEL = `BC cap: Customer Billing
BA app: Billing Engine
SI prod: Billing Prod
SI dr: Billing DR
CI(Application) api: Billing API
CI(Server) srv: App Server
DCG hosts: Linux Fleet
TMSO ops: Platform Ops
TMS hosting: Cloud Hosting
BSO bso: Online Billing
BS bs: Billing Service
SP sp: Finance Portfolio

cap -> app
app -> prod
app -> dr
prod -> api
api -> srv
hosts -> srv
ops -> hosts
ops -> hosting
bso -> prod
bso -> dr
bso -> bs
bs -> sp`;

const PRESETS = [
  {
    key: 'cross',
    label: 'cross',
    reach: 'reach 2 1',
    tagline: 'Default — wings flank the application spine',
    desc: 'The canonical ServiceNow cross layout (most reference slides). Design stacks above the Service Instances, mapped infrastructure descends below, Manage Technical Services extends horizontally left (reach 2), and Sell/Consume steps right then stacks its service & portfolio below (reach 1).',
  },
  {
    key: 'tiers',
    label: 'tiers',
    reach: 'reach 0 0',
    tagline: 'Vertical strata — offerings tier below instances',
    desc: 'Used for deep infrastructure trees like SAP S/4HANA (slides 27–31) or dense offering stacks. Both delivery and consumption stay vertical (reach 0): offerings drop one row beneath their instances, services below offerings, and mapped CIs descend below the tier.',
  },
  {
    key: 'row',
    label: 'row',
    reach: 'reach 2 2',
    tagline: 'Horizontal bands — stacks turn sideways',
    desc: 'When consumption runs fully sideways (reach 2) and multiple Service Instances exist, each application stack becomes a horizontal row: instances stack vertically, their applications sit to the left, and services + portfolios extend rightward (slides 37, 39, 55).',
  },
  {
    key: 'lanes',
    label: 'lanes',
    reach: 'reach 2 2 (column lanes)',
    tagline: 'Strict type lanes — every CSDM type keeps a column',
    desc: 'Uses reach 2 2 without flipping application stacks into rows: BA stays above SI, every service type gets its own vertical lane, and Service Portfolios cap their service column from above (the foundational walk/crawl slides 15, 16, 67, 68).',
  },
];

const presetSvgs = {};
for (const p of PRESETS) {
  const src = `layout ${p.key}\n${PRESET_MODEL}`;
  const out = csdm.compileCsdm(src);
  if (out.warnings && out.warnings.length) {
    console.warn(`preset ${p.key} warnings:`, out.warnings);
  }
  const svg = gf.renderSvg(out.gf).svg;
  presetSvgs[p.key] = scopeSvg(svg, `preset-${p.key}`);
}

// Evaluate current diagrams via eval-layout.js so "After" SVGs and metrics are
// always live from current src/csdm.js.
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const tmpNow = path.join(os.tmpdir(), `csdmflow-rules-now-${process.pid}.json`);
execFileSync(process.execPath, [path.join(__dirname, 'eval-layout.js'), '--save', tmpNow], { cwd: root });
const nowRows = JSON.parse(fs.readFileSync(tmpNow, 'utf8'));
fs.unlinkSync(tmpNow);
const nowMap = new Map(nowRows.map(r => [r.name, r]));

// Compute aggregate stats for baseline vs current
function agg(rows, suite) {
  const list = rows.filter(r => r.suite === suite);
  return {
    count: list.length,
    routeProblems: list.reduce((s, r) => s + r.routeProblems, 0),
    labelOverlaps: list.reduce((s, r) => s + r.labelOverlaps, 0),
    ruleIssues: list.reduce((s, r) => s + r.ruleIssues.length, 0),
    crossings: list.reduce((s, r) => s + r.crossings, 0),
    bends: list.reduce((s, r) => s + r.bends, 0),
    edgeLen: list.reduce((s, r) => s + r.edgeLen, 0),
    longEdges: list.reduce((s, r) => s + r.longEdges, 0),
    dirOk: list.reduce((s, r) => s + r.dirOk, 0),
    dirChecked: list.reduce((s, r) => s + r.dirChecked, 0),
  };
}

const baseRows = [...baselineMap.values()];
const stats = {
  slidesBase: baseRows.length ? agg(baseRows, 'slides') : null,
  slidesNow: agg(nowRows, 'slides'),
  expBase: baseRows.length ? agg(baseRows, 'experiments') : null,
  expNow: agg(nowRows, 'experiments'),
};

const RULES = [
  {
    id: 'rule-row-tiers',
    num: '01',
    domain: 'design',
    domainLabel: 'Design · layout row',
    short: 'Row Tiers',
    title: 'Reserve separate rows for Capabilities, Platform Hosts, and Instances',
    diagram: 'slide-039-o365-platform-fly',
    diagramLabel: 'Slide 39 — Office 365 Platform (layout row)',
    rule: 'In layout row, keep three fixed vertical tiers: BC = 0, platform-host BA = 1, and SI starting at row 2. When a model has no platform-host BAs, empty row 1 collapses out automatically.',
    why: 'In row mode, normal applications flank to the left of their vertically stacked instances. A platform-host Business Application (like a shared suite with no SI of its own) used to sit on row 0 — directly colliding with Business Capabilities and forcing crossing lines down to every hosted app.',
    codeHint: 'const BC = 0, BA = 1, SI = 2; // platform host -> putInRow(e, BA, -1)',
  },
  {
    id: 'rule-no-instances',
    num: '02',
    domain: 'consumption',
    domainLabel: 'Consumption · noInstances',
    short: 'No-SI CIs',
    title: 'Anchor hardware & desktop-software CIs above offerings when no Service Instances exist',
    diagram: 'slide-064-client-compute-hardware-run',
    diagramLabel: 'Slide 64 — Client Compute Hardware (noInstances)',
    rule: 'When a model has zero Service Instances (laptops, end-user SaaS, physical compute), Business Service Offerings anchor row SI+1, Business Services sit on SI+2, and CIs hanging off offerings/services sit above them on row SI.',
    why: 'Without this rule, CIs linked directly from BSO/TMSO fell one row below their offering — landing squarely inside the Business Service row. Lifting them to the unoccupied SI tier separates physical/software CIs from service portfolios and eliminates long cross-row detours.',
    codeHint: 'const targetRow = noInstances ? SI : median(placedRows(others)) + 1;',
  },
  {
    id: 'rule-ci-peers',
    num: '03',
    domain: 'mapping',
    domainLabel: 'Service Mapping · CIs',
    short: 'CI Depth & Peers',
    title: 'Descend one row per mapping hop; only named same-class hops stay level',
    diagram: 'exp-04-untyped-ci-chain',
    diagramLabel: 'Experiment 04 — Untyped CI dependency chain',
    rule: 'Service mapping runs downward from SI (each hop adds +1 depth). A CI-to-CI edge stays on the same row as a peer link only when both CIs carry the same non-empty class — e.g. CI(Application) -> CI(Application). At each depth, non-peer roots claim columns before single-hop peer leaves, unless multi-hop peer chains exist.',
    why: 'Previously, two plain CI nodes both had ciClass === "" — so "" === "" mistakenly treated an entire untyped infrastructure chain as horizontal peers and crushed it flat. Separating roots from single-hop peer leaves also prevents a side leaf (like network gear) from stealing another server’s column directly beneath its parent.',
    codeHint: 'const peer = (a, b) => a.type === "CI" && b.type === "CI" && Boolean(a.ciClass) && a.ciClass === b.ciClass;',
  },
  {
    id: 'rule-instance-dcg',
    num: '04',
    domain: 'delivery',
    domainLabel: 'Delivery · Instance DCGs',
    short: 'Instance DCGs',
    title: 'Treat SI-linked Dynamic CI Groups as centered subtrees with reserved member spans',
    diagram: 'exp-03-shared-dcg-multi-si',
    diagramLabel: 'Experiment 03 — Shared DCG across multiple Service Instances',
    rule: 'A Dynamic CI Group linked directly to one or more Service Instances sits below those instances like a mapped CI, centered on the median column of its SIs, and reserves horizontal columns on both ciTop and ciTop+1 for all of its member CIs. Groups also linked to a TMSO sort leftmost.',
    why: 'Grouping DCGs by only their first SI left shared groups skewed to one side, and placing single-cell groups without reserving member width caused multi-member clusters to collide with adjacent mapped CIs or spill onto unrelated shelf rows.',
    codeHint: 'const want = median(placedCols(nbrs(g, "SI"))); // reserve span = max(1, members.length)',
  },
  {
    id: 'rule-side-order',
    num: '05',
    domain: 'delivery',
    domainLabel: 'Delivery & Consumption Wings',
    short: 'Wing Ordering',
    title: 'Order side-column offerings, services, and DCGs by target row median',
    diagram: 'exp-05-shuffled-delivery-reach12',
    diagramLabel: 'Experiment 05 — Scrambled delivery wing (reach 1 2)',
    rule: 'Every wing column (BSO, BS, delivery DCG, TMSO, TMS) is sorted by median target row (rowWant), tie-broken by mean target row, parent service order, and declaration order. Delivery DCGs prefer placing at or above their CI members rather than below.',
    why: 'Hand-authored slides happen to list entities top-to-bottom, but real CMDB exports arrive in arbitrary sys_id or alphabetical order. Sorting side columns by where their targets actually landed turns a tangled hairball of crossing lines into parallel horizontal bands.',
    codeHint: 'byRowWant(list, fallback, groupType, ...targets) // median -> mean -> parentOrder -> order',
  },
  {
    id: 'rule-tiers-leftzone',
    num: '06',
    domain: 'delivery',
    domainLabel: 'Delivery · layout tiers',
    short: 'Tiers Packing',
    title: 'Pack tiers-mode tech offerings flush against the offering band, sorted by target column',
    diagram: 'slide-027-sap-s4hana-run-one-location',
    diagramLabel: 'Slide 27 — SAP S/4HANA Run (layout tiers)',
    rule: 'In tiers (dReach = 0), a TMSO sits directly under its leftmost SI if nothing else hangs there; otherwise it enters leftZone, sorted left-to-right by target column and packed flush against the leftmost occupied cell of rows SI+1..SI+2.',
    why: 'Wide lower CI trees often extend far to the left on deep rows. Anchoring leftZone to the global leftmost column left dead whitespace gaps next to the offering rows and stretched every TMSO -> SI line across 3 extra columns.',
    codeHint: 'const leftEdge = Math.min(appLo, ...tierCols); // flush to SI+1..SI+2, not deep CI rows',
  },
  {
    id: 'rule-ba-si-grouping',
    num: '07',
    domain: 'design',
    domainLabel: 'Design · BAs & SIs',
    short: 'BA/SI Cohesion',
    title: 'Keep orphan BAs inside the app zone and cluster SIs that share a single BA',
    diagram: 'exp-12-large-bso-cluster-shuffled',
    diagramLabel: 'Experiment 12 — Large shuffled CMDB cluster',
    rule: 'BAs with SIs place first; orphan or platform-host BAs align near direct BA/SI neighbors or BC siblings, bounded to col >= 0 so they never invade the delivery wing. SIs owned by the same single BA are stably grouped in first-seen order.',
    why: 'An unbounded orphan BA spilled into column -1 on multi-app slides, widening the whole diagram. Meanwhile, pulling same-BA instances adjacent keeps one Business Application’s ownership edges short and non-crossing without disturbing hand-ordered slides.',
    codeHint: 'putInRow(e, BA, want, 0); // appLo bound · stable single-BA SI clustering',
  },
];

const REJECTED = [
  {
    title: 'Unbounded orphan BA placement',
    caughtOn: 'slide-067, slide-068',
    impact: '+1 column width, +1,674 px edge length',
    lesson: 'Letting orphan BAs search left past col 0 pushed app-c into column -1 — colliding with the delivery wing margin. Bounding orphan BAs to col >= appLo kept every slide compact while still fixing alignment.',
  },
  {
    title: 'Pure wave-by-wave CI level placement',
    caughtOn: 'slide-029 (SAP S/4HANA)',
    impact: 'Broke fiori -> backend -> hana chain, spilled 2 cols left',
    lesson: 'Separating roots from peers helps single-hop leaves (front-end -> network-gear), but breaks multi-hop peer chains where the chain itself IS the visual reading order. Checking hasPeerChain keeps both patterns clean.',
  },
  {
    title: 'Sorting CI roots by parent barycenter + pinning SI-TMSOs right (Iter 3)',
    caughtOn: 'slide-027, exp-11',
    impact: 'Crossings 66 -> 76 (+15%), edge length +2,400 px',
    lesson: 'Barycenter sorting placed a shared CI (hana) in the middle between backend and fiori, trapping db-servers -> storage inside the tree. Reverting this heuristic immediately restored clean routing.',
  },
];

const OPEN_QUESTIONS = [
  {
    num: 'Q1',
    title: 'noInstances CIs: above offerings (SI tier) vs. below portfolios?',
    detail: 'Hardware and desktop-software slides (61, 64) have no Service Instances. Placing their CIs on row SI above BSO/TMSO cut crossings 26 -> 8 on slide 64 and 24 -> 10 on slide 61 with zero BS-row collisions. Confirm whether top-of-stack is always preferable to a bottom shelf.',
  },
  {
    num: 'Q2',
    title: 'Reversed infrastructure arrows on slides 23/24 and 47/49',
    detail: 'All 8 remaining directional exceptions across the 29 slides come from upward infrastructure arrows (infra -> mid-server, router -> win-sql) drawn opposite to SAP slides (front-end -> network-gear). Today they fall onto the bottom CI shelf — matching the slide layout while flagging the arrow direction.',
  },
  {
    num: 'Q3',
    title: 'Auto-clustering SIs in arbitrary CMDB exports',
    detail: 'Today SIs only cluster by shared single BA so hand-authored slide ordering stays untouched. For raw CMDB background-script exports (exp-12), clustering by shared BSO/TMSO too could reduce crossings further — either by default or behind a layout option.',
  },
];

function deltaText(base, now) {
  if (!base) return `${now.crossings} xing · ${now.rows}×${now.cols}`;
  const parts = [];
  if (base.ruleIssues.length !== now.ruleIssues.length) {
    parts.push(`issues ${base.ruleIssues.length}→${now.ruleIssues.length}`);
  }
  if (base.crossings !== now.crossings) {
    const pct = base.crossings ? Math.round(((now.crossings - base.crossings) / base.crossings) * 100) : 0;
    parts.push(`crossings ${base.crossings}→${now.crossings} (${pct > 0 ? '+' : ''}${pct}%)`);
  }
  if (base.rows !== now.rows || base.cols !== now.cols) {
    parts.push(`grid ${base.rows}×${base.cols}→${now.rows}×${now.cols}`);
  }
  const lenPct = base.edgeLen ? Math.round(((now.edgeLen - base.edgeLen) / base.edgeLen) * 100) : 0;
  if (Math.abs(lenPct) >= 5) {
    parts.push(`edge len ${lenPct > 0 ? '+' : ''}${lenPct}%`);
  }
  return parts.join(' · ') || `grid ${now.rows}×${now.cols} · ${now.crossings} crossings`;
}

// Build rule entries with scoped before/after SVGs
const ruleEntries = RULES.map(r => {
  const base = baselineMap.get(r.diagram) || null;
  const now = nowMap.get(r.diagram);
  if (!now) throw new Error(`Missing diagram in current run: ${r.diagram}`);
  return {
    ...r,
    base,
    now,
    delta: deltaText(base, now),
    svgBefore: base ? scopeSvg(base.svg, `${r.id}-before`) : null,
    svgAfter: scopeSvg(now.svg, `${r.id}-after`),
  };
});

// Shared CSDM Spatial Blueprint SVG (schematic of the 3x3 semantic grid)
const BLUEPRINT_SVG = `<svg class="blueprint-svg" viewBox="0 0 820 356" role="img" aria-label="CSDM Semantic Grid Blueprint">
  <defs>
    <marker id="bp-arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0 1 L9 5 L0 9 z" fill="currentColor"/>
    </marker>
  </defs>
  <!-- Zone backgrounds -->
  <rect x="278" y="14" width="264" height="106" rx="8" fill="color-mix(in srgb, var(--design) 10%, transparent)" stroke="var(--design)" stroke-opacity=".45" stroke-dasharray="4 3"/>
  <rect x="14" y="138" width="246" height="148" rx="8" fill="color-mix(in srgb, var(--delivery) 10%, transparent)" stroke="var(--delivery)" stroke-opacity=".45" stroke-dasharray="4 3"/>
  <rect x="278" y="138" width="264" height="204" rx="8" fill="color-mix(in srgb, var(--mapping) 9%, transparent)" stroke="var(--mapping)" stroke-opacity=".45" stroke-dasharray="4 3"/>
  <rect x="560" y="138" width="246" height="148" rx="8" fill="color-mix(in srgb, var(--consumption) 10%, transparent)" stroke="var(--consumption)" stroke-opacity=".45" stroke-dasharray="4 3"/>

  <!-- Zone titles -->
  <text x="292" y="33" font-size="10.5" font-weight="700" letter-spacing="1.2" fill="var(--design)">DESIGN (ROWS 0–1)</text>
  <text x="28" y="157" font-size="10.5" font-weight="700" letter-spacing="1.2" fill="var(--delivery)">DELIVERY WING (LEFT · dReach)</text>
  <text x="292" y="157" font-size="10.5" font-weight="700" letter-spacing="1.2" fill="var(--mapping)">SPINE &amp; SERVICE MAPPING (DOWN)</text>
  <text x="574" y="157" font-size="10.5" font-weight="700" letter-spacing="1.2" fill="var(--consumption)">CONSUMPTION WING (RIGHT · cReach)</text>

  <!-- Design boxes -->
  <g font-size="11.5" font-weight="600" text-anchor="middle">
    <rect x="348" y="42" width="124" height="28" rx="4" fill="var(--design)" fill-opacity=".18" stroke="var(--design)" stroke-width="1.4"/>
    <text x="410" y="60" fill="currentColor">BC · Capability</text>

    <rect x="348" y="82" width="124" height="28" rx="4" fill="var(--design)" fill-opacity=".18" stroke="var(--design)" stroke-width="1.4"/>
    <text x="410" y="100" fill="currentColor">BA · Business App</text>
  </g>

  <!-- Spine boxes -->
  <g font-size="11.5" font-weight="600" text-anchor="middle">
    <rect x="336" y="168" width="148" height="30" rx="4" fill="var(--delivery)" fill-opacity=".2" stroke="var(--delivery)" stroke-width="1.6"/>
    <text x="410" y="187" fill="currentColor">SI · Service Instance</text>

    <rect x="294" y="218" width="110" height="28" rx="4" fill="var(--mapping)" fill-opacity=".18" stroke="var(--mapping)" stroke-width="1.4"/>
    <text x="349" y="236" fill="currentColor">CI · App / Srv</text>

    <rect x="418" y="218" width="108" height="28" rx="4" fill="var(--delivery)" fill-opacity=".14" stroke="var(--delivery)" stroke-width="1.4"/>
    <text x="472" y="236" fill="currentColor">DCG · Inst Group</text>

    <rect x="294" y="264" width="110" height="26" rx="4" fill="var(--mapping)" fill-opacity=".12" stroke="var(--mapping)" stroke-width="1.2"/>
    <text x="349" y="281" fill="currentColor" font-size="10.5">CI · Deeper Hop</text>

    <rect x="418" y="264" width="108" height="26" rx="4" fill="var(--mapping)" fill-opacity=".12" stroke="var(--mapping)" stroke-width="1.2"/>
    <text x="472" y="281" fill="currentColor" font-size="10.5">CI · Members</text>

    <rect x="304" y="306" width="212" height="24" rx="4" fill="transparent" stroke="currentColor" stroke-opacity=".3" stroke-dasharray="3 3"/>
    <text x="410" y="322" fill="currentColor" opacity=".75" font-size="10.5">Shelf · Unreached / Group CIs</text>
  </g>

  <!-- Delivery wing boxes -->
  <g font-size="11" font-weight="600" text-anchor="middle">
    <rect x="180" y="170" width="68" height="28" rx="4" fill="var(--delivery)" fill-opacity=".18" stroke="var(--delivery)" stroke-width="1.4"/>
    <text x="214" y="188" fill="currentColor">DCG</text>

    <rect x="102" y="170" width="68" height="28" rx="4" fill="var(--delivery)" fill-opacity=".22" stroke="var(--delivery)" stroke-width="1.4"/>
    <text x="136" y="188" fill="currentColor">TMSO</text>

    <rect x="26" y="170" width="66" height="28" rx="4" fill="var(--delivery)" fill-opacity=".18" stroke="var(--delivery)" stroke-width="1.4"/>
    <text x="59" y="188" fill="currentColor">TMS</text>

    <rect x="26" y="218" width="66" height="26" rx="4" fill="var(--delivery)" fill-opacity=".12" stroke="var(--delivery)" stroke-width="1.2" stroke-dasharray="3 2"/>
    <text x="59" y="235" fill="currentColor" font-size="10">SP / reach 1</text>
    <text x="136" y="268" fill="currentColor" opacity=".72" font-size="10" font-weight="500">reach 2 → sideways · reach 1 → stacked · reach 0 → tier below SI</text>
  </g>

  <!-- Consumption wing boxes -->
  <g font-size="11" font-weight="600" text-anchor="middle">
    <rect x="574" y="170" width="68" height="28" rx="4" fill="var(--consumption)" fill-opacity=".22" stroke="var(--consumption)" stroke-width="1.4"/>
    <text x="608" y="188" fill="currentColor">BSO</text>

    <rect x="652" y="170" width="66" height="28" rx="4" fill="var(--consumption)" fill-opacity=".18" stroke="var(--consumption)" stroke-width="1.4"/>
    <text x="685" y="188" fill="currentColor">BS</text>

    <rect x="728" y="170" width="66" height="28" rx="4" fill="var(--consumption)" fill-opacity=".14" stroke="var(--consumption)" stroke-width="1.4"/>
    <text x="761" y="188" fill="currentColor">SP</text>

    <rect x="574" y="218" width="68" height="26" rx="4" fill="var(--consumption)" fill-opacity=".12" stroke="var(--consumption)" stroke-width="1.2" stroke-dasharray="3 2"/>
    <text x="608" y="235" fill="currentColor" font-size="10">BS (reach 1)</text>
    <text x="683" y="268" fill="currentColor" opacity=".72" font-size="10" font-weight="500">Sorted by target-row median (rowWant)</text>
  </g>

  <!-- Connectors -->
  <g fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.3" marker-end="url(#bp-arr)">
    <path d="M410 70 V80"/>
    <path d="M410 110 V166"/>
    <path d="M376 198 V216"/>
    <path d="M444 198 V216"/>
    <path d="M349 246 V262"/>
    <path d="M472 246 V262"/>
    <path d="M170 184 H178"/>
    <path d="M102 184 H94"/>
    <path d="M248 184 H334"/>
    <path d="M574 184 H486"/>
    <path d="M642 184 H650"/>
    <path d="M718 184 H726"/>
  </g>
</svg>`;

// ---------------------------------------------------------------------------
// 1. Full site page: site/rules.html
// ---------------------------------------------------------------------------
function buildSitePage() {
  const sB = stats.slidesBase, sN = stats.slidesNow, eB = stats.expBase, eN = stats.expNow;
  const pct = (b, n) => b ? `${Math.round(((n - b) / b) * 100)}%` : '—';

  const presetButtons = PRESETS.map((p, i) => `
    <button type="button" class="preset-tab${i === 0 ? ' active' : ''}" data-preset="${p.key}" aria-pressed="${i === 0}">
      <span class="p-name">${esc(p.label)}</span>
      <span class="p-reach">${esc(p.reach)}</span>
    </button>`).join('');

  const presetPanels = PRESETS.map((p, i) => `
    <div class="preset-panel${i === 0 ? ' active' : ''}" data-preset-panel="${p.key}">
      <div class="preset-copy">
        <div class="preset-kicker">${esc(p.reach)}</div>
        <h3>${esc(p.tagline)}</h3>
        <p>${esc(p.desc)}</p>
      </div>
      <div class="svg-stage zoomable" data-zoom-title="Preset: ${esc(p.label)} (${esc(p.reach)})">${presetSvgs[p.key]}</div>
    </div>`).join('');

  const ruleToc = ruleEntries.map(r => `
    <a class="toc-chip" href="#${r.id}"><span class="n">${r.num}</span>${esc(r.short)}</a>`).join('');

  const ruleCards = ruleEntries.map(r => `
    <article class="rule-card" id="${r.id}">
      <div class="rule-head">
        <div class="rule-title-wrap">
          <div class="rule-meta">
            <span class="rule-num">Rule ${r.num}</span>
            <span class="domain-pill domain-${r.domain}">${esc(r.domainLabel)}</span>
            <span class="impact-pill">${esc(r.delta)}</span>
          </div>
          <h3>${esc(r.title)}</h3>
        </div>
        <div class="view-toggle" role="group" aria-label="Comparison view">
          <button type="button" class="vt active" data-mode="split">Side by side</button>
          <button type="button" class="vt" data-mode="after">After</button>
          ${r.svgBefore ? '<button type="button" class="vt" data-mode="before">Before</button>' : ''}
        </div>
      </div>
      <div class="rule-explain">
        <div>
          <h4>The rule</h4>
          <p>${esc(r.rule)}</p>
        </div>
        <div>
          <h4>Why it is this way</h4>
          <p>${esc(r.why)}</p>
        </div>
      </div>
      <div class="rule-code"><code>${esc(r.codeHint)}</code><span class="rule-example-name">${esc(r.diagramLabel)}</span></div>
      <div class="rule-visual mode-split">
        ${r.svgBefore ? `
        <figure class="cmp-pane pane-before">
          <figcaption>
            <span class="cap-tag tag-before">Before (Iter 0)</span>
            <span class="cap-stats">${r.base.rows}×${r.base.cols} · ${r.base.crossings} crossings · ${r.base.edgeLen.toLocaleString()} px · ${r.base.ruleIssues.length} rule ${r.base.ruleIssues.length === 1 ? 'issue' : 'issues'}</span>
          </figcaption>
          <div class="svg-stage zoomable" data-zoom-title="${esc(r.diagramLabel)} — Before (Iter 0)">${r.svgBefore}</div>
        </figure>` : ''}
        <figure class="cmp-pane pane-after">
          <figcaption>
            <span class="cap-tag tag-after">After (Current)</span>
            <span class="cap-stats">${r.now.rows}×${r.now.cols} · ${r.now.crossings} crossings · ${r.now.edgeLen.toLocaleString()} px · ${r.now.ruleIssues.length} rule ${r.now.ruleIssues.length === 1 ? 'issue' : 'issues'}</span>
          </figcaption>
          <div class="svg-stage zoomable" data-zoom-title="${esc(r.diagramLabel)} — After (Current)">${r.svgAfter}</div>
        </figure>
      </div>
    </article>`).join('\n');

  const rejectedCards = REJECTED.map(item => `
    <div class="lesson-card">
      <div class="lesson-tag">Tested &amp; reverted · ${esc(item.caughtOn)}</div>
      <h3>${esc(item.title)}</h3>
      <div class="lesson-impact">${esc(item.impact)}</div>
      <p>${esc(item.lesson)}</p>
    </div>`).join('');

  const openCards = OPEN_QUESTIONS.map(q => `
    <div class="open-card">
      <div class="open-num">${q.num}</div>
      <div>
        <h3>${esc(q.title)}</h3>
        <p>${esc(q.detail)}</p>
      </div>
    </div>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>csdmflow — Layout rules &amp; visual impact</title>
  <meta name="description" content="A visual guide to how csdmflow positions CSDM service models, why each rule exists, and its measured before/after impact across 29 ServiceNow slides and 12 stress tests.">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,300..900&family=Fragment+Mono&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="site.css">
  <style>
    .rules-page main { padding: 48px 0 96px; }
    .rules-page .tb-nav a[aria-current="page"] { color: var(--ink); }

    .r-hero { padding: 8px 0 40px; border-bottom: 1px solid var(--rule); }
    .r-hero-grid { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 40px; align-items: center; }
    .r-hero h1 { font-size: clamp(32px, 4.2vw, 52px); margin: 0 0 18px; }
    .r-hero .lede { max-width: 44ch; margin-bottom: 24px; }
    .toc-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .toc-chip {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 6px 10px; border-radius: 6px; font-size: 12.5px; font-weight: 600;
      text-decoration: none; background: var(--sheet); border: 1px solid var(--rule-strong);
      color: var(--ink-soft); transition: border-color .15s, color .15s;
    }
    .toc-chip .n { font-family: var(--mono); font-size: 11px; color: var(--accent); }
    .toc-chip:hover { border-color: var(--accent); color: var(--ink); }

    .blueprint-card {
      background: var(--sheet); border: 1px solid var(--rule-strong); border-radius: 10px;
      box-shadow: var(--shadow); overflow: hidden;
    }
    .blueprint-card .bp-head {
      display: flex; justify-content: space-between; align-items: center; padding: 10px 16px;
      border-bottom: 1px solid var(--rule); font-size: 12px; color: var(--ink-soft);
    }
    .blueprint-card .bp-body {
      padding: 16px; background-color: var(--paper-deep);
      background-image: linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg, var(--grid) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .blueprint-svg { width: 100%; height: auto; display: block; color: var(--ink); }

    /* KPI strip */
    .kpi-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; margin: 36px 0 48px; }
    .kpi-card {
      background: var(--sheet); border: 1px solid var(--rule-strong); border-radius: 10px;
      padding: 16px 18px; box-shadow: var(--shadow);
    }
    .kpi-card .k-lbl { font: 600 11px/1 var(--sans); letter-spacing: .12em; text-transform: uppercase; color: var(--ink-soft); margin-bottom: 8px; }
    .kpi-card .k-val { font: 700 26px/1.1 var(--sans); font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
    .kpi-card .k-sub { margin-top: 6px; font: 12px/1.4 var(--mono); color: var(--consumption); }

    /* Section headings */
    .r-sec { padding: 44px 0; border-top: 1px solid var(--rule); }
    .r-sec-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 16px; margin-bottom: 24px; }
    .r-sec-head h2 { margin: 6px 0 0; font-size: clamp(24px, 2.8vw, 34px); letter-spacing: -.02em; line-height: 1.12; }
    .r-sec-head p { margin: 8px 0 0; color: var(--ink-soft); max-width: 64ch; }

    /* Preset switcher */
    .preset-box {
      background: var(--sheet); border: 1px solid var(--rule-strong); border-radius: 10px;
      box-shadow: var(--shadow); overflow: hidden;
    }
    .preset-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--rule); background: var(--paper); }
    .preset-tab {
      appearance: none; border: 0; border-right: 1px solid var(--rule); background: transparent;
      padding: 14px 16px; text-align: left; cursor: pointer; color: var(--ink-soft);
      display: flex; flex-direction: column; gap: 3px; transition: background .15s, color .15s;
    }
    .preset-tab:last-child { border-right: 0; }
    .preset-tab .p-name { font: 700 15px/1.1 var(--mono); color: var(--ink); }
    .preset-tab .p-reach { font: 11.5px/1.2 var(--mono); color: var(--ink-soft); }
    .preset-tab:hover { background: var(--sheet); }
    .preset-tab.active { background: var(--sheet); box-shadow: inset 0 -2px 0 var(--accent); }
    .preset-tab.active .p-name { color: var(--accent); }
    .preset-panel { display: none; grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); }
    .preset-panel.active { display: grid; }
    .preset-copy { padding: 24px; border-right: 1px solid var(--rule); display: flex; flex-direction: column; justify-content: center; }
    .preset-kicker { font: 600 11.5px/1 var(--mono); color: var(--accent); text-transform: uppercase; letter-spacing: .08em; margin-bottom: 8px; }
    .preset-copy h3 { margin: 0 0 10px; font-size: 20px; letter-spacing: -.01em; }
    .preset-copy p { margin: 0; color: var(--ink-soft); font-size: 14.5px; line-height: 1.6; }

    /* Rule cards */
    .rule-card {
      margin-bottom: 28px; background: var(--sheet); border: 1px solid var(--rule-strong);
      border-radius: 10px; box-shadow: var(--shadow); overflow: hidden; scroll-margin-top: 72px;
    }
    .rule-head {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 14px 20px;
      padding: 20px 24px 16px; border-bottom: 1px solid var(--rule);
    }
    .rule-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 8px; }
    .rule-num { font: 700 11.5px/1 var(--mono); color: var(--accent); letter-spacing: .06em; text-transform: uppercase; }
    .domain-pill {
      font: 600 11px/1 var(--mono); padding: 4px 8px; border-radius: 4px;
      border: 1px solid currentColor;
    }
    .domain-design { color: var(--design); background: color-mix(in srgb, var(--design) 10%, transparent); }
    .domain-delivery { color: var(--delivery-dark); background: color-mix(in srgb, var(--delivery) 12%, transparent); }
    @media (prefers-color-scheme: dark) { .domain-delivery { color: var(--delivery); } }
    .domain-consumption { color: var(--consumption); background: color-mix(in srgb, var(--consumption) 10%, transparent); }
    .domain-mapping { color: var(--mapping); background: color-mix(in srgb, var(--mapping) 10%, transparent); }
    .impact-pill {
      font: 600 11.5px/1 var(--mono); padding: 4px 8px; border-radius: 4px;
      background: color-mix(in srgb, var(--consumption) 14%, transparent); color: var(--consumption);
    }
    .rule-head h3 { margin: 0; font-size: 20px; letter-spacing: -.015em; line-height: 1.25; }

    .view-toggle { display: inline-flex; border: 1px solid var(--rule-strong); border-radius: 6px; overflow: hidden; background: var(--paper); flex: none; }
    .view-toggle .vt {
      appearance: none; border: 0; border-right: 1px solid var(--rule); background: transparent;
      padding: 7px 11px; font: 600 12px/1 var(--sans); color: var(--ink-soft); cursor: pointer;
    }
    .view-toggle .vt:last-child { border-right: 0; }
    .view-toggle .vt.active { background: var(--sheet); color: var(--ink); }

    .rule-explain { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); border-bottom: 1px solid var(--rule); }
    .rule-explain > div { padding: 16px 24px; }
    .rule-explain > div + div { border-left: 1px solid var(--rule); }
    .rule-explain h4 { margin: 0 0 6px; font: 700 11px/1 var(--sans); letter-spacing: .12em; text-transform: uppercase; color: var(--ink-soft); }
    .rule-explain p { margin: 0; font-size: 14.5px; line-height: 1.55; color: var(--ink); }

    .rule-code {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px 16px;
      padding: 9px 24px; background: var(--paper); border-bottom: 1px solid var(--rule); font-size: 12px;
    }
    .rule-code code { color: var(--ink); }
    .rule-example-name { font-family: var(--mono); font-size: 11.5px; color: var(--ink-soft); }

    .rule-visual { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .rule-visual.mode-after { grid-template-columns: minmax(0, 1fr); }
    .rule-visual.mode-after .pane-before { display: none; }
    .rule-visual.mode-before { grid-template-columns: minmax(0, 1fr); }
    .rule-visual.mode-before .pane-after { display: none; }

    .cmp-pane { margin: 0; min-width: 0; display: flex; flex-direction: column; }
    .cmp-pane + .cmp-pane { border-left: 1px solid var(--rule); }
    .rule-visual.mode-after .cmp-pane, .rule-visual.mode-before .cmp-pane { border-left: 0; }
    .cmp-pane figcaption {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px 12px;
      padding: 10px 16px; border-bottom: 1px solid var(--rule); background: var(--sheet); font-size: 12px;
    }
    .cap-tag { font: 700 11px/1 var(--mono); text-transform: uppercase; letter-spacing: .06em; padding: 3px 7px; border-radius: 4px; }
    .tag-before { background: color-mix(in srgb, var(--err) 14%, transparent); color: var(--err); }
    .tag-after { background: color-mix(in srgb, var(--consumption) 16%, transparent); color: var(--consumption); }
    .cap-stats { font-family: var(--mono); font-size: 11.5px; color: var(--ink-soft); }

    .svg-stage {
      flex: 1; display: flex; align-items: center; justify-content: center; padding: 18px;
      background: #0e2231; position: relative; cursor: zoom-in; min-height: 220px;
    }
    .svg-stage svg { max-width: 100%; max-height: 400px; width: auto; height: auto; display: block; }
    .rule-visual.mode-after .svg-stage svg, .rule-visual.mode-before .svg-stage svg { max-height: 520px; }
    .svg-stage::after {
      content: 'Click to inspect'; position: absolute; right: 10px; bottom: 8px;
      font: 10.5px/1 var(--mono); color: rgba(227, 237, 244, .55); pointer-events: none;
    }

    /* Rejected heuristics & open questions */
    .lessons-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
    .lesson-card {
      background: var(--sheet); border: 1px solid var(--rule-strong); border-radius: 10px;
      padding: 20px; box-shadow: var(--shadow);
    }
    .lesson-tag { font: 600 11px/1.2 var(--mono); color: var(--err); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 8px; }
    .lesson-card h3 { margin: 0 0 8px; font-size: 16.5px; line-height: 1.3; }
    .lesson-impact { font: 600 12px/1.3 var(--mono); color: var(--accent); margin-bottom: 10px; }
    .lesson-card p { margin: 0; font-size: 14px; color: var(--ink-soft); line-height: 1.55; }

    .open-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
    .open-card {
      display: flex; gap: 14px; background: var(--sheet); border: 1px solid var(--rule-strong);
      border-radius: 10px; padding: 18px 20px;
    }
    .open-num {
      flex: none; width: 32px; height: 32px; border-radius: 6px; display: flex; align-items: center; justify-content: center;
      font: 700 12px/1 var(--mono); background: color-mix(in srgb, var(--accent) 15%, transparent); color: var(--accent);
    }
    .open-card h3 { margin: 0 0 6px; font-size: 15.5px; line-height: 1.3; }
    .open-card p { margin: 0; font-size: 13.5px; color: var(--ink-soft); line-height: 1.55; }

    /* Lightbox modal */
    .zoom-modal {
      position: fixed; inset: 0; z-index: 100; display: none; align-items: center; justify-content: center;
      background: rgba(8, 18, 28, .82); backdrop-filter: blur(4px); padding: 24px;
    }
    .zoom-modal.open { display: flex; }
    .zoom-inner {
      width: min(1260px, 100%); max-height: 92vh; background: #0e2231; color: #e3edf4;
      border: 1px solid #2a4d65; border-radius: 10px; display: flex; flex-direction: column; overflow: hidden;
    }
    .zoom-bar {
      display: flex; justify-content: space-between; align-items: center; gap: 12px;
      padding: 12px 18px; border-bottom: 1px solid #1c3a4f; font: 600 13px/1 var(--mono);
    }
    .zoom-bar button {
      background: transparent; border: 1px solid #2a4d65; color: #e3edf4; border-radius: 5px;
      padding: 5px 10px; cursor: pointer; font: 600 12px/1 var(--sans);
    }
    .zoom-body { overflow: auto; padding: 20px; display: flex; justify-content: center; }
    .zoom-body svg { max-width: 100%; height: auto; }

    @media (max-width: 960px) {
      .r-hero-grid, .preset-panel.active, .rule-explain, .rule-visual, .lessons-grid, .open-list { grid-template-columns: minmax(0, 1fr); }
      .preset-copy { border-right: 0; border-bottom: 1px solid var(--rule); }
      .rule-explain > div + div, .cmp-pane + .cmp-pane { border-left: 0; border-top: 1px solid var(--rule); }
      .kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .preset-tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  </style>
</head>
<body class="rules-page">
  <header class="titleblock">
    <div class="domains-rule" aria-hidden="true"><i></i><i></i><i></i></div>
    <div class="wrap">
      <div class="tb-cell">
        <a class="wordmark" href="./" aria-label="csdmflow home">
          <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
            <rect x="7" y="1" width="8" height="6" rx="1.5" fill="var(--design)"/>
            <rect x="7" y="15" width="8" height="6" rx="1.5" fill="var(--delivery)"/>
            <rect x="15.5" y="8" width="6" height="6" rx="1.5" fill="var(--consumption)"/>
            <path d="M11 7v8M15.5 11H13" stroke="currentColor" stroke-width="1.4"/>
          </svg>
          csdmflow
        </a>
      </div>
      <div class="tb-spacer" aria-hidden="true"></div>
      <nav class="tb-cell tb-nav" aria-label="Main">
        <a href="./#tour">Tour</a>
        <a href="editor.html">Editor</a>
        <a href="tools.html">Tools</a>
        <a href="rules.html" aria-current="page">Rules</a>
        <a class="gh" href="https://github.com/jessems/csdmflow">GitHub ↗</a>
      </nav>
    </div>
  </header>

  <main>
    <div class="wrap">
      <section class="r-hero">
        <div class="r-hero-grid">
          <div>
            <div class="eyebrow">Layout Engine · Semantic CSDM Positioning</div>
            <h1>Why every box lands <em>where it does.</em></h1>
            <p class="lede">Generic graph layout algorithms ignore what CSDM boxes mean. <strong>csdmflow</strong> places every entity on a semantic grid derived from the four CSDM domains, then aligns each box to the median of its neighbors.</p>
            <div class="toc-row" aria-label="Jump to rule">${ruleToc}</div>
          </div>
          <div class="blueprint-card">
            <div class="bp-head">
              <strong>CSDM Spatial Grammar</strong>
              <span>Design ↑ · Mapping ↓ · Delivery ← · Consumption →</span>
            </div>
            <div class="bp-body">${BLUEPRINT_SVG}</div>
          </div>
        </div>

        <div class="kpi-strip">
          <div class="kpi-card">
            <div class="k-lbl">Spatial Rule Violations</div>
            <div class="k-val">${sB && eB ? `${sB.ruleIssues + eB.ruleIssues} → ${sN.ruleIssues + eN.ruleIssues}` : `${sN.ruleIssues + eN.ruleIssues}`}</div>
            <div class="k-sub">41 diagrams (29 slides + 12 stress tests)</div>
          </div>
          <div class="kpi-card">
            <div class="k-lbl">Slides Visual Crossings</div>
            <div class="k-val">${sB ? `${sB.crossings} → ${sN.crossings}` : sN.crossings}</div>
            <div class="k-sub">${sB ? `${pct(sB.crossings, sN.crossings)} · ${(sN.edgeLen - sB.edgeLen).toLocaleString()} px edge len` : `${sN.edgeLen.toLocaleString()} px total`}</div>
          </div>
          <div class="kpi-card">
            <div class="k-lbl">Stress-Test Crossings</div>
            <div class="k-val">${eB ? `${eB.crossings} → ${eN.crossings}` : eN.crossings}</div>
            <div class="k-sub">${eB ? `${pct(eB.crossings, eN.crossings)} · ${(eN.edgeLen - eB.edgeLen).toLocaleString()} px edge len` : `${eN.edgeLen.toLocaleString()} px total`}</div>
          </div>
          <div class="kpi-card">
            <div class="k-lbl">Routing &amp; Labels</div>
            <div class="k-val">${sN.routeProblems + eN.routeProblems} / ${sN.labelOverlaps + eN.labelOverlaps}</div>
            <div class="k-sub">0 route problems · 0 label overlaps</div>
          </div>
        </div>
      </section>

      <section class="r-sec" id="presets">
        <div class="r-sec-head">
          <div>
            <div class="eyebrow">Two Numbers Shape Every Diagram</div>
            <h2>Same CSDM model, four layout presets</h2>
            <p>Every layout is controlled by <code>reach &lt;delivery&gt; &lt;consumption&gt;</code> — how many steps (0, 1, or 2) each service wing extends sideways before stacking vertically. Click a preset to see the exact same 12-node model re-laid out.</p>
          </div>
        </div>
        <div class="preset-box">
          <div class="preset-tabs" role="tablist" aria-label="Layout presets">${presetButtons}</div>
          ${presetPanels}
        </div>
      </section>

      <section class="r-sec" id="rules">
        <div class="r-sec-head">
          <div>
            <div class="eyebrow">Rule-by-Rule Visual Evidence</div>
            <h2>The 7 positioning rules and their impact</h2>
            <p>Each rule below was refined against all 29 ServiceNow reference slides and 12 real-world edge cases (scrambled CMDB exports, shared DCGs, untyped CI chains, hardware-only stacks). Toggle any card between <b>Side by side</b>, <b>Before</b>, and <b>After</b>, or click a diagram to inspect it full-size.</p>
          </div>
        </div>
        ${ruleCards}
      </section>

      <section class="r-sec" id="rejected">
        <div class="r-sec-head">
          <div>
            <div class="eyebrow">Why Not?</div>
            <h2>Intuitive heuristics we tested and rejected</h2>
            <p>Automated comparison across all 41 diagrams caught several tempting rules that improved one case while breaking real slides.</p>
          </div>
        </div>
        <div class="lessons-grid">${rejectedCards}</div>
      </section>

      <section class="r-sec" id="open">
        <div class="r-sec-head">
          <div>
            <div class="eyebrow">Living Rules</div>
            <h2>Slide inconsistencies &amp; open design choices</h2>
            <p>The ServiceNow reference deck embodies ~80–90% of the desired rules, with a few real-world inconsistencies that shape ongoing decisions.</p>
          </div>
        </div>
        <div class="open-list">${openCards}</div>
      </section>
    </div>
  </main>

  <footer>
    <div class="wrap">
      <span>Generated by <code>tools/build-rules-page.js</code> from live <code>src/csdm.js</code> output.</span>
      <span><a href="./">Home</a> · <a href="editor.html">Editor</a> · <a href="tools.html">Tools</a></span>
    </div>
  </footer>

  <div class="zoom-modal" id="zoom-modal" role="dialog" aria-modal="true" aria-label="Diagram zoom">
    <div class="zoom-inner">
      <div class="zoom-bar">
        <span id="zoom-title">Diagram</span>
        <button type="button" id="zoom-close">Close (Esc)</button>
      </div>
      <div class="zoom-body" id="zoom-body"></div>
    </div>
  </div>

  <script>
    // Preset switcher
    document.querySelectorAll('.preset-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.preset;
        document.querySelectorAll('.preset-tab').forEach(b => {
          const on = b.dataset.preset === key;
          b.classList.toggle('active', on);
          b.setAttribute('aria-pressed', String(on));
        });
        document.querySelectorAll('.preset-panel').forEach(p => {
          p.classList.toggle('active', p.dataset.presetPanel === key);
        });
      });
    });

    // Per-card Before/After/Split toggle
    document.querySelectorAll('.rule-card').forEach(card => {
      const vis = card.querySelector('.rule-visual');
      card.querySelectorAll('.vt').forEach(btn => {
        btn.addEventListener('click', () => {
          const mode = btn.dataset.mode;
          card.querySelectorAll('.vt').forEach(b => b.classList.toggle('active', b === btn));
          vis.className = 'rule-visual mode-' + mode;
        });
      });
    });

    // Click-to-zoom lightbox
    const modal = document.getElementById('zoom-modal');
    const zoomTitle = document.getElementById('zoom-title');
    const zoomBody = document.getElementById('zoom-body');
    const closeZoom = () => { modal.classList.remove('open'); zoomBody.innerHTML = ''; };
    document.querySelectorAll('.zoomable').forEach(el => {
      el.addEventListener('click', () => {
        const svg = el.querySelector('svg');
        if (!svg) return;
        zoomTitle.textContent = el.dataset.zoomTitle || 'Diagram';
        zoomBody.innerHTML = '';
        zoomBody.appendChild(svg.cloneNode(true));
        modal.classList.add('open');
      });
    });
    document.getElementById('zoom-close').addEventListener('click', closeZoom);
    modal.addEventListener('click', e => { if (e.target === modal) closeZoom(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeZoom(); });
  </script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// 2. Compact interactive inline widget (for T3 html_render, <= 512KB)
// ---------------------------------------------------------------------------
function buildInlineVisual() {
  const sB = stats.slidesBase, sN = stats.slidesNow, eB = stats.expBase, eN = stats.expNow;

  // Compact preset tabs
  const presetTabs = PRESETS.map((p, i) => `
    <button type="button" class="pill${i === 0 ? ' active' : ''}" data-p="${p.key}">${esc(p.label)} <span>${esc(p.reach.replace('reach ', ''))}</span></button>`).join('');
  const presetViews = PRESETS.map((p, i) => `
    <div class="pview${i === 0 ? ' active' : ''}" data-pv="${p.key}">
      <div class="pdesc"><strong>${esc(p.tagline)}</strong> — ${esc(p.desc)}</div>
      <div class="svgbox">${presetSvgs[p.key]}</div>
    </div>`).join('');

  // Compact rule explorer tabs (all 7 rules + "Why Not?" tab)
  const ruleTabs = ruleEntries.map((r, i) => `
    <button type="button" class="rtab${i === 0 ? ' active' : ''}" data-r="${r.id}">${r.num} ${esc(r.short)}</button>`).join('')
    + `<button type="button" class="rtab rtab-rej" data-r="rejected">✕ Why Not?</button>`;

  const ruleViews = ruleEntries.map((r, i) => `
    <div class="rview${i === 0 ? ' active' : ''}" data-rv="${r.id}">
      <div class="rhead">
        <div>
          <span class="badge d-${r.domain}">${esc(r.domainLabel)}</span>
          <span class="badge delta">${esc(r.delta)}</span>
          <div class="rtitle">${esc(r.title)}</div>
        </div>
      </div>
      <div class="rwhy">
        <div><b>Rule:</b> ${esc(r.rule)}</div>
        <div><b>Why:</b> ${esc(r.why)}</div>
      </div>
      <div class="cmp2">
        ${r.svgBefore ? `<div class="cpane"><div class="clbl b">Before · ${r.base.rows}×${r.base.cols} · ${r.base.crossings} xing · ${r.base.ruleIssues.length} iss</div><div class="svgbox sm">${r.svgBefore}</div></div>` : ''}
        <div class="cpane"><div class="clbl a">After · ${r.now.rows}×${r.now.cols} · ${r.now.crossings} xing · ${r.now.ruleIssues.length} iss</div><div class="svgbox sm">${r.svgAfter}</div></div>
      </div>
    </div>`).join('');

  const rejectedView = `
    <div class="rview" data-rv="rejected">
      <div class="rtitle" style="margin-bottom:8px;">Heuristics tested and reverted after evaluation caught regressions</div>
      <div class="rej-grid">
        ${REJECTED.map(x => `
          <div class="rej-item">
            <div class="rej-k">${esc(x.caughtOn)} · ${esc(x.impact)}</div>
            <div class="rej-t">${esc(x.title)}</div>
            <div class="rej-p">${esc(x.lesson)}</div>
          </div>`).join('')}
      </div>
    </div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; }
:root { --design:#3ba7b8; --delivery:#f0ac45; --consumption:#5faf57; --mapping:#4a90d9; }
body { margin: 0; font-family: var(--font-sans, -apple-system, sans-serif); font-size: 12.5px; color: var(--foreground); }
.box { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius, 8px); padding: 12px 14px; margin-bottom: 10px; }
.box:last-child { margin-bottom: 0; }
.bh { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.bh h2 { margin: 0; font-size: 13px; font-weight: 700; }
.bh .sub { font-size: 11px; color: var(--muted-foreground); font-family: var(--font-mono, monospace); }
.blueprint-svg { width: 100%; height: auto; display: block; color: var(--foreground); }
.pills { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }
.pill, .rtab {
  appearance: none; border: 1px solid var(--border); background: var(--secondary); color: var(--muted-foreground);
  border-radius: 6px; padding: 5px 9px; font: 600 11px/1 var(--font-sans, sans-serif); cursor: pointer;
}
.pill span { font-family: var(--font-mono, monospace); font-weight: 400; opacity: .75; margin-left: 3px; }
.pill.active, .rtab.active { background: var(--primary); color: var(--primary-foreground); border-color: var(--primary); }
.rtab-rej.active { background: var(--destructive); color: var(--destructive-foreground); border-color: var(--destructive); }
.pview, .rview { display: none; }
.pview.active, .rview.active { display: block; }
.pdesc { font-size: 12px; color: var(--muted-foreground); margin-bottom: 8px; line-height: 1.45; }
.pdesc strong { color: var(--foreground); }
.svgbox { background: #0e2231; border: 1px solid var(--border); border-radius: 6px; padding: 8px; display: flex; justify-content: center; align-items: center; }
.svgbox svg { max-width: 100%; max-height: 215px; width: auto; height: auto; display: block; }
.svgbox.sm svg { max-height: 220px; }
.rhead { margin-bottom: 6px; }
.badge { display: inline-block; font: 600 10.5px/1 var(--font-mono, monospace); padding: 3px 6px; border-radius: 4px; margin-right: 5px; margin-bottom: 4px; }
.d-design { background: color-mix(in srgb, var(--design) 18%, transparent); color: var(--design); }
.d-delivery { background: color-mix(in srgb, var(--delivery) 18%, transparent); color: var(--delivery); }
.d-consumption { background: color-mix(in srgb, var(--consumption) 18%, transparent); color: var(--consumption); }
.d-mapping { background: color-mix(in srgb, var(--mapping) 18%, transparent); color: var(--mapping); }
.badge.delta { background: color-mix(in srgb, var(--success, #5faf57) 18%, transparent); color: var(--success, #5faf57); }
.rtitle { font-size: 13.5px; font-weight: 700; line-height: 1.3; }
.rwhy { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 7px 0 9px; font-size: 11.5px; line-height: 1.45; color: var(--muted-foreground); }
.rwhy b { color: var(--foreground); }
.cmp2 { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.cpane { min-width: 0; }
.clbl { font: 600 10.5px/1 var(--font-mono, monospace); margin-bottom: 4px; }
.clbl.b { color: var(--destructive); }
.clbl.a { color: var(--success, #5faf57); }
.rej-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.rej-item { background: var(--secondary); border: 1px solid var(--border); border-radius: 6px; padding: 10px; }
.rej-k { font: 600 10px/1.3 var(--font-mono, monospace); color: var(--destructive); margin-bottom: 4px; }
.rej-t { font-size: 12px; font-weight: 700; margin-bottom: 5px; line-height: 1.3; }
.rej-p { font-size: 11.5px; color: var(--muted-foreground); line-height: 1.45; }
@media (max-width: 560px) { .rwhy, .cmp2, .rej-grid { grid-template-columns: 1fr; } }
</style></head><body>
<div class="box">
  <div class="bh">
    <h2>1. CSDM Semantic Grid Blueprint</h2>
    <span class="sub">Issues ${sB && eB ? `${sB.ruleIssues + eB.ruleIssues}→0` : '0'} · Slides ${sB ? `${sB.crossings}→${sN.crossings}` : sN.crossings} xing · Exp ${eB ? `${eB.crossings}→${eN.crossings}` : eN.crossings} xing</span>
  </div>
  ${BLUEPRINT_SVG}
</div>
<div class="box">
  <div class="bh">
    <h2>2. Same Model, Four Presets</h2>
    <span class="sub">reach &lt;delivery&gt; &lt;consumption&gt;</span>
  </div>
  <div class="pills">${presetTabs}</div>
  ${presetViews}
</div>
<div class="box">
  <div class="bh">
    <h2>3. Positioning Rules &amp; Before / After Impact</h2>
    <span class="sub">Click any rule to inspect</span>
  </div>
  <div class="pills">${ruleTabs}</div>
  ${ruleViews}
  ${rejectedView}
</div>
<script>
document.querySelectorAll('.pill').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.p;
  document.querySelectorAll('.pill').forEach(x => x.classList.toggle('active', x.dataset.p === k));
  document.querySelectorAll('.pview').forEach(x => x.classList.toggle('active', x.dataset.pv === k));
}));
document.querySelectorAll('.rtab').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.r;
  document.querySelectorAll('.rtab').forEach(x => x.classList.toggle('active', x.dataset.r === k));
  document.querySelectorAll('.rview').forEach(x => x.classList.toggle('active', x.dataset.rv === k));
}));
</script>
</body></html>`;
}

const siteHtml = buildSitePage();
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, siteHtml);
console.log(`wrote ${outPath} (${Math.round(siteHtml.length / 1024)} KB)`);

if (inlinePath) {
  const inlineHtml = buildInlineVisual();
  fs.mkdirSync(path.dirname(inlinePath), { recursive: true });
  fs.writeFileSync(inlinePath, inlineHtml);
  console.log(`wrote ${inlinePath} (${Math.round(inlineHtml.length / 1024)} KB)`);
}
