#!/usr/bin/env node
'use strict';

// Relationship rules that are not covered by an example diagram.
const { compileCsdm, parseCsdm } = require('../src/csdm');
const { renderSvg } = require('../src/gridflow');

let failed = 0;
function check(what, fn) {
  try { fn(); } catch (err) { failed++; console.error(`FAIL ${what}: ${err.message}`); }
}
function eq(actual, expected) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

const SI_DCG = `SI mail: Mail Gateway Prod
DCG gw: Mail Gateways
CI(Linux Server) hosts: mailgw-01, mailgw-02
`;

check('a service instance contains the dynamic CI group that populates it', () => {
  const { warnings, gf } = compileCsdm(SI_DCG + 'mail -> gw\ngw -> hosts\n');
  eq(warnings, []);
  if (!/Contains/.test(gf)) throw new Error('no "Contains" label in ' + gf);
});

check('written the other way round, the line is turned to CSDM direction', () => {
  const { warnings } = compileCsdm(SI_DCG + 'gw -> mail\n');
  eq(warnings, []);
  const r = parseCsdm(SI_DCG + 'gw -> mail\n').rels[0];
  eq([r.from, r.to, r.sem.label], ['mail', 'gw', 'Contains']);
});

check('it renders', () => {
  const r = renderSvg(compileCsdm(SI_DCG + 'mail -> gw\ngw -> hosts\n').gf);
  eq(r.nodes.map(n => n.id).filter(id => ['mail', 'gw', 'hosts'].includes(id)).sort(), ['gw', 'hosts', 'mail']);
});

