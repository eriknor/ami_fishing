/* Shared navigation and theme, forecast integration, and assessment pages. */
(() => {
  "use strict";
  const C = window.FishingCore,
    $ = (id) => document.getElementById(id),
    page = document.body.dataset.page;
  const STORE = "ami-fishing-prefs-v2",
    CACHE = "ami-fishing-feeds-v3";
  const escape = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const read = (store, key) => {
    try {
      return JSON.parse(store.getItem(key));
    } catch {
      return null;
    }
  };
  const write = (store, key, value) => {
    try {
      store.setItem(key, JSON.stringify(value));
    } catch {
      /* Private mode can disable storage. */
    }
  };
  const params = new URLSearchParams(location.search);
  let prefs = C.preferences({
    ...read(localStorage, STORE),
    ...Object.fromEntries([...params].filter(([k]) => k in C.DEFAULTS)),
  });
  let data = C.emptyData(),
    loading = false,
    controller = null,
    requestId = 0,
    mode = "forecast",
    departure = C.num(params.get("depart")),
    offset = 0,
    searchResult = null,
    searchKey = "";
  let searchSpot = C.SPOTS.some((s) => s.id === params.get("spot"))
      ? params.get("spot")
      : "all",
    selectedSpotId =
      page === "advisor" && searchSpot !== "all" ? searchSpot : null;
  if (departure !== null && Math.abs(departure - Date.now()) > 72 * C.HOUR)
    departure = null;
  const manual = {
    wind: 10,
    gust: 14,
    degrees: 45,
    air: 68,
    water: 68,
    wave: 1.5,
    cloud: 25,
    rain: 10,
    thunder: false,
  };
  const links = {
    weather: "https://open-meteo.com/en/docs",
    marine: "https://open-meteo.com/en/docs/marine-weather-api",
    tides:
      "https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=8726243",
    water: "https://tidesandcurrents.noaa.gov/stationhome.html?id=8726384",
    alerts: "https://www.weather.gov/tbw/",
  };
  const cached = read(sessionStorage, CACHE);
  if (cached && Date.now() - cached.fetchedAt < 10 * C.MINUTE) data = cached;
  function href(file, extra = {}) {
    const q = new URLSearchParams({ ...prefs, ...extra });
    return file + "?" + q;
  }
  function tone(status) {
    return ["Avoid", "Unavailable"].includes(status)
      ? "bad"
      : ["Unverified", "Poor fit", "Fair fit"].includes(status)
        ? "warn"
        : "good";
  }
  function format(time, day = false) {
    return C.fmt(
      time,
      day ? { weekday: "short", month: "short", day: "numeric" } : {},
    );
  }
  function currentData(now) {
    return mode === "manual" ? C.makeSimulation(manual, now) : data;
  }
  function selectedDeparture(now) {
    return departure === null ? now + offset * C.HOUR : departure;
  }
  function statusLabel() {
    if (mode === "manual") return "Manual scenario";
    if (loading) return "Updating feeds…";
    const usable = ["weather", "marine", "tides", "water", "alerts"].filter(
      (k) => data.feeds[k]?.ok,
    );
    return !data.fetchedAt
      ? "Forecasts not loaded"
      : usable.length === 5
        ? "Feeds updated " + format(data.fetchedAt)
        : "Partial data · " + format(data.fetchedAt);
  }
  function header() {
    $("appHeader").innerHTML =
      `<div class="inner"><div class="row between header-main"><div><a class="brand" href="${href("index.html")}">AMI Fishing Advisor <span aria-hidden="true">↗</span></a><p class="subtitle">Anna Maria Island · Anything that bites · Catch & release</p></div><div class="row header-actions">${page !== "tactics" ? `<span class="sync-label" id="syncLabel">${escape(statusLabel())}</span><button id="refresh" ${loading ? "disabled" : ""}>${loading ? "Updating…" : "↻ Refresh"}</button>` : ""}<button id="theme" aria-label="Toggle dark mode" aria-pressed="${document.documentElement.classList.contains("dark")}">${document.documentElement.classList.contains("dark") ? "☀ Day" : "☾ Night"}</button></div></div><nav aria-label="Main navigation"><a href="${href("index.html")}" ${page === "advisor" ? 'aria-current="page"' : ""}>Choose a trip</a><a href="${href("best-windows.html")}" ${page === "windows" ? 'aria-current="page"' : ""}>Best windows</a><a href="${href("winter-tactics.html")}" ${page === "tactics" ? 'aria-current="page"' : ""}>Winter tactics</a></nav></div>`;
    if ($("refresh")) $("refresh").onclick = () => refresh();
    $("theme").onclick = () => {
      document.documentElement.classList.toggle("dark");
      write(
        localStorage,
        "ami-fishing-theme",
        document.documentElement.classList.contains("dark"),
      );
      render();
    };
  }
  function controls() {
    return `<section class="card"><div class="preferences"><div class="intro"><h2>Conditions first. Closer when it’s a close call.</h2><p class="small muted">Any species, always catch & release.</p></div><label>Getting there<select id="access"><option value="all" ${prefs.access === "all" ? "selected" : ""}>Walk or drive</option><option value="walk" ${prefs.access === "walk" ? "selected" : ""}>Walking only</option></select></label></div><details class="preferences-details" id="travelDetails"><summary>Travel preferences</summary><div class="stack"><p class="small muted">Shorter travel breaks close ties between locations. It does not reduce a location’s fishing score or shift the conditions being assessed.</p><div class="settings-grid"><label>Bridge Street walk estimate<input id="pierWalk" aria-label="Bridge Street walking minutes for ranking" type="number" min="0" max="60" value="${prefs.pierWalk}"></label><label>Cortez walk estimate<input id="beachWalk" aria-label="Cortez walking minutes for ranking" type="number" min="0" max="60" value="${prefs.beachWalk}"></label><label>Palma traffic allowance<select id="traffic">${[0, 5, 10, 20, 30, 45, 60].map((n) => `<option value="${n}" ${prefs.traffic === n ? "selected" : ""}>+${n} minutes</option>`).join("")}</select></label></div><p class="small muted">Ranking inputs only: walking estimates are in minutes. Longboat uses your 5-minute, 1.5-mile drive; Palma Sola uses 15 minutes of your 12–15-minute, 5.8-mile drive plus the traffic allowance. Traffic is not measured live.</p></div></details></section>`;
  }
  function notices(active, now) {
    const visible = active.alerts.filter(
      (a) => a.start <= now + 48 * C.HOUR && a.end > now,
    );
    return `${mode === "manual" ? '<div class="notice warn" role="status">SIMULATION · These conditions are made up for testing. The best-window search uses actual forecast feeds.</div>' : ""}${loading ? '<div class="notice" role="status">Updating weather, waves, tides, observed water temperature, and coastal alerts… <button id="skipSync">Use simulator</button></div>' : ""}${visible.length && mode !== "manual" ? `<details class="notice bad" id="alertDetails"><summary>NWS: ${visible.map((a) => escape(a.event)).join(" · ")}</summary><div class="stack">${visible.map((a) => `<p><a href="${escape(a.url)}" target="_blank" rel="noopener">${escape(a.event)}</a> · ${escape(a.headline)} (until ${format(a.end, true)})</p>`).join("")}</div></details>` : ""}${!loading && mode !== "manual" && (!data.feeds.weather?.ok || !data.feeds.alerts?.ok) ? '<div class="notice warn" role="status">Weather or alert coverage is unavailable. Trips remain unverified until those feeds recover. No baseline conditions are substituted.</div>' : ""}`;
  }
  function reason(trip) {
    return (
      [...trip.reasons, ...trip.outlook].slice(0, 3).join(" ") ||
      trip.warnings[0] ||
      "Conditions could not be assessed."
    );
  }
  function hero(trips, depart, now) {
    const top =
        (selectedSpotId
          ? trips.find((t) => t.spot.id === selectedSpotId)
          : null) || trips.find((t) => t.eligible),
      walk = trips.find((t) => t.eligible && t.spot.mode === "walk"),
      drive = trips.find((t) => t.eligible && t.spot.mode === "drive");
    if (!top)
      return `<section class="card empty"><span class="pill warn">${loading ? "Loading forecasts" : "No verified recommendation"}</span><h2 style="margin-top:12px">${loading ? "Checking fishing conditions…" : "Wait, check conditions, or try another time."}</h2><p class="muted">${loading ? "A recommendation appears when weather and alerts are available." : escape([...new Set(trips.flatMap((t) => t.warnings))].slice(0, 3).join(" "))}</p><p class="small muted">Try a later window, or check feed health and local conditions.</p></section>`;
    let comparison = "";
    if (drive && walk) {
      comparison =
        C.compareTrips(drive, walk) < 0
          ? `${drive.spot.name} is the preferred drive based on fishing conditions and travel convenience.`
          : `${walk.spot.name} is the preferred walk. Best drive: ${drive.spot.name}.`;
    }
    const future = depart - now > 2 * C.MINUTE;
    return `<section class="card hero" aria-label="Recommended trip"><div class="row between hero-heading"><div class="decision"><div class="eyebrow">${mode === "manual" ? "Simulated trip" : selectedSpotId ? "Selected trip · " + format(depart, true) : future ? "Your planned trip · " + format(depart, true) : "Your best trip now"}</div><h2>${escape(top.spot.name)}</h2><p class="muted">${escape(C.travelLabel(top.spot))} · ${escape(top.spot.habitat)}</p><p>${escape(top.eligible ? reason(top) : top.warnings.slice(0, 2).join(" "))}</p></div><span class="pill ${tone(top.status)}">${top.status} · ${top.confidence} confidence</span></div>${top.status === "Poor fit" ? '<p class="small" style="margin-top:12px">Conditions are marginal. <a href="' + href("best-windows.html") + '">Look for a better window ↗</a></p>' : ""}<div class="tactics"><div><div class="eyebrow">Start with this</div><p>${escape(top.spot.rig)}</p></div><div><div class="eyebrow">Where & how</div><p>${escape(top.spot.method)}</p></div></div>${top.warnings.length ? `<p class="small muted" style="margin-top:15px">Check: ${escape(top.warnings.slice(0, 2).join(" "))}</p>` : ""}${comparison ? `<p class="small muted" style="margin-top:13px">${escape(comparison)}</p>` : ""}</section><section class="choices" aria-label="Walk and drive comparison">${choice(walk, "Best walk", depart)}${choice(drive, "Best drive", depart)}</section>`;
  }
  function choice(trip, label, depart) {
    if (!trip)
      return `<article class="card choice"><div class="eyebrow muted">${label}</div><h3>${label === "Best drive" && prefs.access === "walk" ? "Walking only selected" : "No verified option"}</h3><p class="muted">Check another assessment time or the conditions below.</p></article>`;
    return `<article class="card choice"><div class="row between"><div class="eyebrow muted">${label}</div><span class="pill ${tone(trip.status)}">${trip.status}</span></div><h3>${escape(trip.spot.name)}</h3><p class="small muted">${escape(C.travelLabel(trip.spot))}</p><a href="${href("best-windows.html", { spot: trip.spot.id })}">Find its best time ↗</a></article>`;
  }
  function metrics(active, time, now) {
    const c = C.conditionsAt(active, time, prefs, now),
      w = c.weather,
      m = c.marine,
      t = c.tide;
    const units = (v, suffix, dec = 0) =>
      C.finite(v) ? v.toFixed(dec) + suffix : "Unavailable";
    return `<section aria-label="Conditions at selected time"><div class="section-top row between"><h2>Conditions · ${format(time, true)}</h2><span class="small muted">All times Eastern</span></div><div class="metrics"><article class="card metric"><div class="eyebrow muted">Forecast wind</div><strong>${units(w?.wind, " mph")} ${w ? C.cardinal(w.degrees) : ""}</strong><p>Gusts ${units(w?.gust, " mph")} · ${units(w?.air, "°F")} air</p><p>${w ? "Hourly model / forecast; local shelter unverified." : "Fresh hourly weather is unavailable."}</p></article><article class="card metric"><div class="eyebrow muted">Gulf wave proxy</div><strong>${units(m?.wave, " ft", 1)}</strong><p>${units(m?.period, " sec", 1)} period · Offshore model, not measured breaking surf.</p></article><article class="card metric"><div class="eyebrow muted">Latest water reading</div><strong>${units(c.water?.value, "°F", 1)}</strong><p>${c.water ? escape(c.water.source) + " · " + format(c.water.time, true) : "No fresh nearby observation."}</p><p>Local proxy; future water temperature is not forecast.</p></article><article class="card metric"><div class="eyebrow muted">Predicted tide elevation</div><strong>${t ? t.height.toFixed(1) + " ft MLLW" : "Unavailable"}</strong><p>${t ? escape(t.stage) + " · Next " + (t.next.type === "H" ? "high " : "low ") + format(t.next.time) : "No local prediction is available."}</p><p>Anna Maria Outside proxy; interpolated height, not depth or current speed.</p></article></div><div class="row" style="margin-top:13px"><label>Observed clarity<select id="clarity"><option value="auto" ${prefs.clarity === "auto" ? "selected" : ""}>Unknown / not observed</option><option value="clear" ${prefs.clarity === "clear" ? "selected" : ""}>Clear / green</option><option value="stained" ${prefs.clarity === "stained" ? "selected" : ""}>Lightly stained</option><option value="muddy" ${prefs.clarity === "muddy" ? "selected" : ""}>Muddy / churned</option></select></label><p class="small muted">Your observation applies to the comparison and future plans; clear it when moving to different water.</p></div></section>`;
  }
  function spotCard(t) {
    const currentPros = t.pros.length
        ? t.pros.slice(0, 2).join(" ")
        : "No clear condition-based advantage surfaced.",
      currentCons = t.cons.length
        ? t.cons.slice(0, 2).join(" ")
        : "No notable downside in the conditions assessed.";
    return `<article class="card spot"><div class="spot-title"><h3>${escape(t.spot.name)}</h3><span class="pill ${tone(t.status)}">${t.status}</span></div><p class="travel">${escape(C.travelLabel(t.spot))}</p><div class="spot-tradeoffs"><p><strong>Pros · current conditions</strong> ${escape(currentPros)}</p><p><strong>Cons · current conditions</strong> ${escape(currentCons)}</p></div><p class="why">${escape(t.eligible ? reason(t) : t.warnings.slice(0, 2).join(" "))}</p><div class="tags" aria-label="Common possible species">${t.spot.species.map((s) => `<span>${escape(s)}</span>`).join("")}</div><details class="detail"><summary>Tactics & checks</summary><div class="stack"><p>${escape(t.spot.rig)}</p><p>${escape(t.spot.method)}</p><p class="muted">${escape([...t.warnings, t.spot.note].join(" "))}</p></div></details></article>`;
  }
  function tideChart(active, time, now) {
    const points = [];
    for (
      let t = time - 6 * C.HOUR;
      t <= time + 18 * C.HOUR;
      t += 15 * C.MINUTE
    ) {
      const tide = C.conditionsAt(active, t, prefs, now).tide;
      if (tide) points.push({ time: t, height: tide.height });
    }
    if (points.length < 4)
      return '<section class="card"><h2>Tide elevation</h2><p class="muted">No bracketing NOAA predictions available. A simulated curve is not substituted.</p></section>';
    const start = time - 6 * C.HOUR,
      end = time + 18 * C.HOUR,
      min = Math.min(-0.5, ...points.map((p) => p.height)) - 0.2,
      max = Math.max(2, ...points.map((p) => p.height)) + 0.2,
      x = (t) => 45 + ((t - start) / (end - start)) * 690,
      y = (h) => 155 - ((h - min) / (max - min)) * 120;
    const path = points
        .map(
          (p, i) =>
            `${i ? "L" : "M"}${x(p.time).toFixed(1)},${y(p.height).toFixed(1)}`,
        )
        .join(" "),
      tideRange = Math.max(...points.map((p) => p.height)) - Math.min(...points.map((p) => p.height)),
      tideColors = ["--warn", "--good"].map((name) => {
        const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim(),
          hex = value.match(/^#([0-9a-f]{6})$/i);
        return hex
          ? hex[1].match(/../g).map((part) => parseInt(part, 16))
          : null;
      }),
      tideStops = points.map((p, i) => {
        const before = points[Math.max(0, i - 1)],
          after = points[Math.min(points.length - 1, i + 1)],
          hours = (after.time - before.time) / C.HOUR,
          rate = hours ? Math.abs(after.height - before.height) / hours : 0,
          movement = tideRange ? Math.min(1, rate / (tideRange * Math.PI / 12)) : 0,
          opacity = "0.30",
          color = tideColors.every(Boolean)
            ? `rgb(${tideColors[0].map((value, channel) => Math.round(value + (tideColors[1][channel] - value) * movement)).join(" ")})`
            : movement >= 0.5
              ? "var(--good)"
              : "var(--warn)";
        return `<stop offset="${(((p.time - start) / (end - start)) * 100).toFixed(2)}%" stop-color="${color}" stop-opacity="${opacity}"/>`;
      }).join(""),
      events = active.tides.filter((p) => p.time >= start && p.time <= end);
    return `<section class="card"><h2>24-hour tide elevation</h2><p class="small muted">NOAA 8726243 · Interpolation between its published highs/lows · Current timing unknown</p><svg class="chart" viewBox="0 0 780 210" role="img" aria-label="Predicted water elevation relative to MLLW. Green shading indicates faster predicted tidal height change, a potentially better feeding-current window. Amber indicates slower movement near a turn. Shading is based on tide height, not measured current or a catch prediction."><defs><linearGradient id="tide-movement" x1="0" x2="1" y1="0" y2="0">${tideStops}</linearGradient></defs><rect x="45" y="20" width="690" height="145" fill="url(#tide-movement)"/><line x1="45" x2="735" y1="${y(0)}" y2="${y(0)}" stroke="var(--line)" stroke-dasharray="4 4"/><text x="3" y="${y(0) + 4}" class="chart-label">0 ft</text><path d="${path}" fill="none" stroke="var(--accent)" stroke-width="3"/><line x1="${x(time)}" x2="${x(time)}" y1="20" y2="165" stroke="#d5932e" stroke-dasharray="4 4"/><text x="${x(time) + 5}" y="15" class="chart-label">Selected time</text>${events.map((p) => `<circle cx="${x(p.time)}" cy="${y(p.height)}" r="4" fill="var(--accent)"/><text x="${Math.max(70, Math.min(700, x(p.time)))}" y="${p.type === "H" ? y(p.height) - 12 : y(p.height) + 18}" text-anchor="middle" class="chart-label">${p.type} ${p.height.toFixed(1)} ft · ${format(p.time)}</text>`).join("")}${[0, 6, 12, 18, 24].map((h) => `<text x="${45 + (h / 24) * 690}" y="200" text-anchor="middle" class="chart-label">${format(start + h * C.HOUR)}</text>`).join("")}</svg><p class="small muted tide-legend"><span><i class="tide-swatch tide-swatch-slow" aria-hidden="true"></i>Amber · near slack / turn</span><span><i class="tide-swatch tide-swatch-moving" aria-hidden="true"></i>Green · faster movement, potentially more favorable</span></p><p class="small muted">This is a tide-height proxy, not measured current. Check actual conditions; it does not predict catches.</p><p class="small muted">${events.map((p) => `${p.type === "H" ? "High" : "Low"} ${p.height.toFixed(1)} ft at ${format(p.time)}`).join(" · ")}</p></section>`;
  }
  function sources(now) {
    return `<details class="card" id="sourceDetails"><summary>Sources, data health & how recommendations work</summary><div class="stack"><div class="source-list">${[
      "weather",
      "marine",
      "tides",
      "water",
      "alerts",
    ]
      .map((key) => {
        const f = data.feeds[key],
          ok = f?.ok && now - f.time <= 90 * C.MINUTE;
        return `<div class="source"><div><a href="${links[key]}" target="_blank" rel="noopener">${escape({ weather: "Hourly weather", marine: "Gulf wave model", tides: "NOAA tide predictions", water: "NOAA water temperature", alerts: "NWS coastal & marine alerts" }[key])}</a><small>${escape(f?.source || "Not loaded")}${f?.time ? " · checked " + format(f.time, true) : ""}${f?.error ? " · " + escape(f.error) : ""}</small></div><span class="pill ${ok ? "good" : "warn"}">${ok ? "Available" : "Unavailable"}</span></div>`;
      })
      .join(
        "",
      )}</div><p class="small muted">We assess the same 90-minute fishing window at every location, sampling conditions every 15 minutes and at its end. Any blocked interval rules out the trip. Missing weather or alerts prevents a verified recommendation; missing waves also prevents exposed Gulf/pass recommendations. Fishing conditions determine the fit. Shorter travel is used only to break close ties; it does not change a location’s score, assessment window, or eligibility. These are uncalibrated decision aids, not catch probabilities or a guarantee of safety.</p><p class="small muted">Tidal height is interpolated from NOAA Anna Maria Outside highs/lows, using the same curve for values and chart. It is a regional proxy, not a Longboat current prediction or a depth measurement. Water readings are nearby observations, not spot-specific or future temperatures. No fixed temperature drop is assumed for the bay. Barometric pressure does not trigger a guaranteed feeding bonus.</p><p class="small muted">Check posted access and local conditions. <a target="_blank" rel="noopener" href="https://myfwc.com/research/redtide/statewide/">FWC red-tide status</a> · <a target="_blank" rel="noopener" href="https://cityofbradentonbeach.com/179/City-Pier">City pier information</a> · <a target="_blank" rel="noopener" href="https://library.municode.com/fl/manatee_county/codes/code_of_ordinances?nodeId=PTIIMACOCOOR_CH2-24SPLESENARE">County beach / groin rules</a></p></div></details>`;
  }
  function simulator() {
    return `<details class="card manual-panel" ${mode === "manual" ? "open" : ""} id="simulator"><summary>Manual simulator ${mode === "manual" ? "· ACTIVE" : ""}</summary><div class="stack"><p class="small muted">Test wind, waves, light, and travel tradeoffs. This does not change forecast data or the best-window search. No tidal current is invented.</p><div class="row">${[
      ["calm", "Calm NE morning"],
      ["dusk", "Evening session"],
      ["front", "Post-front NW"],
      ["hazard", "Strong wind"],
    ]
      .map(([v, n]) => `<button data-preset="${v}">${n}</button>`)
      .join(
        "",
      )}<button id="useForecast">Use forecasts</button></div><div class="manual-grid">${[
      ["wind", "Wind (mph)", 0, 45],
      ["gust", "Gust (mph)", 0, 60],
      ["air", "Air (°F)", 35, 100],
      ["water", "Water (°F)", 40, 95],
      ["wave", "Gulf waves (ft)", 0, 10],
      ["cloud", "Cloud cover (%)", 0, 100],
      ["rain", "Rain chance (%)", 0, 100],
    ]
      .map(
        ([id, label, min, max]) =>
          `<label>${label}<input type="number" id="sim-${id}" min="${min}" max="${max}" step="${id === "wave" ? ".1" : "1"}" value="${manual[id]}"></label>`,
      )
      .join(
        "",
      )}<label>Wind from<select id="sim-degrees">${[0, 45, 90, 135, 180, 225, 270, 315].map((d) => `<option value="${d}" ${manual.degrees === d ? "selected" : ""}>${C.cardinal(d)}</option>`).join("")}</select></label></div><button id="applySimulation">Apply manual conditions</button></div></details>`;
  }
  function timeControls(depart, now) {
    return `<section class="card"><div class="timebar"><div class="time-label"><div class="eyebrow muted">Assessment time · Eastern</div><strong id="departureLabel">${format(depart, true)}</strong></div>${[0, 3, 6, 12, 24].map((n) => `<button data-offset="${n}" aria-pressed="${departure === null && offset === n}">${n === 0 ? "Now" : "+" + n + "h"}</button>`).join("")}<input id="offset" type="range" min="0" max="48" step=".5" value="${Math.max(0, Math.min(48, (depart - now) / C.HOUR))}" aria-label="Assessment hours ahead" aria-valuetext="${format(depart, true)}"><span class="small muted">+48h</span></div></section>`;
  }
  function planner(active, now) {
    const key = JSON.stringify([
      prefs,
      searchSpot,
      data.fetchedAt,
      Math.floor(now / (5 * C.MINUTE)),
    ]);
    if (key !== searchKey) {
      searchKey = key;
      searchResult = C.searchWindows(
        data,
        { ...prefs, spotId: searchSpot },
        now,
      );
    }
    return `<section class="card"><div class="window-search"><label>Place<select id="searchSpot"><option value="all">All fishing options</option>${C.SPOTS.filter(
      (s) => prefs.access !== "walk" || s.mode === "walk",
    )
      .map(
        (s) =>
          `<option value="${s.id}" ${searchSpot === s.id ? "selected" : ""}>${escape(s.name)}</option>`,
      )
      .join(
        "",
      )}</select></label><label>Session light<select id="daypart"><option value="all" ${prefs.daypart === "all" ? "selected" : ""}>Any time</option><option value="daylight" ${prefs.daypart === "daylight" ? "selected" : ""}>Entirely in daylight</option><option value="morning" ${prefs.daypart === "morning" ? "selected" : ""}>Morning start (5–11 AM)</option><option value="evening" ${prefs.daypart === "evening" ? "selected" : ""}>Evening start (4–11 PM)</option></select></label><button id="search" class="primary">Find best windows</button></div><p class="small muted" style="margin-top:12px">Fishing windows start every 30 minutes and are assessed over the same 90 minutes at every location. For all places, results include up to two windows per destination, with no overlapping sessions there. Shorter travel breaks close location ties. Future NWS alerts may change.</p></section><div class="row between"><h2>${searchResult.results.length ? "Best complete sessions" : "No verified windows yet"}</h2><span class="small muted">${searchResult.candidates} eligible place/time combinations · Eastern</span></div><section class="windows" aria-label="Best fishing sessions">${searchResult.results.length ? searchResult.results.map((t, i) => windowCard(t, i)).join("") : `<div class="card empty"><h2>${loading ? "Loading the forecast…" : "No sessions meet these constraints."}</h2><p class="muted">${loading ? "Windows will appear automatically when the feeds finish." : "Try another place or light filter. Check feed health below; missing forecasts are never replaced with current conditions."}</p></div>`}</section>`;
  }
  function windowCard(t, i) {
    return `<article class="card window-card"><div><div class="eyebrow muted">#${i + 1} · ${format(t.start, true)} – ${format(t.end)}</div><h3>${escape(t.spot.name)}</h3><p class="muted">${escape(C.travelLabel(t.spot))} · ${escape(t.spot.habitat)}</p><p style="margin-top:9px">${escape(reason(t))}</p>${t.warnings.length ? `<p class="small muted" style="margin-top:10px">Check: ${escape(t.warnings.slice(0, 2).join(" "))}</p>` : ""}</div><div class="aside"><span class="pill ${tone(t.status)}">${t.status} · ${t.confidence}</span><a class="button" href="${href("index.html", { depart: t.start, spot: t.spot.id })}">View this location ↗</a></div></article>`;
  }
  function render() {
    // The reference guide is static and remains readable without forecast feeds.
    if (page === "tactics") {
      header();
      return;
    }
    const focusedId = document.activeElement?.id,
      openIds = [...document.querySelectorAll("details[open][id]")].map(
        (e) => e.id,
      ),
      now = Date.now(),
      active = currentData(now),
      depart = selectedDeparture(now);
    header();
    const intro =
      page === "windows"
        ? [
            "Find your next good window.",
            "Find the best fishing conditions over the next 48 hours. Shorter travel breaks close ties between places.",
          ]
        : [
            "Where should we fish?",
            "Compare fishing conditions from the dock to the pass. Prefer a closer spot when conditions are similar.",
          ];
    const trips =
      page === "advisor" ? C.rankTrips(active, depart, prefs, now) : [];
    $("app").innerHTML =
      `<div class="page-intro"><div><div class="eyebrow muted">${page === "windows" ? "Plan ahead" : "Bradenton Beach · Anna Maria Island"}</div><h1 style="margin-top:6px">${intro[0]}</h1><p>${intro[1]}</p></div><span class="pill">Catch & release only</span></div>${notices(active, now)}${controls()}${page === "advisor" ? hero(trips, depart, now) + timeControls(depart, now) + metrics(active, depart, now) + `<section><div class="section-top row between"><h2>All fishing options</h2><span class="small muted">Ranked by fishing conditions · ${mode === "manual" ? "simulation" : "forecast"}</span></div><div class="spots">${trips.map(spotCard).join("")}</div></section>` + tideChart(active, depart, now) + simulator() : planner(active, now)}${sources(now)}<p class="footer-note release-note">Catch & release: wet your hands, support fish gently, and minimize time out of water. Fit labels describe this trip comparison; they are not catch percentages. Current direction, access, lighting, and actual surf must be checked locally.</p><div class="live-region" role="status" aria-live="polite">${page === "windows" ? searchResult.results.length + " windows found" : trips.find((t) => t.eligible)?.spot.name || "No verified trip"}</div>`;
    for (const id of openIds) if ($(id)) $(id).open = true;
    wire();
    if (focusedId && $(focusedId)) $(focusedId).focus({ preventScroll: true });
  }
  function syncUrl() {
    try {
      const extra =
        page === "windows"
          ? searchSpot === "all"
            ? {}
            : { spot: searchSpot }
          : {
              ...(selectedSpotId ? { spot: selectedSpotId } : {}),
              ...(departure !== null || offset > 0
                ? { depart: departure ?? Date.now() + offset * C.HOUR }
                : {}),
            };
      history.replaceState(
        null,
        "",
        href(page === "windows" ? "best-windows.html" : "index.html", extra),
      );
    } catch {
      /* Some file viewers do not support history updates. */
    }
  }
  function savePrefs() {
    prefs = C.preferences(prefs);
    write(localStorage, STORE, prefs);
    searchKey = "";
    syncUrl();
  }
  function wire() {
    for (const key of [
      "access",
      "traffic",
      "pierWalk",
      "beachWalk",
      "clarity",
      "daypart",
    ])
      if ($(key))
        $(key).onchange = (e) => {
          prefs[key] = e.target.value;
          if (
            key === "access" &&
            prefs.access === "walk" &&
            C.SPOTS.find((s) => s.id === searchSpot)?.mode === "drive"
          ) {
            searchSpot = "all";
            selectedSpotId = null;
          }
          savePrefs();
          render();
        };
    document.querySelectorAll("[data-offset]").forEach(
      (b) =>
        (b.onclick = () => {
          selectedSpotId = null;
          departure = null;
          offset = Number(b.dataset.offset);
          syncUrl();
          render();
        }),
    );
    if ($("offset")) {
      $("offset").oninput = (e) => {
        selectedSpotId = null;
        departure = null;
        offset = Number(e.target.value);
        $("departureLabel").textContent = format(
          Date.now() + offset * C.HOUR,
          true,
        );
        e.target.setAttribute(
          "aria-valuetext",
          $("departureLabel").textContent,
        );
      };
      $("offset").onchange = () => {
        syncUrl();
        render();
      };
    }
    if ($("searchSpot"))
      $("searchSpot").onchange = (e) => {
        searchSpot = e.target.value;
        searchKey = "";
        syncUrl();
        render();
      };
    if ($("skipSync"))
      $("skipSync").onclick = () => {
        controller?.abort();
        mode = "manual";
        render();
      };
    if ($("search"))
      $("search").onclick = () => {
        searchKey = "";
        render();
      };
    if ($("useForecast"))
      $("useForecast").onclick = () => {
        mode = "forecast";
        selectedSpotId = null;
        departure = null;
        offset = 0;
        syncUrl();
        render();
      };
    if ($("applySimulation"))
      $("applySimulation").onclick = () => {
        for (const k of [
          "wind",
          "gust",
          "air",
          "water",
          "wave",
          "cloud",
          "rain",
          "degrees",
        ])
          manual[k] = C.num($("sim-" + k).value, manual[k]);
        manual.gust = Math.max(manual.wind, manual.gust);
        mode = "manual";
        render();
      };
    document.querySelectorAll("[data-preset]").forEach(
      (b) =>
        (b.onclick = () => {
          selectedSpotId = null;
          Object.assign(manual, {
            wind: 8,
            gust: 12,
            degrees: 45,
            air: 68,
            water: 68,
            wave: 1.5,
            cloud: 25,
            rain: 10,
          });
          departure = null;
          offset = 0;
          if (b.dataset.preset === "front")
            Object.assign(manual, {
              wind: 20,
              gust: 28,
              degrees: 315,
              water: 63,
              wave: 4,
              cloud: 85,
            });
          if (b.dataset.preset === "hazard")
            Object.assign(manual, { wind: 35, gust: 45, degrees: 90, wave: 5 });
          if (b.dataset.preset === "dusk") {
            const base = new Date();
            for (let h = 0; h < 24; h++) {
              const t = base.getTime() + h * C.HOUR;
              if (C.localHour(t) === 18) {
                departure = t;
                break;
              }
            }
          }
          mode = "manual";
          render();
        }),
    );
  }
  async function jsonFetch(url, parent, timeout = 8000) {
    const local = new AbortController(),
      abort = () => local.abort();
    if (parent.aborted) local.abort();
    else parent.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, timeout);
    try {
      const res = await fetch(url, {
        signal: local.signal,
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (json.error)
        throw new Error(
          typeof json.error === "string"
            ? json.error
            : json.reason || json.error.message || "API error",
        );
      return json;
    } finally {
      clearTimeout(timer);
      parent.removeEventListener("abort", abort);
    }
  }
  async function weatherJob(signal) {
    try {
      const url =
        "https://api.open-meteo.com/v1/forecast?latitude=27.467&longitude=-82.699&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,surface_pressure,cloud_cover,precipitation_probability,weather_code,is_day&daily=sunrise,sunset&past_days=1&forecast_days=4&temperature_unit=fahrenheit&wind_speed_unit=mph&timeformat=unixtime&timezone=America%2FNew_York";
      const j = await jsonFetch(url, signal),
        weather = C.weatherFromOpenMeteo(j);
      if (!weather.length) throw new Error("No valid hourly weather");
      const sun = (j.daily?.time || [])
        .map((t, i) => ({
          date: C.dateKey(t * 1000),
          rise: C.finite(j.daily.sunrise?.[i])
            ? j.daily.sunrise[i] * 1000
            : null,
          set: C.finite(j.daily.sunset?.[i]) ? j.daily.sunset[i] * 1000 : null,
        }))
        .filter((s) => C.finite(s.rise) && C.finite(s.set) && s.set > s.rise);
      return {
        weather,
        sun,
        source: "Open-Meteo hourly model · wind mph / temperature °F",
      };
    } catch (e) {
      if (signal.aborted) throw e;
      const point = await jsonFetch(
          "https://api.weather.gov/points/27.467,-82.699",
          signal,
        ),
        url = point.properties?.forecastHourly;
      if (!url || !url.startsWith("https://api.weather.gov/"))
        throw new Error("NWS point has no hourly forecast");
      const j = await jsonFetch(url, signal),
        weather = C.weatherFromNws(j);
      if (!weather.length) throw new Error("No valid NWS periods");
      return {
        weather,
        sun: [],
        source: "NWS hourly forecast · dynamically resolved local grid",
      };
    }
  }
  async function marineJob(signal) {
    const j = await jsonFetch(
      "https://marine-api.open-meteo.com/v1/marine?latitude=27.47&longitude=-82.72&hourly=wave_height,wave_period&past_days=1&forecast_days=4&length_unit=imperial&timeformat=unixtime&timezone=GMT",
      signal,
    );
    const marine = C.marineFromOpenMeteo(j);
    if (!marine.some((p) => C.finite(p.wave)))
      throw new Error("No valid wave heights");
    return {
      marine,
      source: "Open-Meteo offshore wave model · feet · UTC timestamps",
    };
  }
  async function tidesJob(signal) {
    const date = (t) =>
      new Date(t).toISOString().slice(0, 10).replaceAll("-", "");
    const j = await jsonFetch(
      `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?begin_date=${date(Date.now() - 24 * C.HOUR)}&end_date=${date(Date.now() + 96 * C.HOUR)}&station=8726243&product=predictions&datum=MLLW&time_zone=gmt&interval=hilo&units=english&format=json`,
      signal,
    );
    const tides = C.tidesFromNoaa(j);
    if (tides.length < 2) throw new Error("No bracketing high/low predictions");
    return {
      tides,
      source: "NOAA 8726243 Anna Maria Outside · published highs/lows, ft MLLW",
    };
  }
  async function waterJob(signal) {
    for (const [id, name] of [
      ["8726384", "Port Manatee"],
      ["8726520", "St. Petersburg"],
    ]) {
      try {
        const j = await jsonFetch(
            `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?range=26&station=${id}&product=water_temperature&units=english&time_zone=gmt&format=json`,
            signal,
          ),
          water = C.waterFromNoaa(j, name + " (" + id + ")");
        if (water)
          return {
            water,
            source:
              "Observed at " + water.source + " · " + format(water.time, true),
          };
      } catch (e) {
        if (signal.aborted) throw e;
      }
    }
    throw new Error("No fresh, valid NOAA water-temperature observation");
  }
  async function alertsJob(signal) {
    const responses = await Promise.all(
      ["27.467,-82.699", "27.46,-82.75"].map((point) =>
        jsonFetch(
          "https://api.weather.gov/alerts/active?point=" + point,
          signal,
        ),
      ),
    );
    if (responses.some((j) => !Array.isArray(j.features)))
      throw new Error("Invalid alert response");
    return {
      alerts: C.alertsFromNws(responses),
      source: "NWS active alerts · land point + nearby Gulf marine point",
    };
  }
  async function refresh() {
    const id = ++requestId;
    controller?.abort();
    controller = new AbortController();
    const signal = controller.signal;
    loading = true;
    render();
    const jobs = [
      ["weather", weatherJob],
      ["marine", marineJob],
      ["tides", tidesJob],
      ["water", waterJob],
      ["alerts", alertsJob],
    ];
    const results = await Promise.allSettled(
      jobs.map(([, run]) => run(signal)),
    );
    if (id !== requestId) return;
    if (signal.aborted) {
      loading = false;
      render();
      return;
    }
    const fresh = C.emptyData(),
      now = Date.now();
    results.forEach((r, i) => {
      const key = jobs[i][0];
      if (r.status === "fulfilled") {
        const { source, ...values } = r.value;
        Object.assign(fresh, values);
        fresh.feeds[key] = { ok: true, time: now, source };
      } else
        fresh.feeds[key] = {
          ok: false,
          time: now,
          source: key + " unavailable",
          error: r.reason?.message || "Request failed",
        };
    });
    fresh.fetchedAt = now;
    data = fresh;
    loading = false;
    searchKey = "";
    write(sessionStorage, CACHE, data);
    render();
  }
  const savedTheme = read(localStorage, "ami-fishing-theme");
  document.documentElement.classList.toggle(
    "dark",
    savedTheme === null
      ? matchMedia("(prefers-color-scheme: dark)").matches
      : !!savedTheme,
  );
  render();
  if (page === "tactics") return;
  if (!data.fetchedAt) refresh();
  setInterval(() => {
    if (
      !document.hidden &&
      !loading &&
      !document.activeElement?.matches("input,select")
    )
      render();
  }, 60000);
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 10 * C.MINUTE);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      if (!data.fetchedAt || Date.now() - data.fetchedAt > 10 * C.MINUTE)
        refresh();
      else render();
    }
  });
  window.AMI = {
    get data() {
      return data;
    },
    get prefs() {
      return { ...prefs };
    },
    get mode() {
      return mode;
    },
    refresh,
  };
})();
