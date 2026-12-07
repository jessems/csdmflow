// BSO tag — tags the records that carry the modelling around some business
// service offerings, so they can be found, filtered and exported by tag.
//
// Paste tools/bg-scripts/paste/bso-tag.js (not this file) into
// Scripts - Background, global scope, fill in SERVICES and TAG and run it.
// With DRY_RUN = true (the default) it only says what it would tag. With
// DRY_RUN = false it writes: one label_entry per record not tagged yet. It
// never removes a tag or changes any other record.
//
// It tags the same records bso-transport lists, as lib/transport.js collects
// them: the CMDB groups, their encoded queries, the dynamic CI groups, the
// service instances and the relationships offering -> instance and tech
// offering Contains instance or group.

// The business services, and the offerings of each to tag around. The names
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
var TAG = '';             // the tag's sys_id: a record in the label table
var DRY_RUN = true;       // true: only say what would be tagged; false: tag the records

//#include lib/csdm-graph.js
//#include lib/walk.js
//#include lib/cmdb.js
//#include lib/transport.js

(function () {
  // which copy of the script ran (set by build.js)
  gs.print('bso-tag version ' + (typeof SCRIPT_VERSION === 'undefined' ? 'unbuilt' : SCRIPT_VERSION));
  var str = Transport.str, eachIn = Transport.eachIn;
  var dry = DRY_RUN !== false; // anything but an explicit false only reads

  var tagId = str(TAG).replace(/^\s+|\s+$/g, '');
  if (!/^[0-9a-f]{32}$/.test(tagId)) return gs.print('Set TAG to the sys_id of a tag (a record in the label table) first.');
  var tag = new GlideRecord('label');
  if (!tag.get(tagId)) return gs.print('No tag with sys_id ' + tagId + ' in the label table.');
  var tagName = str(tag.getValue('name'));
  if (str(tag.getValue('active')) === 'false') gs.print('warning: the tag ' + tagName + ' is not active.');
  if (str(tag.getValue('viewable_by')) === 'me') gs.print('warning: only the owner of the tag ' + tagName + ' sees it (Viewable by: Me).');

  var t = Transport.collect(SERVICES);
  t.warnings.forEach(function (w) { gs.print('warning: ' + w); });
  if (t.error) return gs.print(t.error);

  gs.print((dry ? 'Dry run: nothing is written. Set DRY_RUN = false to tag.\n' : '') +
    'Tag "' + tagName + '" on the records of ' + t.bsos.length + ' offering' + (t.bsos.length > 1 ? 's' : '') + ':\n' +
    t.plan.map(function (l) { return '  ' + l; }).join('\n'));

  var out = [''], total = { tagged: 0, already: 0, failed: 0 };
  t.lists.forEach(function (l) {
    var table = l[0], ids = l[1];
    if (!ids.length) return out.push(table + ': nothing to tag');
    // records that carry the tag already are left alone
    var has = {};
    eachIn('label_entry', 'table_key', ids, function (gr) { has[str(gr.getValue('table_key'))] = true; },
      function (gr) { gr.addQuery('label', tagId); });
    var todo = ids.filter(function (id) { return !has[id]; });
    var done = 0, failed = [];
    if (!dry) {
      var seen = {};
      eachIn(table, 'sys_id', todo, function (gr) {
        var id = str(gr.getUniqueValue());
        seen[id] = true;
        var cls = str(gr.getValue('sys_class_name')) || table;
        var type = str(gr.getClassDisplayValue()) || cls;
        var display = str(gr.getDisplayValue()) || id;
        var e = new GlideRecord('label_entry');
        e.initialize();
        e.setValue('label', tagId);
        e.setValue('table', cls);
        e.setValue('table_key', id);
        e.setValue('id_type', type);
        e.setValue('id_display', display);
        e.setValue('title', type + ' - ' + display);
        e.setValue('url', cls + '.do?sys_id=' + id + '&sysparm_view=');
        e.setValue('read', 'no');
        if (e.insert()) done++;
        else failed.push(id);
      });
      todo.forEach(function (id) { if (!seen[id]) failed.push(id); });
    }
    var already = ids.length - todo.length;
    total.already += already;
    total.tagged += dry ? todo.length : done;
    total.failed += failed.length;
    out.push(table + ': ' + (dry ? todo.length + ' to tag' : done + ' tagged') + ', ' + already + ' tagged already' +
      (failed.length ? ', ' + failed.length + ' failed (' + failed.join(', ') + ')' : ''));
  });
  out.push('', (dry ? 'Would tag ' : 'Tagged ') + total.tagged + ' record' + (total.tagged === 1 ? '' : 's') + '; ' +
    total.already + ' had the tag already' + (total.failed ? '; ' + total.failed + ' failed' : '') + '.');
  gs.print(out.join('\n'));
})();
