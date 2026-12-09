# Test quality audit

Baseline: d5c8e5b3ce529564a8bf6bda1b305d87dbd3ee9c. The earlier ordinary checks reported 991 tests, no failures, cancellations, skips or todos on Node 22/24. That is a successful execution result, not a certificate of test quality.

Method: the contract-first and independent-oracle rules from the user's testing reference (Shelamkoff/skills, b5ea045) and vendored original TDD reference (f72828b) guide review. Behavior tests use the documented public chart/data/renderer/interaction seams. Internal performance certificates and architecture tests are reviewed separately; they cannot substitute for observable behavior. Preserve all supported inputs and features. No arbitrary expectation changes, broad exception swallowing, fake success or skipped required scenarios. Use independent literal or mathematical expectations for behavior, differential tests for optimization parity, real browser boundaries for host behavior, and explicit resource/operation budgets for internal performance claims.

## Inventory and evidence

At the baseline there are 131 top-level Node test files (about 1.1 MB), 40 JS/Python verification scripts, 16 CI workflow definitions and 92 benchmark files. Review each family against its public contracts; a scan or existing green run does not mean every test has been independently reviewed.

## Confirmed finding: mutation runner false kill

The prior classifier used the process exit code and TAP total tests/fail counts. A real module-initialization error was reproduced in a disposable Node 22 process: the runner emitted one failed file-wrapper test, and the old classifier returned killed, although the actual contract test never ran. A separate nested runner experiment showed that inheriting NODE_TEST_CONTEXT can produce an exit-zero run without executing files.

The new runner evidence requires actual node:test terminal events, nonempty per-file summaries, consistent totals and exactly the original witness identities. Missing files, empty files, disabled/filtered tests, hook failures and process errors are not kills. Unexpected exceptions inside a previously executed test body still fail the contract; legitimate nested child failures are supported. The ordinary suite uses the same completeness checks, with explicit file discovery. New runner fixtures execute real isolated Node subprocesses. No production chart algorithms are changed.

The remaining review must inspect behavior expectations and shared oracles, especially cache/streaming differential tests, exact arithmetic, host doubles, layout, interaction and browser rendering. Curated mutation coverage is not a whole-source score. Do not mark the complete test audit finished until the individual families have been reviewed.

## First behavioral witness review

- Culling: the old randomized case chose Line/Area/Step via trial % 3 and storage via the same expression. Line was always a row input, Area and Step always ordinary columns. Two conditional continues could discard generated cases without accounting. The replacement explicitly crosses all four axis types, two orientations, five contour variants and four storage modes, six fixtures each (960 checked cases), with a valid viewport by construction. Its edge-selection oracle is independent of culling but deliberately uses the full unculled scene for projection. Full selected geometry and original hit provenance are compared. The deterministic crossing test checks the entire ordered contour and Area closure rather than testing whether one X/Y scalar occurs anywhere in the old buffer. This is a relative geometry oracle, not an independent proof of scale arithmetic.
- Data updates: original array-preservation checks sometimes compared the same caller-owned array or constructed expectations after invoking the operation. Capture detached expected inputs before the call and verify exact original configuration/incoming array preservation, plus the retained output after later caller mutation. The documented sharing of caller-owned point records is unchanged.
- LTTB: the independent Python Fraction oracle had only exercised rows and ordinary columns. Extend it to actual wrapped contiguous/segmented RingBuffer snapshots and explicit long-bucket fixtures (including gaps, ties and wide-exponent coordinates). Expected picks still come solely from Fraction, not from another production selector.

## Additional public behavior witnesses

- The visibility rejection scenario formerly asserted the frame reference but did not exercise the cached hit index named in its promise. Warm the chart-owned index at a literal bar observation, reject the incompatible viewport update, verify the exact previous result, scene and render count, then demonstrate recovery with a valid visibility update.
- Sampling scene tests formerly derived expected selected indices from the production selector. Use worked literal bucket winners for the fixed examples. The detached-update scenario now actually updates the chart, verifies the changed winner and disappearance of the prior target, and checks the old detached scene and index.
- Isolate random sequences in the stack and directory oracle file so filtered execution does not change subsequent fixtures.

## Whole-suite inventory and execution measurements

The audit workflow produces a per-file AST inventory, actual test identities and counts, and V8 line/branch/function coverage of observed compiled library modules on Node 22/24. It does not award a quality score or change expectations based on coverage. Unobserved library modules are listed explicitly rather than disappearing from the report. The initial text scan covered all 132 top-level Node test files at this stage; the AST inventory supplies reproducible review candidates, not a proof of semantic correctness. In particular, three files import experimental benchmark helpers (canvas frame reuse, dirty-region and disk dedup); their tests remain executed and are reported separately. Infrastructure tests likewise remain executed but are not library contract evidence. Internal or mixed suites need manual review of whether their invariants justify coupling. Broad exceptions, conditional exclusions and matching identifiers are candidates for review, not automatic bugs. No new coverage threshold or test exclusion is introduced. The expanded Fraction sampling oracle is an explicit job independent of the JS test suite.

## Lifecycle and scheduler witnesses

Expected cleanup failures now compare the exact thrown host error or the ordered nested errors. Previously a regular expression matching the aggregate cleanup message could also accept an AssertionError from a lifecycle observer, concealing a broken destruction contract. Failed-render tests distinguish the rejected candidate from the committed scene and verify recovery. The scheduler tests explicitly observe whether cancelled factories are evaluated, force the missing-host API scenario instead of conditionally bypassing it, and execute a fresh process for import-time DOM access rather than relying on a module imported before the test began. The bounded append witness now rejects any discarded indexed read, not only index zero, and its name no longer claims allocation measurement that it does not perform.

## Public contract negative controls

Add deliberately broken production copies to the curated mutation catalogue (never change the real library sources): missing destroyed-frame guard, suppressed update-observer errors, premature render commit, stale hit index, lost latest scheduled payload, cancellation before ticket detachment, cancel accidentally committing, missing native scheduler receiver, wrong retained suffix and input-array mutation. These are behavioral negative controls, not additional production features. The audit job executes them against the normal public witnesses with the same strict execution-evidence gate. The mutation catalogue grows from 276 to 286; the new controls require separate successful execution before claiming the expanded result.
