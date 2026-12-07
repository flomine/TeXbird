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
- Select a TeXbird equation, then open the TeXbird popup to edit it in place:
  its LaTeX source, type, color, size, resolution and background are restored,
  including in saved drafts, replies and forwarded messages.
- Insertions and edits can be undone with **Ctrl+Z**.
- Apply a color and size to all the equations of a message at once.
- LaTeX errors are reported, and inserting a faulty equation asks for
  confirmation.
- New plain-text messages can be reopened in HTML to insert an equation.
- Open TeXbird from the compose toolbar, the message body's context menu, or
  the keyboard shortcut **Alt+Shift+L** (configurable).
- Keep the popup's current settings as defaults in one click, or edit them in
  the options page.
- Autocompletion of LaTeX commands, environments and your own macros.
- Symbol palette: Greek letters, operators, relations, arrows and more.
- Reuse your recent equations, or insert built-in and saved templates, with
  fields to fill in using Tab.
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
reads the message with a dark theme.

**Keep as default** saves the settings shown in the popup (type, color, size,
resolution, background, match text): TeXbird then opens with them every time.
You can also change them in the options.

As you type a command (`\fr…`), TeXbird suggests the ones it can render, your
macros first: choose with the arrow keys, accept with **Tab** or **Enter**. When
a command or a template has fields to fill in, **Tab** goes to the next one and
**Shift+Tab** to the previous one.

In your own templates (editable in the options), `{}` is an empty field and
`#{x}` a field that already contains `x`, e.g. `\int_{#{a}}^{#{b}} #{f(x)}\,dx`.

If the popup closes before you insert a new equation (**Esc**, or a click
elsewhere), its source is still there when you reopen TeXbird in the same compose
window.

You can also right-click in the message body → **Insert or edit a LaTeX
equation…**, or press **Alt+Shift+L**. Right-clicking an existing equation
opens it for editing. To change the shortcut: Add-ons and Themes → gear icon →
**Manage Extension Shortcuts**.

Above the editor, **Recent** reloads one of your last 10 equations and
**Templates** inserts a snippet at the cursor; **☆** saves the current equation
as a template, with a name if you want; **Ω** opens the symbol palette. Defaults, saved templates and the history are managed from the
**Options** link in the popup footer (or the add-on's preferences). Everything
is stored locally.

**Apply color and size to all equations** restyles every equation of the
message with the popup's current color and size. Each one keeps its type,
resolution and background. Equations in quoted or forwarded text, and those
that don't render with the active macro profile, are left unchanged. Ctrl+Z
undoes this one equation at a time.

In a new plain-text message, **Insert in HTML** opens an HTML copy of the
message (text, sender, recipients, subject, attachments) with the equation at
the cursor, then closes the original. The `accountsRead` permission is used
only to keep the same sender identity.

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
- `popup/editor.js` — typing help: autocompletion, template fields, symbol palette.
- `common/latex.js` — symbols, common commands and built-in templates.
- `common/settings.js` — settings shared by the popup and the options page.
- `common/macros.js` — macro profiles, JSON import/export and macro validation.
- `common/files.js` — asks the background page to save a file.
- `background.js` — registers the compose script and the context menu entry,
  saves exported files (`downloads` API, with a *Save as* dialog), and reopens
  plain-text messages in HTML.
- `compose-script.js` — injected into every compose window by `background.js`
  (`scripting.compose.registerScripts`). Receives the image and inserts it at the
  cursor (block equations in a centered `<div>`) with the editor's `insertHTML`
  command, so that it can be undone. Also reports the selected equation's
  settings (`data-*` attributes) and the size and color of the text at the
  cursor.
- Fallback: if the compose script isn't present (window opened too early), the
  popup appends the image to the end of the body via `compose.setComposeDetails`.

## Known limitations (v0.8)

- **Windows opened before installation**: reopen a compose window for cursor
  insertion (the fallback still works).
- **Plain-text replies, forwards and reopened drafts** can't be switched to
  HTML: a copy would lose its link to the original message. Hold Shift while
  clicking Reply, Forward or Edit to write in the other format.
- **Plain-text messages already saved as a draft**: after switching to HTML, the
  plain-text draft stays in the Drafts folder.
- **Equations inserted before v0.6** don't carry their color, size and
  resolution: editing them starts from the default settings.
- **Other mail clients** may strip the `data-*` attributes when they reply; the
  equations they quote are then no longer editable.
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

### 0.5 — Better-looking emails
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
- Keep the popup's settings as defaults in one click.
- Check every release automatically in a real Thunderbird, from the oldest
  supported version to a recent one: editing, undo, drafts, replies, sending,
  options and exports.
- `make release` target: check version consistency and the files in the
  package, then build the `.xpi` for addons.thunderbird.net.

### 0.8 — Faster typing (current)
- Autocomplete LaTeX commands and custom macros when typing `\`.
- Symbol palette (Greek letters, operators, arrows).
- Named templates with fields to fill in, using Tab to go from one to the next.
- Keep the equation being typed if the popup closes.

### 0.9 — Comfort
- Light and dark preview, to see the equation as the recipient will.
- Copy the rendered equation to the clipboard.
- Undo "Apply color and size to all equations" in a single step.

### 1.0
- Convert LaTeX typed in the message body (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`)
  into images, with a confirmation list and a way to turn them back into text.

## Development

Run `make` to build `texbird.xpi` at the repository root (`make clean` removes
it).

Run `make release` to build the `.xpi` to publish. It stops if the version
differs between `manifest.json`, this README and the release commit, if the
version is already tagged on another commit, or if the package contains
anything that isn't committed.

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
