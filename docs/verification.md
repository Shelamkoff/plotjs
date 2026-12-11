# Local verification: 0.1.0-alpha.1

- Node.js 22.16.0 and TypeScript 5.8.3: strict compilation passed.
- 29 Node tests passed: 18 baseline tests and 11 added regression/feature tests, including 1,000 deterministic randomized scale cases, a mocked Canvas context, extension and lifecycle checks. Baseline tests passed before modifications. The new suite was introduced before production changes and the pre-change run failed; final suite passes.
- Benchmark (`node benchmarks/core.mjs`): one line series, 1000x500 logical pixels, 5 warmups and 25 measured iterations per dataset. Input generation is excluded. p50/p95 milliseconds: 1,000 points 0.56/0.84; 10,000 points 2.10/4.52; 100,000 points 20.16/29.80. This is local scene construction, not actual rendering, browser performance, or a hardware-independent guarantee.
- Chromium 144 browser smoke fixture is provided, including actual scatter/bar interior pixel checks. Headless launch timed out (exit 124); no browser smoke pass is claimed. Firefox/WebKit, visual regressions, mutation testing, coverage instrumentation, bundle-size and browser performance remain unverified.
- MIT license preserved from the target repository; package remains private in npm manifest, no npm release.

# Local verification: 0.1.0-alpha.2

- Verified all 22 baseline blobs against the previous transfer manifest, and 29/29 baseline tests before changes. Added tests before the corresponding scale, SVG, and theme implementation. Final strict TypeScript build and 47/47 Node tests pass on Node 22.16.0 / TypeScript 5.8.3.
- V8 coverage restricted to `dist/*.js`: 99.78% lines, 95.91% branches, 100% functions. Mocked DOM/Canvas coverage is not browser coverage; mutation score is not measured. Added deterministic tests for log extremes, 1,000 broad log domains, 10,001 monotone inverse samples, time bounds, strict explicit domains and categories.
- Local CPU-only benchmark (`benchmarks/core.mjs`): 1,000 points p50/p95 0.50/0.79 ms; 10,000 points 2.16/3.60 ms; 100,000 points 19.54/26.47 ms. Same workload as alpha.1; no browser timing claim. `npm pack --dry-run` includes SVG code and declarations (25,317 bytes compressed, 35 entries at the time of this check).
- Actual local Chromium smoke again timed out (exit 124). Extended the browser fixture with SVG geometry, clipping, literal-text and invalid-paint checks. GitHub Actions now attempts the real browser fixture with runner-provided Google Chrome on Node 22; remote result not yet verified. No Firefox/WebKit, visual-regression, mutation, or real browser performance claim.
- No release or npm publication. Category data remain numeric indices and fixed domains are not viewport clipping.

# Local verification: 0.1.0-alpha.3

- Strict TypeScript compilation, Node 22.16.0 and TypeScript 5.8.3. All 57 tests pass, including the previous 47, nine orientation/composition regressions, and 100 seeded small-integer signed stacks checked in both orientations against independent accumulators. The negative-stack regression initially failed due to a signed-zero baseline; normalizing zero endpoints corrected it.
- V8 coverage restricted to `dist/*.js`: 100% lines, 96.36% branches, 100% functions. Mocked contexts are not proof of browser behavior or mutation coverage.
- `npm pack --dry-run` reports 29,810 compressed bytes, 39 entries. The package remains private and has no runtime dependencies. The preceding core benchmark workload measured p50/p95 0.39/0.85 ms (1,000), 2.46/2.95 ms (10,000), 24.38/27.61 ms (100,000), before the final test and documentation updates. These are CPU-only timings, not browser measurements; no equivalence or regression conclusion from a single run.
- Browser smoke fixture now verifies actual pixels in horizontal signed stacks and exact SVG/Canvas rectangle geometry parity; local real-browser verification is not yet confirmed. Mutation and cross-browser verification remain outstanding.

# Local verification: 0.1.0-alpha.4

- Strict TypeScript compilation and public declaration/package-subpath type fixtures pass on Node 22.16.0 / TypeScript 5.8.3. All 71 Node tests pass (57 previous and 14 new). Initial feature tests were written and run before the corresponding production implementation. Added separate tests for stepped corners and gaps, bubble area and padding, signed orientation, radial source-value retention, one/full/empty rings, immutable metadata, extreme start angles, adapter winding and target ownership. A deterministic seed generates 1,000 radial datasets spanning very small and very large values; independent invariants check finite monotone angular starts, nonnegative sweeps and the sum of visible sweeps within 1e-10 radians of the complete revolution.
- V8 coverage restricted to `dist/*.js`: 99.92% lines, 96.13% branches, 100% functions. Mocked contexts are not proof of actual browser rendering; mutation score is not measured. `npm run check` now also checks public TypeScript imports and positive/negative type fixtures.
- `npm pack --dry-run` succeeds; package remains private with zero runtime dependencies. One local CPU-only line benchmark run measured p50/p95 0.44/1.33 ms (1,000), 2.23/2.61 ms (10,000), 20.18/28.41 ms (100,000), before the final test and type-fixture changes. No real-browser or cross-machine performance claim.
- Browser smoke fixture now includes actual Canvas donut center/interior pixels and SVG point-in-fill checks. Local Chromium timed out (exit 124; EGL initialization errors); actual browser result is not confirmed. CI configuration retains the browser smoke. Cross-browser and mutation verification are outstanding.
- Pie/donut support a single ring and no interactive labels or tooltip. Extremely small angular sweeps may be unrepresentable, remain in metadata and produce no mark. Bubble area comparison between series requires common maximum size and maximum radius. No release or npm publication.

# Local verification: 0.1.0-alpha.5

- Verified the 19 locally changed alpha.4 blobs against the previous transfer manifest and confirmed all 71 baseline tests before changes. Added seven mathematical/contract tests and two renderer tests before the corresponding production changes; pre-change runs failed and final strict build, type fixtures and all 80 tests pass on Node 22.16.0 / TypeScript 5.8.3.
- V8 coverage restricted to `dist/*.js`: 99.93% lines, 96.51% branches, 100% functions. Mocked contexts are not actual browser results. Mutation score is not measured.
- CPU-only line benchmark: p50/p95 milliseconds 0.56/0.86 (1,000 points), 2.65/6.65 (10,000), 20.59/30.23 (100,000). One local run; no browser timing or statistically established performance claim. `npm pack --dry-run` succeeds (39,683 compressed bytes, 43 files at the time of check); zero runtime dependencies, private manifest.
- Extended the browser fixture with a secondary-axis scatter pixel and SVG label position checks. Chromium headless with GPU disabled again timed out (exit 124). No local browser smoke, cross-browser, mutation or visual-regression pass is claimed.
- Multiple logical value axes share X; additional X axes, auto label measurement, viewport clipping and interaction remain deferred. No release or npm publication.

# Local verification: 0.1.0-alpha.6 (reconstructed)

