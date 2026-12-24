---
name: Clipchain
description: Proof of Rare. A loud black, toxic green and ultraviolet machine that scores clips, with calm rooms for money, consent and settings.
colors:
  void: "#030305"
  tox: "#14f195"
  uv: "#9945ff"
  ice: "#e9fff4"
  ash: "#a4afb0"
  hot: "#ff3d81"
  white: "#ffffff"
  sheet: "#0e0e16"
  well: "#12121c"
  quiet: "#1a1a24"
  rule: "#2a2a36"
  stroke: "#3a3a4a"
  muted: "#8d9698"
  level-common: "#23232d"
  level-uncommon: "#3a2a63"
typography:
  score:
    fontFamily: "Stalinist One, Impact, sans-serif"
    fontSize: "clamp(100px, 17cqw, 230px)"
    fontWeight: 400
    lineHeight: 0.86
    letterSpacing: "-0.06em"
  display:
    fontFamily: "Stalinist One, Impact, sans-serif"
    fontSize: "clamp(36px, 7.4vw, 134px)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Stalinist One, Impact, sans-serif"
    fontSize: "clamp(30px, 4.4vw, 56px)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Chakra Petch, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Chakra Petch, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 500
    lineHeight: 1.45
  secondary:
    fontFamily: "Chakra Petch, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    lineHeight: 1.4
  label:
    fontFamily: "Chakra Petch, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1
    letterSpacing: "0.05em"
  data:
    fontFamily: "Kode Mono, ui-monospace, monospace"
    fontSize: "15px"
    fontWeight: 600
    fontFeature: "tnum"
rounded:
  none: "0px"
  plain: "6px"
  sheet: "22px"
  device: "38px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "18px"
  lg: "24px"
  gutter-phone: "20px"
  gutter: "48px"
components:
  button-main:
    backgroundColor: "{colors.tox}"
    textColor: "{colors.void}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "0 30px"
    height: "60px"
  button-main-hover:
    backgroundColor: "{colors.ice}"
    textColor: "{colors.void}"
  button-second:
    backgroundColor: "{colors.void}"
    textColor: "{colors.tox}"
    height: "60px"
  button-second-hover:
    backgroundColor: "{colors.tox}"
    textColor: "{colors.void}"
  button-quiet:
    backgroundColor: "{colors.quiet}"
    textColor: "{colors.ice}"
    height: "60px"
  button-danger:
    backgroundColor: "{colors.quiet}"
    textColor: "{colors.hot}"
  button-disabled:
    backgroundColor: "{colors.quiet}"
    textColor: "{colors.muted}"
  button-small:
    padding: "0 20px"
    height: "44px"
  text-field:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ice}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "0 16px"
    height: "52px"
  tick-box:
    size: "24px"
    rounded: "{rounded.none}"
  tick-box-checked:
    backgroundColor: "{colors.tox}"
    textColor: "{colors.void}"
  sheet:
    backgroundColor: "{colors.sheet}"
    textColor: "{colors.ice}"
    rounded: "{rounded.sheet}"
    width: "520px"
    padding: "12px 22px 24px"
  filter-chip:
    backgroundColor: "{colors.well}"
    textColor: "{colors.ash}"
    padding: "0 18px"
    height: "44px"
  filter-chip-selected:
    backgroundColor: "{colors.ice}"
    textColor: "{colors.void}"
  owed-strip:
    backgroundColor: "{colors.tox}"
    textColor: "{colors.void}"
    padding: "16px 20px"
---

# Design System: Clipchain

This file records what the shipped site does. If it disagrees with the code, the code wins and this file should be updated. The live parts are on the `/lab` page. The source of truth is `frontend/src/app/globals.css`, `frontend/src/ui`, and the stylesheet beside each screen.

## Overview

**Creative North Star: "The Hungry Machine"**

A clip goes into a machine that eats it, searches it and spits out a number. The page is near black. Black liquid reaches for the clip, green characters rain over it, chrome links hold the chain together, and the score slams in huge. The green and the purple are Solana's own colours.

The shows surround the task. They never sit on top of it. The button, the amount and the instruction are always readable. Money, consent and settings are calm: mostly type, colour and cut corners.

**Key Characteristics:**

- One dark theme. Void behind everything.
- Toxic green for the main action, live data and money. Ultraviolet for the second voice.
- Wide all-capitals display type, used for very few words.
- Cut corners at top left and bottom right.
- Flat surfaces. Depth comes from tone, floods of colour and real 3D.
- Real data inside the spectacle: hashes, scores and payments.
- Every effect has a still version, and nothing depends on WebGL.

