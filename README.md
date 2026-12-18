# AMI Fishing Advisor

A static, catch-and-release trip comparison app for Anna Maria Island. No build, install, or API key is required. Open `index.html`, or serve the folder with `python3 -m http.server 8080`. `best-windows.html` searches complete sessions over the next 48 hours. The third tab, `winter-tactics.html`, contains the winter presentation rules, first-choice/backup table, and location tactics. That guide is static, works offline, and makes no forecast requests.

## Travel assumptions

- Rental dock: no travel.
- Bridge Street Pier: 10-minute walk each way, editable estimate.
- Cortez Beach (sand and erosion-groin options): 5-minute walk each way, editable estimate.
- Longboat Pass: 5-minute / 1.5-mile drive each way; lower traffic potential.
- Palma Sola: use 15 minutes of a 12–15-minute / 5.8-mile drive, plus an editable traffic allowance (default 10 minutes) each way. This is not live traffic.
  Travel estimates are used only to prefer shorter travel when fishing-condition scores are close. They do not shift the assessment time, reduce a score, or exclude a location. Assessment outputs show no travel schedules or minutes available fishing.

## Decision model

`fishing-core.js` contains deterministic parsers and trip/window evaluation, shared by both pages. Every location is assessed over the same 90-minute fishing window from the selected time, with samples every 15 minutes and at the end. Weather, gusts, known alerts, exposed-site waves, daylight, modest habitat factors, contribute. Suitability is a heuristic, not a catch probability. Outcomes within the same 3-point fishing-condition band prefer shorter travel. Fishing fit is the score; no time-budget multiplier is applied. The all-place search shows up to two non-overlapping windows per destination; selecting one place searches that place only. Unknown critical data and unsuitable intervals are explicitly excluded.

Open-Meteo provides hourly weather and offshore waves. NWS hourly weather is a fallback resolved through the coordinates' point metadata. Both APIs use absolute UTC times. NOAA water temperatures are fresh nearby observations; no future temperature or fixed bay adjustment is invented. The tide value and chart use identical interpolation between official NOAA 8726243 high/low predictions. This regional elevation proxy is not a current prediction or water depth. No synthetic tide or baseline wind/waves is substituted into forecasts. NOAA temperature trends compare the nearest 24-hour observation.

The simulator is explicitly separate from forecasts. Session preferences persist locally; observations of clarity apply to the comparison until cleared. Feeds refresh every 10 minutes and after returning to a stale page. In-flight refreshes are canceled together and older requests cannot overwrite newer results. No third-party styling runtime is needed.

## Validation

Run `node --test tests/core.test.cjs`. Tests cover API units, missing/stale data, tide interpolation, timestamps, hazards, full-session checks, travel-only tie preferences and identical assessment windows, ties, clarity overrides, and window search.
