#!/usr/bin/env node
'use strict';

// Layout & mapping rule evaluation harness.
// Evaluates all ServiceNow reference slides (examples/slide-*.csdm) and a suite
// of experimental CSDM models, measuring hard invariants (routing, labels),
// CSDM spatial/semantic conformance, visual metrics (true crossings on merged
// paths, bends, edge length, grid size), and order-sensitivity.
//
// Usage:
//   node tools/eval-layout.js [--save <file.json>] [--compare <baseline.json>] [--html <report.html>]

const fs = require('node:fs');
const path = require('node:path');
const { parseCsdm, compileCsdm, TYPES } = require('../src/csdm');
const gf = require('../src/gridflow');

const EXAMPLES_DIR = path.join(__dirname, '..', 'examples');

// ---------------------------------------------------------------------------
// Experiment suite: real-world CMDB shapes & positioning edge cases
// ---------------------------------------------------------------------------
const EXPERIMENTS = [
  {
    name: 'exp-01-bso-cluster-dcg-members',
    desc: 'BSO cluster: 1 SI -> 3 DCGs, each with multiple counted CI classes + TMSOs',
    source: `title "BSO Cluster: Multi-Member Instance DCGs"
SI wlan: WLAN Prod
TMSO wlan-ops: WLAN Operations
TMSO net-ops: Network Operations
TMS net-svc: Network Services
BSO byod: BYOD WLAN
BS workplace: Workplace Services
SP infra-sp: Infrastructure Portfolio

DCG g-ap: Access Points
DCG g-ctrl: WLAN Controllers
DCG g-sw: Distribution Switches

CI(Wireless Access Point) ap-c1: "13'952 CIs"
CI(Antenna) ap-c2: "4'120 CIs"
CI(WLAN Controller) ctrl-c1: "28 CIs"
CI(Linux Server) ctrl-c2: "12 CIs"
CI(Network Switch) sw-c1: "340 CIs"
CI(Network Router) sw-c2: "18 CIs"

byod -> wlan
byod -> workplace
workplace -> infra-sp
wlan-ops -> wlan
wlan-ops -> g-ap
net-ops -> g-ctrl
net-ops -> g-sw
wlan-ops -> net-svc
net-ops -> net-svc
wlan -> g-ap : Depends On
wlan -> g-ctrl : Depends On
wlan -> g-sw : Depends On
g-ap -> ap-c1
g-ap -> ap-c2
g-ctrl -> ctrl-c1
g-ctrl -> ctrl-c2
g-sw -> sw-c1
g-sw -> sw-c2
`,
  },
  {
    name: 'exp-02-si-mapped-cis-and-dcgs',
    desc: 'SI with BOTH mapped CI tree and instance-linked DCGs',
    source: `title "SI with Mapped CIs and Instance DCGs"
BA portal: Customer Portal
SI portal-prod: Customer Portal Prod
BSO portal-bso: Self-Service Portal
BS digital: Digital Channels
TMSO app-ops: Portal Support
TMSO infra-ops: Server Ops
TMS hosting: Hosting Services

CI(Application) web-app: Portal Web
CI(Linux Server) web-srv: web01, web02
CI(Database) db: portal-db

DCG edge-dcg: Edge Proxies
DCG cdn-dcg: CDN Nodes
CI(Load Balancer) edge-cis: "14 CIs"
CI(Proxy) cdn-cis: "42 CIs"

portal -> portal-prod
portal-bso -> portal-prod
portal-bso -> digital
app-ops -> portal-prod
app-ops -> hosting
infra-ops -> edge-dcg
infra-ops -> hosting
portal-prod -> web-app
web-app -> web-srv : Runs On
web-app -> db
portal-prod -> edge-dcg : Depends On
portal-prod -> cdn-dcg : Depends On
edge-dcg -> edge-cis
cdn-dcg -> cdn-cis
`,
  },
  {
    name: 'exp-03-shared-dcg-multi-si',
    desc: 'Multiple SIs sharing an instance-linked DCG + per-SI DCGs',
    source: `title "Shared Instance DCG Across SIs"
BA app1: Billing
BA app2: Invoicing
BA app3: Collections
SI si1: Billing Prod
SI si2: Invoicing Prod
SI si3: Collections Prod
BSO fin-bso: Finance Core
BS fin-bs: Finance Services
TMSO fin-ops: Finance Ops
TMS app-mgmt: App Mgmt

DCG dcg1: Billing Nodes
DCG dcg-shared: Shared MQ Cluster
DCG dcg3: Collections Nodes
CI(Linux Server) m1: "8 CIs"
CI(MQ Queue) m-shared: "24 CIs"
CI(Linux Server) m3: "6 CIs"

app1 -> si1
app2 -> si2
app3 -> si3
fin-bso -> si1
fin-bso -> si2
fin-bso -> si3
fin-bso -> fin-bs
fin-ops -> si1
fin-ops -> si2
fin-ops -> si3
fin-ops -> dcg-shared
fin-ops -> app-mgmt
si1 -> dcg1 : Depends On
si1 -> dcg-shared : Depends On
si2 -> dcg-shared : Depends On
si3 -> dcg-shared : Depends On
si3 -> dcg3 : Depends On
dcg1 -> m1
dcg-shared -> m-shared
dcg3 -> m3
`,
  },
  {
    name: 'exp-04-untyped-ci-chain',
    desc: 'Deep chain of untyped CIs (ciClass omitted) should descend, not flatten',
    source: `title "Untyped CI Chain"
BA shop: Online Shop
SI shop-prod: Shop Prod
BSO shop-bso: Storefront
BS retail: Retail Services
TMSO ops: Shop Ops
TMS hosting: Hosting

CI c1: API Gateway
CI c2: Checkout Service
CI c3: App Server
CI c4: Primary DB
CI c5: SAN Volume

shop -> shop-prod
shop-bso -> shop-prod
shop-bso -> retail
ops -> shop-prod
ops -> hosting
shop-prod -> c1
c1 -> c2
c2 -> c3
c3 -> c4
c4 -> c5
`,
  },
  {
    name: 'exp-05-shuffled-delivery-reach12',
    desc: 'reach 1 2 with TMSOs, DCGs, and peer CIs in scrambled declaration order',
    source: `title "Scrambled Delivery Order (reach 1 2)"
layout reach 1 2
BA cad: CAD Platform
SI cad-prod: CAD Prod
BSO cad-bso: Engineering CAD
BS eng: Engineering Services

TMSO net-ops: Network Admin
TMS net-svc: Network Services
TMSO win-ops: Windows Admin
TMS win-svc: Compute Services
TMSO db-ops: DB Admin
TMS db-svc: Database Services
TMSO app-ops: CAD Admin
TMS app-svc: App Mgmt

DCG net-dcg: Network Gear
DCG win-dcg: Windows Servers

CI(Network Switch) sw: Core Switch
CI(Network Router) rtr: Core Router
CI(Windows Server) srv2: srv-02
CI(Windows Server) srv1: srv-01
CI(Database) db: CAD SQL
CI(Application) app: CAD Server

cad -> cad-prod
cad-bso -> cad-prod
cad-bso -> eng
app-ops -> cad-prod
app-ops -> app-svc
db-ops -> db
db-ops -> db-svc
win-ops -> win-dcg
win-ops -> win-svc
net-ops -> net-dcg
net-ops -> net-svc

cad-prod -> app
cad-prod -> db
app -> srv1
db -> srv2
srv1 -> srv2
rtr -> srv1
rtr -> srv2
win-dcg -> srv1
win-dcg -> srv2
net-dcg -> rtr
net-dcg -> sw
`,
  },
  {
    name: 'exp-06-shuffled-consumption-cross',
    desc: 'cross layout with scrambled BSO/BS/TMSO/TMS declarations',
    source: `title "Scrambled Sides (cross)"
layout cross
SI si1: Core Auth
SI si2: Payment API
SI si3: Reporting

BSO bso3: Analytics
BSO bso1: Identity Access
BSO bso2: Payments
BS bs2: Commerce
BS bs1: Security

TMSO tmso3: BI Ops
TMSO tmso1: IAM Ops
TMSO tmso2: Payments Ops
TMS tms2: Data Mgmt
TMS tms1: Core Ops

CI(Application) a1: auth-svc
CI(Application) a2: pay-svc
CI(Application) a3: report-svc
CI(Linux Server) s1: auth-01
CI(Linux Server) s2: pay-01
CI(Linux Server) s3: rep-01

DCG d3: BI Servers
DCG d1: Auth Servers

bso1 -> si1
bso2 -> si2
bso3 -> si3
bso1 -> bs1
bso2 -> bs2
bso3 -> bs2
tmso1 -> si1
tmso2 -> si2
tmso3 -> si3
tmso1 -> d1
tmso3 -> d3
tmso1 -> tms1
tmso2 -> tms1
tmso3 -> tms2
si1 -> a1
si2 -> a2
si3 -> a3
a1 -> s1
a2 -> s2
a3 -> s3
d1 -> s1
d3 -> s3
`,
  },
  {
    name: 'exp-07-no-si-hardware-tiers',
    desc: 'Hardware-only tiers model (no SIs): TMSO->CI, BSO->CI, BS->SP',
    source: `title "Client Compute Hardware (No SI, Tiers)"
layout tiers
TMS endpoint-os: Endpoint OS Services
TMSO mac-ops: macOS Admin
TMSO win-ops: Windows Admin
SP tech-sp: Tech Portfolio

BS workplace: Workplace Hardware
BSO macbook: MacBook Pro
BSO thinkpad: ThinkPad
SP biz-sp: Workplace Portfolio

CI(Laptop) mac1: MacBook-01
CI(Laptop) mac2: MacBook-02
CI(Laptop) win1: ThinkPad-01
CI(Laptop) win2: ThinkPad-02

mac-ops -> endpoint-os
win-ops -> endpoint-os
endpoint-os -> tech-sp
mac-ops -> mac1
mac-ops -> mac2
win-ops -> win1
win-ops -> win2
macbook -> workplace
thinkpad -> workplace
workplace -> biz-sp
macbook -> mac1 : Depends On
macbook -> mac2 : Depends On
thinkpad -> win1 : Depends On
thinkpad -> win2 : Depends On
`,
  },
  {
    name: 'exp-08-row-platform-host-and-bc',
    desc: 'layout row with platform-host BA + BCs + multiple SIs',
    source: `title "Row Layout with Platform Host and Capabilities"
layout row
BC cap-collab: Collaboration
BC cap-tech: Manage Technology
BA suite: Collaboration Suite (Host)
BA chat: Team Chat
BA docs: Cloud Docs
BA mail: Enterprise Mail

SI chat-si: Chat Prod
SI docs-si: Docs Prod
SI mail-si: Mail Prod

BSO bso-chat: Instant Messaging
BSO bso-docs: Document Sharing
BSO bso-mail: Corporate Email
BS bs-collab: Digital Workplace
SP sp-biz: Employee Portfolio

TMSO tmso-suite: Suite Ops
TMS tms-apps: App Mgmt

cap-collab -> chat
cap-collab -> docs
cap-collab -> mail
cap-tech -> tms-apps
cap-collab -> bs-collab
chat -> suite
docs -> suite
mail -> suite
chat -> chat-si
docs -> docs-si
mail -> mail-si
tmso-suite -> chat-si
tmso-suite -> docs-si
tmso-suite -> mail-si
tmso-suite -> tms-apps
bso-chat -> chat-si
bso-docs -> docs-si
bso-mail -> mail-si
bso-chat -> bs-collab
bso-docs -> bs-collab
bso-mail -> bs-collab
bs-collab -> sp-biz
`,
  },
  {
    name: 'exp-09-orphan-ba-and-unlinked-sp',
    desc: 'Orphan BAs sharing a BC + unlinked SP and TMS',
    source: `title "Orphan BAs and Unlinked Entities"
BC fin: Manage Finances
BA tax: Tax Engine
BA fx: FX Rates
BA audit: Audit Logger

SI tax-prod: Tax Prod
SI order-si: Order Service
SI cart-si: Cart Service
SI ship-si: Shipping Service

TMSO tax-ops: Tax Ops
TMS api-svc: API Services
TMSO core-ops: Core Ops
TMS app-svc: App Mgmt
SP future-sp: Future Portfolio

fin -> tax
fin -> fx
fin -> audit
tax -> tax-prod
order-si -> tax-prod
cart-si -> tax-prod
ship-si -> tax-prod
tax-ops -> tax-prod
tax-ops -> api-svc
core-ops -> order-si
core-ops -> cart-si
core-ops -> ship-si
core-ops -> app-svc
`,
  },
  {
    name: 'exp-10-diamond-and-peer-ci',
    desc: 'Diamond service map + peer CIs declared before parent',
    source: `title "Diamond CI Map with Peer CIs"
BA erp: ERP Core
SI erp-prod: ERP Prod
BSO erp-bso: ERP Access
BS biz: Core Operations
TMSO erp-ops: ERP Ops
TMS app-mgmt: App Mgmt

CI(Infrastructure) net-gw: Network Gateway
CI(Infrastructure) storage: SAN Storage
CI(Application) api: API Tier
CI(Application) worker: Batch Worker
CI(Infrastructure) web-srv: Web Server
CI(Infrastructure) db-srv: DB Server

erp -> erp-prod
erp-bso -> erp-prod
erp-bso -> biz
erp-ops -> erp-prod
erp-ops -> app-mgmt
erp-prod -> api
erp-prod -> worker
api -> web-srv : Runs On
api -> db-srv
worker -> db-srv : Runs On
web-srv -> net-gw
db-srv -> storage
`,
  },
  {
    name: 'exp-11-tiers-wide-ci-and-many-tmso',
    desc: 'tiers layout with wide CI tree + 5 TMSOs in scrambled order',
    source: `title "Tiers Wide CI Tree and Many TMSOs"
layout tiers
BA erp: ERP Core
BA hr: HR Module
BA fin: Finance Module
SI erp-prod: ERP Prod
SI hr-prod: HR Prod
SI fin-prod: Finance Prod

BSO hr-bso: HR Portal
BSO fin-bso: Finance Portal
BS hr-bs: People Services
BS fin-bs: Finance Services

CI(Application) app1: Fiori
CI(Application) app2: ABAP
CI(Application) app3: HANA
CI(Infrastructure) srv1: Web Servers
CI(Infrastructure) srv2: App Servers
CI(Infrastructure) srv3: DB Servers
CI(Infrastructure) net: Network Fabric
CI(Infrastructure) san: SAN Storage

TMSO t-erp: ERP Admin
TMSO t-san: Storage Admin
TMSO t-net: Network Admin
TMSO t-db: DB Admin
TMSO t-srv: Server Admin
TMS s-erp: App Mgmt
TMS s-san: Storage Services
TMS s-net: Network Services
TMS s-db: Database Services
TMS s-srv: Hosting Services

hr -> erp
fin -> erp
erp -> erp-prod
hr -> hr-prod
fin -> fin-prod
hr-prod -> erp-prod
fin-prod -> erp-prod
hr-bso -> hr-prod
fin-bso -> fin-prod
hr-bso -> hr-bs
fin-bso -> fin-bs

erp-prod -> app1
erp-prod -> app2
erp-prod -> app3
hr-prod -> app1
fin-prod -> app1
app1 -> srv1
app2 -> srv2
app3 -> srv3
srv1 -> net
srv3 -> san

t-erp -> erp-prod
t-erp -> hr-prod
t-erp -> fin-prod
t-erp -> s-erp
t-net -> net
t-net -> s-net
t-srv -> srv1
t-srv -> srv2
t-srv -> srv3
t-srv -> s-srv
t-db -> srv3
t-db -> s-db
t-san -> san
t-san -> s-san
`,
  },
  {
    name: 'exp-12-large-bso-cluster-shuffled',
    desc: 'Messy large CMDB cluster in cross layout with interleaved declarations',
    source: `title "Large Messy CMDB Cluster"
layout cross
BC cap-sales: Sales
BC cap-ops: Operations

SI si-crm: CRM Prod
SI si-erp: ERP Prod
SI si-web: Storefront Prod
SI si-inv: Inventory Prod
SI si-pay: Payment Prod

BA ba-pay: Payment Gateway
BA ba-crm: CRM
BA ba-web: Web Store
BA ba-erp: ERP

BSO bso-orders: Order Fulfillment
BSO bso-sales: Customer Sales
BSO bso-pay: Online Checkout
BS bs-rev: Revenue Services
BS bs-sup: Supply Chain
SP sp-comm: Commercial Portfolio

TMSO tmso-db: DB Ops
TMSO tmso-web: Web Ops
TMSO tmso-core: Core App Ops
TMS tms-infra: Infrastructure
TMS tms-apps: App Delivery

DCG dcg-db: Prod Databases
DCG dcg-web: Web Fleet

CI(Application) ci-web: nginx
CI(Application) ci-crm: crm-app
CI(Application) ci-pay: pay-api
CI(Linux Server) ci-web-s: web-01, web-02
CI(Linux Server) ci-crm-s: crm-01
CI(Database) ci-db1: orders-db
CI(Database) ci-db2: crm-db

cap-sales -> ba-crm
cap-sales -> ba-web
cap-ops -> ba-erp
cap-ops -> ba-pay
ba-crm -> si-crm
ba-erp -> si-erp
ba-erp -> si-inv
ba-web -> si-web
ba-pay -> si-pay

bso-sales -> si-crm
bso-sales -> si-web
bso-orders -> si-erp
bso-orders -> si-inv
bso-pay -> si-pay
bso-sales -> bs-rev
bso-pay -> bs-rev
bso-orders -> bs-sup
bs-rev -> sp-comm
bs-sup -> sp-comm

tmso-core -> si-crm
tmso-core -> si-erp
tmso-core -> si-inv
tmso-core -> tms-apps
tmso-web -> si-web
tmso-web -> si-pay
tmso-web -> dcg-web
tmso-web -> tms-apps
tmso-db -> dcg-db
tmso-db -> tms-infra

si-web -> ci-web
ci-web -> ci-web-s
si-crm -> ci-crm
ci-crm -> ci-crm-s
ci-crm-s -> ci-db2
si-pay -> ci-pay
ci-pay -> ci-db1
si-erp -> ci-db1
dcg-web -> ci-web-s
dcg-db -> ci-db1
dcg-db -> ci-db2
`,
  },
];