### How loud each screen is

| Screen | What runs |
|---|---|
| Landing | Everything: liquid letters, chrome chain, rain, 3D blocks, goo box, tape, foil cards, parallax, scroll tearing |
| Score, chewing, verdict | Goo, rain, the score slam |
| Watch | Cut corners, level colours, rain behind big lines. The clip itself is left alone |
| Your chain | Rain behind the header, level badges, an optional 3D view on wide screens |
| Sign in, claim, You, share, install, report | Type, colour and cut corners. On a claim, only the filling button and two links closing move for show |
| Privacy, terms, scoring, accuracy | Display headings, cut corners, green links. No effects |
| Admin | None. System font, dense columns, keyboard first |

## Colors

A near-black ground with two electric brand colours, one cold white and one alarm pink.

### Primary

- **Toxic** (`tox`): main buttons, live data, money, links on reading pages, the focus ring, the current tab, the scrollbar on public pages. Text on Toxic is always Void.

### Secondary

- **Ultraviolet** (`uv`): the second voice. Whole sections, block frames for unpaid clips, the Rare level, the goo's rim light, the second choice in a pair.

### Tertiary

- **Hot** (`hot`): errors, destructive actions, failed states, and one torn edge of the heading glitch.

### Neutral

- **Void** (`void`): the page.
- **Ice** (`ice`): text and big type. It is also the fill that rises in a main button and the selected filter chip.
- **Ash** (`ash`): quiet text, hints, unchecked box outlines.
- **White** (`white`): small type on Ultraviolet.
- **Sheet** (`sheet`): sheets, text fields, callouts, report rows.
- **Well** (`well`): chips, menus, toolbar buttons, offline strips.
- **Quiet** (`quiet`): the quiet and disabled button face.
- **Rule** (`rule`): hairline dividers.
- **Stroke** (`stroke`): 2px field and choice outlines.
- **Muted** (`muted`): disabled labels and placeholders.

### Level colours

A level is always shown as a word or a number as well as a colour.

| Level | Ground | Type on it |
|---|---|---|
| Common | `level-common` | Ice |
| Uncommon | `level-uncommon` | White |
| Rare | Ultraviolet | Void when large, White when small |
| Extreme | Toxic | Void |
| Once in a lifetime | Pale foil gradient | Void |

The foil is a soft pastel conic gradient on the verdict and in Watch. The landing tier card adds a moving rainbow foil over grey. The badge in Your chain uses a stronger green to purple to pink to yellow sweep.

### Named Rules

**The Void On Toxic Rule.** Anything written on Toxic is Void.

**The White On Violet Rule.** Small text on Ultraviolet is White, not Ice. Ice on that purple is about 4.3:1, which is too little. Large display type on it is Void.

**The Chrome Reflects The Brand Rule.** Chrome is not a flat colour. It is a real metal material that reflects white, Toxic, Ultraviolet and a little Hot.

## Typography

**Display Font:** Stalinist One (with Impact, sans-serif)
**Body Font:** Chakra Petch 500, 600, 700 (with system-ui, sans-serif)
**Data Font:** Kode Mono 600, 700 (with ui-monospace, monospace)

**Character:** A very wide, sharp poster face for shouting. A squared techno sans for talking. A mono for anything the machine measured.

### Hierarchy

- **Score** (400, `clamp(100px, 17cqw, 230px)`, 0.86): the number on a verdict. Longer scores drop to `clamp(76px, 13cqw, 180px)`.
- **Display** (400, up to `clamp(38px, 10.2vw, 190px)`, 0.96 to 1.04): landing section headings. Balanced wrapping, all capitals.
- **Headline** (400, `clamp(30px, 4.4vw, 56px)`): page headings inside the app and on reading pages.
- **Title** (700, 18px to 21px, 1.3): clip titles, questions in a sheet, small section heads.
- **Body** (500, 17px, 1.45): everything else. Reading pages cap lines at 68ch.
- **Secondary** (500 to 600, 14px to 16px): hints, metadata, notes.
- **Label** (700, 17px, 0.05em, capitals): buttons. 14px on small buttons.
- **Data** (600 to 700, 14px to 22px, tabular figures): hashes, amounts, stages, the footer.

### Named Rules

**The Few Words Rule.** Display type is for headings, scores and levels. Instructions are always in Chakra Petch.

**The Longest Word Rule.** A level or verdict line is sized from its own column and its longest word, so it never runs under the clip.

**The Readable Floor Rule.** Text is 14px or more and inputs are 16px or more.

