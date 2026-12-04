# PlotJS

An experimental, framework-independent TypeScript charting engine. **Alpha / not production-ready.** No runtime dependencies. The pure ESM entry point has no DOM dependency; Canvas 2D and SVG are separate adapters. Licensed under MIT, as established by the repository. npm package-name availability is not verified; the package has `private: true` to prevent accidental npm publication.

## Run locally

Requires Node.js 22+ and TypeScript 5.8.3 (development dependency).

```sh
npm install
npm run check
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

Set the CSS dimensions of the canvas separately. The chart owns its Canvas drawing context; do not interleave unrelated drawing. The renderer uses concrete Canvas-compatible CSS colors. Invalid chart data fails before rendering; a drawing failure can leave partial pixels. The pure API (`buildScene`, `LinearScale`, `extent`) can be used without a DOM. Scale mapping is inclusive-domain only; it rejects out-of-range values. Linear/time ticks are evenly subdivided, log ticks are geometric, and category ticks are sampled by index. Nice ticks and label collision detection are not yet implemented. `null` means a gap, never zero; no silent sorting, smoothing or downsampling. Values use binary64, not arbitrary precision. Custom series builders must honor the render mark contract; the scene takes a defensive copy of their coordinate buffers. Genuine native definitions transfer freshly allocated coordinate buffers directly to the scene after validation; this includes composed bars and does not expose source columns. See [native buffer ownership](docs/native-buffer-contract.md). `chart.getScene()` returns a detached snapshot and copies its geometry, so avoid calling it on every animation frame. See [the alpha contracts](docs/alpha-contract.md) and [the roadmap](docs/specification.md).

## Extensibility

Use `createRegistry()` to create an isolated registry containing the `line`, `scatter`, `area`, `bar`, `step-line` and `bubble` definitions; use `registry.register(kind, definition)` to add a builder for existing mark types. Pass `{registry}` to `createChart`, or pass it to `buildScene`. Duplicate IDs and kinds fail. Theme precedence is built-in defaults, chart theme, series style. Themes and styles do not mutate global defaults.

## Included and deferred

Included: step lines, area-scaled bubbles, single-ring pie/donut charts, linear, logarithmic, UTC time and indexed category axes, explicit strict domains, independent additional value axes, numeric extents, gap-preserving polylines, scatter batches, area fills and numeric vertical/horizontal, grouped and signed stacked bars, fixed and externally resized layout, axis labels, independent axis viewports, controlled wheel zoom and drag pan, Canvas and SVG clipping, DPR for Canvas, bounded Canvas allocation, shared theme tokens, custom series registry, renderer-independent lifecycle, deterministic tests, a core benchmark and browser smoke fixture, controlled legend visibility and bounded data updates, binary64 columnar data, bounded streaming ingestion with immutable publication, opt-in line/area sampling and conservative X viewport culling for line/area/step-line.

Deferred: multi-ring radial charts, direct string-valued categories, calendar-aware time ticks, general two-dimensional CPU clipping, automatic layout and label measurement, WebGL, Canvas CSS-variable bridge, accessibility navigation, Canvas incremental rasterization and raster-layer caching, end-to-end rendering benchmarks, adapters for frameworks. No performance guarantee or browser compatibility claim until measured. Not published to npm.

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

The SVG adapter owns an empty target SVG, replaces its children, and sets width, height and viewBox. It builds and validates content off-DOM, uses literal text nodes and CSS colors rather than paint-server URLs, and clips the data using a nested SVG. Destroy releases ownership without removing the last image. See [the alpha.2 contracts](docs/scale-svg-contract.md) for precise semantics and limitations. The demo displays the same data in both renderers.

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

Chart updates hide the previous tooltip; destroying the chart removes all mounted nodes and DOM subscriptions. `binding.destroy()` detaches only the overlay and pointer binding. For a completely custom UI, use `attachInteractions(chart, target)` instead; its events expose positions, original hits and the immutable frame. `getFrame()` is lightweight and does not copy geometry. Lifecycle listener failures produce `ChartEventError` after the transition has committed, distinct from a render failure. Legend entries use `SeriesSpec.label` (default series ID) and resolved series style. The legend is read-only by default and supports an optional controlled toggle callback. Customize the overlay and legend with CSS variables; see [the lifecycle and overlay contract](docs/overlay-contract.md) for all limitations and event semantics. Keyboard navigation of chart data is not yet implemented; interactive legend buttons are keyboard accessible.

Run `npm run benchmark:hit` to measure hit-enabled scene creation, index construction and warmed CPU-only queries separately. See [verification](docs/verification.md) for the actual measurements and limitations.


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

For custom controls, use `chart.getFrame().navigation` (Cartesian only), `zoomViewport(axis, factor, anchor)` and `panViewport(axis, delta)`. Both helpers return immutable domain pairs, bounded to the full domain. For responsive sizing, zero-size and duplicate observations are ignored. CSS sizes remain owned by the application; do not observe a box whose size depends on the intrinsic chart size. Each applied request builds a complete scene, reusing eligible unchanged series geometry as described below. No incremental rasterization, event coalescing, pinch-to-zoom, or automatic label layout is implied.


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

Min-max keeps the endpoints and both Y extrema of each interior index bucket. LTTB (`algorithm: 'lttb'`) approximates the shape by selecting large triangles in data space; it does not guarantee every peak or exact integral. The budget is per uninterrupted segment (minimum 4 for min-max, 3 for LTTB), not a total chart limit. Gaps remain gaps; `sampleIndices` returns the original indices including one representative null per missing run. Both renderers receive the same sampled line or area geometry. The full data still determine domains and validation, and hit testing returns exact source values for retained points only. No silent reduction: the default remains unsampled. By default sampling works over the full data. Enable `viewportCulling: true` on the series to sample only the retained X window (see below). Disable sampling when exact original crossing geometry is required. See [the sampling contract](docs/sampling-contract.md) and `npm run benchmark:sampling`.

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

The Canvas adapter optionally retains native `Path2D` objects for large non-rectangle marks when their committed geometry identity is unchanged. Every frame still clears and draws the complete scene, validates paints, applies the current transform and clipping, and composites marks in order. Rectangles are still painted independently. There are no raster layers, bitmap caches, or partial-pixel redraw guarantees. If the owner document's `Path2D` constructor is absent, use immediate commands. Retain at most 2,000,000 coordinate scalars' worth of paths per committed frame (minimum 64 scalars per mark); the browser-native memory footprint is implementation dependent. Changing geometry may require constructing paths again. Both options are off by default and available on radial factories; radial geometry is not currently reused across updates. Standalone render functions retain full-render behavior. See [retained renderer contracts](docs/retained-renderers-contract.md).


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

The fixed-capacity FIFO ring keeps the newest points in insertion order. `append()` is O(1); `appendMany()` is O(batch length) and validates the whole batch atomically, including discarded input rows. The three owned Float64Array columns reserve 24 bytes per slot. `length`, `capacity`, `at(index)` and `clear()` expose the current logical state, not the physical ring storage. Missing Y is `null`, absent size is `undefined`; no caller records are retained.

`snapshot()` publishes a new immutable `ColumnarData` in O(retained length) time and storage, and reuses its identity until the next mutation. Each column is copied directly from the logical ring window into owned snapshot storage, including wraparound; no temporary full-length columns are needed. Old snapshots and pending eager frame specs are unaffected by subsequent writes. The mutable ring is deliberately not a `SeriesData`: never pass it directly to the renderer or assume that chart updates follow writes automatically. Publish at the desired update cadence, rather than snapshotting for every incoming point. Use `scheduleLazy()` to create a snapshot only at the frame boundary. Snapshot copying, full validation of new chart domains, and changed-series geometry are still required; snapshot indices are local to the retained window. See [the ring buffer contract](docs/ring-buffer-contract.md) and `npm run benchmark:ring` (ingestion versus ingestion with immutable publication, no rendering).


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

## Incremental streaming metadata

Ring snapshots publish immutable axis summaries and non-null run metadata. A per-buffer cache summarizes complete physical blocks and invalidates only blocks overwritten by a committed write. Partial blocks are rescanned, then summaries are merged in FIFO order, including across wraparound. This preserves first-occurrence signed-zero bounds, integer validity, missing values, and X monotonicity within each run. There is no public API change.

The cache is limited to 4,096 blocks (at least 1,024 slots each), with at most 32 cached runs per block and 16,384 merged runs per snapshot. Fragmented input falls back to ordinary run traversal while retaining exact axis summaries. Cold publication prepares the cache; subsequent small batches avoid rescanning unchanged full blocks. Snapshot copying and validation are still O(n); initial publication and highly fragmented inputs may cost more. See [the streaming metadata contract](docs/ring-summary-contract.md) and `npm run benchmark:ring-summary` (ingestion, snapshot and metadata preparation; no rendering).

## Incremental streaming hit testing

For a large, native Line series backed by overlapping immutable RingBuffer snapshots, the chart can lazily reuse spatial buckets even as the retained history changes. Stable internal hit ordinals identify surviving points; queries read the current immutable hit list, including its current window-relative indices. Evicted and appended hits and singleton transitions modify only affected buckets, while previous grids remain unchanged. The optimization requires unchanged geometry dependencies and plot rectangle, no sampling or viewport culling, and the ordinary independent-grid eligibility limits. Large changes or substantially different grid density rebuild the grid. Standalone `createHitIndex(scene)` remains a fresh grid. Compact native stream hits avoid full hit-list assembly when only rendering and querying the chart. Bucket copying can be linear for densely overlapping data; there is no sublinear end-to-end rendering guarantee. See [the streaming hit contract](docs/stream-hit-contract.md) and `npm run benchmark:stream-hit`.


## Compact streaming hit storage

For native built-in series backed by owned `ColumnarData`, the engine can defer public hit records. Unsampled, unculled Line, Area and Step Line, and native Scatter and independent overlay Bar with bounded non-null run metadata use compact run spans (only the Area contour, arithmetic real-vertex offsets for steps, and direct dense primitive offsets for Scatter and Bar); sampled/culled lines and areas, culled Step Line, fragmented Scatter/Bar and grouped/stacked Bar retain validated numeric pick mappings over committed mark buffers. Native cached Bubble uses adaptive ordered row selection. Synthetic step vertices are skipped. The grid reads screen coordinates and row positions directly from these ranges. A query materializes only its winning target in each queried partition. The public `scene.hitTargets` remains an ordinary frozen array of frozen records, computed and cached on first access; `getScene()` and standalone `buildScene()` return complete snapshots. Do not rely on record identity between distinct scenes (values, ordering and immutability are preserved). Custom series, mutable row inputs and excessively fragmented line-like inputs keep eager records. Incremental stream-grid reuse applies to eligible ring-backed native Line, Step Line, Area, Scatter, Bubble and independent overlay Bar series. For high-rate streaming, prefer `getFrame()` and `hitTest()` to repeatedly requesting all hits through `getScene()`. See [compact hit storage](docs/compact-hit-contract.md) and `npm run benchmark:compact-hits -- 100000 gaps` (run each case in a separate process for retained heap comparisons).

### Incremental Scatter

Native Scatter on compatible overlapping RingBuffer snapshots copies the surviving nonmissing dot coordinates and projects only newly appended nonmissing rows when bounded run metadata and unchanged geometry dependencies are available. The old mark is reused intact if only gaps enter or leave; source indices still rebase to the current snapshot. Immutable columnar Scatter with bounded runs stores no per-point hit mapping. Changed buffers still require linear copying. Compatible ring-backed Scatter partitions also lazily maintain independent packed uint32 spatial buckets: expired memberships are removed from sorted prefixes, new memberships are appended, and untouched buckets are shared. Large transitions, changed projections or ordinal exhaustion rebuild the grid. Dense overlaps can still require linear copying of a touched bucket; no hard real-time claim. See [the streaming geometry contract](docs/stream-geometry-contract.md) and `npm run benchmark:stream-scatter -- 100000 gaps hits`.

### Incremental Step Line

Compatible ring-backed Step Line in all three modes uses the same bounded-run FIFO projection as Line, with real vertex offsets at two or three coordinate pairs per step. A retained suffix begins at its real original vertex (not a synthetic corner); new step edges use the same projected midpoint arithmetic as a fresh build. Unchanged runs preserve their mark and buffer. With hit testing, only original vertices are picked, including singleton shape transitions; the native Line spatial-grid strategy can carry unchanged buckets across compatible updates. Culling, incompatible keys and missing run metadata fall back to full projection; fragmented unculled streams can still reuse the grid. See [the streaming geometry contract](docs/stream-geometry-contract.md) and `npm run benchmark:stream-step -- 100000 gaps middle hits`.

### Incremental Area

Compatible ring-backed native Area reuses entire unchanged fill/contour pairs or singleton dots. Changed nonmissing runs copy retained contour coordinates, project new rows, and close a fresh polygon at the projected baseline. Source X must remain nondecreasing within every run; a new descending segment rejects the candidate, including across ring boundaries. Compact hits and incremental spatial buckets include original contour vertices only. Sampling and viewport culling disable FIFO reuse; fragmented unsampled/unculled sources may still update their index from ordered eager hits. No public API change or partial raster redraw. See [the streaming geometry contract](docs/stream-geometry-contract.md) and `npm run benchmark:stream-area -- 100000 gaps hits`.

### Incremental Bubble

Native Bubble on overlapping ring snapshots with unchanged projection, style and effective size domain can reuse the retained suffix of its circle-coordinate buffer and project only appended nonzero-radius observations. The automatic size maximum is included in the geometry key even when layout padding is unchanged; changing that maximum or an explicit limit invalidates reuse. Zero, missing and underflow-radius rows stay unpicked. With hits enabled, original row mappings rebase to the current source, and compatible disk buckets use Scatter's packed FIFO index strategy. Without hits, only expired and newly appended rows need visibility checks after the size-validation scan. New snapshots still require their first size summary; retained coordinate/mapping copies remain linear. See [the Bubble size contract](docs/bubble-cache-contract.md) and `npm run benchmark:stream-bubble -- 100000 gaps hits`.

Native cached Bubble uses an internal rank/select bitmap for exact original source indices (one bit per source row plus a prefix directory per 256 rows). Incremental frames shift the retained membership by logical row offset instead of rebuilding a per-point pick mapping. The initial native builder may still create a temporary explicit mapping. See the [Bubble size contract](docs/bubble-cache-contract.md); `npm run benchmark:bubble-memory -- 1000000 gaps` reports retained memory and observed prior-frame lifetimes after event-loop GC checkpoints.

Native Bubble also reuses lazy immutable size-validation block summaries across proven overlapping ring snapshots. Complete surviving blocks retain their summary, while changed boundaries and appended rows are rescanned. Automatic maxima and invalid-size precedence remain exact after FIFO eviction. Only Bubble-accessed ring sources store this bounded metadata; ordinary immutable sources retain their constant-size summary. No ring ingestion or snapshot-format change. See [the Bubble size contract](docs/bubble-cache-contract.md) and `npm run benchmark:bubble-size-stream -- 1000000 gaps`.

Native cached Bubble now collects original row membership directly while projecting circles, without an intermediate per-visible-point mapping for dense data. Sparse observations use a compact sorted uint32 representation when it is smaller than the bitmap, including after radius underflow or FIFO density changes. Registry builders, row inputs and standalone scenes retain their existing explicit mapping semantics. See [the Bubble contract](docs/bubble-cache-contract.md) and `npm run benchmark:bubble-build -- 1000000 dense`.

### Unified packed streaming grids

All eligible ring-backed Line, Step Line, Area, Scatter and Bubble series use independently owned sorted uint32 spatial buckets. Cold construction counts exact clipped memberships and fills bucket storage directly, without allocating a contiguous membership buffer to split. FIFO updates remove expired prefixes, merge at most two changed retained singleton memberships for contour series, and append new ordinals. Unchanged coverage and untouched buckets retain identity. Queries visit sorted buckets backwards and prune earlier candidates once distance zero wins. Ordinal exhaustion and incompatible transitions rebuild safely. This preserves exact hit distances and source ordering; dense nonzero queries or touched dense buckets can remain linear. See [the streaming hit contract](docs/stream-hit-contract.md) and `npm run benchmark:stream-grid -- line 1000000 gaps`.

Exact duplicate-run acceleration: ordinary and streaming grids record long contiguous runs (at least 32) of identical hit geometry during membership construction. All members have the same coverage and distance, so a reverse bucket scan evaluates only the latest member, even when the distance is nonzero or the query misses. FIFO grids clip retained run metadata, invalidate changed singleton boundaries and extend the final run with appended observations. Equality is exact (including signed zero and every shape parameter); no approximate distance or geometry deduplication of public hits. Noncontiguous duplicates and distinct geometry may still require linear scanning. See [the hit-index contract](docs/hit-cache-contract.md) and `npm run benchmark:nonzero-grid -- line 1000000 dense stream`.

### Incremental overlay Bar

Independent native overlay bars on compatible overlapping RingBuffer snapshots share the dense primitive FIFO path with Scatter. The old rectangle suffix is copied, only new nonmissing rows are projected, and gap-only transitions may reuse the whole mark. Both orientations, arbitrary finite baseline, zero-height rectangles and exact source order are preserved. Bounded non-null run metadata eliminates persistent per-point mappings. Fragmented sources fall back to full projection/explicit mappings but may still carry an ordered streaming grid. Grouped and Stacked Bar remain cross-series builds; they never use independent overlay seeds. See [the streaming geometry contract](docs/stream-geometry-contract.md) and `npm run benchmark:stream-bar -- 1000000 gaps hits`.

### Cached Grouped Bar

Native grouped bars backed by immutable columns now avoid a logical segment buffer. Uniqueness (including missing Y and signed-zero X) and nonmissing count are cached per source; monotone unique X needs no temporary Set. Group slots and axis extents are still resolved for every candidate. Once the resolved slot offset, baseline, width, projections and remaining geometry dependencies match, each immutable grouped series may reuse its mark and hit grid or extend a compatible ring suffix. Slot changes, hidden/reordered series and other dependency changes invalidate reuse when they affect geometry. Mutable rows and stacked composition retain full segment preparation. See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:grouped-bar -- 100000 reuse`.

