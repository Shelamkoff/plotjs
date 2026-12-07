# PlotJS — roadmap

The normative alpha specification is [alpha-contract.md](alpha-contract.md) as superseded by [scale-svg-contract.md](scale-svg-contract.md), [bar-layout-contract.md](bar-layout-contract.md), [radial-contract.md](radial-contract.md), [multiple-axes-contract.md](multiple-axes-contract.md), [interaction-contract.md](interaction-contract.md), [overlay-contract.md](overlay-contract.md), [viewport-contract.md](viewport-contract.md), [visibility-contract.md](visibility-contract.md), [data-update-contract.md](data-update-contract.md), [columnar-contract.md](columnar-contract.md), [sampling-contract.md](sampling-contract.md), [culling-contract.md](culling-contract.md) and [columnar-cache-contract.md](columnar-cache-contract.md). Remaining features below are design targets, not implemented guarantees. The repository uses MIT; npm name availability and publication are not confirmed.

## Target architecture after the alpha

Core owns immutable configuration and revision tracking, data owns validated storage and source indices, scales own reversible transformations, layout owns measurements and clipping, series owns geometry, renderer owns presentation, interaction owns hit testing and viewport, components own legends/axes/tooltip, plugin API owns ordered hooks and teardown. No renderer-specific objects in math or scale contracts. A second renderer is the first proof of the abstraction. Keep a single repository and ESM subpaths until independent release needs arise.

Future decisions to resolve before coding affected slices: direct string category keys; local-zone calendar ticks and adaptive formatting; additional independent X axes; automatic category bandwidth, percent stacking and stacked areas; shared/borrowed buffers with explicit ownership (owned column storage is implemented); incremental append/eviction and revision invalidation; general two-dimensional clipping and full-source picking (opt-in X culling and viewport-aware line/area sampling are implemented); hit testing metric, ties and keyboard navigation; theme tokens and CSS-variable bridge; renderer capability negotiation and SVG export; plugin hook failure/cleanup and event reentrancy. No silent fallbacks, hidden data alteration, or speculative abstraction. WebGL/workers only after measured need.

## Verification and sequence

1. Write tests for numerical/data contracts, then implement the scale and scene. Verify finite endpoints, monotonicity, inverse tolerance on well-conditioned domains, extreme and subnormal ranges, gap behavior, invalid inputs, unknown/duplicate series, and input nonmutation.
2. Implement renderer and chart lifecycle against tests; verify allocation guards and update validation ordering. Smoke-test actual Chromium using the demo. Typecheck declarations and package entry points.
3. Audit the bounded scope, disclose unverified browsers and unimplemented requirements. Add direct string categories, other marks, automatic label layout and accessibility before a general-purpose release. Add property-based random cases, cross-renderer tests, visual regression and a reproducible browser benchmark suite before claiming performance. Benchmark original and rendered point counts separately; measure initial rendering, incremental updates, zoom/pan, memory and long tasks at comparable visual fidelity.

Committed independent native series geometry reuse is implemented for owned immutable columns; see [geometry-cache-contract.md](geometry-cache-contract.md). It is not incremental renderer drawing or streaming append geometry.

Optional latest-complete-spec frame coalescing is implemented; see [frame-updater-contract.md](frame-updater-contract.md). Controlled incremental navigation still commits synchronously.

Lazy partial spatial-index reuse for unchanged large independent columnar series is implemented; see [hit-cache-contract.md](hit-cache-contract.md). The full scene is still passed to the renderer on each update.


Optional retained SVG DOM and Canvas Path2D reuse are implemented; see [retained-renderers-contract.md](retained-renderers-contract.md). Canvas raster-layer composition, dirty rectangles and append-only drawing are deferred until browser-level pixel correctness and memory costs are verified.

Fixed-capacity mutable streaming ingestion with atomically validated batches and immutable columnar publication is implemented; see [ring-buffer-contract.md](ring-buffer-contract.md). Snapshots still copy retained history; see subsequent slices for streaming projection reuse and deferred snapshot publication.

- Alpha.20: reuse retained native Line coordinates across overlapping immutable ring snapshots under unchanged projection dependencies. See [streaming geometry contract](stream-geometry-contract.md). Other series, discontinuous lines, hit testing, sampling and viewport culling retain full projection.

- Alpha.21: lazy complete-spec factories in the existing frame updater allow one snapshot publication per frame without dropping ingestion batches. Circular columns copy directly into privately owned snapshot storage, removing the intermediate full-length arrays without exposing mutable storage. Snapshot construction and validation remain O(n); no change to rendering or geometry eligibility. See [frame updater](frame-updater-contract.md) and [ring buffer](ring-buffer-contract.md).

- Alpha.22: per-ring dirty-block summaries publish exact extrema, integer validity, signed-zero and bounded run metadata with immutable snapshots. No new public contracts or changes to geometry eligibility. Cold and fragmented workloads may regress; full snapshot copying and validation remain O(n). See [streaming metadata](ring-summary-contract.md).