**The Measured Things Are Mono Rule.** If the machine measured it, set it in Kode Mono.

## Layout

Single column first. Phone first. Wide screens add a second column, not more chrome.

- **Breakpoint:** 760px is the main split. Some screens also change at 560px, 860px, 900px, 1000px and 1100px.
- **Container queries:** the verdict and the Watch card size themselves from their own box.
- **Widths:** 1344px for app and reading pages, 1440px for Your chain, 1196px for Watch, 860px for reading text, 520px for sheets and the narrow verdict column.
- **Gutters:** 20px on phones, 48px on wide screens. The landing page uses `clamp(18px, 3vw, 44px)`.
- **Rhythm:** 8, 12, 14, 18 and 24px inside a group. Landing sections have 160px to 170px of air, 110px to 120px on phones.
- **Bars:** the top bar is 68px, 56px in the app on phones. Phones get a fixed bottom tab bar of 64px plus the safe area. The tab bar hides while picking and chewing.
- **Height:** screens use `svh` and `dvh` so browser bars do not cover the action.
- **Touch:** targets are 44px or more. Dragging always has a tap and a keyboard path.
- **Stable boxes:** clips and docks reserve their shape, so nothing jumps when a picture or an answer arrives.

## Elevation & Depth

Surfaces are flat. Cards and buttons have no lift shadow. Depth comes from four things:

1. **Tone steps.** Void, then Sheet, Well and Quiet.
2. **Floods.** A verdict or a section fills the screen with its colour and ends on a slanted edge.
3. **Washes and scrims.** Soft Ultraviolet and Toxic radial light behind the goo and in the flat fallback. Dark gradients behind any text over video, rain or 3D.
4. **Real 3D.** The chrome chain, lit blocks, bloom on capable devices, and the glossy goo.

### Shadow Vocabulary

- **Inset stroke** (`box-shadow: inset 0 0 0 2px <colour>`): the normal border on anything with cut corners. An outer border or shadow would be clipped.
- **Type halo** (`text-shadow: 0 0 18px #000, 0 0 4px #000`): words that sit over the 3D scene.
- **Toast lift** (`box-shadow: 0 12px 32px rgb(0 0 0 / 0.6), 0 0 0 1px #34343f`): the update notice only.
- **Device drop** (`box-shadow: 0 30px 50px -18px rgb(3 3 5 / 0.65)`): the phone frames on the landing page only.
- **Goo glow** (`drop-shadow` in Ultraviolet): the goo's edge on the reveal and in its flat fallback.

## Shapes

The signature is the cut corner. Top left and bottom right are sliced off, like a ticket or a game block.

- **14px cut** (`--cut`): buttons, fields, chips, menus, images, small panels.
- **26px cut:** large faces, tier cards, chart figures, the desktop sheet.
- **5px to 10px cut:** tick boxes, trim handles, hash tiles, score badges. A few one-off panels use 20px.
- **Slants:** the verdict flood and the purple landing section end on a diagonal. The green tape runs tilted by 1.6 degrees. Progress segments are slanted.
- **Round is the exception:** the phone sheet top (22px), phone frames on the landing page (38px), the notification switch, radio buttons, chart marks, and the liquid surface itself. Admin uses 6px.

**The Uncut Focus Rule.** A cut corner clips an outline. So the cut goes on a child face and the ring stays on the parent, or the ring is drawn inside with a negative offset.

## Components

Base UI provides behaviour for sheets, tick boxes, fields and menus. Icons are Phosphor, mostly in the bold weight.

### Buttons

Big, blunt and alive.

- **Shape:** 14px cut, 60px tall, capitals. Small is 44px. Wide fills its column.
- **Main:** Toxic with Void text. The one thing to do next.
- **Second:** Void with a 2px Toxic inset outline. It also works on every level flood.
- **Ultraviolet:** the other half of a pair, such as "Seen it" beside "Rare".
- **Quiet:** Quiet fill with Ice text. **Danger:** Quiet fill with Hot text.
- **Hover:** liquid rises and fills the face over 520ms with a slow slosh. The label scrambles into place in 380ms. Mouse only.
- **Press:** scales to 0.96 in 140ms.
- **Focus:** 2px Toxic outline, 4px away.
- **Busy:** the label changes and the button stops responding, at the same size.
- **Disabled:** Quiet face, Muted text, no liquid. The reason is given to screen readers.

### Hold button

For the step that sends money. The fill follows the finger for 800ms. Letting go drains it. A keyboard or screen reader click, or reduced motion, confirms at once. When used to delete or take down, it fills in Hot at low strength, never in the money colour.

### Chips and filters

