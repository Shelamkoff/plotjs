# Release readiness and supported scope

Status: 0.1.0-alpha.113, unpublished, ESM-only. This is the current scope index, not a claim that the library is production-ready or a new compatibility promise. Historical alpha descriptions can be useful for understanding implementation changes; later contracts and verification supersede old statements.

## Public entry points

| Entry point | Role |
| --- | --- |
| `plotjs` | Numeric scales, immutable data, ring ingestion, data/visibility updates, chart engines, scene building, hit queries, themes, custom series registry, sampling, frame coalescing, complete source snapshots and lazy CSV |
| `plotjs/canvas` | Canvas 2D Cartesian/radial factories, standalone renderer, text measurer and Canvas options |
| `plotjs/svg` | SVG Cartesian/radial factories, standalone renderer and SVG options |
| `plotjs/interaction` | Pointer mapping, hit-based events, overlay, controlled legend, viewport navigation, size observation, keyboard datum inspection, optional visual highlight and paged full-source table |

Only these four package subpaths are public. See the [complete public API inventory](public-api-contract.md) for verified runtime/type names and the proposed compatibility boundary. TypeScript source files and source/declaration maps are distributed for inspection and debugging; they do not make internal functions part of the stable API. The core imports at runtime without a DOM and can be typechecked with an ES2022-only library environment. Browser adapters need DOM types and appropriate host capabilities; the default frame scheduler requires requestAnimationFrame/cancelAnimationFrame, or provide a custom scheduler. Node.js >=22 is the supported package environment; Node 22 and 24 and TypeScript 5.8.3 are the pinned verification targets. Browser compatibility is verified on specific engine versions, not every platform or browser version.

## Implemented behavior and limits

- Cartesian Line, Step Line, Area, Scatter, Bubble, overlay/grouped/signed stacked bars and single-ring Pie/Donut. Numeric X, numeric indexed categories, linear/log/time scales and independent value axes. Input order and null gaps are explicit. Fixed domains are strict; an active viewport permits finite offscreen builder coordinates.
- Exact binary64 geometry and hit-source semantics, including latest draw-order tie resolution. Floating-point arithmetic is not exact decimal arithmetic. Exceptional affine overflow recovery rounds exact finite rational inputs; ordinary evaluation order remains unchanged. Sampling and X culling are opt-in, not hidden defaults.
- Synchronous validated candidate construction, renderer ownership and committed-state failure handling. A host failure may change target pixels/DOM without committing the model. Observer errors occur after commit. Destroy is terminal, releases owned resources and leaves the last image. Do not mix external drawing or DOM mutation with active built-in charts.
- Immutable columnar sources and bounded RingBuffer ingestion; snapshot copying and public scene materialization can be O(n). Native geometry and spatial indexes reuse proven immutable identities and FIFO transitions. No general sublinear publication guarantee. Grid and renderer budgets bound specific structures, not total process memory or arbitrary input sizes. Application code must limit untrusted data volume.
- Canvas backing allocation is limited to 8192 per axis and 16,777,216 pixels. SVG path serialization stages bounded command arrays but must still construct the complete path text. Browser-native memory and rendering latency depend on the host. Dense full-domain charts can exceed frame budgets.
- Optional browser controls and adapters are not a complete accessible charting system. The optional keyboard datum navigator provides a native HTML details table for the current hit target, with optional decorative on-chart anchor highlighting, alongside an optional paged source-data table; no automatic chart focus model. The remaining unsupported or deferred features include global label optimization and wrapping, local-zone calendar ticks, multi-ring radial, direct string category keys, percent stacks, WebGL and framework-specific adapters. See the [roadmap](specification.md) for design targets.

## Normative contract index

Data and lifecycle: [baseline](alpha-contract.md), [columnar data](columnar-contract.md), [data updates](data-update-contract.md), [ring buffer](ring-buffer-contract.md), [frame updater](frame-updater-contract.md), [native buffer ownership](native-buffer-contract.md).

