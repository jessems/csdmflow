// BSO transport — what to move to carry the modelling around some business
// service offerings from this instance to another.
//
// Paste tools/bg-scripts/paste/bso-transport.js (not this file) into
// Scripts - Background, global scope, fill in SERVICES and run it. It reads, never
// writes. It prints:
//   1. one link per table to the list of the records to export, filtered by
//      sys_id: open it, right-click a column header › Export › XML
//   2. the order to import the files in on the target
//   3. for each service instance, the dynamic CI groups to add to it by hand
//      on the target (Manual population method), with a link to it
//
// What it collects is set by lib/transport.js, shared with bso-tag.

// The business services, and the offerings of each to transport. The names
// are there to read; the numbers decide (a sys_id works too). An offering's
// number is often BSN… out of the box, like a service's. For example:
//   var SERVICES = [
//     { "name": "Email", "number": "BSN0001001", "offerings": [
//       { "name": "Email Standard", "number": "BSN0001002" },
//       { "name": "Email Premium", "number": "BSN0001005" }
//     ] }
//   ];
var SERVICES = [
];
var TARGET_INSTANCE = ''; // the target's instance name (e.g. 'acmeprod'), for the links in the manual steps; '' links to this instance

//#include lib/csdm-graph.js
//#include lib/walk.js
//#include lib/cmdb.js
//#include lib/transport.js

(function () {
  // which copy of the script ran (set by build.js)
  gs.print('bso-transport version ' + (typeof SCRIPT_VERSION === 'undefined' ? 'unbuilt' : SCRIPT_VERSION));
  var t = Transport.collect(SERVICES);
  t.warnings.forEach(function (w) { gs.print('warning: ' + w); });
  if (t.error) return gs.print(t.error);
  var str = Transport.str, values = Transport.values, isGroup = Transport.isGroup;
  var sis = t.sis, lists = t.lists;

  var source = Cmdb.baseUrl();
  var plain = function (n) { return /^[a-z0-9][a-z0-9-]*$/i.test(n); };
  var targetName = plain(str(TARGET_INSTANCE)) ? str(TARGET_INSTANCE) : Cmdb.instance();
  var target = plain(targetName) ? 'https://' + targetName + '.service-now.com/' : '';
  var on = targetName || 'the target';
  var listUrl = function (table, ids) {
    var q = 'sys_idIN' + ids.slice().sort().join(',');
    return (source ? source + table + '_list.do?sysparm_query=' + encodeURIComponent(q) : table + ' filtered on ' + q);
  };

  var counts = [values(sis).length + ' service instances', Object.keys(t.dcigs).length + ' dynamic CI groups',
    t.groups.length + ' CMDB groups', t.queries.length + ' encoded queries', t.rels.length + ' relationships'];
  gs.print('Transport of ' + t.bsos.length + ' offering' + (t.bsos.length > 1 ? 's' : '') + ': ' + counts.join(', ') + '\n' +
    t.plan.map(function (l) { return '  ' + l; }).join('\n'));

  var out = ['', '--- 1. Export from ' + (Cmdb.instance() || 'this instance') + ': open each list, right-click a column header › Export › XML ---'];
  lists.forEach(function (l, i) {
    out.push((i + 1) + '. ' + l[0] + ' (' + l[1].length + ')');
    out.push('   ' + (l[1].length ? listUrl(l[0], l[1]) : 'nothing to export'));
  });
  var last = lists.length;
  out.push('', '--- 2. Import on ' + on + ': right-click a column header in any list › Import XML, files 1–' + (last - 1) + ' in this order ---');
  out.push('', '--- 3. Add the dynamic CI groups to each service instance on ' + on + ' ---');
  out.push('Open it (or find it under CSDM › Manage Technology Management Services › Application Service), then on the Populate the Application Service tab:');
  values(sis).sort(function (a, b) { return a.rec.name < b.rec.name ? -1 : 1; }).forEach(function (s) {
    var link = target ? ' ' + target + s.rec.table + '.do?sys_id=' + s.rec.id : '';
    var names = values(s.groups).map(function (g) { return g.name; }).sort();
    if (isGroup(s.rec)) {
      out.push('- ' + s.rec.name + ': populated by the Dynamic CI Group method; its group comes with file 3. Nothing to do.');
    } else if (s.rec.table !== 'cmdb_ci_service_discovered') {
      out.push('- ' + s.rec.name + link + ': a ' + s.rec.classLabel + ' (' + s.rec.table + '), not a manually populated instance. Check its population by hand.');
    } else if (!names.length) {
      out.push('- ' + s.rec.name + link + ': no dynamic CI groups found on it. Compare its map with the source by hand.');
    } else {
      out.push('- ' + s.rec.name + link);
      out.push('    Choose Manual, Class "Dynamic CI Group", CI "' + names[0] + '".');
      if (names.length > 1) out.push('    Then Add Method and do the same for: ' + names.slice(1).map(function (g) { return '"' + g + '"'; }).join(', ') + '.');
      out.push('    Save.');
    }
  });
  out.push('', '--- 4. Then import file ' + last + ' (cmdb_rel_ci) on ' + on + ' ---');
  out.push('', '--- 5. Check each instance\'s map against the source, and that no relationship is there twice ---');
  gs.print(out.join('\n'));
})();
