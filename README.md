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

Set the CSS dimensions of the canvas separately. The chart owns its Canvas drawing context; do not interleave unrelated drawing. The renderer uses concrete Canvas-compatible CSS colors. Invalid chart data fails before rendering; a drawing failure can leave partial pixels. The pure API (`buildScene`, `LinearScale`, `extent`) can be used without a DOM. Scale mapping is inclusive-domain only; it rejects out-of-range values. Linear/time ticks are evenly subdivided, log ticks are geometric, and category ticks are sampled by index. Nice ticks and label collision detection are not yet implemented. `null` means a gap, never zero; no silent sorting, smoothing or downsampling. Values use binary64, not arbitrary precision. Custom series builders must honor the render mark contract; the scene takes a defensive copy of their coordinate buffers. `chart.getScene()` returns a detached snapshot and copies its geometry, so avoid calling it on every animation frame. See [the alpha contracts](docs/alpha-contract.md) and [the roadmap](docs/specification.md).

## Extensibility

Use `createRegistry()` to create an isolated registry containing the `line`, `scatter`, `area` and `bar` definitions; use `registry.register(kind, definition)` to add a builder for existing mark types. Pass `{registry}` to `createChart`, or pass it to `buildScene`. Duplicate IDs and kinds fail. Theme precedence is built-in defaults, chart theme, series style. Themes and styles do not mutate global defaults.

## Included and deferred

Included: linear, logarithmic, UTC time and indexed category axes, explicit strict domains, numeric extents, gap-preserving polylines, scatter batches, area fills and numeric vertical/horizontal, grouped and signed stacked bars, fixed layout, axis labels, Canvas and SVG clipping, DPR for Canvas, bounded Canvas allocation, shared theme tokens, custom series registry, renderer-independent lifecycle, deterministic tests, a core benchmark and browser smoke fixture.

Deferred: radial charts, direct string-valued categories, calendar-aware time ticks, viewport clipping, WebGL, responsive layout, Canvas CSS-variable bridge, accessibility navigation, hit testing, tooltip/legend, streaming, reduction, end-to-end rendering benchmarks, adapters for frameworks. No performance guarantee or browser compatibility claim until measured. Not published to npm.

## Additional chart types

Use `kind: 'area'` with numeric x values in nondecreasing order per continuous segment; the area fills to `baseline` (0 by default). Use `kind: 'bar'` for numeric x centers, `baseline` and `style.barWidth` in CSS pixels. Example:

```ts
const bars = {
  id: 'net', kind: 'bar', baseline: 0,
  data: [{ x: 1, y: -5 }, { x: 2, y: 8 }],
  style: { barWidth: 18, fill: '#087f70' },
};
```

Bar series may overlap in the default `overlay` layout. `barLayout: 'grouped'` reserves a slot for each bar series; `barLayout: 'stacked'` groups series by optional `stack` ID and accumulates signed values from a zero baseline. Use `orientation: 'horizontal'` to transpose the chart while preserving the logical data coordinates. Baselines participate in the Y domain. An optional `measure(series, style)` extension hook supplies additional Y values and symmetric X padding before projection. `createChartEngine(spec, renderer, registry?)` supports a custom synchronous `Renderer` that consumes the same scene; it owns the renderer until destruction. Built-in `createChart` exclusively owns a canvas while active. Calls from callbacks into update or destroy during an update are rejected.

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