### Compact Stacked Bar preparation

Stacks use per-slot numeric X-to-ordinal maps and lazily allocated Float64 accumulator pages instead of an object per category and a tuple per addition. The sign-separated Kahan evaluation order, exact X equality, zero placement and overflow checks are unchanged. Immutable stacked columns reuse composed uniqueness/count summaries and retain only cumulative Y endpoint pairs during layout, not duplicate X triples. Bounded non-null runs also avoid persistent per-row pick mappings. Mutable rows keep their prepared triples. Stacks still recompute cross-series composition each update; no independent streaming geometry or grid seed is enabled. See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:stacked-bar -- 100000 resize aligned hits`.

### Cached immutable stacks

The engine retains the latest successful composition of eligible fully immutable stacks, separately by logical value axis and stack name. Identical ordered members reuse cumulative endpoint buffers and extents; only changed stacks recompute. Slot placement and layout/domain validation still run. Exact endpoint identity, resolved offset and projection/style dependencies allow mark and lazy hit-grid reuse, even when unrelated stacks change. A mixed mutable stack is never cached. The internal aggregate endpoint budget is 64 MiB (conservative source-row upper bound, axis/stack encounter order); larger groups rebuild without retained composition. No historical cache or independent stacked FIFO projection. See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:stack-cache -- 100000 reuse hits`.

