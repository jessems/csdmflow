# Background scripts

Scripts to paste into **System Definition › Scripts - Background** (global
scope) on a ServiceNow instance. Each one reads part of the CMDB: `bso-visualizer`
prints it as a csdmflow diagram, `bso-transport` lists what to export to move
it to another instance, and `bso-tag` tags those records. They only read,
except `bso-tag` with `DRY_RUN = false`, which adds tags. These files are not
part of the npm package.

The easiest way to get one is the [Tools page](https://jessems.github.io/csdmflow/tools.html):
**Copy script** puts the paste-ready file on your clipboard.

**Paste the file in [`paste/`](paste/), not the one beside this README.** A
background script has to be one block, so `npm run bg-scripts` builds each
script with its `//#include`d libraries inlined.

| Script | Starts from | Draws |
|---|---|---|
| [`bso-visualizer.js`](bso-visualizer.js) | a business service offering's sys_id or number (`ROOT`); a tech offering or a business service is refused | the offering, its business service and portfolio, its service instances, their applications, tech offerings and dynamic CI groups, the groups' tech offerings and members, and each instance's service map |
| [`bso-transport.js`](bso-transport.js) | business services and the offerings of each (`SERVICES`: an array of `{name, number, offerings: [{name, number}]}`); a tech offering is left out | no diagram: what to move to carry the offerings' modelling to another instance. One link per table to a list filtered to the records to export as XML (CMDB groups, their encoded queries, dynamic CI groups, service instances, relationships), the import order, and for each service instance the dynamic CI groups to add back by hand on the target (`TARGET_INSTANCE`) |
| [`bso-tag.js`](bso-tag.js) | the same `SERVICES` as `bso-transport`, a tag's sys_id (`TAG`) and `DRY_RUN` | no diagram: tags the records `bso-transport` lists, one `label_entry` per record that lacks the tag. **Writes** unless `DRY_RUN` is left `true` (the default); never removes a tag |

## What gets walked

[`lib/walk.js`](lib/walk.js) decides which records belong in a picture. It uses
the same rules as the ITFM 2.0 Inspector (`src/server/graph/model.ts`), so a
script and the inspector draw the same cluster:

- **`FOLLOW`**: which types each type leads on to. From an offering the walk
  reaches its service but never that service's other offerings.
- **`LINKS`**: which relationship types count for each pair of types, by their
  stored name. The query asks only for those types.
- **Service maps** are read downwards from an instance, at most `MAX_CI_DEPTH`
  hops. Going up from a shared server would pull in other applications.
- **A group's members** are counted per class, not read. One `GlideAggregate`
  on `svc_ci_assoc` (which the platform keeps up to date) covers every group in
  a ring. Each class becomes one box, "Windows Server" / "1'250 CIs", and the
  walk doesn't continue from it.
- **A Dynamic CI Group record** is an instance when a business offering
  reaches it and a group when a tech offering does. ServiceNow stores an
  application service populated by the Dynamic CI Group method in the group
  table itself.
- **Offerings** are business or tech offerings depending on the class of their
  parent service. Services that are neither stay out.

[`lib/cmdb.js`](lib/cmdb.js) feeds the walk from the instance. It reads one
ring of records at a time, so a ring of 200 CIs takes a few queries, not
hundreds.

`bso-visualizer` prints three things (`bso-transport` and `bso-tag` print their own reports instead):

1. **The csdmflow source.** Paste it into the
   [playground](https://jessems.github.io/csdmflow/) or save it as a `.csdm` file.
2. **An editor link** that opens the diagram directly. The source in it is
   compressed (`#z=`, deflate then base64url), so it stays a few hundred
   characters for a typical cluster. Every box in the diagram links to its
   record on the instance (`https://<instance_name>.service-now.com/`, from the
   `instance_name` property); a stack of CIs or a member
   count links to the list of those CIs.
3. **The csdm-graph JSON** on one line. This is the data behind the diagram.
   To turn copied output back into source, maybe with another layout, run:
   ```sh
   node tools/bg-scripts/lib/csdm-graph.js output.txt --layout tiers > cluster.csdm
   ```

## What gets transported

[`lib/transport.js`](lib/transport.js) collects the records `bso-transport`
lists and `bso-tag` tags, from `SERVICES`: the service instances the offerings
depend on, the dynamic CI groups that populate them, the CMDB groups behind
those and their encoded queries, and the relationships offering → instance and
tech offering *Contains* instance or group. An instance's own relationships to
its groups are left out: populating it on the target recreates them.

## The csdm-graph format

Every script builds the same intermediate format. The JSDoc types in
[`lib/csdm-graph.js`](lib/csdm-graph.js) define it, and `CsdmGraph.validate`
checks a graph against them.

```json
{
  "format": "csdm-graph",
  "version": 1,
  "source": { "script": "bso-visualizer", "instance": "dev12345", "generatedAt": "2026-10-21T07:02:36Z", "root": "<sys_id>" },
  "nodes": [
    { "id": "<sys_id>", "type": "BSO", "name": "Email Standard", "table": "service_offering", "number": "BSN0001002" },
    { "id": "<sys_id>", "type": "CI", "name": "ex01", "table": "cmdb_ci_win_server", "className": "Windows Server" }
  ],
  "edges": [
    { "from": "<sys_id>", "to": "<sys_id>", "via": "cmdb_rel_ci", "rel": "Depends on::Used by" }
  ],
  "warnings": []
}
```

- **Nodes are CMDB records.** `id` is the record's sys_id. `type` is one of
  csdmflow's entity types (`BC BA SI TMS TMSO DCG CI BSO BS SP`).
- **Edges point from parent to child, the way ServiceNow stores them.** Examples:
  `cmdb_rel_ci` parent → child, an offering → its `parent` service, a service
  → its portfolio, a group → its member. `via` says where the link came from:
  `cmdb_rel_ci`, `parent`, `portfolio`, `svc_ci_assoc` or `dcg_member`. csdmflow turns each pair the CSDM way round
  when it draws.
- **The graph holds raw data, not layout decisions.** `CsdmGraph.toCsdm` makes
  those choices: it picks readable ids, quotes names, and merges CIs that have
  the same class and the same neighbours into one stacked box. The box title
  carries the count ("Windows Server (12)"), and past four names the list
  ends in "…". A node with a `count` stands in for that many CIs of its class
  (a group's members). Its id is made up and its name is empty.

## Adding a script

1. Create `tools/bg-scripts/<name>.js`:
   - Put the settings at the top, then the `//#include` lines for
     `lib/csdm-graph.js`, `lib/walk.js` and `lib/cmdb.js` (in that order),
     then the body in an IIFE.
   - Build the graph with `CsdmGraph.builder(...)`, usually through
     `CsdmWalk.walk`, and print it with the same three sections
     `bso-visualizer.js` uses.
2. Write ES5 only: `var`, `function`, no arrows or template strings. Global
   background scripts run ES5. `npm test` checks this.
3. Run `npm run bg-scripts` and commit the file it writes to `paste/`. The
   build stamps it with `SCRIPT_VERSION`, a hash of its sources; print it as
   the first line of a run, as `bso-visualizer.js` does, so a run's output shows
   which copy of the script ran. `npm test`
   fails while a file in `paste/` is out of date.
4. Add a mocked-instance test to [`test/bg-scripts.js`](../../test/bg-scripts.js).
   `bso-visualizer`'s test shows how to mock the instance.