Well fill, Ash capitals, 14px cut. Selected is Ice with Void text. Choices and rows use a Stroke inset outline that turns Toxic on hover or selection.

### Cards and containers

- **Tier card:** 5:7.6, 26px cut, level colour, huge "from" score at the bottom. Tilts up to 13 degrees towards the mouse with a moving foil.
- **Block (Your chain):** square face, score badge in the level colour at bottom left, title and status below. No card background.
- **Panel:** Sheet or Well fill with a cut. No border and no shadow.
- **Owed strip:** a Toxic bar stuck above the tab bar with the amount waiting and a Void button.

### Inputs and fields

Label above, hint and error below. A placeholder is never the label. Sheet fill, 2px Stroke inset, Toxic on focus, Hot when invalid. Some one-off inputs use a slightly darker fill. The tick box is 24px with a 6px cut, fills Toxic with a Void check, and the whole row is tappable. A missed box shakes once and says why.

### Sheets

From the bottom on phones, with a grab handle, a 2px Toxic top line and drag to close. A centred 26px-cut panel with a Toxic outline on wider screens. The backdrop is Void at 72%.

### Navigation

- **Public top bar:** fixed, 68px, capitals, one small main button on the right. Clear over the landing hero.
- **App top bar:** logo, text links in Ash, current page in Toxic.
- **Phone tab bar:** Phosphor icon over a short label. Current page in Toxic.
- **Logo:** the white linked-loop mark in `frontend/public`, with the name in Stalinist One.

### Signature: the effects

Each effect has a job. Goo eats. Rain searches. The chain locks. Liquid fills.

| Effect | Where and how |
|---|---|
| Goo box | Drips at rest and bulges to the pointer. Sends eight tendrils at a near clip, grabs it, swallows it, opens on the score |
| Goo rim | The same liquid creeping in around a clip as each stage finishes. 30 frames a second |
| Matrix rain | Toxic characters in front of or behind a clip or heading. Uses the file's own hash once known |
| Liquid letters | Outlined "Proof of Rare" that fills from the bottom and tears on scroll |
| Chrome chain and blocks | Real 3D links and cubes. Green frames were paid, purple were not. Scroll drives the camera |
| Screen finish | Bloom, colour split, scanlines and tearing that grow with scroll speed. Landing 3D only |
| Glitch heading | Torn Toxic and Hot copies for under a second, once, on arrival |
| Scramble | Text decodes into place. Screen readers get the final words only |
| Slam | The verdict score arrives at 1.5 scale and settles in 520ms, after the goo snaps apart |
| Tape | A green strip of three words sliding past |
| Sound | A 132 BPM loop made in the browser. Off until someone turns it on. Visuals pulse on the kick |

**Motion.** The main curve is `--ease-snap`, `cubic-bezier(0.16, 1, 0.3, 1)`. Sheets use a softer drawer curve.

**Calm and speed.** With reduced motion, or the landing page's motion switch, there is no slosh, glitch, scramble or moving chain. The layout stays the same. Data saver gets still 3D frames. Weak devices drop the glow and the sharpness. Without WebGL the page shows flat art and the same text. The 3D loads after the text and buttons work.

## Do's and Don'ts

### Do:

- **Do** keep loud outside and plain inside. Put the spectacle around the task.
- **Do** make the next step a Toxic button. On a level flood, use the Void button with the Toxic outline.
- **Do** write Void on Toxic, and White for small text on Ultraviolet.
- **Do** cut top left and bottom right: 14px for controls, 26px for large faces.
- **Do** draw borders as inset strokes on cut shapes, and keep the focus ring unclipped.
- **Do** put real hashes, scores and payments into the effects.
- **Do** give every effect a text twin, a still version and a flat fallback.
- **Do** say "test SOL" beside an amount, and that it has no cash value where money is decided.
- **Do** show errors with words and a bold Phosphor warning icon, not colour alone.
- **Do** put a dark layer behind words that sit over video, rain or 3D.

### Don't:

- **Don't** set instructions or sentences in Stalinist One.
- **Don't** add an effect with no job in the story, or a faint half version of one.
- **Don't** put goo, rain or glitch on sign-in, claim, settings or admin screens. The consent step keeps only a thin goo rim around the clip.
- **Don't** lift cards or buttons with outer shadows. Use tone and floods.
- **Don't** round buttons, cards, fields or images outside Admin.
- **Don't** use Hot for anything except trouble, destruction and the glitch edge.
- **Don't** show a level by colour alone.
- **Don't** let anything flash more than three times a second.
- **Don't** start sound without a tap.
