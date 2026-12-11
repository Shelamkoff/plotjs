# Test quality audit — consolidated acceptance evidence

Date: 2026-12-10  
Original revision: `d5c8e5b3ce529564a8bf6bda1b305d87dbd3ee9c`  
Latest assessed revision: `4c9435e2e2a17df23744629c6dbb889f2455062b`

## Scope and cumulative changes

| Measure | Original | Latest assessed | Change |
| --- | ---: | ---: | ---: |
| Top-level Node test files | 131 | 187 | +56 (42.7%) |
| Successfully executed Node tests | 991 | 1320 | +329 (33.2%) |
| Curated mutation IDs | 276 | 591 | +315 (114.1%) |

The comparison includes 150 commits and 218 changed files before this documentation update. All 131 original top-level Node test files were modified, and 56 were added. None was removed. File changes are a scope measure, not a proof of semantic correctness.

The only changed runtime file relative to the original revision is `src/scales.ts` (three inserted lines, one deleted). Commit [794f127](https://github.com/Shelamkoff/plotjs/commit/794f12796158717146e03d6626fc5c8266c60bcc) corrects a decimal nice-tick that can round to negative zero: the decimal grid emits canonical positive zero. Ordinary linear fallback and source-data signed-zero semantics are unchanged. No feature removal or intentional public declaration change was introduced. The other changes concern test witnesses, independent references, execution evidence, browser/benchmark verification and documentation.

## Acceptance matrix

| Gate | Revision | Result and evidence |
| --- | --- | --- |
| Node 22/24 build, tests, package, public API | `4c9435e` | [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48648130023): both jobs passed; 1320/1320 tests on each runtime, 187 files, zero failed/skipped/todo/cancelled; 162 public names and 165 reachable declarations, exact comparison with zero changes |
| Browser smoke, demo, interaction and accessibility | `4c9435e` | [Interaction and accessibility](https://github.com/Shelamkoff/plotjs/actions/runs/48648130036): all six jobs passed |
| Private package preview | `4c9435e` | [Private release preview](https://github.com/Shelamkoff/plotjs/actions/runs/48648130066): passed |
| Full curated mutation catalogue | `9694c3a` | [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48636280871): 214/214 jobs passed, including 195/195 mutation groups covering 591/591 IDs |
| Independent numerical references, browser load and retention | `9694c3a` | Same Extended quality run: both numerical-reference jobs, seven browser-load shards, six browser-retention workloads and all three browser compatibility jobs passed |
| Fresh inventory and selected mutation evidence | `4c9435e` | [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48648129999): queued at assessment; not credited as passed |
| Fresh full catalogue and extended matrix | `4c9435e` | [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48648201867): queued at assessment; not credited as passed |

The two commits after the last complete Extended quality run change tests, browser assertions, the selected audit workflow and documentation only. Runtime source, mutation definitions, full mutation-plan manifest and full Extended quality workflow are unchanged. This establishes continuity of the tested library and catalogue, **not** that the new tests have passed every negative control.

## Coverage and audit dispositions

Last completed V8 coverage evidence, revision `a60f7d7`, [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48644352971):

| Node | Lines | Branches | Functions | Modules |
| --- | ---: | ---: | ---: | ---: |
| 22 | 99.12% (12267/12376) | 96.69% (7747/8012) | 99.34% (1061/1068) | 55/55 |
| 24 | 99.12% (12267/12376) | 96.70% (7747/8011) | 99.34% (1061/1068) | 55/55 |

These are compiled-library coverage metrics, not proof of exhaustive behavior or a generated whole-source mutation score. Runtime-dependent branch totals are preserved rather than merged.

All 133 original inventory candidates have been dispositioned: 62 unmatched exception assertions strengthened and 71 conditional sites reviewed. Six formerly unchecked/excluded cases now have explicit assertions; 65 legitimate conditional traversals or already-verified alternatives remain. See [conditional review ledger](test-quality-conditional-review.md). Zero unmatched exception candidates was confirmed on `a60f7d7`; the expected fresh conditional count is 65 and requires current inventory verification. All test files were exercised in Check on the latest revision. Manual review, file modification, executed tests and mutation evidence are deliberately distinct metrics.

## Newly verified browser evidence

The actual Interaction and accessibility job logs for `4c9435e` report the following, across the fixed demo matrix:

| Browser | Smoke | Demo chart choices | Accessibility fixtures | Confirmed axe violations | Min. SVG label paint contrast | Min. control contrast | Misaligned/invalid table cells |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium 141.0.7390.37 | pass | 15 | 13 | 0 | 13.185:1 | 11.913:1 | 0 |
| Firefox 142.0.1 | pass | 15 | 13 | 0 | 13.185:1 | 11.913:1 | 0 |
| WebKit 26.0 | pass | 15 | 13 | 0 | 13.185:1 | 11.913:1 | 0 |

All 39 fixtures passed the new computed opaque SVG paint contrast, native table caption/visible column scope, row-count and physical column alignment assertions. The browser scripts also verify legend, keyboard datum and viewport operations, highlight alignment, source table, zoom/reset, theme changes and resizing. No browser errors were reported.

Axe still reports incomplete `color-contrast` and `th-has-data-cells` categories. No rules were suppressed. Explicit paint/DOM/layout checks supply independent evidence for the tested fixtures, but cannot certify all composited pixels, screen-reader association, all host environments or WCAG compliance.

## Closure status

The planned top-level Node-file improvement and the inventory review are complete. The last full catalogue was killed in its entirety on `9694c3a`; latest ordinary, compatibility and browser checks are green. Two latest-revision audit workflows remain pending. Final acceptance must be attached to a completed run on the identical assessed revision, without conflating a queued job or a previous result with fresh execution. If current evidence returns 65 conditional sites and no unmatched exception candidates, all strict mutation groups pass, and numerical, load and retention jobs pass, record the run IDs and close the defined audit scope. Manual accessibility evaluation and any wider, automatically generated mutation campaign are separately scoped follow-ups, not claims of this audit.

See [cumulative audit history](test-quality-audit.md) for individual findings, independent witnesses, prior failures and corrections.

## Control audit follow-up (2026-12-10)

Both pending workflows have now completed on the identical assessed revision `4c9435e`. The fresh [Extended quality run](https://github.com/Shelamkoff/plotjs/actions/runs/48648201867) completed all 214 jobs successfully, including all 195 strict mutation groups (591 IDs), and the [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48648129999) completed all 155 jobs successfully. Both inventory job logs confirm 187 files, 1320 executed tests, 65 reviewed conditional sites and no unmatched exception assertions. Fresh coverage confirms the figures above on both Node versions, with 55/55 modules observed. The documentation-only successor `0cb63a8` also passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48648994197), reporting 1320/1320 on each runtime and the same complete mutation plan.

The defined test-audit scope is therefore closed for that revision; the broader manual accessibility, stable-release decisions and any future generated whole-source mutation campaign remain separate. The source-equivalent revision is suitable for preparation of a public alpha demo; see [Pages preparation](pages-demo.md).

## Subsequent Pages infrastructure verification

The library sources and mutation catalogue remain unchanged from `4c9435e` to `d4f4151`. Nine additional deployment-infrastructure tests bring the ordinary test inventory to 189 files and 1329 passing tests per runtime. All 90 staged browser/viewport/chart selections passed. See [Pages candidate evidence](pages-demo.md) for exact run IDs, scope and the outstanding repository setting. The previously measured library coverage and mutation results remain attributed to `4c9435e`; the subsequent build confirms catalogue admission, not a new whole-catalogue mutation run.

## Alpha.113 master and publication follow-up (2026-12-11 UTC)

Verified master and public demo revision: `6637307cb951d0db591329ad0ca00c8398453284`. [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48684366372) passed 1335/1335 tests on both Node 22 and 24, 189 files, zero failed/skipped/todo/cancelled tests. [Test quality audit](https://github.com/Shelamkoff/plotjs/actions/runs/48684366364) passed all 155/155 jobs (both result pages inspected). The two inventory logs recorded 65 reviewed conditional sites and no unmatched exception candidates; all 55 compiled modules were observed.

| Node | Lines | Branches | Functions |
| --- | ---: | ---: | ---: |
| 22 | 12319/12428 (99.12%) | 7784/8048 (96.72%) | 1064/1071 (99.35%) |
| 24 | 12319/12428 (99.12%) | 7784/8046 (96.74%) | 1064/1071 (99.35%) |

The full [extended matrix](https://github.com/Shelamkoff/plotjs/actions/runs/48682774637) passed 216/216 jobs including 596/596 curated mutation IDs on source-equivalent candidate `2e8a6d6`. This is not a generated whole-source mutation score. [Pages deployment](https://github.com/Shelamkoff/plotjs/actions/runs/48684877465) completed build, deploy and live verification; all 90 staged and 30 live browser/viewport/chart selections passed. See [Pages evidence](pages-demo.md). The separate experimental Canvas prefix-raster Firefox timeout was subsequently resolved as described below. The manual assistive-technology and stable-release gates remain open.

## Diagnostic closure (2026-12-11 UTC)

The earlier diagnostic timeout in [Canvas prefix raster audit](https://github.com/Shelamkoff/plotjs/actions/runs/48679408001) was resolved by isolating the same heavy scenarios into individual browser pages and chart-family CI shards, separating navigation from benchmark execution. On [`4adb1d9`](https://github.com/Shelamkoff/plotjs/commit/4adb1d9abfc4f0703133187a445569f4ecc452cc), the [repeat audit](https://github.com/Shelamkoff/plotjs/actions/runs/48774432118) passed all nine jobs. Chromium completed 13 fixtures/312 exact full-buffer comparisons, Firefox 12/288, and WebKit 12/288. All 37 fixtures, all 111 fixture/restore-variant combinations and all 888 ordered frame comparisons were exact, with zero differing pixels and no unstable reference results. Display P3 was exercised in Chromium; the capability probe did not admit it in the tested Firefox and WebKit configurations. No production rendering changes or reductions in workload, repetitions or comparison accuracy were made. The evidence applies to the experimental prefix restoration diagnostic, not to an enabled production optimization or arbitrary host environments.

The [ordinary Check](https://github.com/Shelamkoff/plotjs/actions/runs/48774432140) on the same revision passed 1338/1338 tests on each of Node 22 and 24, across 190 test files, with no failed/skipped/todo/cancelled tests. The exact public API and private alpha.113 package checks passed; the 596-ID mutation catalogue remains unchanged. The [staged Pages check](https://github.com/Shelamkoff/plotjs/actions/runs/48774432134) also passed all 90 browser/viewport/chart selections. The runtime sources, public API and demo remain unchanged relative to the published revision `6637307`. Earlier full mutation and coverage measurements retain their original revision attribution.

## Sequential keyboard audit (2026-12-11 UTC)

The [interaction and accessibility run](https://github.com/Shelamkoff/plotjs/actions/runs/48778092572) on `4802de1` passed 6/6 jobs. Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 each completed all 15 interactive chart choices, 13 axe fixtures and three sequential keyboard journeys (desktop Line at 1280 px, 100000-row LTTB at 320 px, Donut at 640 px with 200% root text size). The nine keyboard journeys verified 312 Tab/Shift+Tab transitions (72 reverse transitions included), focus-visible indicators, legend focus preservation after replacement, valid/invalid datum navigation, source pagination and keyboard exit from the source region. All 39 axe fixtures recorded zero violations and no document horizontal overflow; minimum measured solid control and SVG label contrast ratios were 11.913:1 and 13.185:1 respectively. The seven targeted interaction mutants were killed, and both ownership jobs passed. Axe still reported incomplete `color-contrast` and `th-has-data-cells` rules; automated checks do not prove manual screen-reader behavior, actual browser zoom/reflow, contrast in all compositions or WCAG conformance.

The same revision passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48778092536) with 1338/1338 tests on each of Node 22 and 24, 190 files, and [staged Pages verification](https://github.com/Shelamkoff/plotjs/actions/runs/48778092443) with 90/90 chart selections. No runtime source, public contract or demo change was made relative to the published alpha.113 source. Earlier coverage and full mutation evidence retain their original revision attribution.

The [manual protocol](manual-accessibility-acceptance.md) remains open for real assistive-technology execution.
