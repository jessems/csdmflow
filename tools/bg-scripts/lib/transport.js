// transport — which records carry the modelling around some business service
// offerings to another instance; shared by bso-transport (lists to export)
// and bso-tag (tags them). Only reads. ES5, global scope; needs lib/walk.js
// and lib/cmdb.js.
//
// SERVICES is an array of business services, each with the offerings of it
// to take: [{name, number, offerings: [{name, number}]}]. The names are there
// to read; the numbers decide (a sys_id works too).
//
// From the offerings it collects:
//   - the service instances they depend on (Depends on::Used by)
//   - the dynamic CI groups that populate those instances: related to them by
//     Contains or Depends on, or on their maps (svc_ci_assoc); an instance
//     populated by the Dynamic CI Group method is a group record itself
//   - the CMDB groups behind the dynamic CI groups, and their encoded queries
//   - the relationships to take: offering -> instance, and tech offering
//     Contains instance or group. An instance's relationships to its groups
//     are left out: populating it on the target creates them.

var Transport = (function () {
  var DEPENDS = 'Depends on::Used by', CONTAINS = 'Contains::Contained by';
  var CHUNK = 200;

  function str(v) { return v == null ? '' : '' + v; }
  function uniq(xs) {
    var seen = {};
    return xs.filter(function (x) { return x && !seen[x] && (seen[x] = true); });
  }
  function values(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
  function isArray(x) { return Object.prototype.toString.call(x) === '[object Array]'; }
  function isGroup(rec) { return rec.ancestors.indexOf('cmdb_ci_query_based_service') >= 0; }
  // Each row of `table` whose `field` is one of `ids`, in chunks; `extra` adds conditions.
  function eachIn(table, field, ids, fn, extra) {
    ids = uniq(ids);
    for (var i = 0; i < ids.length; i += CHUNK) {
      var gr = new GlideRecord(table);
      gr.addQuery(field, 'IN', ids.slice(i, i + CHUNK).join(','));
      if (extra) extra(gr);
      gr.query();
      while (gr.next()) fn(gr);
    }
  }

  /**
   * The records to take, from SERVICES.
   * @returns {{error?: string, warnings: string[], plan: string[], bsos: Rec[],
   *   sis: Object<string, {rec: Rec, groups: Object<string, Rec>}>, dcigs: Object<string, Rec>,
   *   groups: string[], queries: string[], rels: string[], lists: Array<Array>}}
   *   lists: [table, sys_ids] in import order, the instances one list per class
   */
  function collect(SERVICES) {
    var result = { warnings: [], plan: [], bsos: [], sis: {}, dcigs: {}, groups: [], queries: [], rels: [], lists: [] };
    if (!isArray(SERVICES) || !SERVICES.length) {
      result.error = 'Fill in SERVICES first: the business services and their offerings.';
      return result;
    }
    // relationship types by their stored name, not their display text
    var typeId = {}, typeName = {};
    eachIn('cmdb_rel_type', 'name', [DEPENDS, CONTAINS], function (gr) {
      typeId[str(gr.getValue('name'))] = str(gr.getUniqueValue());
      typeName[str(gr.getUniqueValue())] = str(gr.getValue('name'));
    });
    // relationships of these types with `end` ('parent' or 'child') one of ids: [{id, parent, child, type}]
    function rels(end, ids, names) {
      var out = [];
      var types = names.map(function (n) { return typeId[n]; }).filter(function (t) { return t; });
      if (!types.length) return out;
      eachIn('cmdb_rel_ci', end, ids, function (gr) {
        out.push({ id: str(gr.getUniqueValue()), parent: str(gr.getValue('parent')), child: str(gr.getValue('child')), type: typeName[str(gr.getValue('type'))] });
      }, function (gr) { gr.addQuery('type', 'IN', types.join(',')); });
      return out;
    }

    // the offerings, service by service; each is checked against its service
    var bsos = result.bsos, problems = result.warnings, plan = result.plan;
    SERVICES.forEach(function (svc, i) {
      if (!svc || typeof svc !== 'object') return problems.push('SERVICES[' + i + '] is not a service object; left out.');
      var title = (svc.name || '(no name)') + ' (' + (svc.number || 'no number') + ')';
      var svcId = '';
      if (!svc.number) {
        problems.push('The service ' + title + ' has no number, so its offerings are not checked against it.');
      } else {
        var sg = new GlideRecord('cmdb_ci_service');
        sg.addQuery(/^[0-9a-f]{32}$/.test(str(svc.number)) ? 'sys_id' : 'number', str(svc.number));
        sg.query();
        if (sg.next()) {
          svcId = str(sg.getUniqueValue());
          if (svc.name && str(sg.getValue('name')) !== str(svc.name)) problems.push('The service ' + svc.number + ' is called "' + str(sg.getValue('name')) + '" here, not "' + svc.name + '".');
        } else {
          problems.push('No service with number ' + title + ', so its offerings are not checked against it.');
        }
      }
      if (!isArray(svc.offerings) || !svc.offerings.length) return problems.push('The service ' + title + ' has no offerings; nothing to take for it.');
      var mine = [];
      svc.offerings.forEach(function (o, j) {
        var key = o && typeof o === 'object' ? str(o.number) : '';
        if (!key) return problems.push('Offering ' + (j + 1) + ' of ' + title + ' has no number; left out.');
        var id = Cmdb.findOffering(key);
        var rec = id && Cmdb.read([id])[id];
        if (!rec) return problems.push('No service offering with sys_id or number "' + key + '" (' + (o.name || 'no name') + '); left out.');
        var kind = CsdmWalk.classify(rec);
        if (kind !== 'BSO') {
          return problems.push(rec.name + ' (' + (rec.number || id) + ') is ' +
            (kind ? 'a ' + kind : 'an offering of neither a business nor a technology management service') + ', not a BSO; left out.');
        }
        if (o.name && rec.name !== str(o.name)) problems.push('The offering ' + key + ' is called "' + rec.name + '" here, not "' + o.name + '".');
        if (svcId && rec.parentId !== svcId) problems.push(rec.name + ' (' + rec.number + ') is not an offering of ' + title + '; taken anyway.');
        mine.push(rec.name + ' (' + rec.number + ')');
        if (bsos.every(function (b) { return b.id !== rec.id; })) bsos.push(rec);
      });
      if (mine.length) plan.push(title + ': ' + mine.join(', '));
    });
    if (!bsos.length) {
      result.error = 'No business service offerings to take.';
      return result;
    }

    var exportRels = {}; // sys_id -> true: the cmdb_rel_ci records to export

    // offering -> service instance
    var sis = result.sis; // sys_id -> {rec, groups: {sys_id: Rec}}
    var bsoRels = rels('parent', bsos.map(function (b) { return b.id; }), [DEPENDS]);
    var children = Cmdb.read(bsoRels.map(function (r) { return r.child; }));
    bsoRels.forEach(function (r) {
      var rec = children[r.child];
      if (!rec || CsdmWalk.typeFrom(rec, 'BSO', r.type) !== 'SI') return;
      exportRels[r.id] = true;
      if (!sis[rec.id]) sis[rec.id] = { rec: rec, groups: {} };
    });

    // the dynamic CI groups populating each instance: related either way, or on its map
    var mapped = Object.keys(sis).filter(function (id) { return !isGroup(sis[id].rec); });
    var pairs = []; // [instance, record]
    rels('parent', mapped, [DEPENDS, CONTAINS]).forEach(function (r) { pairs.push([r.parent, r.child]); });
    rels('child', mapped, [DEPENDS, CONTAINS]).forEach(function (r) { pairs.push([r.child, r.parent]); });
    eachIn('svc_ci_assoc', 'service_id', mapped, function (gr) { pairs.push([str(gr.getValue('service_id')), str(gr.getValue('ci_id'))]); });
    var linked = Cmdb.read(pairs.map(function (p) { return p[1]; }));
    pairs.forEach(function (p) {
      var rec = linked[p[1]];
      if (rec && isGroup(rec) && sis[p[0]]) sis[p[0]].groups[rec.id] = rec;
    });

    // every dynamic CI group record: the groups, and instances stored as groups
    var dcigs = result.dcigs;
    values(sis).forEach(function (s) {
      if (isGroup(s.rec)) dcigs[s.rec.id] = s.rec;
      values(s.groups).forEach(function (g) { dcigs[g.id] = g; });
    });

    // tech offering Contains instance or group
    var reached = Object.keys(sis).concat(Object.keys(dcigs));
    var tmsoRels = rels('child', reached, [CONTAINS]);
    var parents = Cmdb.read(tmsoRels.map(function (r) { return r.parent; }));
    tmsoRels.forEach(function (r) {
      if (parents[r.parent] && CsdmWalk.classify(parents[r.parent]) === 'TMSO') exportRels[r.id] = true;
    });

    // the CMDB groups behind the dynamic CI groups, and their encoded queries
    var groups = [], noGroup = [];
    eachIn('cmdb_ci_query_based_service', 'sys_id', Object.keys(dcigs), function (gr) {
      var g = str(gr.getValue('cmdb_group'));
      if (g) groups.push(g);
      else noGroup.push(str(gr.getValue('name')));
    });
    groups = uniq(groups);
    var queries = [];
    eachIn('cmdb_group_contains_encoded_query', 'group', groups, function (gr) { queries.push(str(gr.getUniqueValue())); });
    // other ways of filling a group that the lists below leave out
    var groupName = {};
    eachIn('cmdb_group', 'sys_id', groups, function (gr) { groupName[str(gr.getUniqueValue())] = str(gr.getValue('group_name')); });
    var other = {};
    noGroup.forEach(function (n) { problems.push('The dynamic CI group ' + n + ' has no CMDB group.'); });
    [['cmdb_group_contains_qb_query', 'saved queries'], ['cmdb_group_contains_ci', 'manually added CIs']].forEach(function (t) {
      eachIn(t[0], 'group', groups, function (gr) {
        var g = str(gr.getValue('group'));
        other[g + '|' + t[1]] = (groupName[g] || g) + ' also has ' + t[1] + ' (' + t[0] + '), which these lists leave out.';
      });
    });
    values(other).forEach(function (w) { problems.push(w); });

    // one list per table; the instances per class, as XML is imported per table
    var byClass = {};
    values(sis).forEach(function (s) {
      if (!isGroup(s.rec)) (byClass[s.rec.table] = byClass[s.rec.table] || []).push(s.rec.id);
    });
    var lists = [
      ['cmdb_group', groups],
      ['cmdb_group_contains_encoded_query', queries],
      ['cmdb_ci_query_based_service', Object.keys(dcigs)]
    ];
    Object.keys(byClass).sort(function (a, b) {
      return (a === 'cmdb_ci_service_discovered' ? -1 : b === 'cmdb_ci_service_discovered' ? 1 : a < b ? -1 : 1);
    }).forEach(function (cls) { lists.push([cls, byClass[cls]]); });
    lists.push(['cmdb_rel_ci', Object.keys(exportRels)]);
    result.groups = groups;
    result.queries = queries;
    result.rels = Object.keys(exportRels);
    result.lists = lists;
    return result;
  }

  return { collect: collect, eachIn: eachIn, isGroup: isGroup, str: str, values: values };
})();
