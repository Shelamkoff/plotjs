# PlotJS demo on GitHub Pages

Public demonstration only; the private npm guard and alpha version remain unchanged. The demo uses synthetic data and the existing Canvas/SVG application without modifying its public API.

## Acceptance

- [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48648994197) on `0cb63a8`: Node 22/24, 1320/1320 tests each, package and API verification, Chromium smoke.
- [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48648201867) on `4c9435e`: 214/214 jobs, including 195 mutation groups covering all 591 curated IDs, independent numerical oracles, three browser engines, seven load shards and six retention workloads.
- [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48648129999) on `4c9435e`: 155/155 jobs, both inventory reports recorded 65 reviewed conditional sites and no unmatched exception candidates. All 55 compiled modules observed.
- The successor `0cb63a8` modifies documentation only. This evidence supports a public alpha demo, not an unrestricted stable release or accessibility conformance.

- [Check on c7a9191](https://github.com/Shelamkoff/plotjs/actions/runs/48652456278): 1323/1323 tests on Node 22 and 24, 188 files, package and API checks passed. [Demo Pages](https://github.com/Shelamkoff/plotjs/actions/runs/48652455980) verified all 15 choices in the staged Chromium site with zero errors and uploaded [artifact 16459437096](https://github.com/Shelamkoff/plotjs/actions/runs/48652455980/artifacts/16459437096). Deployment was skipped, not completed.

## Build and publish

Run `npm ci --ignore-scripts`, `npm run clean`, `npm run check`, then `node scripts/stage-pages.mjs <new-output-directory> "$(git rev-parse HEAD)"` from the repository root. The staging CLI preserves `demo/index.html` and the relative `../dist/` module paths. It writes a project-root entry page, compiled library, license, `.nojekyll` and a `build-info.json` carrying the supplied full source SHA; it refuses existing destinations, missing public entry modules and malformed SHAs. The CI checks the actual checkout SHA before passing it.

The [Demo Pages workflow](https://github.com/Shelamkoff/plotjs/blob/master/.github/workflows/pages.yml) verifies the package and API and checks the revision and runs the same 15-choice browser smoke against the actual staged artifact served under `/plotjs/` on Chromium, Firefox and WebKit at desktop and mobile widths. The build on master uploads an artifact but does not publish by itself. Deployment is gated on successful build and an explicit manual workflow run. A separate read-only `verify-live` job checks `build-info.json` on the returned public URL (bounded retry for propagation) and runs Chromium at both widths. An HTTP 200 from a different revision is not acceptance. These added gates require a completed new CI run before being credited.

Repository settings initially report Pages disabled. In [Settings → Pages](https://github.com/Shelamkoff/plotjs/settings/pages), set Build and deployment → Source to GitHub Actions. Then open [Demo Pages](https://github.com/Shelamkoff/plotjs/actions/workflows/pages.yml), select Run workflow on `master`, and enable `deploy`. Verify the deployment URL and load the published demo from the normal entry point. The expected project URL is `https://shelamkoff.github.io/plotjs/`; it is not claimed live until the deploy job succeeds and the URL is checked.

Manual accessibility acceptance remains open as described in [the release checklist](release-checklist.md).
