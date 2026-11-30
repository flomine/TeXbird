# TeXbird

*LaTeX equations as images, right inside your Thunderbird emails — rendered entirely on your machine.*

A Manifest V3 MailExtension for **Thunderbird 128+** that inserts LaTeX equations as
**inline PNG images** into your emails. Rendering is **100% local** via a bundled
copy of MathJax: no LaTeX installation, no external process, no Experiment API.

> Inspired by Jonathan Protzenko's **LaTeX It!** extension, which became
> incompatible with Thunderbird 78+. TeXbird is an independent rewrite (new code,
> different architecture), not a fork: LaTeX It! shelled out to a LaTeX install on
> your machine, whereas TeXbird does all rendering in JavaScript via MathJax.

## Features

- **Display** (block) or **inline** math: block equations are centered on
  their own line, inline equations are aligned on the text baseline.
- Adjustable color, size and sharpness; live preview with the size of the
  image to insert.
- Inline equations can match the size and color of the surrounding text.
- Optional background color, so equations stay readable when the recipient
  uses a dark theme.
- High-resolution PNG inserted **at the cursor** in the message body.
- Select a TeXbird equation, then open the TeXbird popup to edit its LaTeX
  source and replace it in place.
- Open TeXbird from the compose toolbar, the message body's context menu, or
  the keyboard shortcut **Alt+Shift+L** (configurable).
- Options page for the default type, color, size and resolution.
- Reuse your recent equations, or insert built-in and saved templates.
- Define custom TeX macros in named profiles (e.g. one per course or field)
  and switch between them; invalid definitions are reported with their line
  before saving.
- Import and export macro profiles as a JSON file.
- Save a rendered equation as a PNG or SVG file.
- LaTeX source kept in `alt` / `data-latex` for accessibility and re-editing.
- TeX packages available offline: `ams`, `color`, `cancel`, `physics`,
  `boldsymbol`, `mhchem`, `braket`.

## Installation (testing)

1. Thunderbird → ≡ menu → **Add-ons and Themes** → gear icon →
   **Install Add-on From File…** → choose `texbird.xpi`.
   (Dev: `about:debugging` → *This Thunderbird* → *Load Temporary Add-on* →
   select `manifest.json`.)
2. Open a **new** compose window (windows already open before installation don't
   have the insertion script yet — see Limitations).
3. A **√x** button appears in the compose toolbar.

## Usage

1. Click **√x** → the popup opens.
2. Type your LaTeX (e.g. `\nabla\cdot\mathbf{u}=0`), set type, color, size,
   sharpness.
3. **Insert** (or `Ctrl+Enter`). The image is dropped at the cursor; a block
   equation gets its own centered line.

Below the preview, the popup shows the size the equation will have in the
message and the weight of the PNG file. **Match text** (inline equations only)
takes the size and color of the text at the cursor instead of the popup's
settings. **Background** fills the image behind the equation with a color,
with a small margin, so a black equation doesn't vanish when the recipient
reads the message with a dark theme. Both can be turned on by default in the
options.

You can also right-click in the message body → **Insert or edit a LaTeX
equation…**, or press **Alt+Shift+L**. Right-clicking an existing equation
opens it for editing. To change the shortcut: Add-ons and Themes → gear icon →
**Manage Extension Shortcuts**.

Above the editor, **Recent** reloads one of your last 10 equations and
**Templates** inserts a snippet at the cursor; **☆** saves the current equation
as a template. Defaults, saved templates and the history are managed from the
**Options** link in the popup footer (or the add-on's preferences). Everything
is stored locally.

**PNG** and **SVG** save the previewed equation to a file instead of inserting
it (PNG uses the chosen resolution).

Under **Custom macros**, pick the active profile; **Save macros** updates it.
Create, rename, delete, import and export profiles from **Manage profiles…**
(the options page). The JSON export looks like:

```json
{
  "format": "texbird-macro-profiles",
  "version": 1,
  "profiles": [
    { "name": "Default", "definitions": "\\newcommand{\\RR}{\\mathbb{R}}" }
  ]
}
```

Importing replaces profiles with the same name and adds the others; profiles
with invalid definitions are skipped.

## Architecture

- `popup/` — input + live preview. MathJax (`svg`, `fontCache: "none"`) produces a
  self-contained SVG (glyphs as paths), rasterized to PNG via `<canvas>`.
- `options/` — options page (defaults, saved templates, macro profiles,
  history).
- `common/settings.js` — settings shared by the popup and the options page.
- `common/macros.js` — macro profiles, JSON import/export and macro validation.
- `common/files.js` — asks the background page to save a file.
- `background.js` — registers the compose script and the context menu entry,
  and saves exported files (`downloads` API, with a *Save as* dialog).
- `compose-script.js` — injected into every compose window by `background.js`
  (`scripting.compose.registerScripts`). Receives the image and inserts it at the
  cursor (block equations in a centered `<div>`), and reports the size and
  color of the text at the cursor.
- Fallback: if the compose script isn't present (window opened too early), the
  popup appends the image to the end of the body via `compose.setComposeDetails`.

## Known limitations (v0.5)

- **Windows opened before installation**: reopen a compose window for cursor
  insertion (the fallback still works).
- **Plain-text messages**: images can't be inserted; switch the message to HTML.
- **Sending**: send yourself a test to confirm Thunderbird embeds the image
  (data-URI → inline CID attachment) for recipients.

## Roadmap

### 0.2
- Validate custom macro definitions and report errors before saving.
- Precise baseline alignment for inline mode.
- Thunderbird 128+ support.

### 0.3 — Everyday use
- Context menu + global keyboard shortcut.
- Options page for default mode, color, size, and resolution.
- Quick insertion of recent equations and reusable templates.

### 0.4 — Macros & export
- Named macro profiles with JSON import and export.
- Export rendered equations as PNG or SVG files.

### 0.5 — Better-looking emails (current)
- Center block equations on their own line.
- Optional background color, so equations stay readable when the recipient
  uses a dark theme.
- Match the surrounding text's size and color for inline equations.
- Show the size of the generated image before inserting.

### 0.6 — Reliable editing
- Store color, size and resolution on each equation, so editing restores them.
- Make insertions undoable with Ctrl+Z.
- Keep equations editable in saved drafts and in replies.
- Offer to switch a plain-text message to HTML instead of failing.
- Ask for confirmation before inserting an equation with LaTeX errors.
- Restyle all equations of a message at once (color, size).

### 0.7 — Quality & release
- Automated tests for the popup and options page (mocked `messenger` API,
  headless Firefox).
- `make release` target: check version consistency and build the `.xpi` for
  addons.thunderbird.net.

### 1.0
- Convert LaTeX typed in the message body (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`)
  into images, with a confirmation list and a way to turn them back into text.

## Development

Run `make` to build `texbird.xpi` at the repository root (`make clean` removes
it).

Run `make vendor` to download and checksum-verify the pinned MathJax bundle;
see `THIRD-PARTY.md` for its provenance and SHA-256.

Run `make lint` to validate the extension with pinned `web-ext` inside a
restricted Docker container. The image is built from a digest-pinned Node base
and a committed npm lockfile; lint runs without network access, as an
unprivileged user, with the repository mounted read-only. Docker is required.
Run `make lint-image` to rebuild the cached lint image.

## License

**GPLv3-or-later** — see `LICENSE`. MathJax is bundled under Apache-2.0
(compatible); see `NOTICE` and `mathjax/LICENSE`.
