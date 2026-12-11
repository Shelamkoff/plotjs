# First stable release — decision draft

Status: proposal only; no release version, tag, publication or compatibility-policy approval is recorded here.

## Proposed release decision

| Item | Proposed choice / evidence | Status |
| --- | --- | --- |
| Version | 1.0.0, if the owner approves the existing implemented public scope as stable; current manifest remains 0.1.0-alpha.113 | Owner approval required |
| Registry | Public npm, package name plotjs | Account authorization/name claimability not confirmed |
| License | MIT, matching the checked-in license and package manifest | Copyright ownership confirmation required |
| Distribution | ESM-only, four existing public import paths, Node.js >=22, no runtime or peer dependencies | Verified for current alpha |
| Compatibility | SemVer over documented public behavior, names, declarations and supported import paths; internal paths are not public API | Owner approval required |
| Accessibility | Complete or explicitly disposition [manual acceptance](manual-accessibility-acceptance.md); do not claim WCAG conformance | Not run |
| Publication | Keep private: true; no registry write, release creation or tag before approval | Blocked by design |

No functionality, data contract or public API has been removed in order to propose a stable release. Features deferred in the [supported scope](release-readiness.md) remain separate roadmap work; do not promise them in release notes.

## Metadata and artifact review

The manifest declares repository `git+https://github.com/Shelamkoff/plotjs.git`, license MIT, ESM-only exports and Node.js >=22. The checked-in MIT LICENSE names its copyright holder and year; the package check verifies inclusion. This is a consistency review of existing metadata, not proof of copyright ownership or permission to relicense. Obtain owner confirmation; do not invent author or publisher identities.

The [private preview](https://github.com/Shelamkoff/plotjs/actions/runs/48776083324) on `d3d7c2f` produced matching byte-identical alpha.113 archives on Node 22.23.5/npm 10.9.9 and Node 24.22.3/npm 11.19.1, with TypeScript 5.8.3. Verified archive SHA-256: `4ec639184327b56776ce6922177bde23cc79db673bfaf4c925997b8ef9635c87`. The archive contains 319 files, 55 source modules, four checked public entry points and no runtime dependencies. The source-equivalent successor `4802de1` passed package installation and public declaration checks. These are alpha artifacts, not final stable tarballs.

The unauthenticated public registry observation at 2026-12-11T11:46:17Z returned HTTP 404 for plotjs. Public metadata was absent at that moment; this does not establish that the account may claim the name, that it is unreserved, or that a subsequent publish would succeed. Recheck using the intended publisher's authorized account before final approval. Do not reserve or register a name during a read-only review.

## Draft consumer-facing release notes

PlotJS is a framework-independent TypeScript charting engine with a DOM-free numerical core and separate Canvas 2D and SVG rendering adapters.

- Native Cartesian Line, Step Line, Area, Scatter, Bubble, grouped and signed stacked bars, plus single-ring Pie and Donut.
- Numeric, indexed category, logarithmic and UTC time axes; multiple value axes; optional measured axis layout and viewport navigation.
- Immutable columnar data, bounded FIFO ingestion and optional segmented snapshots; opt-in MinMax and exact-ranking LTTB selection with original-row provenance.
- Exact source-aware hit queries, retained rendering options, controlled interaction and legend visibility, keyboard datum inspection, paginated complete-source data and lazy CSV export.
- Four public ESM entry points and no runtime dependencies. See [the API inventory](public-api-contract.md).

[Interactive demo](https://shelamkoff.github.io/plotjs/) · [Usage and API examples](../README.md).

The release uses binary64 numbers, not exact decimal arithmetic. Strict finite-input/domain contracts apply. Performance and memory depend on data, host and workload. Sampling and viewport culling are opt-in. Accessible chart descriptions, surrounding semantics and custom theme contrast remain the application integrator's responsibility. The automated accessibility checks are not WCAG conformance certification. See [supported scope and limitations](release-readiness.md).

## Candidate evidence

The integrated `2e8a6d6` passed 216/216 extended jobs and all 596 curated mutation IDs (not an exhaustive generated mutation score). The latest ordinary [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48778092536) passed 1338/1338 tests per runtime. The [test quality report](test-quality-final-report.md) records measured coverage on its exact audited source revision. The public demo was deployed and verified on `6637307`. Subsequent changes were verification infrastructure and documentation only; the new keyboard, raster and staged demo checks are green. No final 1.0.0 package has been built or published.

## Final release gate (after explicit approval)

1. Record approved version, package name, authorized publisher, license ownership, public scope, compatibility policy and manual-accessibility disposition.
2. Update the manifest/lockfile and release documentation together, initially retaining the private guard. Review the diff against the last audited source and preserve the declared API baseline.
3. On the exact final candidate, rerun applicable complete tests, strict mutation, API, package, browser, accessibility and performance gates. Install the newly generated tarball in a clean consumer, record hashes, and verify exact artifact identity. Do not reuse the alpha archive.
4. Only with explicit publication authorization, remove the private guard in the approved release change, rebuild and verify the actual publishable tarball (including manifest), and require final acceptance of that revision. If package identity or authorization changes, stop rather than silently publishing elsewhere.
5. Publish only the verified approved artifact using the authorized registry workflow. Verify registry metadata and a clean install after publication; create the approved matching tag/release and record evidence. Never claim these actions completed merely because a draft exists.

See [release checklist](release-checklist.md). This procedure is not a request to execute a registry write.

## Cross-runtime reproducibility gate

The private release preview now also requires a read-only comparison of the downloaded Node 22 and 24 archives. Five independent test cases cover actual-byte equality, mismatched valid archives, tampering, identity/toolchain/private-guard errors and missing or inconsistent evidence. Passing reports from separate builds alone are not sufficient. The gate is private-only and does not implement publication. Its first actual CI result is pending.
