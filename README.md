# PlotJS

A framework-independent TypeScript charting engine with separate Canvas 2D and SVG adapters, a headless numeric core, and zero runtime dependencies. **Alpha / not yet a stable release.** MIT licensed. The package is ESM-only; publication is disabled by `private: true`. npm package-name availability has not been verified. See [release readiness and supported scope](docs/release-readiness.md) for verified compatibility and remaining limitations.

## Run locally

These commands run in the cloned source repository, not in an installed runtime package. Requires Node.js 22+ and TypeScript 5.8.3 (development dependency).

```sh
npm ci
npm run check
npm run test:package
# Open demo/index.html using a local HTTP server rooted at this directory:
python3 -m http.server 8080
```

Open `http://localhost:8080/demo/`. For a browser smoke test open `http://localhost:8080/tests/browser.html`; the body must report `data-status="pass"`. `npm run check` compiles the strict TypeScript source and runs Node's built-in test runner. Unit tests use a fake Canvas context; the browser smoke is separate.

## API

```ts
import { darkTheme } from 'plotjs';
import { createChart } from 'plotjs/canvas';

const canvas = document.querySelector<HTMLCanvasElement>('#chart')!;
const chart = createChart(canvas, {
  width: 640,
  height: 320,
  theme: darkTheme,
  series: [{
    id: 'sales',
    kind: 'line',
    data: [{ x: 0, y: 120 }, { x: 1, y: null }, { x: 2, y: 180 }],
    style: { stroke: '#62d0b6', lineWidth: 2 },
  }],
  yAxis: { format: (value) => `$${value}` },
}, { pixelRatio: Math.min(devicePixelRatio, 2) });

// chart.update(nextSpec); // Full replacement, synchronous
// chart.destroy();        // Releases chart-owned scene, leaves canvas in the DOM
```

Set the CSS dimensions of the canvas separately. The chart owns its Canvas drawing context; do not interleave unrelated drawing. The renderer uses concrete Canvas-compatible CSS colors. Invalid chart data fails before rendering; a drawing failure can leave partial pixels. The pure API (`buildScene`, `LinearScale`, `extent`) can be used without a DOM. Scale mapping is inclusive-domain only; it rejects out-of-range values. By default linear/time ticks are evenly subdivided, log ticks are geometric, and category ticks are sampled by index. Opt-in decimal 1/2/5 linear ticks are available via `tickMode: 'nice'` or the headless `niceLinearTicks(domain, count)` helper; UTC calendar ticks are available via `tickMode: 'calendar'` on time axes or `calendarTimeTicks(domain, count)`. Optional measured per-axis label collision avoidance, conservative automatic insets, automatic secondary-axis spacing and perpendicular corner collision avoidance are available. `null` means a gap, never zero; no silent sorting, smoothing or downsampling. Values use binary64, not arbitrary precision. Custom series builders must honor the render mark contract; the scene takes a defensive copy of their coordinate buffers. Genuine native definitions transfer freshly allocated coordinate buffers directly to the scene after validation; this includes composed bars and does not expose source columns. See [native buffer ownership](docs/native-buffer-contract.md). `chart.getScene()` returns a detached snapshot and copies its geometry, so avoid calling it on every animation frame. See [the alpha contracts](docs/alpha-contract.md) and [the roadmap](docs/specification.md).

## Extensibility

Use `createRegistry()` to create an isolated registry containing the `line`, `scatter`, `area`, `bar`, `step-line` and `bubble` definitions; use `registry.register(kind, definition)` to add a builder for existing mark types. Pass `{registry}` to `createChart`, or pass it to `buildScene`. Duplicate IDs and kinds fail. Theme precedence is built-in defaults, chart theme, series style. Themes and styles do not mutate global defaults.

## Included and deferred

Included: step lines, area-scaled bubbles, single-ring pie/donut charts, linear, logarithmic, UTC time and indexed category axes, explicit strict domains, independent additional value axes, numeric extents, gap-preserving polylines, scatter batches, area fills and numeric vertical/horizontal, grouped and signed stacked bars, fixed and externally resized layout, axis labels, independent axis viewports, controlled wheel zoom and drag pan, Canvas and SVG clipping, DPR for Canvas, bounded Canvas allocation, shared theme tokens, custom series registry, renderer-independent lifecycle, deterministic tests, a core benchmark and browser smoke fixture, controlled legend visibility and bounded data updates, binary64 columnar data, bounded streaming ingestion with immutable publication, opt-in line/area sampling and conservative X viewport culling for line/area/step-line.

Deferred: multi-ring radial charts, direct string-valued categories, local-zone calendar ticks, general two-dimensional CPU clipping, global label optimization and wrapping, WebGL, Canvas CSS-variable bridge, automatic on-chart focus/panning and manual assistive-technology conformance review, Canvas incremental rasterization and raster-layer caching, adapters for frameworks. Real Chromium load benchmarks and pinned Chromium/Firefox/WebKit smoke checks are implemented; see [verification](docs/verification.md) for measured workloads and versions. No universal frame-rate guarantee. Not published to npm.

## Decimal linear ticks

```ts
import { niceLinearTicks } from 'plotjs';

niceLinearTicks([1.1, 8.9], 5); // [2, 4, 6, 8]
// On a linear chart axis:
const xAxis = { domain: [0, 10] as const, viewport: [1.1, 8.9] as const,
  ticks: 5, tickMode: 'nice' as const };
```

The optional mode uses a decimal grid, keeps the full domain and viewport unchanged, and treats `ticks` as a maximum rather than a required count. The default `even` mode preserves existing endpoint-inclusive linear ticks, geometric log ticks and the existing time/category policies. Nice mode is linear-only; if fewer than two distinct grid values fit, it uses evenly subdivided ticks. See [the numeric tick contract](docs/nice-ticks-contract.md).

## UTC calendar ticks

```ts
import { calendarTimeTicks } from 'plotjs';

const jan = Date.UTC(2024, 0, 1), apr = Date.UTC(2024, 3, 1);
calendarTimeTicks([jan, apr], 4); // UTC Jan 1, Feb 1, Mar 1, Apr 1
const xAxis = { scale: 'time' as const, domain: [jan, apr] as const,
  ticks: 4, tickMode: 'calendar' as const };
```

