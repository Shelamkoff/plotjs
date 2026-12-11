# Release checklist

This document prepares the first stable release within the existing implemented scope. It is not authorization to publish or change the version. The package remains private.

## Candidate

- Current integrated source and full extended verification baseline: [2e8a6d6](https://github.com/Shelamkoff/plotjs/commit/2e8a6d621c86afef3623b06d63534aaec177b50a). The earlier alpha.112 baseline 56fee18 is historical evidence; latest source-equivalent ordinary and interaction checks passed on 4802de1.
- Current package version: `0.1.0-alpha.113` (integrated alpha candidate; not a stable release).
- Proposed stable scope: the four existing ESM entry points and the behavioral contracts in [release readiness](release-readiness.md).
- Proposed versioning policy after stable approval: SemVer; compatible additions in minor releases, compatible bug fixes in patches, incompatible public changes in major releases. An intentional correction to behavior must be assessed against the documented contract, not automatically treated as compatible.
- Keep the audited [public API inventory](public-api-contract.md) and its declaration baseline under explicit review. Do not silently advance the baseline when an API check fails.

## Automated release evidence

| Gate | Candidate evidence |
| --- | --- |
| Strict build, public consumer type checks, unit/integration suite, installed package, Chromium smoke | [Check on candidate](https://github.com/Shelamkoff/plotjs/actions/runs/48199447513): 991/991 tests on Node 22 and 24 |
| Public names and declaration graph | Same Check: four entry points, 51 runtime names, 118 type-name memberships, 165 reachable local declarations, no declaration changes relative to the pinned baseline |
| Full integrated quality matrix | [Final integration run](https://github.com/Shelamkoff/plotjs/actions/runs/48200100791): 103/103 jobs passed on 56fee18 |
| Candidate recheck on isolated audit ref | [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48200100789): passed; [documentation-only successor Check](https://github.com/Shelamkoff/plotjs/actions/runs/48200285289) also passed |
| DOM binding ownership and targeted interaction mutations | [Interaction and accessibility](https://github.com/Shelamkoff/plotjs/actions/runs/48198637627): success on preceding source-equivalent revision 5a8d251; final matrix repeats the ownership, mutation and browser checks |
| Browser demo, keyboard interaction and automated accessibility | Same interaction run: Chromium, Firefox, WebKit; 13 scanned states per engine, zero recorded axe violations; incomplete checks remain for manual review |
| Focused ring, renderer, layout and spatial-grid performance audits | See [verification](verification.md); results apply to the specific revisions and workloads recorded there, not a universal performance guarantee |

The final integrated matrix contains 84 mutation groups covering 276 curated mutants, seven load shards, two independent-oracle jobs, three browser compatibility/accessibility jobs, six browser retention jobs and a mutation-plan job (103 jobs total). Require successful conclusions for all required jobs and inspect failures, skipped checks and reported diagnostics. Verify the commit SHA, not only the workflow name or branch. Never count an incomplete accessibility rule, a cancelled run or a historical result as current proof.

If production sources, test admission, dependencies, compiler, browser tooling or release workflow change, repeat affected gates; rerun the complete integrated matrix before claiming a new fully audited candidate. Documentation-only changes still require package and documentation-link checks.

## Current alpha demo acceptance

The subsequent test-quality campaign and demo preparation do not supersede the stable-release decisions below. The [consolidated audit](test-quality-final-report.md) records the completed 214-job extended matrix and 155-job test audit on `4c9435e`. The [Pages candidate evidence](pages-demo.md) records source-equivalent `d4f4151`: 1329/1329 tests per runtime, passing reproducible private package previews, and 90/90 staged browser/viewport chart selections.

- [x] Staged alpha.112 public demo candidate verified.
- [x] Integrated alpha.113 package, API, numerical, mutation and extended quality acceptance completed on `2e8a6d6` (see [release readiness](release-readiness.md)).
- [x] Verify the actual staged alpha.113 Pages artifact and live deployment (90 staged and 30 live chart selections passed; see [Pages evidence](pages-demo.md)).
- [x] Resolve the independent Firefox prefix-raster diagnostic timeout; all nine jobs and 888 full-buffer comparisons passed in the [repeat audit](https://github.com/Shelamkoff/plotjs/actions/runs/48774432118).
- [x] Enable GitHub Pages with GitHub Actions as the source, publish, and verify the live SHA and browser behavior.

- [x] Sequential keyboard journey and automated accessibility controls verified in three engines: 9 journeys, 312 focus transitions, 39 axe fixtures.

The public alpha demo deployment is confirmed. Stable npm publication and manual accessibility conformance remain separate and unapproved.

## Manual accessibility acceptance

The automated gate is not a declaration of WCAG conformance. The following manual acceptance work remains open; use real assistive technology and record browser, OS, assistive-technology version, scenario, result and evidence.

- Keyboard-only navigation: reach and operate chart-type, theme, zoom/pan/reset, legend, datum inspection and source pagination controls; check focus visibility/order, focus preservation after updates, no traps and an accessible path out of scrollable tables.
- Screen-reader checks: verify meaningful chart names, legend pressed state, disabled boundary controls, invalid jump announcements and exact values in the datum details/source tables. Test Cartesian and radial layouts, empty/hidden data, gaps and changing data. Verify deliberate changes announce useful status and automatic frames do not flood the live region.
- Review axe incomplete results, in particular table-header association and contrast in context (including labels drawn in Canvas/SVG, marker/series distinctions, themes and hidden state).
- Reflow and zoom: narrow viewport, browser zoom, text resizing and focus in the source-data scroll region. Table scrolling is allowed locally; controls and surrounding content must remain usable.
- Confirm application responsibility for accessible chart descriptions, surrounding semantics and custom theme contrast. Record the limitations rather than claiming accessibility for arbitrary integrator content.

Do not mark these checks passed from automated browser role locators or axe output alone. The [manual acceptance protocol](manual-accessibility-acceptance.md) defines the proposed environment matrix, test cases and evidence record. Manual execution is not yet complete.

## Package and publication decisions

- [x] Package manifest currently declares MIT, ESM-only exports, Node >=22, no runtime or peer dependencies.
- [x] The current package check verifies the actual installed tarball, its contents, maps, local documentation links and public export names.
- [x] Review existing package metadata and MIT-license consistency; draft release notes and proposed version/registry decisions (see [stable release draft](stable-release-draft.md)).
- [ ] Confirm copyright ownership and authorized publisher identity.
- [ ] Confirm intended registry and package name/namespace availability. The private preview records an unauthenticated public registry observation; absence of public metadata is not proof of claimability or ownership.
- [ ] Approve the stable public scope, compatibility policy and release version.
- [ ] Complete or explicitly disposition the manual accessibility acceptance items without making unsupported conformance claims.
- [x] Confirm the final integrated audit of 56fee18 (all 103 jobs passed). Subsequent verification/documentation changes require their applicable checks.
- [ ] Prepare final version metadata and release notes; build a clean final tarball, install it in an isolated consumer, verify manifest and artifact integrity.
- [ ] Obtain explicit publication authorization before removing `private: true`, creating a release/tag or publishing.

## Scope after stability

Keep the current functional scope intact. The [roadmap](specification.md) contains separate future capabilities; their absence is not a new regression in the supported scope. Continue to prioritize correctness, precision, measured performance and backward compatibility. Do not introduce new sampling, clipping, resource limits or reduced capabilities merely to simplify a release.

## Draft release summary

The first stable release, if approved for this scope, provides a framework-independent TypeScript charting engine, a DOM-free numerical core, Canvas 2D and SVG rendering, native Cartesian and radial series, independent value axes and numeric/category/time/logarithmic scales. It includes immutable columnar data, bounded FIFO ingestion with optional segmented snapshots, opt-in sampling and viewport culling, exact source-aware hit queries, retained rendering options, controlled interaction and keyboard datum inspection, and full-source pagination/CSV export.

The release notes must retain the documented limits: binary64 rather than exact decimal arithmetic, workload-dependent performance, strict domain and input contracts, application-owned chart descriptions and controls, and the absence of a general accessibility conformance or universal memory/FPS guarantee. Do not represent a draft as a published stable release.

## Private candidate archive

The Private release preview workflow keeps the exact tarball installed and tested by the package check. It independently repeats the clean pack with the same Node/npm/TypeScript toolchain and requires byte equality. It checks npm's reported integrity, writes SHA256SUMS and a verification report containing the source commit and toolchain, verifies the declaration graph, and uploads a short-lived GitHub Actions artifact for each Node version. This is a private-version preview, not a registry release or signed attestation. The separate public registry observation records only a read-only lookup, never a registration or availability guarantee. To reproduce locally, set PLOTJS_PACKAGE_ARTIFACT_DIR to a new absolute directory outside the checkout and run `npm run test:package`. The current version and private guard remain unchanged. A future approved final version still needs a newly built and verified archive.

The private preview workflow now requires a third, read-only parity job after both build jobs succeed. It downloads the two actual artifacts, independently verifies their SHA-256, SHA-512 integrity, exact source revision, package identity, compiler and expected Node major, checks their verification reports and requires byte equality. A missing, altered or independently valid but different archive fails the workflow. The private guard remains mandatory. This new gate must pass on an actual CI run before its result is credited.