- Alpha.23: overlapping ring snapshots also reuse whole non-null native Line runs, project only new vertices in changed runs, handle singleton/line transitions, and preserve exact hit sources with snapshot-relative indices after eviction. Highly fragmented sources without run tables, sampling and culling fall back to full builds. Hit list assembly and changed-stream spatial index construction remain O(n). See [streaming geometry](stream-geometry-contract.md).

- Alpha.24: lazily update native ring-backed Line hit grids using immutable copy-on-write buckets and stable dense hit ordinals across FIFO updates. Unchanged plot and geometry dependencies, chronological overlap and sufficient retained hits are required. High churn, large density changes and other ineligible cases rebuild. Scene hit assembly and snapshot copying still cost O(n). See [streaming hit testing](stream-hit-contract.md).

## Compact hit records

Cached Cartesian scenes keep ordered indexed hit ranges. Native unsampled/unculled ring-backed Line ranges with bounded run metadata store run spans and current committed mark/source references instead of per-vertex records. The engine resolves a winning hit on demand; `getFrame()` and grid construction do not flatten hit ranges. Public `hitTargets` is an ordinary immutable array on first read, and standalone builds remain eager. See [compact hit storage](compact-hit-contract.md).

## Decimal linear ticks

Alpha.73 implements the opt-in decimal 1/2/5 grid with bounded count and unchanged scale domains. Nice ticks are available only for linear axes; UTC calendar intervals were implemented separately in alpha.74; automatic label layout remains deferred. See [the contract](nice-ticks-contract.md).

## UTC calendar ticks

Alpha.74 implements opt-in calendar grids on UTC time axes, bounded by the requested count and preserving the visible domain. Month/year boundaries use real Gregorian dates; local-zone boundaries, adaptive formatting remains a separate task; alpha.76 adds optional automatic insets. See [the calendar contract](calendar-ticks-contract.md).

## Measured axis labels

Alpha.75 adds opt-in measured per-axis label thinning without changing scales, plot insets, grid or geometry. The synchronous headless measurement contract and Canvas TextMetrics helper work with both renderers. Alpha.76 adds conservative automatic insets; cross-axis collisions and rotation remain separate design tasks. See [the contract](axis-label-layout-contract.md).

## Automatic insets

Alpha.76 optionally reserves chart-edge margins for all measured axis-label candidates and existing secondary-axis offsets, then projects axes and builds geometry once using the final plot. Existing insets are floors. No convergence loop, duplicate formatter/measurement calls or extra source-data scan. Cross-axis collision and automatic secondary-axis offset allocation remain deferred. See [label layout and insets](axis-label-layout-contract.md).

## Secondary axis spacing and corner avoidance

Alpha.77 adds opt-in measured axis bands and an independent perpendicular label conflict policy on top of auto insets. Secondary axes are packed in input order; explicit offsets are floors. Logical X labels have priority over conflicting value-axis candidates. Both modes reuse captured metrics, preserve tick values/grid, and project geometry once. Rotation, truncation and global label optimization remain deferred; alpha.78 adds bounded wheel-anchor compensation. See [the layout contract](axis-label-layout-contract.md).

## Layout-aware wheel zoom

Alpha.78 introduces a pure layout preview and bounded pre-commit wheel-anchor solver. The controlled binding optionally predicts candidate-dependent X ranges, retries against the original axis and zoom factor and publishes one best evaluated request. No intermediate rendering or geometry build. Drag compensation, global optimality and exact convergence across arbitrary discontinuities remain deferred. See [viewport contracts](viewport-contract.md).

## Prepared viewport layout

Alpha.79 captures a compact one-configuration layout snapshot for repeated explicit logical X viewport candidates. Domain validation, series measurement, composed extents and other axis measurements run once; only X tick values/labels and physical layout vary per candidate. The controlled wheel factory scopes preparation to one gesture, avoiding retained stale source data. See [viewport contracts](viewport-contract.md).


## Layout-aware pan

Alpha.80 adds a bounded solver for preserving the virtual pointer anchor during incremental logical-X drag while keeping transformed viewport span unchanged (subject to domain limits and representable endpoints). Direct and prepared prediction are optional per pointer move; wheel-only and legacy drag behavior remain compatible. External updates during prediction cancel stale capture; accepted synchronous updates preserve capture. See [viewport contracts](viewport-contract.md).


## Axis label rotation

Alpha.81 adds explicit per-axis labelRotation in clockwise screen degrees [-90,90]. Nonzero angles require the existing measurer; rotated centered envelopes drive the existing interval/corner/band policies and shared renderer placement. Geometry changes only through optional auto insets. Prepared previews capture the angle and reuse measured value-axis envelopes. Automatic angle selection, truncation and polygon-based global optimization remain deferred. See [the layout contract](axis-label-layout-contract.md).


## Grapheme-safe axis label shortening

Alpha.82 adds per-axis labelMaxWidth as a finite nonnegative logical-pixel cap before rotation. The full tick label is preserved; a separate displayLabel holds the shortened form, and a label that cannot fit an ellipsis is suppressed without removing its tick. Layout and renderers share the measured display geometry. The prefix search uses Intl.Segmenter grapheme boundaries and verifies each candidate; automatic width allocation and global angle optimization remain deferred. See [the layout contract](axis-label-layout-contract.md).