Geometry and axes: [scales and SVG](scale-svg-contract.md), [decimal linear ticks](nice-ticks-contract.md), [UTC calendar ticks](calendar-ticks-contract.md), [measured labels](axis-label-layout-contract.md), [bar layouts](bar-layout-contract.md), [radial](radial-contract.md), [multiple axes](multiple-axes-contract.md), [viewports](viewport-contract.md), [sampling](sampling-contract.md), [culling](culling-contract.md), [visibility](visibility-contract.md).

Interaction and rendering: [picking](interaction-contract.md), [overlay](overlay-contract.md), [datum navigation](datum-navigator-contract.md), [source data and CSV](source-data-contract.md), [retained renderers](retained-renderers-contract.md), [hit-grid policy](hit-cache-contract.md), [compact hits](compact-hit-contract.md).

Streaming and optimization: [columnar cache](columnar-cache-contract.md), [geometry cache](geometry-cache-contract.md), [ring summaries](ring-summary-contract.md), [stream geometry](stream-geometry-contract.md), [stream hits](stream-hit-contract.md), [Bubble](bubble-cache-contract.md), [performance history](performance-history.md).

## Verification and release gates

The ordinary CI uses the checked-in dependency lock, compiles strict TypeScript and typechecks the published import paths, executes the unit suite, checks a real local tarball in a separate consumer, and runs Chromium smoke. Extended quality checks exercise the full configured load matrix, curated mutants, independent arithmetic, CSV and ownership probes, pinned Chromium/Firefox/WebKit smoke, interactive demo checks and sustained browser memory checks. See [verification](verification.md) for actual run results and known performance tradeoffs. These checks do not prove exhaustive correctness, complete mutation coverage, unlimited resource safety, or absence of all leaks.

Before publication: follow the [release checklist](release-checklist.md), explicitly decide the package name and registry access, remove the intentional private guard only with release authorization, define the stable public API and compatibility policy, review license and package contents, and approve a version/tag/release note. Do not infer publication authorization from passing tests. Accessibility, broader user-facing examples and the appropriate stable scope remain product decisions. No npm publish action or version 1.0 claim is part of this audit.

## Alpha.73 changes

Opt-in decimal linear ticks preserve projection, domain and geometry; the default tick policy is unchanged. See [the tick contract](nice-ticks-contract.md). The last full extended quality candidate described below is alpha.72; alpha.73 verification is separate.

## Alpha.74 changes

Opt-in UTC calendar ticks support real Gregorian calendar boundaries on time axes without changing projection or geometry. See [the calendar contract](calendar-ticks-contract.md). The full extended matrix remains separately tracked in [verification](verification.md).

## Alpha.75 changes

Opt-in measured per-axis label thinning and a Canvas TextMetrics adapter preserve all tick/grid and plot geometry. See [label layout](axis-label-layout-contract.md). Automatic insets, font loading observation and cross-axis collisions remain deferred.

## Alpha.76 changes

Opt-in automatic insets conservatively reserve measured candidate-label envelopes before final projection and geometry construction. Explicit/default insets are floors; the new policy can reject undersized charts. Domain/viewport and tick values remain unchanged. See [label layout and insets](axis-label-layout-contract.md). Cross-axis collisions and automatic axis offsets remain deferred.

## Alpha.77 changes

Optional measured secondary-axis spacing and perpendicular corner avoidance build on automatic insets. Explicit offsets are floors in spacing mode; logical X has priority in corner mode. Manual/default behavior is unchanged. See [the layout contract](axis-label-layout-contract.md). Remaining limits include font fidelity, global label optimization, rotation and truncation.

## Alpha.78 changes

Optional layout-aware wheel correction uses a layout-only preview and bounded cursor-anchor solver. Preview does not build projected marks or commit a frame; the caller owns the single resulting update. Convergence is conditional on the predicted layout and numeric/domain constraints. See [viewport contracts](viewport-contract.md).

