(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var ICONS = {
    home: ["M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"],
    weather: ["M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z", "M12 2.5v2M12 19.5v2M4.8 4.8l1.4 1.4M17.8 17.8l1.4 1.4M2.5 12h2M19.5 12h2M4.8 19.2l1.4-1.4M17.8 6.2l1.4-1.4"],
    briefing: ["M5 3.5h14v17H5z", "M8 8h8M8 12h8M8 16h5"],
    notes: ["M7 3h8l3 3v15H7z", "M15 3v4h3M9 12h6M9 16h4"],
    roads: ["M4 6h16", "M4 12h16", "M4 18h16", "M8 4v16", "M16 4v16"],
    apps: ["M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"],
    link: ["M7 3.5h9a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z", "M10 17.5h3"],
    audio: ["M4 14v-2a8 8 0 0 1 16 0v2", "M4 13h3v7H5a1 1 0 0 1-1-1zM20 13h-3v7h2a1 1 0 0 0 1-1z"],
    bell: ["M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z", "M10 19a2 2 0 0 0 4 0"]
  };
  var state = {
    view: "home",
    panel: false,
    feed: null,
    feedStatus: "connecting",
    feedAt: 0,
    seen: storeGet("nexus8.seen"),
    unit: storeGet("nexus8.unit") || "f",
    wxQuery: "",
    place: null,
    places: [],
    wx: null,
    wxError: "",
    wxBusy: false,
    locMode: "auto",
    locToken: 0,
    radar: null,
    radarIndex: -1,
    radarPlaying: true,
    radarZoom: 7,
    zoomOverride: null,
    loopTimer: null,
    ox: 0,
    oy: 0,
    feedPack: null,
    feedItems: [],
    feedNotes: [],
    feedAt: 0,
    feedBusy: false,
    feedError: "",
    liveGroups: {},
    liveNotes: {},
    briefId: "",
    briefFilter: "all",
    speech: "idle",
    quoteBook: {},
    noteId: null,
    noteError: "",
    wxTab: "radar",
    alerts: [],
    alertOpen: false,
    voiceResult: "",
    micResult: "",
    roadsNote: "",
    roadsCameras: [],
    roadsEvents: [],
    roadOpen: null,
    roadsTried: false
  };
  var shell, stage, dock, panel, link, cabin, toastTimer;
  var weatherStarted = false;
  var EXTRA = { "phone-link": "Phone Link", apps: "Apps", audio: "Audio" };

  function storeGet(key) {
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }
  function storeSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) {}
  }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]);
      }
    }
    if (text != null) n.textContent = String(text);
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function icon(name) {
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    var paths = ICONS[name] || [];
    for (var i = 0; i < paths.length; i++) {
      var p = document.createElementNS(NS, "path");
      p.setAttribute("d", paths[i]);
      p.setAttribute("fill", "none");
      p.setAttribute("stroke", "currentColor");
      p.setAttribute("stroke-width", "1.7");
      p.setAttribute("stroke-linecap", "round");
      p.setAttribute("stroke-linejoin", "round");
      svg.appendChild(p);
    }
    return svg;
  }
  function clip(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }
  function feedId(m) {
    if (m && typeof m.id === "string" && m.id) return m.id;
    return m && m.message ? m.message : "";
  }
  function sky(code) {
    code = Number(code);
    if (code === 0) return "Clear";
    if (code <= 2) return "Mostly clear";
    if (code === 3) return "Overcast";
    if (code === 45 || code === 48) return "Fog";
    if (code >= 51 && code <= 57) return "Drizzle";
    if (code >= 61 && code <= 67) return "Rain";
    if (code >= 71 && code <= 77) return "Snow";
    if (code >= 80 && code <= 82) return "Showers";
    if (code >= 95) return "Thunderstorm";
    return "Forecast";
  }
  function readNotes() {
    try {
      var list = JSON.parse(localStorage.getItem("nexus8.notes") || "[]");
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }
  function writeNotes(list) {
    localStorage.setItem("nexus8.notes", JSON.stringify(list));
  }

  function build() {
    shell = document.getElementById("shell");
    var status = el("header", { class: "status" });
    var left = el("div");
    left.appendChild(el("span", { class: "brand" }, "NEXUS"));
    left.appendChild(el("span", { class: "ver" }, "9.9"));
    status.appendChild(left);
    status.appendChild(el("span", { class: "parked-mark", title: "Parked use. This page cannot see if the car is moving.", "aria-label": "Parked use" }, "P"));
    var feed = el("div", { class: "feed", "aria-live": "polite" });
    feed.appendChild(el("span", { class: "dot", id: "feed-dot" }));
    feed.appendChild(el("span", { id: "feed-label" }, "Connecting"));
    status.appendChild(feed);
    var right = el("div", { style: "display:flex;align-items:center;gap:4px" });
    var bell = el("button", { class: "bell", id: "bell", type: "button", "data-action": "panel", "aria-label": "Notifications" });
    bell.appendChild(icon("bell"));
    bell.appendChild(el("span", { class: "badge", id: "bell-badge", hidden: "hidden" }));
    right.appendChild(bell);
    status.appendChild(right);
    shell.appendChild(status);
    stage = el("main", { class: "stage" });
    shell.appendChild(stage);
    dock = el("nav", { class: "dock", id: "dock", "aria-label": "Apps" });
    dock.appendChild(dockButton("home", "Home"));
    dock.appendChild(dockButton("weather", "Weather"));
    dock.appendChild(dockButton("roads", "Roads"));
    dock.appendChild(dockButton("briefing", "Briefing"));
    dock.appendChild(dockButton("notes", "Notes"));
    dock.appendChild(dockButton("apps", "Apps"));
    shell.appendChild(dock);
    panel = el("section", { class: "panel", id: "panel", hidden: "hidden", role: "region", "aria-label": "Notifications" });
    shell.appendChild(panel);
    var toast = el("aside", { id: "cabin-notice", hidden: "hidden", "aria-label": "Handoff notification" });
    shell.appendChild(toast);
    shell.addEventListener("click", onClick);
    shell.addEventListener("submit", function (e) {
      if (e.target && e.target.id === "wx-form") {
        e.preventDefault();
        var input = document.getElementById("wx-q");
        searchWeather(input ? input.value : "");
      }
    });
  }
  function dockButton(view, label) {
    var b = el("button", { type: "button", "data-go": view });
    b.appendChild(icon(view));
    b.appendChild(el("span", null, label));
    return b;
  }
  function onClick(e) {
    var node = e.target;
    while (node && node !== shell) {
      if (node.getAttribute) {
        var go = node.getAttribute("data-go");
        if (go) { navigate(go); return; }
        var action = node.getAttribute("data-action");
        if (action) { onAction(node, action); return; }
      }
      node = node.parentNode;
    }
  }
  function onAction(node, action) {
    if (action === "panel") { togglePanel(true); return; }
    if (action === "panel-close") { togglePanel(false); return; }
    if (action === "poll") { poll(); return; }
    if (action === "unit") {
      state.unit = state.unit === "f" ? "c" : "f";
      storeSet("nexus8.unit", state.unit);
      if (state.place) loadForecast();
      else renderView();
      return;
    }
    if (action === "use-location") { useMyLocation(); return; }
    if (action === "zoom-in" || action === "zoom-out") { nudgeZoom(action === "zoom-in" ? 1 : -1); return; }
    if (action === "radar-loop") { setRadarLoop(!state.radarPlaying); return; }
    if (action === "radar-prev") { stepRadar(-1); return; }
    if (action === "radar-next") { stepRadar(1); return; }
    if (action === "brief-open") { state.briefId = node.getAttribute("data-id") || ""; if (state.view === "briefing") renderView(); return; }
    if (action === "brief-jump") {
      state.briefId = node.getAttribute("data-id") || "";
      state.briefFilter = "all";
      navigate("briefing");
      return;
    }
    if (action === "brief-close") { state.briefId = ""; if (state.view === "briefing") renderView(); return; }
    if (action === "brief-filter") {
      state.briefFilter = node.getAttribute("data-filter") || "all";
      state.briefId = "";
      if (state.view === "briefing") renderView();
      return;
    }
    if (action === "brief-play") { playBriefing(); return; }
    if (action === "brief-pause") { pauseBriefing(); return; }
    if (action === "brief-stop") { stopBriefing(); return; }
    if (action === "brief-retry" || action === "brief-refresh") { loadBriefing(true); loadQuotes(); return; }
    if (action === "pick-place") {
      var idx = Number(node.getAttribute("data-i"));
      if (state.places[idx]) choosePlace(state.places[idx]);
      return;
    }
    if (action === "note-new") { state.noteId = "new"; state.noteError = ""; renderView(); return; }
    if (action === "note-open") { state.noteId = node.getAttribute("data-id"); state.noteError = ""; renderView(); return; }
    if (action === "note-back") { state.noteId = null; renderView(); return; }
    if (action === "note-save") saveNote();
    if (action === "note-delete") deleteNote();
    if (action === "wx-tab") { state.wxTab = node.getAttribute("data-tab") || "radar"; if (state.view === "weather") renderView(); return; }
    if (action === "alert") { state.alertOpen = !state.alertOpen; renderView(); return; }
    if (action === "voice-speak") { testSpeak(); return; }
    if (action === "voice-mic") { testMic(); return; }
    if (action === "road-cam") {
      var id = node.getAttribute("data-id");
      var found = null;
      for (var i = 0; i < state.roadsCameras.length; i++) if (String(state.roadsCameras[i].id) === id) found = state.roadsCameras[i];
      state.roadOpen = found && state.roadOpen && state.roadOpen.id === found.id ? null : found;
      if (state.view === "roads") renderView();
      return;
    }
  }
  function navigate(view) {
    hideNotice();
    state.panel = false;
    state.view = view;
    if (view !== "notes") state.noteId = null;
    var next = "#" + view;
    if (location.hash !== next) location.hash = next;
    renderView();
    renderPanel();
    startData();
  }
  function viewFromHash() {
    var view = location.hash.slice(1);
    return view === "weather" || view === "briefing" || view === "notes" || view === "roads" ||
      Object.prototype.hasOwnProperty.call(EXTRA, view) ? view : "home";
  }
  function onHash() {
    link.acceptHash();
    var h = viewFromHash();
    if (h === state.view) return;
    state.view = h;
    state.panel = false;
    renderView();
    renderPanel();
    startData();
  }
  function renderView() {
    clear(stage);
    try {
      if (state.view === "weather") renderWeather();
      else if (state.view === "roads") renderRoads();
      else if (state.view === "briefing") renderBriefing();
      else if (state.view === "notes") renderNotes();
      else if (Object.prototype.hasOwnProperty.call(EXTRA, state.view)) renderCabin();
      else renderHome();
    } catch (err) {
      stage.appendChild(el("p", { class: "error" }, "This view failed to draw."));
    }
    updateDock();
  }
  function updateDock() {
    var buttons = dock.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var tab = state.view === "audio" || state.view === "phone-link" ? "apps" : state.view;
      var on = buttons[i].getAttribute("data-go") === tab;
      buttons[i].className = on ? "is-on" : "";
      if (on) buttons[i].setAttribute("aria-current", "page");
      else buttons[i].removeAttribute("aria-current");
    }
  }
  function renderCabin() {
    var section = el("section", { class: "view cabin-view" });
    section.appendChild(viewHead(EXTRA[state.view]));
    var body = el("div", { class: "view-body cabin-body" });
    section.appendChild(body);
    stage.appendChild(section);
    if (state.view === "phone-link") cabin.phone(body);
    else if (state.view === "audio") cabin.audio(body);
    else cabin.apps(body);
  }
  function hideNotice() {
    clearTimeout(toastTimer);
    var t = document.getElementById("cabin-notice");
    if (t) t.hidden = true;
  }
  function notice(message, showLink) {
    var t = document.getElementById("cabin-notice");
    if (!t) return;
    hideNotice(); clear(t); t.hidden = false;
    t.appendChild(el("span", { role: "status" }, message));
    if (showLink) t.appendChild(el("button", { class: "text-btn", type: "button", "data-go": "phone-link" }, "View"));
    var close = el("button", { class: "notice-close", type: "button", "aria-label": "Dismiss notification" }, "×");
    close.addEventListener("click", hideNotice); t.appendChild(close);
    toastTimer = setTimeout(hideNotice, 14000);
  }
  function linkChanged() {
    if (cabin) cabin.refresh();
    var label = document.getElementById("link-caption");
    if (!link || !label) return;
    var s = link.state();
    var unread = s.items.filter(function (i) { return i.dir === "in" && i.status !== "opened"; }).length;
    label.textContent = unread ? unread + (unread === 1 ? " unread handoff" : " unread handoffs") :
      s.paired ? "Open handoffs" : s.role ? "Finish pairing" : "Pair your iPhone";
  }
  function saveHandoff(item) {
    var list = readNotes(), id = "link-" + item.id;
    if (list.some(function (n) { return n.id === id; })) return;
    list.push({ id: id, title: clip(item.value.split(/\r?\n/)[0], 64), body: item.value, updated: Date.now() });
    writeNotes(list);
  }
  function placeInstant(iso) {
    var offset = state.wx && typeof state.wx.utc_offset_seconds === "number" ? state.wx.utc_offset_seconds : null;
    var match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso || "");
    if (!match || offset == null) return NaN;
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5])) - offset * 1000;
  }
  function isNight() {
    var daily = state.wx && state.wx.daily;
    if (daily && daily.sunrise && daily.sunset) {
      var rise = placeInstant(daily.sunrise[0]);
      var set = placeInstant(daily.sunset[0]);
      if (isFinite(rise) && isFinite(set)) {
        var now = Date.now();
        return now < rise || now >= set;
      }
    }
    var hour = new Date().getHours();
    return hour < 6 || hour >= 20;
  }
  function weatherGlyph(code) {
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("class", "wx-icon");
    svg.setAttribute("aria-hidden", "true");
    function add(tag, attrs) {
      var node = document.createElementNS(NS, tag);
      for (var key in attrs) if (Object.prototype.hasOwnProperty.call(attrs, key)) node.setAttribute(key, attrs[key]);
      svg.appendChild(node);
    }
    code = Number(code);
    var storm = code >= 95;
    var snow = code >= 71 && code < 90;
    var rain = code >= 51 && code < 71 || code >= 80 && code < 90;
    var cloud = code >= 1;
    var night = isNight();
    if (night && code <= 2) {
      add("path", { d: "M46 12c-11 3-20 13-20 20s9 17 20 20c-13-4-22-13-22-20s9-16 22-20z", fill: "#f4f1e8" });
    } else if (!night && (!cloud || code <= 2)) {
      add("circle", { cx: "26", cy: "26", r: "10", fill: "#ffd60a" });
      for (var i = 0; i < 8; i++) {
        var angle = i * Math.PI / 4;
        add("line", {
          x1: String(26 + Math.cos(angle) * 15),
          y1: String(26 + Math.sin(angle) * 15),
          x2: String(26 + Math.cos(angle) * 22),
          y2: String(26 + Math.sin(angle) * 22),
          stroke: "#ffd60a",
          "stroke-width": "3",
          "stroke-linecap": "round"
        });
      }
    }
    if (cloud) add("path", { d: "M16 46h30a11 11 0 0 0 1-22 15 15 0 0 0-29 5 9 9 0 0 0-2 17z", fill: "#f4f7fb", stroke: "#9eb0c8", "stroke-width": "2" });
    if (rain || storm) {
      add("line", { x1: "24", y1: "52", x2: "20", y2: "60", stroke: "#5ac8fa", "stroke-width": "3", "stroke-linecap": "round" });
      add("line", { x1: "34", y1: "52", x2: "30", y2: "60", stroke: "#5ac8fa", "stroke-width": "3", "stroke-linecap": "round" });
      add("line", { x1: "44", y1: "52", x2: "40", y2: "60", stroke: "#5ac8fa", "stroke-width": "3", "stroke-linecap": "round" });
    }
    if (snow) {
      add("circle", { cx: "24", cy: "56", r: "2.2", fill: "#fff" });
      add("circle", { cx: "34", cy: "54", r: "2.2", fill: "#fff" });
      add("circle", { cx: "44", cy: "57", r: "2.2", fill: "#fff" });
    }
    if (storm) add("path", { d: "M34 46l-6 10h6l-4 8 12-14h-6z", fill: "#ffd60a" });
    return svg;
  }
  function hiLo() {
    var daily = state.wx && state.wx.daily;
    if (!daily || !daily.temperature_2m_max) return "";
    return Math.round(Number(daily.temperature_2m_max[0])) + "° / " + Math.round(Number(daily.temperature_2m_min[0])) + "°";
  }
  function renderHome() {
    var home = el("div", { class: "home" });
    home.appendChild(el("div", { class: "ticker", id: "ticker", "data-go": "briefing", "aria-label": "Market ticker. Open briefing." }));
    var grid = el("div", { class: "bento" });
    var timeCard = el("div", { class: "card tile tile-clock" });
    timeCard.appendChild(el("div", { class: "clock-xl", id: "clock" }, ""));
    timeCard.appendChild(el("div", { class: "date-line" }, new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })));
    grid.appendChild(timeCard);
    grid.appendChild(el("button", { class: "card tile tile-wx", id: "wx-home", type: "button", "data-go": "weather" }));
    var alertTile = el("button", { class: "card tile tile-alert", id: "alert-tile", type: "button", "data-go": "weather" });
    alertTile.appendChild(el("span", { class: "kicker" }, "Alerts"));
    alertTile.appendChild(el("strong", { id: "alert-line" }, "No active alerts"));
    grid.appendChild(alertTile);
    var msg = el("button", { class: "card tile tile-msg", id: "message-card", type: "button", "data-action": "panel" });
    msg.appendChild(el("span", { class: "kicker" }, "Message"));
    msg.appendChild(el("strong", { id: "signal-sub" }, state.feed ? clip(state.feed.message, 80) : "Checking…"));
    grid.appendChild(msg);
    var cam = el("button", { class: "card tile tile-cam", id: "home-cam", type: "button", "data-go": "roads" });
    cam.appendChild(el("span", { class: "kicker" }, "Road camera"));
    cam.appendChild(el("strong", null, "Nearest view"));
    grid.appendChild(cam);
    grid.appendChild(el("section", { class: "card tile tile-news headlines", id: "headlines", "aria-label": "Headlines" }));
    var notes = readNotes().sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });
    var note = el("button", { class: "card tile tile-notes", type: "button", "data-go": "notes" });
    note.appendChild(el("span", { class: "kicker" }, "Notes"));
    note.appendChild(el("strong", null, notes.length ? notes[0].title : "Quick note"));
    note.appendChild(el("span", { class: "tile-sub" }, notes.length ? clip(notes[0].body, 80) : "Saved on this screen"));
    grid.appendChild(note);
    home.appendChild(grid);
    stage.appendChild(home);
    paintHomeWeather();
    paintHomeAlerts();
    paintHomeNews();
    paintTicker();
    paintHomeCam();
    if (!state.roadsTried) loadRoads();
    applySky();
    tick();
  }
  function paintHomeWeather() {
    var wx = document.getElementById("wx-home");
    if (!wx) { if (state.view === "home") renderView(); return; }
    clear(wx);
    var copy = el("div", { class: "wx-copy" });
    if (state.wx && state.wx.current && state.place) {
      copy.appendChild(weatherGlyph(state.wx.current.weather_code));
      copy.appendChild(el("div", { class: "temp-hero" }, Math.round(Number(state.wx.current.temperature_2m)) + "°"));
      copy.appendChild(el("div", { class: "wx-sub" }, hiLo()));
      copy.appendChild(el("div", { class: "wx-sub" }, placeLabel(state.place)));
    } else if (state.wxError) {
      copy.appendChild(el("div", { class: "temp-hero" }, "—"));
      copy.appendChild(el("div", { class: "wx-sub" }, state.wxError));
    } else {
      copy.appendChild(el("div", { class: "temp-hero" }, "…"));
      copy.appendChild(el("div", { class: "wx-sub" }, "Locating…"));
    }
    wx.appendChild(copy);
    var thumb = el("div", { class: "mini-radar", id: "mini-radar" });
    wx.appendChild(thumb);
    paintMiniRadar();
    applySky();
    state.nightShown = isNight();
  }
  function paintMiniRadar() {
    var box = document.getElementById("mini-radar");
    if (!box || !state.place) return;
    var z = 6;
    var x = Math.floor(lonToX(state.place.lon, z));
    var y = Math.floor(latToY(state.place.lat, z));
    var mapSrc = "https://tile.openstreetmap.org/" + z + "/" + x + "/" + y + ".png";
    var frame = state.radar ? newestPast() : null;
    var radarSrc = frame ? state.radar.host + frame.path + "/256/" + z + "/" + x + "/" + y + "/2/1_1.png" : "";
    if (box.getAttribute("data-map") === mapSrc && box.getAttribute("data-radar") === radarSrc) return;
    clear(box);
    box.setAttribute("data-map", mapSrc);
    box.setAttribute("data-radar", radarSrc);
    var map = document.createElement("img");
    map.alt = "Map";
    map.src = mapSrc;
    box.appendChild(map);
    if (radarSrc) {
      var radar = document.createElement("img");
      radar.alt = "Radar";
      radar.src = radarSrc;
      box.appendChild(radar);
    }
  }
  function paintHomeAlerts() {
    var line = document.getElementById("alert-line");
    if (!line) return;
    if (!state.alerts.length) { line.textContent = "No active alerts"; return; }
    var top = state.alerts[0];
    line.textContent = top.event + (state.alerts.length > 1 ? " · " + state.alerts.length : "");
  }
  function paintHomeCam() {
    var box = document.getElementById("home-cam");
    if (!box) return;
    clear(box);
    box.appendChild(el("span", { class: "kicker" }, "Road camera"));
    var cam = state.roadsCameras[0];
    if (!cam) {
      box.appendChild(el("strong", null, "Nearest view"));
      return;
    }
    var img = document.createElement("img");
    img.alt = "";
    img.src = cam.link + (cam.link.indexOf("?") >= 0 ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000);
    box.appendChild(img);
    box.appendChild(el("strong", null, clip(cam.name, 42)));
    box.appendChild(el("span", { class: "tile-sub" }, cam.dist.toFixed(1) + " mi"));
  }
  function applySky() {
    if (!shell) return;
    var hour = new Date().getHours();
    var code = state.wx && state.wx.current ? Number(state.wx.current.weather_code) : -1;
    var mood = hour < 6 || hour >= 21 ? "night" : hour < 10 ? "morning" : hour < 17 ? "day" : "dusk";
    if (code >= 71 && code < 90) mood += " snow";
    else if (code >= 51) mood += " rain";
    else if (code === 0 || code === 1) mood += " clear";
    shell.className = "sky " + mood;
  }
  function paintHomeNews() {
    var box = document.getElementById("headlines");
    if (!box) { if (state.view === "home") renderView(); return; }
    clear(box);
    var head = el("div", { class: "news-heading" });
    head.appendChild(el("h2", null, "Headlines"));
    if (state.feedAt) {
      var when = new Date(state.feedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
      head.appendChild(el("span", { class: "subtle" }, "Updated " + when));
    }
    box.appendChild(head);
    var picks = homePicks(state.feedItems);
    if (picks.length) {
      picks.forEach(function (item) {
        var row = el("button", { class: "headline", type: "button", "data-action": "brief-jump", "data-id": item.id });
        row.appendChild(el("small", null, item.short || item.source || "Source"));
        row.appendChild(el("span", null, clip(plainText(item.title), 140)));
        box.appendChild(row);
      });
    } else {
      var placeholder = el("div", { class: "feed-placeholder" });
      placeholder.appendChild(el("p", null, state.feedError ? "Headlines are unavailable." : "Loading headlines…"));
      if (state.feedError) placeholder.appendChild(el("button", { class: "text-btn", type: "button", "data-go": "briefing" }, "Open Briefing"));
      else {
        for (var i = 0; i < 3; i++) placeholder.appendChild(el("div", { class: "loading-line", "aria-hidden": "true" }));
      }
      box.appendChild(placeholder);
    }
  }
  function viewHead(title) {
    var head = el("div", { class: "view-head" });
    var back = el("button", { class: "back", type: "button", "data-go": "home", "aria-label": "Home" }, "‹");
    head.appendChild(back);
    head.appendChild(el("h1", null, title));
    return head;
  }
  function renderWeather() {
    var view = el("section", { class: "view" });
    var head = viewHead("Weather");
    var unit = el("button", { class: "btn", type: "button", "data-action": "unit" }, state.unit === "f" ? "°F" : "°C");
    head.appendChild(unit);
    view.appendChild(head);
    var body = el("div", { class: "view-body wx-body" });
    var form = el("form", { class: "wx-form", id: "wx-form" });
    var input = el("input", { class: "field", id: "wx-q", type: "text", maxlength: "80", placeholder: "Search a city", "aria-label": "City" });
    input.value = state.wxQuery;
    form.appendChild(input);
    form.appendChild(el("button", { class: "btn", type: "submit" }, "Search"));
    form.appendChild(el("button", { class: "btn", type: "button", "data-action": "use-location" }, "Use my location"));
    body.appendChild(form);
    appendAlert(body);
    if (state.wxBusy) body.appendChild(el("p", { class: "meta" }, "Contacting Open-Meteo…"));
    if (state.wxError) body.appendChild(el("p", { class: "error" }, state.wxError));
    if (state.places.length) {
      for (var i = 0; i < state.places.length; i++) {
        var p = state.places[i];
        var label = p.name + (p.admin1 ? ", " + p.admin1 : "") + (p.country ? ", " + p.country : "");
        body.appendChild(el("button", { class: "pick", type: "button", "data-action": "pick-place", "data-i": String(i) }, label));
      }
    }
    if (state.place && state.wx && state.wx.current) {
      var now = el("div", { class: "wx-now" });
      now.appendChild(el("p", { class: "temp-xl" }, Math.round(Number(state.wx.current.temperature_2m)) + "°"));
      var bits = placeLabel(state.place) + " · " + sky(state.wx.current.weather_code);
      if (state.wx.current.wind_speed_10m != null) {
        var units = state.wx.current_units || {};
        bits += " · wind " + Math.round(Number(state.wx.current.wind_speed_10m)) + " " + (units.wind_speed_10m || "");
      }
      now.appendChild(el("p", { class: "meta" }, bits));
      body.appendChild(now);
    }
    var tabs = el("div", { class: "chips wx-tabs" });
    tabs.appendChild(tabBtn("radar", "Radar"));
    tabs.appendChild(tabBtn("hourly", "Hourly"));
    tabs.appendChild(tabBtn("daily", "7-Day"));
    body.appendChild(tabs);
    if (state.wxTab === "hourly") renderHourly(body);
    else if (state.wxTab === "daily") renderDaily(body);
    else {
    var radar = el("div", { class: "radar", id: "radar" });
    radar.appendChild(el("div", { id: "radar-base" }));
    radar.appendChild(el("div", { id: "radar-over" }));
    radar.appendChild(el("div", { class: "loc-dot" }));
    var controls = el("div", { class: "radar-controls" });
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "radar-prev" }, "Prev"));
    controls.appendChild(el("button", { class: "btn", id: "radar-loop", type: "button", "data-action": "radar-loop" }, state.radarPlaying ? "Pause" : "Play"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "radar-next" }, "Next"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "zoom-out" }, "−"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "zoom-in" }, "+"));
    var labels = el("span", { class: "radar-labels" });
    labels.appendChild(el("span", { id: "radar-age" }, radarAgeText()));
    labels.appendChild(el("span", { id: "radar-frame" }, frameClockText()));
    controls.appendChild(labels);
    radar.appendChild(controls);
    var attrib = el("p", { class: "attrib wx-attrib" });
    attrib.appendChild(document.createTextNode("Open-Meteo · "));
    attrib.appendChild(el("a", { href: "https://www.rainviewer.com/", target: "_blank", rel: "noopener noreferrer" }, "RainViewer"));
    attrib.appendChild(document.createTextNode(" · © "));
    attrib.appendChild(el("a", { href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener noreferrer" }, "OpenStreetMap"));
    radar.appendChild(attrib);
    body.appendChild(radar);
    }
    view.appendChild(body);
    stage.appendChild(view);
    layoutRadar();
    setTimeout(layoutRadar, 0);
    setTimeout(layoutRadar, 320);
  }
  function renderForecast(body) {
    var c = state.wx.current;
    var units = state.wx.current_units || {};
    body.appendChild(el("p", { class: "meta" }, placeLabel(state.place)));
    body.appendChild(el("p", { class: "temp-xl" }, Math.round(Number(c.temperature_2m)) + "°"));
    var bits = sky(c.weather_code);
    if (c.wind_speed_10m != null) bits += " · wind " + Math.round(Number(c.wind_speed_10m)) + " " + (units.wind_speed_10m || "");
    body.appendChild(el("p", { class: "meta" }, bits));
    var hours = el("div", { class: "hours" });
    var start = hourIndex(state.wx.hourly);
    for (var i = start; i < start + 6 && state.wx.hourly && i < state.wx.hourly.time.length; i++) {
      var cell = el("div", { class: "hour" });
      cell.appendChild(el("div", null, String(state.wx.hourly.time[i]).slice(11, 16)));
      cell.appendChild(el("b", null, Math.round(Number(state.wx.hourly.temperature_2m[i])) + "°"));
      hours.appendChild(cell);
    }
    body.appendChild(hours);
    var daily = state.wx.daily;
    if (daily && daily.time) {
      for (var d = 0; d < daily.time.length; d++) {
        var row = el("div", { class: "day" });
        row.appendChild(el("span", null, dayName(daily.time[d]) + " · " + sky(daily.weather_code[d])));
        row.appendChild(el("span", null, Math.round(Number(daily.temperature_2m_max[d])) + "° / " + Math.round(Number(daily.temperature_2m_min[d])) + "°"));
        body.appendChild(row);
      }
    }
    body.appendChild(el("button", { class: "btn", type: "button", "data-action": "map", style: "margin-top:12px" }, "Show map"));
  }
  function renderMap(body) {
    body.appendChild(el("p", { class: "meta" }, placeLabel(state.place)));
    var grid = el("div", { class: "mapgrid" });
    var z = state.zoom;
    var n = Math.pow(2, z);
    var cx = Math.floor(lonToX(state.place.lon, z)) + state.ox;
    var cy = Math.floor(latToY(state.place.lat, z)) + state.oy;
    for (var row = 0; row < 2; row++) {
      for (var col = 0; col < 3; col++) {
        var x = cx - 1 + col;
        var y = cy - 1 + row;
        var img = document.createElement("img");
        img.alt = "";
        if (x >= 0 && y >= 0 && x < n && y < n) {
          img.src = "https://tile.openstreetmap.org/" + z + "/" + x + "/" + y + ".png";
          img.alt = "Map tile";
        }
        grid.appendChild(img);
      }
    }
    body.appendChild(grid);
    var controls = el("div", { class: "map-controls" });
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "pan-n" }, "N"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "pan-w" }, "W"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "pan-e" }, "E"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "pan-s" }, "S"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "zoom-out" }, "−"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "zoom-in" }, "+"));
    controls.appendChild(el("button", { class: "btn", type: "button", "data-action": "forecast" }, "Forecast"));
    body.appendChild(controls);
    var mapNote = el("p", { class: "attrib" });
    mapNote.appendChild(document.createTextNode("© "));
    mapNote.appendChild(el("a", { href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener noreferrer" }, "OpenStreetMap contributors"));
    mapNote.appendChild(document.createTextNode(" · "));
    mapNote.appendChild(el("a", { href: "https://www.openstreetmap.org/fixthemap", target: "_blank", rel: "noopener noreferrer" }, "Report a map issue"));
    body.appendChild(mapNote);
  }
  function placeLabel(p) {
    return p.name + (p.admin ? ", " + p.admin : "") + (p.country ? ", " + p.country : "");
  }
  function hourIndex(hourly) {
    if (!hourly || !hourly.time) return 0;
    var now = Date.now() - 30 * 60 * 1000;
    for (var i = 0; i < hourly.time.length; i++) {
      if (new Date(hourly.time[i]).getTime() >= now) return i;
    }
    return 0;
  }
  function dayName(iso) {
    var d = new Date(iso + "T12:00:00");
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString(undefined, { weekday: "short" });
  }
  function lonToX(lon, z) { return (lon + 180) / 360 * Math.pow(2, z); }
  function latToY(lat, z) {
    var s = Math.sin(lat * Math.PI / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * Math.pow(2, z);
  }
  function searchWeather(q) {
    q = String(q || "").replace(/^\s+|\s+$/g, "");
    state.wxQuery = q;
    if (!q) return;
    state.locToken++;
    state.locMode = "manual";
    state.wxBusy = true;
    state.wxError = "";
    state.places = [];
    state.wx = null;
    renderView();
    fetch("https://geocoding-api.open-meteo.com/v1/search?name=" + encodeURIComponent(q) + "&count=5&language=en&format=json")
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        var results = data && data.results ? data.results : [];
        state.wxBusy = false;
        if (!results.length) { state.wxError = "No matching place."; renderView(); return; }
        if (results.length === 1) { choosePlace(results[0]); return; }
        state.places = results;
        renderView();
      })
      .catch(function () {
        state.wxBusy = false;
        state.wxError = "Could not reach Open-Meteo.";
        renderView();
      });
  }
  function choosePlace(p) {
    state.locToken++;
    state.locMode = "manual";
    state.place = { name: p.name, admin: p.admin1 || "", country: p.country || "", lat: p.latitude, lon: p.longitude };
    state.places = [];
    state.zoomOverride = null;
    try { storeSet("nexus8.override", JSON.stringify(state.place)); } catch (e) {}
    loadForecast();
    loadAlerts();
    state.roadsTried = false;
    if (state.view === "roads") loadRoads();
  }
  function loadForecast() {
    var token = state.locToken;
    var p = state.place;
    if (!p) return;
    var unit = state.unit === "f" ? "fahrenheit" : "celsius";
    var wind = state.unit === "f" ? "mph" : "kmh";
    var url = "https://api.open-meteo.com/v1/forecast?latitude=" + encodeURIComponent(p.lat) + "&longitude=" + encodeURIComponent(p.lon) + "&current=temperature_2m,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset&timezone=auto&forecast_days=7&temperature_unit=" + unit + "&wind_speed_unit=" + wind;
    state.wxBusy = true;
    state.wxError = "";
    if (state.view === "weather") renderView();
    fetch(url)
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        if (token !== state.locToken) return;
        if (!data || !data.current) throw new Error("incomplete");
        state.wx = data;
        state.wxBusy = false;
        loadAlerts();
        if (state.view === "home") paintHomeWeather();
        else if (state.view === "weather") renderView();
      })
      .catch(function () {
        if (token !== state.locToken) return;
        state.wxBusy = false;
        state.wxError = "Could not reach Open-Meteo.";
        if (state.view === "home") paintHomeWeather();
        else if (state.view === "weather") renderView();
      });
  }
  function tabBtn(id, label) {
    return el("button", { class: state.wxTab === id ? "chip is-on" : "chip", type: "button", "data-action": "wx-tab", "data-tab": id }, label);
  }
  function appendAlert(parent) {
    if (!state.alerts.length) return;
    var top = state.alerts[0];
    var severe = top.severity === "Extreme" || top.severity === "Severe";
    var btn = el("button", { class: severe ? "alert alert-red" : "alert alert-orange", type: "button", "data-action": "alert" });
    var when = top.ends ? " until " + new Date(top.ends).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
    btn.appendChild(el("strong", null, top.event + when));
    if (state.alerts.length > 1) btn.appendChild(el("span", null, " · " + state.alerts.length + " alerts"));
    parent.appendChild(btn);
    if (!state.alertOpen) return;
    var detail = el("div", { class: "alert-detail" });
    for (var i = 0; i < state.alerts.length && i < 3; i++) {
      var a = state.alerts[i];
      detail.appendChild(el("p", null, a.event + (a.headline ? " — " + a.headline : "")));
      if (a.description) detail.appendChild(el("p", null, clip(a.description, 700)));
    }
    detail.appendChild(el("p", { class: "attrib" }, "Source: National Weather Service"));
    parent.appendChild(detail);
  }
  function loadAlerts() {
    var p = state.place;
    if (!p) return;
    var lat = Number(p.lat).toFixed(4);
    var lon = Number(p.lon).toFixed(4);
    fetch("https://api.weather.gov/alerts/active?point=" + lat + "," + lon, { headers: { Accept: "application/geo+json" } })
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        var features = data && data.features ? data.features : [];
        var rank = { Extreme: 4, Severe: 3, Moderate: 2, Minor: 1 };
        var next = [];
        for (var i = 0; i < features.length; i++) {
          var props = features[i].properties || {};
          if (!props.event) continue;
          next.push({
            event: String(props.event),
            headline: String(props.headline || ""),
            description: String(props.description || ""),
            severity: String(props.severity || ""),
            ends: props.ends || props.expires || ""
          });
        }
        next.sort(function (a, b) { return (rank[b.severity] || 0) - (rank[a.severity] || 0); });
        var changed = next.length !== state.alerts.length;
        if (!changed) {
          for (var j = 0; j < next.length; j++) if (next[j].event !== state.alerts[j].event) changed = true;
        }
        state.alerts = next;
        if (!next.length) state.alertOpen = false;
        if (changed && (state.view === "home" || state.view === "weather")) renderView();
      })
      .catch(function () {});
  }
  function renderHourly(parent) {
    var hourly = state.wx && state.wx.hourly;
    if (!hourly || !hourly.time) {
      parent.appendChild(el("p", { class: "meta" }, "Hourly forecast is still loading."));
      return;
    }
    var row = el("div", { class: "hours" });
    var start = hourIndex(hourly);
    for (var i = start; i < start + 12 && i < hourly.time.length; i++) {
      var cell = el("div", { class: "hour" });
      cell.appendChild(el("div", null, String(hourly.time[i]).slice(11, 16)));
      cell.appendChild(el("b", null, Math.round(Number(hourly.temperature_2m[i])) + "°"));
      if (hourly.precipitation_probability) cell.appendChild(el("div", null, Math.round(Number(hourly.precipitation_probability[i])) + "% rain"));
      if (hourly.weather_code) cell.appendChild(el("div", null, sky(hourly.weather_code[i])));
      row.appendChild(cell);
    }
    parent.appendChild(row);
  }
  function renderDaily(parent) {
    var daily = state.wx && state.wx.daily;
    if (!daily || !daily.time) {
      parent.appendChild(el("p", { class: "meta" }, "The 7-day forecast is still loading."));
      return;
    }
    var n = Math.min(7, daily.time.length);
    for (var d = 0; d < n; d++) {
      var row = el("div", { class: "day" });
      row.appendChild(el("span", null, dayName(daily.time[d]) + " · " + sky(daily.weather_code[d])));
      row.appendChild(el("span", null, Math.round(Number(daily.temperature_2m_max[d])) + "° / " + Math.round(Number(daily.temperature_2m_min[d])) + "°"));
      parent.appendChild(row);
    }
  }
  function milesBetween(aLat, aLon, bLat, bLon) {
    var p = Math.PI / 180;
    var dLat = (bLat - aLat) * p;
    var dLon = (bLon - aLon) * p;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(aLat * p) * Math.cos(bLat * p) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 3958.8 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function miDriveUrl() {
    var p = state.place || { lat: 44.7342, lon: -85.1759 };
    return "https://mdotjboss.state.mi.us/MiDrive/map?cameras=true&incidents=true&construction=true&lat=" +
      encodeURIComponent(p.lat) + "&lon=" + encodeURIComponent(p.lon) + "&zoom=10";
  }
  function loadRoads() {
    var p = state.place || { lat: 44.7342, lon: -85.1759, name: "Kalkaska" };
    state.roadsTried = true;
    Promise.all([
      fetch("data/mdot-cameras.json").then(function (r) { if (!r.ok) throw new Error("cameras"); return r.json(); }),
      fetch("data/mdot-incidents.json").then(function (r) { if (!r.ok) throw new Error("incidents"); return r.json(); })
    ]).then(function (files) {
      var camFile = files[0] || {};
      var eventFile = files[1] || {};
      state.roadsAsOf = camFile.fetchedAt || eventFile.fetchedAt || "";
      var cams = [];
      var rows = camFile.cameras || [];
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!row || typeof row.lat !== "number" || typeof row.image !== "string") continue;
        cams.push({ id: row.id, name: row.name || "Camera", dist: milesBetween(p.lat, p.lon, row.lat, row.lon), link: row.image });
      }
      cams.sort(function (a, b) { return a.dist - b.dist; });
      var events = [];
      var evRows = eventFile.events || [];
      for (var j = 0; j < evRows.length; j++) {
        var ev = evRows[j];
        if (!ev || typeof ev.lat !== "number") continue;
        var dist = milesBetween(p.lat, p.lon, ev.lat, ev.lon);
        if (dist <= 50) events.push({ name: ev.name || ev.kind, dist: dist, kind: ev.kind || "incident" });
      }
      events.sort(function (a, b) { return a.dist - b.dist; });
      state.roadsCameras = cams.slice(0, 6);
      state.roadsEvents = events.slice(0, 12);
      state.roadsNote = state.roadsCameras.length ? "" : "The road list is here, but it has no camera image links.";
      if (state.view === "roads") renderView();
      else paintHomeCam();
    }).catch(function () {
      state.roadsCameras = [];
      state.roadsEvents = [];
      state.roadsAsOf = "";
      state.roadsNote = "The saved MDOT list is not on this site yet. Open Mi Drive for the live map. Camera snapshots are not shown.";
      if (state.view === "roads") renderView();
    });
  }
  function renderRoads() {
    if (!state.roadsTried) {
      state.roadsNote = "Checking MDOT Mi Drive…";
      loadRoads();
    }
    var p = state.place || { name: "Kalkaska", admin: "Michigan", lat: 44.7342, lon: -85.1759 };
    var view = el("section", { class: "view" });
    view.appendChild(viewHead("Roads"));
    var body = el("div", { class: "view-body" });
    body.appendChild(el("p", { class: "lede" }, placeLabel(p) + " · MDOT Mi Drive"));
    var open = el("a", { class: "btn roads-open", href: miDriveUrl(), target: "_blank", rel: "noopener noreferrer" }, "Open Mi Drive map here");
    body.appendChild(open);
    if (state.roadsAsOf) body.appendChild(el("p", { class: "roads-asof", id: "roads-asof" }, "Data as of " + new Date(state.roadsAsOf).toLocaleString()));
    if (state.roadsNote) body.appendChild(el("p", { class: "roads-note", id: "roads-note" }, state.roadsNote));
    if (state.roadsEvents.length) {
      body.appendChild(el("h2", { class: "roads-h" }, "Within 50 miles"));
      for (var i = 0; i < state.roadsEvents.length; i++) {
        var ev = state.roadsEvents[i];
        var row = el("div", { class: "day" });
        row.appendChild(el("span", null, ev.name));
        row.appendChild(el("span", null, ev.dist.toFixed(1) + " mi"));
        body.appendChild(row);
      }
    }
    if (state.roadsCameras.length) {
      body.appendChild(el("h2", { class: "roads-h" }, "Nearest cameras"));
      var grid = el("div", { class: "cam-grid" });
      for (var c = 0; c < state.roadsCameras.length; c++) {
        var cam = state.roadsCameras[c];
        var card = el("button", { class: "cam", type: "button", "data-action": "road-cam", "data-id": String(cam.id) });
        var img = document.createElement("img");
        img.alt = cam.name;
        img.setAttribute("data-src", cam.link);
        img.src = cam.link + (cam.link.indexOf("?") >= 0 ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000);
        card.appendChild(img);
        card.appendChild(el("strong", null, cam.name));
        card.appendChild(el("span", null, cam.dist.toFixed(1) + " mi"));
        grid.appendChild(card);
      }
      body.appendChild(grid);
    }
    if (state.roadOpen) {
      var big = el("div", { class: "cam-open" });
      var bigImg = document.createElement("img");
      bigImg.alt = state.roadOpen.name;
      bigImg.setAttribute("data-src", state.roadOpen.link);
      bigImg.src = state.roadOpen.link + (state.roadOpen.link.indexOf("?") >= 0 ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000);
      big.appendChild(bigImg);
      big.appendChild(el("p", null, state.roadOpen.name + " · " + state.roadOpen.dist.toFixed(1) + " mi"));
      body.appendChild(big);
    }
    view.appendChild(body);
    stage.appendChild(view);
  }
  function plainText(value) {
    return String(value || "").replace(/&nbsp;|&#160;/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
  function money(value) {
    var n = Number(value);
    if (!isFinite(n)) return "—";
    if (Math.abs(n) >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
    return n.toFixed(2);
  }
  function ageLabel(item) {
    if (!item || !item.dated) return "snapshot";
    var t = Date.parse(item.published);
    if (!isFinite(t)) return "snapshot";
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 2) return "just now";
    if (mins < 60) return mins + "m";
    var hours = Math.round(mins / 60);
    if (hours < 36) return hours + "h";
    return Math.round(hours / 24) + "d";
  }
  function normTitle(value) {
    return plainText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }
  function storyTokens(title) {
    var stop = { the: 1, a: 1, an: 1, of: 1, to: 1, and: 1, in: 1, on: 1, for: 1, at: 1, is: 1, as: 1, by: 1, with: 1, from: 1, after: 1, over: 1, into: 1, that: 1, this: 1, its: 1, his: 1, her: 1, says: 1, said: 1, will: 1, have: 1, been: 1, are: 1, was: 1, were: 1, has: 1, had: 1, not: 1, but: 1, who: 1, their: 1, about: 1, more: 1, than: 1, they: 1, them: 1, news: 1, via: 1 };
    var parts = normTitle(title).split(" ");
    var out = [];
    for (var i = 0; i < parts.length; i++) if (parts[i].length > 3 && !stop[parts[i]]) out.push(parts[i]);
    return out;
  }
  function sameStory(a, b) {
    if (a.length < 2 || b.length < 2) return false;
    var set = {};
    var hit = 0;
    for (var i = 0; i < b.length; i++) set[b[i]] = 1;
    for (var j = 0; j < a.length; j++) if (set[a[j]]) hit++;
    var smaller = a.length < b.length ? a.length : b.length;
    return hit >= 2 && hit / smaller >= 0.6;
  }
  function dedupeFeed(list) {
    var out = [];
    var seen = [];
    var tokens = [];
    for (var i = 0; i < list.length; i++) {
      var key = normTitle(list[i] && list[i].title);
      var words = storyTokens(list[i] && list[i].title);
      if (key.length < 8) continue;
      var dup = false;
      for (var j = 0; j < seen.length; j++) {
        if (seen[j] === key || (key.length > 28 && (seen[j].indexOf(key) >= 0 || key.indexOf(seen[j]) >= 0)) || sameStory(words, tokens[j])) { dup = true; break; }
      }
      if (dup) continue;
      seen.push(key);
      tokens.push(words);
      out.push(list[i]);
    }
    return out;
  }
  function matchesFilter(item, filter) {
    if (!filter || filter === "all") return true;
    if (filter === "world") return item.section === "world" || item.section === "national";
    if (filter === "local") return item.section === "local";
    if (filter === "tech") return item.section === "tech";
    if (filter === "social") return item.section === "social" || item.section === "trends";
    return true;
  }
  function visibleFeed() {
    var items = state.feedItems || [];
    if (!state.briefFilter || state.briefFilter === "all") return items;
    var out = [];
    for (var i = 0; i < items.length; i++) if (matchesFilter(items[i], state.briefFilter)) out.push(items[i]);
    return out;
  }
  function briefStatusText() {
    var labels = { all: "All sections", world: "World and national", local: "Michigan", tech: "Tech", social: "Social and trends" };
    var label = labels[state.briefFilter] || "All sections";
    if (state.feedBusy) return "Refreshing " + label.toLowerCase() + "…";
    var age = state.feedAt ? ageLabel({ dated: true, published: new Date(state.feedAt).toISOString() }) : "";
    return label + (age ? " · news snapshot " + age : "") + ". Play reads this list. Quotes and Bluesky can refresh live.";
  }
  function rebuildFeed() {
    var pack = state.feedPack || { items: [], notes: [] };
    var items = [];
    var cached = pack.items || [];
    for (var i = 0; i < cached.length; i++) {
      if (cached[i] && state.liveGroups[cached[i].group]) continue;
      items.push(cached[i]);
    }
    for (var group in state.liveGroups) {
      if (Object.prototype.hasOwnProperty.call(state.liveGroups, group) && state.liveGroups[group]) {
        items = items.concat(state.liveGroups[group]);
      }
    }
    items = dedupeFeed(items);
    var sectionRank = { world: 0, national: 1, local: 2, tech: 3, social: 4, trends: 5 };
    items.sort(function (a, b) {
      var rankA = sectionRank[a.section] == null ? 6 : sectionRank[a.section];
      var rankB = sectionRank[b.section] == null ? 6 : sectionRank[b.section];
      if (rankA !== rankB) return rankA - rankB;
      return (Date.parse(b.published) || 0) - (Date.parse(a.published) || 0);
    });
    state.feedItems = items;
    var notes = [];
    var cachedNotes = pack.notes || [];
    for (var n = 0; n < cachedNotes.length; n++) {
      if (cachedNotes[n] && state.liveNotes[cachedNotes[n].source]) continue;
      notes.push(cachedNotes[n]);
    }
    for (var name in state.liveNotes) {
      if (Object.prototype.hasOwnProperty.call(state.liveNotes, name)) notes.unshift(state.liveNotes[name]);
    }
    state.feedNotes = notes;
  }
  function publishFeed() {
    rebuildFeed();
    if (state.view === "home") paintHomeNews();
    else if (state.view === "briefing" && state.speech === "idle") renderView();
  }
  function homePicks(items) {
    var picks = [];
    var used = {};
    function take(section) {
      for (var i = 0; i < items.length; i++) {
        if (used[i]) continue;
        if (section && items[i].section !== section) continue;
        used[i] = 1;
        picks.push(items[i]);
        return;
      }
    }
    take("world");
    take("local");
    take("national");
    if (picks.length < 3) take("tech");
    if (picks.length < 3) take("social");
    if (picks.length < 3) take("trends");
    if (picks.length < 3) take("");
    return picks.slice(0, 3);
  }
  function diverseList(items, limit) {
    var out = [];
    var seen = {};
    var extra = [];
    for (var i = 0; i < items.length; i++) {
      var source = items[i].source || "";
      if (seen[source]) { extra.push(items[i]); continue; }
      seen[source] = 1;
      out.push(items[i]);
      if (out.length >= limit) return out;
    }
    for (var j = 0; j < extra.length && out.length < limit; j++) out.push(extra[j]);
    return out;
  }
  function topHeadlines(count) {
    var items = visibleFeed();
    var out = [];
    var seen = {};
    for (var i = 0; i < items.length && out.length < count; i++) {
      if (seen[items[i].source]) continue;
      seen[items[i].source] = 1;
      out.push(items[i]);
    }
    for (var j = 0; j < items.length && out.length < count; j++) {
      if (out.indexOf(items[j]) === -1) out.push(items[j]);
    }
    return out;
  }
  function orderedQuotes() {
    var map = {};
    function take(block, kind) {
      if (!block || !block.items) return;
      for (var i = 0; i < block.items.length; i++) {
        var row = block.items[i];
        if (!row || !row.symbol) continue;
        map[row.symbol] = {
          symbol: row.symbol,
          price: row.price,
          changePct: row.changePct,
          kind: kind,
          live: !!block.live,
          asOf: block.asOf || "",
          source: block.source || ""
        };
      }
    }
    take(state.quoteBook.stocks, "session");
    take(state.quoteBook.crypto, "24h");
    var order = ["SPY", "DIA", "QQQ", "BTC", "ETH", "TSLA"];
    var out = [];
    for (var i = 0; i < order.length; i++) if (map[order[i]]) out.push(map[order[i]]);
    return out;
  }
  function tickerNote() {
    var bits = [];
    var stocks = state.quoteBook.stocks;
    var crypto = state.quoteBook.crypto;
    if (stocks) bits.push((stocks.live ? "Live" : "Cached") + " delayed " + (stocks.source || "stocks") + (stocks.asOf ? " · " + stocks.asOf : ""));
    else bits.push("Stocks unavailable");
    if (crypto) bits.push((crypto.live ? "Live" : "Cached") + " " + (crypto.source || "crypto") + " 24h");
    else bits.push("Crypto unavailable");
    return bits.join(" · ");
  }
  function tickerBadge() {
    var stocks = state.quoteBook.stocks;
    var when = stocks && stocks.asOf ? String(stocks.asOf) : "";
    var match = when.match(/(\d{1,2}\/\d{1,2})/);
    return "Delayed" + (match ? " " + match[1] : "");
  }
  function quoteNode(q) {
    var pct = Number(q.changePct);
    var cls = "quote";
    if (pct > 0.05) cls += " up";
    else if (pct < -0.05) cls += " down";
    var sign = pct > 0 ? "+" : "";
    var digits = Math.abs(Number(q.price)) >= 1000 ? 0 : 2;
    var price = Number(q.price).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    var node = el("span", { class: cls }, q.symbol + " " + price + " " + sign + pct.toFixed(1) + "%");
    node.setAttribute("title", q.kind === "24h" ? "CoinGecko change over the last 24 hours" : "Delayed session change");
    return node;
  }
  function paintTicker() {
    var box = document.getElementById("ticker");
    if (!box) return;
    var quotes = orderedQuotes();
    var note = tickerNote();
    var sig = note + "|" + quotes.map(function (q) { return q.symbol + ":" + q.price + ":" + q.changePct + ":" + q.live; }).join(",");
    if (box.getAttribute("data-sig") === sig) return;
    box.setAttribute("data-sig", sig);
    box.setAttribute("aria-label", note + (quotes.length ? ". " + quotes.map(function (q) { return q.symbol + " " + Number(q.changePct).toFixed(1) + " percent"; }).join(", ") : ""));
    clear(box);
    var bar = el("div", { class: "ticker-bar" });
    bar.appendChild(el("span", { class: "quote-meta", title: note }, quotes.length ? tickerBadge() : "Quotes"));
    var row = el("div", { class: "ticker-row" });
    if (!quotes.length) row.appendChild(el("span", { class: "quote-meta" }, "Not loaded"));
    for (var i = 0; i < quotes.length; i++) row.appendChild(quoteNode(quotes[i]));
    bar.appendChild(row);
    box.appendChild(bar);
  }
  function quoteNumber(value) {
    var n = Number(String(value == null ? "" : value).replace(/[^0-9.+-]/g, ""));
    return isFinite(n) ? n : null;
  }
  function loadQuotes() {
    fetch("data/quotes.json?t=" + Math.floor(Date.now() / 600000))
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        if (data && data.stocks && !state.quoteBook.stocks) state.quoteBook.stocks = data.stocks;
        if (data && data.crypto && !state.quoteBook.crypto) state.quoteBook.crypto = data.crypto;
        paintTicker();
      })
      .catch(function () { paintTicker(); });
    fetch("https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=SPY%7CDIA%7CQQQ%7CTSLA&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1")
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        var rows = data && data.FormattedQuoteResult && data.FormattedQuoteResult.FormattedQuote;
        if (!rows || !rows.length) throw new Error("empty");
        var items = [];
        var asOf = "";
        for (var i = 0; i < rows.length; i++) {
          var price = quoteNumber(rows[i].last);
          var changePct = quoteNumber(rows[i].change_pct);
          if (!asOf && rows[i].last_timedate) asOf = String(rows[i].last_timedate);
          if (!rows[i].symbol || price == null || changePct == null) continue;
          items.push({ symbol: rows[i].symbol, price: price, changePct: changePct });
        }
        if (items.length < 4) throw new Error("short");
        state.quoteBook.stocks = { source: "CNBC public quote", delayed: true, asOf: asOf, items: items, live: true };
        state.liveNotes.Stocks = { source: "Stocks", status: "live", detail: "CNBC public quote, delayed" + (asOf ? ", as of " + asOf : "") + ". Stooq is blocked by a bot check." };
        rebuildFeed();
        paintTicker();
      })
      .catch(function () {});
    fetch("https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd&include_24hr_change=true")
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        var items = [
          { symbol: "BTC", price: quoteNumber(data.bitcoin && data.bitcoin.usd), changePct: quoteNumber(data.bitcoin && data.bitcoin.usd_24h_change) },
          { symbol: "ETH", price: quoteNumber(data.ethereum && data.ethereum.usd), changePct: quoteNumber(data.ethereum && data.ethereum.usd_24h_change) }
        ].filter(function (row) { return row.price != null && row.changePct != null; });
        if (items.length < 2) throw new Error("short");
        state.quoteBook.crypto = { source: "CoinGecko", delayed: false, window: "24h", items: items, live: true };
        state.liveNotes.Crypto = { source: "Crypto", status: "live", detail: "CoinGecko public price. The percent is the last 24 hours, not a stock-session change." };
        paintTicker();
      })
      .catch(function () {});
  }
  function loadLiveSocial() {
    var feed = encodeURIComponent("at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot");
    fetch("https://public.api.bsky.app/xrpc/app.bsky.feed.getFeed?limit=6&feed=" + feed)
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        var rows = [];
        var list = data && data.feed ? data.feed : [];
        for (var i = 0; i < list.length; i++) {
          var post = list[i] && list[i].post;
          var record = post && post.record;
          if (!post || !record || !record.text) continue;
          var author = post.author || {};
          var id = String(post.uri || "").split("/").pop();
          rows.push({
            id: "bsky-live-" + id,
            source: "Bluesky What's Hot",
            short: "Bluesky",
            section: "social",
            group: "bluesky",
            title: clip(plainText(record.text), 240),
            summary: (author.displayName || author.handle || "Bluesky") + (author.handle ? " @" + author.handle : ""),
            link: author.handle && id ? "https://bsky.app/profile/" + author.handle + "/post/" + id : "https://bsky.app",
            published: record.createdAt || "",
            dated: !!record.createdAt,
            live: true
          });
        }
        if (!rows.length) throw new Error("empty");
        state.liveGroups.bluesky = rows;
        state.liveNotes.Bluesky = { source: "Bluesky", status: "live", detail: "What's Hot from the public Bluesky API. No login." };
        publishFeed();
      })
      .catch(function () {});
    ["news", "michigan", "technology"].forEach(function (sub) {
      var before = Math.floor(Date.now() / 1000) - 6 * 3600;
      var after = before - 24 * 3600;
      var short = sub === "michigan" ? "r/mich" : sub === "technology" ? "r/tech" : "r/news";
      fetch("https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=" + sub + "&limit=80&sort=desc&after=" + after + "&before=" + before)
        .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
        .then(function (data) {
          var rows = (data && data.data ? data.data : []).filter(function (row) {
            return row && row.title && row.selftext !== "[removed]";
          }).sort(function (a, b) { return (b.score || 0) - (a.score || 0); }).slice(0, 4).map(function (row) {
            var published = row.created_utc ? new Date(row.created_utc * 1000).toISOString() : "";
            return {
              id: "reddit-live-" + sub + "-" + row.id,
              source: "r/" + sub + " via Arctic Shift",
              short: short,
              section: "social",
              group: "reddit-" + sub,
              title: clip(plainText(row.title), 240),
              summary: clip(plainText(row.selftext || ""), 500),
              link: row.permalink ? "https://www.reddit.com" + row.permalink : safeUrl(row.url || ""),
              published: published,
              dated: !!published,
              live: true
            };
          });
          if (!rows.length) throw new Error("empty");
          state.liveGroups["reddit-" + sub] = rows;
          state.liveNotes["r/" + sub] = { source: "r/" + sub, status: "live", detail: "Reddit's own JSON is blocked. These are higher-score posts Arctic Shift archived from the previous day, not Reddit's official Top list." };
          publishFeed();
        })
        .catch(function () {});
    });
  }
  function loadBriefing(force) {
    state.feedBusy = true;
    if (state.view === "briefing" && state.speech === "idle") {
      var status = document.getElementById("brief-status");
      if (status) status.textContent = briefStatusText();
    }
    fetch("data/briefing.json?t=" + (force ? Date.now() : Math.floor(Date.now() / 600000)))
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        state.feedPack = data && data.items ? data : { items: [], notes: [] };
        state.feedAt = Date.parse(data && data.fetchedAt) || Date.now();
        state.feedBusy = false;
        state.feedError = "";
        publishFeed();
        loadLiveSocial();
      })
      .catch(function () {
        state.feedBusy = false;
        if (!state.feedPack) state.feedError = "The saved briefing did not load.";
        publishFeed();
        loadLiveSocial();
      });
  }
  function speakSymbol(symbol) {
    if (symbol === "TSLA") return "Tesla";
    if (symbol === "BTC") return "Bitcoin";
    if (symbol === "ETH") return "Ethereum";
    if (symbol === "QQQ") return "Q Q Q";
    if (symbol === "DIA") return "D I A";
    if (symbol === "SPY") return "S P Y";
    return symbol;
  }
  function speakChange(pct) {
    var n = Math.abs(Number(pct) || 0).toFixed(1);
    if (pct > 0.05) return "up " + n + " percent";
    if (pct < -0.05) return "down " + n + " percent";
    return "flat";
  }
  function briefingSpeech() {
    var parts = ["Briefing."];
    var quotes = orderedQuotes();
    if (!quotes.length) parts.push("Quotes are not loaded.");
    else {
      parts.push("Quotes.");
      for (var i = 0; i < quotes.length; i++) {
        var q = quotes[i];
        parts.push(speakSymbol(q.symbol) + " " + speakChange(q.changePct) + (q.kind === "24h" ? " over 24 hours" : "") + ".");
      }
    }
    if (state.place && state.wx && state.wx.current) {
      parts.push("Weather. " + placeLabel(state.place) + ", " + Math.round(Number(state.wx.current.temperature_2m)) + " degrees, " + sky(state.wx.current.weather_code) + ".");
    } else parts.push("Weather is not loaded.");
    var headlines = topHeadlines(5);
    var scope = state.briefFilter && state.briefFilter !== "all" ? briefStatusText().split(" · ")[0] : "Headlines";
    parts.push(headlines.length ? scope + "." : "No headlines are loaded.");
    for (var h = 0; h < headlines.length; h++) {
      var spoken = "From " + headlines[h].source + ". " + clip(plainText(headlines[h].title), 160);
      var summary = plainText(headlines[h].summary);
      if (summary && normTitle(summary).indexOf(normTitle(headlines[h].title)) !== 0 && summary.length > 24) spoken += " " + clip(summary, 140);
      parts.push(spoken + ".");
    }
    return parts.join(" ");
  }
  function paintSpeech() {
    var play = document.getElementById("brief-play");
    var pause = document.getElementById("brief-pause");
    if (play) play.textContent = state.speech === "playing" ? "Playing" : "Play briefing";
    if (pause) pause.textContent = state.speech === "paused" ? "Resume" : "Pause";
  }
  function playBriefing() {
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== "function") {
      state.speech = "missing";
      renderView();
      return;
    }
    window.speechSynthesis.cancel();
    var utter = new window.SpeechSynthesisUtterance(briefingSpeech());
    utter.lang = "en-US";
    utter.rate = 1;
    utter.onend = function () { state.speech = "idle"; paintSpeech(); };
    utter.onerror = function () { state.speech = "idle"; paintSpeech(); };
    state.speech = "playing";
    window.speechSynthesis.speak(utter);
    paintSpeech();
  }
  function pauseBriefing() {
    if (!window.speechSynthesis) return;
    if (state.speech === "playing") {
      window.speechSynthesis.pause();
      state.speech = "paused";
    } else if (state.speech === "paused") {
      window.speechSynthesis.resume();
      state.speech = "playing";
    }
    paintSpeech();
  }
  function stopBriefing() {
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    state.speech = "idle";
    paintSpeech();
  }
  function findBrief(id) {
    var items = state.feedItems || [];
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }
  function drawQr(canvas, text) {
    if (!canvas || !text || typeof qrcode !== "function") return;
    var qr = qrcode(0, "M");
    qr.addData(text, "Byte");
    qr.make();
    var count = qr.getModuleCount();
    var scale = Math.max(3, Math.min(6, Math.floor(168 / count)));
    canvas.width = count * scale;
    canvas.height = count * scale;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111111";
    for (var y = 0; y < count; y++) {
      for (var x = 0; x < count; x++) {
        if (qr.isDark(y, x)) ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    }
  }
  function renderBriefing() {
    var view = el("section", { class: "view" });
    view.appendChild(viewHead("Briefing"));
    var body = el("div", { class: "view-body" });
    body.appendChild(el("div", { class: "ticker", id: "ticker", "aria-label": "Market ticker" }));
    var controls = el("div", { class: "brief-controls" });
    if (state.speech === "missing") {
      controls.appendChild(el("p", { class: "meta" }, "This browser has no speechSynthesis, so the briefing cannot be read aloud."));
    } else {
      controls.appendChild(el("button", { class: "btn primary", id: "brief-play", type: "button", "data-action": "brief-play" }, state.speech === "playing" ? "Playing" : "Play briefing"));
      controls.appendChild(el("button", { class: "btn", id: "brief-pause", type: "button", "data-action": "brief-pause" }, state.speech === "paused" ? "Resume" : "Pause"));
      controls.appendChild(el("button", { class: "btn", id: "brief-stop", type: "button", "data-action": "brief-stop" }, "Stop"));
    }
    body.appendChild(controls);
    var filters = el("div", { class: "chips brief-filters", role: "tablist", "aria-label": "Briefing sections" });
    var choices = [
      { id: "all", label: "All" },
      { id: "world", label: "World" },
      { id: "local", label: "Michigan" },
      { id: "tech", label: "Tech" },
      { id: "social", label: "Social" }
    ];
    for (var c = 0; c < choices.length; c++) {
      filters.appendChild(el("button", {
        class: state.briefFilter === choices[c].id ? "chip is-on" : "chip",
        type: "button",
        "data-action": "brief-filter",
        "data-filter": choices[c].id
      }, choices[c].label));
    }
    filters.appendChild(el("button", { class: "chip", type: "button", "data-action": "brief-refresh" }, state.feedBusy ? "Refreshing" : "Refresh"));
    body.appendChild(filters);
    body.appendChild(el("p", { class: "brief-status", id: "brief-status" }, briefStatusText()));
    var open = state.briefId ? findBrief(state.briefId) : null;
    if (open) {
      body.appendChild(el("button", { class: "btn", type: "button", "data-action": "brief-close" }, "Back to briefing"));
      var card = el("article", { class: "story feed-detail" });
      var meta = el("p", { class: "feed-meta" });
      meta.appendChild(el("span", null, open.source));
      meta.appendChild(el("span", null, ageLabel(open) + (open.live ? " · live" : " · cached")));
      card.appendChild(meta);
      card.appendChild(el("h2", null, plainText(open.title)));
      card.appendChild(el("p", null, plainText(open.summary) || "This source did not include a summary."));
      var href = safeUrl(open.link);
      if (href) {
        card.appendChild(el("a", { class: "roads-open", href: href, target: "_blank", rel: "noopener noreferrer" }, "Open story"));
        var qrWrap = el("div", { class: "brief-qr" });
        var canvas = el("canvas", { id: "brief-qr", role: "img", "aria-label": "QR code for this story" });
        qrWrap.appendChild(canvas);
        qrWrap.appendChild(el("p", { class: "attrib" }, "Scan to open the same link."));
        card.appendChild(qrWrap);
        body.appendChild(card);
        stage.appendChild(view);
        view.appendChild(body);
        drawQr(canvas, href);
      } else {
        card.appendChild(el("p", { class: "meta" }, "This item has no link."));
        body.appendChild(card);
        view.appendChild(body);
        stage.appendChild(view);
      }
    } else {
      if (state.feedBusy && !state.feedItems.length) body.appendChild(el("p", { class: "meta" }, "Loading the briefing…"));
      if (state.feedError) {
        body.appendChild(el("p", { class: "error" }, state.feedError));
        body.appendChild(el("button", { class: "btn", type: "button", "data-action": "brief-retry" }, "Try again"));
      }
      var list = diverseList(visibleFeed(), 24);
      if (!list.length) body.appendChild(el("p", { class: "meta" }, "Nothing in this section yet."));
      for (var i = 0; i < list.length; i++) {
        var item = list[i];
        var button = el("button", { class: "story feed-card", type: "button", "data-action": "brief-open", "data-id": item.id });
        var line = el("span", { class: "feed-meta" });
        line.appendChild(el("span", null, item.source));
        line.appendChild(el("span", null, ageLabel(item) + (item.live ? " · live" : " · cached")));
        button.appendChild(line);
        button.appendChild(el("strong", null, clip(plainText(item.title), 180)));
        var summary = plainText(item.summary);
        var titleKey = normTitle(item.title);
        if (summary && normTitle(summary).indexOf(titleKey) !== 0 && summary.length > 24) {
          button.appendChild(el("span", { class: "feed-snip" }, clip(summary, 120)));
        }
        body.appendChild(button);
      }
      var notes = el("details", { class: "source-notes" });
      notes.appendChild(el("summary", null, "What actually loaded"));
      var report = state.feedNotes || [];
      if (!report.length) notes.appendChild(el("p", null, "The source report has not arrived yet."));
      for (var r = 0; r < report.length; r++) {
        notes.appendChild(el("p", null, report[r].source + " — " + report[r].status + ". " + report[r].detail));
      }
      body.appendChild(notes);
      view.appendChild(body);
      stage.appendChild(view);
    }
    paintTicker();
  }
  function safeUrl(url) {
    if (typeof url !== "string") return "";
    if (url.indexOf("https://") === 0 || url.indexOf("http://") === 0) return url;
    return "";
  }
  function renderNotes() {
    var view = el("section", { class: "view" });
    view.appendChild(viewHead("Notes"));
    var body = el("div", { class: "view-body" });
    body.appendChild(el("p", { class: "lede" }, "Saved in this browser only. They do not sync."));
    if (!state.noteId) renderVoiceCard(body);
    if (state.noteId) renderEditor(body);
    else renderNoteList(body);
    view.appendChild(body);
    stage.appendChild(view);
  }
  function renderVoiceCard(body) {
    var card = el("section", { class: "voice-card", id: "voice-card" });
    card.appendChild(el("h2", null, "Test voice"));
    card.appendChild(el("p", null, "Checks this browser only. Nothing is saved."));
    var actions = el("div", { class: "row-actions" });
    actions.appendChild(el("button", { class: "btn", type: "button", "data-action": "voice-speak" }, "Speak test"));
    actions.appendChild(el("button", { class: "btn", type: "button", "data-action": "voice-mic" }, "Check microphone"));
    card.appendChild(actions);
    card.appendChild(el("p", { id: "voice-result" }, state.voiceResult || "Speech test not run."));
    card.appendChild(el("p", { id: "mic-result" }, state.micResult || "Microphone test not run."));
    body.appendChild(card);
  }
  function testSpeak() {
    var synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== "function") {
      state.voiceResult = "Speech synthesis is not supported in this browser.";
      if (state.view === "notes") renderView();
      return;
    }
    state.voiceResult = "Speech synthesis is supported. Speaking now.";
    if (state.view === "notes") renderView();
    var utter = new SpeechSynthesisUtterance("NEXUS voice test");
    utter.onend = function () {
      state.voiceResult = "Speech synthesis is supported and finished speaking.";
      if (state.view === "notes") renderView();
    };
    utter.onerror = function () {
      state.voiceResult = "Speech synthesis is present, but speaking failed.";
      if (state.view === "notes") renderView();
    };
    synth.cancel();
    synth.speak(utter);
  }
  function testMic() {
    var Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    var recog = Rec ? "Speech recognition is present." : "Speech recognition is not in this browser.";
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      state.micResult = recog + " Microphone access is not available.";
      if (state.view === "notes") renderView();
      return;
    }
    state.micResult = recog + " Asking for the microphone…";
    if (state.view === "notes") renderView();
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      var tracks = stream.getTracks();
      for (var i = 0; i < tracks.length; i++) tracks[i].stop();
      state.micResult = recog + " Microphone is available. Nothing was recorded.";
      if (state.view === "notes") renderView();
    }).catch(function () {
      state.micResult = recog + " Microphone permission was denied or is unavailable. Nothing was recorded.";
      if (state.view === "notes") renderView();
    });
  }
  function renderNoteList(body) {
    body.appendChild(el("button", { class: "btn", type: "button", "data-action": "note-new" }, "New note"));
    var list = readNotes().sort(function (a, b) { return (b.updated || 0) - (a.updated || 0); });
    if (!list.length) body.appendChild(el("p", { class: "empty" }, "No notes yet."));
    for (var i = 0; i < list.length; i++) {
      var n = list[i];
      var b = el("button", { class: "note", type: "button", "data-action": "note-open", "data-id": n.id });
      b.appendChild(el("strong", null, n.title || "Untitled"));
      b.appendChild(el("span", { style: "display:block;color:#a1a1a6;font-size:14px" }, clip(n.body, 80)));
      body.appendChild(b);
    }
  }
  function renderEditor(body) {
    var current = { id: "", title: "", body: "" };
    if (state.noteId !== "new") {
      var list = readNotes();
      for (var i = 0; i < list.length; i++) if (list[i].id === state.noteId) current = list[i];
    }
    var title = el("input", { class: "field", id: "note-title", maxlength: "80", placeholder: "Title", "aria-label": "Title" });
    title.value = current.title || "";
    var area = el("textarea", { id: "note-body", maxlength: "4000", placeholder: "Note", "aria-label": "Note" });
    area.value = current.body || "";
    body.appendChild(title);
    body.appendChild(area);
    if (state.noteError) body.appendChild(el("p", { class: "error" }, state.noteError));
    var actions = el("div", { class: "row-actions", style: "margin-top:12px" });
    actions.appendChild(el("button", { class: "btn", type: "button", "data-action": "note-save" }, "Save"));
    if (state.noteId !== "new") actions.appendChild(el("button", { class: "btn", type: "button", "data-action": "note-delete" }, "Delete"));
    actions.appendChild(el("button", { class: "btn", type: "button", "data-action": "note-back" }, "Back"));
    body.appendChild(actions);
  }
  function saveNote() {
    var title = document.getElementById("note-title");
    var area = document.getElementById("note-body");
    var t = title ? title.value.replace(/^\s+|\s+$/g, "") : "";
    var b = area ? area.value.replace(/^\s+|\s+$/g, "") : "";
    if (!t && !b) { state.noteId = null; renderView(); return; }
    try {
      var list = readNotes();
      var id = state.noteId === "new" ? "n" + Date.now().toString(36) : state.noteId;
      var next = { id: id, title: t || "Untitled", body: b, updated: Date.now() };
      var found = false;
      for (var i = 0; i < list.length; i++) if (list[i].id === id) { list[i] = next; found = true; }
      if (!found) list.push(next);
      writeNotes(list);
      state.noteId = null;
      state.noteError = "";
      renderView();
    } catch (e) {
      state.noteError = "This browser blocked local storage.";
      renderView();
    }
  }
  function deleteNote() {
    try {
      var list = readNotes().filter(function (n) { return n.id !== state.noteId; });
      writeNotes(list);
      state.noteId = null;
      renderView();
    } catch (e) {
      state.noteError = "This browser blocked local storage.";
      renderView();
    }
  }
  function togglePanel(open) {
    state.panel = open;
    if (open && state.feed) {
      state.seen = feedId(state.feed);
      storeSet("nexus8.seen", state.seen);
    }
    renderPanel();
    renderStatus();
  }
  function renderPanel() {
    clear(panel);
    panel.hidden = !state.panel;
    var bell = document.getElementById("bell");
    if (bell) bell.setAttribute("aria-expanded", state.panel ? "true" : "false");
    if (!state.panel) return;
    var head = el("div", { class: "panel-head" });
    head.appendChild(el("h2", null, "Notifications"));
    head.appendChild(el("button", { class: "btn", type: "button", "data-action": "panel-close" }, "Close"));
    panel.appendChild(head);
    if (!state.feed) panel.appendChild(el("p", { class: "empty" }, "Checking announcements…"));
    else {
      var card = el("div", { class: "card" });
      card.appendChild(el("strong", null, clip(state.feed.message, 280)));
      if (state.feed.detail) card.appendChild(el("p", null, clip(state.feed.detail, 600)));
      panel.appendChild(card);
      var extras = state.feed.notifications;
      if (Array.isArray(extras)) {
        for (var i = 0; i < extras.length && i < 8; i++) {
          var extra = el("div", { class: "card" });
          extra.appendChild(el("strong", null, clip(extras[i] && extras[i].title, 120)));
          if (extras[i] && extras[i].body) extra.appendChild(el("p", null, clip(extras[i].body, 400)));
          panel.appendChild(extra);
        }
      }
    }
    var when = state.feedAt ? "Checked " + new Date(state.feedAt).toLocaleTimeString() : "Not checked yet";
    panel.appendChild(el("p", { class: "attrib" }, when + " · " + feedWord()));
    panel.appendChild(el("button", { class: "btn", type: "button", "data-action": "poll" }, "Check now"));
    panel.appendChild(el("button", { class: "btn", type: "button", "data-go": "phone-link" }, "Open Phone Link"));
    panel.appendChild(el("a", { href: "v7/" }, "Open the NEXUS 7 page"));
  }
  function feedWord() {
    if (state.feedStatus === "live") return "Live";
    if (state.feedStatus === "stale") return "Stale";
    if (state.feedStatus === "reconnecting") return "Reconnecting";
    if (state.feedStatus === "offline") return "Offline";
    return "Connecting";
  }
  function feedColor() {
    if (state.feedStatus === "live") return "#30d158";
    if (state.feedStatus === "offline") return "#ff453a";
    if (state.feedStatus === "stale" || state.feedStatus === "reconnecting") return "#ffd60a";
    return "#8e8e93";
  }
  function renderStatus() {
    var label = document.getElementById("feed-label");
    var dot = document.getElementById("feed-dot");
    if (label) label.textContent = feedWord();
    if (dot) dot.style.background = feedColor();
    var badge = document.getElementById("bell-badge");
    var unseen = !!(state.feed && feedId(state.feed) !== state.seen);
    if (badge) badge.hidden = !unseen;
    var sub = document.getElementById("signal-sub");
    if (sub && state.feed) sub.textContent = clip(state.feed.message, 80);
    if (state.panel && state.feed) {
      var id = feedId(state.feed);
      if (id !== state.seen) {
        state.seen = id;
        storeSet("nexus8.seen", id);
        if (badge) badge.hidden = true;
      }
      renderPanel();
    }
  }
  function tick() {
    var clock = document.getElementById("clock");
    if (clock) clock.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    applySky();
    if (state.view === "home" && state.wx && isNight() !== state.nightShown) paintHomeWeather();
    if (state.feedAt && Date.now() - state.feedAt > 90000 && state.feedStatus === "live") {
      state.feedStatus = "stale";
      renderStatus();
    }
  }
  function poll() {
    var x = new XMLHttpRequest();
    x.open("GET", "message.json?t=" + Date.now(), true);
    x.timeout = 8000;
    x.onload = function () {
      if (x.status !== 200) { pollFail(); return; }
      try {
        var m = JSON.parse(x.responseText);
        if (!m || typeof m.message !== "string") throw new Error("bad");
        state.feed = m;
        state.feedAt = Date.now();
        state.feedStatus = "live";
        renderStatus();
      } catch (e) { pollFail(); }
    };
    x.onerror = x.ontimeout = pollFail;
    x.send();
  }
  function pollFail() {
    state.feedStatus = state.feedAt ? "reconnecting" : "offline";
    renderStatus();
  }
  var KALKASKA = { name: "Kalkaska", admin: "Michigan", country: "United States", lat: 44.7342, lon: -85.1759 };
  function useMyLocation() {
    state.locMode = "auto";
    state.wxQuery = "";
    try { localStorage.removeItem("nexus8.override"); } catch (e) {}
    locate();
  }
  function locate() {
    if (state.locMode === "manual") return;
    var token = ++state.locToken;
    if (!navigator.geolocation) { useKalkaska(token); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      if (token !== state.locToken || state.locMode === "manual") return;
      var lat = pos.coords.latitude;
      var lon = pos.coords.longitude;
      state.zoomOverride = null;
      state.place = { name: "Current location", admin: "", country: "", lat: lat, lon: lon };
      loadForecast();
      loadAlerts();
      state.roadsTried = false;
      if (state.view === "roads") loadRoads();
      reverseName(lat, lon, token);
    }, function () {
      useKalkaska(token);
    }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 });
  }
  function useKalkaska(token) {
    if (token !== state.locToken || state.locMode === "manual") return;
    state.zoomOverride = null;
    state.place = { name: KALKASKA.name, admin: KALKASKA.admin, country: KALKASKA.country, lat: KALKASKA.lat, lon: KALKASKA.lon };
    loadForecast();
    loadAlerts();
    state.roadsTried = false;
    if (state.view === "roads") loadRoads();
  }
  function reverseName(lat, lon, token) {
    fetch("https://nominatim.openstreetmap.org/reverse?lat=" + encodeURIComponent(lat) + "&lon=" + encodeURIComponent(lon) + "&format=json")
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        if (token !== state.locToken || state.locMode === "manual" || !state.place) return;
        var a = (data && data.address) || {};
        state.place.name = a.city || a.town || a.village || a.hamlet || a.county || state.place.name;
        state.place.admin = a.state || state.place.admin;
        state.place.country = a.country || state.place.country;
        if (state.view === "home") paintHomeWeather();
        else if (state.view === "weather") renderView();
      })
      .catch(function () {});
  }
  function allFrames() {
    if (!state.radar) return [];
    return (state.radar.past || []).concat(state.radar.nowcast || []);
  }
  function newestPast() {
    var past = state.radar && state.radar.past;
    if (!past || !past.length) return null;
    return past[past.length - 1];
  }
  function shownFrame() {
    var all = allFrames();
    if (!all.length) return null;
    if (state.radarIndex >= 0 && state.radarIndex < all.length) return all[state.radarIndex];
    return newestPast() || all[all.length - 1];
  }
  function isNowcast(frame) {
    return !!(frame && frame.path && frame.path.indexOf("/nowcast/") !== -1);
  }
  function radarAgeText() {
    var frame = newestPast();
    var shown = document.getElementById("radar-frame");
    if (shown) shown.textContent = frameClockText();
    if (!frame || !frame.time) return "Radar loading";
    var mins = Math.max(0, Math.round((Date.now() / 1000 - frame.time) / 60));
    if (mins <= 0) return "Radar updated just now";
    return "Radar updated " + mins + " min ago";
  }
  function frameClockText() {
    var frame = shownFrame();
    if (!frame || !frame.time) return "";
    var clock = new Date(frame.time * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return (isNowcast(frame) ? "Nowcast " : "Showing ") + clock;
  }
  function loopFrames() {
    var past = (state.radar && state.radar.past) || [];
    var nowcast = (state.radar && state.radar.nowcast) || [];
    return past.slice(-6).concat(nowcast);
  }
  var STATE_BOX = {
    alabama: [30.2, 35.0, -88.5, -84.9],
    alaska: [54.5, 71.4, -168.0, -130.0],
    arizona: [31.3, 37.0, -114.8, -109.0],
    arkansas: [33.0, 36.5, -94.6, -89.6],
    california: [32.5, 42.0, -124.5, -114.1],
    colorado: [37.0, 41.0, -109.1, -102.0],
    connecticut: [41.0, 42.1, -73.7, -71.8],
    delaware: [38.5, 39.8, -75.8, -75.0],
    florida: [24.5, 31.0, -87.6, -80.0],
    georgia: [30.4, 35.0, -85.6, -80.8],
    hawaii: [18.9, 22.2, -160.3, -154.8],
    idaho: [42.0, 49.0, -117.2, -111.0],
    illinois: [37.0, 42.5, -91.5, -87.5],
    indiana: [37.8, 41.8, -88.1, -84.8],
    iowa: [40.4, 43.5, -96.6, -90.1],
    kansas: [37.0, 40.0, -102.1, -94.6],
    kentucky: [36.5, 39.1, -89.6, -81.9],
    louisiana: [28.9, 33.0, -94.0, -88.8],
    maine: [43.1, 47.5, -71.1, -66.9],
    maryland: [37.9, 39.7, -79.5, -75.0],
    massachusetts: [41.2, 42.9, -73.5, -69.9],
    michigan: [41.7, 48.3, -90.4, -82.4],
    "michigan lp": [41.70, 45.82, -86.85, -82.41],
    "michigan up": [45.80, 48.30, -90.42, -83.80],
    minnesota: [43.5, 49.4, -97.2, -89.5],
    mississippi: [30.2, 35.0, -91.7, -88.1],
    missouri: [36.0, 40.6, -95.8, -89.1],
    montana: [44.4, 49.0, -116.1, -104.0],
    nebraska: [40.0, 43.0, -104.1, -95.3],
    nevada: [35.0, 42.0, -120.0, -114.0],
    "new hampshire": [42.7, 45.3, -72.6, -70.6],
    "new jersey": [38.9, 41.4, -75.6, -73.9],
    "new mexico": [31.3, 37.0, -109.1, -103.0],
    "new york": [40.5, 45.0, -79.8, -71.9],
    "north carolina": [33.8, 36.6, -84.3, -75.5],
    "north dakota": [45.9, 49.0, -104.1, -96.6],
    ohio: [38.4, 42.0, -84.8, -80.5],
    oklahoma: [33.6, 37.0, -103.0, -94.4],
    oregon: [42.0, 46.3, -124.6, -116.5],
    pennsylvania: [39.7, 42.3, -80.5, -74.7],
    "rhode island": [41.1, 42.0, -71.9, -71.1],
    "south carolina": [32.0, 35.2, -83.4, -78.5],
    "south dakota": [42.5, 45.9, -104.1, -96.4],
    tennessee: [35.0, 36.7, -90.3, -81.6],
    texas: [25.8, 36.5, -106.6, -93.5],
    utah: [37.0, 42.0, -114.1, -109.0],
    vermont: [42.7, 45.0, -73.4, -71.5],
    virginia: [36.5, 39.5, -83.7, -75.2],
    washington: [45.5, 49.0, -124.8, -116.9],
    "west virginia": [37.2, 40.6, -82.6, -77.7],
    wisconsin: [42.5, 47.1, -92.9, -86.8],
    wyoming: [41.0, 45.0, -111.1, -104.1],
    "district of columbia": [38.8, 39.0, -77.1, -76.9]
  };
  function stateBox(place) {
    if (!place) return null;
    var key = String(place.admin || "").toLowerCase();
    if (key === "michigan" || place.name === "Kalkaska") {
      if (typeof place.lat === "number" && place.lat >= 45.85) return STATE_BOX["michigan up"];
      return STATE_BOX["michigan lp"];
    }
    return STATE_BOX[key] || null;
  }
  function zoomToFit(box, w, h) {
    var lo = 3;
    var hi = 8;
    var best = 4;
    for (var i = 0; i < 22; i++) {
      var mid = (lo + hi) / 2;
      var pw = Math.abs(lonToX(box[3], mid) - lonToX(box[2], mid)) * 256;
      var ph = Math.abs(latToY(box[0], mid) - latToY(box[1], mid)) * 256;
      if (pw <= w && ph <= h) { best = mid; lo = mid; }
      else hi = mid;
    }
    var snap = Math.round(best * 4) / 4;
    var pw2 = Math.abs(lonToX(box[3], snap) - lonToX(box[2], snap)) * 256;
    var ph2 = Math.abs(latToY(box[0], snap) - latToY(box[1], snap)) * 256;
    if (pw2 > w || ph2 > h) snap = Math.floor(best * 4) / 4;
    if (snap < 4) snap = 4;
    if (snap > 7.75) snap = 7.75;
    return snap;
  }
  function inLowerPeninsula(place) {
    var key = String(place.admin || "").toLowerCase();
    if (key !== "michigan" && place.name !== "Kalkaska") return false;
    return !(typeof place.lat === "number" && place.lat >= 45.85);
  }
  function mapFocus(w, h) {
    var box = stateBox(state.place);
    var z = state.zoomOverride != null ? state.zoomOverride : (box ? zoomToFit(box, w, h) : 7);
    var onUser = state.place && inLowerPeninsula(state.place);
    var lat = onUser ? state.place.lat : (box ? (box[0] + box[1]) / 2 : state.place.lat);
    var lon = onUser ? state.place.lon : (box ? (box[2] + box[3]) / 2 : state.place.lon);
    return { z: z, lat: lat, lon: lon };
  }
  function nudgeZoom(dir) {
    var boxEl = document.getElementById("radar");
    var focus = mapFocus(boxEl ? boxEl.clientWidth : 1100, boxEl ? boxEl.clientHeight : 420);
    state.zoomOverride = Math.max(4, Math.min(8, Math.round((focus.z + dir * 0.25) * 4) / 4));
    layoutRadar();
  }
  function loadRadar() {
    fetch("https://api.rainviewer.com/public/weather-maps.json")
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (data) {
        state.radar = {
          host: data.host || "https://tilecache.rainviewer.com",
          past: (data.radar && data.radar.past) || [],
          nowcast: (data.radar && data.radar.nowcast) || []
        };
        if (state.radarIndex >= allFrames().length) state.radarIndex = -1;
        var age = document.getElementById("radar-age");
        if (age) age.textContent = radarAgeText();
        paintMiniRadar();
        if (state.radarPlaying && !state.loopTimer) {
          var seq = loopFrames();
          if (seq.length) state.radarIndex = allFrames().indexOf(seq[0]);
          layoutRadar();
          armPlayback(shownFrame() === newestPast() ? 1400 : 480);
        } else layoutRadar();
      })
      .catch(function () {});
  }
  function syncPlayButton() {
    var btn = document.getElementById("radar-loop");
    if (btn) btn.textContent = state.radarPlaying ? "Pause" : "Play";
  }
  function armPlayback(delay) {
    if (state.loopTimer) clearTimeout(state.loopTimer);
    state.loopTimer = null;
    if (!state.radarPlaying) return;
    state.loopTimer = setTimeout(stepPlayback, delay);
  }
  function stepPlayback() {
    state.loopTimer = null;
    if (!state.radarPlaying) return;
    var frames = loopFrames();
    if (frames.length < 2) return;
    var all = allFrames();
    var current = shownFrame();
    var at = -1;
    for (var i = 0; i < frames.length; i++) if (frames[i] === current) at = i;
    var nxt = frames[(at + 1) % frames.length];
    state.radarIndex = all.indexOf(nxt);
    var age = document.getElementById("radar-age");
    if (age) age.textContent = radarAgeText();
    layoutRadar();
    var dwell = 480;
    if (nxt === newestPast()) dwell = 1400;
    else if (at === frames.length - 1) dwell = 900;
    armPlayback(dwell);
  }
  function setRadarLoop(on) {
    state.radarPlaying = on;
    if (state.loopTimer) clearTimeout(state.loopTimer);
    state.loopTimer = null;
    syncPlayButton();
    if (!on) {
      var age = document.getElementById("radar-age");
      if (age) age.textContent = radarAgeText();
      layoutRadar();
      return;
    }
    var seq = loopFrames();
    if (seq.length) state.radarIndex = allFrames().indexOf(seq[0]);
    layoutRadar();
    armPlayback(480);
  }
  function stepRadar(dir) {
    var all = allFrames();
    if (!all.length) return;
    state.radarPlaying = false;
    if (state.loopTimer) clearTimeout(state.loopTimer);
    state.loopTimer = null;
    syncPlayButton();
    var frame = shownFrame();
    var i = 0;
    for (var n = 0; n < all.length; n++) if (all[n] === frame) i = n;
    state.radarIndex = (i + dir + all.length) % all.length;
    var age = document.getElementById("radar-age");
    if (age) age.textContent = radarAgeText();
    layoutRadar();
  }
  function layoutRadar() {
    var box = document.getElementById("radar");
    if (!box || !state.place) return;
    var w = box.clientWidth;
    var h = box.clientHeight;
    if (w < 40 || h < 40) return;
    var focus = mapFocus(w, h);
    var z = focus.z;
    var tz = Math.max(0, Math.min(7, Math.round(z)));
    var tilePx = 256 * Math.pow(2, z - tz);
    var span = Math.pow(2, tz);
    var originX = lonToX(focus.lon, z) * 256 - w / 2;
    var originY = latToY(focus.lat, z) * 256 - h / 2;
    var x0 = Math.floor(originX / tilePx);
    var y0 = Math.floor(originY / tilePx);
    var x1 = Math.floor((originX + w - 1) / tilePx);
    var y1 = Math.floor((originY + h - 1) / tilePx);
    paintTiles(document.getElementById("radar-base"), false, tz, span, tilePx, x0, x1, y0, y1, originX, originY);
    paintTiles(document.getElementById("radar-over"), true, tz, span, tilePx, x0, x1, y0, y1, originX, originY);
    var dot = box.querySelector(".loc-dot");
    if (dot) {
      dot.style.left = Math.round(lonToX(state.place.lon, focus.z) * 256 - originX) + "px";
      dot.style.top = Math.round(latToY(state.place.lat, focus.z) * 256 - originY) + "px";
    }
  }
  function paintTiles(layer, radarOn, tz, span, tilePx, x0, x1, y0, y1, originX, originY) {
    if (!layer) return;
    clear(layer);
    var frame = radarOn ? shownFrame() : null;
    for (var y = y0; y <= y1; y++) {
      for (var x = x0; x <= x1; x++) {
        var img = document.createElement("img");
        img.alt = "";
        var left = Math.round(x * tilePx - originX);
        var top = Math.round(y * tilePx - originY);
        var right = Math.round((x + 1) * tilePx - originX);
        var bottom = Math.round((y + 1) * tilePx - originY);
        img.style.position = "absolute";
        img.style.left = left + "px";
        img.style.top = top + "px";
        img.style.width = (right - left) + "px";
        img.style.height = (bottom - top) + "px";
        var xx = ((x % span) + span) % span;
        if (y >= 0 && y < span && !radarOn) img.src = "https://tile.openstreetmap.org/" + tz + "/" + xx + "/" + y + ".png";
        if (y >= 0 && y < span && radarOn && frame && state.radar) {
          img.src = state.radar.host + frame.path + "/256/" + tz + "/" + xx + "/" + y + "/2/1_1.png";
          img.style.opacity = "0.75";
        }
        layer.appendChild(img);
      }
    }
  }
  function startData() {
    if (weatherStarted || (state.view !== "home" && state.view !== "weather")) return;
    weatherStarted = true;
    if (state.place) loadForecast(); else locate();
    loadRadar();
    setInterval(function () { if (state.locMode === "auto") locate(); }, 15 * 60 * 1000);
    setInterval(loadRadar, 120000);
  }
  function boot() {
    link = window.createNexusLink(linkChanged, function (item) {
      var label = item.kind === "place" ? "Destination" : item.kind === "app" ? "App shortcut" : "Note";
      notice(label + " from " + (link.state().role === "display" ? "phone" : "display") + " · " +
        clip(item.kind === "app" ? link.appNames[item.value] : item.value, 65), state.view !== "phone-link");
    });
    cabin = window.createNexusCabin({ el: el, icon: icon, go: navigate, saveHandoff: saveHandoff, notice: notice }, link);
    build();
    state.view = viewFromHash();
    var override = storeGet("nexus8.override");
    if (override) {
      try {
        var parsed = JSON.parse(override);
        if (parsed && typeof parsed.lat === "number" && typeof parsed.lon === "number") {
          state.locMode = "manual";
          state.place = parsed;
        }
      } catch (e) {}
    }
    renderView();
    renderPanel();
    tick();
    setInterval(tick, 1000);
    setInterval(function () {
      var age = document.getElementById("radar-age");
      if (age) age.textContent = radarAgeText();
    }, 30000);
    link.init();
    startData();
    loadBriefing();
    loadQuotes();
    setInterval(loadBriefing, 10 * 60 * 1000);
    setInterval(loadQuotes, 10 * 60 * 1000);
    loadAlerts();
    setInterval(loadAlerts, 300000);
    setInterval(function () {
      var stamp = Math.floor(Date.now() / 60000);
      var images = document.querySelectorAll(".cam img, .cam-open img");
      for (var i = 0; i < images.length; i++) {
        var base = images[i].getAttribute("data-src");
        if (!base) continue;
        images[i].src = base + (base.indexOf("?") >= 0 ? "&" : "?") + "t=" + stamp;
      }
    }, 60000);
    poll();
    setInterval(poll, 20000);
    window.addEventListener("hashchange", onHash);
  }
  boot();
})();
