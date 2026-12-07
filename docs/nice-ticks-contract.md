# Decimal linear tick policy (alpha.73)

The public pure helper `niceLinearTicks(domain, count = 5)` produces numeric ticks within a finite ascending linear domain. The existing `LinearScale.ticks` and `NumericScale` contract are unchanged. `AxisSpec.tickMode` and the shared axis-label options accept `'even' | 'nice'` in alpha.73 (alpha.74 adds [calendar mode](calendar-ticks-contract.md)); undefined uses the previous tick behavior. Explicit even mode also preserves existing log, time and category behavior. Nice mode on a non-linear axis and unknown modes are rejected. The helper uses the same domain and tick count validation as LinearScale (integer 2..1000).

## Grid selection

Read each endpoint's shortest decimal spelling that roundtrips to its binary64 value. Compute the decimal span exactly in integer units, with three extra decimal places to accommodate up to 999 intervals. Choose the smallest decimal step of the form 1, 2 or 5 times an integral power of ten that is at least span / (count - 1). Compute the first and last grid ordinals by signed integer ceiling and floor; no endpoint insertion or domain rounding. Convert each decimal grid value to binary64 independently, rather than adding a rounded step repeatedly. Drop any duplicate rounded value. All returned ticks are finite, strictly increasing, inside the original domain, and number at most count. If fewer than two distinct grid values survive, return the existing evenly subdivided linear ticks, including both endpoints. This explicit fallback handles narrow windows, sparse grids and binary64 quantization. Negative zero on a decimal grid is normalized to zero; fallback follows LinearScale semantics.

The decimal arithmetic defines the tick policy, not a new exact-decimal data model or a guarantee of exact binary64 distances between ticks. The exponent and integer sizes are bounded by the binary64 domain; at most count grid ordinals are examined. No unbounded search, no full-domain extension, no per-datum work or runtime dependency. The optional path uses BigInt and decimal conversion, so its CPU cost differs from ordinary ticks.

## Integration

Logical X and all independent logical value axes may use the mode. Ticks are calculated on the visible domain after viewport validation; full domain, strict mapping, orientation, geometry, culling, sampling, hit testing, scale methods and the renderer contract are unaffected. Canvas and SVG consume the same tick records. Existing custom formatting receives the actual numeric tick values. The existing default numeric formatter and duplicate-label fallback are unchanged. This is not automatic label measurement, pixel-based density, endpoint expansion, log/calendar ticks or a collision avoidance algorithm.

Verification includes representative decimal grids and signed domains, no-grid/one-grid fallback, extreme finite and subnormal domains, bounded deterministic binary64 endpoint fuzzing, logical and physical axes, independent axes, strict option validation, unchanged geometry, type consumers, and Canvas/SVG smoke parity. The actual CI result and broader extended verification status are recorded separately.


Alpha.84 optionally derives the numeric candidate count for an axis from its reference pixel span with ticks: auto, and thins the resulting positions on the final physical range. The standalone niceLinearTicks helper is unchanged. See [adaptive tick density](axis-label-layout-contract.md#adaptive-tick-density-alpha84).
