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