The optional UTC policy selects the finest supported grid with 2..ticks boundaries in the visible domain; it supports subday intervals, days, Monday-based weeks, months, quarters and years, with actual Gregorian month/year lengths. It leaves the domain and data unchanged. If no qualifying grid exists, ordinary integral time ticks are used. Labels default to UTC ISO timestamps; custom formatters can select a locale, but do not change the UTC grid. See [the calendar contract](docs/calendar-ticks-contract.md).

## Adaptive tick and grid density

Set `ticks: 'auto'` on any logical axis to select a candidate count from the reference padded pixel range. Optional `tickSpacing` (finite positive logical pixels, default 64) sets the minimum separation between retained tick centers in the final projected range.

```ts
const xAxis = { ticks: 'auto' as const, tickSpacing: 72, tickMode: 'nice' as const };
const yAxis = { ticks: 'auto' as const, tickSpacing: 56 };
```

The existing even, decimal nice, UTC calendar and category policies generate at most 1000 candidates; after final automatic inset/spacing reservation, retain a deterministic separated subset in logical value order, before label collision filtering. Only the two primary physical axes produce grid lines. Additional axes adapt their own ticks. Very small ranges may retain one tick, empty category windows remain empty, and the retained nice/calendar subset can skip grid boundaries (not necessarily uniform spacing). The numeric tick-count API and all scale methods remain unchanged. No domain expansion, repeated formatter calls or extra data scans; auto insets remain conservative. See [the layout contract](docs/axis-label-layout-contract.md#adaptive-tick-density-alpha84).

## Measured axis-label density

```ts
import { createCanvasTextMeasurer } from 'plotjs/canvas';
const context = document.createElement('canvas').getContext('2d')!;
const axisLabelLayout = {
  measure: createCanvasTextMeasurer(context),
  minGap: 6,
  autoInsets: true, // opt-in; expands configured/default insets
  autoAxisSpacing: true, // measure secondary-axis bands
  avoidCornerCollisions: true, // logical X has priority
};
// Add axisLabelLayout to the Cartesian ChartSpec for either renderer.
```

The optional label layout selects a maximum-cardinality subset of nonoverlapping measured text intervals on each axis. Suppressed labels carry `labelVisible: false`; label thinning does not remove ticks or grid lines. The separate adaptive tick-density policy below can reduce the tick list itself. Without automatic insets the projection is unchanged. With `autoInsets: true`, the configured/default insets are minimums: all candidate label envelopes and secondary-axis offsets contribute to a single conservative reservation, then scales and geometry are built for the final plot. Each label is formatted once per scene; without shortening the unrotated form is measured once. Data domains and viewport stay unchanged. Insufficient space fails before rendering rather than silently shrinking fonts or dropping data. Headless consumers can supply a synchronous `(label, font) => ({width, height})` measurer; supply dimensions appropriate to the renderer's centered and edge-aligned anchors. Measurements run again on each explicit update; use a separate measurement context and update after fonts load. With autoInsets enabled, `autoAxisSpacing: true` places secondary axes in input order using measured label bands and stroke clearance; explicit offsets are minimums. `avoidCornerCollisions: true` gives the logical X labels priority and excludes intersecting perpendicular label candidates before per-axis thinning. Both options together address measured inter-axis label overlap without changing tick values or dropping grid lines. Set `labelRotation: -45` (degrees) on an individual logical axis for rotated text. Nonzero rotation requires axisLabelLayout. Angles from -90 through 90 are supported, with positive values clockwise on screen. Both renderers use a shared measured center and conservative rotated bounds for thinning, margins and axis spacing. Zero/omitted rotation retains the original anchors. Set `labelMaxWidth: 80` on any logical axis to cap the measured unrotated width. Requires axisLabelLayout; overflowing text is shortened at Unicode grapheme boundaries and ends with an ellipsis, or is hidden if the ellipsis does not fit. The full label remains in `Tick.label`, the shortened text in `Tick.displayLabel`. Layout uses the shortened text metrics before rotation. SVG exposes the original as an aria-label; Canvas callers can inspect the scene. The bounded prefix search guarantees a measured fit, not the longest possible prefix for nonmonotone font metrics. Use `labelRotation: 'auto'` to choose among 0, -30, -45, -60 and -90 degrees, or `labelMaxWidth: 'auto'` to shorten labels into individual measured reference slots. Combine them to prioritize retained labels, then full text, then the smaller absolute angle. The reference plot uses configured/default inset floors and series padding; automatic insets allow a bounded outward space allowance. Each axis is evaluated independently, and final placement still applies normal collision filtering after all reservations. This is bounded adaptation, not a global layout optimizer or a guarantee to retain every label. See the contract for the exact policy. The measurement policies do not guarantee pixel-perfect SVG font equivalence. See [the label layout contract](docs/axis-label-layout-contract.md).

## Additional chart types

Use `kind: 'area'` with numeric x values in nondecreasing order per continuous segment; the area fills to `baseline` (0 by default). Use `kind: 'bar'` for numeric x centers, `baseline` and `style.barWidth` in CSS pixels. Example:

```ts
const bars = {
  id: 'net', kind: 'bar', baseline: 0,
  data: [{ x: 1, y: -5 }, { x: 2, y: 8 }],
  style: { barWidth: 18, fill: '#087f70' },
};
```

Bar series may overlap in the default `overlay` layout. `barLayout: 'grouped'` reserves a slot for each bar series; `barLayout: 'stacked'` groups series by optional `stack` ID and accumulates signed values from a zero baseline. Use `orientation: 'horizontal'` to transpose the chart while preserving the logical data coordinates. Baselines participate in the Y domain. An optional `measure(series, style)` extension hook supplies additional Y values and symmetric X/Y padding before projection. `createChartEngine(spec, renderer, registry?)` supports a custom synchronous `Renderer` that consumes the same scene; it owns the renderer until destruction. Built-in `createChart` exclusively owns a canvas while active. Calls from callbacks into update or destroy during an update are rejected.

Run `npm run benchmark` for an explicitly CPU-only benchmark. It excludes data generation, Canvas drawing, input events and browser layout. See [verification](docs/verification.md) for the actual local checks.

## Horizontal, grouped and stacked bars

```ts
const chart = createChart(canvas, {
  width: 640,
  height: 320,
  orientation: 'horizontal',
  barLayout: 'stacked',
  xAxis: { scale: 'category', categories: ['January', 'February'] },
  theme: { barGap: 6 },
  series: [
    { id: 'net', kind: 'bar', stack: 'revenue', data: [{ x: 0, y: 30 }, { x: 1, y: -8 }] },
    { id: 'tax', kind: 'bar', stack: 'revenue', data: [{ x: 0, y: 10 }, { x: 1, y: -3 }] },
    { id: 'target', kind: 'bar', stack: 'target', data: [{ x: 0, y: 50 }, { x: 1, y: 20 }] },
  ],
});
```

In horizontal mode the logical `x` still denotes a category or independent coordinate; logical `y` is the value. Scene scales, ticks and marks describe physical screen axes. Bar widths and inter-slot gaps are CSS pixels, not data intervals. Grouped and stacked layouts require unique X values per built-in bar series. Missing points retain the slot, not a synthetic zero. Stacks use separate positive and negative sums, a linear value scale, zero baseline, and equal widths within each stack. An omitted `stack` denotes an anonymous shared stack. Different stacks are placed in adjacent slots. Nonzero increments below binary64 precision may map to invisible segments; overflowing cumulative values are rejected. Adjacent categories may overlap if their fixed-width bars cannot fit. See [the layout contract](docs/bar-layout-contract.md).

## Axes and SVG

```ts
import { createChart } from 'plotjs/svg';
const svg = document.querySelector<SVGSVGElement>('#chart')!;
const chart = createChart(svg, {
  width: 640, height: 320,
  xAxis: { scale: 'category', categories: ['January', 'February'] },
  yAxis: { scale: 'log', domain: [1, 1000] },
  series: [{ id: 'sales', kind: 'bar', baseline: 1,
    data: [{ x: 0, y: 10 }, { x: 1, y: 100 }] }],
  theme: { gridWidth: 0, axisWidth: 1, tickGap: 8, barWidth: 20 },
});
```

Category X data are zero-based numeric indices, not strings. An explicit domain is strict: all data and measured baselines must fit it. On a log axis use positive values and an explicit positive area/bar baseline. `scale: 'time'` accepts integral UTC epoch milliseconds, not Date objects or date strings; default labels are ISO UTC, and custom formatters can select a locale or time zone. `gridWidth`/`axisWidth` of zero hide that stroke, and `tickGap`/`barWidth` use CSS pixels. Series `style.barWidth` overrides the theme default.

The SVG adapter exclusively owns the target SVG while active, replaces its children, and sets width, height and viewBox. It builds and validates content off-DOM, uses literal text nodes and CSS colors rather than paint-server URLs, and clips the data using a nested SVG. Destroy releases ownership without removing the last image. See [the alpha.2 contracts](docs/scale-svg-contract.md) for precise semantics and limitations. The demo displays the same data in both renderers.

## Step lines, bubbles and radial charts

`kind: 'step-line'` supports `step: 'before' | 'after' | 'middle'`. It preserves input order and null gaps. Middle steps use the midpoint in projected screen coordinates.

```ts
const bubble = {
  id: 'volume', kind: 'bubble',
  sizeDomainMax: 100,
  style: { radius: 24 },
  data: [{ x: 1, y: 40, size: 25 }, { x: 2, y: 70, size: 100 }],
};
```

Bubble area is proportional to size. Zero size is invisible; non-null Y values require a finite nonnegative size. `style.radius` is the maximum radius in CSS pixels. To compare sizes across series, set the same `sizeDomainMax` and `style.radius` on each; otherwise each series uses its own maximum. A size greater than the explicit domain maximum is rejected. Native Bubble lazily caches size-validation metadata (maximum, positive count and first-invalid-prefix state) by immutable `ColumnarData` identity. Repeated layout measurements and geometry rebuilds reuse it; changes to `sizeDomainMax` are still validated each time. Mutable row arrays are never cached. No per-point size buffer is retained by this cache. See [the Bubble size contract](docs/bubble-cache-contract.md) and `npm run benchmark:bubble-cache -- 100000 reuse`.

```ts
import { createRadialChart } from 'plotjs/canvas'; // or plotjs/svg
const chart = createRadialChart(canvas, {
  width: 640, height: 320, kind: 'donut', innerRadiusRatio: 0.6,
  data: [
    { id: 'a', label: 'Alpha', value: 30 },
    { id: 'b', label: 'Beta', value: 70, color: '#087f70' },
  ],
});
// chart.getScene().slices contains source values and angular metadata.
```

Use `kind: 'pie'` without `innerRadiusRatio` for a solid circle. A radial chart has no fake Cartesian scales or ticks. `startAngle` is in radians, increasing clockwise, defaulting to the top. Zero totals produce no visible sectors; zero or too-small-to-represent values have zero sweep and no visual mark. Source values remain in the scene's immutable slice metadata. Angles are binary64 approximations; no minimum angle is artificially imposed. The two chart families have separate creation/update types but share target ownership and rendering. A Cartesian chart can be replaced with a radial chart after destroying it. See [the alpha.4 contract](docs/radial-contract.md).


## Multiple value axes

Use `yAxis` for the primary logical value axis and `yAxes` for independent additional axes. Every series shares the same logical X coordinates. For example:

```ts
const chart = createChart(canvas, {
  width: 800, height: 400,
  yAxis: { domain: [0, 1000] },
  yAxes: [{ id: 'rate', domain: [0, 1], format: v => `${Math.round(v * 100)}%` }],
  series: [
    { id: 'sales', kind: 'bar', data: [{ x: 0, y: 120 }, { x: 1, y: 800 }] },
    { id: 'conversion', kind: 'line', yAxis: 'rate', data: [{ x: 0, y: .1 }, { x: 1, y: .8 }] },
  ],
});
```

The default axis ID is `primary` (reserved). Additional axes appear on the right, or on top for horizontal charts. Their `offset` is a logical-pixel distance from the plot edge; the default is 64 pixels times the zero-based additional axis index. Default insets reserve space, but explicit insets take precedence and long labels may overlap. Only primary ticks draw the grid. `getScene().valueAxes` exposes frozen metadata and scales for every value axis, while `xScale` and `yScale` retain their existing physical meaning. Grouped bar slots are global; stacks and extents are isolated by value axis. See [the multiple-axis contract](docs/multiple-axes-contract.md).

## Datum picking

Enable `hitTesting: true` on Cartesian or radial specifications, then call `chart.hitTest(x, y, tolerance = 6)`. Coordinates are physical chart logical pixels. A miss returns `undefined`; disabled queries throw. The result contains the original immutable datum and its screen geometry. For example:

```ts
const chart = createChart(canvas, { ...config, hitTesting: true });
const hit = chart.hitTest(320, 160, 6);
if (hit?.source.kind === 'cartesian') {
  console.log(hit.source.seriesId, hit.source.pointIndex, hit.source.point.y);
}
```

A successful update invalidates the lazily built spatial index. A failed update retains the previous index. Standalone `createHitIndex(scene)` works with scenes built with hit testing enabled. Custom series may optionally supply `pointIndices: Uint32Array` aligned to supported mark primitives; `NO_POINT` skips synthetic vertices. See [the picking contract](docs/interaction-contract.md). A bounded grid accelerates typical queries. Larger ordinary grids store memberships in packed uint32 buffers instead of growable JS bucket arrays, while incremental streaming grids retain their copy-on-write buckets. Sorted buckets are scanned backwards and earlier candidates can be skipped after a zero-distance winner; dense nonzero-distance overlaps or very large tolerances can still require linear scanning. This is datum picking, not line-segment or area-fill picking. Compare index construction and repeated queries with `npm run benchmark:packed-grid -- dense 1000000` or `npm run benchmark:packed-grid -- spread 1000000`.

## Optional pointer interaction, tooltip, crosshair and legend

The DOM-only `plotjs/interaction` entry point is independent of Canvas/SVG rendering. For the standard overlay, put the chart in a positioned wrapper whose content box matches the chart viewport (no extra padding, borders or SVG letterboxing).

```ts
import { mountChartOverlay, mountLegend } from 'plotjs/interaction';

// chart was constructed with hitTesting: true.
const binding = mountChartOverlay(chart, canvas, wrapper, {
  crosshair: 'both',
  formatTooltip: hit => hit.source.kind === 'cartesian'
    ? String(hit.source.point.y)
    : String(hit.source.datum.value),
});
mountLegend(chart, legendRoot);
const unsubscribe = binding.on('select', event => console.log(event.hit));
chart.on('update', event => console.log(event.frame.width));
```

Chart updates hide the previous tooltip; destroying the chart removes all mounted nodes and DOM subscriptions. `binding.destroy()` detaches only the overlay and pointer binding. For a completely custom UI, use `attachInteractions(chart, target)` instead; its events expose positions, original hits and the immutable frame. `getFrame()` is lightweight and does not copy geometry. Lifecycle listener failures produce `ChartEventError` after the transition has committed, distinct from a render failure. Legend entries use `SeriesSpec.label` (default series ID) and resolved series style. The legend is read-only by default and supports an optional controlled toggle callback. Customize the overlay and legend with CSS variables; see [the lifecycle and overlay contract](docs/overlay-contract.md) for all limitations and event semantics. Keyboard navigation of rendered datum records is available through the separate datum navigator described below; interactive legend buttons are also keyboard accessible.

Run `npm run benchmark:hit` to measure hit-enabled scene creation, index construction and warmed CPU-only queries separately. See [verification](docs/verification.md) for the actual measurements and limitations.


## Keyboard datum inspection (opt-in)

```ts
import { createChart } from 'plotjs/canvas';
import { mountDatumNavigator } from 'plotjs/interaction';

const chart = createChart(canvas, { ...spec, hitTesting: true });
const navigation = mountDatumNavigator(chart, document.querySelector<HTMLElement>('#data')!, {
  labels: { title: 'Chart observations' },
});
// navigation.goTo(0); // zero-based hit-target ordinal
// navigation.destroy(); // optional; chart.destroy() also detaches the panel
```

All built-in chart factories return an `InspectableChart` (a subtype of the existing `Chart`) with `getHitTargetCount()` and `getHitTargetAt(index)`. Indexed access reads committed hit records without copying the scene or constructing a spatial grid. The optional panel displays one record in a semantic table, with native navigation buttons, direct 1-based position entry and keyboard shortcuts when the panel itself has focus. Values come from the original point or radial datum, not inverse projection. Sampling, gaps, hidden series and zero/non-drawable marks follow the established hit-target contract; unsampled offscreen targets may still be listed. Updating preserves/clamps the ordinal, not a stable observation ID across FIFO eviction. Streaming updates do not announce every frame; explicit navigation uses a polite status message. Labels are customizable and text is inserted literally. This is a bounded, renderer-independent accessibility aid, not a full source-data export, automatic on-chart focus model or accessibility conformance certification. See [the datum navigator contract](docs/datum-navigator-contract.md).

### Optional visual datum highlight

```ts
import { mountDatumHighlight } from 'plotjs/interaction';

const highlight = mountDatumHighlight(navigation, chartFrameRoot);
```

Use a positioned, content-aligned root around the Canvas or SVG target. The optional fixed-size decorative layer follows the navigator's exact current record and clips a high-contrast ring to the plot; it neither changes the target nor redraws the chart. Point/circle centers outside the plot are hidden; bars use the visible rectangle center and radial sectors use their midpoint. One observable navigator can drive several aligned views if the application keeps their committed geometry synchronized. Manual destruction removes the layer; navigator/chart destruction cleans it up automatically. See [visual highlight contracts](docs/datum-navigator-contract.md#observable-selection-and-visual-highlight-alpha71).

### Full source data and CSV (opt-in)

```ts
import { createSourceData, sourceCsv } from 'plotjs';
import { mountSourceTable } from 'plotjs/interaction';

const source = createSourceData(spec);
const table = mountSourceTable(source, tableRoot, { pageSize: 50 });

// After the application commits a new specification:
table.update(createSourceData(nextSpec));

// Stream complete CSV chunks to an application-owned writer:
for (const chunk of sourceCsv(source)) {
  writer.write(chunk);
}
```

Source inspection is independent of hit testing, sampling, clipping and rendered marks. It includes hidden items, gaps and zero values in source order. Immutable ColumnarData is shared; mutable rows are captured into owned columns. The optional native HTML table reads only one page at a time (1–250 rows), uses ordinary keyboard-accessible controls and preserves/clamps the page on explicit update. It does not subscribe to the chart; the application must publish the intended source snapshot and destroy the table independently. CSV export yields bounded groups of rows, preserves original numeric values and missing fields, and defaults to conservative text-cell formula protection. It performs no file I/O or automatic download. See [the full source contract](docs/source-data-contract.md).

## Viewports, zoom, pan and responsive size

A strict `domain` contains every visible input value and measured visible baseline/stack endpoint. An optional `viewport` selects a visible subinterval without removing data or changing stack accumulation. It is supported on all Cartesian axes, including named value axes. Category viewports use fractional index coordinates; time viewports use integral UTC milliseconds. With an explicit viewport the range spans the plot edge-to-edge. The renderers clip crossing geometry; the public visible scales remain strict, but builders may extrapolate within the full domain. See [the viewport contract](docs/viewport-contract.md).

```ts
import { createChart } from 'plotjs/canvas';
import type { ChartSpec } from 'plotjs';
import { attachViewportNavigation, observeChartSize } from 'plotjs/interaction';

let spec: ChartSpec = {
  width: 640, height: 320,
  xAxis: { domain: [0, 1000], viewport: [200, 400] },
  series: [{ id: 'a', kind: 'line', data: [{ x: 0, y: 1 }, { x: 1000, y: 2 }] }],
};
const chart = createChart(canvas, spec);
const navigation = attachViewportNavigation(chart, canvas, {
  onChange: ({ viewport }) => {
    const next = { ...spec, xAxis: { ...spec.xAxis, viewport } };
    chart.update(next);
    spec = next;
  },
});
// Observe an independently sized wrapper, not the canvas's intrinsic size.
const sizing = observeChartSize(chart, wrapper, size => {
  const next = { ...spec, ...size };
  chart.update(next);
  spec = next;
});
// chart.destroy() detaches both bindings; or destroy each binding independently.
```

The DOM controller emits controlled logical-X requests, including horizontal charts; it does not own the specification or call `update` itself. Wheel input is anchored in transformed axis coordinates and cancels default scrolling only when a new range is requested. Primary-pointer dragging captures the pointer and pans within the full domain. Use CSS `touch-action` appropriate for your layout; browser gesture cancellation and normal click events are not overridden globally. External updates cancel an active drag; synchronous updates in the request callback preserve it. Radial charts support `observeChartSize`, not Cartesian navigation. Set `pan: false` or `wheel: false` as needed.

For custom controls, use `chart.getFrame().navigation` (Cartesian only), `zoomViewport(axis, factor, anchor)` and `panViewport(axis, delta)`. Both helpers return immutable domain pairs, bounded to the full domain. For responsive sizing, zero-size and duplicate observations are ignored. CSS sizes remain owned by the application; do not observe a box whose size depends on the intrinsic chart size. Each applied request builds a complete scene, reusing eligible unchanged series geometry as described below. No incremental rasterization or event coalescing is implied. Optional two-touch logical-X pinch is described below.

### Touch pinch navigation

Opt in with `pinch: true` (disabled by default). For the navigation surface, provide CSS `touch-action: none` when the chart should own both touch gestures; the library does not change CSS or suppress unrelated clicks. A two-touch gesture uses the ratio of mapped logical-pixel distances to scale the logical X viewport and carries its midpoint along that axis. Third touches and mixed mouse/pen pairs are ignored. Releasing one contact rebases the remaining pointer for ordinary pan when enabled; cancelling or losing capture cancels the gesture. Use `pan: false` for two-touch-only navigation.

```ts
attachViewportNavigation(chart, canvas, {
  pinch: true,
  preparePinchRange: () => {
    const prepared = prepareViewportLayout(spec);
    return viewport => prepared.preview(viewport).navigation.x.range;
  },
  onChange: ({ viewport }) => {
    spec = { ...spec, xAxis: { ...spec.xAxis, viewport } };
    chart.update(spec);
  },
});
```

The optional `preparePinchRange` or `previewPinchRange` callback enables bounded midpoint correction against changing automatic insets. Without it, the prediction uses the preceding plot. Pinch requests have reason `'pinch'` and `request.pinch` diagnostics. Custom controls can use `solveViewportPinch(axis, factor, options)`. This is one-dimensional logical-X navigation, not two-axis zoom; a changed plot can alter physical magnification even with the requested transformed domain scale. See [the viewport contract](docs/viewport-contract.md#two-touch-pinch-navigation-alpha85).

### Cursor anchor with changing automatic insets

For a deterministic candidate layout, opt in to pre-commit wheel correction:

```ts
import { prepareViewportLayout } from 'plotjs';
import { attachViewportNavigation } from 'plotjs/interaction';

const nextSpec = (viewport: readonly [number, number]) => ({
  ...spec, xAxis: { ...spec.xAxis, viewport },
});
attachViewportNavigation(chart, canvas, {
  prepareZoomRange: () => {
    const prepared = prepareViewportLayout(spec);
    return viewport => prepared.preview(viewport).navigation.x.range;
  },
  onChange: request => {
    spec = nextSpec(request.viewport);
    chart.update(spec);
  },
});
```

The preview shares the normal layout path, including series measurement, axis domains, formatted labels and automatic insets, but does not build projected marks, hits or render. Pass the same custom registry as the chart if applicable. Wheel correction evaluates up to six distinct candidates, each with the original zoom factor, and publishes at most one request; `request.zoom` reports predicted absolute pixel error, convergence and passes. The standalone `solveViewportZoom(axis, factor, options)` exposes this bounded policy. A preview may cancel by returning undefined. At domain limits, quantized time endpoints or discontinuous label layouts an exact anchor can be impossible; the solver returns the best evaluated proposal rather than retrying indefinitely. Preview and actual update must use the same deterministic spec, metrics and logical coordinate system. The prepared form validates source data and prepares stack extents and value-axis measurements once per changed gesture, then evaluates only candidate X labels and final layout. It retains a compact layout snapshot, not source rows or composition buffers (trusted callbacks may themselves retain their dependencies). Recreate the preparation after changes to data, dimensions, other axes, metrics or callback dependencies. The older direct previewZoomRange callback and previewChartLayout remain supported; repeated direct previews may be expensive. For dragging, the analogous `preparePanRange` / `previewPanRange` callbacks enable bounded compensation on each pointer move, with `request.pan` diagnostics and `solveViewportPan(axis, options)` for custom controls. Use the same preparation factory for wheel, drag and pinch if desired; the controller never reuses a stale preparation across accepted moves. Captured pointers may move outside the plot without clamping their virtual anchor to its edge. Run `npm run benchmark:viewport-layout -- 1000000 stacked` for direct-versus-prepared layout timings (including setup), or `npm run test:layout-ownership` for the detached ownership probe. See [the viewport contract](docs/viewport-contract.md).


## Controlled series and slice visibility

Both chart families accept `hiddenIds: readonly string[]`. IDs must be unique and refer to existing items. Hidden entries remain in the legend in their original order with their original palette color. Cartesian charts exclude hidden series from automatic domains, padding, bar groups, stack totals, rendering and hit testing; explicit domains remain fixed. Radial charts exclude hidden slices from the total and geometry, but retain their original values, indices and zero-sweep slice metadata. All-hidden charts render an empty plot. An incompatible viewport is rejected rather than silently moved; clear or replace the viewport in the same update when necessary.

```ts
import { setItemVisibility } from 'plotjs';
import { mountLegend } from 'plotjs/interaction';

mountLegend(chart, legendRoot, {
  onToggle: ({ id, visible }) => {
    const next = setItemVisibility(spec, id, visible);
    chart.update(next);
    spec = next;
  },
});
```

The helper is a pure configuration transformation; no hidden mutable chart state is introduced. Use `frame.legend[i].visible` for custom legends. Native buttons expose `aria-pressed`, retain focus when the same item remains available and emit requests without changing the model on their own. `--plotjs-legend-hidden-opacity` controls the appearance of hidden entries. Handle committed `ChartEventError` separately from failed updates as documented in the lifecycle contract.


## Controlled data updates

`replaceSeriesData(spec, id, points)` replaces one Cartesian series' data; `appendSeriesData(spec, id, points, { maxPoints })` adds rows in input order and optionally keeps only the newest rows. A limit of zero clears the series. No implicit sorting, gap filling, or deduplication occurs. Other series and settings are shared; the changed row array is copied and frozen, but row records remain application-owned read-only inputs.

```ts
import { appendSeriesData, replaceSeriesData } from 'plotjs';

const next = appendSeriesData(spec, 'signal', [
  { x: Date.now(), y: 42 },
], { maxPoints: 10_000 });
chart.update(next);
spec = next;
```

These operations prepare a configuration, not an incremental renderer. `chart.update` still validates and assembles the complete scene; eligible unchanged series may reuse committed geometry. The helper validates the target, storage shape and capacity; row/axis/series semantics are validated during a scene build (column values are validated at construction). A bounded append copies only retained rows, including null gaps. An empty append that removes nothing returns the same specification. See [the data update contract](docs/data-update-contract.md). Run `npm run benchmark:data` to measure the preparation cost separately from rendering.


## Columnar data

All Cartesian series accept row arrays or owned `ColumnarData` instances. The latter copy and validate equal-length `Float64Array` columns once, retain binary64 precision, and do not expose mutable backing buffers. NaN in Y represents a gap; NaN in the optional size column represents an absent size. X must be finite. Infinity is rejected in every column. Do not modify the source columns concurrently during construction.

```ts
import { ColumnarData, pointAt, appendSeriesData } from 'plotjs';

const data = new ColumnarData({
  x: Float64Array.of(0, 1, 2),
  y: Float64Array.of(3, NaN, 5),
});
const series = { id: 'signal', kind: 'line', data };
pointAt(data, 1); // { x: 1, y: null }
```

Iterate data with `for ... of` or use `pointAt(data, index)` in custom series. **TypeScript migration:** `SeriesSpec.data` is now `SeriesData`, not necessarily a row array; direct array indexing/methods require narrowing. The ordinary row-array input is unchanged. No eager conversion of columnar storage into a row array occurs. All native geometry builders (including grouped/stacked composition and bubble size measurement) use scalar column access; eligible engine hit records are materialized only on demand. Standalone eager hit collection, custom builders and highly fragmented line-like fallback may still materialize records. Run `npm run benchmark:native-columns -- scatter 100000` for model rebuild/query and retained-memory observations with an immutable source and a no-op renderer. `replaceSeriesData` shares an immutable columnar instance, while `appendSeriesData` produces columnar storage when either input is columnar and copies only the retained suffix. See [the columnar contract](docs/columnar-contract.md) and `npm run benchmark:columnar`. `ColumnarData` itself is not a ring buffer and does not borrow caller storage. For fixed-capacity streaming ingestion, use `RingBuffer` below.


## Opt-in downsampling

```ts
import { ColumnarData, sampleIndices } from 'plotjs';

const sampling = { algorithm: 'min-max', maxPointsPerSegment: 1_000 } as const;
const data = new ColumnarData({ x: xs, y: ys });
const series = { id: 'signal', kind: 'line', data, sampling };
const originalIndices = sampleIndices(data, sampling);
```

Min-max keeps the endpoints and both Y extrema of each interior index bucket. LTTB (`algorithm: 'lttb'`) approximates the shape by selecting maximum-area triangles in data space, resolving ambiguous numerical comparisons exactly; it does not guarantee every peak or exact integral. The budget is per uninterrupted segment (minimum 4 for min-max, 3 for LTTB), not a total chart limit. Gaps remain gaps; `sampleIndices` returns the original indices including one representative null per missing run. Both renderers receive the same sampled line or area geometry. The full data still determine domains and validation, and hit testing returns exact source values for retained points only. No silent reduction: the default remains unsampled. By default sampling works over the full data. Enable `viewportCulling: true` on the series to sample only the retained X window (see below). Disable sampling when exact original crossing geometry is required. See [the sampling contract](docs/sampling-contract.md) and `npm run benchmark:sampling`.

## Opt-in X viewport culling

```typescript
const spec = {
  width: 800, height: 400,
  xAxis: { domain: [0, 999_999], viewport: [400_000, 410_000] },
  series: [{
    id: 'signal', kind: 'line', data,
    viewportCulling: true,
    sampling: { algorithm: 'min-max', maxPointsPerSegment: 1_000 },
  }],
};
```

Culling works on built-in line, area and step-line series in both orientations. It keeps original crossing neighbors and a stroke/marker guard band; nonmonotone runs fall back to full geometry. Missing runs never join. Remove `sampling` for the unsampled crossing geometry. Domains still describe the full visible data, and hit testing returns retained original points. The first full validation/extent pass remains O(n). Reused immutable `ColumnarData` instances cache axis summaries and bounded run metadata (see below); mutable row arrays are rescanned. This is not incremental rendering or arbitrary-precision clipping. See [the culling contract](docs/culling-contract.md) and `npm run benchmark:culling`.


## Reusing immutable columnar data

Keep the same `ColumnarData` instance when changing the viewport, size or theme. PlotJS lazily caches immutable axis extrema, integer validity and signed-zero information, plus a bounded table of nonmissing runs and their X ordering. A repeated zoom/pan can skip full axis scans and binary-search previously validated monotone runs. The current scale, explicit domains, categories and viewport are still validated. Geometry and hits are rebuilt when their dependencies change; see the independent series reuse below. The run table is capped at 16,384 runs per source; larger run counts use ordinary traversal. Mutable row arrays are not cached, even if the outer array is frozen. See [the cache contract](docs/columnar-cache-contract.md) and `npm run benchmark:cache`.

## Independent series geometry reuse

Cartesian chart engines automatically reuse geometry and hit metadata from the last successful render for unchanged independent native series backed by the same `ColumnarData` instance. For example, a large immutable signal and a small changing cursor can share fixed axes: replacing only the cursor data need not rebuild the signal. Domain/range, scale type, style, orientation, sampling, culling, hit mode and series-specific options must still match. If an automatic domain changes, any affected series is rebuilt. Mutable row arrays, custom definitions and grouped/stacked bars are deliberately rebuilt. `buildScene()` always returns freshly built standalone geometry; `getScene()` still copies buffers. The renderer must consume scene buffers without mutating them, including after a render call. The full scene is passed to the renderer on every update; the optional retained adapters reuse rendering work as described below. The lazy spatial hit index can reuse unchanged large-series partitions (see below); this is not incremental drawing or a browser FPS claim.

See [the geometry cache contract](docs/geometry-cache-contract.md). `npm run benchmark:geometry` compares repeated engine updates with fresh builds using fixed axes and a no-op renderer. An optional compiled baseline index path (`node benchmarks/geometry-cache.mjs /path/to/old/dist/index.js`) compares old and new engines directly.

## Optional frame-coalesced updates

```ts
import { createFrameUpdater, appendSeriesData } from 'plotjs';

const updater = createFrameUpdater(chart);
// Update application-owned data first, then queue a complete chart spec.
spec = appendSeriesData(spec, 'signal', incoming, { maxPoints: 10_000 });
updater.schedule(spec);
// Optional: updater.flush() to commit synchronously; updater.cancel() to discard.
```

Only the latest pending complete spec is applied on the next animation frame. The normal `chart.update()` remains synchronous. Specs are borrowed until commit, not copied or merged; errors surface at frame execution (or synchronously during `flush()`). Destroying the chart cancels the pending work automatically. A custom `{request, cancel}` scheduler can be supplied for other hosts and deterministic tests. The updater is not an accumulating streaming queue; the controlled wheel/pan callback still requires synchronous application of navigation deltas. See [the frame updater contract](docs/frame-updater-contract.md).

## Partial hit-index reuse

Cartesian engines can reuse the spatial grid of a large independent columnar series when its committed geometry and plot rectangle are unchanged. Indexes are still created lazily by `hitTest()`. Changes to other series rebuild only the corresponding uncached partitions; target ordering and later-drawn tie breaking are preserved. For fewer than 128 hits per reusable range or more than 16 eligible reusable ranges, the engine uses the ordinary shared grid for those small ranges or the whole scene respectively. Standalone `createHitIndex(scene)` and radial charts continue to use a single grid. Partitioning reduces repeated index construction but can increase the cost of a warm query when many partitions overlap. The engine stores ordered hit ranges, and the public scene exposes a flat frozen hit array on demand. Partition indexes retain only the ranges they need. See [the hit-index cache contract](docs/hit-cache-contract.md) and `npm run benchmark:hit-cache`.


## Retained rendering (opt-in)

```ts
import { createChart as createCanvasChart } from 'plotjs/canvas';
import { createChart as createSvgChart } from 'plotjs/svg';

const raster = createCanvasChart(canvas, spec, { cachePaths: true });
const vector = createSvgChart(svg, spec, { incremental: true });
```

The SVG adapter can preserve unchanged mark nodes, axes, background, and plot container. It prepares changed nodes off-DOM and updates only the necessary blocks in source draw order, including multi-rectangle marks. No wrapper groups or global IDs are added. The adapter still owns its descendants exclusively: do not modify the generated DOM or mix standalone `renderSvg` calls with an active chart. Scoped CSS remains supported; retained nodes may continue CSS transitions instead of restarting them on every update.

The Canvas adapter optionally retains native `Path2D` objects for large non-rectangle marks when their committed geometry identity is unchanged. By default every frame still clears and draws the complete scene, validates paints, applies the current transform and clipping, and composites marks in order. Rectangles are still painted independently. There are no separate raster layers or bitmap allocations. If the owner document's `Path2D` constructor is absent, use immediate commands. Retain at most 2,000,000 coordinate scalars' worth of paths per committed frame (minimum 64 scalars per mark); the browser-native memory footprint is implementation dependent. Changing geometry may require constructing paths again. Both options are off by default and available on radial factories; radial geometry is not currently reused across updates. Standalone render functions retain full-render behavior. See [retained renderer contracts](docs/retained-renderers-contract.md).

Cartesian Canvas also supports opt-in same-target frame reuse:

```ts
let rasterRevision = 0;
const chart = createCanvasChart(canvas, spec, {
  cachePaths: true,
  rasterRevision: () => rasterRevision,
});
// After an external visual dependency changes:
rasterRevision++;
chart.update(spec);
```

The callback returns a finite number, string, or `undefined` (force a full draw without caching). Matching immutable geometry, axes, paints and host state may retain the existing pixels; the model and update event still commit. Change the revision for external changes not fully observable by Canvas, including system/custom fonts and host rendering state. Do not mutate the owned canvas. An unchanged token is an application assertion of stable external dependencies, not an automatic detection guarantee. Unknown environments, unproven mutable/custom geometry and radial charts use the ordinary draw. Immutable native rectangles and small marks may also qualify. See [the raster reuse contract](docs/retained-renderers-contract.md#opt-in-same-target-canvas-raster-reuse).

For dense stable geometry followed by a small changing series (for example a cursor), `cacheRasterPrefix: true` additionally enables a bounded composed-prefix checkpoint. It requires `rasterRevision`, is off by default, and retains at most 4 MiB of opaque sRGB RGBA8 pixels per chart. Unsupported contexts, transparent checkpoints, changed prefix geometry and external revisions fall back to complete rendering. The first compatible frame establishes admission; the next compatible draw can capture the checkpoint. See [the prefix cache contract](docs/retained-renderers-contract.md#opt-in-opaque-prefix-cache).


## Bounded streaming ingestion

```ts
import { RingBuffer, replaceSeriesData } from 'plotjs';

const ring = new RingBuffer(100_000);
ring.append({ x: 0, y: 1 });
ring.appendMany([{ x: 1, y: null }, { x: 2, y: 4 }]);
// When ready to publish (for example, once per animation frame):
spec = replaceSeriesData(spec, 'signal', ring.snapshot());
chart.update(spec);
```

The fixed-capacity FIFO ring keeps the newest points in insertion order. `append()` is O(1); `appendMany()` validates mutable row batches atomically, including discarded input rows. A genuine immutable `ColumnarData` batch instead copies only its retained suffix directly in O(min(batch length, capacity)). The three owned Float64Array columns reserve 24 bytes per slot. `length`, `capacity`, `at(index)` and `clear()` expose the current logical state, not the physical ring storage. Missing Y is `null`, absent size is `undefined`; no caller records are retained.

`snapshot()` publishes a new immutable `ColumnarData` in O(retained length) time and storage, and reuses its identity until the next mutation. Each column is copied directly from the logical ring window into owned snapshot storage, including wraparound; no temporary full-length columns or repeat numeric-value scan are needed. Old snapshots and pending eager frame specs are unaffected by subsequent writes. The mutable ring is deliberately not a `SeriesData`: never pass it directly to the renderer or assume that chart updates follow writes automatically. Publish at the desired update cadence, rather than snapshotting for every incoming point. Use `scheduleLazy()` to create a snapshot only at the frame boundary. Snapshot copying, full validation of new chart domains, and changed-series geometry are still required; snapshot indices are local to the retained window. For frequent publications of large, mostly retained windows, `new RingBuffer(capacity, {snapshotStorage: 'segmented'})` optionally shares unchanged immutable blocks between snapshots. It reduces column-copy allocations at the cost of block addressing on scalar reads; contiguous storage remains the default. See [the ring buffer contract](docs/ring-buffer-contract.md) and `npm run benchmark:ring` (ingestion versus ingestion with immutable publication, no rendering).


## Incremental streaming line projection

A Cartesian engine automatically reuses projected non-null runs of a built-in Line when consecutive immutable snapshots come from the same `RingBuffer` epoch, retained rows overlap, bounded run metadata is available and the geometry dependencies are unchanged. This works for appends and FIFO evictions, including gaps, singleton-to-line transitions, horizontal orientation, nonlinear axes and hit testing. Both `sampling` and `viewportCulling` must be disabled. Entire unchanged runs retain their mark and coordinate buffer; changed runs copy the surviving coordinates and project only the new vertices. Hit targets preserve exact values and use the new snapshot-local indices, including when a singleton dot becomes a line point (or vice versa). With bounded run metadata, the engine stores run-to-coordinate views instead of allocating a hit record per vertex. Incompatible ranges or styles, missing run metadata, clear, unrelated sources and older snapshots use full projection. The old scene is never mutated. New snapshots and copying changed runs still cost O(n) in the worst case. When picking is enabled, compact native stream hits avoid per-row source rebasing; reading the public hit list materializes it in O(n). A compatible ring-backed Line also reuses unchanged spatial buckets lazily; see [incremental streaming hit testing](docs/stream-hit-contract.md). This is not a partial-pixel redraw. See [the streaming geometry contract](docs/stream-geometry-contract.md), `npm run benchmark:stream` and `npm run benchmark:stream-runs`.


## Lazy streaming publication

```ts
const updater = createFrameUpdater(chart);
// Keep the complete authoritative chart configuration in application state.
function ingest(batch: SeriesData) {
  ring.appendMany(batch);
  updater.scheduleLazy(() => replaceSeriesData(spec, 'signal', ring.snapshot()));
}
```

Import `SeriesData` as a type and the functions from `plotjs`. The latest pending factory is invoked exactly once when its frame executes (or on `flush()`), not at scheduling time. Every ingestion batch is applied to the ring; only publication is coalesced. Mixing `schedule(spec)` and `scheduleLazy(factory)` uses the same latest-wins queue. A cancelled or superseded factory never runs. The factory is synchronous and must return a complete valid specification; its exceptions propagate just like failed updates. It may queue a later frame, but recursive `flush()` during a commit is rejected. Destruction cancels pending work and discards a factory result if it destroys its chart or updater before returning. A lazy factory observes application state at execution time; use eager `schedule(spec)` to publish an already captured snapshot instead. The ring still copies and validates one immutable snapshot per changed frame; changed geometry and dirty-block metadata computation are not eliminated. See [the frame updater contract](docs/frame-updater-contract.md), [the ring buffer contract](docs/ring-buffer-contract.md), and `npm run benchmark:snapshot`.

## Performance, compatibility and verification

The core uses immutable source identities and proven FIFO overlap for native geometry, hit-grid and renderer reuse. Streaming and retained rendering are exact by default; sampling and viewport culling are explicit opt-ins. Snapshot publication and public scene materialization can still be linear in the input size. For the current rules and limitations, see [release readiness](docs/release-readiness.md), [streaming geometry](docs/stream-geometry-contract.md), [streaming hit testing](docs/stream-hit-contract.md), [hit-grid budgets](docs/hit-cache-contract.md) and [retained renderers](docs/retained-renderers-contract.md). Earlier implementation notes are preserved in [performance history](docs/performance-history.md).

The source repository provides the following checks:

```sh
npm ci
npm run check
npm run test:package
npm run benchmark:browser -- --quick
npm run benchmark:browser -- --full
npm run test:mutation -- --list
```

The optional Extended quality workflow adds the full load matrix, curated mutation checks, independent exact arithmetic, CSV roundtrip and ownership probes, pinned three-engine browser smoke and interactive demo checks, and repeated Chromium retention checks. Results and known regressions are recorded in [verification](docs/verification.md). The mutation suite is targeted, not a whole-library mutation score. Timings are workload-specific and do not guarantee compositor FPS.

## Package and distribution

`npm pack` in a source checkout with development dependencies installed performs a clean TypeScript build and includes the compiled ESM, declarations, maps, corresponding TypeScript sources, documentation and license. The supported import paths are `plotjs`, `plotjs/canvas`, `plotjs/svg` and `plotjs/interaction`. No CommonJS or internal deep-import compatibility is promised. The package check installs the actual tarball in a separate consumer project, validates map sources and documentation links, exercises its runtime exports, and typechecks public imports with NodeNext and bundler resolution, including a DOM-free core consumer. No npm publication or registry-name claim is made.
