# Manual accessibility acceptance protocol

Status: **not executed**. This document defines repeatable manual acceptance, not a conformance statement. The public alpha demo and the verified runtime source are unchanged from [6637307](https://github.com/Shelamkoff/plotjs/commit/6637307cb951d0db591329ad0ca00c8398453284). Before each session, verify the [public demo revision](https://shelamkoff.github.io/plotjs/build-info.json) or record the exact local checkout and build. Use [the demo](https://shelamkoff.github.io/plotjs/) and [supported scope](release-readiness.md).

## Completed automated evidence

The [interaction and accessibility run](https://github.com/Shelamkoff/plotjs/actions/runs/48778092572) on `4802de1` passed 6/6 jobs. Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 each completed all 15 interactive chart choices, 13 axe fixtures and three sequential keyboard journeys (desktop Line at 1280 px, 100000-row LTTB at 320 px, Donut at 640 px with 200% root text size). The nine keyboard journeys verified 312 Tab/Shift+Tab transitions (72 reverse transitions included), focus-visible indicators, legend focus preservation after replacement, valid/invalid datum navigation, source pagination and keyboard exit from the source region. All 39 axe fixtures recorded zero violations and no document horizontal overflow; minimum measured solid control and SVG label contrast ratios were 11.913:1 and 13.185:1 respectively. The seven targeted interaction mutants were killed, and both ownership jobs passed. Axe still reported incomplete `color-contrast` and `th-has-data-cells` rules; automated checks do not prove manual screen-reader behavior, actual browser zoom/reflow, contrast in all compositions or WCAG conformance.

The same revision passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48778092536) with 1338/1338 tests on each of Node 22 and 24, 190 files, and [staged Pages verification](https://github.com/Shelamkoff/plotjs/actions/runs/48778092443) with 90/90 chart selections. No runtime source, public contract or demo change was made relative to the published alpha.113 source. Earlier coverage and full mutation evidence retain their original revision attribution.

## Session matrix

The following is a proposed minimum manual acceptance matrix for the initial supported scope, not a declaration of certified platform support. Record the actual OS/browser/assistive technology versions, including any full-keyboard-access setting. Do not mark an unexecuted combination as passed.

| Session | Environment | Work |
| --- | --- | --- |
| M1 | Windows + Firefox + NVDA | Keyboard, names/states, live announcements, tables, zoom |
| M2 | Windows + Chromium-based browser + NVDA | Same tasks with a different browser accessibility tree |
| M3 | macOS + Safari + VoiceOver | Native keyboard focus, interaction, announcements and tables |
| M4 | iOS + Safari + VoiceOver | Touch exploration, reading order, controls, source table |
| M5 | Android + Chrome + TalkBack | Touch exploration, reading order, controls, source table |
| M6 | Desktop browsers without a screen reader | Keyboard-only visual focus, contrast, zoom and text resizing |

An unavailable environment remains not run. Any change to the minimum matrix or acceptance scope needs explicit release-owner disposition. Screen reader wording may differ; judge equivalent meaning, not literal speech transcripts.

## Test cases

| ID | Procedure | Expected result |
| --- | --- | --- |
| A01 | Load Line + scatter; read title, chart display group, Canvas and SVG names. Change to Donut. | Controls have meaningful names and both chart image names update to the selected kind. No meaningless decorative highlight focus stops. |
| A02 | Starting at page entry, Tab through chart type, theme, zoom/pan/reset, both legends, datum panel and source disclosure. Reverse with Shift+Tab. | Order follows the visual and semantic structure. Focus is clearly visible, not obscured, and no trap occurs. Native disabled announcements or aria-disabled states agree with action availability. |
| A03 | On Line, zoom in, pan, then reset using only keyboard. On Donut, try the same controls. | Cartesian range changes and returns to the original range; deliberate changes are announced. Radial viewport operations are unavailable and do not change the chart. |
| A04 | On Line, toggle the first Canvas legend entry off and on. Repeat with the SVG legend. Hide all entries, then restore one. | Pressed states agree in both views; chart data changes accordingly. Keyboard focus stays with the operated legend item, and empty inspection has a meaningful status. |
| A05 | On Line, focus Chart data, use Home/End and ArrowRight/Left; enter position 0, then 1. | Positions move within the available hits. Invalid input is identified and the previous selection is retained. The corrected input works. Reading Datum details exposes labeled values and the original source row. |
| A06 | Inspect Donut. Navigate to the first datum and read the details table. | The original datum is Alpha (id a), source row 1, value 42. Radial details do not imply Cartesian X/Y values. The visual marker is decorative, not a duplicate focus stop. |
| A07 | Expand Full source data for Line. Read the original observations table, including the missing signal observation at X=3. Toggle a series off and read it again. | There are 12 original observations. Column headers identify ID, Label, Visibility, Source row, X, Y and Size; the missing Y is represented as missing, not zero. Hidden observations remain in the full source table with the correct visibility state. |
| A08 | Select 100k points / LTTB, expand source data, navigate to last page, then first page. Enter an out-of-range page. | Page count is 4000 at 25 rows per page. Last X is 99999. The first page starts at X=0. Invalid page input is announced without losing the previous valid page. Zoom/sampling must not change the full source count. |
| A09 | Inspect Donut source table using the screen reader's native table navigation. | Four original rows; Value column is available rather than Cartesian X/Y/Size. First datum Alpha has value 42. Headers remain associated after chart-kind changes. |
| A10 | Leave the table scroll area by keyboard in both directions. Collapse and reopen source data. | Focus can leave the region; hidden controls are not reachable while collapsed. Reopening provides usable controls and table content. |
| A11 | On Line, observe spoken status during deliberate zoom, legend and datum actions. Resize the window and move the pointer without deliberate datum navigation. | Deliberate state changes are understandable. Automatic frame changes do not create an unusable flood of announcements; no contradictory state is spoken. |
| A12 | Desktop browser zoom 200% and 400% where available, text-only resize 200%, and a 320 CSS-pixel narrow window. Use all major controls, including source navigation. | Controls and surrounding content remain readable and operable without document-level horizontal scrolling. The source table may scroll locally. Record actual browser zoom, text setting and viewport separately. |
| A13 | Inspect focus outlines, control/text contrast, axes, series distinctions and marker visibility in both chart themes, including hidden legend items. Use actual composited colors where relevant. | Meaning is not conveyed by color alone; text and controls remain distinguishable. Record observed contrast failures or obscured focus, even if automated axe checks passed. |
| A14 | On mobile, explore the main controls, chart names, datum panel and source table with the screen reader. Activate controls without requiring a fine pointer gesture. | Meaningful reading order, accessible names/states and operable equivalents for pointer-only zoom/pan and inspection. No touch exploration or swipe trap. |

For A13, assess the default demo against the applicable WCAG contrast/focus criteria and record measured colors or screenshots, not just a subjective judgment. The existing computed checks cover certain solid colors only. Custom integrator themes and surrounding chart descriptions are the host application's responsibility.

## Evidence record

For each session record: reviewer, UTC date, tested SHA and URL, OS/version, browser/version, screen reader/version or none, keyboard-access settings, viewport, actual zoom and text scale. For every applicable case record status (pass / fail / blocked / not run), observed behavior, expected behavior, and evidence (speech transcript excerpt, screenshot, recording or defect issue). Keep failing cases open until independently retested after correction. Do not use CI role locators as evidence of spoken announcements.

## Acceptance

- All applicable cases must pass on the agreed matrix, or have a recorded, release-owner-approved disposition that does not make an unsupported conformance claim.
- Recheck failures and all affected related cases on the actual release revision.
- Preserve the library's existing ownership, geometry, source provenance and keyboard contracts; do not remove functionality merely to make acceptance simpler.

Current manual status: **not run**. Real assistive-technology sessions have not been performed by the automated audit. See [release checklist](release-checklist.md).