## Alpha.79 changes

A detached prepared viewport layout reuses validated domains, composed extent preparation and value-axis metrics across candidate X viewports. The optional lazy wheel factory creates one predictor per changed gesture. No speculative reuse of mutable data across gestures. A dedicated layout quality workflow provides paired headless timings including setup and a detached ownership probe. See [viewport contracts](viewport-contract.md).

## Alpha.80 changes

Optional layout-aware drag compensation preserves the transformed viewport span while predicting cursor-anchor error against candidate-dependent ranges. Pan and wheel share a bounded candidate evaluator. Explicit cancellation, stale external updates and pointer-capture cleanup remain controlled. See [viewport contracts](viewport-contract.md).

## Alpha.81 changes

Optional per-axis label rotation uses a common measured center and conservative rotated rectangular envelope for both renderers, including automatic insets, spacing, corner avoidance and prepared viewport prediction. See [the layout contract](axis-label-layout-contract.md). No automatic angle selection or exact polygon packing.

## Alpha.82 changes

Opt-in per-axis measured width caps use Unicode grapheme-safe ellipsis shortening before rotation and reservation. Original formatted labels and tick geometry remain intact. Measured nonmonotone prefix widths may yield a shorter fitting form; no automatic width-budget allocator. See [the layout contract](axis-label-layout-contract.md).

## Alpha.83 changes

Optional automatic labelRotation and labelMaxWidth choose a bounded angle and fit measured text to local reference slots. The deterministic per-axis policy reuses full-text measurements, captures no source data and performs final collision filtering on actual ranges. It is not a global layout optimizer. See [the layout contract](axis-label-layout-contract.md).

## Alpha.84 changes

Optional ticks: auto chooses a bounded candidate grid from the reference padded range, then enforces positive center spacing on the final physical range before label filtering. Nice/calendar candidates retain their original values; subsequent separation may skip grid boundaries. Prepared viewport parity and default numeric-count behavior remain intact. See [the layout contract](axis-label-layout-contract.md).

## Alpha.85 changes

Opt-in two-touch logical-X pinch combines transformed viewport magnification and moving midpoint anchoring. Optional per-move direct/prepared range prediction shares bounded solver behavior with wheel/pan. Capture state supports a clean transition back to one touch, and stale/cancelled gestures release both contacts. No claim of two-axis zoom, native-device verification or event coalescing. See [viewport contracts](viewport-contract.md).

## Alpha.86 changes

The audit removes avoidable affine navigation collapse on very narrow normalized windows using bounded exact rational endpoint recovery. Numeric/log scale contracts are unchanged; alpha.87 extends local recovery to logarithmic navigation. Independent rational and additional targeted mutation checks are included. See [viewport contracts](viewport-contract.md).

## Alpha.87 changes

