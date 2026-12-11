# Branch consolidation — 2026-12-11

Audited master: `30840ddb62b6a2e80509a4fb638e50716ee0e56e`. The default branch remains `master`. No npm publication or public contract change is authorized by this maintenance operation.

[Initial cleanup run](https://github.com/Shelamkoff/plotjs/actions/runs/48677817519) confirmed 122 already-merged branch deletions. [Read-only inventory](https://github.com/Shelamkoff/plotjs/actions/runs/48678305282) examined the remaining 105 separate branch histories, including historical source blobs, changed paths and unmatched patch IDs.

The 104 retired histories are recorded as additional parents of explicit archival merge commits. These commits intentionally retain the current master tree, except for this audit report. They do not reintroduce obsolete CI configurations, experimental renderers, earlier versions, or historical benchmark implementations into the active tree. Every original commit remains reachable. The separate alpha.113 LTTB candidate is excluded from archival-only merging and requires a real integration and verification pass.

## Retired separate histories

| Branch | Original tip | Disposition |
| --- | --- | --- |
| `audit/test-quality-final-9694c3a` | `ded1221e782d962e8e4c00c39750ce12d260a5a3` | Historical verification/configuration; no runtime diff |
| `experiment/alpha68-live-svg-node` | `525d252ace804efae4d1d93334ff453a12f5a47f` | Rejected live SVG node experiment; documented DOM contract change |
| `feat/alpha73-nice-linear-ticks` | `64af42b4f159fafea6ab41a9870aed6f988d8be2` | Runtime file versions already in master ancestry |
| `feat/alpha76-automatic-insets` | `47e9609638c62ab855912b677912540248fecf09` | Runtime file versions already in master ancestry |
| `perf/aligned-stack-ordinals` | `e407a3db5f7061c67fd054554a5571ac31188c5f` | Runtime file versions already in master ancestry |
| `perf/canvas-path-clipping-alpha60` | `7db8342de8aec1905cb983bb9dfa0de6a21d956a` | Rejected/preliminary Canvas variant superseded by final alpha.60 (a2c6fee) |
| `perf/canvas-whole-path-alpha60` | `15a148f68aa243fd9e518b5d10517cf8145a8b0d` | Rejected/preliminary Canvas variant superseded by final alpha.60 (a2c6fee) |
| `perf/detached-contour-seeds` | `7647408b2f5008cc28cc984ccffc3bbd74a329fd` | Runtime file versions already in master ancestry |
| `perf/exact-duplicate-hit-runs` | `54e6da8e50019d801600b901f34407c38f76e10b` | Runtime file versions already in master ancestry |
| `perf/fragmented-stack-stream` | `5257030e4b7a19133ded46000551b68574a9bf2f` | Runtime file versions already in master ancestry |
| `perf/grouped-column-layout` | `79f7c1e011d0506fe462811c779623853226bcc0` | Runtime file versions already in master ancestry |
| `perf/incremental-bubble` | `f30c341e42ba25984c3f8d6b13d8ba5ac0ccac9b` | Runtime file versions already in master ancestry |
| `perf/incremental-overlay-bar` | `5501821943ff868cd9ec6b7074066dc7549b6965` | Runtime file versions already in master ancestry |
| `perf/incremental-scatter` | `965393e99fb427ab70a7400af18f0aa35cf96bce` | Runtime file versions already in master ancestry |
| `perf/ordered-nonaligned-stacks` | `d3abd8ba6bdedf9d25930fabaa6b6c652681090e` | Runtime file versions already in master ancestry |
| `perf/packed-hit-grid` | `217bd7bd7021fe4031f2a4ab610f8a9d958e1ad2` | Runtime file versions already in master ancestry |
| `perf/packed-hit-grid-v2` | `dcfa90407962ffe0fb5b58cec8e769fe3cc35fe0` | Runtime file versions already in master ancestry |
| `perf/packed-stack-preparation` | `5415f5148c0423c8e61f85f4b2eb44b37c308d46` | Superseded by final alpha.43 stack accumulator (7b16f9f) |
| `perf/stacked-stream-geometry` | `76b609b1cd981df11e0158bb5d2b8e528bff3fc3` | Runtime file versions already in master ancestry |
| `perf/stream-expiry-directory` | `51ca78cc27ed52bf48c19fe1547725eb2b2d0304` | Runtime file versions already in master ancestry |
| `perf/svg-path-blocks-alpha61` | `bbd19cebf949351404f46f57fc169b72c100ae22` | Preliminary SVG serialization variant superseded by final alpha.61 (2b3c90b) |
| `perf/unified-stream-grid` | `192184c21e86137f9d1013de0a33b02211d5fb75` | Runtime file versions already in master ancestry |
| `test/canvas-path-probes` | `d124741345d2dd2733a073ed8aff4c9ebbd2c957` | Rejected/preliminary Canvas variant superseded by final alpha.60 (a2c6fee) |
| `test/curated-core-mutations` | `1ebf6bb0bb218f6bb1323d776190991a220cad32` | Runtime file versions already in master ancestry |
| `test/extended-quality-gates` | `58057e6316407a6228ccfdfe0f0d371b0ada9bbf` | Historical verification/configuration; no runtime diff |
| `test/svg-path-block-probes` | `8870421af26e1694195ac1cad1d3bfcdacc08a91` | Preliminary SVG serialization variant superseded by final alpha.61 (2b3c90b) |
| `verify/aligned-stack-benchmark` | `ef20279ff360a45fd1705de9258732bc40e94ed9` | Historical verification/configuration; no runtime diff |
| `verify/alpha62-full-browser-load` | `1189cc4eb7690c5fb2d59010c60e6b06cd2689e6` | Historical verification/configuration; no runtime diff |
| `verify/alpha62-quality-control` | `d97be1bfd148d4c05fcda0b14e3e6ad1f752b6e1` | Historical verification/configuration; no runtime diff |
| `verify/alpha63-affine-oracle` | `2f47c852f9e7473dfddb85f8504b3ebb2cd335bd` | Historical verification/configuration; no runtime diff |
| `verify/alpha63-engine-release` | `36c7368ca2742156eb16895957bb4f143705932e` | Historical verification/configuration; no runtime diff |
| `verify/alpha64-binding-release` | `b593e828fe931206d36c60a7ff0bcb22b6c48dad` | Historical verification/configuration; no runtime diff |
| `verify/alpha64-cross-browser` | `d8389b2cc6964e28be2c3374ad1eca8b53d0a1d8` | Historical verification/configuration; no runtime diff |
| `verify/alpha64-cross-browser-ubuntu24` | `7a17692bad0581c9bee612599c7c6da89dba45e5` | Historical verification/configuration; no runtime diff |
| `verify/alpha64-full-quality` | `16b2fe58e8de1672439b58b49352872fa7219561` | Historical verification/configuration; no runtime diff |
| `verify/alpha65-full-quality` | `675f5b19b6de7babdcde7acc1ec05537093cb06e` | Historical verification/configuration; no runtime diff |
| `verify/alpha65-grid-budget` | `254afe560676ee67d8077a2d9004d2adaf9676aa` | Historical verification/configuration; no runtime diff |
| `verify/alpha66-allocations` | `3a0bbdd93a9eb1500f5bfb06bd8d89c27c29fa03` | Historical verification/configuration; no runtime diff |
| `verify/alpha66-final-assembly` | `732c895c2532a3b164b15a61ddaec376548ace3f` | Historical verification/configuration; no runtime diff |
| `verify/alpha66-final-quality` | `e77ce7d42e2a071a89592bd5b92e1069e09d7683` | Historical verification/configuration; no runtime diff |
| `verify/alpha66-svg-native` | `4530d77487c141f11808c4015e696bfb79322eb2` | Historical verification/configuration; no runtime diff |
| `verify/alpha67-final-quality` | `3aa6b46b339cf97af9b9c51e45325adbbceb918d` | Historical verification/configuration; no runtime diff |
| `verify/alpha67-stable-disks` | `a98373226ce6be58d14b4976531164734fb94c76` | Historical verification/configuration; no runtime diff |
| `verify/alpha67-svg-latency-controls` | `2bba404d17329b0e74d54287a3572558734d8fcd` | Historical verification/configuration; no runtime diff |
| `verify/alpha68-extended` | `b5eb07842d3435aa2ae6fbfe840d0d8c57c25048` | Historical verification/configuration; no runtime diff |
| `verify/alpha68-mixed-disks` | `eb463b2ccb263375b9513736210bc367237c7e61` | Historical verification/configuration; no runtime diff |
| `verify/alpha68-stable-disks` | `b296e48cdc1f8fed595662d49f7702b239dd3805` | Historical verification/configuration; no runtime diff |
| `verify/alpha68-svg-phases` | `b469fd04972f99dff17cd9e0996ab6b96d09a760` | Historical verification/configuration; no runtime diff |
| `verify/alpha69-demo` | `fd46d1a1c6872d17b5eb52ef0bc6a2f77ce536ff` | Historical verification/configuration; no runtime diff |
| `verify/alpha69-packaging-baseline` | `60b35c04c5b741e13ea3e4325583967a645ebd80` | Historical verification/configuration; no runtime diff |
| `verify/alpha69-release-quality` | `60d62e4c137aef03ec33677f8731fa22f65bb4c6` | Historical verification/configuration; no runtime diff |
| `verify/alpha70-full-quality` | `4495b8e939d309eaebe6765eebdb928cd66b1d47` | Historical verification/configuration; no runtime diff |
| `verify/alpha71-corrected-browser` | `ec06fa9c3f04e0d3dc2381aff0728cd2b33c2fab` | Historical verification/configuration; no runtime diff |
| `verify/alpha71-full-quality` | `668160662de7a98f03e89d35438f479e30e998f9` | Historical verification/configuration; no runtime diff |
| `verify/alpha72-csv-oracle` | `b5464c0b3910620f70dd2ee9051486956b1940fe` | Historical verification/configuration; no runtime diff |
| `verify/alpha72-final-oracles` | `207c7d2e6d55a9080decbbc4004773f652999dd2` | Historical verification/configuration; no runtime diff |
| `verify/alpha72-full-quality` | `5737e2dcac91ef9b93ed128da0667ea82a638a2d` | Historical verification/configuration; no runtime diff |
| `verify/browser-retention-alpha66` | `da5d577db13c4442d6e37c88292c0a24649888b9` | Historical verification/configuration; no runtime diff |
| `verify/bubble-memory-lifetime` | `a81a107426f2740c0afb732739f37b7b2373f5ab` | Historical verification/configuration; no runtime diff |
| `verify/bubble-row-mask-benchmark` | `86198c3ee15443f4f718aac62de49df74a2ee26f` | Historical verification/configuration; no runtime diff |
| `verify/bubble-size-blocks-benchmark` | `4cc058bc8c476cfe65fa6c88687cb426e10359d0` | Historical verification/configuration; no runtime diff |
| `verify/bubble-size-cache-benchmark` | `c589f684af48c72c73481b1b90dffcf4a9e2d5e1` | Historical verification/configuration; no runtime diff |
| `verify/canvas-disk-memory` | `31ab603c6ff1ea671154fae26dbd583507630bc9` | Historical verification/configuration; no runtime diff |
| `verify/canvas-path-parity-diagnostic` | `c868e4c973279c7274989a151a7935e084d61377` | Rejected/preliminary Canvas variant superseded by final alpha.60 (a2c6fee) |
| `verify/canvas-renderer-controls` | `db067c5c1d5c76aa4dcfec362e77eba007e6392a` | Historical verification/configuration; no runtime diff |
| `verify/canvas-whole-path-comparison` | `f083ba6a327b0724d03f92986a5424ae709bb68d` | Rejected/preliminary Canvas variant superseded by final alpha.60 (a2c6fee) |
| `verify/canvas-whole-path-final` | `e216fac8d7c8c1466680bf5605e68a41f4add7f2` | Historical verification/configuration; no runtime diff |
| `verify/composed-summary-benchmark` | `f7cd8732d0247313fa237c0ce6995a5df292054c` | Historical verification/configuration; no runtime diff |
| `verify/continuous-bar-control` | `6fb7f6a503ee4b48bc2678aaff130070e42088e2` | Historical verification/configuration; no runtime diff |
| `verify/curated-mutation-witnesses` | `2dfa707ccbfdbc5e0e36efcab1f72e4784de81f3` | Historical verification/configuration; no runtime diff |
| `verify/detached-contour-memory` | `c9bc13fb556ca4f14cdfeab324480a72e340d42a` | Historical verification/configuration; no runtime diff |
| `verify/detached-seed-memory` | `121b290dde75d57a1d5e9b7281fe9900eda98ab6` | Historical verification/configuration; no runtime diff |
| `verify/direct-bubble-selection` | `ef1e56d91e299eebd510e32bb7a38eb0529da299` | Historical verification/configuration; no runtime diff |
| `verify/extended-quality-run` | `db83e7c83bfd41b7d91c8bd1d383ddca5936d603` | Historical verification/configuration; no runtime diff |
| `verify/fragmented-bar-benchmark` | `8d17b70db04302b9a5313247b63f88bf8ad95477` | Historical verification/configuration; no runtime diff |
| `verify/fragmented-scatter-benchmark` | `5217acc18f3beee091cac9af17a3ca8c40674907` | Historical verification/configuration; no runtime diff |
| `verify/fragmented-stack-benchmark` | `226ba6796f16aaa9f1eda51b65c6055aaa6b937b` | Historical verification/configuration; no runtime diff |
| `verify/grouped-bar-benchmark` | `d32ef6677d6bcdb275ce9325b7c6938d3e932fc1` | Historical verification/configuration; no runtime diff |
| `verify/grouped-memory-comparison` | `539a9553367c44a1854d8688a55266435effdb75` | Historical verification/configuration; no runtime diff |
| `verify/immutable-stack-cache-benchmark` | `f953918781db629887e09f57dd587cb7802933f7` | Historical verification/configuration; no runtime diff |
| `verify/immutable-stack-prefix-benchmark` | `56bad1fe227810c1e572c4fb9bbc8ded57966df7` | Historical verification/configuration; no runtime diff |
| `verify/native-buffer-benchmark` | `82800df94270e299e6c5cf26aad6ae093dd197b6` | Historical verification/configuration; no runtime diff |
| `verify/native-columns-benchmark` | `ba65a342fe77d06296122096c35b3366d14559b7` | Historical verification/configuration; no runtime diff |
| `verify/native-renderer-benchmark` | `8d08f38f5fe522a137fa863dd675c3b6a7a03caa` | Historical verification/configuration; no runtime diff |
| `verify/nonzero-grid-benchmark` | `5186d74bc93a28ffcfd8b544c94e99535136099e` | Historical verification/configuration; no runtime diff |
| `verify/packed-grid-benchmark` | `93acf2b6b7c2b97876acdf45421331fcf94c8f06` | Runtime file versions already in master ancestry |
| `verify/packed-stack-benchmark` | `df27d9ab1900fd3aebdd9fbad0fd1f33f3afd651` | Historical verification/configuration; no runtime diff |
| `verify/quality-shards` | `0ed85d58a0259901a361cbb9ddf0753e2a7f54d3` | Historical verification/configuration; no runtime diff |
| `verify/remaining-mutants` | `e6a66746c28f19a8c9734915363bf8af9cce25cd` | Historical verification/configuration; no runtime diff |
| `verify/renderer-path-final-alpha62` | `8624eaf45d4f6e692e586928136c6b9648f90693` | Historical verification/configuration; no runtime diff |
| `verify/scatter-grid-benchmark` | `b16d4838e668e7df7b4baa7b8864498e0dc203b5` | Historical verification/configuration; no runtime diff |
| `verify/stacked-stream-grid-benchmark` | `b57a7d0270ee4f674cb5047bb1ad9e3a1bb37bbd` | Runtime file versions already in master ancestry |
| `verify/stream-area-benchmark` | `331ac65c7e9a6b6b7e472a60e7b84fd4a9a83996` | Historical verification/configuration; no runtime diff |
| `verify/stream-bar-benchmark` | `f12aa74991ce7ae282810c4f263a8f181d38d00e` | Historical verification/configuration; no runtime diff |
| `verify/stream-bubble-benchmark` | `607a639537a1105a1e60676f25373473c3075b7a` | Historical verification/configuration; no runtime diff |
| `verify/stream-scatter-benchmark` | `281342adf00b31632947643b726afd63bec6550b` | Runtime file versions already in master ancestry |
| `verify/stream-scatter-benchmark-final` | `afe5acfd50c7c0334e0658d23ef0944c0c355dc4` | Historical verification/configuration; no runtime diff |
| `verify/stream-step-benchmark` | `04cb446db06bfdaa571e111261ae973521adf724` | Historical verification/configuration; no runtime diff |
| `verify/streaming-51-53-comparison` | `ae227e3e38fe812899ac536dbfda5cf457e354c2` | Historical verification/configuration; no runtime diff |
| `verify/svg-bubble-full-render-control` | `c9b728f0aece3eaa7e55e27aa19d6aa3b4518456` | Historical verification/configuration; no runtime diff |
| `verify/svg-path-blocks-comparison` | `0a78354aa08daab8f4c6ad80ee29faef61fbffdb` | Preliminary SVG serialization variant superseded by final alpha.61 (2b3c90b) |
| `verify/svg-path-blocks-final` | `cfb4c1a77719701d0f1ec3d4c10c68f9b2368384` | Historical verification/configuration; no runtime diff |
| `verify/synchronized-stack-fifo-benchmark` | `4224e336ef19622044182bc57fd51d7bd94a2dae` | Historical verification/configuration; no runtime diff |
| `verify/unified-stream-grid-benchmark` | `910e724baf2378ec6d59a328b1c0f78cae2a5a9a` | Historical verification/configuration; no runtime diff |

## Previously merged branches removed

Each listed tip was reachable from the audited master and verified against the remote ref before deletion.

| Branch | Original tip |
| --- | --- |
| `audit/alpha64-final` | `79fcd64b77074c12a1ff76152a645cb99281d7f6` |
| `audit/alpha85-independent-quality` | `985e8ee907e614994b4fbf22855d1257de1068a0` |
| `audit/alpha86-affine-navigation` | `b6eb048b9558c0a54beacf23f033ad1ab15e0366` |
| `audit/alpha87-logarithmic-navigation` | `eb0ea05025dbf96696399cf0d9076b2704986e4f` |
| `audit/alpha88-scale-precision` | `4643339a9b5a7c1ff57e31da1fe2c40df3d4880c` |
| `audit/alpha89-projection-hot-path` | `0566980c95c379eda390c01b22520eeb1ed06c78` |
| `audit/alpha90-log-scale-precision` | `1de158759d0c52e4c81263ab10c3cedd579c2e63` |
| `audit/alpha91-log-extrapolation` | `568c4999f711c300256950c41f2fd104b83f87a7` |
| `audit/alpha92-hit-geometry-precision` | `f7fa51a4a06eae1aa43703d9716653639904c752` |
| `audit/alpha93-sector-hit-precision` | `2babfbca3e75eef77589de5b6264c63e91bed227` |
| `audit/alpha94-exact-geometry-performance` | `fc2734c1f660c900a0ac65db42aa098752e2f6b7` |
| `audit/alpha95-grid-query-window` | `d2c6da9626f97d08aba0c142b06ce98febcc2d2e` |
| `audit/alpha96-radial-boundaries` | `3aa94aad556ec505f70d6a46ed8bc1daf24949cd` |
| `audit/alpha97-radial-prefix` | `b1a6a10951bdf159054018cabdb9ca203199a101` |
| `audit/alpha98-radial-index` | `d350f1f4f29d1f950e7360bc7e0dfa9dc69f806a` |
| `audit/alpha99-radial-nearest` | `575e3f70620b3f541e5ae543c5489b4e5f1adb33` |
| `audit/alpha100-radial-miss` | `ee65509a97c5a545485be0a010f1fe3b18007176` |
| `audit/alpha101-radial-range` | `a2302e55b06dc4ac7d82d44ea5e40d5b5f4a560d` |
| `audit/alpha102-radial-canvas-seam` | `5cc254a64f964d29a02292e69621d6063c2d7bcb` |
| `audit/alpha103-radial-directions` | `0598be2e052ebe3a73f75e5a25540a317c21f338` |
| `audit/alpha104-svg-arc-stability` | `0123897c1b107719c428b3d94cd2bb5dd63e1cd9` |
| `audit/alpha105-svg-local-radial` | `f53f7ad059025cfb7cf9bf5c4007f01291978bbb` |
| `audit/alpha106-radial-layout` | `99adbf29befc27e5af2c10f0571102e5d19e1d67` |
| `audit/alpha107-radial-tail` | `0bc237f662311cb6dc54a916f51f4b6ad97664d9` |
| `audit/alpha108-radial-leading` | `4e22453497b4c0f06ab324297e27ce4aa6e93aea` |
| `audit/alpha109-radial-exact-skew` | `d79c985dd34f4a952eb9635787800eaeaf47b70f` |
| `audit/alpha110-radial-quotient` | `170a8a1376437b9c2f85a4b33a1c8bfc62cb0db7` |
| `audit/alpha111-lttb-precision` | `e4bba5d3088826ea67e42f8eb0037dea17a85542` |
| `audit/alpha112-lttb-lattice` | `05414c0f245c65ea74ac6f43f12da8ef180b8a2b` |
| `audit/final-integration-2026-12-09` | `56fee189122c5c57bda5b7a20291f6a707df0ed5` |
| `audit/release-readiness-2026-12-09` | `654e55eb27b9dc692741398023eb148eed115aef` |
| `audit/test-quality-control-4c9435e` | `4c9435e2e2a17df23744629c6dbb889f2455062b` |
| `audit/test-witness-integrity-2026-12-09` | `df35d47c5ee4e38691d936385bbb769ab210848f` |
| `feat/alpha70-datum-inspection` | `8f373243cd2764c501ebafe0255b5f9524021cd7` |
| `feat/alpha70-datum-navigation-tested` | `8b3969d0a4ce40b6f51e02e4cf46f0c5d9b42904` |
| `feat/alpha70-datum-navigator` | `54f50c649769956ec84bc959823824e513c9e972` |
| `feat/alpha70-final-accessibility` | `6070006832d23d121d3576dbfef0135a188e0f6c` |
| `feat/alpha71-datum-highlight` | `9fb23ba35d5177b86ac35d6024f43123edd58758` |
| `feat/alpha71-final-highlight` | `5352611394ac3d0005fd3c26a42294f2060269a1` |
| `feat/alpha71-highlight-final-ci` | `eed712216464b9b46aa4d16eda34b505e98a736c` |
| `feat/alpha71-highlight-tested` | `2b14a8b8c01019b4e822fb67667f864bb34f46db` |
| `feat/alpha72-source-data` | `afa8a7189dfc775c919b2209afbe65154c1683aa` |
| `feat/alpha72-source-table` | `b93b4a9e9dd4283ccb44972220962976be64ef40` |
| `feat/alpha72-source-tested` | `0884b1950db9ad0a6b6c889816e5905ee98970fd` |
| `feat/alpha73-nice-ticks-final` | `3cb0b1d7651e32b3cd0a7e5e4d326ebf1909debb` |
| `feat/alpha74-utc-calendar-ticks` | `e995fcbbb7d23197a8ecb50737979d3de28c3b59` |
| `feat/alpha75-axis-label-layout` | `e927da3d298a1182b31c998ff85751c99a2fe14a` |
| `feat/alpha76-automatic-insets-final` | `27e61d0b71c259e6c6b30fc374ba6510339acf22` |
| `feat/alpha77-axis-spacing` | `8c57ae4750debbe7463745b475a2f3fcc645e1fe` |
| `feat/alpha78-layout-aware-zoom` | `fa758a2789072736bbca232c09f5ad2c95753545` |
| `feat/alpha80-layout-aware-pan` | `b8c0bb07cb62683b17f1ad79de395c62b5d4a425` |
| `feat/alpha81-axis-label-rotation` | `152b31a16482622570d845ebe05cf6efa132b6d1` |
| `feat/alpha82-grapheme-label-truncation` | `0b65121d51eaff5420c3ed33f1263a4f64a0b900` |
| `feat/alpha83-adaptive-axis-labels` | `2d4d88089bfb196648e86a89b4a527b5a17f8f32` |
| `feat/alpha84-adaptive-grid-density` | `f45d2e2ace86118fca1ceac4d62db33902b7503a` |
| `feat/alpha85-pinch-navigation` | `da22e49afd43fc7df2eb018d20de5ed30faf8f24` |
| `fix/alpha69-final-readiness` | `39d1ebd960cc06ce5f4ce0c6305fc370f9291919` |
| `fix/alpha69-package-readiness` | `ed60c589aac7096bd0a31f7b2025201ab3c4e9b8` |
| `fix/alpha72-final-source-contract` | `42d38edcc2d874e23b4f9f2c893ffaac22e4df3b` |
| `fix/alpha72-source-reader` | `c8ce9467a90153be838833a1bb09fde37af398a6` |
| `fix/binding-lifecycle-controls-alpha64` | `db3939f413f3b74bfac05269e5fd065bbb7f691c` |
| `fix/binding-release-final-alpha64` | `42b84dd0cf543b873429ea0983280ca1898bff18` |
| `fix/bounded-hit-grids-alpha65` | `4833cb267179d969d89858e611c1ceeaaca0c0ee` |
| `fix/bounded-hit-grids-final-alpha65` | `63795672a6dabc8ed654bb0862fa81534d771688` |
| `fix/canvas-extreme-clipping` | `5a5067995b7b9b812a30a8ef64d0612e502ac2dc` |
| `fix/dom-binding-release-alpha64` | `c87ab6daff000b3226b94cc8ab739a20c9ef1074` |
| `fix/engine-release-alpha63` | `9d22e47df6c4cd18e659a2fa0a1b479c323a2c55` |
| `fix/extreme-projection-alpha63` | `4922c44f011ba278538a6cb4a45bc91f7246aa40` |
| `fix/mixed-append-accessors` | `6634c6cfbb2e8a4115483279bc5883c55ae2e5eb` |
| `fix/updater-release-alpha64` | `14b07cf60907da7d3d7e631ce40f11d61e3bb956` |
| `perf/aligned-stack-ordinals-final` | `f6b2c48e38779a3ec60b3b5319898ddf1acafdd7` |
| `perf/alpha66-final-assembly` | `b97f01718a1d602695563d22e19b50610a7fcbcd` |
| `perf/alpha67-final-canvas-path` | `072439d88c806371eaf86e2087d255ee699929ab` |
| `perf/alpha68-disk-hysteresis` | `a02455dac627aca44812b63ea1c0353a97b1edd5` |
| `perf/alpha79-prepared-viewport-layout` | `93ba8d9da5859aaa148c396db4e1834bb54fd622` |
| `perf/bubble-row-mask` | `7bfc59b580b43ab4919e94fdcd17ea7951025a68` |
| `perf/bubble-size-blocks` | `05b9b8fc6ce8dd713a3cf9118956d3ae7e818a4e` |
| `perf/bubble-size-cache` | `2f17f2d8c9f802d20ef685f8ca78a8ffd9cdacfe` |
| `perf/canvas-disk-path-alpha62` | `a1b0d302ff415c42c25feb59ed90aa29850cb5c2` |
| `perf/canvas-stable-path-alpha67` | `cad7455cbad201cf2c3d6dd9d9349b3e010d5e9f` |
| `perf/canvas-viewport-alpha59` | `f4644791faa0ca0b046884e157c7bb47f3271750` |
| `perf/canvas-whole-path-final` | `a2c6feecb4c85a7e80543e30fc30c0522293e8a3` |
| `perf/compact-columnar-hits` | `c10a08aacb789b649b5911a012863f7ccbc2d8db` |
| `perf/composed-source-fifo` | `50bacda591799ec6a22f73072c1bf58e35acdbd5` |
| `perf/detached-contour-seeds-final` | `656b2e654d7122bb91ef41086391abccea55af84` |
| `perf/detached-stream-seeds` | `b9dd3df4c350765dce67c4caabd442140aa9d194` |
| `perf/direct-bubble-selection` | `5a672376e8f336902a3c78fa328d417e83bf1d11` |
| `perf/exact-bubble-allocation-alpha66` | `92a165d02a6a89c985b1500a6459e51261ef2625` |
| `perf/exact-bubble-allocation-final-alpha66` | `bfff0a77af200573170cae3124e0cbb296d74648` |
| `perf/exact-duplicate-hit-runs-final` | `e2e5015605626a4dd0ee3cbda046a50c8e206b39` |
| `perf/fragmented-bars-alpha57` | `59fbd47c245db3768a6ab2da583d50cec769b7ed` |
| `perf/fragmented-scatter-alpha56` | `66071d3203974a46c1894bcd5f92f32b8aaa2d1e` |
| `perf/fragmented-stack-stream-final` | `bbe3311a033310b8b087f38b1d9ea6964f69490c` |
| `perf/grouped-column-layout-final` | `1ab1f71b7a0c49ad9c0eef12986c30a13444322a` |
| `perf/immutable-stack-cache` | `a96538fc2021bd4d320e57f10cbe2c0a65de96ee` |
| `perf/immutable-stack-prefix` | `27c2c93591e81cb53f50b7177f81a7e467072bed` |
| `perf/incremental-area` | `914e371de61265be1b7784e89fc3c90e96e7a314` |
| `perf/incremental-bubble-final` | `3fa0cba82797a54160d0bc78623ec2b4d3791196` |
| `perf/incremental-overlay-bar-final` | `45f8197b19527c1e86eb7558c6e60bf9d2b63a54` |
| `perf/incremental-scatter-final` | `ba18356b414e28b59be3adb93512cd39f7dfa199` |
| `perf/incremental-scatter-grid` | `d10941766e8386b86d8ae1b7e1bc45fcdd7f415e` |
| `perf/incremental-step-line` | `a7088260c43f3b5f33903e89e2573bb60fe4e137` |
| `perf/native-buffer-ownership` | `4f70b88327d7829230d4f81b5a0784f2c08257fc` |
| `perf/packed-hit-grid-final` | `0a6a05ff573079d61a361e5274a29ceb5b31912e` |
| `perf/packed-stack-preparation-final` | `7b16f9f4f30e87f199c46618ea12f25aea8fa294` |
| `perf/renderer-allocation-alpha66` | `bcfba2efb150afd104e4892b085c4774543bde68` |
| `perf/renderer-path-admission-alpha62` | `94bc93f87cd2011cfc8f548167cae1b2d9af34af` |
| `perf/renderer-path-final-alpha62` | `828d58b74148ade0dbceed4005d66da716f8ed72` |
| `perf/scalar-columnar-geometry` | `a1a44da18aa6ebd1d75f73fb81131fdfb94603d0` |
| `perf/stacked-stream-geometry-final` | `b328a8fd9a13fbc45bb791966919c0eac23b95f7` |
| `perf/svg-fifo-alpha58` | `d76cadbbd5fef256a6d9f2e7c262b4cfcd7d1fcb` |
| `perf/svg-path-blocks-final` | `2b3c90b69e7c0292d19cc1a5ac6c2e3fa457483f` |
| `perf/synchronized-stack-fifo` | `e0b3948a932e1f9e87bf5f37d1aa6b6dc99d5b42` |
| `perf/unified-stream-grid-final` | `195cfe539e6ce94a8dd254fe83b5f2b410abf0f8` |
| `test/alpha79-layout-performance-ownership` | `e0037e9ef4af155fe999a7d8e0f1fdaa7bd00204` |
| `test/canvas-disk-memory-probes` | `876b71168ca295d3d9b882a70277fa3930886d1e` |
| `test/curated-mutation-witnesses` | `2263abe97b47226e692cefa692e395b3fd78e4f1` |
| `test/extended-quality-final` | `637693ca66f9ff0f5c58cae2a7cdafb59ff09a7b` |
| `test/grouped-memory-lifetime` | `ded35146d3ab16e970c71ac9784c872ada0c4460` |
| `test/renderer-browser-probes` | `d220dfba2d51e83664b8ea03c2f1ab47d31d4ba3` |
| `test/sharded-quality` | `072738299bb1f548cf900098000948ce75a2d424` |
| `test/streaming-optimization-final` | `3294265d720e294e560a45f67a95d505bbac77a7` |

## Final functional integration

The last historical functional branch, `audit/alpha113-lttb-collinear` (original tip `f0fab4604fcebb58d5b7c1c6c11d68a731f31075`), was actually merged with the current segmented sampling implementation rather than archived without changes. Its verified candidate is `2e8a6d621c86afef3623b06d63534aaec177b50a`.

The integrated alpha.113 candidate [`2e8a6d6`](https://github.com/Shelamkoff/plotjs/commit/2e8a6d621c86afef3623b06d63534aaec177b50a) passed [Check](https://github.com/Shelamkoff/plotjs/actions/runs/48682774569) (1335/1335 tests on both Node 22 and 24, exact public declaration/API checks and package installation), [Extended quality](https://github.com/Shelamkoff/plotjs/actions/runs/48682774637) (216/216 jobs including 197/197 mutation groups, 596 curated IDs, numerical oracles, seven browser-load shards, six retention workloads and all three browser compatibility jobs), and [Ring segmented snapshots](https://github.com/Shelamkoff/plotjs/actions/runs/48682774625) (5/5 jobs). The independent LTTB oracle checked 2778 datasets, 153619 input rows, 65811 selected indices and 5556 ring-storage comparisons on each runtime, all exact. The corrected witness distinguishes endpoints that admit the eighth-unit lattice from endpoints on a coarser lattice; no production change was needed after the integration commit. The five added collinearity mutants were killed.

The earlier diagnostic timeout in [Canvas prefix raster audit](https://github.com/Shelamkoff/plotjs/actions/runs/48679408001) was resolved by isolating the same heavy scenarios into individual browser pages and chart-family CI shards, separating navigation from benchmark execution. On [`4adb1d9`](https://github.com/Shelamkoff/plotjs/commit/4adb1d9abfc4f0703133187a445569f4ecc452cc), the [repeat audit](https://github.com/Shelamkoff/plotjs/actions/runs/48774432118) passed all nine jobs. Chromium completed 13 fixtures/312 exact full-buffer comparisons, Firefox 12/288, and WebKit 12/288. All 37 fixtures, all 111 fixture/restore-variant combinations and all 888 ordered frame comparisons were exact, with zero differing pixels and no unstable reference results. Display P3 was exercised in Chromium; the capability probe did not admit it in the tested Firefox and WebKit configurations. No production rendering changes or reductions in workload, repetitions or comparison accuracy were made. The evidence applies to the experimental prefix restoration diagnostic, not to an enabled production optimization or arbitrary host environments.

The 122 previously merged branches and 104 archival branches were deleted in the two confirmed cleanup runs. The [final cleanup](https://github.com/Shelamkoff/plotjs/actions/runs/48684473265) then removed the integrated feature ref and temporary maintenance ref atomically. Its log records `deleted=2 remaining=1`; a subsequent remote branch inventory confirmed only `master` at `6637307cb951d0db591329ad0ca00c8398453284`. All 227 original non-default refs were retired, with the original development histories reachable from master. The additional temporary maintenance ref was also removed. The maintenance scripts are not part of the production tree.

The [Pages deployment](https://github.com/Shelamkoff/plotjs/actions/runs/48684877465) succeeded on the accepted master commit. Its live revision check confirmed `6637307cb951d0db591329ad0ca00c8398453284` and all 30 Chromium desktop/mobile chart selections passed without browser errors. See the [public demo](https://shelamkoff.github.io/plotjs/).

## Ongoing branch policy

Use the single default branch `master` for accepted work. Temporary integration or audit refs are permitted only while a concrete verification is active; remove them immediately after their changes are accepted or explicitly rejected and their history preserved. Do not retain historical CI-only branches or create a new branch for each routine test run.
