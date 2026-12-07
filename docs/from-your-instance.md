# From a ServiceNow instance to a diagram

This walks through one run of the **BSO visualizer**, from the background
script on an instance to the diagram in the playground. It also covers keeping
a diagram up to date.

csdmflow never connects to your instance. The script runs **on the instance**
and prints csdmflow source. You copy that output and paste it into the
playground, which draws it in your browser.

The screenshots come from a personal developer instance (PDI) with this
sample data:

| Record | Number |
|---|---|
| Business application **Email** | APM0001001 |
| Business service **Email** | BSN0001001 |
| Business service offering **Email - Standard** | BSN0001002 |
| Service instance **Email Production** | |
| Technical service **Hosting** | BSN0001003 |
| Technical service offering **Linux Hosting** | BSN0001004 |

The offering's number starts with `BSN`. Out of the box, `service_offering`
has no number prefix of its own: it shares the `BSN` counter with business and
technical services. Some instances use their own format for offerings, so
check the number on the offering's record.

## 1. Run the script on the instance

1. Get the script from the [Tools page](https://jessems.github.io/csdmflow/tools.html#bso-visualizer):
   **Copy script**. If you take it from the repo, use
   [`tools/bg-scripts/paste/bso-visualizer.js`](../tools/bg-scripts/paste/bso-visualizer.js),
   not the file beside it: only the `paste/` copy has its libraries inlined.
2. On the instance, open **System Definition › Scripts - Background** and pick
   the **global** scope.
3. Paste the script and set `ROOT` at the top to the business service
   offering's number or sys_id. Here that is `'BSN0001002'`, the number of
   *Email - Standard*. Leave `LAYOUT`, `MAX_CI_DEPTH` and `DEBUG` as they are
   for a first run.
4. Select **Run script**.

![Scripts - Background with the BSO visualizer pasted in and ROOT set to BSN0001002, scope global](images/01-background-script.png)

*The script pasted into Scripts - Background, `ROOT` set to the offering's
number, scope `global`.*

The script only reads. If `ROOT` is the number of the business service
(`BSN0001001` here) rather than its offering, the script says so and asks for
the offering's number or sys_id. A tech offering is refused too.

## 2. Copy the output

The script prints, in order:

- the script's version, which says which copy of the script ran;
- a summary line: `BSO visualizer for Email - Standard: 1 BSO, 1 BS, 1 SI, 1 TMSO, 4 CI, 1 BA, 1 TMS`;
- `--- csdmflow ---`, then the **csdmflow source**;
- `--- playground ---`, then a **link** that opens the diagram in the editor;
- `--- csdm-graph ---`, then the same data as **JSON** on one line.

![The script's output: the version, the summary line, the csdmflow source with its title, entities, links and relationships, then the playground link and the csdm-graph JSON](images/02-script-output.png)

*The output for Email - Standard. The source runs from `title "Email - Standard"`
to the last relationship, `ps-ora01 -> storage-area-network-001`.*

Copy the lines **between** `--- csdmflow ---` and `--- playground ---`. Leave
out the `*** Script:` lines: they are the instance's, not csdmflow's.

The source holds:

- a `title` (the offering's name) and a `subtitle` with the offering's number,
  the instance name and the date of the run;
- one line per box;
- a `link` line per box, so each box opens its record on the instance;
- the relationships.

## 3. Paste it into the playground

Open the [playground](https://jessems.github.io/csdmflow/), select all the text
in the editor and paste the copied source over it. The diagram redraws as you
paste.

Opening the link the script printed instead gives the same diagram without
copying the source: the source travels in the link itself.

![The csdmflow editor: the pasted source on the left, the diagram on the right with Email above Email Production, Linux Hosting and Hosting to its left, Email - Standard and the Email business service to its right, and the service map below](images/03-diagram.png)

*The pasted source and its diagram. The application sits above its instance,
the tech offering and its service to the left, the offering and its business
service to the right, and the service map below.*

From here, the editor's **Layout** and **Theme** pickers change the look, and
**Download as** and **Copy as** export the diagram (see
[Export to draw.io, PowerPoint and Confluence](../README.md#export-to-drawio-powerpoint-and-confluence)).
In the SVG, PowerPoint and draw.io exports each box still links to its record.

## Keeping diagrams up to date

The diagram is drawn from what the CMDB held when the script ran. Nothing
updates it afterwards: not the source, not the link, not an exported file.
To bring it up to date:

1. **Run the script again** with the same `ROOT`. The `subtitle` carries the
   date of the run, so a diagram shows how old it is.
2. **Paste the new source** into the playground, or open the new link.
3. **Export again** and replace the old file or picture. A `.pptx` or
   `.drawio` file is a copy of the diagram at the time of export.

Some habits that help:

- **Keep the source, not only the picture.** Save the copied source as a
  `.csdm` file, for example in a git repository. A diff between two runs
  shows what changed in the CMDB, and `node bin/csdmflow.js file.csdm --pptx --drawio`
  turns the file into the same exports as the playground.
- **Put layout choices in the script.** Set `LAYOUT` at the top of the script
  rather than changing the source. A new run replaces the source, so changes
  made to the old one, including a `layout` or `theme` line the editor's
  pickers write, are lost unless you make them again.
- **Keep the whole output if you want other layouts later.** Saved to a file,
  it turns back into source with another layout without a new run:
  ```sh
  node tools/bg-scripts/lib/csdm-graph.js output.txt --layout tiers > email-standard.csdm
  ```
- **Check the version line.** A run prints `bso-visualizer version …` first.
  When two runs differ in ways the CMDB doesn't explain, compare the versions:
  a newer copy of the script may walk differently.