Narrow logarithmic windows recover local relative log shifts rather than depend on coincident normalized full-domain fractions. Log wheel diagnostics score a virtual transformed anchor. Transcendental and endpoint-rounding limits remain; the independent Decimal oracle uses explicit tolerances. See [viewport contracts](viewport-contract.md#narrow-logarithmic-viewport-recovery-alpha87).

## Alpha.88 changes

Strict affine projection recovers extreme spans, underflow and cancellation; time inversion and subdivisions round the exact quotient directly to milliseconds. The offscreen affine fallback also covers finite underflow/cancellation. Ordinary projection timing and exact-mode independent oracles are recorded separately. See [scale contracts](scale-svg-contract.md).

## Alpha.89 changes

LinearScale uses captured private scalar endpoints and a specialized finite interpolation helper. Existing exact recovery, endpoint semantics and rounding policy remain unchanged; an alpha.88 differential reference and paired ordinary projection benchmark verify behavior and quantify the performance tradeoff. See [scale contracts](scale-svg-contract.md).

## Alpha.90 changes

LogScale uses independent relative distances from the nearer logical endpoint for projection and inverse, with shared midpoint bounds, stable small-shift reconstruction and rare large-exponent scaling. Subnormal rounding avoids a separately rounded displacement. Geometric ticks use the same reconstruction. Log rounding may change; exact affine/time behavior remains unchanged. See [scale contracts](scale-svg-contract.md#relative-logarithmic-projection-and-inverse-alpha90).

## Alpha.91 changes

Logarithmic exterior projection starts from the adjacent visible edge and recovers exceptional arithmetic from the observed log quotient. Log gesture diagnostics form an exact rational residual before rounding the predicted coordinate, and local navigation shares the strict-scale logarithmic reconstruction helper. Transcendental approximation and existing proposal limitations remain. See [viewport contracts](viewport-contract.md#relative-log-extrapolation-and-unrounded-anchor-residuals-alpha91).

## Alpha.92 changes

Exceptional disk and radial-band distance recovery distinguishes exact containment from a rounded zero and verifies final positive radial-gap rounding. Rectangle far-edge and bounding-box contact recover exact coordinate/extent arithmetic. All hit index paths share the predicates; angular edge and renderer precision remain approximate. See [datum-picking precision](interaction-contract.md#exceptional-primitive-distance-and-clipping-precision-alpha92).

## Alpha.93 changes

Sector picking uses robust ray-side admission and finite-segment distance recovery, including overflow and subnormal gaps. Exact predicates and square-root rounding apply to observed finite direction operands; no exact transcendental or raster claim. See [sector picking precision](interaction-contract.md#sector-angular-and-radial-edge-precision-alpha93).

## Alpha.94 changes

Reduce redundant dyadic work, construct exact adjacent-encoding midpoints directly, and specialize exact cardinal geometry without changing distance/side rounding. Independent axis-aligned oracles and a paired benchmark against compiled alpha.93 measure the tradeoff. See [datum-picking precision](interaction-contract.md#exact-distance-arithmetic-hot-path-alpha94).

## Alpha.95 changes

Guard the spatial grid candidate window against binary64 rounding at cell boundaries while preserving the original hit tolerance, primitive distances and draw-order ties. Ordinary, packed and FIFO paths share the conservative margin; scan equivalence and targeted mutants verify the boundary cases. See [hit-grid policy](hit-cache-contract.md#rounded-distance-candidate-admission-alpha95).

## Alpha.96 changes

Encode radial sector boundaries sequentially using the existing start+sweep representation; internal neighboring endpoints are bit-identical, and no later sector can become an accidental full-ring sentinel. Closing-angle rounding and native arc precision are still finite. See [radial contracts](radial-contract.md#shared-encoded-sector-boundaries-alpha96).

## Alpha.97 changes

Recover representable leading radial angles before normalization underflow by accumulating exceptionally small raw prefixes exactly, then seed the ordinary compensated path once. Exactness is defined on the observed normalized denominator; native raster limits and encoded closure constraints remain. See [radial contracts](radial-contract.md#subnormal-leading-radial-weights-alpha97).

## Alpha.98 changes

A certified, allocation-light radial angular index provides logarithmic zero-distance hit and zero-tolerance miss queries and constant-time center queries. Unproved geometry retains the general grid; nonzero-distance queries retain the exact scan. See [datum-picking contracts](interaction-contract.md#certified-radial-angular-lookup-alpha98).

## Alpha.99 changes

Reuse shared radial boundary calculations during the certified nonzero-distance reverse sweep. Retain the existing distance and draw-order semantics, constant auxiliary query storage and the linear worst case; no angular-neighbor-only approximation. See [datum-picking contracts](interaction-contract.md#shared-edge-radial-nearest-sweep-alpha99).

## Alpha.100 changes

A conservative certified annular radial lower-bound guard rejects far hole/exterior misses in constant work, with the original full-distance fallback near tolerance boundaries and extreme scales. Reuse the common center displacement/distance across certified candidates. See [datum-picking contracts](interaction-contract.md#conservative-annular-miss-rejection-alpha100).

## Alpha.101 changes

Conservative implicit angular-range rejection accelerates separated positive-distance queries while preserving rounded distances and later ties. No persistent tree storage; ambiguous/near-center and extreme-scale cases retain the shared-edge scan. See [datum-picking contracts](interaction-contract.md#conservative-angular-range-rejection-alpha101).

## Alpha.102 changes

Prevent the Canvas full-turn shortcut from swallowing a stored partial sector when subtraction of its absolute angles rounds to TAU. Only affected partial arcs split at the existing SVG midpoint; shared geometry and ordinary paths remain unchanged. See [radial contracts](radial-contract.md#rounded-full-turn-canvas-admission-alpha102).

## Alpha.103 changes

Share the existing canonical radial direction kernel with explicit Canvas/SVG points and keyboard sector anchors. Hide represented midpoints that fall outside the selected primitive rather than misplace a marker. Native arc and pixel precision limits remain. See [radial contracts](radial-contract.md#shared-explicit-radial-directions-alpha103).

## Alpha.104 changes

Keep SVG circular arcs away from ill-conditioned antipodal chord conversion through bounded dyadic subdivision and canonical full-circle quarter arcs. Preserve stored endpoints and reversed inner winding. See [radial contracts](radial-contract.md#stable-svg-circular-arc-subdivision-alpha104).

## Alpha.105 changes

Preserve small displaced radial SVG contours by serializing them in a shared local coordinate basis and translating the single path to the original center. Ordinary path commands and native Canvas/picking are unchanged. See [radial contracts](radial-contract.md#local-svg-radial-coordinates-for-small-displaced-radii-alpha105).

## Alpha.106 changes

Fit the outer radial radius to exact plot clearances at the represented center, recovering downward binary64 rounding only when necessary. Ordinary radii and shared hit/render geometry are retained; unrepresentable corrected layouts reject atomically. See [radial contracts](radial-contract.md#fitting-the-represented-radial-center-to-exact-plot-bounds-alpha106).

## Alpha.107 changes

Recover representable closing radial intervals from exact raw weights and round absolute boundaries directly on the exceptional tail path. Retain the ordinary compensated prefix and encoded-boundary policies. See [radial contracts](radial-contract.md#exact-closing-radial-boundaries-alpha107).

## Alpha.108 changes

Use the exact raw denominator and directly rounded absolute angle for exceptional leading fractions, expanding the gate to small normal prefixes while preserving the compensated handoff. Share exact weight partitioning with the closing tail. See [radial contracts](radial-contract.md#raw-total-exact-leading-radial-boundaries-alpha108).

## Alpha.109 changes

Use one exact raw-weight boundary accumulator throughout a selected skewed radial scene, recovering intermediate intervals and eliminating falsely nonzero intervals. Retire leading/tail handoffs; ordinary balanced scenes keep compensated arithmetic. See [radial contracts](radial-contract.md#whole-scene-exact-boundaries-for-skewed-weights-alpha109).

## Alpha.110 changes

Optimize exact radial boundaries using one fixed numerator lattice and cached exact binade rounding scales, retaining alpha.109's complete geometry and bitwise boundary semantics. See [radial contracts](radial-contract.md#fixed-lattice-exact-radial-quotient-alpha110).

## Alpha.111 changes

Control audit of the radial subsystem retained alpha.110 behavior. LTTB uses a conservative normalized-area filter and exact raw-coordinate triangle ranking when candidates cannot be separated, preserving true earliest ties. See [sampling contracts](sampling-contract.md#exact-ambiguous-lttb-ranking-alpha111).

## Alpha.112 changes

Optimize exact LTTB ranking with a shared integer determinant lattice, cached anchor offset and exact integral-coordinate encoding. Retain the same earliest-tie selection and conservative candidate admission. See [sampling contracts](sampling-contract.md#shared-integer-lattice-determinant-ranking-alpha112).

## Alpha.113 consolidation candidate

The historical collinear LTTB candidate is integrated with the later scalar and segmented traversal work, rather than replacing the current sampling engine. Its exact safe-integer certificate, bounded endpoint work, full-row validation and earliest-tie behavior are described in [sampling contracts](sampling-contract.md#certified-collinear-segment-shortcut-alpha113). The previous branch passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48029849025) and [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48029849023) on its own historical revision. Fresh integrated acceptance is recorded below. The version is private and no publication is implied.

## Latest fully extended candidate — alpha.113

The integrated alpha.113 candidate [`2e8a6d6`](https://github.com/Shelamkoff/plotjs/commit/2e8a6d621c86afef3623b06d63534aaec177b50a) passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48682774569) (1335/1335 tests on both Node 22 and 24, exact public declaration/API checks and package installation), [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48682774637) (216/216 jobs including 197/197 mutation groups, 596 curated IDs, numerical oracles, seven browser-load shards, six retention workloads and all three browser compatibility jobs), and [Ring segmented snapshots](https://github.com/Shelamkoff/plotjs/actions/runs/48682774625) (5/5 jobs). The independent LTTB oracle checked 2778 datasets, 153619 input rows, 65811 selected indices and 5556 ring-storage comparisons on each runtime, all exact. The corrected witness distinguishes endpoints that admit the eighth-unit lattice from endpoints on a coarser lattice; no production change was needed after the integration commit. The five added collinearity mutants were killed.

The paired LTTB benchmark uses pinned alpha.112 `30840dd`. For one million rows on Node 22, median times (ms) were: integer collinear 91.14 → 24.93, fractional collinear 355.32 → 28.56, ordinary signal 41.31 → 39.96, late perturbation 356.34 → 370.75, constant axis 12.71 → 12.59, extreme finite 472.41 → 468.36. On Node 24 the corresponding paired ratios were 0.255, 0.086, 1.015, 1.100, 1.000 and 1.008. All selected indices were identical. The late-rejection overhead and the separate 100k extreme workload variability are documented tradeoffs, not universal speedups.

The earlier diagnostic timeout in [Canvas prefix raster audit](https://github.com/Shelamkoff/plotjs/actions/runs/48679408001) was resolved by isolating the same heavy scenarios into individual browser pages and chart-family CI shards, separating navigation from benchmark execution. On [`4adb1d9`](https://github.com/Shelamkoff/plotjs/commit/4adb1d9abfc4f0703133187a445569f4ecc452cc), the [repeat audit](https://github.com/Shelamkoff/plotjs/actions/runs/48774432118) passed all nine jobs. Chromium completed 13 fixtures/312 exact full-buffer comparisons, Firefox 12/288, and WebKit 12/288. All 37 fixtures, all 111 fixture/restore-variant combinations and all 888 ordered frame comparisons were exact, with zero differing pixels and no unstable reference results. Display P3 was exercised in Chromium; the capability probe did not admit it in the tested Firefox and WebKit configurations. No production rendering changes or reductions in workload, repetitions or comparison accuracy were made. The evidence applies to the experimental prefix restoration diagnostic, not to an enabled production optimization or arbitrary host environments.

## Earlier fully extended candidate — alpha.112

The integrated alpha.112 candidate [56fee18](https://github.com/Shelamkoff/plotjs/commit/56fee189122c5c57bda5b7a20291f6a707df0ed5) passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48199447513) (991/991 tests on Node 22 and 24) and [final integration quality](https://github.com/Shelamkoff/plotjs/actions/runs/48200100791) (103/103 jobs). All 84 mutation groups covering 276 curated mutants passed, together with independent numerical/CSV/ownership probes, the three browser compatibility/accessibility jobs, seven load shards and six browser-retention workloads. Both pages of the completed job listing were checked. The identical audit ref passed ordinary Check; the documentation-only successor 95f82f6 also passed. See [verification](verification.md) for prior focused audit evidence and [release checklist](release-checklist.md) for the remaining acceptance decisions. These results establish the recorded automated gates, not publication authorization, exhaustive correctness or universal accessibility/performance guarantees.

## Current pre-release audit protocol

The full release audit uses the current commit, not a previous alpha's results. Ordinary Check validates the mutation catalogue and complete matrix before compiling and testing. The Extended quality workflow obtains its groups from `scripts/quality-mutation-groups.json` through the same validated plan. Every current curated mutant must be scheduled exactly once; unknown, duplicate, omitted, non-unique or missing-witness templates fail the plan. A mutant only counts as killed after successful compilation and an observed test failure. This is coverage of the curated catalogue, not an exhaustive mutation percentage. Both Node 22 and 24 run the independent arithmetic and source/engine/grid ownership probes; the three pinned browser engines and native Chromium load/retention matrices remain mandatory. Focused renderer, ring and hit audits provide additional evidence. No historical run, skipped job, infrastructure failure or pending result is treated as a completed release gate. The stable public scope, manual accessibility review and publication approval remain separate decisions. The package is still private and no version or release has been created.

The demo includes native keyboard viewport controls for all Cartesian examples, dynamic chart names, an announced deliberate viewport change, a named scrollable source-data region and input validation semantics. The Interaction and accessibility workflow uses pinned Playwright and axe-core as CI-only tools. Its automated checks cover all chart choices and keyboard operations plus selected desktop/mobile states with WCAG-tagged axe rules. Incomplete axe checks are reported separately from violations. Automated DOM checks do not replace manual screen-reader, zoom/reflow, contrast-in-context or assistive-technology review. The added binding rollback and accessibility changes require fresh CI evidence beyond the earlier 101-job audit.

The declaration-review gate pins the audited alpha signature baseline rather than silently accepting a new parent commit. Changes to reachable public signatures now require an explicit review of their compatibility impact before updating that baseline. This is intentionally conservative and does not replace behavioral tests or user approval of the stable API policy.

## Sequential keyboard acceptance and release preparation

The [interaction and accessibility run](https://github.com/Shelamkoff/plotjs/actions/runs/48778092572) on `4802de1` passed 6/6 jobs. Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 each completed all 15 interactive chart choices, 13 axe fixtures and three sequential keyboard journeys (desktop Line at 1280 px, 100000-row LTTB at 320 px, Donut at 640 px with 200% root text size). The nine keyboard journeys verified 312 Tab/Shift+Tab transitions (72 reverse transitions included), focus-visible indicators, legend focus preservation after replacement, valid/invalid datum navigation, source pagination and keyboard exit from the source region. All 39 axe fixtures recorded zero violations and no document horizontal overflow; minimum measured solid control and SVG label contrast ratios were 11.913:1 and 13.185:1 respectively. The seven targeted interaction mutants were killed, and both ownership jobs passed. Axe still reported incomplete `color-contrast` and `th-has-data-cells` rules; automated checks do not prove manual screen-reader behavior, actual browser zoom/reflow, contrast in all compositions or WCAG conformance.

The same revision passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48778092536) with 1338/1338 tests on each of Node 22 and 24, 190 files, and [staged Pages verification](https://github.com/Shelamkoff/plotjs/actions/runs/48778092443) with 90/90 chart selections. No runtime source, public contract or demo change was made relative to the published alpha.113 source. Earlier coverage and full mutation evidence retain their original revision attribution.

See the [manual accessibility protocol](manual-accessibility-acceptance.md) and [stable release decision draft](stable-release-draft.md). Neither document records unexecuted manual acceptance or authorizes publication.