// An instance depending on several groups, each with its own members: the
// groups sit side by side in the tier below the instance, as its service map
// would, each group's members under it. The group the tech offering also
// links to comes first, on the offering's side, so their lines don't merge.
check("an instance's groups sit in a row below it, members under each group", () => {
  const { gf } = compileCsdm(`SI wlan: WLAN
TMSO wlan-ops: WLAN Operations
BSO byod: BYOD WLAN
DCG g1: Group One
DCG g2: Group Two
DCG g3: Group Three
CI(Wireless Access Point) m1: "13'952 CIs"
CI(Wireless Access Point) m2: "3'829 CIs"
CI(Wireless Access Point) m3: "16'321 CIs"
byod -> wlan
wlan-ops -> wlan
wlan-ops -> g2
wlan -> g1 : Depends On
wlan -> g2 : Depends On
wlan -> g3 : Depends On
g1 -> m1
g2 -> m2
g3 -> m3
`);
  const rows = gf.split('\n').filter(l => l.startsWith('row ')).map(l => l.slice(4).replace(/\["[^"]*"\]/g, '').split(/\s+/));
  const at = id => { const r = rows.findIndex(cells => cells.includes(id)); return [r, rows[r].indexOf(id)]; };
  const [siRow, siCol] = at('wlan');
  const groups = ['g2', 'g1', 'g3'].map(at);
  eq(groups.map(([r]) => r), [siRow + 1, siRow + 1, siRow + 1]);
  eq(groups.map(([, c]) => c), [siCol - 1, siCol, siCol + 1]);
  eq(['m2', 'm1', 'm3'].map(at), groups.map(([r, c]) => [r + 1, c]));
});

// A group that only a tech offering links to keeps the reference slides'
// place: on the delivery side, in the row of its members.
check('a group under a tech offering only stays beside its members', () => {
  const { gf } = compileCsdm(`SI app: App Prod
TMSO ops: Server Ops
DCG servers: All Servers
CI(Linux Server) hosts: web01, web02
ops -> app
ops -> servers
servers -> hosts
`);
  const rows = gf.split('\n').filter(l => l.startsWith('row ')).map(l => l.slice(4).replace(/\["[^"]*"\]/g, '').split(/\s+/));
  const row = id => rows.findIndex(cells => cells.includes(id));
  eq(row('servers'), row('hosts'));
});

// A tech offering and an instance both linked to one group: the offering's
// "Contains" and the instance's "Depends On" look alike, and would merge into
// one trunk with two labels. The offering's line gets a lane of its own and
// arrives with its own arrowhead.
check("an offering's line into an instance's group doesn't merge with the instance's", () => {
  const browser = require('../src/browser');
  const { gf } = compileCsdm(`SI wlan: WLAN
TMSO ops: WLAN Ops
TMSO ops2: More Ops
BSO byod: BYOD
DCG g1: One
DCG g2: Two
DCG g3: Three
byod -> wlan
ops -> wlan
ops -> g2
ops2 -> g3
wlan -> g1 : Depends On
wlan -> g2 : Depends On
wlan -> g3 : Depends On
`);
  eq(gf.split('\n').filter(l => / lane=offering/.test(l)).map(l => l.split(' ')[0] + '>' + l.split(' ')[2]).sort(), ['ops2>g3', 'ops>g2']);
  const arrowsInto = (source, id) => {
    const s = browser.scene(source, { lang: 'gf' });
    const box = s.items.find(i => i.type === 'node' && i.id === id);
    return s.items.filter(i => i.role === 'edge' && i.arrowEnd).map(i => i.points[i.points.length - 1])
      .filter(p => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y - 1 && p.y <= box.y + box.h + 1).length;
  };
  eq(arrowsInto(gf, 'g2'), 2);
  eq(arrowsInto(gf.replace(/ lane=offering/g, ''), 'g2'), 1); // what the lane prevents
});

// link <id> "<url>": the box becomes a link in the SVG, PowerPoint and draw.io
check('a linked box opens its url, in every format', () => {
  const browser = require('../src/browser');
  const { toPptx, toDrawio } = require('../src/export');
  const url = 'https://dev.service-now.com/cmdb_ci.do?sys_id=1&x=#y';
  const src = `BA a: App\nSI b: Prod\na -> b\nlink b "${url.replace(/#/g, '#35;')}"\n`;
  const { svg } = renderSvg(compileCsdm(src).gf);
  eq(svg.match(/<a [^>]*>/g), ['<a href="https://dev.service-now.com/cmdb_ci.do?sys_id=1&amp;x=#y" target="_blank" rel="noopener noreferrer">']);
  if (!/<a [^>]*>\n<g data-id="b">/.test(svg)) throw new Error('the link does not wrap box b');
  const sc = browser.scene(src);
  if (!toDrawio(sc).includes('link="https://dev.service-now.com/cmdb_ci.do?sys_id=1&amp;x=#y"')) throw new Error('no link in draw.io');
  const pptx = Buffer.from(toPptx(sc)).toString('latin1');
  if (!/hlinkClick r:id="rIdLink1"/.test(pptx) || !/Id="rIdLink1"[^>]*TargetMode="External"/.test(pptx)) throw new Error('no hyperlink in PowerPoint');
});

check('only web links, and only to boxes that exist', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x', 'https://a b']) {
    let err = null;
    try { compileCsdm(`SI b: B\nlink b "${bad}"\n`); } catch (e) { err = e; }
    if (!err || !/only http and https/.test(err.message)) throw new Error(`accepted ${bad}`);
  }
  let err = null;
  try { compileCsdm('SI b: B\nlink nope "https://x"\n'); } catch (e) { err = e; }
  if (!err || !/unknown entity "nope"/.test(err.message)) throw new Error('accepted an unknown box');
});

const gridOf = src => {
  const rows = compileCsdm(src).gf.split('\n').filter(l => l.startsWith('row '))
    .map(l => l.slice(4).replace(/\["[^"]*"\]/g, '').split(/\s+/));
  return id => { const r = rows.findIndex(cells => cells.includes(id)); return [r, rows[r].indexOf(id)]; };
};

check('layout row keeps capabilities above platform-host applications', () => {
  const at = gridOf(`layout row
BC cap: Collab
BA host: Suite Host
BA a1: Chat
BA a2: Mail
SI s1: Chat Prod
SI s2: Mail Prod
cap -> a1
cap -> a2
a1 -> host
a2 -> host
a1 -> s1
a2 -> s2
`);
  if (!(at('cap')[0] < at('host')[0] && at('host')[0] < at('s1')[0])) {
    throw new Error(`expected cap < host < s1 rows, got ${at('cap')[0]}, ${at('host')[0]}, ${at('s1')[0]}`);
  }
});

check('without instances, CIs hanging off offerings do not collide with the BS row', () => {
  const at = gridOf(`layout tiers
BS bs: Workplace
BSO b1: Laptop
BSO b2: Desktop
CI c1: Laptop-01
CI c2: Desktop-01
b1 -> bs
b2 -> bs
b1 -> c1 : Depends On
b2 -> c2 : Depends On
`);
  if (at('c1')[0] === at('bs')[0] || at('c2')[0] === at('bs')[0]) {
    throw new Error(`CI collided with BS row ${at('bs')[0]}`);
  }
});

check('untyped CI chains descend row by row instead of flattening as peers', () => {
  const at = gridOf(`SI s: App Prod
CI c1: API
CI c2: Server
CI c3: DB
s -> c1
c1 -> c2
c2 -> c3
`);
  eq([at('c1')[0], at('c2')[0], at('c3')[0]], [at('s')[0] + 1, at('s')[0] + 2, at('s')[0] + 3]);
});

check('multi-member and shared instance DCGs center under their SIs without member drift', () => {
  const at = gridOf(`SI s1: One
SI s2: Two
SI s3: Three
DCG d1: D1
DCG ds: Shared
DCG d3: D3
CI(Server) m1a: "10 CIs"
CI(Server) m1b: "5 CIs"
CI(Server) ms: "20 CIs"
CI(Server) m3: "8 CIs"
s1 -> d1 : Depends On
s1 -> ds : Depends On
s2 -> ds : Depends On
s3 -> ds : Depends On
s3 -> d3 : Depends On
d1 -> m1a
d1 -> m1b
ds -> ms
d3 -> m3
`);
  if (!(at('d1')[1] < at('ds')[1] && at('ds')[1] < at('d3')[1])) {
    throw new Error(`expected d1 < ds < d3 cols, got ${at('d1')[1]}, ${at('ds')[1]}, ${at('d3')[1]}`);
  }
  eq(at('ms')[1], at('ds')[1]);
  eq(at('m3')[1], at('d3')[1]);
});

check('reach 1 orders delivery offerings by target row regardless of declaration order', () => {
  const at = gridOf(`layout reach 1 2
SI s: App Prod
CI(Application) app: App
CI(Server) srv: Srv
DCG d: Servers
TMSO srv-ops: Server Ops
TMS infra: Hosting
TMSO app-ops: App Ops
TMS apps: App Mgmt
s -> app
app -> srv
d -> srv
srv-ops -> d
srv-ops -> infra
app-ops -> s
app-ops -> apps
`);
  if (!(at('app-ops')[0] < at('apps')[0] && at('apps')[0] < at('srv-ops')[0] && at('srv-ops')[0] < at('infra')[0])) {
    throw new Error(`unexpected delivery order: app-ops=${at('app-ops')[0]}, apps=${at('apps')[0]}, srv-ops=${at('srv-ops')[0]}, infra=${at('infra')[0]}`);
  }
});

if (failed) process.exit(1);
console.log('relations: ok');
