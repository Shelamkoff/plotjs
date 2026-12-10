# Conditional-site review ledger

Baseline: `a60f7d7584de78cf17a15248e347b93cf9d92d6a`; Node 22 evidence artifact 16454767120, workflow run 48644352971. Source line numbers refer to that immutable revision. The original 71 conditional candidates already lost two unchecked-input skips in earlier corrections; this ledger covers all 69 remaining sites, including the 14 previously reviewed retained sites. Of these 69, 65 are retained and four are replaced by explicit case assertions. The ledger records review dispositions, not a proof of universal correctness or a target of eliminating legitimate control flow.

| Test file (tests/… .test.mjs) | Baseline line(s) | Disposition | Rationale |
| --- | --- | --- | --- |
| adaptive-axis-labels | 39, 171 | Retained | Rejected feasible-angle candidates are asserted as failures; invalid overlapping subsets excluded by exhaustive scheduler oracle. |
| algorithm-oracles | 29 | Retained | Ordinal verified before missing-Y rows omit accumulation. |
| axis-label-layout | 92, 93 | Retained | Exhaustive subset oracle excludes forbidden or overlapping candidates, not executed scenarios. |
| bar-layout | 130, 131 | Retained | Missing observations and entirely missing series generate no rectangles; mark count verified. |
| bubble-normalization-witness | 25, 147 | Retained | Expected zero radius and missing Y excluded from independent drawable/size references. |
| bubble-size-stream | 15 | Retained | Missing Y excluded from summary reference; invalid nonmissing values still reject. |
| canvas-prefix-region | 39 | Retained | Independent clipped rectangle reference ignores empty intersections. |
| contour-grid-measurement | 60 | Retained | Reference membership omits fully clipped bounds. |
| culling-sampling-witness | 61, 81 | Retained | Empty clipped run has no mark; outside-plot queries explicitly asserted absent. |
| culling | 119, 121 | Retained | Oracle skips null rows; singleton branch computes radius intersection before moving to next run. |
| fragmented-bar-stream | 29, 146 | Retained | Reference scan clips rectangles; independent projected records omit null rows. |
| fragmented-contour-witness | 12 | Retained | Fixture traversal omits missing rows and constructs original vertex indices. |
| fragmented-scatter-stream | 98 | Retained | Reference only emits nonmissing points, compared to complete hit records. |
| fragmented-stack-stream | 142 | Retained | Reference excludes null Y before independently summing signed stack lanes. |
| grid-ordinal-boundary-witness | 40, 42, 63, 112 | Retained | Independent membership excludes clipped shapes, routes spill separately, filters scan candidates and groups equal geometry. |
| grid-query-window | 245 | Retained | Synthetic target fixture excludes null source rows; singleton boundary certificate tested. |
| grouped-projection-witness | 59 | Retained | Expected rectangles omit null observations, independent slot geometry compared. |
| hit-duplicate-runs | 22, 162 | Retained | Reference scan clipping and grouping contiguous equal positions. |
| hit-list-witness | 182 | Retained | Expected mixed hit records omit nulls and zero-size Bubble disks. |
| hit-run-contract-witness | 12 | Retained | Reference run-end enumeration, no omitted test case. |
| html-modules | 19, 21 | Retained | AST selects static imports and only local specifiers; positive local link count and negative import fixture checked. |
| log-scale-precision | 121 | Retained | Only interior transition centers generate adjacent probes; each domain/range still has 1001 base probes and full ticks. |
| lttb-segment-witness | 146, 148, 199 | Retained | No geometry for missing/fully culled runs; nonlinear comparison requires retained nonmissing rows and proves distinguishing fixture. |
| mapped-hit-witness | 43 | Retained | Empty mapped range explicitly asserted undefined and counted. |
| mixed-append-witness | 20 | Replaced | All sixteen storage pairings now checked; separate shared-row ownership contract within matrix. |
| nice-ticks | 44 | Replaced | Nonfinite/degenerate generated domains explicitly rejected; total trial count verified. |
| ordered-stack | 36, 140 | Retained | Null observations contribute no endpoint; reference includes X metadata in separate proof. |
| packed-fragmented-hits | 150 | Retained | Reference emits original nonmissing vertices and singleton shape. |
| packed-grid | 17 | Retained | Independent nearest scan excludes fully clipped targets. |
| radial-index | 121 | Retained | Disabled frame explicitly checked for errors, absence of hits and old index validity. |
| radial-nearest | 45 | Replaced | All generated queries now checked at zero and ordinary tolerance, positive distances also bracketed by adjacent floats. |
| radial-tail | 100, 203 | Retained | Hidden weights excluded from independently accumulated visible prefix. |
| renderer-transition-witness | 44 | Retained | Singleton branch emits dot and checks complete expected mark sequence. |
| retained-renderers | 689 | Retained | Singleton branch emits independent SVG path and increments counter. |
| ring-segments | 248 | Retained | Invalid Bubble fixture explicitly checks rejection before valid-visibility comparisons. |
| scale-fast-path-parity | 100 | Replaced | Generated constant domain/range explicitly rejected; all trials counted. |
| segmented-dense-hits | 143 | Retained | Nonmissing source records define expected projected geometry. |
| segmented-runs | 25 | Retained | Independent run grouping excludes nulls and verifies ascending validation. |
| stack-alignment | 36 | Retained | Historical Kahan compatibility reference excludes null increments, independent endpoint checks elsewhere in file. |
| stack-contract-witness | 37 | Retained | Independent signed BigInt sums exclude null increments. |
| stack-fifo | 39 | Retained | Historical compatibility reference excludes missing rows. |
| stack-prefix | 144 | Retained | Independent BigInt replay omits null amounts; endpoints compared. |
| stacked-columns | 38 | Retained | Historical Kahan reference excludes null increments; endpoint/extent comparisons remain. |
| stream-bar | 57, 202 | Retained | Reference scan clips rectangles and independent expected geometry omits missing rows. |
| stream-bubble | 128 | Retained | Expected records omit null Y and zero size. |
| stream-scatter | 143 | Retained | Independent boolean-run construction skips gaps. |
| stream-tail-membership | 29, 31, 61 | Retained | Independent cell enumeration excludes clipped bounds, handles spill and clips reference nearest scan. |
| svg | 149 | Retained | Targeted long-arc witness requires at least 4000 arc checks; short arcs covered by dedicated SVG geometry tests. |
| unified-stream-grid | 40, 43 | Retained | Internal grid-membership consistency reference excludes clipped geometry and separates spill; not independent scene geometry certification. |
