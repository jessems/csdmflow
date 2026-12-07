# Store signage: a sourced CSDM architecture review

One prompt to an AI coding agent (Claude Code) with csdmflow at hand, and what
came back: an in-depth review of the CSDM architectures that could model the
service, each one drawn, compared and backed by public sources.

## The prompt

```text
Help me understand within the CSDM model when something should be a TMSO and
when it should be a BSO. For instance, we have a service for rolling out and
running digital signage in the stores of our different subsidiaries. There
are CIs for the screens (e.g. a 55-inch signage display) and for the media
players behind them, and the content comes from a Signage CMS cloud service.
Presumably a subsidiary orders signage for one of its stores, and depending
on the store format different hardware would be selectable. What would be
the BSOs, what would be the TMSOs? How should we structure the DCIGs? If
multiple configurations are possible, compare and contrast. Use csdmflow to
draw
```

## The review it produced

*The agent's review, tidied for this page. Numbers in brackets refer to
[Sources](#sources).*

### 1. The question

A retail company with subsidiaries rolls out digital signage in its stores and
runs it. A subsidiary orders signage for one of its stores. The store's format
(Small, Standard or Flagship) decides the hardware: how many signage displays
and media players, and which models. The content comes from a Signage CMS, a
cloud service every store uses.

Two things need deciding:

- Which records are **business service offerings** (BSOs) and which are
  **technology management service offerings** (TMSOs)?
- How should the **dynamic CI groups** (DCIGs) and **service instances** be
  structured, so that the devices in a store relate to what the subsidiary
  ordered?

### 2. Modelling rules

The review holds every option to the same rules, so that they compare fairly:

- **Only the relationships in Figure 16 of the CSDM 5 white paper** [1], the
  CI relationships between CSDM records. ServiceNow's docs page on CI
  relationships in the CSDM [2] is the current reference for the relationship
  types themselves.
- **A service instance is a `cmdb_ci_service_discovered`.** ServiceNow now
  calls an application service a *service instance*; the docs use both names
  [6].
- **A DCIG is a `cmdb_ci_query_based_service`**, backed by a CMDB group [4].
- **Every device reaches a BSO through a service instance.** That is the path
  incident impact and cost allocation follow from a device to what was
  ordered.
- **Realistic CI classes**: a signage display is `cmdb_ci_display_hardware`
  and a media player is `cmdb_ci_computer`.

### 3. What's ordered vs what's run: BSOs and TMSOs

CSDM 5 puts the two kinds of offering in different domains [1]: business
service offerings in **Service Consumption**, what the business orders and
consumes, and technology management offerings in **Service Delivery**, what IT
provides and runs. The test for each candidate is *who orders it, and who
runs it?*

- **BSOs: what a subsidiary orders.** *Store Signage - Small*, *- Standard*
  and *- Flagship*, offerings of the business service *Store Signage
  Services* in the *Retail Services* portfolio. The store format is the
  offering, and the hardware follows from it. A subsidiary doesn't order a
  media player; it orders signage for a Standard store.
- **TMSOs: what the support groups run.** *Media Player Administration*,
  *Signage Display Administration* and *In-Store Signage Administration*,
  offerings of the technology management service *Signage Endpoint
  Services*. Each is something a support group does across every store, no
  matter which format was ordered.
- **Technical DCIGs belong to the TMSOs.** *Signage Media Players* and
  *Signage Displays* select their devices by model or type, so that each
  TMSO covers the devices its group supports. ServiceNow's guidance for this
  use of a DCIG, under a technology management service and its offering, is
  that the CIs are grouped by similarity, need no service associations, and
  aren't used for impact analysis [3].
- **The Signage CMS is a service instance**, which every store depends on. It
  isn't an offering of its own: subsidiaries don't order it separately.

All the candidate architectures agree on this split. They differ in how the
stores are modelled: the service instances between the BSOs and the devices.

### 4. Option C: one service instance per store (recommended)

![Option C: the Store Signage - Standard offering depends on one service instance per store; each store contains a store DCIG whose members are that store's media player and display](c-per-store-sis.svg)

<sub>Source: [`c-per-store-sis.csdm`](c-per-store-sis.csdm). Only the
Standard format is drawn; Small and Flagship look the same.</sub>

**How it works.** Each store is a service instance (`cmdb_ci_service_discovered`),
for example *Sub A Store 104*. It contains a store DCIG
(`cmdb_ci_query_based_service`) whose CMDB group selects the devices at that
store's location. ServiceNow supports adding a DCIG to a service instance as a
contained service [5]. The BSO for the store's format depends on every store
of that format, and each store depends on the Signage CMS. On the delivery
side, *In-Store Signage Administration* contains the stores, and the device
TMSOs contain their technical DCIGs.

- **Impact visibility.** For a DCIG used as a service instance, ServiceNow
  expects impact analysis: when any CI in it is impacted, the whole group is
  [3]. Here the group is one store, so a failed display impacts that store's
  instance, that store's subsidiary, and through it the Standard offering.
  It impacts no other store.
- **Cost allocation.** A device's cost reaches a single store, and each store
  belongs to one subsidiary. Cost and consumption can be allocated per store,
  and so charged back per subsidiary, along the CSDM records that the TBM
  Council's guidance maps to the TBM taxonomy [7].
- **Maintenance.** The model has more records: one service instance and one
  store DCIG per store, so hundreds of each for hundreds of stores. They are
  created once, when a store gets signage, and each follows a single
  pattern, so creating them can be scripted or templated. Nothing per store
  needs editing after that.
- **Discovery and DCIG population.** A store's members come from its CMDB
  group, and the docs say a service populated this way "continuously
  synchronizes with the CMDB group" [4]. A device moved to another store, or
  replaced, changes membership when its location changes in the CMDB. A CMDB
  group populates only one application service, and such a service holds at
  most 10,000 CIs [4]. One group per store fits both limits easily. The
  technical DCIGs stay independent of the stores, so ownership and the store
  structure don't interfere.

### 5. Option A: one service instance per store format (avoid)

![Option A: the Store Signage - Standard offering depends on a single All Standard Stores service instance, which holds every Standard store's devices](a-format-sis.svg)

<sub>Source: [`a-format-sis.csdm`](a-format-sis.csdm). Only the Standard
format is drawn; Small and Flagship look the same.</sub>

**How it works.** One service instance per format, *All Standard Stores*,
holds the devices of every Standard store at every subsidiary. The BSO depends
on it, and it depends on the Signage CMS. The delivery side is the same as in
option C.

- **Impact visibility.** Every Standard store sits in one instance, so a
  failed display in one store shows the whole format as impacted: every
  Standard store, at every subsidiary. The service desk can't tell from the
  model which store or subsidiary is affected.
- **Cost allocation.** Cost pools per format. It can be split evenly across
  the format, but not by store or subsidiary, so chargeback per subsidiary
  needs data the model doesn't hold.
- **Maintenance.** Few records: three service instances in all, one per
  format. This is the option's one real advantage.
- **Discovery and DCIG population.** The instance's members have to be
  selected by format, which a device record doesn't usually carry. Either a
  store's format is kept on its devices or locations, and kept right when a
  store changes format, or the instance is maintained by hand.

### 6. Dropped options

Two more candidates came up early and were dropped because each breaks a
modelling rule.

- **Former option B: BSO → technical DCIG.** The format's offering points
  straight at the technical DCIGs. That relationship isn't in Figure 16 [1],
  and the devices reach the offering with no service instance in between, so
  there is nothing to show impact or carry cost per store. It also mixes the
  two uses of a DCIG that ServiceNow keeps apart [3]: a technical DCIG groups
  devices by similarity and isn't meant for impact analysis.
- **Former option D: BSOs depend only on the Signage CMS.** The BSOs depend
  on the Signage CMS instance and nothing else, and the store devices sit only
  under the TMSOs. The devices then never reach a BSO. A failed display
  impacts no offering, and its cost can't follow consumption to a store or a
  subsidiary.

### 7. Verdict

| | **C**: one service instance per store | **A**: one service instance per format |
|---|---|---|
| Impact of one failed device | That store only | Every store of the format |
| Cost allocation | Per store, so per subsidiary | Pooled per format |
| Maintenance | One instance and one DCIG per store, created once from a pattern | Three instances in all |
| Population | From each store's location, kept in sync [4] | Needs the format on every device or location, or upkeep by hand |
| Relationships | Figure 16 only [1] | Figure 16 only [1] |
| **Verdict** | **Recommended** | **Avoid** |

Options B and D are dropped: B uses a relationship outside Figure 16, and in
D the devices never reach a BSO.

### 8. Recommendation

**Model each store as its own service instance (option C).** BSOs are the
store formats, what a subsidiary orders. TMSOs are what the support groups
run, each with a technical DCIG of the devices it supports. Each store's
service instance contains a store DCIG populated from the store's location,
depends on the Signage CMS, and is contained by *In-Store Signage
Administration*. The extra records are the price of impact and cost that land
on the right store and subsidiary. With hundreds of stores they are created
once from a single pattern, not maintained by hand.

### Sources

1. ServiceNow, *Common Service Data Model (CSDM) 5* white paper, Figure 16
   (p. 48): CI relationships between CSDM records.
   https://www.servicenow.com/community/common-service-data-model/csdm-5-finally-get-the-csdm-5-white-paper-here/ta-p/3254967
2. ServiceNow docs, *CI relationships in the CSDM*.
   https://www.servicenow.com/docs/r/servicenow-platform/common-service-data-model-csdm/ci-relationships.html
3. ServiceNow docs, *Matching the usage of dynamic CI groups to service type*.
   https://www.servicenow.com/docs/r/servicenow-platform/common-service-data-model-csdm/csdm-dynamic-ci-groups-by-service.html
4. ServiceNow docs, *Use the Dynamic CI Group method to populate application services*.
   https://www.servicenow.com/docs/r/servicenow-platform/configuration-management-database-cmdb/populate-app-service-dynamic-group.html
5. ServiceNow docs, *Link application services*.
   https://www.servicenow.com/docs/r/servicenow-platform/configuration-management-database-cmdb/link-services-to-services.html
6. ServiceNow docs, *Service instances (Application services)*.
   https://www.servicenow.com/docs/r/servicenow-platform/configuration-management-database-cmdb/application-services.html
7. TBM Council, *TBM Integration with ServiceNow CSDM*: guidance for
   integrating CSDM with the TBM taxonomy (white paper; download for members).
   https://www.tbmcouncil.org/learn-tbm/resource-center/tbm-integration-with-servicenow-csdm/

## How the review was steered

A few follow-up prompts shaped the review above. They asked to:

- back every decision with a CSDM best-practice reference where possible, and
  make it easy to read, with the diagrams in it;
- check that a service instance per store holds up with hundreds of stores;
- use the right CI classes;
- compare each option on ITSM and cost allocation (TBM) together;
- keep to the modelling rules in section 2;
- show one store format only, to keep the diagrams readable.

## Regenerate the diagrams

From the root of this repository:

```sh
node bin/csdmflow.js docs/examples/store-signage/c-per-store-sis.csdm
node bin/csdmflow.js docs/examples/store-signage/a-format-sis.csdm
```

Each writes an `.svg` next to its `.csdm` file. Add `--pptx` or `--drawio` for
editable shapes, or paste a `.csdm` file into the
[playground](https://jessems.github.io/csdmflow/).