- Restored the published alpha.5 source from the earlier transfer manifests and reproduced all 80 baseline tests. The earlier unpushed alpha.6 source was not available. Reimplemented datum picking against its documented contract. Strict build, public type fixtures and 90/90 Node tests pass on Node 22.16.0 / TypeScript 5.8.3.
- Independent exhaustive-search oracle agrees with the index for 1,500 deterministic queries on mixed Cartesian geometries in both orientations. Added tests for stacked values, mapping, immutable data, radial holes, large overlapping targets, update failure and disabled picking. V8 coverage of dist/*.js: 99.56% lines, 96.56% branches, 100% functions.
- Browser smoke fixture extended; real browser, mutation testing and performance of this reconstructed implementation are not yet established. Previous local alpha.6 metrics do not describe this implementation.

# Local verification: 0.1.0-alpha.7

- Baseline reconstructed alpha.6 passed 90 tests. Lifecycle and interaction tests were written and run before the corresponding implementation. Final strict build, package-subpath type fixtures and 109/109 Node tests pass (Node 22.16.0 / TypeScript 5.8.3).
- V8 coverage of dist/*.js: 98.16% lines, 94.91% branches, 100% functions. The new interaction module alone: 88.89% lines, 81.75% branches, 100% functions. Mocked DOM tests cover coordinate mapping, source hits, event lifecycle, observer and attachment failures, stale formatter results, literal text and cleanup; actual browser and mutation verification are outstanding.
- CPU-only benchmark (`npm run benchmark:hit`), 5 warmups and 10 measured builds, 5,000 uniformly distributed warmed queries including misses: 1,000 points scene/index p50 1.13/0.05 ms, query p95 0.0043 ms; 10,000 points 4.43/0.37 ms, 0.0065 ms; 100,000 points 55.81/5.88 ms, 0.0282 ms. One local run; does not measure renderer, CSS layout, pointer event or overlay performance. The hit-enabled scene has additional metadata costs.
- `npm pack --dry-run` succeeded (54,889 compressed bytes, 55 entries before the final documentation updates); no runtime dependencies. Browser smoke now exercises actual Canvas pointer coordinates, literal tooltip and legend, cleanup, SVG screen mapping and letterboxing. Chromium headless invocation timed out (exit 124; D-Bus/zygote errors); no browser pass or visual verification claimed.
- Overlay requires a correctly aligned positioned root. Default Canvas pointer mapping excludes non-axis-aligned transforms; legend is read-only. Keyboard navigation, interactive series visibility, viewport clipping and zoom/pan are deferred. No release or npm publication.

# Local verification: 0.1.0-alpha.8

- Reproduced 109/109 alpha.7 tests and verified all 45 baseline file hashes. Wrote viewport and DOM binding tests before the corresponding implementation. Final strict TypeScript build, package-subpath type tests, and 127/127 Node tests pass on Node 22.16.0 / TypeScript 5.8.3. Added 2,000 deterministic extreme-domain zoom/pan scenarios, signed stacks and named axes under viewport projection, original source hits, crossing geometry, validation/atomicity, wheel anchoring (including padding changes), drag capture/lifecycle, controlled size requests and cleanup failures.
- V8 coverage of dist/*.js: 98.05% lines, 94.11% branches, 99.07% functions. Navigation module: 96.30% lines, 84.26% branches, 95.65% functions; viewport module: 98.99% lines, 93.33% branches, 93.33% functions. These are unit/mock-DOM results, not mutation coverage or actual browser verification.
- CPU-only line-scene benchmark: 1,000 points p50/p95 0.46/1.09 ms; 10,000 points 2.13/2.38 ms; 100,000 points 19.41/28.02 ms. One run without active viewport or hit testing; excludes renderer and interaction latency. No statistically established regression conclusion. `npm pack --dry-run` passes, package remains private with no runtime dependencies.
- Updated both-renderer demo and browser fixture for controlled wheel zoom, crossing lines and plot clipping. Local Chromium headless again timed out (exit 124; D-Bus/Mojo diagnostics), so actual browser behavior is not verified. Cross-browser, mutation, keyboard, gesture and visual-regression verification remain deferred.
- Viewport updates still build the whole scene; no geometry culling, event coalescing, pinch, automatic label layout or interactive legend yet. Extreme windows may exceed floating-point projection/renderer precision; collapsed normalized navigation windows leave the current range unchanged. No release or npm publication.

# Local verification: 0.1.0-alpha.9

- Restored the previous source from commit-identified transfer manifests with verified Git blob hashes. Baseline strict build/type checks and 127/127 Node tests passed.
- Added tests before visibility and controlled legend changes; the missing export and missing toggle buttons reproduced the new acceptance failures. Final strict build, public type checks, and 136/136 Node tests pass on Node 22.16.0 and TypeScript 5.8.3.
- V8 coverage restricted to `dist/*.js`: 98.11% lines, 94.29% branches, 99.11% functions; visibility module 100% in all three categories. Includes hidden IDs, named axes, signed stacks, original radial indices, incompatible viewports, controlled legend focus and stale callbacks.
- Added a native legend interaction to the browser smoke fixture. It was not executed in this slice; DOM unit tests use mocks. Browser coverage and mutation testing are not established.

# Local verification: 0.1.0-alpha.10

- Added data update tests before the implementation; the pre-change import failed because the new API was absent. Final strict build, public type checks and 144/144 Node tests passed on Node 22.16.0 / TypeScript 5.8.3. Tests include 1,000 seeded rolling-window comparisons against full concatenation and slicing, discarded-prefix access traps, array-capacity rejection without allocation, invalid targets, no-op behavior and failed chart update atomicity.
- V8 coverage restricted to `dist/*.js`: 98.15% lines, 94.43% branches, 99.12% functions. New data-update module: 100% in all three categories.
- `benchmarks/data-update.mjs` measures preparation only, with one million existing rows, 100 appended rows, five warmups and 25 timed runs per case. Local p50/p95 milliseconds: retained 1,000: 0.024/0.092; 10,000: 0.018/0.020; 100,000: 0.522/2.614; 1,000,100 (unbounded): 6.187/24.014. Input creation and scene build/render are excluded; JIT, allocation and GC influence timings. These are not end-to-end chart throughput measurements.
- No real browser or mutation run in this slice. No npm release.

# Local verification: 0.1.0-alpha.11

- Reproduced 144/144 alpha.10 tests from the commit-identified source. Added the columnar tests before implementation (missing export failed). Final strict build, public types and 151/151 Node tests passed on Node 22.16.0 / TypeScript 5.8.3. Verified 500 seeded bounded mixed-storage append cases and 100 row/column scene-equivalence cases including stacks, named axes, viewports and visibility. Source values, indices and geometry agree for all six built-in Cartesian series in both orientations.
- V8 coverage restricted to `dist/*.js`: 98.22% lines, 94.75% branches, 99.16% functions; data module 100% lines/functions and 96.97% branches. No mutation or real-browser results in this slice.
- Local CPU-only benchmark at 100,000 points: row scene p50/p95 25.59/30.16 ms, column scene 18.36/21.35 ms, initial owned column copy/validation 0.80/3.52 ms. Five warmups and 25 timed runs; excludes rendering and input generation. Variability from JIT/GC/hardware applies. Not a heap or end-to-end rendering benchmark.
- No zero-copy borrow or incremental geometry. `SeriesSpec.data` is now a row/column union; custom TypeScript series must narrow it or use pointAt/iteration. No release.

# Local verification: 0.1.0-alpha.12

- Added sampling tests before implementation (missing export failed). Final strict build, package-subpath type checks and 160/160 Node tests passed on Node 22.16.0 / TypeScript 5.8.3. An independent exact BigInt triangle-area oracle and exact integer bucket/extrema oracle passed 800 deterministic datasets; 200 random missing-run datasets agreed across row and column storage. Verified source-domain preservation, original pick indices, gaps, extreme binary64 values, both orientations, invalid inputs, and full Area ordering/axis validation before reduction.
- V8 coverage restricted to `dist/*.js`: 98.32% lines, 94.89% branches, 99.20% functions; sampling module 100% lines/functions and 97.14% branches. No mutation score.
- CPU-only `benchmarks/sampling.mjs`, one local run, 5 warmups and 20 measurements per algorithm, 1,000 vertices per single contiguous segment: 100k input points unsampled p50/p95 26.03/29.16 ms, min-max 7.99/8.66 ms, LTTB 10.31/10.91 ms; 1M points unsampled 183.36/270.02 ms, min-max 78.67/80.41 ms, LTTB 102.05/107.16 ms. For 1M input, coordinate buffers alone reduced from 16,000,000 to 16,000 bytes. These measurements exclude source preparation, rendering, browser layout and heap accounting. Min-max preserves bucket extrema, LTTB approximates shape; these are not equal-fidelity comparisons to unsampled data.
- Static syntax check reproduced an older duplicate `const xy` in the browser fixture. Renamed it and added a regression gate parsing inline ESM in both demo and browser fixture. Added large-data demo options and real-adapter smoke assertions for sampled geometry and original source hits. Local headless Chromium again timed out (exit 124, D-Bus/zygote diagnostics); no real-browser result is established. `npm pack --dry-run` succeeds; no runtime dependencies or release.
- Sampling currently uses the entire series, not the viewport, and picking covers retained vertices only; no incremental scene, ring buffer, or event coalescing yet.

# Local verification: 0.1.0-alpha.13

- Reproduced 160/160 baseline tests. Wrote the initial six culling acceptance tests before implementation; all six failed without the feature. Final strict build, package-subpath type checks and 169/169 Node tests pass on Node 22.16.0 / TypeScript 5.8.3. An independent full-geometry edge oracle matched the retained source indices across 240 deterministic trials with missing runs, duplicates, variable stroke/marker extent, both orientations and all four X scale kinds. Tests also cover crossing segments without visible samples, nonmonotone fallback, original Area validation, source picks, viewport-local sampling and guarded extreme projections.
- V8 coverage restricted to `dist/*.js`: 98.37% lines, 95.13% branches, 99.22% functions; culling module 100% in all three categories. Coverage is not a mutation score or evidence of pixel identity.
- CPU-only `benchmarks/culling.mjs`, one local run with one million columnar points and a viewport spanning 10,001 source positions, five warmups and 15 measurements per case. Full versus culled: unsampled vertices 1,000,000 versus 10,045, p50/p95 163.88/201.88 versus 79.73/87.38 ms; MinMax 1,000 vertices in both cases, 75.15/114.59 versus 76.67/93.55 ms; LTTB 1,000 vertices in both cases, 100.06/106.50 versus 77.96/81.59 ms. Sampling scopes differ, so these are not equal-fidelity comparisons. Full validation and extent scans remain; no guaranteed speedup. Input creation, actual rendering, browser layout and heap accounting are excluded.
- Added real-adapter smoke assertions for culled geometry parity, original point picking and a Canvas pixel. Static HTML module checks pass; local Chromium timed out (exit 124, EGL/zygote errors), so the new actual-browser assertions remain unverified. `npm pack --dry-run` passes; no runtime dependencies or release. Mutation and cross-browser verification remain outstanding.

# Local verification: 0.1.0-alpha.14

- Verified all 71 baseline source hashes against the cumulative commit-identified manifests; strict build, package-subpath type tests and 169/169 baseline tests passed. Wrote the initial six cache tests first; five passed as controls, and the warm scalar-access budget failed on alpha.13. Final `npm run check` passes 177/177 tests on Node 22.16.0 / TypeScript 5.8.3. Verified 450 seeded repeated row/column scene comparisons across scale kinds, named axes, orientations and visibility, cold/warm geometry and hits, signed zero, empty and missing columns, interior noninteger values, changed fixed domains, full-run Area validation, mutable shallow-frozen rows, and fallback above the 16,384-run cap.
- V8 coverage restricted to `dist/*.js`: 98.42% lines, 95.25% branches, 99.24% functions. Data module: 100% lines/functions and 98.41% branches. Coverage is not mutation testing. `npm pack --dry-run` passes; no runtime dependencies.
- CPU-only `benchmarks/columnar-cache.mjs` directly compared the compiled alpha.13 baseline and alpha.14 on the same one-million-row columnar input, 10,001-position moving viewport, five warmups, 20 timed warm builds, and five cold builds on fresh columns (column construction excluded). Equal vertex counts: 10,045 unsampled and 1,000 per sampled mode. Baseline/current warm p50/p95 milliseconds: unsampled 84.19/91.02 versus 1.15/1.45; min-max 81.35/90.36 versus 0.51/0.88; LTTB 77.42/83.76 versus 0.89/2.37. Cold p50: unsampled 79.27 versus 14.25; min-max 80.32 versus 13.16; LTTB 77.44 versus 12.72. One local run; JIT, allocation and GC influence measurements. No renderer, browser event, heap or FPS measurements. Repeated full-scene benchmark on 100k rows: columnar p50 11.35 ms, ordinary rows 26.76 ms; these compare different storage types, not complete browser throughput.
- No real browser or mutation run in this slice. No cached user callbacks, mutable rows, rendered geometry or hit indexes across updates. Excessive run counts fall back to scanning; nonmonotone runs and the full visible range may still require O(n) geometry. No release or npm publication.

# Local verification: 0.1.0-alpha.15

- Verified all 74 baseline blobs against the cumulative commit-identified manifests; 177/177 baseline tests passed. Wrote the initial seven acceptance tests before implementation: four failed on the baseline and three passed as controls. Final strict build, package-subpath type checks and 186/186 tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified native-series buffer and hit identity, 300 seeded mixed update comparisons against fresh scenes and independent fresh engine hit queries, named axes, draw/pick order, visibility, mutable options and rows, custom callbacks, composed bars, snapshot detachment, and failed/committed observer transitions.
- V8 coverage restricted to `dist/*.js`: 98.44% lines, 95.37% branches, 99.26% functions. Geometry-cache module: 100% in all three categories; scene: 100% lines/functions, 97.09% branches. Coverage is not mutation testing.
- CPU-only `benchmarks/geometry-cache.mjs` directly compared compiled alpha.14 and alpha.15 engines with a large unchanged columnar line and one changing row-backed scatter point, fixed X/Y axes, a recording no-op renderer, five warmup updates and 20 timed updates. Baseline/current p50/p95 milliseconds: 100k without picking 17.913/20.766 vs 0.030/0.152; 100k with picking 31.202/107.149 vs 4.092/7.719; 1M without picking 114.207/122.607 vs 0.022/0.027. Identical counts of vertices and hits per case. Initial construction, actual drawing, hit index queries, browser layout and heap accounting are excluded. Results are one local run and reflect JIT/GC/hardware variability; sub-millisecond results are not an end-to-end rendering speedup.
- No real browser or mutation run in this slice. Scene assembly and rendering still occur on every update; the hit index is invalidated and the flat list of hit references is rebuilt even when targets are reused. Composed bars and custom or mutable data are not geometry-cached. No release.

# Local verification: 0.1.0-alpha.16

- Reproduced 186/186 baseline tests. Added frame-updater tests before implementation (the new export was absent). Final strict build, package-subpath type checks and 196/196 tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified latest-complete-spec coalescing, sync flush, borrowed inputs, errors before/after model commit, delayed cancelled callbacks, observer scheduling, scheduler failures, explicit and chart-driven disposal, separate direct updates, and injectable/native scheduler selection.
- V8 coverage restricted to `dist/*.js`: 98.43% lines, 95.33% branches, 99.29% functions. Frame-updater module: 97.98% lines, 93.18% branches and 100% functions. No browser or mutation run in this slice. `npm pack --dry-run` passes; no runtime dependencies. This is opt-in frame batching, not incremental drawing or accumulated navigation deltas.

# Local verification: 0.1.0-alpha.17

- Reproduced the 196-test alpha.16 baseline; added index-cache acceptance tests before implementation (the new internal export was absent). Final strict build, package-subpath type checks and 204/204 tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified stable committed key identity, clipping-rectangle invalidation, data/visibility/hit-mode changes, failed render, ties in and across cached/uncached spans, bounded partition count, and 2,000 seeded queries compared with single-grid fresh scenes and the chart engine. V8 coverage restricted to `dist/*.js`: 98.46% lines, 95.42% branches, 99.31% functions; hit module 96.86% lines, 97.74% branches and 100% functions. No browser or mutation run in this slice. `npm pack --dry-run` passes; no runtime dependencies.
- `benchmarks/hit-cache.mjs` directly compared compiled alpha.16 and alpha.17 engines, using a recording no-op renderer, fixed axes, unchanged columnar lines, and one changing row-backed scatter point. Five warmup updates with queries, 20 timed updates with a first query each, and 5,000 warm queries after a 1,000-query warmup. One local run; milliseconds (baseline -> current): 10k+1 targets, first query p50 0.5884 -> 0.0260, update plus query p50 1.3003 -> 0.4671, warm-query p95 0.0087 -> 0.0071. 100k+1 targets: first query p50 8.0918 -> 0.0368, update plus query p50 13.7530 -> 4.2975, warm-query p95 0.0367 -> 0.0375, cold query 32.253 -> 33.177. Eight 10k lines plus one point: first query p50 5.6746 -> 0.0364, update plus query p50 7.8124 -> 1.6906, warm-query p95 0.0252 -> 0.0487. The overlapping-partition case illustrates the trade-off; JIT, allocation and GC influence measurements. No actual drawing, browser FPS or heap accounting. Scene assembly still copies the flat hit reference list and both renderers still draw the full scene. No release or npm publication.

# Local verification: 0.1.0-alpha.18

- Verified all 84 alpha.17 baseline blobs against the previous commit manifests and reproduced 204/204 tests. Wrote seven initial acceptance tests before implementation (five failed, two passed as controls). Final strict build, package-subpath type checks and 218/218 Node tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified actual retained identity and single-node creation/insertion/removal on a node-move DOM double; 200 seeded mixed updates matched a fresh SVG tree. Other regressions cover multi-rectangle block order, hidden-series padding, resizing, text/paint validation, mutable rows/formatters, radial updates, host commit failure recovery, owner cleanup, identical ordered Canvas drawing commands (including translucent marks), path budget, unavailable/changed constructors and failed native calls. No claims about browser layout or GPU execution from doubles.
- V8 coverage restricted to `dist/*.js`: 98.41% lines, 95.62% branches, 99.34% functions. Canvas 99.62% lines, 98.28% branches, 100% functions; SVG 98.57% lines, 97.93% branches, 100% functions. `npm pack --dry-run` passes; no runtime dependencies. Coverage is not mutation testing.
- Added native browser smoke assertions for unchanged SVG node identity, fresh SVG markup equality and reused-vs-fresh Path2D pixels with fractional DPR and alpha blending. Static HTML module parsing passed. Attempted Chromium headless execution (exit 124, D-Bus/zygote diagnostics, no dumped DOM); real browser smoke remains unverified. No browser timing, native heap accounting or mutation run in this slice. Both optimization options are opt-in. The Canvas still draws the complete frame; raster layers and dirty-region drawing are deferred. No release or npm publication.

# Local verification: 0.1.0-alpha.19

- Verified the 86 baseline blobs against the previous commit manifests; 218/218 baseline tests passed. Wrote seven acceptance tests before implementation; all seven failed because the new export was absent. Final strict build, package-subpath type checks and 227/227 Node tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified FIFO against an independent array oracle over 2,500 seeded operations, capacities 1/2/7/31/128, wrapping, oversized and empty batches, signed zero, subnormal and extreme finite values, missing fields, invalid discarded inputs, getter failures and reentrant mutation attempts. Old snapshots, committed charts and queued frame specs stay isolated from subsequent writes. All six native Cartesian series and both orientations match row-backed scene geometry and original hit sources. Tests include negative TypeScript usage of mutable buffers as SeriesData.
- V8 coverage restricted to `dist/*.js`: 98.47% lines, 95.76% branches, 99.37% functions; ring-buffer module 100% in all three categories. Coverage is not mutation testing. `npm pack --dry-run` passes; no runtime dependencies.
- CPU-only `benchmarks/ring-buffer.mjs`: 100 incoming rows per batch, fixed full windows, 1,000 ingestion warmups plus five warmups and 25 timed samples per case. One local run; milliseconds (p50/p95), columns are ingestion alone / ingestion with snapshot publication / existing immutable columnar append. 10k: 0.0145/0.0837 / 0.2633/0.5994 / 0.2957/0.5764; 100k: 0.0032/0.0049 / 1.2058/2.2612 / 2.6376/7.1289; 1M: 0.0027/0.0036 / 8.4300/20.2865 / 24.8476/32.7245. Timing of very short operations is noisy. Ingestion-only intentionally does less work than immutable publication; no end-to-end rendering comparison. The benchmark excludes initialization, data generation, chart updates, browser layout/drawing and heap accounting. Ring storage reserves 24 bytes per slot, plus publication and batch staging costs.
- No real browser or mutation run in this slice. Fresh snapshots still cost O(retained length); new chart domains and geometry must be computed. No zero-copy publication, incremental append/eviction geometry, automatic frame snapshot scheduling, release or npm publication.


# Local verification: 0.1.0-alpha.20

- Baseline alpha.19 `npm run check`: 227/227 tests passed. Initial five acceptance tests were written first; the retained-vertex projection count test failed on the baseline, and four correctness controls passed. Final strict build, package-subpath type checks and 235/235 tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified 600 seeded sequential FIFO scene comparisons, projection call counts, immutable previous buffers, direct provenance interval checks, oversized batches, reverse snapshots, multiple rings, gaps, orientation, logarithmic and UTC time axes, option changes, failed renders and unrepresentable new viewport projections. Full geometry is compared with standalone fresh builds.
- V8 coverage restricted to `dist/*.js`: 98.41% lines, 95.75% branches, 99.38% functions. Stream geometry: 100% lines/functions, 95.83% branches. Ring buffer: 98.05% lines, 98.68% branches, 100% functions (safe-integer epoch rollover is not exercised). `npm pack --dry-run` passes. No mutation or browser run in this slice.
- CPU-only `benchmarks/stream-geometry.mjs`: 100 appended rows per update, fixed axes, fresh equivalent ring snapshots for each comparison, five warmup and 15 measured updates, alternating execution order. Fresh standalone build vs incremental engine update with recording no-op renderer, p50/p95 milliseconds: 100k rows 13.015/19.529 vs 1.516/7.801; 1m rows 115.948/125.428 vs 12.421/17.114. Complete marks compared after every measured build; snapshot creation, actual drawing, hit testing and browser layout excluded. New-source summary scans and coordinate copies remain O(n); no guaranteed browser FPS or throughput. Runtime dependencies remain zero; no release.


# Local verification: 0.1.0-alpha.21

- Reproduced 235/235 baseline tests. Added six initial acceptance tests before implementation; all six failed because scheduleLazy was missing. Final strict build, package-subpath type checks and 244/244 tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified latest-wins mixed eager/lazy payloads, synchronous flush, cancelled/stale callbacks, producer failures, reentrant scheduling/flush, chart and updater destruction inside a factory, ring publication after multiple ingestions, direct owned circular copies for every start/length in a four-row window, missing values, signed zero, malformed windows and detached storage. Existing FIFO and streaming geometry regressions pass unchanged.
- V8 coverage restricted to `dist/*.js`: 98.43% lines, 95.71% branches, 99.39% functions. Data module: 100% lines/functions, 98.59% branches; frame updater: 98.45% lines, 91.23% branches, 100% functions. Ring buffer: 97.95% lines, 98.65% branches, 100% functions. Coverage is not mutation testing.
- CPU-only `benchmarks/snapshot.mjs` directly compared compiled alpha.20 and alpha.21 with 100 appended rows outside the timed interval, alternating order, five warmup and 15 measured fresh snapshot publications. One local run; milliseconds (p50/p95), previous -> current: 100k rows 0.532/1.709 -> 0.407/1.035; 1m rows 6.992/34.623 -> 5.444/48.796. The 1m p95 regressed in this run; allocation/GC variability is material. No guaranteed latency improvement. With eight batches per simulated frame on a 100k ring, eager vs lazy snapshot preparation plus scheduling (no-op update sink): p50/p95 2.907/3.187 -> 0.395/1.955 ms, 160 vs 20 publications over 20 frames. The benchmark excludes initialization, scene building, browser drawing and actual RAF timing. Fresh snapshots remain O(n), but avoid three temporary full-length arrays (24 bytes per retained row).
- No real browser or mutation run in this slice. No automatic ingestion, incremental axis summaries, changed geometry eligibility or partial-pixel redraw. Runtime dependencies remain zero; no release.

# Local verification: 0.1.0-alpha.22

- Reproduced 244/244 alpha.21 tests. Five acceptance tests were written first: the prepublished-summary scalar-read test failed (200,000 accessor calls for 100,000 rows), four correctness controls passed. Added further limit and eviction regressions. Final strict build, public type tests and 251/251 Node tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified 600 seeded operations against independent column summaries and row runs, wrap and non-aligned block boundaries, oversized writes and invalid batches, old snapshot isolation, signed-zero and fractional-value eviction, nonmonotone joins, both run-table limits, and scene parity. After publication the summary lookup reads zero scalar rows. V8 coverage restricted to dist/*.js: 98.48% lines, 95.82% branches, 99.41% functions; ring-summary 100% in all categories, data 100% lines/functions and 98.73% branches. Coverage is not mutation testing.
- CPU-only `benchmarks/ring-summary.mjs` directly compared separately compiled alpha.21 and alpha.22 with 100 incoming rows per update, a missing value every 1,001 rows, full retained windows, alternating execution order, ten warmup and twenty timed updates. Summaries compared after each publication. One local run; ingestion + publication + first summary lookup p50/p95 milliseconds, previous -> current: 100k 1.596/2.569 -> 0.544/1.123; 1m 15.983/22.561 -> 6.078/8.056. Publication alone p50: 100k 0.428 -> 0.518; 1m 4.966 -> 5.862. Single cold publication plus summary observations: 100k 8.604 -> 14.067; 1m 28.848 -> 58.274. Cold timings include JIT/allocation effects, not a statistically robust benchmark. The new cache shifts some work into publication and may regress snapshot-only consumers. No scene construction, browser drawing, heap accounting or FPS measurement in these timings.
- Full owned snapshot copying and validation remain O(n); the optimization is bounded metadata reuse, not a monotone O(1) extrema queue or incremental hit geometry. No browser or mutation run in this slice. No release or npm publication.

# Local verification: 0.1.0-alpha.23

- Verified all 99 baseline files against prior manifests and reproduced 251/251 tests. Wrote four initial acceptance tests before implementation; three failed on baseline and one passed as a correctness control. During implementation adjusted one hit reuse witness to stay within the existing per-block run limit and added an explicit fragmented fallback witness. Final strict build, public type tests and 260/260 Node tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified actual retained coordinate/mark and hit identities, projection-call reduction, gaps, singleton transitions, rebased local indices, retained point/geometry values, failed render and post-commit listener errors, named axes, reordered stream ties and nonrepresentable new projections. 800 seeded fixed-scale updates with fresh scene and hit-query comparisons, plus existing 600 mixed FIFO updates.
- V8 coverage restricted to dist/*.js: 98.51% lines, 95.75% branches, 99.42% functions; stream-geometry 100% lines/functions and 92.86% branches. Coverage is not mutation testing. npm pack --dry-run passes; no runtime dependencies.
- CPU-only `benchmarks/stream-runs.mjs` compares fresh buildScene and engine update using the same prepublished ring snapshots, one missing value per 1,001 rows, 100 appended rows per update, fixed axes, recording no-op renderer, alternating execution order, five warmup and fifteen measured updates per case. Complete mark and hit equality checked outside timing. One local run; p50/p95 milliseconds, full -> incremental: 100k without hits 14.296/19.949 -> 0.217/0.536; 1m without hits 118.783/162.788 -> 0.355/1.230; 10k with hits 3.903/9.757 -> 2.356/4.020; 100k with hits 41.904/61.984 -> 14.551/35.459. This deliberately measures the eligible gapped scenario; a single large uninterrupted run must still be copied. Hit rebasing costs O(n), GC variability is material. No end-to-end rendering or index-query speed claim.
- No real browser or mutation run in this slice. Snapshot copying and validation, changed-stream index construction, hit-reference assembly/rebasing and full Canvas raster redraw remain unoptimized by this slice. No release or npm publication.

# Local verification: 0.1.0-alpha.24

- Reconstructed the 100 tracked baseline files from the existing transfer manifests; every manifest blob hash was checked locally. Reproduced 260/260 tests. The new acceptance suite initially failed because the streaming grid carry operation did not exist. Final `npm run check` (strict build, public type tests and Node tests): 269/269 passed with Node 22.16.0 and TypeScript 5.8.3. Nine new tests cover actual unchanged bucket identity, immutable old indexes, singleton transitions at both boundaries, lazy seed across unqueried updates, dense overlap/ties, plot changes and clipping, huge-circle spill, high-churn rebuild, fragmentation beyond the run limit, and 160 seeded mixed two-stream update iterations with fresh-grid comparisons including render failures and reordered/hidden series. V8 coverage restricted to dist/*.js: 98.58% lines, 95.88% branches, 99.44% functions; hit.js 98.31% lines, 97.88% branches, 100% functions. npm pack --dry-run passes.
- CPU-only `benchmarks/stream-hit.mjs`: 100 appended rows per fixed-size ring update, fixed axes, continuous and gapped (one missing row per 1,001), 5 warmup and 30 measured iterations per case, alternating index construction order, 20 warm queries per iteration. Compare the alpha.23 ordinary independent grid path (same code with stream eligibility removed and fresh weak cache) and carried streaming grid on the exact same prebuilt scene, including the first query. Assert every query result equal. One local run; p50/p95 milliseconds, ordinary -> incremental: 10k continuous 0.7370/1.1093 -> 0.4548/0.7213; 10k gapped 0.7955/2.4157 -> 0.4840/0.9079; 100k continuous 11.5994/14.7386 -> 3.9337/5.5292; 100k gapped 11.9294/15.5812 -> 3.9476/4.2432. Warm query p95 100k continuous 0.0802 -> 0.0126; gapped 0.0692 -> 0.0132. These are local measurements, not guaranteed improvements; standalone full-grid construction can be faster on smaller ranges, and dense overlaps can require linear work. No snapshot creation, scene construction or drawing is included.
- No real browser, heap profiling or mutation testing in this slice. No release or npm publication.

# Local verification: 0.1.0-alpha.25

- Reconstructed the cumulative alpha.24 manifests, verified every blob and the exact Git tree `920e09b09cee9fba3710ca0c4aadf58ea0a10a75`; reproduced 269/269 baseline tests. Added initial compact-hit acceptance tests before implementation (two failed, two passed as controls). Final strict TypeScript build, package-subpath type checks and 276/276 tests pass on Node 22.16.0 / TypeScript 5.8.3. Verified zero per-point `ColumnarData.at` calls on eligible cached native-line builds/updates and at most one for a single-series hit query, stable frozen public array on demand, old-scene isolation, high-fragmentation transitions, mixed mappings, fallback when the eligible partition count exceeds the limit, internal range slicing and failed render. Existing seeded geometry and spatial-grid parity tests still pass. Two internal reference-identity assertions for per-vertex stream hit objects now test exact value equality; mark buffer identity and immutability tests remain.
- V8 coverage restricted to `dist/*.js`: 98.61% lines, 96.10% branches, 99.48% functions. `hit-storage`: 100% lines/functions, 98.63% branches. `npm pack --dry-run` passes; no runtime dependencies. Coverage is not mutation testing.
- Compared actual compiled alpha.24 and alpha.25 engines, identical no-op renderer, fixed axes, FIFO batches of 100 points, 10 warmup and 35 timed updates, 20 additional warm queries per update. Each scenario ran in its own Node process with `--expose-gc`. Model update and first query p50 milliseconds (baseline -> current): 10k continuous 1.5072 -> 0.1439 / 0.4602 -> 0.1316; 10k gapped 1.8816 -> 0.1046 / 0.5002 -> 0.1431; 100k continuous 13.2520 -> 0.2665 / 3.9801 -> 0.2121; 100k gapped 12.3298 -> 0.1973 / 4.0491 -> 0.3222. Combined update+first-query p50/p95: 10k continuous 1.9481/5.3738 -> 0.2801/0.6917; 10k gapped 2.4616/4.5947 -> 0.2577/0.6075; 100k continuous 17.0861/59.3095 -> 0.5502/1.7385; 100k gapped 16.7814/41.7710 -> 0.5463/2.3395. These exclude ingestion, snapshot publication, full public hit-array access, and real drawing. Each timed case checked final full-scene and hit-query parity. One local run; GC/JIT variability applies. Run `npm run benchmark:compact-hits -- 100000 gaps` in each compiled version (copy benchmark file into baseline tree).
- Process-wide retained JS heap after two explicit GCs, before public hit-array access: 100k continuous 31.94 -> 6.58 MiB; gapped 32.01 -> 6.69 MiB. ArrayBuffer bytes in those cases remained 6.11 MiB. This is a local process observation, not exact per-chart memory, peak RSS, native memory or a leak guarantee. Ordinary row-backed `benchmarks/hit.mjs` at 100k showed scene/index p50 53.71/4.31 -> 53.59/4.43 ms, query p95 0.0194 -> 0.0206 ms; no broad performance guarantee.
- No real browser or mutation run in this slice. Reading the public hit list still materializes every record; snapshot and changed run copies remain linear and highly fragmented inputs may use eager hit records. No release or npm publication.

# CI verification: alpha.26 and alpha.27

- Alpha.26: 281/281 tests and alpha.27: 286/286 tests on Node 22 and 24, strict TypeScript and Chromium smoke tests passed. Allocation acceptance tests run against alpha.26 failed 5/5 as intended; alpha.27 passes them. See GitHub Actions runs 47159016767, 47175127099, 47175346476 and 47175452073.
- Comparative native-column model benchmark (run 47175452073, Node 22, no-op renderer, alternating width forcing geometry rebuild, 7 measured updates at 100k or 3 at 1m). Update p50 ms alpha.25 / .26 / .27: Scatter 100k 32.615 / 18.883 / 10.921; Step Line 40.954 / 16.795 / 18.632; Bar 50.315 / 17.810 / 13.334; Bubble 33.330 / 15.621 / 14.547; Grouped (2x100k) 115.925 / 72.814 / 64.862; Stacked (2x100k) 178.879 / 116.560 / 110.489; Scatter 1m 668.751 / 159.920 / 102.102. First query p50 at 1m 106.857 / 76.846 / 81.582. Retained process JS heap MiB at 1m 329.06 / 54.88 / 55.67, ArrayBuffers 64.67 / 68.45 / 68.45. Full scene/query parity up to 100k; source/distance sanity at 1m. No real drawing or peak-memory guarantee. Step Line p50 regressed from alpha.26 in this run; no uniform speedup claim.

# CI verification: alpha.28

- Strict TypeScript, public type tests, 292/292 Node tests (Node 22 and 24), Chromium smoke test. Six new regressions cover exact membership and offset packing, capacity checks, clipping, spill, tie order, dense zero-distance pruning, 6,500 mixed geometries against independent brute force, partition/update/failure parity and 4,200 radial slices. The initial fixture's far-corner circle radius was corrected to intersect the asserted cell; the implementation was unchanged. Test run 47176547399; comparative benchmark run 47176682604 (both successful).
- Ordinary grid benchmark (Node 22, separate processes, no-op renderer, same data and query sequences). First query ms / warm p50 ms alpha.27 -> alpha.28: dense 10k 7.530 -> 5.049 / 0.1351 -> 0.0010; dense 100k 24.637 -> 11.006 / 1.8115 -> 0.0013; dense 1m 157.013 -> 52.576 / 17.9236 -> 0.0013; spread 100k 14.573 -> 11.459 / 0.0236 -> 0.0134; spread 1m 82.248 -> 56.331 / 0.0753 -> 0.0459; bars 100k 50.193 -> 24.527 / 0.5033 -> 0.2683. Dense nonzero-distance line 100k 26.157 -> 27.609 / 7.9922 -> 8.2697 (warm p95 11.6482 -> 8.4032); nonzero ties retain linear candidate cost. After GC at 1m spread, JS heap 49.99 -> 4.63 MiB, ArrayBuffers 53.42 -> 72.30 MiB, combined 103.41 -> 76.93 MiB. Dense 1m combined 97.97 -> 73.36 MiB. These process-wide retained observations are not peak usage or total RSS; warm timing at microsecond scale is noisy.
- Native-column benchmark (same runner and revision pair, alternating width, first query p50 ms): Scatter 100k 4.184 -> 4.241; Scatter 1m 76.180 -> 49.659; Bar 100k 12.861 -> 7.947; Bubble 100k 3.520 -> 4.110; Step Line 100k 4.585 -> 4.878; Grouped 2x100k 49.874 -> 25.183; Stacked 2x100k 49.914 -> 27.151. At 1m scatter, retained JS heap 55.68 -> 5.36 MiB and ArrayBuffers 68.45 -> 87.20 MiB (combined 124.13 -> 92.56 MiB). Full parity checked through 100k, source/distance sanity at 1m. No uniform speedup guarantee: some smaller first queries and dense nonzero queries regress; no claim about browser FPS, peak RSS, or streaming grid improvements.

# CI verification: alpha.29

- 298/298 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47178444863). Native buffer allocation instrumentation and detached extension/snapshot tests pass.
- Comparison run 47178566439, Node 22, same no-op renderer/alternating width, update p50 ms alpha.28 -> alpha.29: Step Line 100k 27.006 -> 17.348; 1m 253.087 -> 156.009; Scatter 1m 172.378 -> 161.291; Bubble 100k 19.911 -> 19.744. Step Line 1m retained JS heap + ArrayBuffers 105.09 -> 91.11 MiB. Scatter 100k, Grouped and Stacked p50 regressed in this run. Full scene/query parity up to 100k; source/distance sanity at 1m. No uniform speedup or peak-memory guarantee.

# CI verification: alpha.30

- 304/304 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47182404681). The initial projection-count fixture exceeded RingBuffer block run limits; corrected fixture tests the optimized path while a separate fragmented case tests fallback. Comparative run 47182478228 checked exact full geometry and an independent scalar query oracle through 1m rows, fixed axes, batches of 100, no-op renderer. Update p50 ms with hit testing alpha.29 -> alpha.30: 100k continuous 7.4504 -> 0.5802; gapped 7.3561 -> 0.5776; 1m continuous 71.8047 -> 5.4760; gapped 74.4981 -> 2.6528. First query p50 at 1m remained 47.8/48.282 ms (continuous/gapped), since the spatial grid still rebuilt. No real drawing or peak-memory guarantee.

# CI verification: alpha.31

- 310/310 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47183681548). Comparative run 47183789053 confirmed full geometry/query oracle parity for up to 1m Scatter points. First-query-after-update p50 ms alpha.30 -> alpha.31: 10k continuous 0.6412 -> 0.2756; 100k continuous 7.3760 -> 0.8088; 100k gapped 7.3421 -> 0.8789; 1m continuous 84.3836 -> 3.6744; 1m gapped 82.1420 -> 4.5406; 1m dense 68.2125 -> 3.4053. Initial query at 1m continuous regressed 101.7678 -> 129.8284 ms; some warm queries, model timings and retained memory also regressed. Measurements exclude actual drawing and are not peak RSS guarantees.

# CI verification: alpha.32

- 317/317 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47185711461). Three of seven new acceptance tests fail against alpha.31 as intended; all seven pass on alpha.32. Comparative run 47185862576 checked full geometry and scalar hit oracle through 1m rows, fixed axes, batches of 100, no-op renderer. Update p50 ms alpha.31 -> alpha.32: 100k before 11.0289 -> 1.5389, after 10.9058 -> 1.4429, middle 12.2558 -> 2.2038; 1m before 101.9215 -> 14.9535, after 107.9035 -> 14.3943, middle 129.5740 -> 21.0097; 1m gapped middle 123.3924 -> 1.0699. First query p50 in the last case 59.8634 -> 1.0997 ms. Fresh 100k Step Line with hits regressed 10.913 -> 11.384 ms in this run. Some snapshot timings and retained JS heap increased. No real drawing or peak-memory guarantee.

# CI verification: alpha.33

- 324/324 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47188345092). Five of seven new acceptance tests fail against alpha.32 as intended. Comparative run 47188517509 confirmed geometry and scalar query parity through 1m Bubble rows. Model-update p50 ms alpha.32 -> alpha.33: reuse 100k 1.0156 -> 0.0455, 1m 9.2738 -> 0.2195; resize 100k 14.8242 -> 12.9857, 1m 139.7831 -> 125.6458; new source 100k 16.1010 -> 15.1045, 1m 156.8475 -> 146.1429. Some query timings increased; new source validation and changed geometry remain linear. No real drawing or peak-memory guarantee.

# CI verification: alpha.34

- 332/332 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47193172108). Four of eight new acceptance tests fail against alpha.33 as intended. Comparative run 47193401278 confirmed full geometry/query oracle parity through 1m Area rows. Update p50 ms alpha.33 -> alpha.34 (hits enabled): 100k continuous 15.1243 -> 1.8834; 100k gapped 14.7824 -> 0.3550; 1m continuous 138.8893 -> 11.8048; 1m gapped 130.5413 -> 1.9135. First query p50 at 1m gapped 62.3814 -> 1.1069. Retained JS heap and some snapshot timings increased; no real drawing or peak-memory guarantee.

# CI verification: alpha.35

- 339/339 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47195600718). Four of seven new acceptance tests fail against alpha.34 as intended. Comparative run 47195670379 confirmed full Bubble geometry and scalar hit oracle through 1m rows. Update p50 ms alpha.34 -> alpha.35: 100k continuous 17.2463 -> 3.7485; 1m continuous 168.2292 -> 31.7375; 1m gapped 160.4664 -> 39.0255; 1m dense 163.6060 -> 28.0493; 1m gapped no hits 147.0038 -> 13.7419. First query p50 at 1m continuous 75.8175 -> 1.3640. Some retained buffer measurements increased substantially (gapped 88.16 -> 133.11 MiB, dense 91.63 -> 137.35 MiB); no leak conclusion from these synchronous GC samples. Diagnostic run 47196988570 with WeakRefs and task-boundary GC showed no growth in number of surviving old frames, but itself retained the previous scene in a local variable across checkpoints. A revised probe scopes frame locals to synchronous updates before measuring. No peak RSS or actual drawing guarantee.

# CI verification: alpha.36

- 343/343 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47197615849). Comparative run 47197739932 checked exact full geometry and scalar query parity through 1m Bubble rows. Model-update p50 ms alpha.35 -> alpha.36: 100k continuous 3.7048 -> 2.1116; 100k gapped 3.6956 -> 2.3391; 1m continuous 40.3224 -> 20.8097; 1m gapped 42.3133 -> 20.6819; 1m dense 27.3181 -> 17.3422. Some first/warm query timings regressed. A separate task-boundary GC probe (20 updates) found no surviving prior source, scene or coordinate buffer at each checkpoint in either version; gapped retained ArrayBuffers 84.41 -> 80.85 MiB, dense 87.76 -> 84.08 MiB. Both returned to 45.79 MiB after destruction (live ring and its published snapshot). RSS varied substantially; no leak conclusion or peak RSS guarantee from these observations. No real drawing included.

# CI verification: alpha.37

- 349/349 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47199049349). Two of six new acceptance tests fail against alpha.36 as intended. Comparative run 47199202387 confirmed exact full geometry and scalar hit oracle through 1m Bubble rows. Model-update p50 ms alpha.36 -> alpha.37: 100k continuous 2.4493 -> 1.3167, 100k gapped 2.6074 -> 1.3897; 1m continuous 19.8752 -> 12.2610, 1m gapped 15.7036 -> 6.5458, 1m automatic domain 18.1735 -> 13.8112. Size reads 1m continuous 1000200 -> 1800. Some snapshot and query timings increased; no universal end-to-end speedup, actual drawing or peak RSS claim.

# CI verification: alpha.38

- 355/355 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47201556569). Comparative run 47201652279 confirmed exact full geometry and scalar query parity through 1m Bubble rows. Full geometry rebuild p50 ms alpha.37 -> alpha.38: 1m dense 161.7419 -> 154.8429; sparse 9.3469 -> 8.2717; underflow 30.1306 -> 27.1258. Observed Uint32Array constructor allocation bytes during untimed rebuild: dense 3971692 -> 140632; sparse 141028 -> 396; underflow 4099396 -> 141028. These are index-related allocations, not all process memory or peak usage. Full positive-size coordinate allocation may still precede underflow trimming. Some hit-query timings increased; no actual drawing claim.

# CI verification: alpha.39

- 361/361 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47207559519). Comparative run 47207611718 checked all five streaming kinds and exact membership/query parity through 1m rows. First-query-after-update p50 ms alpha.38 -> alpha.39 at 1m with gaps: Line 1.5532 -> 1.2780; Step Line 1.1745 -> 1.2816; Area 1.3949 -> 0.8252; Scatter 4.2030 -> 3.4837; Bubble 2.1529 -> 2.0715. Dense coincident Line zero-distance first query 200.0651 -> 0.8862 ms, warm p50 144.3121 -> 0.0038. Retained JS heap + ArrayBuffers at 1m gapped Line 78.23 -> 73.11 MiB, Step Line 107.88 -> 103.55, Area 93.69 -> 88.61. Some cold builds, first/warm queries and small cases regressed. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.40

- 369/369 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47217195220). An initial read-count fixture accidentally counted oracle materialization; corrected without production changes. Comparative run 47217248855 confirmed exact scalar query parity through 1m rows. Dense nonzero streaming first-query p50 ms alpha.39 -> alpha.40: Line 121.9667 -> 1.4613, Scatter 412.7468 -> 4.4592, Bubble 386.3974 -> 5.6741. Warm Line 113.5105 -> 0.0034 ms; geometry reads 1000000 -> 1. Noncontiguous alternating Line retains a full scan (warm p50 122.4014 -> 123.3956 ms). Some cold builds and grouped/spread first queries regressed. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.41

- 377/377 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47219758154). Initial spill fixture was too narrow after clipping; widened without production changes. Five of eight acceptance tests failed against alpha.40 as intended (run 47219822820). Exact geometry/query parity through 1m overlay Bar rows. Model-update p50 ms alpha.40 -> alpha.41: 100k continuous 16.1383 -> 1.8158; 1m continuous 152.3160 -> 17.8815; 1m gapped 141.0889 -> 17.2822; 1m dense 145.9562 -> 5.2754. First query p50 at 1m gapped 144.7799 -> 2.3422. Initial query at 1m continuous regressed 158.9034 -> 185.4434 ms; some warm and snapshot timings also regressed. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.42

- 384/384 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47222307377). Initial fixture used different widths in the same stack; corrected without production changes. Four of seven new acceptance tests failed against alpha.41 as intended. Comparative run 47222362003 confirmed exact full geometry and scalar query parity through two series of 1m rows each. Model-update p50 ms alpha.41 -> alpha.42 at 1m per series: reuse 1272.3868 -> 0.6690, resize 1274.7900 -> 268.4094, replace 1226.5783 -> 167.2693, FIFO 1294.8595 -> 25.8393. FIFO first query 381.6835 -> 4.5060 ms. Retained ArrayBuffer readings fell on reuse/resize/replace, but rose from 212.27 to 250.26 MiB on FIFO; needs separate lifetime investigation, not proof of a leak. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.43

- 391/391 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47223392281). Comparative run 47223448409 confirmed exact geometry, independent legacy Kahan endpoint and scalar query parity through three series of 1m rows each. Resize model-update p50 ms alpha.42 -> alpha.43: aligned 3250.6442 -> 1294.5470; disjoint 3354.2049 -> 1910.6011; mixed 2443.6172 -> 1421.2154. Prepared segment bytes 71257752 -> 47505168 (one-third reduction); aligned retained ArrayBuffers 254.64 -> 243.31 MiB. Some first hit-query timings increased. Actual drawing and peak RSS not measured.

# CI verification: alpha.44

- 399/399 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47224657988). Six of eight new acceptance tests failed against alpha.43 as intended. Comparative run 47224834798 confirmed exact geometry, independent Kahan endpoints and scalar query parity through three series of 1m rows each. Model-update p50 ms alpha.43 -> alpha.44: reuse 1527.0342 -> 0.2981; resize 1492.8679 -> 554.9780; replace 1671.0161 -> 1007.5933. Unchanged first-query p50 525.9325 -> 1.2843 ms. Unchanged composition append calls 2969073 -> 0; retained ArrayBuffers 243.40 -> 281.28 MiB in hit-enabled reuse. Endpoint caching deliberately retains extra memory. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.45

- 408/408 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47225714258). Comparative run 47225852054 confirmed geometry and independent uniqueness/count parity through 1m rows. Grouped preparation p50 ms alpha.44 -> alpha.45 at 1m: ascending 7.4256 -> 0.2277, descending 6.2598 -> 0.2322, fragmented 9.3873 -> 0.0737. Monotone uniqueness reads 1000000 -> 101 per 100-row FIFO update; fragmented count Y reads 1000000 -> 200. Unordered input retains full validation. Stacked accumulation and projection still dominate; some stacked and unordered timings regressed. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.46

- 416/416 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47227615154). Seven of eight new acceptance tests failed against alpha.45 as intended. Comparative run 47227743071 confirmed exact geometry, independent Kahan endpoints and scalar query parity through 1m rows per prefix member. At 1m: small-tail model-update p50 857.2539 -> 0.8811 ms and additions 1979481 -> 295; full-size tail 1278.3977 -> 883.9557 ms; unordered prefix 868.6925 -> 496.0068 ms; truncate 773.3652 -> 0.2841 ms and additions 1979382 -> 0. First-member replacement regressed 1278.2852 -> 1325.0233 ms. Numeric buffer retention was unchanged in these cases. No drawing or peak RSS measurement.

# CI verification: alpha.47

- 423/423 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47228722664). Comparative run 47228822529 confirmed independent Kahan and geometry parity through three series of 1m rows each. Repeated preparation p50 ms alpha.46 -> alpha.47: aligned 1068.4997 -> 84.8839, shared 1118.6751 -> 86.2444; numeric Map gets and scalar X reads 2969073 -> 0. Shifted 1039.5162 -> 1092.9299, disjoint 1695.5080 -> 1861.6770, late mismatch 1198.9051 -> 1314.3825 regressed. Actual raster drawing and peak RSS not measured.

# Grouped memory diagnostic

Run 47229991209 completed on Node 22/24; geometry and independent hit parity passed. At 1m rows each, alpha.47 frame-20 ArrayBuffers: regular query 197.20 MiB; lazy 250.29; never/off 121.46. Only one old indexed source/geometry survived lazy checkpoints, no historical scene chain. Some destroyed chart objects delayed static-grid reclamation until released. All inputs released returned to 0.02 MiB. See grouped-memory.md for measurement limitations and alpha.48 changes.

# CI verification: alpha.48

- 431/431 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47232648777). Comparative run 47232787191 confirmed exact geometry and scalar query parity through 1m rows per series. Grouped 1m lazy frame-20 ArrayBuffers 250.29 -> 197.19 MiB; no historical moving source or obsolete rectangle survived. Regular query 197.20 MiB unchanged; never/off 121.46 MiB unchanged. At 100k lazy 22.17 -> 16.86 MiB. First-query p50 at 1m gapped Scatter 3.7314 -> 3.7449, Bubble 1.0919 -> 3.0693, Bar 1.9213 -> 2.3859 ms. Some destruction checkpoints still varied with GC, though cache ownership is explicitly released. All-input release returned ArrayBuffers to baseline. Actual drawing and peak RSS not measured.

# CI verification: alpha.49

- 438/438 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke passed (run 47235718742). The first randomized fixture exceeded the bounded block-run limit; corrected fixture and added explicit fallback transition test. Seven of seven new acceptance tests failed against alpha.48 as intended. Comparative run 47235768692 confirmed exact geometry and scalar query parity through 1m rows. Lazy continuous frame-20 ArrayBuffers alpha.48 -> alpha.49: Line 103.01 -> 64.87 MiB; Step Line 164.05 -> 95.39; Area 118.27 -> 80.13. No obsolete contour buffers or historical sources survived alpha.49 measured lazy checkpoints. Regular-query retained ArrayBuffers unchanged. First-query p50 on 1m gapped Line 0.9762 -> 1.6928 ms, Step 1.0219 -> 2.4291, Area 0.8252 -> 3.3706. Directory scanning has measurable cost. Actual raster drawing and peak RSS not measured.

# CI verification: alpha.50

- 446/446 tests on Node 22/24, strict TypeScript/public types and Chromium smoke passed (run 47236469216). Comparative run 47236774427: independent legacy Kahan, geometry and scalar query parity through 1m rows per member; five of eight new acceptance tests failed against alpha.49. At 1m, preparation p50 ms alpha.49 -> alpha.50 continuous 50.6304 -> 9.4509, gaps 80.1375 -> 12.5346, fragmented 55.7151 -> 4.2554. Continuous additions 3000000 -> 300; model-update p50 394.6558 -> 329.4318; first query 221.538 -> 217.9762. Asynchronous fallback at 100k update 60.3087 -> 61.9904. Retained numeric memory unchanged in these runs; actual raster drawing and peak RSS not measured.

# Pending integrated verification: alpha.51–53

The alpha.51 streaming lineage change, alpha.52 ordered nonaligned preparation and alpha.53 expiry directory are staged as separate commits; no successful full CI result has been observed yet. The workflow is active but no push/PR check runs have been returned for these candidates. A draft validation PR is open (#1). Master remains the verified alpha.50. Do not report the candidate test count as passed before actual integrated verification.

An isolated Node 22.16 / TypeScript 5.8.3 run copied seven implementation modules (ordered-stack, hit-directory, stack-totals, data, composed-summary, ring-buffer, ring-summary) byte-for-byte; Git blob hashes matched the candidate. Only type-only SeriesSpec/DataPoint/Bounds declarations were minimized. Strict compilation and six independent tests passed, including 1,983,213 cumulative endpoint comparisons, 2,314,259 coordinate/ordinal comparisons in the randomized case and 1,000 randomized directory updates. This is not compilation or testing of the whole engine. Separate local warm kernel timings (three samples, three 1m-row members) for generic -> ordered: shifted 930.705 -> 183.551 ms, disjoint 1514.694 -> 34.936, mixed direction 813.515 -> 118.727. Exact output buffers matched. The directory uses 2048 bytes for 16,384 cells; one-expired-cell microbenchmark over 1000 scans: 53.270 -> 3.980 ms; all-expired: 144.708 -> 165.801 ms. Measurements exclude rendering, full preparation/layout/validation and full grid transition costs.

Add a dependency-free curated mutation runner and independent algorithm oracle tests. Run `npm run test:mutation` after installing the pinned TypeScript dev dependency. Selected mutants exercise Kahan compensation and overflow, zero lane, shared category mapping, disjoint boundary, signed zero, directory minimum/skip/refresh, ring epoch, FIFO tail alignment and extents, and stack composition lineage. Invalid compilation or infrastructure failure is reported separately from killed mutants; a passing baseline is mandatory. This does not substitute for broad mutation coverage.

## Local curated mutation checks and browser harness

Nine targeted mutations of the exact copied implementation modules were compiled and exercised locally with independent test cases: Kahan correction, overflow rejection, zero sign lane, shared category threshold, touching interval equality, independent signed zero, directory minimum, directory skip and directory refresh. All nine were killed; no invalid or surviving mutants in this subset. The repository's full curated runner additionally covers epoch, FIFO and composition lineage; that complete integration run is separate. This local result is not a whole-library mutation score.

The first alpha.51 integrated run (47241279947, also 47241469334) failed one fixture assertion requiring an untouched nonempty bucket. The narrow X domain occupied too few cells; widen test input X across the domain, preserving the projection-count assertion, ordinal base assertion, independent packed memberships and scene/query parity. Production code unchanged by that fixture correction. Corrected candidates keep one logical commit per feature.

The new Chromium load probe exercises actual Canvas draw/readback and SVG DOM/layout flush, compares complete numeric geometry against a fresh standalone build and final pixels/markup against uncached fresh rendering, checks query provenance and exclusive target reacquisition, and reports snapshot/update/query p50/p95. The quick and full matrices are explicit commands; Extended quality is opt-in. Actual execution results must be recorded before claiming browser-load acceptance. No hard timing threshold or cross-device FPS guarantee.

For browser loads above 300,000 total hit-enabled source rows, compare actual final output and fresh query results before disabling hit testing for the public numeric snapshot. This avoids conflating the intentional eager getScene hit materialization cost with the load probe. Geometry verification mode is explicit; model-only runs omit renderer-output parity.

# Integrated alpha.51–53 gate

Corrected alpha.51 b328a8fd9a13fbc45bb791966919c0eac23b95f7 passed Node 22/24 and Chromium smoke (47243148977); alpha.53 with independent oracle and browser/mutation harness commit 637693ca66f9ff0f5c58cae2a7cdafb59ff09a7b passed 473/473 tests, strict TypeScript/public types and Chromium smoke (47243694211, master 47243946133). All three optimization commits and the quality harnesses were fast-forwarded into master. The prior pending integrated status is superseded. The extended mutation/load and comparative benchmark runs are separate and must be checked before their results are claimed.

# Alpha.54 control-review correction

Mixed row/column append previously read a caller accessor more than once (validation versus encoding), unlike RingBuffer.encode. This could encode a value other than the one validated, including accidental NaN/missing normalization. Read each retained record once, validate those scalar values, and reject non-object retained records. Keep row-only deferred validation and discarded-prefix semantics. Added two regression tests across both mixed directions, signed zero, null/missing size, invalid values and discarded accessors. No public type changes.

# Integrated alpha.51–53 comparison and extended browser run

- Comparative CI 47243877308 passed exact geometry, independent Kahan and hit oracles. At three 1m-row members: alpha.50 -> alpha.53 model-update p50 continuous 415.8264 -> 55.3094 ms, gaps 411.9814 -> 73.7986; first query continuous 255.6961 -> 5.5909, fragmented 129.3788 -> 3.5330. Projections continuous 9000010 -> 910; fragmented projection still full (4500010), update 234.1569 -> 263.2477 ms. Ordered stack preparation p50 alpha.51 -> alpha.53 shifted 720.2065 -> 141.3302, disjoint 1460.0892 -> 45.9256, sparse fallback 18.3196 -> 15.6743. Directory microbenchmark 1000 scans at 16384 buckets: one expired bucket 90.843 -> 4.214 ms, all expired 162.096 -> 163.471. Timings are process/workload-specific, not universal.
- Full browser workload 47244987240: all seven browser shards succeeded (28 cases). Actual Canvas/SVG output parity, numerical geometry, fresh hit/provenance and target ownership checks passed. Model-only cases do not claim rendering parity. Large hit-enabled geometry snapshot uses the documented hit-disabled check after output/query parity. Three million stacked Canvas rectangles still cost 1773.8 ms p50 update/readback on that runner; optimization of model work does not eliminate rasterization cost. The combined workflow was not fully successful: two mutation shards received runner shutdown signals. Retry 47245515043 targets the remaining mutants; do not count canceled jobs as kills.

# Integrated alpha.55–56 verification

Alpha.55 master Check 47246780642 passed 480/480 tests on Node 22/24, strict TypeScript/public types and Chromium smoke. Comparative Check 47246648731 exercised three one-million-row fragmented stacked members with exact geometry and independent endpoint/query oracles. Alpha.54 -> alpha.55 model-update p50: hits 316.5471 -> 24.1599 ms; no hits 293.7666 -> 13.9663 ms; projections 4500010 -> 460; retained hit-enabled ArrayBuffers 260.02 -> 254.70 MiB. First-query p50 with hits 5.4276 -> 6.0650 ms. Bounded-gaps update p50 76.7441 -> 85.2813 ms and shared continuous no-hits 32.6922 -> 56.2795 ms in three-sample controls; do not generalize the fragmented improvement to those workloads. Rendering and peak RSS are not measured by this benchmark.

Alpha.56 66071d3203974a46c1894bcd5f92f32b8aaa2d1e passed 485/485 tests on Node 22/24, strict TypeScript/public types and Chromium smoke (47255597187). The initial candidate run 47255336953 failed a transition fixture: RingSummaryCache limits each physical block to 32 runs, not only the global run limit. The corrected test starts continuous, appends a fragmented block and then leaves 32 overlapping source rows when returning to bounded runs. The production implementation was unchanged by the fixture correction.

Comparative scatter run 47255756784: one million source rows, 100 appended per frame, five measured samples after three warmups; separate baseline/candidate processes on the same runner per case. Exact fresh geometry in all cases and independent scalar query oracle in hit-enabled cases.
- Fragmented hits: alpha.55 -> alpha.56 update p50 52.8281 -> 3.9727 ms, p95 57.2074 -> 6.2030; first-query p50 1.3240 -> 1.4302 ms; initial query 72.8801 -> 69.1663 ms; retained ArrayBuffers 64.73 -> 62.96 MiB. Snapshot p50 13.1344 -> 17.7623 ms.
- Fragmented no hits: update p50 70.2254 -> 1.4358 ms, p95 74.7224 -> 4.2155; ArrayBuffers unchanged at 53.42 MiB.
- Continuous hits control: update p50 9.0076 -> 8.1787 ms, p95 9.0721 -> 9.6484; first-query p50 4.3103 -> 4.6439 ms; ArrayBuffers unchanged at 79.85 MiB.
These are model-update timings, not end-to-end rendering or cross-device performance guarantees; the small sample count and separate runs limit conclusions about minor changes.

Remaining mutation retry 47245515043: ordered-touch and ordered-zero succeeded; ordered-shared and stack-exact-lineage repeatedly received runner shutdown signals after passing their baselines. Their outcomes remain unverified; 12 of 14 targeted mutants are confirmed from earlier runs, not a whole-library mutation percentage.

# Integrated alpha.57 verification

Overlay and grouped fragmented FIFO optimization 59fbd47c245db3768a6ab2da583d50cec769b7ed passed 491/491 tests on Node 22/24, strict TypeScript/public types and Chromium smoke (47261332079). The test-only commit 2263abe97b47226e692cefa692e395b3fd78e4f1 passed 493/493 with the same gates (47261682224). Both are integrated into master.

Comparative benchmark 47261398667: one million rows per member, one overlay or two grouped members, 100 appended rows per member per frame; five measured samples after three warmups. All cases passed exact fresh geometry and hit-enabled cases passed independent scalar query parity. Projection counts were measured in a separate frame.
- Fragmented overlay hits: alpha.56 -> alpha.57 update p50 85.2740 -> 9.4197 ms, p95 90.8838 -> 11.9069; projections 1000011 -> 111; first query p50 1.7945 -> 1.2573 ms; retained ArrayBuffers 79.06 -> 77.29 MiB.
- Fragmented overlay no hits: update p50 46.5974 -> 2.3451 ms, p95 50.5753 -> 5.8010; retained ArrayBuffers unchanged at 61.05 MiB.
- Fragmented grouped hits: update p50 120.6001 -> 7.3421 ms, p95 128.2615 -> 17.0204; projections 2000012 -> 212; first query p50 1.9206 -> 1.9363 ms; ArrayBuffers 164.13 -> 160.58 MiB.
- Fragmented grouped no hits: update p50 146.9590 -> 11.9103 ms, p95 150.0565 -> 16.1311; ArrayBuffers unchanged at 122.09 MiB.
- Continuous grouped hits initial control: update p50 10.9985 -> 41.0760 ms, p95 37.5856 -> 53.2044; projections 412 and ArrayBuffers 229.05 MiB unchanged. This outlier triggered a separate repeated control.

Repeated control 47261567580: three independent same-runner baseline/candidate pairs per hit mode, 15 measured samples after eight warmups, one pair reverses execution order. Hit-enabled paired p50 (baseline -> candidate): 16.2853 -> 15.1027, 15.4665 -> 15.9632, 10.5970 -> 14.6208 ms. No-hits: 8.8348 -> 13.5428, 14.2681 -> 14.6191, 8.6213 -> 8.4043 ms. All six pairs retained identical projection counts (412) and numeric memory per mode, and passed fresh geometry/query oracles. Median paired update ratio approximately 1.03 in each mode; the initial 3.73x slowdown was not reproduced. Material variance in individual pairs/p95 remains; minor performance regressions are not ruled out. No rasterization or peak RSS measurement.

Curated mutation witnesses 47261705408 on alpha.57: both previously interrupted mutants, ordered-shared and stack-exact-lineage, passed unmutated baselines and were killed by named deterministic failing assertions. The broad algorithm-oracle/stack integration suites remain in the full check. This completes the historical 14-mutant verification set across the tested revisions; the other 12 have not been rerun on alpha.57 in this pass. It is not a whole-library mutation coverage percentage.

# Integrated alpha.58–59 renderer verification

Alpha.58 d76cadbbd5fef256a6d9f2e7c262b4cfcd7d1fcb passed 496/496 tests on Node 22/24, strict TypeScript/public types and Chromium smoke (47263014439). Alpha.59 f4644791faa0ca0b046884e157c7bb47f3271750 and browser-probe commit d220dfba2d51e83664b8ea03c2f1ab47d31d4ba3 passed 498/498 with the same gates (47263266260, 47263431548). Control correction 5a5067995b7b9b812a30a8ef64d0612e502ac2dc additionally bounds the logical coordinate range and backing transform before Canvas rectangle culling. Its extreme-coordinate and scale fallback regression and browser raster parity checks passed: 499/499 tests on Node 22/24, strict TypeScript/public types and Chromium smoke (47326572425).

Native browser comparison 47263471450 (alpha.57 vs alpha.59 before the extreme-scale guard correction): six successful cases, same-runner separate Chromium profiles per pair. Timings are p50/p95 update plus actual Canvas readback or SVG layout flush; no hit testing and no compositor/presentation FPS measurement. SVG 10,000 rows per member, one overlay or three grouped/stacked members, 12 measured frames. Canvas 100,000 rows per member, one overlay or three grouped members, 10 measured frames. All six passed fresh numeric geometry and fresh markup/pixel parity and ownership release.
- SVG overlay p50 75.7 -> 3.0 ms, p95 123.6 -> 3.7; added/removed nodes per measured probe each 9990 -> 100.
- SVG grouped p50 194.8 -> 7.5 ms, p95 257.9 -> 19.4; added/removed nodes each 29970 -> 300.
- SVG stacked p50 227.7 -> 9.3 ms, p95 297.7 -> 30.0; added/removed nodes each 29970 -> 300.
- Canvas narrow viewport overlay p50 7.9 -> 3.3 ms, p95 9.6 -> 3.8; fillRect calls (including background) 99901 -> 1011.
- Canvas narrow viewport grouped p50 26.5 -> 11.7 ms, p95 126.6 -> 13.4; fillRect calls 299701 -> 3031.
- Canvas full-domain overlay p50 55.2 -> 69.5 ms, p95 56.0 -> 76.0; fillRect calls unchanged at 99901. This initial regression triggered a repeated control.

Repeated Canvas control 47326659161 uses the final extreme-scale guard correction, three independent same-runner pairs per workload, 25 measured updates after six warmups, alternating execution order in pair two. Full-domain p50 pairs (baseline -> candidate): 43.7 -> 43.6, 56.1 -> 56.7, 55.3 -> 55.2 ms; p95 45.0 -> 60.4, 72.8 -> 66.5, 55.9 -> 60.8. Narrow viewport p50: 5.0 -> 2.2, 8.1 -> 2.8, 8.6 -> 3.2 ms; p95 12.1 -> 4.1, 11.7 -> 5.7, 15.3 -> 4.3. All six pairs passed output and geometry parity; operation counts were unchanged from the initial comparison. The initial full-domain median regression was not reproduced, though tail-latency variance persists. These results establish workload-specific improvements, not a general FPS guarantee. Peak browser memory and cross-browser timings were not measured.

The SVG and Canvas optimization commits, renderer probes and guard correction are integrated into master; temporary benchmark workflow modifications remain on verification branches only.

# Integrated alpha.60 Canvas whole-path clipping

Initial candidate 7db8342de8aec1905cb983bb9dfa0de6a21d956a attempted to remove separated individual disk subpaths from a compound fill. Unit tests passed but Chromium smoke 47328321154 failed pixel equivalence. Diagnostic run 47329077117 isolated the difference at DPR 0.75: 44 differing RGBA bytes for dots, 19 for circles (maximum absolute channel difference 2); isolated polylines and polygons were identical. The partially visible compound-disk optimization was rejected, not accepted with a tolerance.

Corrected alpha.60 culls only complete bounded marks lying entirely in the same separated half-plane. Retains full paths for partially visible disks and contours. Final candidate a2c6feecb4c85a7e80543e30fc30c0522293e8a3 uses endpoint probes to reject culling early, followed by checks of every interior extent before omitting a mark. It passed 505/505 tests on both Node 22 and 24, strict TypeScript/public types, and Chromium smoke (47330127950). Native parity includes fractional backing scales and both orientations, extreme bounds, overlap and crossing paths. Path2D caches are keyed by identity, constructor and clip, including a sentinel for fully invisible paths.

Final independent browser comparison 47330175170: 100,000 source rows, 100 appended per frame, 10 measured updates after four warmups, fixed narrow viewport (1% of the data span) except the full-domain control. Actual Canvas update and readback flush. All eight workloads passed fresh geometry/output parity, ownership release and equal SHA-256 of every final RGBA byte between alpha.59 and alpha.60. Each pair uses a separate Chromium profile on the same runner. Hit testing disabled during timed measurements.
- Line immediate, narrow viewport: p50 3.6 -> 2.2 ms, p95 4.6 -> 3.0; lineTo 99811 -> 2010 (including axes).
- Step Line immediate, narrow viewport: p50 6.6 -> 4.4 ms, p95 8.4 -> 6.5; lineTo 299409 -> 6006.
- Area immediate, narrow viewport: p50 5.9 -> 4.1 ms, p95 8.9 -> 6.1; lineTo 199812 -> 4012.
- Scatter immediate, narrow viewport: p50 51.2 -> 54.2 ms, p95 51.7 -> 71.2; arc calls unchanged at 99900.
- Bubble immediate, narrow viewport: p50 63.6 -> 67.9 ms, p95 65.0 -> 80.8; arc calls unchanged at 99900.
- Scatter Path2D, narrow viewport: p50 66.5 -> 60.9 ms, p95 72.0 -> 71.7; path arc calls unchanged at 99900.
- Bubble Path2D, narrow viewport: p50 81.9 -> 81.4 ms, p95 118.3 -> 100.3; path arc calls unchanged at 99900.
- Scatter immediate full-domain control: p50 142.6 -> 144.6 ms, p95 147.0 -> 149.4; arc calls unchanged at 99900.
The earlier corrected version without endpoint rejection also passed all eight RGBA comparisons (47329761205), with larger observed immediate-mode narrow-viewport regressions. Independent runner differences preclude attributing the entire improvement to endpoint probes. No general acceleration for partially visible dense disk fills is claimed; measured immediate-mode regressions remain approximately 6–7% in this small-sample workload. Peak native memory, additional browsers and compositor FPS were not measured. SVG path serialization remains unchanged in this slice.

# Integrated alpha.61 canonical SVG FIFO path blocks

Final candidate 2b3c90b69e7c0292d19cc1a5ac6c2e3fa457483f passed 511/511 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke (47335821700). Native FIFO overlap proofs carry only detached predecessor tokens and exact command spans. Tests compare canonical text with an independent original serializer, cover all contour and disk kinds, both orientations, area closure, missing rows, growth, singleton transitions, projection/source replacement, numeric edge cases and 1,800 successive one-command shifts. A separate budget test checks candidate-local admission and rejection: at most 1,000,000 coordinate scalars and 16,000,000 retained core command-text code units; marks below 512 coordinate scalars are ineligible. Cache text size is a logical bound, not a measurement of JS/native heap or peak RSS. No geometry buffers or predecessor caches are retained by a transition.

Final comparative run 47335860518: six real Chromium SVG workloads, 20,000 rows, batch 100, ten measured updates following four warmups, identical fixed domains, hit testing disabled. Every pair passed independent baseline/candidate SHA-256 equality of full UTF-8 markup, fresh markup and geometry parity and ownership release. Update+layout flush p50/p95 milliseconds (alpha.60 -> alpha.61):
- Retained Line: 7.0 -> 2.8 / 7.9 -> 3.9.
- Retained Step Line: 17.7 -> 11.1 / 26.2 -> 11.8.
- Retained Area: 15.6 -> 7.1 / 18.2 -> 7.8.
- Retained Scatter: 27.2 -> 19.6 / 29.0 -> 23.5.
- Retained Bubble: 29.6 -> 22.7 / 31.1 -> 28.1.
- Nonretained Bubble: 39.6 -> 46.1 / 42.7 -> 59.1. Initial render 119.2 -> 73.4 ms in this pair; this is not a stable latency conclusion.

Initial candidate comparison 47335467893 also passed all markup and geometry checks, but observed a nonretained Bubble median increase from 32.6 to 39.0 ms. Final candidate restored specialized full-serialization loops. Repeated nonretained control 47336092920: three independent same-runner pairs, 25 measured updates, second pair reversed execution order. p50 pairs 30.6 -> 30.8, 36.9 -> 34.1, 36.4 -> 39.7 ms; p95 39.9 -> 43.0, 45.2 -> 45.5, 40.8 -> 54.8. All exact markup hashes matched. The initial large median regression was not consistently reproduced; the median paired ratio is approximately 1.007, but tail latency and individual measurements remain variable. Do not claim a universal nonretained speedup.

Isolated serialization kernel in the final comparative run: 100,000 commands, batch 100, 12 measured samples after four warmups, alternating execution order, exact canonical text equality in every frame. Full -> incremental median time (ms): polyline 32.687 -> 1.245; polygon 48.143 -> 1.729; dots 136.511 -> 9.863; circles 186.734 -> 12.476. Each case regenerates only 160–416 commands and keeps 391 bounded chunks at the final frame. Retained core text ranges (code units): contour 2,959,208–2,960,847, dots 12,190,274–12,202,760, circles 18,843,577–18,845,281. The synthetic circles kernel exceeds the real renderer's 16,000,000-code-unit admission budget and is an algorithm-only benchmark, not an achievable production-cache speed claim for that particular mark. The native SVG renderer still assembles and parses complete d attributes and replaces changed path nodes. No compositor FPS, cross-browser timing or actual peak browser memory was measured. Canvas dense Scatter/Bubble clipping performance remains a separate follow-up; this slice changes SVG serialization and internal proof metadata only.

Alpha.61 implementation, tests and reproducible benchmark scripts are integrated into master; temporary verification workflows stay on their respective branches.

# Integrated alpha.62 Canvas disk paths and renderer retention

Final implementation 828d58b74148ade0dbceed4005d66da716f8ed72 passed 519/519 tests on both Node 22 and 24, strict TypeScript/public types and Chromium smoke (47339753840). The earlier candidate admission test used the invalid sampling algorithm spelling minmax; the fixture was corrected to min-max and all gates passed. Native FIFO disk blocks concatenate every original independent disk in source order using Path2D.addPath, with one compound fill. Only proven native ring transitions can prime the 512-disk chunk cache; extreme extents or unavailable addPath fall back. The candidate full assembled path is transient; old chunks are immutable, and no predecessor cache is retained. Nonreusable marks still draw through the selected Path2D mode but their paths are not retained; SVG text blocks are admitted only for native ring geometry eligible for FIFO extension. The input-complexity budgets remain in force. These are structural retention guarantees, not estimates of native allocation.

Final independent browser comparison 47339837289 (alpha.61 -> alpha.62): 100,000 rows, batch 100, 12 measured updates after four warmups, single mark per series, hit testing disabled for the timed comparison, fixed full or narrow (1% span) viewport. All eight speed cases and five separately sampled memory cases passed fresh geometry/output parity, ownership release and equal full-frame output hashes between baseline and candidate. p50/p95 update+Canvas readback milliseconds:
- Cached Scatter, narrow viewport: 75.4 -> 62.6 / 96.8 -> 70.3.
- Cached Bubble, narrow viewport: 53.7 -> 44.0 / 55.4 -> 55.3.
- Cached Scatter, full domain: 197.3 -> 185.0 / 200.3 -> 197.4.
- Cached Bubble, full domain: 150.8 -> 135.9 / 177.9 -> 141.0.
- Immediate Scatter, narrow viewport: 49.5 -> 51.7 / 52.4 -> 55.1.
- Immediate Bubble, narrow viewport: 47.4 -> 50.0 / 59.3 -> 61.9.
- Immediate Scatter, full domain: 237.1 -> 234.9 / 248.1 -> 247.3.
- Immediate Bubble, full domain: 170.2 -> 171.3 / 177.5 -> 175.6.
All four cached disk workloads reduced native arc calls from 99,900 to 572 and introduced 196 addPath calls in the separate operation probe; the final fill remains one compound path. The earlier comparison 47338771370 confirmed the same operation counts and direction of cached speed improvements. Immediate-mode narrow-viewport regressions remain approximately 4–6% in the final single-pair measurements; they are not claimed resolved. Rasterization cost remains dominant for dense full-domain disks.

Separate sampled aggregate Chromium process-tree RSS high-water figures in MiB (not PSS, exact peak, retained bytes or leak proof):
- Cached Scatter narrow: 2136.37 -> 2199.08.
- Cached Bubble narrow: 2167.15 -> 2204.10.
- Cached Scatter full: 2180.84 -> 2218.71.
- Cached Bubble full: 2189.77 -> 2225.06.
- Retained SVG Bubble, 20,000 rows, comparing alpha.60 with alpha.62: 2097.21 -> 2084.68.
The disk cases showed approximately 1.6–2.9% larger sampled aggregate RSS. No general reduction in native browser memory is established. The probe samples every 100 ms from launch through exit, can double-count shared pages, and includes output verification and cleanup. Exact peak, PSS and cross-browser memory have not been established. The optimization is restricted to the existing opt-in cachePaths mode and retains a single fill; no FPS or native-byte guarantee.

Control quality run 47339970376: all 14 curated mutation jobs succeeded on alpha.62, and all 16 quick real-browser workloads (eight chart kinds on Canvas and SVG) passed geometry, output, independent fresh-query and ownership checks. This is a targeted mutation set, not whole-library mutation coverage. The extended full load suite is a separate gate; no complete independent source audit is claimed here.

## Alpha.62 full browser load control

Full browser suite 47347216159 (verification commit 1189cc4eb7690c5fb2d59010c60e6b06cd2689e6; same production code as integrated 5c48bcda55085c6e927cf61a2555d0d4cbc0231e) passed all 28 cases across seven shards. All cases passed fresh geometry, fresh hit-query and ownership checks; all 24 rendered cases additionally passed the applicable Canvas byte-for-byte raster or SVG exact-markup comparison. The four model-only cases have no raster output. Workloads include eight Cartesian chart kinds on Canvas and SVG, full-domain one-million-row-per-series line, step-line, area and stacked cases on Canvas and model-only engines, and horizontal uncached Canvas/SVG controls.

Observed median and p95 update+flush latency (ms) in the one-million-row cases:

| Kind | Model p50 / p95 | Canvas p50 / p95 |
| --- | ---: | ---: |
| Line | 0.9 / 1.3 | 290.2 / 291.7 |
| Step Line | 1.6 / 3.1 | 1189.6 / 1208.1 |
| Area | 1.2 / 1.4 | 482.3 / 493.5 |
| Stacked (3 members) | 88.4 / 90.4 | 1848.6 / 2064.5 |

These cases use different runner/browser processes; do not subtract times or claim a controlled isolated rasterization measurement. The results nevertheless identify substantial native drawing cost in large full-domain workloads. They do not establish interactive frame rates for every chart. Further work should prioritize optional approximation/viewport reduction where appropriate, or exact native renderer improvements validated against pixel parity; do not alter default mathematical or hit semantics to obtain faster timing. This is a full configured browser regression run, not exhaustive independent source review, cross-browser conformance, or evidence that all possible workloads are stable.

# Integrated alpha.63 independent correctness and lifecycle review

The audit reviewed the scale/viewport arithmetic, native series builders and FIFO transitions, immutable source/summary and membership caches, stack alignment and Kahan replay, hit-grid paths, renderer preparation/commit, core engine, and optional lifecycle/interaction bindings. It also checked the public alpha contracts and relevant existing regression suites. This is a source review and targeted independent verification pass, not an external security scanner report or a claim of exhaustive defect absence.

Two confirmed findings were addressed:
1. Representable affine viewport extrapolation was rejected when an intermediate quotient or product overflowed. Middle-step geometry likewise rejected finite opposite-sign projected endpoints when their subtraction overflowed. Commit 4922c44f011ba278538a6cb4a45bc91f7246aa40 preserves ordinary finite floating-point evaluation, recovers exceptional affine results from exact finite binary64 operands (or the already rounded logarithmic fraction), and uses a safe midpoint when the delta overflows. Truly nonfinite final projections still reject. Five targeted tests were added and the prior midpoint rejection regression now verifies finite fresh/FIFO equality. The newly accepted exceptional values are an intentional correctness improvement, not a change to ordinary finite outputs.
2. Destroyed chart closures retained renderer and registry-capturing functions even after clearing committed geometry, frame, hit index and grid ownership. Commit 9d22e47df6c4cd18e659a2fa0a1b479c323a2c55 separates initialization and live ownership, clears the owner record before cleanup callbacks, and preserves terminal state and error aggregation. An independent isolated V8 probe reproduced 10 of 16 tracked objects retained in alpha.62 (renderer, payload, registry) and 0 of 16 in alpha.63 while retaining four destroyed Cartesian/radial chart handles, including cleanup failures. Initial specifications and tracked sources were already collectable in the baseline. This demonstrates collectability in the tested hosts, not a universal GC timing guarantee or a browser heap-leak proof.

Verification:
- 47353352104: 524/524 tests on Node 22/24, strict TypeScript/public types, Chromium smoke after numerical fix.
- 47353666400: independent Python Fraction exact rational oracle, 30,008/30,008 bitwise matches, 27,335 finite rounded outputs, 2,673 overflowing outputs, including six nonzero subnormals.
- 47353913424: 525/525 tests on Node 22/24, strict TypeScript/public types and Chromium smoke after lifecycle fix.
- 47353972011: repeat the complete independent affine oracle on Node 22/24 and compare baseline/candidate collectability under forced V8 GC; both passed. The baseline intentionally fails the collection assertion and its diagnostic confirms the original renderer retention.
- Reproduce after compiling: python3 scripts/affine-oracle.py; node --expose-gc scripts/engine-release-probe.mjs.

Open verification scope: broader independent browser coverage (Firefox/WebKit), actual native/browser heap retention, resource limits for caller-controlled huge data, and optional DOM binding/updater handle retention deserve a separate pass. Existing alpha.62 full load and mutation runs remain historical evidence; they were not repeated on alpha.63 by these specific runs. No new runtime dependency or public configuration option.

# Integrated alpha.64 binding lifecycle and cross-browser audit

The second independent lifecycle pass confirmed retained closure ownership after destroying frame updaters and optional interaction/navigation/resize/legend bindings, and after unsubscribing event handles. The fixes in 14b07cf60907da7d3d7e631ce40f11d61e3bb956, c87ab6daff000b3226b94cc8ab739a20c9ef1074 and db3939f413f3b74bfac05269e5fd065bbb7f691c detach owner records before cleanup, clear scheduler tickets and legend click dispatchers, separate unsubscribe closures from registration scopes, discard stale mapper results after property reads, and release capture after partial/reentrant acquisition failures. Failed legend preparation or replacement clears unpublished click callbacks; a subsequent update can recover. Native host failures are not transactional DOM rollbacks. No runtime dependency or public configuration change.

Independent GC probe 47355641808 compares the exact same fixture against alpha.63 and candidate 42b84dd0cf543b873429ea0983280ca1898bff18. The fixture retains 11 control handles (including unsubscribes) and 21 stale callbacks, tracks 74 other objects, exercises explicitly destroyed bindings with still-live charts, scheduler cancellation failure, canceled/executed callbacks retained without their updater, and event-hub clear/off. On both Node 22 and 24, 59 of 74 tracked objects survive forced GC in alpha.63, versus zero in alpha.64. The baseline intentionally fails the collection assertion and emits the retention diagnostic. The fixture uses V8 and DOM doubles; these numbers are object counts under forced GC, not native browser memory bytes, proof of general leak absence or universal GC timing. The old renderer retention probe and exact affine oracle remain available.

Verification:
- 47354799446: updater/event ownership change passed ordinary CI.
- 47355593826: 533/533 tests on each Node 22 and 24, strict TypeScript/public types and Chromium smoke.
- 47355641808: independent baseline/candidate binding collectability verification on both Node versions.
- 47355955325: initial cross-engine workflow could not install Playwright 1.56.1 browser binaries on the rolling Ubuntu 26.04 runner; no product tests ran. Corrected runner to Ubuntu 24.04.
- 47356064254: full existing browser smoke fixture passed in pinned Playwright 1.56.1 Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 on Ubuntu 24.04, no page errors. Includes exact within-engine raster/markup comparisons, native FIFO paths, input events, legend and interaction cleanup, and validation failure handling. Not a claim that different engines have identical pixels, all current browser releases are covered, or desktop Safari has been tested directly.
- 47356168572: all 28 full configured load cases across seven Chromium shards passed (24 rendered, four model-only), fresh geometry, query, applicable output parity and ownership release. All 14 curated mutation checks succeeded on alpha.64. This is a targeted mutation set, not whole-library mutation coverage.
- The extended workflow now contains independent numerical and ownership probes and the reproducible three-engine smoke harness. Playwright is installed only for that optional CI job; package dependencies are unchanged.

Remaining review scope: resource exhaustion from unbounded caller-supplied data/series and geometry, actual browser heap/native allocation over long-lived charts, API ergonomics and broader generated test coverage. Do not introduce arbitrary breaking data limits without specifying their semantics and fallback behavior. This audit pass is not a guarantee of complete production readiness.

# Integrated alpha.65 bounded spatial-index construction

Resource-exhaustion review identified a membership amplification risk: a single target can occupy up to 64 grid cells, packed construction formerly bounded only by uint32 capacity, and an over-capacity packed grid could fall back to ordinary JS membership arrays. Additionally, invalid or outside-plot chart queries could trigger lazy index construction.

Commit 4833cb267179d969d89858e611c1ceeaaca0c0ee introduces a per-grid budget of 16,777,216 coverage codes and ordinal memberships, exact measurement before membership-buffer allocation, coarsening with a reused coverage scratch buffer, and exact reverse-order scanning when target count exceeds the budget. The fallback preserves plot clipping, distance arithmetic, tolerance, source provenance and later-target tie precedence. The target count itself is not restricted by this policy. Streaming grids and detached seeds carry exact membership totals and reference resolution. Candidate FIFO updates account for expired prefixes, boundary shape changes and appended memberships before publishing a new grid. Commit 63795672a6dabc8ed654bb0862fa81534d771688 also bounds temporary streaming tail membership lists to 1,048,576, uses typed cold construction above that scratch limit, and verifies that the per-query streaming deduplication Set is capped at 65,536. Two original detached-seed shape assertions needed updating for the additional scalar metadata; they continue to check that old source/geometry references are absent. Invalid and valid outside-plot chart queries do not allocate a lazy index; disabled/destroyed errors retain precedence.

Comparative allocation probe (c3a56a732d24d4b811c6b47151c7f95a04efbd94, run 47359098609) uses 300,000 synthetic targets with identical source/geometry semantics across revisions and 20 independent brute-force query comparisons for each workload. Both revisions pass all 40 query comparisons. Measurements:
- Broad rectangles: largest uint32 allocation 19,200,000 -> 6,150,000 scalars; total construction uint32 allocations 19,532,771 -> 6,474,580 scalars; retained ArrayBuffer delta after forced GC 76,865,544 -> 24,698,320 bytes (67.9% reduction). Construction 139.479 -> 84.700 ms; aggregate query time 724.642 -> 309.063 ms. Geometry reads during construction 300,000 -> 562,145, reflecting a partial failed high-resolution measurement and successful coarser retry.
- Point control: largest uint32 allocation 300,000 -> 300,000; retained ArrayBuffer delta 1,331,084 bytes in both; construction 20.485 -> 18.685 ms; aggregate query time 54.230 -> 52.967 ms.
The allocation instrumentation and forced-GC probe characterize this synthetic Node workload, not native renderer memory or exact process peak. Single comparative timing pairs do not establish universal performance improvements. Coarsening and exact scans can increase worst-case query work. Per-grid limits do not establish a total chart/process memory ceiling: partitions, source geometry, candidate/previous buffers, JS metadata and public snapshots add other storage. Input sizes remain application-controlled.

Verification:
- 47358474264: initial tests detected the two obsolete detached-seed key assertions; subsequent corrected tests additionally verify exact membership counts and scalar resolution metadata.
- 47358853169: 539/539 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke.
- 47359098609: both comparative allocation workloads passed exact query oracles and allocation assertions.
- 47359296074: all 23 jobs passed, including 14 curated mutation checks, 28 full configured load cases across seven Chromium shards (24 rendered and four model-only), and both Node-version independent oracle/ownership jobs. All load cases passed geometry, query, applicable pixel/markup parity and ownership-release checks. The mutation set is targeted, not whole-library mutation coverage.
- Reproduce the synthetic probe: npm run build; node --expose-gc benchmarks/hit-grid-budget.mjs broad; node --expose-gc benchmarks/hit-grid-budget.mjs point.

No public API or runtime dependency change. Remaining resource review includes source/geometry and serialization allocation amplification, aggregate chart budgets if explicitly specified, and long-duration native browser heap profiling. The Firefox/WebKit smoke results from alpha.64 are historical; this pass repeated Chromium checks and the complete configured load matrix, not the three-engine suite.

# Integrated alpha.66 immutable Bubble and SVG allocation review

The geometry audit found an avoidable positive-size upper-bound allocation for immutable Bubble inputs: positive sizes can produce a radius of zero under the original binary64 radius expression. Commit 92a165d02a6a89c985b1500a6459e51261ef2625 adds immutable minimum-positive-size summaries, exact visible counts and exact-size coordinate/selection allocation. Commit bfff0a77af200573170cae3124e0cbb296d74648 tightens proven invisible/visible size bounds during the mixed count scan and skips known invisible sizes during projection. A bounded weak last-result record holds only the current scalar parameters/count/invisible bound. No radius arithmetic, visible geometry, source provenance, validation precedence or public contract change. Mutable rows retain their established upper-bound/trim behavior; the new proof depends on immutable columns.

Commit bcfba2efb150afd104e4892b085c4774543bde68 bounds full SVG per-command staging to 1024 vertices/disks plus a polygon closure token. Retained path preparation abandons cache metadata once the actual character budget is exceeded, but continues complete validation and assembly of a single identical path. Final commit b97f01718a1d602695563d22e19b50610a7fcbcd restores the ordinary retained chunk-list assembly fast path and switches to plain text blocks only on budget overflow. No split fills, altered ordering, numeric formatting changes, partial path publication or runtime dependency.

Comparative immutable Bubble benchmark (1,000,000 rows, 47438953136, final Bubble implementation):
- Underflow, 99 visible disks: maximum coordinate allocation 23,752,584 -> 2,376 bytes; instrumented uint32 constructor allocations 141,028 -> 396 bytes. Cold model build 90.1288 -> 67.6287 ms; warm rebuild p50/p95 22.5451/32.0248 -> 9.3950/14.7540 ms. Initial candidate 47438562575 had slower cold underflow build (127.4191 -> 208.6260 ms); the bound-classification refinement addresses that observed overhead in the final pair.
- Sparse, 99 visible: coordinate allocation 2,376 bytes and uint32 allocation 396 bytes unchanged; cold 57.5759 -> 51.4482 ms; p50/p95 7.5075/12.0830 -> 6.5476/12.1684 ms.
- Dense, 957,765 visible: coordinate allocation 22,986,360 bytes and uint32 allocation 140,632 bytes unchanged; cold 254.6666 -> 240.5728 ms; p50/p95 149.7251/157.8449 -> 152.9959/160.7014 ms. A roughly 2.2% warm median increase in this single comparison remains; no universal speedup claim.
All three final workloads passed fresh geometry and independent hit/radius checks. Timings are runner-specific model timings, not browser rendering latency. Constructor counters do not measure total transient process memory.

SVG isolated full-path serialization (200,000 elements, 47438562575; the full serializer is unchanged in the final assembly revision):
- Polyline: 121.303 -> 103.466 ms; RSS high-water 106,732 -> 89,880 KiB.
- Polygon: 126.232 -> 103.232 ms; RSS high-water 108,548 -> 91,688 KiB.
- Dots: 401.221 -> 179.067 ms; RSS high-water 263,640 -> 151,972 KiB.
- Circles: 339.740 -> 163.632 ms; RSS high-water 290,232 -> 191,720 KiB.
All four SHA-256 digests and character counts matched across versions. Largest per-command join input fell from 200,000 (200,001 for polygon) to 1024 in the measured workloads. The measured RSS high-water includes process startup and source allocation, not isolated serializer bytes, native DOM memory or an exact browser peak. Final contiguous SVG text remains necessary.

Native SVG browser comparison: six workloads (20,000 rows, 100 appended per frame, 10 measured updates) matched independent full markup digests in both initial run 47439011779 and final assembly run 47439295606. Initial retained timing pairs suggested across-the-board median increases, motivating the final fast-path refinement. Final p50/p95 update+layout flush (alpha.65 -> alpha.66, ms):
- Retained line 2.0/2.5 -> 2.3/3.5.
- Retained step-line 6.8/10.9 -> 6.0/15.9.
- Retained area 4.9/5.6 -> 5.5/6.4.
- Retained scatter 17.6/21.3 -> 14.6/15.5.
- Retained bubble 25.6/28.0 -> 29.2/31.2.
- Nonretained bubble 46.9/49.4 -> 37.4/43.2.
Execution order was reversed for even-numbered shards. The final retained medians are mixed: line/area/bubble remain approximately 12–15% higher in these pairs, scatter/step-line improve, step-line p95 increases. Do not claim removal of all regressions, universal acceleration, or compositor FPS. Exact output and bounded staging take priority.

Verification scope:
- 47439220203: final production assembly revision, 545/545 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke.
- 47439295606: final revision passed all six native SVG comparisons and smoke in Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 (Playwright 1.56.1, Ubuntu 24.04).
- 47438953136: immediately preceding production revision bfff0a77af200573170cae3124e0cbb296d74648 passed all 20 extended jobs: three Bubble allocation controls, 14 curated mutation checks in five groups, all 28 configured full load scenarios, both Node-version independent oracles/release probes, and all three browser smoke engines. The only subsequent production change is the SVG retained assembly refinement; ordinary CI and six SVG comparisons/three browser smoke engines were repeated on that final change, not the entire extended matrix.
- 47438562575: all seven initial allocation comparison jobs passed, including four unchanged full SVG serializer workloads.

Reproduction: npm run build; node benchmarks/bubble-build.mjs 1000000 underflow; node --expose-gc benchmarks/svg-serialization-memory.mjs circles 200000. Next resource-review scope: long-duration native browser heap profiling, aggregate chart resource bounds and remaining renderer latency variation. Current results do not prove absence of all memory leaks or resource exhaustion for unbounded caller-supplied data.

# Integrated alpha.67 sustained browser retention and stable Canvas paths

The new Chromium/Linux retention harness (c478dff7e08f21e4880367c99a95ef8b0aa6437b) runs six independent workloads with 480 FIFO updates per case, hit queries on each update, actual layout/raster readback, fresh exact output and query verification every 60 updates, then 32 additional mount/update/destroy cycles with DOM controllers. Checkpoints force GC across separate turns, sample weak references, CDP heap/DOM counters and process memory via Linux smaps_rollup. CDP process PSS apportions shared pages. These are sampled post-GC values, not exact peak or individual native path allocations. The fixture retains destroyed handles and weak-reference diagnostics intentionally. Heap and PSS growth include VM/allocator caches, fixture metadata, and other browser resources; a finite-duration observation does not establish a universal leak-free guarantee.

Baseline alpha.66 retention run 47446346138 and final alpha.67 run 47446857230 both passed all six cases (2,880 FIFO updates and 192 additional lifecycle cycles per revision). Final case results at frame 60 -> frame 480, MiB:
| Workload | JS used heap | Backing storage | Process PSS | Live DOM nodes (CDP) |
| --- | ---: | ---: | ---: | ---: |
| Canvas Line | 2.656 -> 2.948 | 3.390 -> 3.390 | 167.048 -> 169.530 | 14 -> 14 |
| Canvas Scatter cached | 2.130 -> 2.431 | 1.681 -> 1.681 | 168.182 -> 168.433 | 14 -> 14 |
| Canvas Bubble cached | 2.207 -> 2.491 | 1.813 -> 1.813 | 168.073 -> 169.172 | 14 -> 14 |
| SVG Bubble cached | 4.056 -> 4.284 | 1.060 -> 1.060 | 169.033 -> 169.672 | 42 -> 42 |
| SVG Bubble full | 2.137 -> 2.370 | 1.060 -> 1.060 | 168.351 -> 170.171 | 42 -> 42 |
| SVG Bar retained | 2.098 -> 2.292 | 0.526 -> 0.525 | 170.199 -> 173.052 | 2041 -> 2041 |

After destruction and churn, all six final cases report zero live tracked expired sources, destroyed sources, destroyed targets/hosts and expired SVG nodes. Per case 26 expired-source references, 33 destroyed-source references, 66 destroyed-target/host references and, in SVG cases, 26 expired-node references; 97 destroyed chart/controller handles deliberately remain live. CDP DOM counters return to 12 nodes; backing storage returns to 0.322 MiB in every case. Final PSS after churn ranges from 165.039 to 170.933 MiB (empty-page initial PSS 147.431 to 149.219 MiB). Browser memory does not return fully to the empty-process value; no claim of native heap shrinkage or exhaustive leak absence. The main workload sizes range from 2,000 SVG bars to 50,000 Canvas line rows; this is not multi-hour or unbounded stress. Baseline measurements were already clean for these tracked references. The new Canvas changes address retained current-path state and repeated native path construction, not a proven growing browser memory leak.

Canvas fix cad7455cbad201cf2c3d6dd9d9349b3e010d5e9f clears the current Canvas path after drawing, including failed drawing, since save/restore does not save that path. The current path is renderer-owned and intentionally empty after rendering; the last image remains. Native smoke validates the actual isPointInPath result and unchanged image. Exact-identity reuse of a previously chunked disk mark promotes to a single native compound path, without retaining its old chunks after commit. Subsequent identical frames do not assemble the path again. A failed promotion retains the previous cache; resumed FIFO changes re-prime chunks once. Workloads alternating changed and unchanged geometry can incur that re-prime repeatedly; the comparison below isolates sustained unchanged geometry, not every mixed workload. No new public setting or runtime dependency.

Stable disk comparison 47446728410, 100,000 rows, 20 measured unchanged updates after FIFO priming, exact RGBA SHA-256 parity and original geometry in every pair. Median/p95 update+readback, ms:
- Scatter narrow: 53.5/54.3 -> 33.1/39.5.
- Scatter full: 202.4/206.4 -> 192.5/195.4.
- Bubble narrow: 54.7/55.3 -> 36.7/45.8.
- Bubble full: 159.4/165.4 -> 140.6/142.2.
Each stable operation probe reduces addPath calls from 196 to zero, with zero new native arcs and one compound fill. Execution order reversed for even shards. These are controlled single-pair results, not guaranteed frame rates. Reproduce with npm run benchmark:browser -- --stable-disks.

Repeated SVG latency controls 47446944953 compare alpha.65 with final alpha.67 (SVG production serializer unchanged from alpha.66). Each of six workloads has three same-runner pairs, 20,000 rows, 100 appended per frame, 25 measured updates, second pair reversed. All 18 pairs matched complete markup hashes, geometry and output parity. Median of the three paired p50 ratios (candidate/baseline): retained Line 1.000, Step Line 1.0294, Area 1.2105, Scatter 1.1928, Bubble 1.0699; full Bubble 0.9842. Area individual p50 pairs 3.8 -> 4.6, 4.4 -> 5.5, 4.3 -> 4.6 ms; Scatter 22.3 -> 26.6, 25.4 -> 25.3, 25.9 -> 31.3 ms. Area and Scatter show persistent higher medians in these controls; the cause has not been isolated and is not claimed fixed. Browser DOM/path parsing and serializer kernel costs need separate profiling before further changes. Preserve exact command/output contracts.

Final verification:
- 47446559513 initial candidate test fixture accessed a nonexistent context field; the regression test was corrected to use canvas.getContext('2d'). The production Canvas code was not changed by that correction.
- 47446803978 final implementation: 547/547 tests on Node 22 and 24, strict TypeScript/public types and Chromium smoke.
- 47446857230 all 23 extended jobs passed, including all 28 full configured load cases, 14 curated mutation checks, independent numerical and ownership probes on both Node versions, three browser-engine smoke suites, and six retention workloads. The mutation checks are targeted, not exhaustive.
- 47446728410 four stable native disk comparisons passed.
- 47446944953 eighteen paired SVG latency comparisons passed exact output verification.
The sustained browser retention harness is included in the permanent manually dispatched extended-quality workflow, using pinned CI-only Playwright and Ubuntu 24.04. Next review scope: isolate retained SVG preparation versus native path parsing latency and evaluate cache re-prime behavior under interleaved stable/changed disk updates.

# Integrated alpha.68 interleaved Canvas reuse and SVG phase diagnosis

The prior immediate promotion of a chunked disk mark to a single full path on its first unchanged publication caused a full re-prime on every changed frame of an alternating ingestion/display workload. Commit a02455dac627aca44812b63ea1c0353a97b1edd5 keeps the chunk cache through the first successful unchanged publication and promotes on the second consecutive successful unchanged publication. Failed candidates do not advance the state bit; new geometry resets it. There is no permanent duplicate native path or coordinate buffer. Bursts of two or more unchanged frames still promote and may require a re-prime when ingestion resumes. The two-frame threshold is an internal heuristic, not a proof of globally optimal caching. The compound drawing order, clipping, paint, geometry, cache scalar budget, realm checks and transactional cache publication remain unchanged.

Mixed disk comparative run 47510407212 (alpha.67 -> alpha.68, 100,000 rows, 100 appended on alternating frames, 20 measured updates, 10 changed/10 unchanged, reversed order on even shards). All four cases passed identical full-frame RGBA SHA-256, fresh geometry/output and ownership checks. Update+readback p50/p95 milliseconds:
| Workload | Overall before -> after | Changed before -> after | Unchanged before -> after |
| --- | --- | --- | --- |
| Scatter narrow | 85.4/88.4 -> 57.3/78.9 | 87.6/88.6 -> 58.2/79.0 | 54.5/55.5 -> 56.7/75.3 |
| Scatter full | 208.3/212.1 -> 184.1/188.8 | 209.5/217.0 -> 185.5/190.0 | 180.9/186.0 -> 182.9/186.6 |
| Bubble narrow | 88.8/91.8 -> 59.7/80.3 | 90.8/92.6 -> 61.0/80.3 | 56.0/56.2 -> 58.7/82.7 |
| Bubble full | 190.8/195.7 -> 165.3/168.3 | 194.0/199.4 -> 166.9/171.2 | 162.7/164.2 -> 163.4/165.3 |

Each changed-frame operation probe reduces native arc calls 99,900 -> 572 while addPath remains 196, with one compound fill. The improvement is concentrated in changed frames; the narrow-window unchanged-frame p95 increased in these single-pair measurements. This is not a universal per-frame acceleration. Stable controls 47510633008 confirm zero native arc/addPath calls for both revisions after sustained unchanged promotion and exact pixel parity in all four cases. p50/p95: Scatter narrow 22.5/22.8 -> 26.2/33.1; Scatter full 141.3/144.7 -> 141.5/149.7; Bubble narrow 29.2/29.4 -> 29.8/34.8; Bubble full 181.0/185.2 -> 177.8/180.0. Narrow stable timing variation remains; no repeated native path construction was observed.

SVG phase diagnostic 47510309149 compares alpha.65 to alpha.67 (unchanged production SVG implementation in alpha.68), three same-runner pairs per workload, 20,000 rows, 25 measured updates, alternating order. Disposable worktrees instrument model build, retained serialization, native d setter, preparation, DOM commit and layout flush. All twelve pairs have exact markup parity. These are inclusive, overlapping phase durations; do not sum prepare with its serialize/nativeD subphases, or subtract independently computed medians as a per-frame measurement. Instrumentation perturbs timing; results are diagnostic, not primary speed claims.
- Scatter p50 across three pairs: model 0.3 -> 0.3 ms; serialization 0.7/0.8/0.9 -> 0.8/0.9/0.8 ms; native d setter 9.4/11.5/11.0 -> 10.9/11.2/11.5 ms; layout 12.6/14.0/14.1 -> 13.8/14.6/14.2 ms; total 23.2/27.4/26.6 -> 25.7/26.8/28.0 ms.
- Area: serialization 0.5/0.6/0.6 -> 0.5/0.7/0.7 ms; native d setter 2.3/2.4/2.8 -> 2.6/3.0/2.7 ms; layout 0.6/0.7/0.7 -> 0.6/0.7/0.7 ms; total 3.8/4.1/4.5 -> 4.3/4.8/4.3 ms.
- Line and Bubble controls also show native parsing/layout dominates serialization. The observed higher total latency is concentrated in native d assignment/layout rather than a large serializer or model regression; these measurements do not identify a causal browser-internal mechanism or prove a universal regression.

Rejected experiment a339be37b25a56127ecfb825a8ce96ca59cb8ffa, run 47510570036: reuse the previous live SVG path element and assign exact d during commit for proven native FIFO transitions. All twelve pairs match markup; median paired p50 ratios relative to the unchanged production renderer: Line 0.9474, Area 0.9730, Scatter 1.0511, Bubble 1.000. No compelling broad win. The experiment changes observable DOM identity and moves native parsing from detached preparation to live commit, so it is deliberately not in master. The established node replacement and failure contract remains intact. No production SVG change in alpha.68; do not claim the earlier SVG regression was eliminated.

Final verification:
- 47510382847: 548/548 tests on each Node 22/24, strict TypeScript/public types and Chromium smoke.
- 47510407212 and 47510633008: all eight mixed/stable comparative Canvas cases passed.
- 47510594684: all 23 extended jobs succeeded (28 full load scenarios, 14 curated mutation checks, independent numerical and ownership probes on both Node versions, three browser engine smoke suites, six sustained browser retention cases).
- The repeated retention matrix covers 2,880 FIFO updates and 192 additional lifecycle cycles; all tracked expired sources/nodes and destroyed sources/targets collect in the tested hosts. Frame 60 -> 480 JS heap growth ranges 0.194–0.302 MiB; backing storage approximately constant. At the final churn checkpoint backing storage is 0.322 MiB per workload. PSS does not fully return to empty-page baseline. These observations are not proof of unlimited stability or absence of all leaks.
- Reproduce mixed/stable controls with npm run benchmark:browser -- --mixed-disks or --stable-disks. The diagnostic script scripts/instrument-svg-phases.mjs edits TypeScript source in place and is intended ONLY for a disposable worktree; compile there before running node scripts/browser-load.mjs --svg-phases. No instrumentation is in production source. Diagnostic and experiment workflows remain on their verification branches.

# Integrated alpha.69 release packaging and public-contract review

Release audit found a blocking distribution issue in alpha.68: npm pack without an existing build produced only package.json, README and LICENSE. The independent clean/compiled baseline check 47511240813 observed 3 files (0 dist, source or docs files), 22,172 compressed bytes from clean checkout; after manual build 171 files including 168 dist files, but no source or docs files, 187,564 compressed bytes. Source/declaration maps therefore referenced omitted source files and README relative documentation links were not usable in the installed package.

Commit ed60c589aac7096bd0a31f7b2025201ab3c4e9b8 adds a clean prepack build, distributes the actual TypeScript source and contract documents, checks in the dependency lock generated by the baseline npm installation, and changes normal/extended CI installation to npm ci. npm pack is supported after installing development dependencies in the source checkout. The package remains private and ESM-only, with the original four entry points; no registry name availability or publication is asserted. The package now deliberately includes sources and documents for debugger/declaration maps and offline documentation, increasing archive size. Historical README implementation notes are preserved in docs/performance-history.md. The new docs/release-readiness.md indexes the current public scope and limitations.

The installed-consumer package gate creates an obsolete dist sentinel, packs with normal lifecycle scripts, verifies that the obsolete output is absent, installs the resulting tarball into an independent temporary ESM consumer using offline npm installation, checks every public runtime export and export target, validates all packaged map sources and local documentation links, and typechecks public fixtures with NodeNext and Bundler module resolution and an ES2022-only (no DOM library) headless consumer. It also checks that internal deep package imports are blocked. Bundler resolution is a TypeScript check, not an actual bundle-size or framework integration test. The gate runs in ordinary CI on Node 22 and 24. It does not publish to npm.

Public extension correctness: commit 39d1ebd960cc06ce5f4ce0c6305fc370f9291919 reserves a series kind during registration, captures each validated build/measure callback once and binds through the native function-binding intrinsic. Same-kind getter/proxy reentry cannot publish/overwrite a partial definition; reservation is released on failure. Different keys remain independently registerable. User-code side effects are not rolled back; trusted synchronous extension callbacks are not a security sandbox. Two regression tests check accessor read counts, receiver binding, duplicate protection and retry after failure. No public type/signature change.

Verification:
- 47511537938 initial package candidate: 548/548 tests on each Node 22 and 24, package installation checks and Chromium smoke.
- 47511731922 final production registry code: 550/550 tests on each Node 22 and 24, strict TypeScript/public types, installed consumer package gate and Chromium smoke. Package report at that revision: 243 files (168 dist, 42 source, 30 documentation and 3 root files), 375,310 compressed bytes, 1,542,496 unpacked bytes, 84 source/declaration maps, 145 local documentation links, 4 public entry points, 38 runtime exports, 3 successful type-consumer configurations. Package size/link counts may increase as documentation changes.
- 47511763708: all 23 extended jobs passed on the same production code, including 28 full configured load scenarios, 14 curated mutation checks, independent exact arithmetic/ownership checks on both Node versions, three pinned browser engine smoke suites and six sustained Chromium retention workloads.
- 47511928757: all three browser jobs passed the complete smoke fixture and the additional interactive demo verification in Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0. Per engine: all 15 demo choices, 15 synchronized hide/restore cycles with exact restored SVG plot markup, wheel zoom and reset, theme change and resize; no uncaught page errors. The test uses synthetic interaction for wheel and Playwright click/select/resize; it is not an exhaustive accessibility or real-device input conformance audit. Commit 65d6dfee2786350e489f33fe694caf75b449b5a6 corrects the demo's outdated viewport sampling description and adds this check to Extended quality. No subsequent production code change.

Release disposition: alpha.69 is a verified private distributable for the implemented scope, not an authorized stable or public npm release. No unresolved packaging omission or failing configured test in the verified revisions. Remaining decisions include stable API/compatibility policy and package naming/publication authorization, accessibility/user-facing scope and broader real-world adoption verification. Prior SVG native parsing/layout latency tradeoffs remain documented; dense full-domain rendering is not guaranteed to meet an interactive frame budget. No claim of exhaustive defect absence or whole-library mutation coverage.

# Integrated alpha.70 indexed inspection and keyboard datum navigator

The accessibility scope adds an opt-in, renderer-independent native HTML datum inspection panel without changing existing pointer interaction or the structural Chart interface. Commit 8f373243cd2764c501ebafe0255b5f9524021cd7 introduces InspectableChart, a subtype returned by all built-in chart factories. It exposes the current committed hit count and immutable hit record by zero-based paint-order ordinal. The engine reads the existing compact HitList or radial array directly. Count/record access neither clones scene geometry nor constructs a spatial grid nor materializes every hit record. Invalid ordinals return undefined; disabled/destroyed errors have precedence. Original point values, custom mappings, sampling/culling selection and FIFO-relative indices follow the existing hit-target rules.

Commit 54f50c649769956ec84bc959823824e513c9e972 adds mountDatumNavigator via the interaction subpath, the semantic details table with row headers, named focusable region, native navigation buttons, labeled one-based number entry, polite status announcements for explicit navigation, localized labels and programmatic strict goTo/getIndex. It reads one record per refresh, keeps a fixed-size element tree, never redraws a chart and installs no global keyboard or chart-target listeners. Automatic updates preserve/clamp the ordinal rather than a stable semantic point ID; empty and disabled states clear the display. The panel is not a full source-data export: hidden/missing/unsampled/unmapped observations may be absent, offscreen hit records may remain, and custom mappings may repeat an observation. No new runtime dependency or forced change to existing custom Chart implementations.

Commit 8b3969d0a4ce40b6f51e02e4cf46f0c5d9b42904 adds unit and browser regression coverage, including initialization rollback, failed cleanup, literal text, source provenance and keyboard focus. Final production revision 6070006832d23d121d3576dbfef0135a188e0f6c separates stale action callbacks from initialization ownership, preserves/reinitializes the focused jump draft correctly across state transitions, and includes the navigator in all sustained browser retention workloads. The panel and keyboard controls are integrated into the example/demo. The change is additive, not a claim of full WCAG/ARIA compliance, visual on-chart datum focus, complete source-table accessibility or real assistive technology conformance.

Verification:
- 47513081063: initial indexed inspection candidate passed both Node-version ordinary CI jobs.
- 47513567450: 562/562 tests on both Node 22 and 24, strict TypeScript/public types, installed consumer package and Chromium smoke.
- 47513723981 final revision: 563/563 tests on each Node 22 and 24, strict TypeScript/public consumer checks, installed package and Chromium smoke. Thirteen tests were added relative to alpha.69. Package report at that revision: 249 files, 172 dist, 43 source, 31 docs, 391,020 compressed bytes, 1,601,743 unpacked bytes, 86 map files, 149 local documentation links, four entry points, 39 runtime exports, three type-consumer configurations. Private guard remains enabled; final documentation changes may increase package size.
- Indexed inspection tests exercise 100,000 immutable rows and explicitly reject full hit-list materialization or grid allocations. Navigator tests instrument record reads, assert at most one per successful navigation/refresh and constant DOM element count, and verify no renderer calls. All built-in Cartesian kinds, both orientations, radial data, sampled/culling and custom mappings are compared to fresh hit records.
- 47513744433: all 23 extended jobs succeeded. Includes 28 configured full load scenarios, 14 curated mutation checks, both Node-version independent arithmetic and ownership jobs, three pinned browser smoke/demo jobs, six Chromium retention workloads. Each independent arithmetic oracle matches 30,008/30,008 binary64 results. Each Node version collects all 81 tracked binding objects with 12 retained handles and 27 stale callbacks, including the new navigator; previous engine release probe collects all 16 tracked objects.
- Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 each pass all 15 interactive demo choices and 15 keyboard datum cycles (45 of each across engines), with role/name-based controls, real Playwright keyboard input, End/Home, ArrowRight where applicable, direct position entry, native button keyboard activation, correct Cartesian/radial table fields and unchanged SVG plot markup during navigation. Existing visibility, zoom/reset, theme and resize controls pass. No page errors. This is a real-browser keyboard/semantic control check, not a manual screen reader audit.
- Sustained retention: six workloads, 480 FIFO updates per case with navigator active and occasional last-record navigation, plus 32 additional mount/update/destroy cycles with DOM controllers. Across all six cases: 2,880 updates, 192 lifecycle cycles. At final churn, 130 retained destroyed chart/controller handles per workload, zero live tracked expired sources/nodes and destroyed sources/targets; root DOM descendants return to zero. JS heap MiB at frame 60 -> 480: Canvas Line 2.748 -> 3.062, Scatter 2.224 -> 2.528, Bubble 2.288 -> 2.602; retained SVG Bubble 4.138 -> 4.397, full SVG Bubble 2.220 -> 2.478, SVG Bar 2.187 -> 2.405. Backing storage remains approximately constant during each live workload and returns to 0.348 MiB after churn. Live root element counts stay constant per case (39 Canvas, 57 SVG Bubble, 2056 SVG Bar). The harness now includes the panel and intentional weak-ref/handle metadata, so its memory numbers should not be treated as a direct regression comparison with the earlier fixture. These finite post-GC observations do not prove absence of all leaks, exact peak native memory or universal stability.

No public npm publication, stable version designation or accessibility compliance claim. Remaining scope: full raw-source accessible presentation/export, optional visual focus and keyboard chart navigation, manual screen-reader and broader device/RTL review, stable API compatibility policy, package naming and release authorization. Prior SVG native latency limitations remain.

# Integrated alpha.71 observable selection and decorative highlight

The optional keyboard navigator now exposes an additive ObservableDatumNavigator subtype with an immutable current DatumSelection and ordered change/destroy observers. The basic structural DatumNavigator and Chart contracts remain unchanged. The selection is the already-read exact hit record, current committed frame, count and ordinal, not a second hit lookup or scene snapshot. It supersedes the earlier no-retained-record navigator implementation by retaining one current record/frame, not history. Public goTo reentry is rejected during notification, automatic nested committed chart refreshes expose the latest selection without stale event payloads, and observer failures are reported after selection commit. A failed automatic panel refresh invalidates obsolete selection and hides subscribed highlights. Destruction clears ownership, selection and subscriptions even when cleanup fails.

Commit 9fb23ba35d5177b86ac35d6024f43123edd58758 adds mountDatumHighlight and selection observation; 2b14a8b8c01019b4e822fb67667f864bb34f46db refines nested notifications, invalidation and cleanup and adds eight targeted unit tests. The highlight is an optional four-element SVG overlay with nested plot clipping and black/white rings. Point/circle anchors use projected centers, rectangles use the center of the visible positive-area intersection, and radial sectors use radial/angular midpoints. Out-of-plot point/circle/sector anchors and invalid/unrepresentable geometry hide rather than snap. It is an anchor, not an exact outline of the selected shape or a guarantee of visibility through other marks. It installs no global IDs, target mutations, pointer interception, additional indexed reads, spatial grids or main renderer draws. Multiple layers can observe a navigator when consumers externally synchronize their logical chart geometry and align positioned content roots. No cross-chart transaction or automatic panning is provided. Demo CSS was scoped to direct SVG/canvas children so nested viewports retain their geometry.

Verification:
- 47514562745: initial production feature compiled and passed existing ordinary CI.
- 47514797392 and 47514930256: new inline browser fixture reused an existing lexical variable name; syntax check correctly failed. The only subsequent production-tree change eed712216464b9b46aa4d16eda34b505e98a736c renames the test variable. No production source correction was required by this failure.
- 47515027738: final 571/571 tests on Node 22 and 24, strict TypeScript/public types, installed consumer package and Chromium smoke. Final pre-documentation package report: 254 files (176 dist, 44 sources, 31 docs, 3 root), 402,032 compressed bytes, 1,648,857 unpacked bytes, 88 maps, 150 local documentation links, 4 entry points, 40 runtime exports, 3 type-consumer configurations. Private guard remains enabled.
- 47514951935: all 20 non-browser-compat jobs succeeded on identical production source and retention fixture (28 full configured load scenarios, 14 curated mutation checks, independent exact arithmetic/ownership probes on Node 22 and 24, six sustained Chromium retention workloads). The browser-compat jobs used the pre-correction inline fixture; their results are superseded by 47515053510. Do not describe the original full workflow itself as green.
- 47515053510: all three corrected browser jobs passed smoke and interactive demo in Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0. Each engine passes 15 chart modes, 15 legend cycles, 15 keyboard datum cycles and 15 paired visual highlight cycles. Each highlight control checks both logical marker positions, visible state, aria-hidden/nonfocusability, pointer transparency, nested plot overflow, and real screen coordinate agreement with the Canvas content rectangle or SVG screen CTM within 0.05 CSS pixel in the tested aligned demo. The check is not pixel-perfect screenshot comparison or a guarantee for arbitrary transforms/letterboxing. Main SVG plot markup remains unchanged during navigation. Existing zoom/reset/theme/resize controls pass with no page errors.
- Both Node versions collect all 85 tracked binding objects with 13 retained handles and 29 stale callbacks, including highlight ownership; the independent engine probe collects all 16 tracked objects. The affine oracle matches all 30,008 cases.
- Six sustained Chromium workloads now include navigator and highlight, 480 FIFO updates and 32 further lifecycle cycles per workload (2,880 updates and 192 cycles total). All tracked expired sources/nodes and destroyed sources/targets collect even with 163 retained destroyed handles per case; root descendants return to zero. Live root element counts stay constant per case (43 Canvas, 61 SVG Bubble, 2060 SVG Bar). JS used heap MiB at frame 60 -> 480: Canvas Line 2.791 -> 3.146, Scatter 2.286 -> 2.614, Bubble 2.350 -> 2.686; retained SVG Bubble 4.171 -> 4.455, full SVG Bubble 2.253 -> 2.530, SVG Bar 2.214 -> 2.465. Backing storage is approximately constant during each case and 0.361 MiB after churn. The retention fixture exercises ownership rather than overlay layout alignment, and the extra controller/DOM differs from previous revision fixtures. These post-GC observations do not establish native heap leak absence or exact peak memory.

No geometry, spatial query or renderer implementation changes; no new runtime dependency. The highlight is visual correspondence, not complete source-data accessibility, visual focus management, screen-reader conformance or WCAG certification. Prior SVG performance limitations, publication guard and stable-API scope decisions remain.

# Integrated alpha.72 full source snapshots, paged inspection and CSV

Alpha.72 adds an independent, explicitly published full-source data model without changing Chart, InspectableChart, scene construction or rendering. Commit afa8a7189dfc775c919b2209afbe65154c1683aa adds createSourceData and sourceCsv. Source snapshots retain immutable ColumnarData identities without row reads or numeric buffer copies; mutable row inputs are captured and validated into owned columns, radial source records are copied. Series order, row order, null Y, absent size, hidden item visibility and original binary64 values (including negative zero) are preserved. Empty series have no records. No sampling, clipping, axis formatting, derived totals or renderer dependencies. The source snapshot is intentionally independent of committed chart state; the application must publish the intended input. An immutable source snapshot can outlive a chart, and application-retained snapshots intentionally retain their data.

Commit b93b4a9e9dd4283ccb44972220962976be64ef40 adds mountSourceTable to plotjs/interaction. The native HTML table renders only a bounded page (1..250 rows), uses ordinary accessible controls, labeled direct page entry, localized labels, column headers, caption and status region. Explicit update preserves/clamps the current page; Cartesian and radial schemas are supported. Data read failure before body replacement leaves the prior source/page. Host DOM failures may partially change panel content. It owns no chart or automatic subscription and must be explicitly destroyed. Demo creates the table only when the full-source disclosure is opened and destroys it when closed. No chart renderer or geometry implementation changes.

Commit 0884b1950db9ad0a6b6c889816e5905ee98970fd adds structural adapter validation, page/source lifecycle and bounded-read tests, real browser source-table controls and forced-GC coverage. Final production commit 42d38edcc2d874e23b4f9f2c893ffaac22e4df3b captures the structural row discriminant once, so a changing getter cannot switch a Cartesian export record to a radial one; it adds one regression and permanently includes the independent CSV roundtrip in extended quality. The actual generated SourceData instances are privately recognized, avoiding a second per-row copy/validation. Structural providers remain trusted synchronous adapters, not untrusted executable code sandboxes.

CSV yields a header followed by complete record chunks, default 256 data rows, configurable 1..4096. Text is quoted and escaped, CRLF terminates records, null/absent fields are empty. Default conservative formula protection prefixes suspicious text cells with an apostrophe; numeric negative values remain numeric. Raw mode intentionally preserves unmodified text for trusted consumers. Protection is not a guarantee against every spreadsheet interpreter. Malformed structural numeric and ordinal fields are rejected rather than interpolated as unquoted text. Chunk size is bounded in rows, not bytes, and the library does not automatically write or download files.

Verification:
- 47516788925 and 47516959992: initial source API and source table candidates passed ordinary CI.
- 47517204191: 584 tests on each Node 22/24, strict TypeScript/public consumers, installed tarball and Chromium smoke.
- 47517239487: all 23 extended jobs passed on 0884b1950db9ad0a6b6c889816e5905ee98970fd, including 28 full configured load scenarios, 14 curated mutation checks, both independent numerical/ownership jobs, three engine smoke/demo checks and six sustained browser retention cases.
- Source table unit tests instrument a million-row immutable source: each 25-row page publication reads exactly 25 records; first and last pages have the same fixed-size DOM tree. Source snapshot creation allocates no new column buffer and reads no individual row for that source. This is a bounded access/allocation test, not a universal page latency or memory benchmark.
- Each of Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 passed 15 source-table demo modes (45 total), including hidden items still listed, radial/Cartesian headers, direct entry to page 4000 of 100,000 rows, return to the first page, full-source count unchanged by zoom and table removal on closing the disclosure. Existing legend, keyboard/highlight, zoom/reset, theme and resize controls passed; no uncaught page errors.
- 47517298754: independent streamed CSV and strict Python csv.reader on each Node 22/24. 1,000,001 Cartesian records, 65,579,068 UTF-8 bytes, 3,908 yielded chunks including header; six radial records across protected/raw modes. All tested numeric values roundtrip bit-for-bit to binary64, including subnormals, maximum finite values and signed zero. Multiline/quoted/Unicode text, visibility, missing fields, formula-protection text alteration and original indices verified. Producer awaits sink backpressure; parser iterates records rather than collecting the whole large CSV. No claim of measured peak process memory or universal spreadsheet compatibility.
- 47517540344: final production revision repeated both independent arithmetic (30,008/30,008), CSV roundtrip and ownership probes on Node 22 and 24. All 92 tracked binding objects collected with 14 retained handles and 35 stale callbacks, including source table old/new snapshots and columns; all 16 engine objects collected.
- Final ordinary check 47517520319 covers the last adapter discriminant regression, strict type consumers, installed package and Chromium smoke. Final full extended matrix was run before that narrowly scoped adapter change; independent CSV/ownership and ordinary CI were repeated afterward. The long-lived Chromium retention fixture still exercises navigator/highlight and renderers, not sustained source-table publication. Source-table ownership is tested independently in the V8 binding release probe. Manual screen reader and broader device/RTL testing remain unverified.

Reproduce the independent CSV roundtrip with npm ci, npm run build, mkdir -p /tmp/plotjs-csv, node scripts/source-csv-probe.mjs /tmp/plotjs-csv, python3 scripts/source-csv-oracle.py /tmp/plotjs-csv. The extended workflow performs this in a runner temporary directory. No npm publication, stable-release designation or WCAG certification. The public additions do not change existing renderer/engine interfaces. Remaining priorities: independent review of new public contracts, actual assistive-technology testing, stable API compatibility policy, naming/publication decisions, and known dense SVG performance limitations.


# Integrated alpha.73 decimal linear ticks

Commit 3cb0b1d7651e32b3cd0a7e5e4d326ebf1909debb adds opt-in bounded decimal linear tick grids without changing domains or geometry. Initial ordinary workflow 47519472419 passed all 593 unit tests but failed the exact runtime export allowlist, which was corrected before integration. Final ordinary workflow 47519598751 passed both Node 22 and 24, strict TypeScript, 593 tests, installed package checks (44 runtime exports, four entry points, three type consumers) and Chromium smoke including Canvas/SVG nice-tick parity. Unit coverage includes 3,000 seeded arbitrary binary64 endpoint draws. No full extended matrix or separate performance benchmark was run for alpha.73.

# Alpha.74 UTC calendar ticks

See [the calendar contract](calendar-ticks-contract.md) for the deterministic selection policy, supported intervals and fallback. The implementation uses exact fixed-grid ordinal counting and Gregorian month/year boundaries, with no change to default time ticks or geometry. The test suite includes an independently calculated Gregorian civil-day oracle across signed and extended years, seeded Date-range cases and real browser parity. Verification results are tracked by the CI workflow for the candidate.


# Integrated alpha.74 UTC calendar ticks

Commit e995fcbbb7d23197a8ecb50737979d3de28c3b59 and ordinary workflow 47520079833 passed Node 22 and 24, 599 unit tests, strict compilation, installed package (45 runtime exports, four entry points, three type consumers) and Chromium smoke including calendar Canvas/SVG parity. Tests compare month/year boundaries with independent Gregorian integer civil-date calculations and include 2,500 seeded time ranges. No extended matrix or separate performance benchmark was run for alpha.74.

# Alpha.75 measured axis-label density

See [label layout](axis-label-layout-contract.md). Opt-in per-axis interval scheduling and Canvas TextMetrics preserve tick/grid geometry, use explicit measurement callbacks and do not change insets. Tests cover interval-selection optimality, measured density, orientation, retained SVG invalidation, invalid callback failure and actual browser label boxes. Candidate CI records the verification results.


# Integrated alpha.75 measured axis-label density

Commit e927da3d298a1182b31c998ff85751c99a2fe14a passed ordinary workflow 47520858578 on Node 22 and 24, 607 unit tests, strict compilation, installed package (46 runtime exports, four entry points, three type consumers) and Chromium smoke. The tests include 150 exhaustive small-axis interval-scheduling comparisons, retained SVG visibility invalidation and actual SVG text bounds in a controlled font fixture. No full extended matrix or separate performance benchmark was run for alpha.75.

# Alpha.76 automatic insets

See [label layout and insets](axis-label-layout-contract.md). Automatic insets are optional, conservative floors-plus-reservations using all candidate label metrics and existing secondary offsets, followed by final projection and one geometry build. Tests compare against manual final-layout scenes, check measured edge containment and callback counts, exercise cache invalidation and failure atomicity, and verify browser bounds in Chromium. Candidate CI records the actual results.


# Integrated alpha.76 automatic insets

Commit 27e61d0b71c259e6c6b30fc374ba6510339acf22 passed ordinary workflow 47524585194 on Node 22 and 24, 614 tests, strict compilation, installed package (46 runtime exports, four entry points, three type consumers) and Chromium smoke. Initial candidate 47e9609638c62ab855912b677912540248fecf09 failed a test incorrectly expecting a positive 4-pixel plot width to be rejected; the final test checks widths below/equal to the required insets and a valid one-pixel plot. Includes 150 seeded final-layout and containment comparisons, exact callback counts and cache invalidation. No full extended matrix or separate performance benchmark was run for alpha.76.

# Alpha.77 measured axis spacing and corner avoidance

See [label layout and insets](axis-label-layout-contract.md). The optional policies reserve secondary bands in declaration order and resolve perpendicular measured label conflicts in favor of logical X. Tests cover manual equivalence, explicit floors, randomized rectangular conflicts, unchanged tick/geometry contracts, transactional updates and browser label bounds. Candidate CI records actual results.


# Integrated alpha.77 axis spacing and corner avoidance

Commit 8c57ae4750debbe7463745b475a2f3fcc645e1fe passed ordinary workflow 47525423235 on Node 22 and 24, 620 tests, strict compilation, installed package (46 runtime exports, four entry points, three type consumers) and Chromium smoke. The tests include 180 seeded measured axis layouts and actual SVG bounds. No full extended matrix or separate performance benchmark was run for alpha.77.

# Alpha.78 layout-aware wheel correction

See [viewport contracts](viewport-contract.md). The optional layout preview shares final axis construction but skips projected geometry/hits. The bounded solver preserves the original zoom factor and evaluates predicted range-dependent anchor error before one controlled publication. Tests cover real automatic inset changes in both orientations, log/time/category coordinates, repeated and unreachable proposals, strict validation, cancellation, reentry and actual Chromium wheel behavior. Candidate CI records actual results.


# Integrated alpha.78 layout-aware wheel correction

Commit fa758a2789072736bbca232c09f5ad2c95753545 passed ordinary workflow 47528520230 on Node 22/24, 627 tests, strict compilation, installed package (48 runtime exports) and Chromium smoke. No full extended matrix or separate performance benchmark was run for alpha.78.

# Alpha.79 prepared viewport layout

See [viewport contracts](viewport-contract.md). The prepared session captures only reusable layout metadata and value-axis measurements, with one lazy predictor per changed wheel gesture. Tests compare against fresh layout previews for all four axis kinds, both orientations and layout policies, instrument callbacks and source access (including a million-row stacked pair), verify immutable snapshot semantics and lifecycle rejection, and exercise the browser gesture. Candidate CI records actual results.


# Integrated alpha.79 prepared viewport layout

Commit 93ba8d9da5859aaa148c396db4e1834bb54fd622 and ordinary workflow 47529166077 passed Node 22/24, 635 tests, strict compilation, installed package (49 runtime exports, four entry points, three type consumers) and Chromium smoke. The million-row stacked pair regression blocks public scalar/row access after preparation. Full extended quality and separate timing/retention evidence were not part of this original ordinary run.

The dedicated Layout quality workflow adds a reproducible paired benchmark and an isolated forced-GC ownership probe. It does not change library behavior or publish a package. See [viewport contracts](viewport-contract.md#layout-performance-and-ownership-verification) for methodology; actual measurements are available in workflow logs, not inferred from asymptotic complexity.


# Alpha.80 layout-aware pan correction

See [viewport contracts](viewport-contract.md#layout-aware-drag-correction-alpha80). New tests compare transformed pan with real changing insets and fixed-range behavior, cover exterior pointer anchors, log/time/category axes, bounded and cyclic proposals, 600 seeded affine cases, cancelled predictions, capture lifecycle, prepared per-move reuse and synthetic browser PointerEvent dispatch with capture stubbed (the headless fixture has no active native pointer). Canvas/SVG actual rendered layout parity is exercised in Chromium. Candidate CI and Layout quality record actual results.


# Integrated alpha.80 layout-aware pan correction

Commit b8c0bb07cb62683b17f1ad79de395c62b5d4a425 passed ordinary workflow 47552458802 on Node 22/24, 643 tests, strict compilation, installed package (50 runtime exports) and Chromium smoke. Layout quality 47552458820 passed both runtimes, including ownership and headless layout benchmarks. Native pointer capture is stubbed for synthetic events; real touch gestures and the full extended browser matrix were not verified.

# Alpha.81 axis label rotation

See [label layout and rotation](axis-label-layout-contract.md#explicit-label-rotation-alpha81). Tests cover signed and cardinal rotation, independently transformed corner bounds, all physical sides, 180 seeded layouts, prepared candidate parity, single measurement, unchanged fixed-inset geometry, transform restoration and actual SVG text bounds. Candidate Check and Layout quality record actual results.


# Integrated alpha.81 axis label rotation

Commit 152b31a16482622570d845ebe05cf6efa132b6d1 passed ordinary workflow 47586577573 on Node 22/24, 651 tests, strict compilation, installed package (50 runtime exports) and Chromium smoke. Layout quality 47586577646 passed both runtimes, including ownership and headless layout benchmarks. Full extended Firefox/WebKit matrix was not repeated.

# Alpha.82 grapheme-safe label shortening

See [label layout and shortening](axis-label-layout-contract.md#measured-label-shortening-alpha82). Explicit per-axis unrotated width limits retain full labels and measured display forms. Tests include grapheme boundary cases, 250 seeded monotone width comparisons, bounded measurement work, nonmonotone metrics, impossible width, rotated bounds, prepared previews, atomic rejection and Canvas/SVG literal text. Candidate Check and Layout quality record actual results.


# Integrated alpha.82 grapheme-safe label shortening

Commit 0b65121d51eaff5420c3ed33f1263a4f64a0b900 passed ordinary workflow 47805032224 on Node 22/24, 660 tests, strict compilation, installed package (50 runtime exports) and Chromium smoke. Layout quality 47805032184 passed both runtimes. Full extended Firefox/WebKit matrix was not repeated.

# Alpha.83 adaptive angle and width

See [adaptive label policy](axis-label-layout-contract.md#adaptive-angles-and-width-budgets-alpha83). Tests cover resize-driven angle selection, independent explicit-angle scoring, reference slots and fixed margins, joint shortening/rotation, transposed and named axes, all scale families, prepared parity, callback counts and failure atomicity. Chromium exercises real text bounds and renderer parity. Check and Layout quality record actual results.


# Integrated alpha.83 adaptive angle and width

Commit 2d4d88089bfb196648e86a89b4a527b5a17f8f32 passed ordinary workflow 47806797407 on Node 22/24, 667 tests, strict compilation, installed package (50 runtime exports) and Chromium smoke. Layout quality 47806797387 passed both runtimes. Full extended Firefox/WebKit and dedicated adaptive-angle timing workloads were not repeated.

# Alpha.84 adaptive grid density

See [adaptive tick density](axis-label-layout-contract.md#adaptive-tick-density-alpha84). New tests cover resize, fixed counts, min/maximum density, physical separation after multi-axis reservations, 160 seeded brute-force subset comparisons, extreme domains, named/transposed axes, series padding, prepared previews, adaptive label metric alignment and atomic rejection. Canvas and retained SVG tests check grid path parity and geometry reuse; Chromium exercises actual resize and shared tick arrays. Candidate Check and Layout quality record actual results.


# Integrated alpha.84 adaptive grid density

Commit f45d2e2ace86118fca1ceac4d62db33902b7503a passed ordinary workflow 47809700710 on Node 22/24, 676 tests, strict compilation, installed package (50 runtime exports) and Chromium smoke. Layout quality 47809700574 passed both runtimes. Full extended Firefox/WebKit and dedicated adaptive-angle timing workloads were not repeated.

# Alpha.85 two-touch pinch

See [viewport contracts](viewport-contract.md#two-touch-pinch-navigation-alpha85). Tests cover simultaneous midpoint translation and transformed zoom, all four scale types, changing measured insets in both orientations, 800 seeded affine cases, capture transitions/cancellation, stale prediction and acquisition, third/mixed pointer rejection, prepared ownership and synthetic browser PointerEvents with capture stubbed. Check and Layout quality record actual results.


# Integrated alpha.85 two-touch pinch

Commit da22e49afd43fc7df2eb018d20de5ed30faf8f24 passed Check 47813222853 (692 tests, Node 22/24, strict compilation, installed package, Chromium) and Layout quality 47813222935 (ownership and timing). The audit branch at 985e8ee907e614994b4fbf22855d1257de1068a0 expands targeted mutation testing and launches Extended quality on explicit audit branches without changing alpha.85 library source.

# Alpha.86 narrow affine viewport audit

The former normalized-window regression deliberately accepted no-op on representable [0,1] inside the full signed binary64 range. Recover such narrow affine intervals in exact data coordinates, keeping the previous fast path. A Python Fraction oracle checks 30,005 independent exact endpoint cases (including 10,001 integral time cases); Node tests cover the public solvers. See [viewport contracts](viewport-contract.md#narrow-affine-viewport-recovery-alpha86). Actual run results are recorded by CI.


# Integrated alpha.86 narrow affine viewport audit

Commit b6eb048b9558c0a54beacf23f033ad1ab15e0366 passed Check 47816796859 (697 tests, Node 22/24, strict compilation, installed package, Chromium), Extended quality 47816796888 (25 jobs including 20 targeted mutants, all three browsers and independent affine/viewport rational oracles) and Layout quality 47816796843.

# Alpha.87 narrow logarithmic viewport audit

See [viewport contracts](viewport-contract.md#narrow-logarithmic-viewport-recovery-alpha87). Regression tests cover collapsed full-domain fractions, subnormal and maximum-value local windows, exact boundary retention, large relative translations, virtual wheel anchor residuals, unchanged ordinary normalized zoom and prepared layout parity. The independent Decimal oracle exercises 9,000 public navigation cases with explicit endpoint and width tolerances; two additional targeted mutants exercise local recovery and virtual log-wheel scoring. CI records actual results.


# Integrated alpha.87 narrow logarithmic viewport audit

Commit eb0ea05025dbf96696399cf0d9076b2704986e4f passed Check 47818881891 (704 tests), Extended quality 47818881981 (26 jobs, 22 targeted mutants and 9,000 Decimal navigation cases) and Layout quality 47818881857 on Node 22/24. Decimal endpoint maxima were 1 ULP (local normal), 0 (subnormal), 40 (large zoom), 348 (large pan); no universal transcendental rounding guarantee.

# Alpha.88 affine projection and integral time audit

See [scale contracts](scale-svg-contract.md#affine-projection-precision-audit-alpha88). Regression tests exercise representable underflow/cancellation, opposite-sign and subnormal ranges, monotonicity and strict validation, Date-limit double rounding, exact ordinal ticks, offscreen projection and cached/fresh geometry. Independent Fraction projection and tick-set oracles and a same-process ordinary map benchmark run in Extended quality. Three additional targeted mutants cover underflow, time rounding and offscreen recovery. CI records actual results.


# Integrated alpha.88 affine projection and integral time audit

Commit 4643339a9b5a7c1ff57e31da1fe2c40df3d4880c passed Check 47822612920 (711 tests), Extended quality 47822612811 (27 jobs, 25 targeted mutants, 29,000 exact projection cases and 1,500 time tick sets with 59,629 values) and Layout quality 47822612774. Both runtimes produced bitwise exact oracle matches. The ordinary million-point benchmark reported paired ratios to alpha.87 of 1.0641 on Node 22 and 1.0397 on Node 24.

# Alpha.89 ordinary projection hot path

See [scale contracts](scale-svg-contract.md#allocation-free-ordinary-projection-hot-path-alpha89). Differential tests compare against captured alpha.88 arithmetic, including 12,000 seeded finite-bit configurations, signed zeros, directions, ticks, source tuple ownership and geometry cache parity. The retained underflow mutation targets the specialized finite helper. The updated benchmark compares the preceding two ordinary implementations to the candidate on representative ranges with bitwise parity. CI records actual timings and results.


# Integrated alpha.89 ordinary projection hot path

Commit 0566980c95c379eda390c01b22520eeb1ed06c78 passed Check 47823780746 (716 tests) and Extended quality 47823780809 (27 jobs, 25 targeted mutants and all existing independent numeric oracles). Ordinary projection paired time ratios to alpha.88 were 0.344..0.345 on Node 22 and 0.420..0.427 on Node 24, with bitwise differential parity. Layout quality did not trigger.

# Alpha.90 relative logarithmic projection and inverse

See [scale contracts](scale-svg-contract.md#relative-logarithmic-projection-and-inverse-alpha90). New regression tests cover lost upper-tail coordinates, independent upper physical fractions, subnormal rounding, large exponential shifts, monotone transitions, bounded 32-cycle round trips, immutable endpoint snapshots and cached/fresh/prepared parity. The independent Decimal oracle compares 14,000 selected forward/inverse cases and 600 geometric tick sets with alpha.89 formulas and explicit error budgets. Three targeted mutants check independent upper distances and subnormal combination. A separate million-operation benchmark measures ordinary map/invert. CI records actual results.


# Integrated alpha.90 logarithmic projection

Commit 1de158759d0c52e4c81263ab10c3cedd579c2e63 passed Check 47844446106 (723 tests) and Extended quality 47844445965 (28 jobs and 28 targeted mutants). The Decimal oracle checked 14,000 cases and 19,534 geometric ticks on both runtimes. In the 2,000 upper-tail map cases the old expression lost 1,870 nonzero values; the new expression lost none. A first surviving subnormal mutant was killed by the additional lower-half tie regression in the final commit. Layout quality did not trigger.

# Alpha.91 log exterior projection and navigation residual audit

See [viewport contracts](viewport-contract.md#relative-log-extrapolation-and-unrounded-anchor-residuals-alpha91). Regression tests cover both exterior tails, exceptional quotient/overflow, boundary monotonicity, large-origin wheel/pan/pinch false-zero residuals, oriented exact residual algebra, shared subnormal reconstruction and cached/FIFO/fresh layout parity. The new independent oracle compares exterior log projection against Decimal and rational residuals against Fraction. Three additional targeted mutants exercise the exterior origin, residual rounding and shared reconstruction. CI records actual results.


# Integrated alpha.91 logarithmic exterior projection

Commit 568c4999f711c300256950c41f2fd104b83f87a7 passed Check 47847198575 (730 tests), Extended quality 47847198686 (29 jobs, 31 targeted mutants, 8,000 exterior log projections and 10,000 exact residual cases) and Layout quality 47847198583. All 532 unrepresentable projections rejected, and none of the 2,815 previously lost upper-tail coordinates remained zero.

# Alpha.92 primitive distance precision audit

See [datum-picking precision](interaction-contract.md#exceptional-primitive-distance-and-clipping-precision-alpha92). Regression cases cover almost tangent disks, subnormal positive-gap saturation, rounded rectangle endpoints, wholly clipped rounded bounding boxes, overflowing center distances, annular band boundaries, ordinary/packed/scan/stream parity, custom chart updates and native FIFO scatter. Independent Fraction/Decimal checks verify exact radial rounding and far-edge gaps; three targeted mutations test recovery and clipping. CI records actual results.


The initial alpha.92 candidate passed the independent primitive arithmetic oracles but exposed three stale or platform-specific test expectations: an old circle-overflow rounded value, a rectangle reference using the rounded far edge as the exact endpoint, and an annular fixture assuming one particular V8 hypot rounding. The follow-up test commit uses an independently rounded overflow reference, a separate exact integer-lattice rectangle oracle and a host-independent annular residual check. No implementation relaxation is made to pass these tests.


# Integrated alpha.92 primitive distance precision

Commit f7fa51a4a06eae1aa43703d9716653639904c752 passed Check 47851263775 (738 tests), Extended quality 47851263719 (30 jobs and 34 targeted mutants). The independent exceptional-distance oracle checked 12,014 radial cases and 9,000 rectangle gaps bitwise on both runtimes. Layout quality did not trigger.

# Alpha.93 sector angular and radial-edge precision

See [sector picking precision](interaction-contract.md#sector-angular-and-radial-edge-precision-alpha93). New regressions cover rounded atan2 boundary displacement, wrap seams and major intervals, finite distance after overflowing center subtraction, finite radial segment endpoints, exact observed ray predicates and segment rounding, narrow sweeps and generated radial scene/index parity. The Fraction/Decimal oracle independently verifies exact determinant signs and finite-segment rounding on selected binary64 operands; three targeted mutations test angular classification, segment clamping and exceptional recovery. CI records actual results.


# Integrated alpha.93 sector angular and radial-edge precision

Commit 2babfbca3e75eef77589de5b6264c63e91bed227 passed Check 47863117874 (745 tests), Extended quality 47863117393 (31 jobs, 37 targeted mutants). The independent ray/segment oracle checked 12,008 exact cases on both runtimes. Layout quality did not trigger.

# Alpha.94 exact geometry hot path

See [datum-picking precision](interaction-contract.md#exact-distance-arithmetic-hot-path-alpha94). Four regressions cover zero dyadics across numerical consumers, exact scalar radial reductions, unit cardinal segment interiors and adjacent-encoding midpoint ties. Add 4,000 axis-aligned radial and 4,000 cardinal segment cases to independent exact oracles. The paired benchmark compiles actual alpha.93 from its pinned Git revision, compares all inputs before timing, and records representative kernel and spatial-index query costs. CI records actual results.

# Alpha.95 rounded grid query window

See [hit-grid policy](hit-cache-contract.md#rounded-distance-candidate-admission-alpha95). New regressions compare ordinary, packed and FIFO queries with forced reverse scans at independently rounded cell and tolerance boundaries, across signs, axes, exponent ranges, points, rectangles, disks and sectors. Include nonzero draw-order ties, unchanged acceptance at a smaller tolerance, full-domain tolerance and immutable FIFO transition parity. Two targeted mutants remove the margin and reduce it to a single epsilon. CI records actual results.

# Alpha.96 shared radial boundaries

See [radial contracts](radial-contract.md#shared-encoded-sector-boundaries-alpha96). New regression tests exercise exact internal endpoint continuity, a rounded-up terminal subtraction, subnormal and small leading slices next to dominant values, the full-ring sentinel, hidden/zero rows, seeded extreme proportions, renderer geometry metadata and standalone/engine hit parity. Four targeted mutations exercise the carried endpoint, sentinel guard, conservative rounding and the exact binary64 predecessor. A tiny-angle regression demonstrates why subtracting an estimated half-ULP can stall close to the normal/subnormal transition. CI records actual results.

The initial alpha.96 Check exposed one obsolete bitwise relative-sweep expectation in the visibility suite. It now asserts the independently planned absolute one-third boundary, exact encoded shared endpoint, unchanged hidden rows and complete turn; the visibility contract is not relaxed.

# Integrated alpha.95 rounded grid query window

Commit d2c6da9626f97d08aba0c142b06ce98febcc2d2e passed Check 47890225931 (753 tests on Node 22/24) and Extended quality 47890226060 (32 jobs). Master advanced by fast-forward after the complete matrix passed.

# Alpha.97 subnormal leading radial weights

See [radial contracts](radial-contract.md#subnormal-leading-radial-weights-alpha97). New regressions use an independent integer subnormal-lattice oracle with exact integer dominant totals, leading normalization underflow, cumulative invisible weights, hidden and zero rows, nonzero subnormal origins, normal-range handoff and ordinary scene/engine parity. Targeted mutations reintroduce the intermediate normalized rounding and drop the recovered prefix at handoff. CI records actual results.

# Integrated alpha.96 shared radial boundaries and alpha.97 leading weights

Alpha.96 commit 3aa94aad556ec505f70d6a46ed8bc1daf24949cd passed Check 47892502410 (759 tests) and Extended quality 47892502292 (33 jobs). Alpha.97 commit b1a6a10951bdf159054018cabdb9ca203199a101 passed Check 47894339838 (764 tests on Node 22/24) and Extended quality 47894339834 (34 jobs). Master advanced without a force update after both complete matrices passed.

# Alpha.98 certified radial angular index

See [datum-picking contracts](interaction-contract.md#certified-radial-angular-lookup-alpha98). Regression tests compare the new radial index and public/engine queries against forced complete scans, certify exact ordering across the half-turn and closing seam, check later ties and atan2-hidden displacements, instrument logarithmic geometry reads, reject altered geometry, and cover lifecycle/validation. Targeted mutations check shared-ray tie ordering, seam precedence, certificate continuity and nonzero fallback. The extended matrix records paired unchanged-grid versus radial construction and query timings on 512, 8192 and 32768 sectors. Actual results are recorded by CI.

# Integrated alpha.98 certified radial angular index

Commit d350f1f4f29d1f950e7360bc7e0dfa9dc69f806a passed Check 47909551875 (769 tests, Node 22/24) and Extended quality 47909551767 (35 jobs). At 32768 sectors the paired interior time ratios versus the general grid were 0.001162 (Node 22) and 0.001202 (Node 24), with exact query parity. Nonzero-distance fallback ratios were 1.048 and 1.057 respectively. Master advanced without force after the completed matrix.

# Alpha.99 shared-edge radial nearest sweep

See [datum-picking contracts](interaction-contract.md#shared-edge-radial-nearest-sweep-alpha99). New regressions compare complete-scan results at exact tolerance neighbors, remote near-center ties, extreme scales, major terminals and hidden rows; count the shared-edge computations and verify committed/standalone lifecycle parity. Targeted mutations check later ties, shared distance reuse, stale edge invalidation and radial-band admission. The extended matrix records the paired benchmark against compiled alpha.98. CI records actual results.

# Integrated alpha.99 shared-edge radial nearest sweep

Commit 575e3f70620b3f541e5ae543c5489b4e5f1adb33 passed Check 47921448245 (775 tests, Node 22/24) and Extended quality 47921448264 (36 jobs). The original candidate's platform-specific remote-sector ordinal assertion was replaced by independent per-sector minimum/tie discovery. All four new targeted mutants were killed after this correction. Master advanced without force.

# Alpha.100 conservative annular miss rejection

See [datum-picking contracts](interaction-contract.md#conservative-annular-miss-rejection-alpha100). Regression tests compare the new radial guard with the complete scan at finite tolerance boundaries, near half-unit rounded subtraction, exponent extremes, near-tangent and seeded normal-scale queries, and update failure/hidden/major terminal cases. Instrument zero geometry reads for proved misses and full fallback at extreme scales. Three targeted mutations remove rejection, remove its safety margin or remove the scale gate. The paired benchmark compiles actual alpha.99 and verifies identical outputs before measuring separate far-miss and accepted workloads. CI records actual results.

The initial implementation passed 780 ordinary tests on both Node 22/24 and all three new targeted mutants. Paired miss workloads demonstrated constant-time rejection; short interior samples showed variable overhead, motivating the equivalent early nominal-gap gate before computing the scale. Final run evidence is tracked separately.

# Integrated alpha.100 annular miss rejection

Commit ee65509a97c5a545485be0a010f1fe3b18007176 passed Check 47931836212 (780 tests on Node 22/24) and Extended quality 47931835400 (37 jobs). All three targeted mutants were killed. At 32768 sectors the paired hole-miss ratios against alpha.99 were 0.00003995 (Node 22) and 0.00004786 (Node 24), with identical outputs. Interior ratios at that size were 0.985 and 1.002 respectively. Master advanced without force.

# Alpha.101 angular-range rejection

See [datum-picking contracts](interaction-contract.md#conservative-angular-range-rejection-alpha101). Six new regressions test accepted hole/exterior read bounds, dense rounded ties in a protected range, the nearer boundary and a later tie across a split, complete near-center/extreme-scale fallback, normal-scale differential queries and lifecycle parity. Previous shared-edge instrumentation now deliberately exercises the near-center linear path. Three targeted mutations disable range rejection, discard the protected interval or use the farther boundary. The paired benchmark compiles actual alpha.100 and checks every output before timing. CI records actual results.

# Integrated alpha.101 angular-range rejection

Commit a2302e55b06dc4ac7d82d44ea5e40d5b5f4a560d passed Check 47937340673 (786 tests, Node 22/24) and Extended quality 47937340745 (38 jobs). At 32768 sectors the paired hole/exterior ratios against alpha.100 were 0.003364/0.002829 (Node 22) and 0.004676/0.003849 (Node 24), with identical query results. Master advanced without force.

# Alpha.102 rounded full-turn Canvas admission

See [radial contracts](radial-contract.md#rounded-full-turn-canvas-admission-alpha102). Generated near-full partial sectors at several nonzero origins exhibit a stored sweep below TAU but a reconstructed end-start equal to TAU. New Canvas and SVG command tests and real-browser checks verify the split midpoint, connected inner/outer winding, preserved true full turns, hole/interior rendering and hit provenance. Two targeted mutations remove the exceptional split or its reversed inner segment. CI records actual results.

# Integrated alpha.102 rounded full-turn Canvas admission

Commit 5cc254a64f964d29a02292e69621d6063c2d7bcb passed Check 47938551724 (788 tests on Node 22/24) and Extended quality 47938551721 (39 jobs). Both targeted mutations were killed; all three real-browser compatibility jobs passed. Master advanced without force.

# Alpha.103 shared explicit radial directions and represented anchors

See [radial contracts](radial-contract.md#shared-explicit-radial-directions-alpha103). Regressions cover exact and wrapped cardinal directions, observed noncardinal reduction, explicit Canvas and SVG geometry, the generated thin cardinal midpoint and unrepresentable midpoint loss. Existing near-full renderer expectations now use the documented shared reduced-angle endpoint convention. Four targeted mutants remove cardinal canonicalization, bypass shared Canvas/SVG points, or omit local sector anchor admission. CI records actual results.

The initial targeted mutation run killed the three direction/renderer mutants; the marker mutant used a statically unreachable short circuit and failed TypeScript discriminant narrowing. The mutation now compares the nonnegative primitive distance against zero with the wrong inequality, preserving valid typing and requiring the anchor regression to reject it. No production source changed in this test-harness correction.

# Alpha.104 stable SVG circular arc subdivision

See [radial contracts](radial-contract.md#stable-svg-circular-arc-subdivision-alpha104). A numerical reproduction at center (200, 200), radius 184, start angle 5.477052632268445 showed a half-circle endpoint conversion center error of approximately 4.34e-6 logical pixels, compared with approximately 9e-14 or less for the split quarter arcs in the same binary64 model. The new independent conversion regression checks many noncardinal origins, full/partial pie and donut paths, radius correction, chord separation, winding and center accuracy. Existing SVG command expectations and native near-full/half-ring browser checks are updated for the intentional subdivision. Two targeted mutations restore long partial arcs or omit a full-circle quarter. CI records actual results.

# Integrated alpha.103 and alpha.104 radial renderer corrections

Alpha.103 commit 0598be2e052ebe3a73f75e5a25540a317c21f338 passed Check 47941450268 (793 tests) and Extended quality 47941450311 (40 jobs). Alpha.104 commit 0123897c1b107719c428b3d94cd2bb5dd63e1cd9 passed Check 47942322523 (794 tests on Node 22/24) and Extended quality 47942322527 (41 jobs). All targeted mutations and Chromium, Firefox and WebKit checks passed. Both master integrations advanced without force.

# Alpha.105 local SVG radial coordinates

See [radial contracts](radial-contract.md#local-svg-radial-coordinates-for-small-displaced-radii-alpha105). A generated full donut with ratio 2^-60 at ordinary chart size loses all four absolute inner endpoints on the center lattice, while an extreme aspect-ratio generated ring can lose one complete coordinate direction. New tests verify distinct local quarter endpoints, original inner/outer radii, opposite winding, independent center reconstruction, common partial-sector seams, translated pie closure, and ordinary/local update transitions. Native browser checks inspect local path parsing and interior fill, without asserting subpixel hole rasterization. Targeted mutations disable local admission or remove the translation. CI records actual results.

Retained renderer coverage additionally compares fresh and incremental DOM trees through exceptional/ordinary basis transitions, resizing, hiding rows and switching the radial kind. The native browser regression inspects local contour serialization and queries ordinary annular interior in local coordinates; it does not claim to magnify or rasterize the tiny hole.

# Integrated alpha.105 local radial SVG coordinates

Commit f53f7ad059025cfb7cf9bf5c4007f01291978bbb passed Check 47944642919 and Extended quality 47944642811 (42 jobs), including retained radial SVG transitions and local-coordinate mutations. Master advanced without force.

# Alpha.106 exact radial radius fitting

See [radial contracts](radial-contract.md#fitting-the-represented-radial-center-to-exact-plot-bounds-alpha106). The previous nominal half-span can exceed an exact clearance at its rounded center, including odd subnormal spans. New regressions verify maximal fitting radius on an independent integer lattice, exact and rounded edge constraints, ordinary geometry, hidden rows, provenance and atomic invalid updates. A Python Fraction oracle checks independently derived binary64 centers, downward radius rounding and rejection over subnormal, random-inset and extreme aspect-ratio layouts. Targeted mutations omit fitting, drop the exact far-edge residual or round the exact clearance to nearest. CI records actual results.

# Integrated alpha.106 exact radial radius fitting

Commit 99adbf29befc27e5af2c10f0571102e5d19e1d67 passed Check 47946385586 (803 tests, Node 22/24) and Extended quality 47946385643 (43 jobs). Both independent radial layout oracles verified 13,352 layouts with exact binary64 parity, including 7,495 corrected radii and 2,399 expected rejections. All three targeted mutants were killed. Master advanced without force.

# Alpha.107 exact closing radial boundaries

See [radial contracts](radial-contract.md#exact-closing-radial-boundaries-alpha107). A concrete [1, 2^-53] fixture formerly gave the first sector the full-turn sentinel although the exact first endpoint at zero origin is one encoding below TAU. Regressions compare exceptional tail boundaries with independent integer-lattice rounding, verify direct absolute rounding, hidden/zero accumulation, handoff and lifecycle. Python Fraction independently constructs the absolute boundaries and encoded sweeps for dominant-plus-small-tail cases. Targeted mutations disable exact-tail admission, discard the raw prefix, or restore intermediate offset rounding. CI records actual results.

The initial targeted baseline passed all exact-tail rounding regressions but exposed an incorrect lifecycle test expectation at the positive-axis closing seam. The later recovered slice owns that closed boundary; the test now separately asserts seam precedence and interior ownership. Production source is unchanged in the correction.

# Integrated alpha.107 exact closing radial boundaries

Commit 0bc237f662311cb6dc54a916f51f4b6ad97664d9 passed Check 47948690218 (808 tests on Node 22/24) and Extended quality 47948690174 (44 jobs). Both independent oracle jobs verified the exact-tail reference, and all three targeted mutations were killed. Master advanced without force.

# Alpha.108 exact raw-total leading boundaries

See [radial contracts](radial-contract.md#raw-total-exact-leading-radial-boundaries-alpha108). Reproduced an upward subnormal tie caused by the old observed normalized denominator and a separate origin addition error near the normal/subnormal transition. The new leading kernel shares exact raw-weight partitioning with the tail and rounds the absolute endpoint directly. Updated independent lattice tests include the entire raw denominator and origin, and the handoff test crosses the expanded threshold before an ordinary nonfinal row. Three additional regressions cover denominator ties, absolute rounding and normal small fractions. Python Fraction checks independent leading fixtures with the dominant weight last. Targeted mutations check the raw denominator, absolute rounding, and the existing normalized-replay/handoff defects. CI records actual results.

The initial targeted baseline showed that the exact absolute endpoint in the normal/subnormal transition fixture is unreachable as a binary64 start-plus-sweep sum. The stored boundary must be the lower reachable encoding, as already specified by alpha.96. Corrected the regression to verify that exact predecessor rather than requiring the planned endpoint itself. No production code changed.

# Integrated alpha.108 exact raw-total leading boundaries

Commit 4e22453497b4c0f06ab324297e27ce4aa6e93aea passed Check 47950039726 (811 tests on Node 22/24) and Extended quality 47950039643 (45 jobs). Both leading and closing Fraction references passed on Node 22/24; existing and new targeted mutations were killed. Master advanced without force.

# Alpha.109 whole-scene exact skewed boundaries

See [radial contracts](radial-contract.md#whole-scene-exact-boundaries-for-skewed-weights-alpha109). An independent model compared 4480 three-weight combinations at seven origins: 367 intermediate planned intervals collapsed in the ordinary path despite distinct exact rounded endpoints, and 151 ordinary intervals advanced when exact rounded endpoints coincided. Regression cases cover both outcomes, mixed exponent scales and hidden-row exclusion from admission. The former leading and closing exceptional modes are unified into one exact raw-total/prefix kernel; obsolete handoff mutations are replaced by five whole-scene admission, denominator, absolute rounding, prefix and visibility mutations. The existing independent leading/tail oracles remain and the new mixed Fraction reference checks all boundaries in its skewed cases. The paired full-scene and boundary-kernel benchmark records the cost versus actual alpha.108, with exact balanced scene parity. CI records actual results.

# Integrated alpha.109 whole-scene exact skewed boundaries

Commit d79c985dd34f4a952eb9635787800eaeaf47b70f passed Extended quality 47951192107 (44 jobs), including all independent Fraction oracles and five exact-boundary mutations. Check 47951192145 initially passed all 814 tests and package validation on both Node 22/24, but its Node 22 Chrome process timed out (exit 124). Retried the failed job; attempt 2 completed successfully with the same commit. Master advanced without force.

# Alpha.110 fixed-lattice exact radial quotient

See [radial contracts](radial-contract.md#fixed-lattice-exact-radial-quotient-alpha110). The prototype matched the previous exact dyadic implementation on 44,334 boundaries. The production implementation keeps a fixed-exponent numerator and caches the exact binade threshold/quantum; generic quotient arithmetic is unchanged. New tests compare midpoint ties, subnormal and normal carries, repeated zero increments, wide exponent jumps and seeded sequences against an independent integer-lattice oracle. Updated existing exact-boundary mutations and three new targeted rounding-scale mutations retain coverage. The paired benchmark compiles alpha.109, verifies full scene and per-boundary parity, and reports separate exact kernel and scene times for ordinary, skewed and wide-exponent datasets. CI records actual results.

# Integrated alpha.110 fixed-lattice exact radial quotient

Commit 170a8a1376437b9c2f85a4b33a1c8bfc62cb0db7 passed Check 47953312558 (817 tests, Node 22/24) and Extended quality 47953312735 (45 jobs). The independent leading, tail and mixed radial references covered 182,859 encoded intervals without bitwise disagreement. The paired alpha.109 kernel benchmark verified every exact boundary and all three full-scene workloads; at 32768 rows the Node 24 exact skewed kernel went from 27.49 to 13.13 ms and the wide-exponent kernel from 163.80 to 30.66 ms. Ordinary scene timing varied. Master advanced without force.

# Alpha.111 exact ambiguous LTTB ranking

See [sampling contracts](sampling-contract.md#exact-ambiguous-lttb-ranking-alpha111). After reviewing the fixed-lattice radial kernel, admission and shared angular index/rendering contracts, the next identified numerical issue was LTTB normalization collapse. A segment with endpoints y=-MAX and y=MAX and two candidates at the same x with y=0 and y=1 gives equal rounded normalized areas but different exact determinants. New regression and independent Fraction checks compare exact original row selection, including true earliest ties, raw finite exponents, collinear neighbors and gaps. Four mutations cover ambiguous fallback, inclusion of near candidates, anchor subtraction and exact tie precedence. The benchmark compiles alpha.110 and records ordinary signal, constant, collinear and extreme-scale selection timings separately; selection changes are intentional where exact ranking differs. CI records actual results.

The first alpha.111 candidate (66b53e4135918ab393925a8656f875eeb7eac4cd) passed both 821-test primary checks and all 46 extended jobs. Its Node 24 Fraction oracle checked 2,508 datasets, 89,992 input rows and 61,434 selected rows with exact selection. The paired million-row benchmark recorded 44.40 -> 45.26 ms for the ordinary signal, 37.18 -> 433.12 ms for collinear integral data, 32.87 -> 12.79 ms for constant-axis data, and 118.87 -> 571.58 ms for extreme finite inputs; exact ranking changed 904 extreme selections. The collinear regression motivated the second candidate's certified safe-integer sums/products and one-way exact promotion. Added five direct ranking regressions and four mutation witnesses covering admission, both overflow guards and incumbent preservation. No claim is made that the old approximate extreme selection can be recovered without its inaccuracies.

# Integrated alpha.111 exact LTTB selection

Commit e4bba5d3088826ea67e42f8eb0037dea17a85542 passed Check 47959841406 (826 tests, Node 22/24) and Extended quality 47959841393 (47 jobs), including both independent Fraction selector runs (2508 datasets, 89992 input rows, 61434 selected rows) and eight targeted mutations. The certified integer lane reduced the earlier million-row integral-collinear exact path from approximately 433 ms to approximately 94 ms on Node 24 (separate CI runs, not a paired measurement). The paired alpha.110 benchmark still showed a material cost on extreme coordinates. Master advanced without force.

# Alpha.112 shared integer-lattice LTTB determinant

See [sampling contracts](sampling-contract.md#shared-integer-lattice-determinant-ranking-alpha112). An independent integer-lattice prototype checked 24,000 signed wide-exponent candidate decisions without disagreement. The production ranker caches the anchor offset, shares a nonincreasing exponent across terms and incumbent, and uses compact exact integer-coordinate representations. Three additional regressions and targeted mutations check incumbent/offset rescaling and sign, including transitions from the safe-integer lane. The Fraction oracle is unchanged; the paired benchmark compiles alpha.111 and checks exact selection parity before timing all workloads, including fractional collinearity. CI records actual results.

The initial alpha.112 mutation run exposed an obsolete performance witness: disabling the safe-integer ranking lane still avoided DataView reads because exact integral coordinates now use compact BigInt conversion. The test now independently counts explicit BigInt conversions and binary64 decoding, requiring zero of both in the certified integer lane. The production implementation is unchanged in this test correction.

# Integrated alpha.112 release-readiness audit

The integrated candidate [654e55e](https://github.com/Shelamkoff/plotjs/commit/654e55eb27b9dc692741398023eb148eed115aef) includes segmented ring snapshots, exact cached visible counts, native fragmented contour FIFO extension, compact contour hits, detached streaming-grid seeds and commit-scoped hit cache ownership. The preceding strict lifecycle probe checked isolated and combined segmented workloads on Node 22 and 24 (14 scenarios, all collected; no retries needed) at revision 2befa6d. The full audit also runs the current combined probe independently on both versions.

| Gate | Recorded result |
| --- | --- |
| [Check on master](https://github.com/Shelamkoff/plotjs/actions/runs/48194930982) | 979/979 on Node 22 and 24; strict build/types, installed package, Chromium smoke |
| [Check on identical audit ref](https://github.com/Shelamkoff/plotjs/actions/runs/48194993904) | success |
| [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48194993949) | 101/101 jobs: one validated plan, 82 mutation groups (269/269 curated mutants), two independent-oracle jobs, seven load shards, three browser compatibility/demo jobs, six browser-retention jobs |
| [Ring segmented snapshots](https://github.com/Shelamkoff/plotjs/actions/runs/48194931000) | success |
| [Ring snapshot quality](https://github.com/Shelamkoff/plotjs/actions/runs/48194931029) | success |
| [Ring columnar ingestion](https://github.com/Shelamkoff/plotjs/actions/runs/48194931017) | success |
| [Renderer quality](https://github.com/Shelamkoff/plotjs/actions/runs/48194931094) | success |
| [Canvas frame reuse audit](https://github.com/Shelamkoff/plotjs/actions/runs/48194931043) | success |
| [Canvas public prefix quality](https://github.com/Shelamkoff/plotjs/actions/runs/48194931080) | success |

The 101-job result was verified across both pages of the run's job listing. No failed, skipped or cancelled jobs were counted as passes. Curated mutation coverage is not a whole-library mutation score. Runtime versions and pinned browser workloads are scoped to their CI environments. The package remains private alpha.112. Subsequent documentation-only changes describe this evidence without attributing unexecuted tests to their own commit. Manual assistive-technology review, the stable compatibility policy, package name and publication authorization remain outstanding.

# Integrated interaction, accessibility and public API candidate

The candidate [56fee18](https://github.com/Shelamkoff/plotjs/commit/56fee189122c5c57bda5b7a20291f6a707df0ed5) passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48199447513): 991/991 tests on Node 22 and 24, strict TypeScript build and consumer checks, installed package and Chromium smoke. The package check verified four public entry points, 51 runtime names, 118 type-name memberships, 110 source/declaration maps and 293 local documentation links. The conservative declaration graph comparison reported 162 distinct entry/name roots, 165 reachable local declarations and zero differences from the pinned alpha baseline 5a8d251. These are counts of the checked declaration graph, not a complete semantic compatibility proof.

[Interaction and accessibility](https://github.com/Shelamkoff/plotjs/actions/runs/48198637627) passed all six jobs on revision 5a8d251. All three pinned browser engines exercised 15 chart choices each, including native keyboard viewport controls, exact reset, keyboard datum inspection, legend and complete-source pagination. All 39 accessibility scans recorded zero axe violations and no document horizontal overflow; explicit text contrast for the tested controls was 11.913:1. Color-contrast and table-header rules were reported incomplete in some states. Those observations require manual review, not a conformance claim. Both ownership jobs passed, as did all seven interaction/validation mutants. The subsequent API-review changes modify tests, scripts, CI and documentation, not production sources.

The [final integration audit](https://github.com/Shelamkoff/plotjs/actions/runs/48200100791) completed successfully on the dedicated branch pointing to 56fee18. All 103 jobs were present across both job-list pages and succeeded: 84 mutation groups covering 276 curated mutants, seven load shards, two independent-oracle jobs, three browser compatibility/accessibility jobs, six browser-retention jobs and the mutation-plan job. [Check on the identical audit ref](https://github.com/Shelamkoff/plotjs/actions/runs/48200100789) and [Check on the documentation-only successor](https://github.com/Shelamkoff/plotjs/actions/runs/48200285289) both passed. The [release checklist](release-checklist.md) separates this completed automated evidence from manual/publication decisions.

The independent test-quality audit is tracked in [test quality audit](test-quality-audit.md). The historical 276 curated mutation result used the earlier TAP-based classifier; later runs must use the strengthened execution-evidence gate before being described as reverified. A prior green result does not itself prove that every mutation failed a real witness.


# Integrated alpha.113 collinear LTTB shortcut

The integrated alpha.113 candidate [`2e8a6d6`](https://github.com/Shelamkoff/plotjs/commit/2e8a6d621c86afef3623b06d63534aaec177b50a) passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48682774569) (1335/1335 tests on both Node 22 and 24, exact public declaration/API checks and package installation), [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48682774637) (216/216 jobs including 197/197 mutation groups, 596 curated IDs, numerical oracles, seven browser-load shards, six retention workloads and all three browser compatibility jobs), and [Ring segmented snapshots](https://github.com/Shelamkoff/plotjs/actions/runs/48682774625) (5/5 jobs). The independent LTTB oracle checked 2778 datasets, 153619 input rows, 65811 selected indices and 5556 ring-storage comparisons on each runtime, all exact. The corrected witness distinguishes endpoints that admit the eighth-unit lattice from endpoints on a coarser lattice; no production change was needed after the integration commit. The five added collinearity mutants were killed.

The paired LTTB benchmark uses pinned alpha.112 `30840dd`. For one million rows on Node 22, median times (ms) were: integer collinear 91.14 → 24.93, fractional collinear 355.32 → 28.56, ordinary signal 41.31 → 39.96, late perturbation 356.34 → 370.75, constant axis 12.71 → 12.59, extreme finite 472.41 → 468.36. On Node 24 the corresponding paired ratios were 0.255, 0.086, 1.015, 1.100, 1.000 and 1.008. All selected indices were identical. The late-rejection overhead and the separate 100k extreme workload variability are documented tradeoffs, not universal speedups.

The earlier diagnostic timeout in [Canvas prefix raster audit](https://github.com/Shelamkoff/plotjs/actions/runs/48679408001) was resolved by isolating the same heavy scenarios into individual browser pages and chart-family CI shards, separating navigation from benchmark execution. On [`4adb1d9`](https://github.com/Shelamkoff/plotjs/commit/4adb1d9abfc4f0703133187a445569f4ecc452cc), the [repeat audit](https://github.com/Shelamkoff/plotjs/actions/runs/48774432118) passed all nine jobs. Chromium completed 13 fixtures/312 exact full-buffer comparisons, Firefox 12/288, and WebKit 12/288. All 37 fixtures, all 111 fixture/restore-variant combinations and all 888 ordered frame comparisons were exact, with zero differing pixels and no unstable reference results. Display P3 was exercised in Chromium; the capability probe did not admit it in the tested Firefox and WebKit configurations. No production rendering changes or reductions in workload, repetitions or comparison accuracy were made. The evidence applies to the experimental prefix restoration diagnostic, not to an enabled production optimization or arbitrary host environments.


# Canvas prefix raster diagnostic completion

The [ordinary Check](https://github.com/Shelamkoff/plotjs/actions/runs/48774432140) on the same revision passed 1338/1338 tests on each of Node 22 and 24, across 190 test files, with no failed/skipped/todo/cancelled tests. The exact public API and private alpha.113 package checks passed; the 596-ID mutation catalogue remains unchanged. The [staged Pages check](https://github.com/Shelamkoff/plotjs/actions/runs/48774432134) also passed all 90 browser/viewport/chart selections. The runtime sources, public API and demo remain unchanged relative to the published revision `6637307`. Earlier full mutation and coverage measurements retain their original revision attribution.


# Sequential keyboard journey verification

The [interaction and accessibility run](https://github.com/Shelamkoff/plotjs/actions/runs/48778092572) on `4802de1` passed 6/6 jobs. Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 each completed all 15 interactive chart choices, 13 axe fixtures and three sequential keyboard journeys (desktop Line at 1280 px, 100000-row LTTB at 320 px, Donut at 640 px with 200% root text size). The nine keyboard journeys verified 312 Tab/Shift+Tab transitions (72 reverse transitions included), focus-visible indicators, legend focus preservation after replacement, valid/invalid datum navigation, source pagination and keyboard exit from the source region. All 39 axe fixtures recorded zero violations and no document horizontal overflow; minimum measured solid control and SVG label contrast ratios were 11.913:1 and 13.185:1 respectively. The seven targeted interaction mutants were killed, and both ownership jobs passed. Axe still reported incomplete `color-contrast` and `th-has-data-cells` rules; automated checks do not prove manual screen-reader behavior, actual browser zoom/reflow, contrast in all compositions or WCAG conformance.

The same revision passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48778092536) with 1338/1338 tests on each of Node 22 and 24, 190 files, and [staged Pages verification](https://github.com/Shelamkoff/plotjs/actions/runs/48778092443) with 90/90 chart selections. No runtime source, public contract or demo change was made relative to the published alpha.113 source. Earlier coverage and full mutation evidence retain their original revision attribution.
