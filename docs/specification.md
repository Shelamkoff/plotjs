# PlotJS — roadmap

The normative alpha specification is [alpha-contract.md](alpha-contract.md) as superseded by [scale-svg-contract.md](scale-svg-contract.md) [bar-layout-contract.md](bar-layout-contract.md), [radial-contract.md](radial-contract.md), [multiple-axes-contract.md](multiple-axes-contract.md), [interaction-contract.md](interaction-contract.md), [overlay-contract.md](overlay-contract.md) and [viewport-contract.md](viewport-contract.md). Remaining features below are design targets, not implemented guarantees. The repository uses MIT; npm name availability and publication are not confirmed.

## Target architecture after the alpha

Core owns immutable configuration and revision tracking, data owns validated storage and source indices, scales own reversible transformations, layout owns measurements and clipping, series owns geometry, renderer owns presentation, interaction owns hit testing and viewport, components own legends/axes/tooltip, plugin API owns ordered hooks and teardown. No renderer-specific objects in math or scale contracts. A second renderer is the first proof of the abstraction. Keep a single repository and ESM subpaths until independent release needs arise.

Future decisions to resolve before coding affected slices: direct string category keys; calendar-aware time ticks and formatting; additional independent X axes; automatic category bandwidth, percent stacking and stacked areas; shared and independent series buffers with explicit copy/borrow ownership; append/eviction and revision invalidation; reduction algorithms preserving gaps/extrema and source indices; hit testing metric, ties and keyboard navigation; theme tokens and CSS-variable bridge; renderer capability negotiation and SVG export; plugin hook failure/cleanup and event reentrancy. No silent fallbacks, hidden data alteration, or speculative abstraction. WebGL/workers only after measured need.

## Verification and sequence

1. Write tests for numerical/data contracts, then implement the scale and scene. Verify finite endpoints, monotonicity, inverse tolerance on well-conditioned domains, extreme and subnormal ranges, gap behavior, invalid inputs, unknown/duplicate series, and input nonmutation.
2. Implement renderer and chart lifecycle against tests; verify allocation guards and update validation ordering. Smoke-test actual Chromium using the demo. Typecheck declarations and package entry points.
3. Audit the bounded scope, disclose unverified browsers and unimplemented requirements. Add nice ticks, direct string categories and calendar ticks, other marks, automatic label layout and accessibility before a general-purpose release. Add property-based random cases, cross-renderer tests, visual regression and a reproducible browser benchmark suite before claiming performance. Benchmark original and rendered point counts separately; measure initial rendering, incremental updates, zoom/pan, memory and long tasks at comparable visual fidelity.
