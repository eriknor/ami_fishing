/* Shared, deterministic trip logic. Times are UTC epoch milliseconds; display is always Eastern. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FishingCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const HOUR = 3600000,
    MINUTE = 60000,
    ZONE = "America/New_York",
    SESSION_MINUTES = 90;
  const DEFAULTS = Object.freeze({
    access: "all",
    traffic: 10,
    pierWalk: 10,
    beachWalk: 5,
    clarity: "auto",
    daypart: "all",
  });
  const SPOTS = [
    {
      id: "dock",
      destination: "dock",
      name: "Bay rental dock",
      mode: "walk",
      miles: 0,
      habitat: "Pilings & nearby grass edges",
      pros: "No travel; pilings and nearby grass edges provide structure and cover.",
      cons: "Depth, wind protection, and dock lighting vary at the rental.",
      species: ["Sheepshead", "Snapper", "Trout", "Redfish"],
      rig: "Live shrimp on a light jighead or split shot; use only enough weight to keep contact.",
      method:
        "Start beside pilings, then work reachable grass edges. Confirm depth and wind exposure at the dock.",
      note: "Local shelter, depth, and dock lighting are unverified. No wind direction guarantees protection.",
    },
    {
      id: "pier",
      destination: "pier",
      name: "Bridge Street Pier",
      mode: "walk",
      habitat: "Bay structure & deeper piling edges",
      pros: "Easy walk to deep pilings and bay structure.",
      cons: "Can be exposed to easterly winds; access and lighting may vary.",
      species: ["Sheepshead", "Black drum", "Snapper", "Trout"],
      rig: "Live shrimp on a 1/4–3/8 oz jighead or compact knocker rig; adjust weight to the actual current.",
      method:
        "Fish close to pilings. If working lights, first look for bait and fish along the edge of the glow.",
      note: "Check posted access and lighting. The bay-facing pier can be exposed to easterly winds.",
    },
    {
      id: "beach",
      destination: "cortez",
      name: "Cortez Beach · sandy trough",
      mode: "walk",
      gulf: true,
      habitat: "Sandy troughs & sandbar cuts",
      pros: "Easy walk to open Gulf surf, troughs, and sandbar cuts.",
      cons: "Surf, wind, and water clarity can change quickly; modeled offshore waves are only a proxy.",
      species: ["Whiting", "Pompano", "Flounder"],
      rig: "Shrimp, sand fleas, or Fishbites on a light surf rig; use a Goofy Jig if fish are actively feeding.",
      method:
        "Fish from dry sand and fan-cast troughs and cuts. Start close before casting beyond the first bar.",
      note: "Offshore modeled waves are a proxy for surf. Check beach flags; avoid entering rough or rip-prone water.",
    },
    {
      id: "groins",
      destination: "cortez",
      name: "Cortez Beach · erosion groins",
      mode: "walk",
      gulf: true,
      habitat: "Marked structure fishing areas",
      pros: "Walkable hard structure can hold sheepshead and other bottom fish.",
      cons: "Access boundaries, wave wash, and unlit footing limit where and when it is suitable.",
      species: ["Sheepshead", "Black drum", "Snapper"],
      rig: "Shrimp or fiddler crab on a compact bottom rig with an abrasion-resistant leader.",
      method:
        "Fish only beyond the marked fishing boundary. Work the structure edge from an open, dry, permitted position.",
      note: "Check closures and wave wash. Unlit footing and rough surf can make this option unsuitable.",
    },
    {
      id: "pass",
      destination: "pass",
      name: "Longboat Pass",
      mode: "drive",
      miles: 1.5,
      habitat: "Pass edges, bridge structure & eddies",
      pros: "Short 5-minute drive with lower traffic potential; pass edges and eddies offer varied water.",
      cons: "Current can be strong and unpredictable; check permitted shore access and parking.",
      species: ["Sheepshead", "Black drum", "Redfish", "Snook"],
      rig: "MH/H rod: 1/2–1 oz shrimp bottom rig, adjusting weight to current. M rod: lighter shrimp jig in slower eddies.",
      method:
        "Use a permitted shore position and fish reachable eddies. Verify current direction on arrival; avoid wading in the pass.",
      note: "Short drive with lower traffic potential. Check parking and permitted shore access.",
    },
    {
      id: "causeway",
      destination: "causeway",
      name: "Palma Sola Causeway",
      mode: "drive",
      miles: 5.8,
      habitat: "Grass flats, sandy potholes & deeper edges",
      pros: "Protected grass flats and potholes provide a useful fallback when the Gulf is rough.",
      cons: "Longer 12–15-minute drive with higher traffic potential; access and wading conditions vary.",
      species: ["Trout", "Redfish", "Flounder", "Sheepshead"],
      rig: "Shrimp under a popping cork or a 1/8–1/4 oz jig with a small soft plastic, matched to depth.",
      method:
        "Work sandy pothole edges and accessible deeper water. Inspect chop and bottom before deciding whether to wade.",
      note: "Longer drive with high traffic potential. Check access and local conditions.",
    },
  ];
  const finite = (v) => typeof v === "number" && Number.isFinite(v);
  const num = (v, fallback = null) =>
    v !== null && v !== "" && v !== undefined && Number.isFinite(Number(v))
      ? Number(v)
      : fallback;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function preferences(input = {}) {
    return {
      access: input.access === "walk" ? "walk" : "all",
      traffic: clamp(num(input.traffic, 10), 0, 60),
      pierWalk: clamp(num(input.pierWalk, 10), 0, 60),
      beachWalk: clamp(num(input.beachWalk, 5), 0, 60),
      clarity: ["clear", "stained", "muddy"].includes(input.clarity)
        ? input.clarity
        : "auto",
      daypart: ["daylight", "morning", "evening"].includes(input.daypart)
        ? input.daypart
        : "all",
    };
  }
  function emptyData() {
    return {
      weather: [],
      marine: [],
      tides: [],
      sun: [],
      water: null,
      alerts: [],
      feeds: {},
      fetchedAt: null,
    };
  }
  function noaaTime(value) {
    return Date.parse(String(value).replace(" ", "T") + "Z");
  }
  // Reuse formatters: a window search evaluates thousands of timestamps.
  const formatters = new Map();
  const dayFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const hourFormatter = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONE,
    hourCycle: "h23",
    hour: "numeric",
  });
  function fmt(time, options = {}) {
    const key = JSON.stringify(options);
    if (!formatters.has(key))
      formatters.set(
        key,
        new Intl.DateTimeFormat("en-US", {
          timeZone: ZONE,
          hour: "numeric",
          minute: "2-digit",
          ...options,
        }),
      );
    return formatters.get(key).format(new Date(time));
  }
  function dateKey(time) {
    return dayFormatter.format(new Date(time));
  }
  function localHour(time) {
    return Number(hourFormatter.format(new Date(time)));
  }
  function cardinal(degrees) {
    return finite(degrees)
      ? ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
          Math.round((((degrees % 360) + 360) % 360) / 45) % 8
        ]
      : "Unknown";
  }
  function compassDegrees(direction) {
    const map = {
      N: 0,
      NNE: 22.5,
      NE: 45,
      ENE: 67.5,
      E: 90,
      ESE: 112.5,
      SE: 135,
      SSE: 157.5,
      S: 180,
      SSW: 202.5,
      SW: 225,
      WSW: 247.5,
      W: 270,
      WNW: 292.5,
      NW: 315,
      NNW: 337.5,
    };
    return map[direction] ?? null;
  }
  function weatherFromOpenMeteo(json) {
    const h = json.hourly || {},
      times = h.time || [];
    return times
      .map((t, i) => ({
        time: finite(t) ? t * 1000 : null,
        wind: num(h.wind_speed_10m?.[i]),
        gust: num(h.wind_gusts_10m?.[i]),
        degrees: num(h.wind_direction_10m?.[i]),
        air: num(h.temperature_2m?.[i]),
        cloud: num(h.cloud_cover?.[i]),
        rain: num(h.precipitation_probability?.[i]),
        pressure: num(h.surface_pressure?.[i]),
        code: num(h.weather_code?.[i]),
        isDay: finite(h.is_day?.[i]) ? h.is_day[i] === 1 : null,
      }))
      .filter((p) => finite(p.time) && finite(p.wind) && finite(p.air));
  }
  function weatherFromNws(json) {
    return (json.properties?.periods || [])
      .map((p) => {
        const speeds =
          String(p.windSpeed || "")
            .match(/[\d.]+/g)
            ?.map(Number) || [];
        const speed = speeds.length ? Math.max(...speeds) : null;
        return {
          time: Date.parse(p.startTime),
          wind: speed,
          gust: null,
          degrees: compassDegrees(p.windDirection),
          air:
            p.temperatureUnit === "C" && num(p.temperature) !== null
              ? (num(p.temperature) * 9) / 5 + 32
              : num(p.temperature),
          rain: num(p.probabilityOfPrecipitation?.value),
          cloud: null,
          pressure: null,
          code: /thunder/i.test(p.shortForecast) ? 95 : null,
          isDay: p.isDaytime,
          summary: p.shortForecast,
        };
      })
      .filter((p) => finite(p.time) && finite(p.wind) && finite(p.air));
  }
  function marineFromOpenMeteo(json) {
    const h = json.hourly || {},
      unit = json.hourly_units?.wave_height;
    const factor = unit === "ft" ? 1 : unit === "m" ? 3.28084 : null;
    if (factor === null) throw new Error("Unrecognized wave-height units");
    return (h.time || [])
      .map((t, i) => ({
        time: finite(t) ? t * 1000 : null,
        wave: finite(h.wave_height?.[i]) ? h.wave_height[i] * factor : null,
        period: num(h.wave_period?.[i]),
      }))
      .filter((p) => finite(p.time));
  }
  function tidesFromNoaa(json) {
    return (json.predictions || [])
      .map((p) => ({ time: noaaTime(p.t), height: num(p.v), type: p.type }))
      .filter(
        (p) =>
          finite(p.time) && finite(p.height) && ["H", "L"].includes(p.type),
      )
      .sort((a, b) => a.time - b.time);
  }
  function waterFromNoaa(json, name, now = Date.now()) {
    const pts = (json.data || [])
      .filter(
        (p) =>
          !String(p.f || "")
            .split(",")
            .some((f) => f === "1"),
      )
      .map((p) => ({ value: num(p.v), time: noaaTime(p.t) }))
      .filter(
        (p) =>
          finite(p.value) &&
          finite(p.time) &&
          p.time <= now + MINUTE &&
          p.value > 32 &&
          p.value < 110,
      )
      .sort((a, b) => a.time - b.time);
    const last = pts.at(-1);
    if (!last || now - last.time > 3 * HOUR) return null;
    const dayAgo = pts.reduce(
      (best, p) =>
        Math.abs(p.time - (last.time - 24 * HOUR)) <
        Math.abs(best.time - (last.time - 24 * HOUR))
          ? p
          : best,
      pts[0],
    );
    return {
      ...last,
      source: name,
      delta:
        Math.abs(dayAgo.time - (last.time - 24 * HOUR)) <= HOUR
          ? last.value - dayAgo.value
          : null,
    };
  }
  function alertsFromNws(responses) {
    const all = new Map();
    for (const json of responses)
      for (const f of json.features || []) {
        const p = f.properties || {};
        const expires = Date.parse(p.ends || p.expires);
        if (!finite(expires)) continue;
        all.set(f.id || p.id || p.headline, {
          id: f.id || p.id,
          event: p.event || "Weather alert",
          headline: p.headline || p.event,
          start: Date.parse(p.onset || p.effective) || 0,
          end: expires,
          url: p["@id"] || f.id || "https://www.weather.gov/tbw/",
        });
      }
    return [...all.values()];
  }
  function atHourly(points, time) {
    if (
      !points.length ||
      time < points[0].time ||
      time >= points.at(-1).time + HOUR
    )
      return null;
    let lo = 0,
      hi = points.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (points[mid].time <= time) lo = mid;
      else hi = mid - 1;
    }
    const p = points[lo];
    return time - p.time < HOUR ? p : null;
  }
  function tideAt(points, time) {
    const prev = [...points].reverse().find((p) => p.time <= time),
      next = points.find((p) => p.time > time);
    if (!prev || !next) return null;
    const f = (time - prev.time) / (next.time - prev.time),
      blend = (1 - Math.cos(f * Math.PI)) / 2;
    return {
      height: prev.height + (next.height - prev.height) * blend,
      stage:
        time - prev.time < 30 * MINUTE
          ? "Near " + (prev.type === "H" ? "high" : "low")
          : next.time - time < 30 * MINUTE
            ? "Near " + (next.type === "H" ? "high" : "low")
            : next.height > prev.height
              ? "Rising"
              : "Falling",
      next,
      estimated: true,
    };
  }
  function sunAt(data, time) {
    const day = dateKey(time);
    return data.sun.find((s) => s.date === day) || null;
  }
  function feedUsable(data, key, now) {
    const f = data.feeds[key];
    return !!f?.ok && finite(f.time) && now - f.time <= 90 * MINUTE;
  }
  function conditionsAt(data, time, prefs = DEFAULTS, now = Date.now()) {
    const weather = feedUsable(data, "weather", now)
      ? atHourly(data.weather, time)
      : null;
    const marine = feedUsable(data, "marine", now)
      ? atHourly(data.marine, time)
      : null;
    const tide = feedUsable(data, "tides", now)
      ? tideAt(data.tides, time)
      : null;
    const sun = sunAt(data, time);
    const isDay = sun ? time >= sun.rise && time < sun.set : weather?.isDay;
    const light =
      typeof isDay === "boolean"
        ? isDay
          ? "Daylight"
          : "After dark"
        : "Light unknown";
    const water =
      data.water && now - data.water.time < 3 * HOUR ? data.water : null;
    return {
      time,
      weather,
      marine,
      tide,
      water,
      sun,
      isDay,
      light,
      clarity: prefs.clarity,
      alerts: data.alerts.filter((a) => a.start <= time && a.end > time),
      alertsKnown: feedUsable(data, "alerts", now),
    };
  }
  function travelFor(spot, prefs) {
    if (spot.id === "dock") return 0;
    if (spot.id === "pier") return prefs.pierWalk;
    if (spot.destination === "cortez") return prefs.beachWalk;
    return spot.id === "pass" ? 5 : 15 + prefs.traffic;
  }
  function travelLabel(spot) {
    if (spot.id === "dock") return "At home";
    if (spot.mode === "walk") return "Walkable";
    return spot.id === "pass"
      ? "Short drive · lower traffic risk"
      : "Longer drive · traffic-prone";
  }
  function assessSample(spot, c, now) {
    const reasons = [],
      warnings = [];
    let value = 56,
      blocked = false,
      unknown = false;
    const w = c.weather,
      m = c.marine;
    if (!w) {
      unknown = true;
      warnings.push(
        "Hourly weather is missing, stale, or outside forecast coverage.",
      );
    }
    if (!c.alertsKnown) {
      unknown = true;
      warnings.push("Current NWS alerts could not be verified.");
    }
    if (w) {
      if (w.wind >= 25 || (finite(w.gust) && w.gust >= 35)) {
        blocked = true;
        warnings.push(
          "Strong wind or gusts: postpone exposed shoreline fishing.",
        );
      } else if (w.wind >= 18) {
        value -= 16;
        warnings.push("Wind limits casting and comfortable positioning.");
      } else if (w.wind >= 12) {
        value -= 6;
        reasons.push("Breezy; check local exposure.");
      } else {
        value += 7;
        reasons.push("Manageable forecast wind.");
      }
      if (w.code >= 95) {
        blocked = true;
        warnings.push("Thunderstorms forecast during the session.");
      }
      if (w.rain >= 65) {
        value -= 6;
        warnings.push("Showers may interrupt fishing.");
      }
      const dir = cardinal(w.degrees);
      if (spot.gulf && ["W", "NW", "SW"].includes(dir) && w.wind >= 12) {
        value -= 9;
        warnings.push("Onshore wind may build beach chop.");
      }
      if (
        ["dock", "pier"].includes(spot.id) &&
        ["E", "NE", "SE"].includes(dir) &&
        w.wind >= 12
      ) {
        value -= 6;
        warnings.push(
          "Easterly exposure needs checking; shelter is not assumed.",
        );
      }
      if (spot.id === "causeway" && w.wind >= 14) {
        value -= 5;
        warnings.push("Inspect bay chop before choosing a shore or wading.");
      }
    }
    for (const a of c.alerts) {
      if (
        /tornado|severe thunderstorm|special marine|hurricane|tropical storm|gale warning|storm warning|high wind warning/i.test(
          a.event,
        )
      ) {
        blocked = true;
        warnings.push(a.event + ".");
      } else if (
        /rip current|high surf|beach hazard|coastal flood/i.test(a.event) &&
        spot.gulf
      ) {
        blocked = true;
        warnings.push(a.event + ": choose a different location.");
      } else if (/small craft|wind advisory|gale|marine/i.test(a.event)) {
        value -= 8;
        warnings.push(a.event + ": inspect local conditions.");
        if (spot.id === "pass") value -= 6;
      }
    }
    if (spot.gulf) {
      if (!m || !finite(m.wave)) {
        unknown = true;
        warnings.push(
          "Wave forecast unavailable; surf conditions are unverified.",
        );
      } else if (m.wave >= 4 || (spot.id === "groins" && m.wave >= 3)) {
        blocked = true;
        warnings.push("Wave forecast is too rough for this exposed option.");
      } else if (m.wave >= 2.5) {
        value -= 10;
        warnings.push("Moderate offshore waves; breaking surf may differ.");
      } else {
        value += 5;
        reasons.push("Lower modeled Gulf wave heights.");
      }
    }
    if (spot.id === "pass" && m && m.wave >= 4) {
      blocked = true;
      warnings.push("Rough Gulf conditions can affect the inlet.");
    }
    if (spot.id === "pass" && (!m || !finite(m.wave))) {
      unknown = true;
      warnings.push("Inlet wave exposure is unverified.");
    }
    if (c.tide) {
      if (["Rising", "Falling"].includes(c.tide.stage)) {
        value += spot.id === "pass" ? 4 : 2;
        reasons.push(
          "Changing tidal height; verify actual current on arrival.",
        );
      } else {
        reasons.push("Near a predicted high/low; current timing is unknown.");
      }
      if (spot.id === "causeway" && c.tide.height < 0) {
        value -= 5;
        warnings.push(
          "Low predicted water elevation may reduce access to shallow flats.",
        );
      }
    } else warnings.push("Local tide prediction unavailable.");
    if (c.isDay === false) {
      if (spot.id === "groins") {
        blocked = true;
        warnings.push("Unlit erosion structures: choose a daylight session.");
      } else if (spot.id === "beach") {
        value -= 8;
        warnings.push("Beach is unlit; remain on dry sand.");
      } else if (spot.id === "causeway") {
        value -= 14;
        warnings.push(
          "Unlit flats: use a safe shore position and avoid night wading.",
        );
      } else
        reasons.push(
          "After dark: use accessible, lit positions and look for bait.",
        );
    }
    if (c.water && Math.abs(c.time - c.water.time) <= 6 * HOUR) {
      if (c.water.value < 64) {
        if (["dock", "pier"].includes(spot.id)) {
          value += 3;
          reasons.push(
            "Cool-water structure tactics suit a mixed-species trip.",
          );
        }
        if (spot.id === "causeway") {
          value -= 4;
          reasons.push("Cool shallows may favor reachable deeper edges.");
        }
      }
    }
    if (
      spot.id === "causeway" &&
      c.isDay &&
      w &&
      finite(w.cloud) &&
      w.cloud < 55 &&
      localHour(c.time) >= 12
    ) {
      value += 4;
      reasons.push(
        "Afternoon sun may improve shallow-water activity; local temperature is unknown.",
      );
    }
    if (prefsClarity(c) === "muddy" && spot.gulf) {
      value -= 5;
      reasons.push("Observed muddy water: favor bait or scent presentations.");
    }
    const fit = clamp(value, 0, 100);
    return { value: fit, blocked, unknown, reasons, warnings };
  }
  function prefsClarity(c) {
    return c.clarity || "auto";
  }
  function outlook(data, start, end, prefs, now = Date.now()) {
    const first = conditionsAt(data, start, prefs, now),
      last = conditionsAt(data, end, prefs, now),
      messages = [];
    let winds = [];
    for (let t = start; t <= end; t += 15 * MINUTE) {
      const w = conditionsAt(data, t, prefs, now).weather;
      if (w) winds.push(w.wind);
    }
    if (last.weather) winds.push(last.weather.wind);
    if (
      first.weather &&
      winds.length &&
      Math.max(...winds) - first.weather.wind >= 5
    )
      messages.push("Wind builds during this session.");
    if (
      first.isDay !== last.isDay &&
      typeof first.isDay === "boolean" &&
      typeof last.isDay === "boolean"
    )
      messages.push(
        last.isDay
          ? "Daylight begins during this session."
          : "Sunset occurs during this session.",
      );
    if (first.tide && last.tide && first.tide.stage !== last.tide.stage)
      messages.push(
        "Predicted tidal-height trend changes; local current may differ.",
      );
    return messages;
  }
  function evaluateTrip(data, spot, departure, input = {}, now = Date.now()) {
    const prefs = preferences(input),
      travel = travelFor(spot, prefs),
      // Travel only breaks close ranking ties; every place gets the same window.
      start = departure,
      end = departure + SESSION_MINUTES * MINUTE;
    const result = {
      spot,
      departure,
      start,
      end,
      travel,
      score: -1,
      fit: 0,
      status: "Unavailable",
      confidence: "Limited",
      reasons: [],
      warnings: [],
      outlook: [],
      eligible: false,
    };
    if (!finite(departure) || departure < now - 5 * MINUTE) {
      result.warnings = [
        "This assessment time has passed. Choose another time.",
      ];
      return result;
    }
    const samples = [];
    for (let t = start; t < end; t += 15 * MINUTE)
      samples.push(conditionsAt(data, t, prefs, now));
    samples.push(conditionsAt(data, end, prefs, now));
    // A short alert between sampling instants still affects the whole session.
    for (const alert of data.alerts)
      if (alert.start <= end && alert.end > start)
        samples.push(
          conditionsAt(data, Math.max(start, alert.start), prefs, now),
        );
    const assessments = samples.map((c) => assessSample(spot, c, now));
    const blocked = assessments.some((a) => a.blocked),
      unknown = assessments.some((a) => a.unknown);
    result.fit =
      assessments.reduce((sum, a) => sum + a.value, 0) / assessments.length;
    result.score = result.fit;
    result.reasons = [...new Set(assessments.flatMap((a) => a.reasons))].slice(
      0,
      3,
    );
    result.warnings = [...new Set(assessments.flatMap((a) => a.warnings))];
    result.outlook = outlook(data, start, end, prefs, now);
    result.confidence =
      samples.every((c) => c.weather && finite(c.weather.gust) && c.tide) &&
      feedUsable(data, "alerts", now)
        ? "Moderate"
        : "Limited";
    if (departure - now > 24 * HOUR) result.confidence = "Limited";
    result.status = blocked
      ? "Avoid"
      : unknown
        ? "Unverified"
        : result.fit >= 58
          ? "Good fit"
          : result.fit >= 45
            ? "Fair fit"
            : "Poor fit";
    result.eligible = !blocked && !unknown;
    if (!result.eligible) result.score = -1;
    return result;
  }
  function compareTrips(a, b) {
    return (
      Number(b.eligible) - Number(a.eligible) ||
      Math.round(b.score / 3) - Math.round(a.score / 3) ||
      a.travel - b.travel ||
      b.score - a.score ||
      a.departure - b.departure ||
      a.spot.id.localeCompare(b.spot.id)
    );
  }
  function rankTrips(data, departure, input = {}, now = Date.now()) {
    const prefs = preferences(input);
    return SPOTS.filter((s) => prefs.access !== "walk" || s.mode === "walk")
      .map((s) => evaluateTrip(data, s, departure, prefs, now))
      .sort(compareTrips);
  }
  function matchesDaypart(data, trip, prefs, now) {
    const start = conditionsAt(data, trip.start, prefs, now),
      end = conditionsAt(data, trip.end, prefs, now),
      hr = localHour(trip.start);
    return (
      prefs.daypart === "all" ||
      (prefs.daypart === "daylight" &&
        start.isDay === true &&
        end.isDay === true) ||
      (prefs.daypart === "morning" && hr >= 5 && hr < 11) ||
      (prefs.daypart === "evening" && hr >= 16 && hr < 23)
    );
  }
  function searchWindows(data, input = {}, now = Date.now()) {
    const prefs = preferences(input),
      candidates = [],
      first = Math.ceil(now / (30 * MINUTE)) * 30 * MINUTE;
    for (
      let departure = first;
      departure <= now + 48 * HOUR;
      departure += 30 * MINUTE
    )
      for (const trip of rankTrips(data, departure, prefs, now))
        if (
          trip.eligible &&
          trip.fit >= 45 &&
          (!input.spotId ||
            input.spotId === "all" ||
            trip.spot.id === input.spotId) &&
          matchesDaypart(data, trip, prefs, now)
        )
          candidates.push(trip);
    candidates.sort(compareTrips);
    const selected = [];
    for (const trip of candidates) {
      if (
        (!input.spotId || input.spotId === "all") &&
        selected.filter((s) => s.spot.destination === trip.spot.destination)
          .length >= 2
      )
        continue;
      if (
        selected.some(
          (s) =>
            s.spot.destination === trip.spot.destination &&
            trip.start < s.end &&
            trip.end > s.start,
        )
      )
        continue;
      selected.push(trip);
      if (selected.length === 10) break;
    }
    return {
      results: selected,
      candidates: candidates.length,
      first,
      last: now + 48 * HOUR,
    };
  }
  function makeSimulation(values, now = Date.now()) {
    const data = emptyData();
    const start = Math.floor(now / HOUR) * HOUR;
    for (let i = -1; i < 54; i++) {
      const time = start + i * HOUR;
      data.weather.push({
        time,
        wind: values.wind,
        gust: values.gust,
        degrees: values.degrees,
        air: values.air,
        cloud: values.cloud,
        rain: values.rain,
        pressure: null,
        code: values.thunder ? 95 : 0,
        isDay: localHour(time) >= 7 && localHour(time) < 18,
      });
      data.marine.push({ time, wave: values.wave, period: 6 });
    }
    data.water = {
      time: now,
      value: values.water,
      source: "Manual scenario",
      delta: null,
    };
    for (const key of ["weather", "marine", "alerts"])
      data.feeds[key] = { ok: true, time: now, source: "Simulation" };
    data.feeds.tides = {
      ok: false,
      time: now,
      source: "No simulated current or tide curve",
    };
    data.fetchedAt = now;
    return data;
  }
  return {
    HOUR,
    MINUTE,
    ZONE,
    DEFAULTS,
    SESSION_MINUTES,
    SPOTS,
    finite,
    num,
    preferences,
    emptyData,
    noaaTime,
    fmt,
    dateKey,
    localHour,
    cardinal,
    weatherFromOpenMeteo,
    weatherFromNws,
    marineFromOpenMeteo,
    tidesFromNoaa,
    waterFromNoaa,
    alertsFromNws,
    atHourly,
    tideAt,
    sunAt,
    conditionsAt,
    travelFor,
    travelLabel,
    evaluateTrip,
    rankTrips,
    searchWindows,
    outlook,
    compareTrips,
    makeSimulation,
  };
});