Native grouped/stacked column preparation also reuses lazy strict X-order proofs across genuine overlapping RingBuffer snapshots. A retained strictly monotone suffix needs only its joining edge and appended X values checked; if direction changes, exact full uniqueness validation resumes. Missing Y rows still participate, and signed zeros remain duplicate X keys. Fragmented overlapping sources can reuse their exact nonmissing count by counting expired/new rows. Only the current committed composed sources and constant-size weak summaries are retained. Mutable inputs, unrelated/reverse snapshots and unproven order retain full validation. See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:composed-summary -- 1000000 ascending grouped`.

### Partial immutable stack recomposition

The committed stack cache now reuses the longest unchanged ordered prefix, not just complete identical stacks. Removing a trailing member requires no accumulation of surviving members. Appending/replacing later members preserves the prefix endpoint buffers, extents, and compatible projected marks/grids. To compute a changed suffix, replay the prefix's exact Kahan state into candidate-local scratch totals; for a small suffix and strictly monotone X prefixes, binary-search and replay only requested categories. Unordered or large suffixes use full prefix replay. No compensation snapshots are retained; the existing 64 MiB endpoint cache policy remains. See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:stack-prefix -- 1000000 small-tail hits`.

### Aligned stack accumulators

Fully immutable stacks with exactly matching X columns can accumulate by source-row ordinal instead of a numeric X map. SameValueZero alignment is proven over all rows, with weakly cached pairwise equality; identity matches need no X scan. Each series still validates uniqueness and live options. Direct scratch pages are lazy, limited to a common length of 1,048,576 rows (32 MiB of numeric lanes), and selected only when the initiating nonmissing count is at least one quarter of its source length. Sparse/large/mixed/mismatched groups use the general map path. Prefix replay also uses ordinal storage when proven aligned. Arithmetic, geometry and public provenance are unchanged. See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:stack-alignment -- 1000000 aligned`.

For retained-memory diagnostics of Grouped Bar, run `npm run benchmark:grouped-memory -- 1000000 each`. Modes `each`, `lazy`, `never` and `off` distinguish queried, deferred and disabled indices. The optional fourth argument `trace` instruments explicit numeric buffer construction. See [the diagnostic contract](docs/grouped-memory.md). The probe uses a no-op renderer, task-boundary GC, weak references and post-destroy measurements; it is not a browser heap profile or a proof of absence of every leak.

### Detached large streaming seeds

Large invariant native Bar, Scatter and Bubble hit grids (at least 65,536 indexed targets) now carry a numeric seed between compatible FIFO commits, rather than a live index over the old source and geometry. Position tokens contain only ring epoch and logical bounds. The next query reuses unchanged sorted buckets, removes expired membership prefixes and adds current tail geometry. No historical scene, source or hit range is required by the seed. Small ranges and Line/Step Line/Area retain the previous transition strategy. Destroy explicitly releases engine-owned grid cache ownership even when cleanup fails. See [the streaming contract](docs/stream-hit-contract.md) and [memory diagnostics](docs/grouped-memory.md).

Alpha.49 extends detached large streaming seeds to native Line, Step Line and Area when bounded non-null run metadata is available. The seed retains only numeric membership, position, duplicate-run metadata, immutable run descriptors and the singleton radius. The two retained contour boundaries are reconstructed from current vertex coordinates and old run membership, without old marks or source columns. Fragmented contour sources without bounded runs and small grids keep live seeds. See [the streaming contract](docs/stream-hit-contract.md) and `npm run benchmark:contour-memory -- step-line 1000000 lazy continuous`.

### Synchronized stacked FIFO composition

Eligible committed immutable stacks now reuse cumulative endpoint suffixes when every ordered member advances through a genuine overlapping RingBuffer snapshot with identical row overlap, proven old X alignment and exact matching appended X. Only newly appended categories need signed Kahan accumulation, with compact ordinal scratch state relative to the new tail. Existing uniqueness and configuration validation remain authoritative; changed domains are derived from exact surviving/new endpoints. Different shifts, unmatched X, changed stack membership, mutable or over-budget groups fall back to the existing preparation. Projection and hit grids still follow the ordinary stacked geometry cache (no new independent FIFO projection). See [the bar-layout contract](docs/bar-layout-contract.md) and `npm run benchmark:stack-fifo -- 1000000 gaps hits`.

Alpha.51 adds synchronized stacked FIFO rectangle and hit-grid reuse. Each cached stack member owns a data-free composition lineage token. Exact prefix reuse and proven synchronized FIFO transitions preserve it; ordinary recomposition replaces it. Equal source and token permit exact geometry reuse, and equal projection keys plus trusted FIFO overlap permit suffix copying and new-tail projection. Native cached stacked ring series also participate in the ordinary streaming grid and detached seed strategy; no grid is carried across a changed composition token. Highly fragmented rows still use explicit mapping and full projection. See [the streaming geometry contract](docs/stream-geometry-contract.md).

### Ordered nonaligned stack preparation

Alpha.52 can compose fully recomputed dense immutable stacks with strictly monotone, nonidentical X columns using a bounded multiway merge. Only shared X categories need numeric accumulator lanes; unique categories write their exact zero-to-value endpoints. Strictly disjoint X intervals need no ordinal mappings. Ascending and descending members retain their original row order and signed Kahan series order. At most eight members, 4,194,304 source rows and 1,048,576 shared categories qualify; density and minimum-size guards retain the general path for sparse/small/large/mutable/unordered inputs and cached prefix restoration. The mappings and accumulator state are candidate-local scratch, not retained endpoint cache. See [the bar-layout contract](docs/bar-layout-contract.md).

Alpha.53 adds exact block-minimum directories to large streaming hit grids. One uint32 per 32 buckets (at most 2 KiB at maximum grid resolution) skips unaffected blocks during detached expiration, without old geometry reads. Recompute only changed blocks, share an unchanged directory, and keep spill separate. The ordinary small-grid and capacity fallback paths are unchanged. See [the streaming hit contract](docs/stream-hit-contract.md) and `npm run benchmark:hit-directory`.

Run `npm run test:mutation` for the curated numerical/streaming mutation suite, or `npm run test:mutation -- --list` to enumerate mutants and select specific IDs. Each mutant compiles and executes in an isolated temporary directory; baseline failures abort, invalid mutants and infrastructure errors are not counted as kills. This is a targeted correctness gate, not a whole-library mutation score. No additional dependencies.

### Extended quality checks

`npm run benchmark:browser -- --quick` exercises actual Chromium Canvas and SVG rendering (all eight supported Cartesian series/layout variants), with a fresh-output parity check and ownership/rollback checks. `--full` includes up to one million rows per member, a no-op model comparison and uncached horizontal cases. Set `CHROMIUM` to an executable when auto-detection fails. The opt-in Extended quality workflow runs this full matrix and the curated mutation gate. Browser timings include synchronous update and a Canvas readback or SVG layout flush; they are not presentation FPS, GPU throughput, or peak memory measurements. Performance values are diagnostic rather than hard platform-dependent assertions.

For very large hit-enabled browser workloads, final pixel/markup and fresh-query checks run before a hit-disabled numeric geometry snapshot, avoiding the public `getScene()` materialization of millions of hit records. The report identifies this geometry check mode; the model-only case has no renderer-output claim.

Alpha.54 makes mixed row/column `appendSeriesData` ingestion read each retained row's x, y and optional size once, then validate and encode that same observation, matching RingBuffer's accessor semantics. Discarded rolling prefixes remain unread. Mutable row-only appends retain the documented deferred validation/share-row behavior.

Alpha.55 extends synchronized stacked FIFO projection to fragmented native immutable columns even when bounded run metadata is unavailable. The exact current endpoint count and compatible lineage prove the retained rectangle suffix; only expired and appended rows are read for counts and projection. Fragmented engine hit ranges build adaptive rank/select row membership directly during projection and advance it across FIFO snapshots. Bounded runs remain the preferred compact path. Standalone native explicit mappings are unchanged.
