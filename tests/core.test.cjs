const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../fishing-core.js");
const now = Date.UTC(2026, 11, 16, 14),
  M = C.MINUTE,
  H = C.HOUR;
function fixture() {
  const d = C.makeSimulation(
    {
      wind: 7,
      gust: 10,
      degrees: 45,
      air: 68,
      water: 68,
      wave: 1.5,
      cloud: 30,
      rain: 0,
    },
    now,
  );
  d.tides = [
    { time: now - 12 * H, height: 0, type: "L" },
    { time: now - 6 * H, height: 2, type: "H" },
    { time: now, height: 0, type: "L" },
    { time: now + 6 * H, height: 2, type: "H" },
    { time: now + 12 * H, height: 0, type: "L" },
    { time: now + 18 * H, height: 2, type: "H" },
    { time: now + 24 * H, height: 0, type: "L" },
    { time: now + 30 * H, height: 2, type: "H" },
    { time: now + 36 * H, height: 0, type: "L" },
    { time: now + 42 * H, height: 2, type: "H" },
    { time: now + 48 * H, height: 0, type: "L" },
    { time: now + 54 * H, height: 2, type: "H" },
  ];
  d.feeds.tides = { ok: true, time: now };
  return d;
}
const spot = (id) => C.SPOTS.find((s) => s.id === id);
test("marine imperial heights remain feet, not inches", () =>
  assert.equal(
    C.marineFromOpenMeteo({
      hourly_units: { wave_height: "ft" },
      hourly: { time: [now / 1000], wave_height: [3.48], wave_period: [6] },
    })[0].wave,
    3.48,
  ));
test("metric waves are converted using explicit response units", () =>
  assert.ok(
    Math.abs(
      C.marineFromOpenMeteo({
        hourly_units: { wave_height: "m" },
        hourly: { time: [now / 1000], wave_height: [1] },
      })[0].wave - 3.28084,
    ) < 0.00001,
  ));
test("unknown wave units fail instead of implying calm water", () =>
  assert.throws(() =>
    C.marineFromOpenMeteo({ hourly_units: { wave_height: "inch" } }),
  ));
test("missing marine data stays missing", () => {
  const d = fixture();
  d.marine = [];
  assert.equal(
    C.evaluateTrip(d, spot("beach"), now, {}, now).status,
    "Unverified",
  );
});
test("empty feeds never create a future GO recommendation", () =>
  assert.ok(
    C.rankTrips(C.emptyData(), now + 48 * H, {}, now).every((t) => !t.eligible),
  ));
test("hourly lookup never extends the last forecast beyond its interval", () =>
  assert.equal(C.atHourly([{ time: now, wind: 1 }], now + H), null));
test("forecast time is UTC and independent of browser timezone", () => {
  assert.equal(C.noaaTime("2026-12-16 14:00"), now);
  assert.equal(
    C.weatherFromOpenMeteo({
      hourly: {
        time: [now / 1000],
        wind_speed_10m: [10],
        temperature_2m: [68],
      },
    })[0].time,
    now,
  );
});
test("tide interpolation hits the official event height and uses no secondary shift", () => {
  const d = fixture();
  assert.equal(C.tideAt(d.tides, now).height, 0);
  assert.equal(C.tideAt(d.tides, now + 6 * H).height, 2);
  assert.ok(Math.abs(C.tideAt(d.tides, now + 3 * H).height - 1) < 1e-9);
});
test("tides outside bracketing predictions are unavailable, not sine waves", () =>
  assert.equal(C.tideAt([], now), null));
