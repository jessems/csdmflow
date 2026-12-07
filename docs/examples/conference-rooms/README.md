# Example: comparing CSDM design options with an AI agent

This example shows csdmflow used with an AI coding agent, Claude Code, to work
out how to model a service in CSDM. The agent proposed several designs, wrote
each one as a `.csdm` file and drew it with csdmflow, then compared them. This
page has the question, the prompt, the two options that survived and the
verdict.

## The question

A company with subsidiaries wants to offer a meeting-room solution: a
subsidiary orders a conference setup for one of its rooms, and the room's size
decides the hardware bundle. A bundle is a Yealink Teams room panel, a Samsung
commercial display and a Yealink video bar.

- Which records are **business service offerings** (BSOs), and which are
  **technology management service offerings** (TMSOs)?
- How should the **dynamic CI groups** (DCIGs) and **service instances** be
  structured?

## The prompt

The conversation started with this prompt in Claude Code (verbatim, typo
included):

> Help me understand within the CSDM model, when something is a TMSO when it
> should be a BSO. For instance I've got a service which is about establishing
> and installing conference rooms at different subsidiaries. There are CIs
> corresponding to a room manager (Yealink Teams Room Panel), The LCD e.g.
> Samsung Public Display PM43H and Yealink YL-UVC40. Presumably we want the
> subsidiary to order a conference solution for one of their rooms, according
> to the room size different hardware similar to the above mentioned would be
> selectable. What would be the BSOs what would be the TMSOs. How should we
> struture the DCIGs? If multiple configurations are possible compare and
> contrast. Use csdmflow to draw

Follow-up prompts steered the answer:

- Root it in CSDM best practice, with a reference for every decision where
  possible. Then make it easy to read, with the diagrams in it.
- Check that a service instance per room still works at scale, with hundreds
  of rooms.
- Use the right CI classes: the panel is `cmdb_ci_facility_hardware`, and the
  display and the video bar are `cmdb_ci_peripheral`.
- Compare each option on ITSM and on cost allocation (TBM) together.
- Stick to a few modelling rules: a service instance is a
  `cmdb_ci_service_discovered`, a DCIG is a `cmdb_ci_query_based_service`, and
  only the relationships in Figure 16 of the CSDM 5 white paper are used.
- Show one room size only, to keep the diagrams readable.

## Offerings: what's ordered vs what's run

Both options below share the same answer to the first question:

- **BSOs are what a subsidiary orders**: *Meeting Room - Small*, *- Medium*
  and *- Large*, under the business service *Meeting Room Services* in the
  *Workplace Services* portfolio. The size is the offering; the hardware bundle
  follows from it.
- **TMSOs are what the support teams run**: *Teams Room Device
  Administration*, *Commercial Display Administration* and *Meeting Room
  Administration*, under the technology management service *Collaboration
  Endpoint Services*. Each team's TMSO contains a technical DCIG of the devices
  it supports (Yealink devices, commercial displays).

The options differ in how the rooms themselves are modelled: the service
instances between the offering and the devices.

## Option C: one service instance per room (recommended)

![Option C: the Meeting Room - Medium offering depends on one service instance per room; each room contains a room DCIG whose members are that room's panel, video bar and display](c-per-room-sis.svg)

<sub>Source: [`c-per-room-sis.csdm`](c-per-room-sis.csdm)</sub>

Each room is a service instance (`cmdb_ci_service_discovered`), populated by a
room DCIG whose query is the room's location. The size's offering depends on
every room of that size, and each room depends on Microsoft Teams. On the
provider side, *Meeting Room Administration* contains the rooms, and the
device TMSOs contain their technical DCIGs.

- **ITSM:** a fault on one room's display impacts that room, and so that
  subsidiary, only.
- **Cost (TBM):** cost and consumption can be allocated per room, and so per
  subsidiary.
- **At scale:** hundreds of rooms means hundreds of service instances and room
  DCIGs. Each room's devices come from its DCIG's query, so a room's
  membership needs no hand upkeep once its record and DCIG exist.

## Option A: one service instance per room size (avoid)

![Option A: the Meeting Room - Medium offering depends on a single All Medium Rooms service instance, which holds every Medium room's devices](a-tier-dcigs.svg)

<sub>Source: [`a-tier-dcigs.csdm`](a-tier-dcigs.csdm)</sub>

One service instance per size, *All Medium Rooms*, holds the devices of every
Medium room. The provider side is the same as in option C.

- **ITSM:** a fault on any one room's device shows the whole size, every
  Medium room at every subsidiary, as impacted.
- **Cost (TBM):** cost is pooled per size, with no way to split it by room or
  subsidiary.
- It needs far fewer records, which is its only advantage.

## Dropped options

Two more options came up and were dropped. Each broke one of the rules: use
only the relationships in CSDM 5 Figure 16, and every device must reach a BSO
through a service instance.

- **Former option B: BSO → technical DCIG.** The offering points straight at
  a technical DCIG. That relationship isn't in Figure 16, and the devices reach
  the offering without a service instance in between.
- **Former option D: BSOs depend only on Microsoft Teams.** The room devices
  sit only on the provider side, so they never reach a BSO: a broken display
  impacts no offering, and its cost can't follow consumption.

## Verdict

| Option | Rooms are modelled as | Impact of one faulty device | Cost allocation | Verdict |
|---|---|---|---|---|
| **C** | One service instance per room, populated by a room DCIG | That room only | Per room, so per subsidiary | **Recommended** |
| **A** | One service instance per room size | Every room of that size | Pooled per size | Avoid |

## Render it yourself

From the root of this repository:

```sh
node bin/csdmflow.js docs/examples/conference-rooms/c-per-room-sis.csdm
node bin/csdmflow.js docs/examples/conference-rooms/a-tier-dcigs.csdm
```

Each writes an `.svg` next to its `.csdm` file. Add `--pptx` or `--drawio` for
editable shapes, or paste a `.csdm` file into the
[playground](https://jessems.github.io/csdmflow/).

## Sources

- ServiceNow, *Common Service Data Model (CSDM) 5* white paper, Figure 16
  (p. 48): the relationships allowed between CSDM records.
- TBM Council, *TBM Integration with ServiceNow CSDM*.
