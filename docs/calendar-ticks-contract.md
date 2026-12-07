# UTC calendar time ticks (alpha.74)

The pure public helper `calendarTimeTicks(domain, count = 5)` returns integral UTC epoch milliseconds within the ascending, finite ECMAScript Date domain. Validation uses TimeScale and the common tick-count range 2..1000. The optional axis setting `tickMode: 'calendar'` is valid only on time axes; other scales reject it. Existing `NumericScale.ticks`, `TimeScale.ticks`, default `even` mode and linear nice mode retain their previous contracts.

## Supported grid and selection

In order, select the first grid with at least two and at most count in-domain boundaries, inclusive of matching endpoints:

- 1, 2, 5, 10, 20, 50, 100, 200, 500 milliseconds.
- 1, 2, 5, 10, 15, 30 seconds; 1, 2, 5, 10, 15, 30 minutes; 1, 2, 3, 6, 12 hours.
- 1 or 2 UTC days, aligned to 1970-01-01; 1 or 2 UTC weeks, aligned to Monday 1970-01-05. Two-day and biweekly grids do not reset at month/year boundaries.
- 1, 2, 3 or 6 months, then 1/2/5 times powers of ten years up to 1,000,000 years, aligned to January of astronomical year zero. Month boundaries always occur at UTC midnight on day one; calendar years use Gregorian rules, including year zero, negative years and extended years. Quarter boundaries are January, April, July and October.

This is a fixed deterministic ordering, not a minimum visual label-spacing guarantee. The count is a ceiling, not a target to be met exactly. If no supported grid has 2..count boundaries, return ordinary `TimeScale.ticks(count)`, which can include non-calendar-aligned endpoints and deduplicates submillisecond subdivisions. No domain expansion, hidden endpoint insertion or sorting of data.

Exact signed integer division on BigInt epoch values computes fixed-grid ordinals without unsafe subtraction across the full Date span. Month-grid ordinals fit exact integers; real dates are constructed with setUTCFullYear, avoiding Date.UTC's 1900 offset for years 0..99. Candidate counts are calculated before materializing any ticks; at most count ticks are emitted, without scanning dates outside the window. No per-datum work or runtime dependency.

## Integration and limits

Both logical X and numeric value axes, including named value axes and horizontal orientation, support the mode. Ticks are calculated on the visible domain after strict viewport validation. Full domain, strict scale mapping and inversion, geometry, hit testing, sampling and renderer APIs remain unchanged. Both renderers consume the same tick records. Labels remain full UTC ISO strings unless the caller supplies a custom formatter. Locale/zone formatting does not alter tick positions; local calendar intervals, DST-local alignment, leap seconds, collision detection, automatic label measurement and adaptive date label formatting are not implemented. ECMAScript Date uses UTC proleptic Gregorian dates with 86,400,000 ms per day.

Verification includes representative subday and Monday week grids, leap and century years, independent Gregorian civil-day calculations (including negative/extended years), full Date-range bounds, seeded random domains, custom formatting, viewport and axis orientation, unchanged geometry, strict options, package import checks and real browser renderer parity. See verification for actual run results.


Alpha.84 optionally uses ticks: auto to select the bounded candidate count and retain a physically separated subset of UTC ticks. Calendar alignment of retained candidates follows the existing grid/fallback policy. The standalone helper remains unchanged. See [adaptive tick density](axis-label-layout-contract.md#adaptive-tick-density-alpha84).