test("tide stages describe height, never a claim of strong or slack current", () => {
  assert.equal(C.tideAt(fixture().tides, now + 2 * H).stage, "Rising");
});
test("35 mph easterlies block dock and pier rather than rewarding shelter", () => {
  const d = fixture();
  d.weather.forEach((w) => {
    w.wind = 35;
    w.gust = 40;
    w.degrees = 90;
  });
  assert.ok(
    C.rankTrips(d, now, {}, now).every(
      (t) => !t.eligible && t.status === "Avoid",
    ),
  );
});
test("thunderstorm code blocks every trip", () => {
  const d = fixture();
  d.weather.forEach((w) => (w.code = 95));
  assert.ok(C.rankTrips(d, now, {}, now).every((t) => t.status === "Avoid"));
});
test("the worst interval, including session end, can rule out a trip", () => {
  const d = fixture();
  d.weather.push({
    ...d.weather.find((w) => w.time === now + H),
    time: now + 90 * M,
    gust: 45,
  });
  d.weather.sort((a, b) => a.time - b.time);
  assert.equal(C.evaluateTrip(d, spot("dock"), now, {}, now).status, "Avoid");
});
test("alert onset and expiry are checked for the actual fishing session", () => {
  const d = fixture();
  d.alerts = [
    {
      start: now + 30 * M,
      end: now + 90 * M,
      event: "Severe Thunderstorm Warning",
    },
  ];
  assert.equal(C.evaluateTrip(d, spot("pier"), now, {}, now).status, "Avoid");
  assert.ok(C.evaluateTrip(d, spot("pier"), now + 3 * H, {}, now).eligible);
});
test("failed alerts do not mean all clear", () => {
  const d = fixture();
  d.feeds.alerts.ok = false;
  assert.ok(C.rankTrips(d, now, {}, now).every((t) => !t.eligible));
});
test("stale weather blocks recommendations", () => {
  const d = fixture();
  d.feeds.weather.time = now - 2 * H;
  assert.ok(C.rankTrips(d, now, {}, now).every((t) => !t.eligible));
});
test("traffic affects only the travel preference, not fishing conditions or window", () => {
  const a = C.evaluateTrip(
    fixture(),
    spot("causeway"),
    now,
    { traffic: 0 },
    now,
  );
  const b = C.evaluateTrip(
    fixture(),
    spot("causeway"),
    now,
    { traffic: 60 },
    now,
  );
  assert.equal(a.start, now);
  assert.equal(a.end, now + 90 * M);
  assert.equal(a.start, b.start);
  assert.equal(a.end, b.end);
  assert.equal(a.score, b.score);
  assert.equal(a.eligible, b.eligible);
  assert.ok(a.travel < b.travel);
});
test("Longboat uses five minutes each way regardless of Palma traffic", () =>
  assert.equal(C.travelFor(spot("pass"), C.preferences({ traffic: 45 })), 5));
test("walk-only removes both drives", () =>
  assert.ok(
    C.rankTrips(fixture(), now, { access: "walk" }, now).every(
      (t) => t.spot.mode === "walk",
    ),
  ));
test("legacy total budgets and setup times cannot disqualify a location", () => {
  const t = C.evaluateTrip(
    fixture(),
    spot("causeway"),
    now,
    { budget: 30, setup: 30, traffic: 60 },
    now,
  );
  assert.ok(t.eligible);
  assert.equal(t.end - t.start, 90 * M);
  assert.equal(t.score, t.fit);
  assert.equal(t.fishMinutes, undefined);
  assert.equal(t.home, undefined);
});
test("equal fit and utility prefer shorter travel", () => {
  const a = { eligible: true, score: 50, travel: 5, spot: spot("pass") },
    b = { eligible: true, score: 50, travel: 3, spot: spot("pier") };
  assert.equal([a, b].sort(C.compareTrips)[0], b);
});
test("all locations are assessed over the same window regardless of travel", () => {
  const trips = C.rankTrips(fixture(), now, { traffic: 60 }, now);
  assert.ok(trips.every((t) => t.start === now && t.end === now + 90 * M));
});
test("manual clarity override is retained for future snapshots", () =>
  assert.equal(
    C.conditionsAt(
      fixture(),
      now + 24 * H,
      C.preferences({ clarity: "muddy" }),
      now,
    ).clarity,
    "muddy",
  ));
