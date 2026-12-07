# Example: comparing CSDM design options with an AI agent

This example shows csdmflow used with an AI coding agent, Claude Code, to work
out how to model a service in CSDM. The agent proposed several designs, wrote
each one as a `.csdm` file and drew it with csdmflow, then compared them. This
page has the question, the prompt, the two options that survived and the
verdict.

## The question

A retail company with subsidiaries rolls out digital signage in its stores and
runs it. A subsidiary orders signage for one of its stores, and the store's
format (Small, Standard or Flagship) decides the hardware: signage displays
and media players, driven by a Signage CMS cloud service.

- Which records are **business service offerings** (BSOs), and which are
  **technology management service offerings** (TMSOs)?
- How should the **dynamic CI groups** (DCIGs) and **service instances** be
  structured?

## The prompt

The conversation started with this prompt in Claude Code:

> Help me understand within the CSDM model when something should be a TMSO and
> when it should be a BSO. For instance, we have a service for rolling out and
> running digital signage in the stores of our different subsidiaries. There
> are CIs for the screens (e.g. a 55-inch signage display) and for the media
> players behind them, and the content comes from a Signage CMS cloud service.
> Presumably a subsidiary orders signage for one of its stores, and depending
> on the store format different hardware would be selectable. What would be
> the BSOs, what would be the TMSOs? How should we structure the DCIGs? If
> multiple configurations are possible, compare and contrast. Use csdmflow to
> draw

Follow-up prompts steered the answer:

- Root it in CSDM best practice, with a reference for every decision where
  possible. Then make it easy to read, with the diagrams in it.
- Check that a service instance per store still works at scale, with hundreds
  of stores.
- Use the right CI classes: the display is `cmdb_ci_display_hardware`, and the
  media player is a `cmdb_ci_computer`.
- Compare each option on ITSM and on cost allocation (TBM) together.
- Stick to a few modelling rules: a service instance is a
  `cmdb_ci_service_discovered`, a DCIG is a `cmdb_ci_query_based_service`, and
  only the relationships in Figure 16 of the CSDM 5 white paper are used.
- Show one store format only, to keep the diagrams readable.

## Offerings: what's ordered vs what's run

Both options below share the same answer to the first question:

- **BSOs are what a subsidiary orders**: *Store Signage - Small*,
  *- Standard* and *- Flagship*, under the business service *Store Signage
  Services* in the *Retail Services* portfolio. The format is the offering;
  the hardware follows from it.
- **TMSOs are what the support groups run**: *Media Player Administration*,
  *Signage Display Administration* and *In-Store Signage Administration*, under
  the technology management service *Signage Endpoint Services*. The TMSO of
  each device's support group contains a technical DCIG of the devices it supports, selected by
  model or type (media players, signage displays).

The options differ in how the stores themselves are modelled: the service
instances between the offering and the devices.

## Option C: one service instance per store (recommended)

![Option C: the Store Signage - Standard offering depends on one service instance per store; each store contains a store DCIG whose members are that store's media player and display](c-per-store-sis.svg)

<sub>Source: [`c-per-store-sis.csdm`](c-per-store-sis.csdm)</sub>

Each store is a service instance (`cmdb_ci_service_discovered`), populated by
a store DCIG whose query is the store's location. The format's offering
depends on every store of that format, and each store depends on the Signage
CMS service instance. On the provider side, *In-Store Signage Administration*
contains the stores, and the device TMSOs contain their technical DCIGs.

- **ITSM:** a fault on one store's display impacts that store, and so that
  subsidiary, only.
- **Cost (TBM):** cost and consumption can be allocated per store, and so per
  subsidiary.
- **At scale:** hundreds of stores means hundreds of service instances and
  store DCIGs. Each store's devices come from its DCIG's query, so a store's
  membership needs no hand upkeep once its record and DCIG exist.

## Option A: one service instance per store format (avoid)

![Option A: the Store Signage - Standard offering depends on a single All Standard Stores service instance, which holds every Standard store's devices](a-format-sis.svg)

<sub>Source: [`a-format-sis.csdm`](a-format-sis.csdm)</sub>

One service instance per format, *All Standard Stores*, holds the devices of
every Standard store. The provider side is the same as in option C.

- **ITSM:** a fault on any one store's device shows the whole format, every
  Standard store at every subsidiary, as impacted.
- **Cost (TBM):** cost is pooled per format, with no way to split it by store
  or subsidiary.
- It needs far fewer records, which is its only advantage.

## Dropped options

Two more options came up and were dropped. Each broke one of the rules: use
only the relationships in CSDM 5 Figure 16, and every device must reach a BSO
through a service instance.

- **Former option B: BSO → technical DCIG.** The offering points straight at
  a technical DCIG. That relationship isn't in Figure 16, and the devices reach
  the offering without a service instance in between.
- **Former option D: BSOs depend only on the Signage CMS.** The store devices
  sit only on the provider side, so they never reach a BSO: a broken display
  impacts no offering, and its cost can't follow consumption.

## Verdict

| Option | Stores are modelled as | Impact of one faulty device | Cost allocation | Verdict |
|---|---|---|---|---|
| **C** | One service instance per store, populated by a store DCIG | That store only | Per store, so per subsidiary | **Recommended** |
| **A** | One service instance per store format | Every store of that format | Pooled per format | Avoid |

## Render it yourself

From the root of this repository:

```sh
node bin/csdmflow.js docs/examples/store-signage/c-per-store-sis.csdm
node bin/csdmflow.js docs/examples/store-signage/a-format-sis.csdm
```

Each writes an `.svg` next to its `.csdm` file. Add `--pptx` or `--drawio` for
editable shapes, or paste a `.csdm` file into the
[playground](https://jessems.github.io/csdmflow/).

## Sources

- ServiceNow, *Common Service Data Model (CSDM) 5* white paper, Figure 16
  (p. 48): the relationships allowed between CSDM records.
- TBM Council, *TBM Integration with ServiceNow CSDM*.
