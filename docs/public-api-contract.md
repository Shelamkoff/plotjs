# Public API inventory and compatibility boundary

Status: audited alpha API inventory. Stable version and compatibility-policy approval remain outstanding.

## Package entry points

Only the four ESM import paths below are supported. The core is DOM-free; Canvas, SVG and interaction bindings use browser types. Node.js 22+ is the package's declared runtime environment. TypeScript 5.8.3 is the pinned declaration-verification compiler, not a claim about every compiler version.

| Import path | Runtime names | Type names |
| --- | ---: | ---: |
| `plotjs` | 35 | 83 |
| `plotjs/canvas` | 4 | 4 |
| `plotjs/svg` | 3 | 3 |
| `plotjs/interaction` | 9 | 28 |

Type names include classes that also exist at runtime and names re-exported by more than one entry point. The counts are entry-point memberships, not unique declarations.

## Named exports

### `plotjs`

Runtime: `ChartEventError`, `ColumnarData`, `LinearScale`, `LogScale`, `NO_POINT`, `RingBuffer`, `SeriesRegistry`, `TimeScale`, `appendSeriesData`, `buildRadialScene`, `buildScene`, `calendarTimeTicks`, `createChartEngine`, `createFrameUpdater`, `createHitIndex`, `createRadialChartEngine`, `createRegistry`, `createSourceData`, `darkTheme`, `extent`, `lightTheme`, `niceLinearTicks`, `panViewport`, `pointAt`, `prepareViewportLayout`, `previewChartLayout`, `replaceSeriesData`, `resolveTheme`, `sampleIndices`, `setItemVisibility`, `solveViewportPan`, `solveViewportPinch`, `solveViewportZoom`, `sourceCsv`, `zoomViewport`.

Types: `AppendSeriesOptions`, `AxisKind`, `AxisLabelLayoutOptions`, `AxisLabelMeasurer`, `AxisLabelMetrics`, `AxisLabelPlacement`, `AxisSpec`, `AxisView`, `BarLayout`, `Bounds`, `CartesianMark`, `CartesianNavigation`, `CartesianSourceRow`, `CategoryAxisSpec`, `Chart`, `ChartEventError`, `ChartEvents`, `ChartFrame`, `ChartLayoutPreview`, `ChartSpec`, `Circles`, `ColumnarData`, `DataPoint`, `Dots`, `FrameScheduler`, `FrameUpdater`, `HitGeometry`, `HitIndex`, `HitResult`, `HitSource`, `HitTarget`, `Insets`, `InspectableChart`, `LegendItem`, `LinearScale`, `LogScale`, `Mark`, `NamedValueAxisSpec`, `NumericColumns`, `NumericScale`, `Orientation`, `PlotRect`, `Polygon`, `Polyline`, `PreparedViewportLayout`, `RadialChartSpec`, `RadialDatum`, `RadialScene`, `RadialSlice`, `RadialSourceRow`, `Rects`, `RenderScene`, `Renderer`, `ResolvedStyle`, `RingBuffer`, `RingBufferOptions`, `SamplingOptions`, `Scene`, `Sector`, `SeriesContext`, `SeriesData`, `SeriesDefinition`, `SeriesMeasurement`, `SeriesRegistry`, `SeriesScale`, `SeriesSpec`, `SeriesStyle`, `SourceCsvOptions`, `SourceData`, `SourceRow`, `StepMode`, `Theme`, `Tick`, `TimeScale`, `ValueAxis`, `ValueAxisView`, `ViewportPanOptions`, `ViewportPanResult`, `ViewportPinchOptions`, `ViewportPinchResult`, `ViewportZoomOptions`, `ViewportZoomResult`, `XAxisSpec`.

### `plotjs/canvas`

Runtime: `createCanvasTextMeasurer`, `createChart`, `createRadialChart`, `renderCanvas`.

Types: `CanvasChartOptions`, `Chart`, `InspectableChart`, `RasterRevision`.

### `plotjs/svg`

Runtime: `createChart`, `createRadialChart`, `renderSvg`.

Types: `Chart`, `InspectableChart`, `SvgChartOptions`.

### `plotjs/interaction`

Runtime: `attachInteractions`, `attachViewportNavigation`, `mapClientPoint`, `mountChartOverlay`, `mountDatumHighlight`, `mountDatumNavigator`, `mountLegend`, `mountSourceTable`, `observeChartSize`.

Types: `ChartTarget`, `DatumHighlight`, `DatumInspectionChart`, `DatumNavigator`, `DatumNavigatorEvents`, `DatumNavigatorLabels`, `DatumNavigatorOptions`, `DatumSelection`, `DatumSelectionSource`, `DomBinding`, `InteractionChart`, `InteractionController`, `InteractionEvents`, `InteractionOptions`, `LegendController`, `LegendOptions`, `LegendVisibilityRequest`, `ObservableDatumNavigator`, `OverlayOptions`, `PointerChartEvent`, `PointerMapper`, `Position`, `SizeRequest`, `SourceTable`, `SourceTableLabels`, `SourceTableOptions`, `ViewportNavigationOptions`, `ViewportRequest`.

## Consumer contracts

- The normative behavior of each public facility is described in the linked [release scope and contracts](release-readiness.md). Internal helper files, cache classes, proof tokens and emitted declaration implementation details are not public subpaths.
- A chart consumes a complete synchronous configuration. A failed model build or renderer call does not commit a new model; an observer error can occur after commit. Destroy is terminal. Renderer and immutable source ownership must follow the existing contracts.
- Numeric behavior, input validation, original-row provenance, hidden/gap behavior, sampling admission and draw-order ties are part of the behavioral contract. Performance measurements are workload-specific, not fixed latency guarantees.
- Public scene snapshots own detached mark buffers; immutable column storage never exposes mutable backing arrays. The custom renderer's buffers are read-only by contract, not JavaScript-frozen typed-array elements.
- The checked-in inventory records the present named export boundary. Proposed changes must review both runtime and declaration exports, existing consumer examples and affected behavioral contracts. An internal optimization should not alter that inventory.

## Verification

The installed-package check compares the actual ESM runtime exports against the explicit catalogue, then uses TypeScript's semantic export table to verify every declared value and type name in all four installed entry declarations. Additional positive and negative consumer witnesses run in NodeNext and bundler resolution, including a DOM-free core consumer. Internal deep imports must remain unavailable. This catches accidental additions/removals of named exports and declaration errors; it is not an exhaustive signature-level semantic-versioning checker.

The package remains private and unpublished. Freezing the catalogue for a stable release, choosing the final version and enabling npm publication require explicit release decisions.
