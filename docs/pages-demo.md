# PlotJS demo on GitHub Pages

Public demonstration only; the private npm guard and alpha version remain unchanged. The demo uses synthetic data and the existing Canvas/SVG application without modifying its public API.

## Acceptance

- [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48648994197) on `0cb63a8`: Node 22/24, 1320/1320 tests each, package and API verification, Chromium smoke.
- [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48648201867) on `4c9435e`: 214/214 jobs, including 195 mutation groups covering all 591 curated IDs, independent numerical oracles, three browser engines, seven load shards and six retention workloads.
- [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48648129999) on `4c9435e`: 155/155 jobs, both inventory reports recorded 65 reviewed conditional sites and no unmatched exception candidates. All 55 compiled modules observed.
- The successor `0cb63a8` modifies documentation only. This evidence supports a public alpha demo, not an unrestricted stable release or accessibility conformance.

## Build and publish

Run `npm ci --ignore-scripts`, `npm run clean`, `npm run check`, then `node scripts/stage-pages.mjs <new-output-directory>` from the repository root. The staging CLI preserves `demo/index.html` and the relative `../dist/` module paths. It writes a project-root entry page, compiled library, license and `.nojekyll`; it refuses existing destinations and missing public entry modules.

The [Demo Pages workflow](https://github.com/Shelamkoff/plotjs/blob/master/.github/workflows/pages.yml) verifies the package and API and runs a Chromium smoke test against the actual staged artifact served under `/plotjs/`. The build on master uploads an artifact but does not publish by itself. Deployment is gated on successful build and an explicit manual workflow run.

Repository settings initially report Pages disabled. In [Settings → Pages](https://github.com/Shelamkoff/plotjs/settings/pages), set Build and deployment → Source to GitHub Actions. Then open [Demo Pages](https://github.com/Shelamkoff/plotjs/actions/workflows/pages.yml), select Run workflow on `master`, and enable `deploy`. Verify the deployment URL and load the published demo from the normal entry point. The expected project URL is `https://shelamkoff.github.io/plotjs/`; it is not claimed live until the deploy job succeeds and the URL is checked.

Manual accessibility acceptance remains open as described in [the release checklist](release-checklist.md).