// ---------------------------------------------------------------------------
// Metrics computation
// ---------------------------------------------------------------------------

const segsOf = pts => {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    if (Math.abs(a.x - b.x) < 0.05 && Math.abs(a.y - b.y) < 0.05) continue;
    if (Math.abs(a.x - b.x) < 0.05) out.push({ o: 'v', c: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
    else out.push({ o: 'h', c: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
  }
  return out;
};
const styleKey = st => `${st.color}|${st.dashed}`;
const hitRect = (a, b, m = 0) => a.x0 < b.x1 - m && a.x1 > b.x0 + m && a.y0 < b.y1 - m && a.y1 > b.y0 + m;

function evaluateOne(name, source, suite) {
  const model = parseCsdm(source);
  const compiled = compileCsdm(source);
  const scene = gf.buildScene(compiled.gf);
  const gm = gf.parse(compiled.gf);
  const geom = gf.layout(gm);
  const placed = gf.route(gm, geom, []);

  // 1. Hard routing problems (same checks as test/routing.js)
  const routeProblems = scene.warnings.filter(w => /best-effort/.test(w));
  for (let a = 0; a < placed.length; a++) {
    for (let b = a + 1; b < placed.length; b++) {
      const A = placed[a], B = placed[b];
      const same = styleKey(A.style) === styleKey(B.style);
      const merged = same && (A.srcTrunkKey === B.srcTrunkKey || A.trunkKey === B.trunkKey);
      for (const x of segsOf(A.points)) for (const y of segsOf(B.points)) {
        if (x.o !== y.o || Math.abs(x.c - y.c) > 3) continue;
        if (Math.min(x.hi, y.hi) - Math.max(x.lo, y.lo) <= 1) continue;
        if (merged && Math.abs(x.c - y.c) < 0.5) continue;
        routeProblems.push(`${A.edge.from}->${A.edge.to} runs along ${B.edge.from}->${B.edge.to}`);
      }
    }
  }
  for (const p of placed) {
    for (const sg of segsOf(p.points)) {
      for (const n of gm.nodes.values()) {
        const d = n.stack ? 10 : 0;
        const [c0, c1, l0, l1] = sg.o === 'v' ? [n.x, n.x + n.w + d, n.y, n.y + n.h + d] : [n.y, n.y + n.h + d, n.x, n.x + n.w + d];
        if (sg.c > c0 + 0.5 && sg.c < c1 - 0.5 && Math.min(sg.hi, l1) - Math.max(sg.lo, l0) > 1) {
          routeProblems.push(`${p.edge.from}->${p.edge.to} passes through ${n.id}`);
        }
      }
    }
  }

  // 2. Hard label problems (same checks as test/labels.js)
  const rSvg = gf.renderSvg(compiled.gf);
  let labelOverlaps = 0;
  rSvg.labels.forEach((l, i) => {
    const boxes = rSvg.nodes.filter(n => hitRect(l, n, 1));
    const others = rSvg.labels.filter((o, j) => j !== i && hitRect(l, o, 1));
    const off = l.x0 < 0 || l.y0 < 0 || l.x1 > rSvg.width || l.y1 > rSvg.height;
    if (boxes.length || others.length || off) labelOverlaps++;
  });

  // 3. Visual metrics on ACTUAL drawn paths (deduplicated trunks!)
  const drawnPaths = scene.items.filter(i => i.role === 'edge');
  const drawnSegs = [];
  let drawnLen = 0;
  let drawnBends = 0;
  drawnPaths.forEach((pathObj, idx) => {
    const pts = pathObj.points;
    drawnBends += Math.max(0, pts.length - 2);
    for (let i = 0; i < pts.length - 1; i++) {
      drawnLen += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    }
    for (const sg of segsOf(pts)) drawnSegs.push({ ...sg, idx });
  });
  let crossings = 0;
  for (let i = 0; i < drawnSegs.length; i++) {
    for (let j = i + 1; j < drawnSegs.length; j++) {
      const a = drawnSegs[i], b = drawnSegs[j];
      if (a.idx === b.idx || a.o === b.o) continue;
      const h = a.o === 'h' ? a : b;
      const v = a.o === 'v' ? a : b;
      if (v.c > h.lo + 1 && v.c < h.hi - 1 && h.c > v.lo + 1 && h.c < v.hi - 1) crossings++;
    }
  }

  // 4. Grid & CSDM spatial rule checks
  const pos = {};
  const ns = [...gm.nodes.values()];
  for (const n of ns) pos[n.id] = { row: n.row, col: n.col };
  const rows = Math.max(...ns.map(n => n.row)) + 1;
  const cols = Math.max(...ns.map(n => n.col)) + 1;

  const [dReach, cReach] = model.opts.reach;
  const stackRows = !model.opts.lanes && cReach === 2 && [...model.ents.values()].filter(e => e.type === 'SI').length > 1;

  const ruleIssues = [];
  // Check tier mixing
  const byRow = new Map();
  for (const e of model.ents.values()) {
    const p = pos[e.id];
    if (!byRow.has(p.row)) byRow.set(p.row, []);
    byRow.get(p.row).push(e);
  }
  for (const [r, list] of byRow) {
    const types = new Set(list.map(e => e.type));
    if (types.has('BC') && types.has('BA')) ruleIssues.push(`row ${r} mixes BC and BA`);
    if (cReach === 0 && types.has('CI') && (types.has('BS') || types.has('BSO'))) {
      ruleIssues.push(`row ${r} mixes CI with BS/BSO`);
    }
    if (types.has('SP') && types.has('BSO') && cReach === 0) {
      ruleIssues.push(`row ${r} mixes SP with BSO`);
    }
  }

  // Check directional conformance & long edges
  let dirChecked = 0, dirOk = 0, longEdges = 0, manhattanSum = 0;
  for (const rel of model.rels) {
    const a = model.ents.get(rel.from), b = model.ents.get(rel.to);
    const pa = pos[rel.from], pb = pos[rel.to];
    const dr = pb.row - pa.row, dc = pb.col - pa.col;
    const dist = Math.abs(dr) + Math.abs(dc);
    if (rel.sem.kind !== 'strategic') {
      manhattanSum += dist;
      if (dist >= 5) longEdges++;
    }
    const pair = `${a.type}>${b.type}`;
    if (pair === 'BA>SI') {
      dirChecked++;
      if (stackRows ? (dc > 0) : (dr > 0)) dirOk++;
      else ruleIssues.push(`BA>SI wrong dir: ${a.id}->${b.id}`);
    } else if (pair === 'BC>BA') {
      dirChecked++;
      if (dr > 0) dirOk++;
      else ruleIssues.push(`BC>BA not downward: ${a.id}->${b.id}`);
    } else if (pair === 'SI>CI') {
      dirChecked++;
      if (dr > 0) dirOk++;
      else ruleIssues.push(`SI>CI not downward: ${a.id}->${b.id}`);
    } else if (pair === 'CI>CI') {
      dirChecked++;
      const sameNonEmpty = a.ciClass && b.ciClass && a.ciClass === b.ciClass;
      if (sameNonEmpty ? (dr === 0) : (dr >= 0)) dirOk++;
      if (!sameNonEmpty && dr === 0 && !a.ciClass && !b.ciClass) {
        ruleIssues.push(`untyped CI>CI flattened: ${a.id}->${b.id}`);
      }
    } else if (pair === 'TMSO>TMS') {
      dirChecked++;
      if (dReach === 2 ? (dc < 0) : (dr > 0)) dirOk++;
      else ruleIssues.push(`TMSO>TMS wrong dir: ${a.id}->${b.id}`);
    } else if (pair === 'BSO>BS') {
      dirChecked++;
      if (cReach === 2 ? (dc > 0) : (dr > 0)) dirOk++;
      else ruleIssues.push(`BSO>BS wrong dir: ${a.id}->${b.id}`);
    } else if (pair === 'TMSO>SI' && dReach > 0) {
      dirChecked++;
      if (dc > 0) dirOk++;
      else ruleIssues.push(`TMSO>SI not left->right: ${a.id}->${b.id}`);
    } else if (pair === 'BSO>SI' && cReach > 0) {
      dirChecked++;
      if (dc < 0) dirOk++;
      else ruleIssues.push(`BSO>SI not right->left: ${a.id}->${b.id}`);
    } else if (pair === 'TMSO>DCG' && dReach > 0) {
      dirChecked++;
      if (dc > 0) dirOk++;
    } else if (pair === 'DCG>CI') {
      dirChecked++;
      // Either beside (delivery-side DCG) or above (instance-linked DCG)
      if (dr > 0 || (dr === 0 && dc > 0)) dirOk++;
      else ruleIssues.push(`DCG>CI wrong dir: ${a.id}->${b.id}`);
    }
  }

  // Check for empty interior columns
  const usedCols = new Set(ns.map(n => n.col));
  let emptyCols = 0;
  for (let c = 0; c < cols; c++) if (!usedCols.has(c)) emptyCols++;

  return {
    name,
    suite,
    layout: model.opts.lanes ? 'lanes' : `reach ${dReach} ${cReach}`,
    nodes: model.ents.size,
    edges: model.rels.length,
    rows,
    cols,
    area: rows * cols,
    emptyCols,
    routeProblems: routeProblems.length,
    routeProblemDetails: routeProblems.slice(0, 5),
    labelOverlaps,
    crossings,
    bends: drawnBends,
    edgeLen: Math.round(drawnLen),
    manhattanSum,
    longEdges,
    dirOk,
    dirChecked,
    ruleIssues,
    pos,
    svg: rSvg.svg,
    gf: compiled.gf,
  };
}

function runAll() {
  const results = [];
  const slideFiles = fs.readdirSync(EXAMPLES_DIR).filter(f => f.startsWith('slide-') && f.endsWith('.csdm')).sort();
  for (const f of slideFiles) {
    const src = fs.readFileSync(path.join(EXAMPLES_DIR, f), 'utf8');
    results.push(evaluateOne(f.replace(/\.csdm$/, ''), src, 'slides'));
  }
  for (const exp of EXPERIMENTS) {
    results.push(evaluateOne(exp.name, exp.source, 'experiments'));
  }
  return results;
}

function summarize(results, suiteName) {
  const list = results.filter(r => r.suite === suiteName);
  const sum = k => list.reduce((a, r) => a + r[k], 0);
  const dirOk = sum('dirOk'), dirChecked = sum('dirChecked');
  return {
    count: list.length,
    routeProblems: sum('routeProblems'),
    labelOverlaps: sum('labelOverlaps'),
    crossings: sum('crossings'),
    bends: sum('bends'),
    edgeLen: sum('edgeLen'),
    manhattanSum: sum('manhattanSum'),
    longEdges: sum('longEdges'),
    area: sum('area'),
    emptyCols: sum('emptyCols'),
    ruleIssues: list.reduce((a, r) => a + r.ruleIssues.length, 0),
    dirPct: dirChecked ? +(100 * dirOk / dirChecked).toFixed(1) : 100,
    dirOk,
    dirChecked,
  };
}

function diffPos(a, b) {
  let moved = 0;
  for (const id of Object.keys(a)) {
    if (!b[id] || a[id].row !== b[id].row || a[id].col !== b[id].col) moved++;
  }
  return moved;
}

function writeHtml(outPath, current, baseline) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const baseMap = new Map((baseline || []).map(r => [r.name, r]));
  const sections = current.map(r => {
    const b = baseMap.get(r.name);
    const moved = b ? diffPos(b.pos, r.pos) : 0;
    const dx = b ? r.crossings - b.crossings : 0;
    const dl = b ? r.edgeLen - b.edgeLen : 0;
    const di = b ? r.ruleIssues.length - b.ruleIssues.length : 0;
    const changed = b && (moved > 0 || dx !== 0 || dl !== 0 || di !== 0);
    const badge = changed ? `<span class="badge ${dx <= 0 && di <= 0 ? 'good' : 'warn'}">Δxing:${dx >= 0 ? '+' : ''}${dx} Δlen:${dl >= 0 ? '+' : ''}${dl} Δissues:${di >= 0 ? '+' : ''}${di} moved:${moved}</span>` : '<span class="badge same">unchanged</span>';
    const issues = r.ruleIssues.length ? `<ul class="issues">${r.ruleIssues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : '';
    const pair = b
      ? `<div class="pair"><figure><figcaption>Baseline (${b.rows}×${b.cols}, xing ${b.crossings}, len ${b.edgeLen}, issues ${b.ruleIssues.length})</figcaption><div class="svgbox">${b.svg}</div></figure><figure><figcaption>Current (${r.rows}×${r.cols}, xing ${r.crossings}, len ${r.edgeLen}, issues ${r.ruleIssues.length})</figcaption><div class="svgbox">${r.svg}</div></figure></div>`
      : `<div class="svgbox">${r.svg}</div>`;
    return `<section data-suite="${r.suite}" data-changed="${changed ? '1' : '0'}">
      <header><h2>${esc(r.name)}</h2><code>${r.suite} · ${r.layout} · ${r.rows}×${r.cols} · xing:${r.crossings} · len:${r.edgeLen}</code>${badge}</header>
      ${pair}${issues}
    </section>`;
  }).join('\n');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>csdmflow rule-tuning report</title>
<style>
body{margin:0;background:#0d1b26;color:#e6edf3;font:13px/1.45 -apple-system,sans-serif;padding:18px 24px}
header.top{display:flex;gap:14px;align-items:center;border-bottom:1px solid #23405a;padding-bottom:12px;margin-bottom:18px;flex-wrap:wrap}
section{background:#13293a;border:1px solid #23405a;border-radius:8px;padding:12px 14px;margin-bottom:16px}
section header{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px}
h2{font-size:15px;margin:0} code{color:#8fa3b5;font-size:12px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
figure{margin:0;min-width:0} figcaption{color:#8fa3b5;font-size:12px;margin-bottom:4px}
.svgbox{background:#0a1620;border:1px solid #23405a;border-radius:6px;padding:8px;overflow:auto;max-height:460px}
.svgbox svg{max-width:100%;height:auto;display:block}
.badge{font-size:11px;padding:2px 7px;border-radius:10px;margin-left:auto}
.good{background:#163822;color:#73c26a} .warn{background:#3b2a10;color:#f0ac45} .same{background:#1c3144;color:#8fa3b5}
.issues{color:#f0ac45;margin:8px 0 0;padding-left:18px;font-family:ui-monospace,monospace;font-size:11px}
button{background:#1c3144;color:#e6edf3;border:1px solid #2d4e6b;border-radius:5px;padding:4px 10px;cursor:pointer}
button.on{background:#2a5a3a;border-color:#73c26a}
</style></head><body>
<header class="top">
  <strong>csdmflow rule-tuning comparison</strong>
  <button id="f-all" class="on">All</button>
  <button id="f-changed">Changed only</button>
  <button id="f-slides">Slides</button>
  <button id="f-exp">Experiments</button>
</header>
${sections}
<script>
const btns = ['f-all','f-changed','f-slides','f-exp'].map(id=>document.getElementById(id));
function filt(mode){
  btns.forEach(b=>b.classList.toggle('on', b.id===mode));
  document.querySelectorAll('section').forEach(s=>{
    const show = mode==='f-all' || (mode==='f-changed' && s.dataset.changed==='1')
      || (mode==='f-slides' && s.dataset.suite==='slides')
      || (mode==='f-exp' && s.dataset.suite==='experiments');
    s.style.display = show ? '' : 'none';
  });
}
btns.forEach(b=>b.onclick=()=>filt(b.id));
</script></body></html>`;
  fs.writeFileSync(outPath, html);
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const getArg = flag => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const savePath = getArg('--save');
const comparePath = getArg('--compare');
const htmlPath = getArg('--html');
const verbose = args.includes('--verbose');

const results = runAll();
const baseline = comparePath ? JSON.parse(fs.readFileSync(comparePath, 'utf8')) : null;

for (const suite of ['slides', 'experiments']) {
  const s = summarize(results, suite);
  const b = baseline ? summarize(baseline, suite) : null;
  const delta = (k, lowerBetter = true) => {
    if (!b) return '';
    const d = s[k] - b[k];
    if (d === 0) return ' (=)';
    const sign = d > 0 ? '+' : '';
    return ` (${sign}${typeof d === 'number' && !Number.isInteger(d) ? d.toFixed(1) : d})`;
  };
  console.log(`\n=== ${suite.toUpperCase()} (${s.count} diagrams) ===`);
  console.log(`  Hard invariants : routeProblems=${s.routeProblems}${delta('routeProblems')}, labelOverlaps=${s.labelOverlaps}${delta('labelOverlaps')}`);
  console.log(`  Rule conformance: ruleIssues=${s.ruleIssues}${delta('ruleIssues')}, dirAlign=${s.dirPct}% (${s.dirOk}/${s.dirChecked})${delta('dirPct', false)}`);
  console.log(`  Visual quality  : crossings=${s.crossings}${delta('crossings')}, bends=${s.bends}${delta('bends')}, edgeLen=${s.edgeLen}${delta('edgeLen')}, longEdges=${s.longEdges}${delta('longEdges')}`);
  console.log(`  Grid geometry   : area=${s.area}${delta('area')}, emptyCols=${s.emptyCols}${delta('emptyCols')}, manhattan=${s.manhattanSum}${delta('manhattanSum')}`);
}

if (baseline) {
  const baseMap = new Map(baseline.map(r => [r.name, r]));
  console.log('\n=== PER-DIAGRAM CHANGES VS BASELINE ===');
  let any = false;
  for (const r of results) {
    const b = baseMap.get(r.name);
    if (!b) continue;
    const moved = diffPos(b.pos, r.pos);
    const dx = r.crossings - b.crossings;
    const dl = r.edgeLen - b.edgeLen;
    const di = r.ruleIssues.length - b.ruleIssues.length;
    const drp = r.routeProblems - b.routeProblems;
    const dlo = r.labelOverlaps - b.labelOverlaps;
    if (moved || dx || dl || di || drp || dlo) {
      any = true;
      console.log(`  ${r.name.padEnd(50)} | moved:${String(moved).padStart(2)} | xing:${String(b.crossings).padStart(2)}->${String(r.crossings).padStart(2)} | len:${String(b.edgeLen).padStart(5)}->${String(r.edgeLen).padStart(5)} | issues:${b.ruleIssues.length}->${r.ruleIssues.length} | grid:${b.rows}x${b.cols}->${r.rows}x${r.cols}`);
    }
  }
  if (!any) console.log('  (no changes)');
}

if (verbose) {
  console.log('\n=== DETAILED ISSUES & METRICS ===');
  for (const r of results) {
    if (r.ruleIssues.length || r.routeProblems || r.labelOverlaps || r.suite === 'experiments') {
      console.log(`  ${r.name.padEnd(50)} | ${r.rows}x${r.cols} | xing:${String(r.crossings).padStart(2)} | len:${String(r.edgeLen).padStart(5)} | long:${r.longEdges} | route:${r.routeProblems} | lbl:${r.labelOverlaps} | issues:${r.ruleIssues.length}`);
      for (const iss of r.ruleIssues) console.log(`      - ${iss}`);
      for (const rp of r.routeProblemDetails) console.log(`      ! ROUTE: ${rp}`);
    }
  }
}

if (savePath) {
  fs.mkdirSync(path.dirname(path.resolve(savePath)), { recursive: true });
  fs.writeFileSync(savePath, JSON.stringify(results));
  console.log(`\nSaved snapshot -> ${savePath}`);
}
if (htmlPath) {
  fs.mkdirSync(path.dirname(path.resolve(htmlPath)), { recursive: true });
  writeHtml(htmlPath, results, baseline);
  console.log(`Wrote HTML comparison -> ${htmlPath}`);
}
