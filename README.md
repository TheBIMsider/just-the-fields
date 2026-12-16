# Just the Fields (JTF)

[![Release](https://img.shields.io/github/v/release/thebimsider/just-the-fields?display_name=tag&sort=semver)](https://github.com/thebimsider/just-the-fields/releases/latest)
[![License](https://img.shields.io/github/license/thebimsider/just-the-fields)](https://github.com/thebimsider/just-the-fields/blob/main/LICENSE)
[![Open Source](https://img.shields.io/badge/Open%20Source-Yes-brightgreen)](LICENSE)
![Tech](https://img.shields.io/badge/Tech-HTML%20%7C%20CSS%20%7C%20JavaScript-informational)
[![GitHub Pages](https://img.shields.io/badge/Hosted_on-GitHub_Pages-brightgreen)](https://thebimsider.github.io/just-the-fields/)

<img width="1150" height="450" alt="JTF_Logo_White_Banner" src="https://github.com/user-attachments/assets/0edfc997-225c-41d3-91c0-71e7bfdda0dd" />

A lightweight JSON viewer that helps you focus on just the fields that matter.

JTF runs entirely in your browser and works great on GitHub Pages.  
Drop in JSON files, explore them safely, search across uploads, and use templates to control what you see — in light or dark mode.

### Live demo

👉 https://thebimsider.github.io/just-the-fields/

Runs entirely in your browser. No uploads. No installs.  
A Content Security Policy blocks the viewer from connecting to other servers, so your files stay on your machine.

---

## Sample data

Want something quick to test with?

Download a sample from the [templates and samples page](https://thebimsider.github.io/just-the-fields/templates/index.html#samples) and drop it into JTF. The links below show each file on GitHub:

- [cars_50.json](samples/mock_cars_50.json): 50 records with price, fuel, transmission and a description, a good one to try with the cars templates
- [cars_1000.json](samples/mock_cars_1000.json): 1,000 rows, large enough to open in Dataset mode
- [projects.json](samples/mock_projects.json): 10 projects with budgets, start dates, managers and locations
- [support_tickets.json](samples/mock_support_tickets.json): 10 tickets with status, priority, customer and assignee
- [construction_issues.json](samples/mock_construction_issues.json): 250 records, a good one to try in Table mode

These files help demonstrate how JTF handles different JSON shapes.

Dataset-style arrays work well in **Dataset mode**, while structured objects and API-style records are best explored in **Records mode**, which is where most of JTF’s layout and template features live. **Table mode** puts those records side by side, one per row.

_Special thanks to AI and [Mockaroo](https://mockaroo.com/) for helping generate the sample datasets used in this repository.  
Mockaroo provides free sample data generation (up to 1,000 rows), which made it easy to create realistic testing datasets._

---

## What JTF is

- A fast, browser-based JSON viewer
- A way to explore large or messy JSON without writing code
- A template-driven layout tool for records like Issues, RFIs, or API responses
- A global search that finds matches across all uploaded JSON files
- Offline-friendly and easy to host

<figure style="margin-bottom: 24px;">
  <img
    width="1920"
    height="993"
    alt="Dataset view in light mode"
    src="landing/assets/JTF_D_LM.png"
  />
  <figcaption>
    Dataset mode showing a list of support tickets (light theme)
  </figcaption>
</figure>

<figure>
  <img 
    width="1920" 
    height="1080" 
    alt="Record mode view in dark mode"
    src="landing/assets/JTF_R_DM.png"
  />
  <figcaption>
    Records mode showing a car record with all its fields (dark theme)
  </figcaption>
</figure>

<figure style="margin-top: 24px;">
  <img
    width="1920"
    height="1080"
    alt="Table mode view in light mode"
    src="landing/assets/JTF_T_SM.png"
  />
  <figcaption>
    Table mode showing a construction issues log (system theme)
  </figcaption>
</figure>

---

## What JTF is not

- Not a JSON editor
- Not a validator or schema checker
- Not a workflow tool
- Not a backend service
- Not a data exporter (aside from downloading templates)

**JTF reads data. It does not change data.**

---

## Running JTF locally

### Download and open the file

To use JTF, you only need a browser. No server and nothing to install.

1. Download **Source code (zip)** from the [latest release](https://github.com/TheBIMsider/just-the-fields/releases/latest)
2. Unzip it
3. Double-click `index.html`

Templates and samples are in the `templates` and `samples` folders of the download. In a local copy, **Starter template** opens the file in a new tab instead of saving it.

This is the best choice for personal or sensitive data:

- The page comes from your own disk, so GitHub does not see your visit
- The code only changes when you download it again (check the releases page for new versions)
- Chrome only lets an extension read a page opened from disk if you turn on **Allow access to file URLs** for that extension. Leave it off, or check the settings of extensions you already have

On the website or a local copy, a private window (InPrivate or Incognito) also keeps out extensions you have not allowed there.

If you are changing the code, you can also run it from a small local server.

### Option A: VS Code Live Server

1. Install the **Live Server** extension
2. Right-click `index.html`
3. Select **Open with Live Server**

The Content Security Policy blocks Live Server’s auto-reload, so refresh the page by hand after making changes.

### Option B: Python

From the project folder:

```bash
python -m http.server 8080
```

---

## How JTF views your JSON

JTF automatically adapts to common JSON shapes so you do not have to restructure your data first.

Need more room? The small tab on the edge of the left sidebar hides it, and the same tab brings it back. Your files, searches and place in the viewer stay as they were.

### Dataset mode

Best for large, flat arrays (table-like data).

- Automatically detected for large arrays
- Filter rows
- Jump to specific rows
- Templates do not apply in this mode

### Records mode

Best for API responses and structured objects.

- Detects records from common wrapper shapes
- Lets you select individual records
- Templates control layout and record labels

### Table mode

Best for comparing records.

- One row per record, numbered as in Records mode
- Sort by a column, filter rows, and show or hide columns
- 100 rows per page
- Click a row (or Tab to its number and press Enter or Space) to open that record in Records mode
- Templates can choose the columns, labels and formats
- Never picked automatically: choose **Table** from the **Mode** dropdown

You can override the mode at any time.

**Clear files** removes the loaded files and keeps your templates.

## Viewer search and Raw JSON

**This record** highlights matches in the record you are looking at and keeps your open sections open. **All records** narrows the Record list to the records that match.

- With **Include collapsed** off, it finds only what is on screen
- With **Include collapsed** on, it also searches everything inside collapsed sections, and opens the ones that hold a match

Every search and filter box takes several terms separated by commas, for example `open, high`. **Or** finds any of the terms and **And** needs all of them, in any fields of the same record or row. In the record you are looking at, **And** highlights nothing unless every term is found. A comma itself cannot be searched for. While the **This record** box is empty, the text in **All records** is highlighted in the record on screen.

**Raw JSON** shows the file as loaded. Syntax highlighting is turned off for files over 500 KB, so large files stay usable.

## Global search

Global search lets you find values **across all uploaded JSON files**, regardless of how they are viewed.

- Searches records, dataset rows, and single-object JSON files
- Does not depend on templates or selected mode
- Results show which file and record (or dataset row) matched
- Clicking a result jumps directly to that location, in Records or Dataset mode
- Lists up to 200 results, and says so when there are more

Global search is designed for discovery:
use it to answer “where does this value exist?”
and then use **This record** to inspect it in context.

---

## Templates

Templates let you define **what fields appear and in what order**.

They are:

- Plain JSON files
- Declarative (no logic, no scripting)
- Safe if fields are missing
- Easy to edit in any text editor

Templates control layout only.  
Templates apply in Records and Table mode, not in Dataset mode.  
When multiple templates are available, JTF can automatically pick the best match per record in Records mode, and one for the whole file in Table mode.  
For Combined exports, Auto works best with general templates (for example “Change Items – All types”).
Different export shapes (Plain vs Combined) require different templates.

Templates support several display patterns, including:

- **Badges** for status-like values (`badge`)
- **Chips** for people, teams, and simple lists (`chips`)
- **Array cards** using the `json` format with nested `fields`
- **Key → value lists** using `kvlist` for property/value arrays
- **Table columns** with an optional `table` block

They cannot change app behavior or data.  
Want the how-to? Start here: [Templates in JTF](docs/templates.md)

---

## Getting started with templates

- Click **Starter template** in the Templates panel to get a starter file
- Or download one from the [templates and samples page](https://thebimsider.github.io/just-the-fields/templates/index.html)
- Edit paths and labels (templates can be `.json` or `.jsonc`)
- Click **Load templates** to load it back into JTF. If it does not load, JTF shows its file name and the reason
- Click **Clear** to remove the template selection. Your files stay loaded
- Read the full guide: [Templates in JTF](docs/templates.md)

Note: JSON exports that come in different shapes (Plain vs Combined) always require separate templates. If a template technically matches but shows little or no data, the most common cause is using the right template with the wrong export shape.

---

## Template basics

A template contains:

- `templateName`
- Optional `match` rules (to control when it applies)
- Optional `recordLabel` rules (for the record dropdown)
- A `layout` made of sections and fields
- An optional `table` block (the columns in Table mode). Without it, the table uses the `layout` fields that fit in a cell

If a field path does not exist, it is simply skipped.

## Design goals

- Keep it boring and readable
- No dependencies
- No build step
- No framework lock-in
- Easy to modify months or years later
- Clear separation between global discovery and local inspection

If someone opens this code cold in the future, they should be able to follow it.

---

## Contributing

Contributions are welcome, but keep the scope tight.

Please avoid proposals that add:

- Template scripting or conditional logic
- Data editing or write-back
- Accounts, storage, or backends
- Heavy dependencies or frameworks

Small, focused improvements are best.

See `CONTRIBUTING.md` for details.

---

## License

This project is licensed under the BSD-3-Clause License.

---

_Built with ❤️ & 🤖 AI assistance by The BIMsider for the AECO community_  
_Just the Fields: Your JSON Detective - See what matters._
