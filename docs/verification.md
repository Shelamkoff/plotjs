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