## Adaptive label angles and width

Alpha.83 accepts the opt-in auto value for labelRotation and labelMaxWidth. A fixed per-axis reference plot gives local tick slots and an outward budget; a bounded set of angle candidates is compared using the axis's own measured reservations. The policy maximizes retained labels, then retained full labels, then prefers a smaller absolute rotation. Final shared inset/spacing/corner layout uses the selected metrics. Prepared X previews repeat only candidate-dependent fitting while retaining value-axis decisions. No iterative global layout or additional source scan. See [the layout contract](axis-label-layout-contract.md).


## Adaptive tick density

Alpha.84 adds per-axis ticks: auto and positive finite tickSpacing (64 logical px by default). Existing grid generators use a bounded count determined by the fixed reference padded span. After automatic reservations, a linear separation pass retains a maximal-cardinality candidate subset on actual physical ranges, before text collision selection. No extra source traversal, reformatting or changing data domains. Numeric count remains the default. The final nice/calendar subset may have skipped boundaries; no grid hierarchy or global density optimization. See [the layout contract](axis-label-layout-contract.md#adaptive-tick-density-alpha84).


## Two-touch logical-X navigation

Alpha.85 adds opt-in pinch: true with a bounded pure solveViewportPinch helper, independent direct/prepared range predictions and explicit two-contact ownership. Logical X magnification follows the distance ratio; the moving midpoint controls translation. Normal release rebases the survivor, stale/cancelled gestures release both contacts. Device CSS remains caller-owned. No two-axis navigation, event coalescing or native-device certification. See [viewport contracts](viewport-contract.md#two-touch-pinch-navigation-alpha85).


Alpha.86 audit: recover narrow affine navigation windows in exact dyadic data coordinates rather than lose their local span in full-domain normalization. Time rounds the exact quotient to the integral lattice; ordinary fast-path operations are unchanged. Logarithmic normalized-span recovery remains separate. See [viewport contracts](viewport-contract.md#narrow-affine-viewport-recovery-alpha86).


Alpha.87 audit: recover narrow logarithmic windows using relative log spans, bounded exact combination of binary64 gesture coefficients, and expm1-based local reconstruction. Score log wheel anchors in virtual transformed coordinates. The independent high-precision Decimal oracle verifies selected endpoint and span error budgets rather than claiming exact transcendental rounding. See [viewport contracts](viewport-contract.md#narrow-logarithmic-viewport-recovery-alpha87).


Alpha.88 audit: direction-specific strict affine precision policy, exact recovery from exceptional spans and fraction underflow, stable near-zero endpoint interpolation and exact integral-time inverse/subdivision. Recover finite offscreen affine underflow/cancellation. Ordinary fast-path projection is preserved for typical physical chart ranges. See [scale contracts](scale-svg-contract.md#affine-projection-precision-audit-alpha88).


Alpha.89 performance audit: retain the alpha.88 affine precision policy while specializing finite projection and capturing immutable scalar endpoints. No approximation or change to the public scale contract. Verify exact differential parity and benchmark separately. See [scale contracts](scale-svg-contract.md#allocation-free-ordinary-projection-hot-path-alpha89).


Alpha.90 precision audit: relative logarithmic forward/inverse halves and shared midpoint bounds, stable expm1 reconstruction with subnormal affine recovery, and rare normalized-mantissa exponent scaling. Geometric ticks use the same nearest-endpoint reconstruction. Decimal error budgets and repeated transformation tests supplement existing affine oracles. See [scale contracts](scale-svg-contract.md#relative-logarithmic-projection-and-inverse-alpha90).


Alpha.91 precision audit: relative-edge exterior log projection, exact affine recovery from the observed signed log quotient, unrounded virtual log gesture residuals and shared exponential reconstruction. Independent Decimal and Fraction checks distinguish transcendental error budgets from exact binary64 operand algebra. See [viewport contracts](viewport-contract.md#relative-log-extrapolation-and-unrounded-anchor-residuals-alpha91).


Alpha.92 geometry audit: exact side and verified binary64 radial-gap rounding near disk/annulus boundaries, exact small rectangle far-edge gaps, and rejection of rounded-only bounding-box contact in all spatial index variants. Preserve existing primitive picking, clipping and ordinary arithmetic semantics away from exceptional conditions. See [datum-picking precision](interaction-contract.md#exceptional-primitive-distance-and-clipping-precision-alpha92).


Alpha.93 geometry audit: robust oriented sector ray predicates, canonical cardinal seams, finite radial segment projection and exact exceptional squared-distance rounding. The existing radial-band distance, source ordering, renderers and hit-grid contracts remain in place. Noncardinal trigonometric approximation remains. See [sector picking precision](interaction-contract.md#sector-angular-and-radial-edge-precision-alpha93).


Alpha.94 performance audit: exponent-independent dyadic zero, redundant-shift elimination, direct adjacent-encoding midpoints and exact scalar reductions for cardinal distances. Preserve alpha.93 hit geometry policy, exact rounding and public contracts. See [datum-picking precision](interaction-contract.md#exact-distance-arithmetic-hot-path-alpha94).
