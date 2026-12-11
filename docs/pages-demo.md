# PlotJS demo on GitHub Pages

Public demonstration only; the private npm guard and alpha version remain unchanged. The demo uses synthetic data and the existing Canvas/SVG application without modifying its public API.

## Acceptance

- [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48648994197) on `0cb63a8`: Node 22/24, 1320/1320 tests each, package and API verification, Chromium smoke.
- [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48648201867) on `4c9435e`: 214/214 jobs, including 195 mutation groups covering all 591 curated IDs, independent numerical oracles, three browser engines, seven load shards and six retention workloads.
- [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48648129999) on `4c9435e`: 155/155 jobs, both inventory reports recorded 65 reviewed conditional sites and no unmatched exception candidates. All 55 compiled modules observed.
- The successor `0cb63a8` modifies documentation only. This evidence supports a public alpha demo, not an unrestricted stable release or accessibility conformance.

- [Check on c7a9191](https://github.com/Shelamkoff/plotjs/actions/runs/48652456278): 1323/1323 tests on Node 22 and 24, 188 files, package and API checks passed. [Demo Pages](https://github.com/Shelamkoff/plotjs/actions/runs/48652455980) verified all 15 choices in the staged Chromium site with zero errors and uploaded [artifact 16459437096](https://github.com/Shelamkoff/plotjs/actions/runs/48652455980/artifacts/16459437096). Deployment was skipped, not completed.

## Verified staged candidate (2026-12-10 UTC)

Candidate: [`d4f4151`](https://github.com/Shelamkoff/plotjs/commit/d4f4151372359fc9271a5a748f41bfd9331a5c8b). [Comparison with the audited revision](https://github.com/Shelamkoff/plotjs/compare/4c9435e2e2a17df23744629c6dbb889f2455062b...d4f4151372359fc9271a5a748f41bfd9331a5c8b) confirms that the five intervening commits change only documentation and Pages infrastructure/tests, not runtime sources, dependencies, public declarations or mutation definitions.

| Gate | Completed evidence |
| --- | --- |
| Node 22 and 24 | [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48658310844): 1329/1329 tests on each runtime, 189 files, no failed, skipped, todo or cancelled tests. All 591 curated mutation IDs still admitted in 195 groups. |
| Staged artifact revision | [Demo Pages](https://github.com/Shelamkoff/plotjs/actions/runs/48658311023): exact full source SHA, project-path HTTP serving, all build steps passed. |
| Browser matrix | Same Pages run: 15 choices × 3 engines × 2 viewport sizes = 90 successful chart selections; no script/page errors, positive geometry, matching Canvas/SVG dimensions, no document horizontal overflow. |
| Package preview | [Private release preview](https://github.com/Shelamkoff/plotjs/actions/runs/48658310760): Node 22 and 24 produce repeat-byte-identical tarballs with matching SHA-256 `f58aee6d3d7a8b730ff3bdfccb71ee8d5a9afead7daef22b2c4e449d3feea20a`. Private flag and alpha version unchanged. |

| Engine | 1280 × 960 | 390 × 844 |
| --- | ---: | ---: |
| Chromium 141.0.7390.37 | 15/15 | 15/15 |
| Firefox 142.0.1 | 15/15 | 15/15 |
| WebKit 26.0 | 15/15 | 15/15 |

The [Pages artifact](https://github.com/Shelamkoff/plotjs/actions/runs/48658311023/artifacts/16461522826) was uploaded successfully (327643 bytes, SHA-256 `b3bb772b4612b1b308bbd0073514e6ede109d6d57c013d881fb667ef44d632ba`). This is short-lived CI evidence, not a public deployment. The `deploy` and `verify-live` jobs were skipped by design. Repository Pages remained disabled at the control check. Enable Pages with source GitHub Actions and dispatch the workflow with `deploy` to complete publication.

The runner reported a Node 20 action-runtime deprecation warning for older checkout/setup-node/upload-artifact actions. Jobs ran successfully on the forced Node 24 action runtime. Track action upgrades separately and revalidate the workflow; do not treat this warning as a library runtime failure.

## Build and publish

Run `npm ci --ignore-scripts`, `npm run clean`, `npm run check`, then `node scripts/stage-pages.mjs <new-output-directory> "$(git rev-parse HEAD)"` from the repository root. The staging CLI preserves `demo/index.html` and the relative `../dist/` module paths. It writes a project-root entry page, compiled library, license, `.nojekyll` and a `build-info.json` carrying the supplied full source SHA; it refuses existing destinations, missing public entry modules and malformed SHAs. The CI checks the actual checkout SHA before passing it.

The [Demo Pages workflow](https://github.com/Shelamkoff/plotjs/blob/master/.github/workflows/pages.yml) verifies the package, API and revision and runs the same 15-choice browser smoke against the actual staged artifact served under `/plotjs/` on Chromium, Firefox and WebKit at desktop and mobile widths. The build on master uploads an artifact but does not publish by itself. Deployment is gated on successful build and an explicit manual workflow run. A separate read-only `verify-live` job checks `build-info.json` on the returned public URL (bounded retry for propagation) and runs Chromium at both widths. An HTTP 200 from a different revision is not acceptance. The staged and post-deployment gates have now passed for alpha.113, as recorded below.

Pages is enabled with GitHub Actions as its source. For subsequent publication, open [Demo Pages](https://github.com/Shelamkoff/plotjs/actions/workflows/pages.yml), select Run workflow on `master`, and enable `deploy`. Verify the deployment URL and load the published demo from the normal entry point. The verified public demo is [available here](https://shelamkoff.github.io/plotjs/).

Manual accessibility acceptance remains open as described in [the release checklist](release-checklist.md).

## Alpha.113 consolidation update

The integrated alpha.113 candidate [`2e8a6d6`](https://github.com/Shelamkoff/plotjs/commit/2e8a6d621c86afef3623b06d63534aaec177b50a) passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48682774569) (1335/1335 tests on both Node 22 and 24, exact public declaration/API checks and package installation), [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48682774637) (216/216 jobs including 197/197 mutation groups, 596 curated IDs, numerical oracles, seven browser-load shards, six retention workloads and all three browser compatibility jobs), and [Ring segmented snapshots](https://github.com/Shelamkoff/plotjs/actions/runs/48682774625) (5/5 jobs). The independent LTTB oracle checked 2778 datasets, 153619 input rows, 65811 selected indices and 5556 ring-storage comparisons on each runtime, all exact. The corrected witness distinguishes endpoints that admit the eighth-unit lattice from endpoints on a coarser lattice; no production change was needed after the integration commit. The five added collinearity mutants were killed.

## Published alpha.113 — 2026-12-11 UTC

Public site: [PlotJS demo](https://shelamkoff.github.io/plotjs/). Published commit: `6637307cb951d0db591329ad0ca00c8398453284`.

The [deployment run](https://github.com/Shelamkoff/plotjs/actions/runs/48684877465) completed all three jobs successfully: build, deploy and verify-live. Staging confirmed 90/90 chart selections (15 choices, three pinned engines, two viewport sizes). The live site returned the exact full SHA in its build-info document on both post-deployment checks. Live Chromium verification passed all 15 choices at each of 1280 × 960 and 390 × 844 (30/30, zero browser errors). The deployed artifact is a verified public alpha demo, not an npm release.

The [master Check](https://github.com/Shelamkoff/plotjs/actions/runs/48684366372) also passed 1335/1335 tests per runtime with exact public API and package validation. The alpha.112 artifacts and runs above are historical evidence. This documentation update does not modify the demo or runtime source and is not itself a new deployment; the published SHA remains the explicitly tested revision until another deployment completes.

## Diagnostic-only follow-up

The [ordinary Check](https://github.com/Shelamkoff/plotjs/actions/runs/48774432140) on the same revision passed 1338/1338 tests on each of Node 22 and 24, across 190 test files, with no failed/skipped/todo/cancelled tests. The exact public API and private alpha.113 package checks passed; the 596-ID mutation catalogue remains unchanged. The [staged Pages check](https://github.com/Shelamkoff/plotjs/actions/runs/48774432134) also passed all 90 browser/viewport/chart selections. The runtime sources, public API and demo remain unchanged relative to the published revision `6637307`. Earlier full mutation and coverage measurements retain their original revision attribution.

The published demo does not need a new deployment for these diagnostic and documentation changes. The live revision remains the explicitly verified alpha.113 deployment recorded above.