test("sunset does not hide building wind in session outlook", () => {
  const d = fixture();
  d.sun = [{ date: C.dateKey(now), rise: now - 2 * H, set: now + H }];
  d.weather.find((w) => w.time === now + H).wind = 20;
  const signals = C.outlook(d, now, now + 90 * M, C.DEFAULTS, now);
  assert.ok(signals.some((s) => s.includes("Wind")));
  assert.ok(signals.some((s) => s.includes("Sunset")));
});
test("best windows search uses only real coverage and walk filter", () => {
  const d = fixture();
  d.weather = d.weather.filter((w) => w.time <= now + 5 * H);
  const r = C.searchWindows(d, { access: "walk" }, now);
  assert.ok(r.results.length > 0);
  assert.ok(
    r.results.every((t) => t.spot.mode === "walk" && t.end < now + 6 * H),
  );
});
test("best windows have no overlapping sessions at the same destination", () => {
  const r = C.searchWindows(fixture(), {}, now);
  for (const [i, a] of r.results.entries())
    for (const b of r.results.slice(i + 1))
      if (a.spot.destination === b.spot.destination)
        assert.ok(a.end <= b.start || b.end <= a.start);
});
test("best-window search returns no fabricated results when offline", () =>
  assert.equal(C.searchWindows(C.emptyData(), {}, now).results.length, 0));
test("missing water samples never become zero-degree readings", () =>
  assert.equal(
    C.waterFromNoaa({ data: [{ t: "2026-12-16 14:00", v: "" }] }, "Test", now),
    null,
  ));
test("water trend compares the nearest 24-hour reading, not the first of 26 hours", () => {
  const d = {
    data: [
      { t: "2026-12-15 12:00", v: "75" },
      { t: "2026-12-15 14:00", v: "70" },
      { t: "2026-12-16 14:00", v: "68" },
    ],
  };
  assert.equal(C.waterFromNoaa(d, "Test", now).delta, -2);
});

test("invalid weather timestamps do not become 1970 data", () =>
  assert.equal(
    C.weatherFromOpenMeteo({
      hourly: { time: [null], wind_speed_10m: [8], temperature_2m: [68] },
    }).length,
    0,
  ));
test("unknown daylight remains unknown rather than becoming night", () =>
  assert.equal(
    C.weatherFromOpenMeteo({
      hourly: { time: [now / 1000], wind_speed_10m: [8], temperature_2m: [68] },
    })[0].isDay,
    null,
  ));
test("expired deep-link trips are unavailable", () =>
  assert.equal(
    C.evaluateTrip(fixture(), spot("dock"), now - H, {}, now).status,
    "Unavailable",
  ));
test("searching one location returns only that location", () => {
  const r = C.searchWindows(fixture(), { spotId: "pass" }, now);
  assert.ok(r.results.length > 0);
  assert.ok(r.results.every((t) => t.spot.id === "pass"));
});
test("all-place search limits repetitive results per destination", () => {
  const r = C.searchWindows(fixture(), {}, now),
    counts = {};
  for (const t of r.results)
    counts[t.spot.destination] = (counts[t.spot.destination] || 0) + 1;
  assert.ok(Object.values(counts).every((n) => n <= 2));
});
test("near-equal outcomes favor shorter travel", () => {
  const a = { eligible: true, score: 50.2, travel: 5, spot: spot("pass") },
    b = { eligible: true, score: 50, travel: 3, spot: spot("pier") };
  assert.equal([a, b].sort(C.compareTrips)[0], b);
});

test("short hazardous alerts between sampling instants still block the session", () => {
  const d = fixture();
  d.alerts = [
    {
      start: now + 12 * M,
      end: now + 16 * M,
      event: "Severe Thunderstorm Warning",
    },
  ];
  assert.equal(C.evaluateTrip(d, spot("dock"), now, {}, now).status, "Avoid");
});

test("unknown cloud cover does not imply afternoon sunshine", () => {
  const d = fixture();
  d.weather.forEach((w) => {
    w.cloud = null;
    w.isDay = true;
  });
  const t = C.evaluateTrip(d, spot("causeway"), now + 5 * H, {}, now);
  assert.ok(t.reasons.every((r) => !r.includes("Afternoon sun")));
});

test("substantially better fishing conditions outweigh a shorter trip", () => {
  const nearby = {
    eligible: true,
    score: 50,
    travel: 0,
    departure: now,
    spot: spot("dock"),
  };
  const farther = {
    eligible: true,
    score: 64,
    travel: 25,
    departure: now,
    spot: spot("causeway"),
  };
  assert.equal([nearby, farther].sort(C.compareTrips)[0], farther);
});
