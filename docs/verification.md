# Local verification: 0.1.0-alpha.1

- Node.js 22.16.0 and TypeScript 5.8.3: strict compilation passed.
- 29 Node tests passed: 18 baseline tests and 11 added regression/feature tests, including 1,000 deterministic randomized scale cases, a mocked Canvas context, extension and lifecycle checks. Baseline tests passed before modifications. The new suite was introduced before production changes and the pre-change run failed; final suite passes.
- Benchmark (`node benchmarks/core.mjs`): one line series, 1000x500 logical pixels, 5 warmups and 25 measured iterations per dataset. Input generation is excluded. p50/p95 milliseconds: 1,000 points 0.56/0.84; 10,000 points 2.10/4.52; 100,000 points 20.16/29.80. This is local scene construction, not actual rendering, browser performance, or a hardware-independent guarantee.
- Chromium 144 browser smoke fixture is provided, including actual scatter/bar interior pixel checks. Headless launch timed out (exit 124); no browser smoke pass is claimed. Firefox/WebKit, visual regressions, mutation testing, coverage instrumentation, bundle-size and browser performance remain unverified.
- MIT license preserved from the target repository; package remains private in npm manifest, no npm release.
