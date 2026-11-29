(function () {
  "use strict";
  window.createNexusCabin = function (ui, link) {
    var el = ui.el;
    var pageMode = "", historyStamp = "", formKind = "note";
    var drafts = { note: "", place: "" };
    var forgetPrompt = false;
    var player = document.createElement("audio");
    player.preload = "metadata";
    player.hidden = true;
    document.body.appendChild(player);
    var tracks = [{ name: "Night Signal", source: "media/night-signal.mp3", origin: "NEXUS original" }];
    var index = 0, playbackError = "", sampleRequested = false, sampleReady = false;
    var kinds = { note: "Note", place: "Destination", app: "App shortcut" };
    var statuses = { pending: "Waiting to send", queued: "Queued", received: "Received", opened: "Opened" };

    function button(label, callback, style) {
      var b = el("button", { type: "button", class: style || "btn" }, label);
      b.addEventListener("click", callback);
      return b;
    }
    function get(id) { return document.getElementById(id); }
    function lines(node) { while (node.firstChild) node.removeChild(node.firstChild); }
    function panel(title, parent) {
      var section = el("section", { class: "module" });
      section.appendChild(el("h2", null, title)); parent.appendChild(section);
      return section;
    }
    function commandCard(title, detail, glyph, onClick) {
      var b = button("", onClick, "command-card");
      var mark = el("span", { class: "command-icon" }); mark.appendChild(ui.icon(glyph));
      var label = el("span", { class: "command-copy" });
      label.appendChild(el("strong", null, title)); label.appendChild(el("small", null, detail));
      b.appendChild(mark); b.appendChild(label); b.appendChild(el("span", { class: "chevron", "aria-hidden": "true" }, "›"));
      return b;
    }
    function apps(body) {
      var cabin = panel("In the cabin", body);
      cabin.appendChild(commandCard("Phone Link", "Send a destination or note between screens", "link", function () { ui.go("phone-link"); }));
      cabin.appendChild(commandCard("Audio", "Play the built-in track or an audio file", "audio", function () { ui.go("audio"); }));
      cabin.appendChild(commandCard("Notes", "Read and edit notes saved on this device", "notes", function () { ui.go("notes"); }));
      var travel = panel("Weather & news", body);
      travel.appendChild(commandCard("Weather", "Forecast and animated radar", "weather", function () { ui.go("weather"); }));
      travel.appendChild(commandCard("Briefing", "Headlines by publisher", "briefing", function () { ui.go("briefing"); }));
    }
    function showQR(parent) {
      var url = link.pairingUrl();
      var card = panel("Scan with your iPhone camera", parent);
      var box = el("div", { class: "pair-layout" });
      var qr = qrcode(0, "M");
      qr.addData(url, "Byte"); qr.make();
      var count = qr.getModuleCount(), pad = 4, scale = 6;
      var canvas = el("canvas", { width: (count + pad * 2) * scale, height: (count + pad * 2) * scale,
        class: "pair-qr", role: "img", "aria-label": "Private pairing QR code for this display" });
      var ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = "#07110f";
      for (var y = 0; y < count; y++) for (var x = 0; x < count; x++) {
        if (qr.isDark(y, x)) ctx.fillRect((x + pad) * scale, (y + pad) * scale, scale, scale);
      }
      box.appendChild(canvas);
      var copy = el("div", { class: "pair-instructions" });
      copy.appendChild(el("p", null, "Open the link on your phone and tap Connect this phone. Keep this screen open for the confirmation."));
      copy.appendChild(el("p", { class: "subtle" }, "Anyone with this code can use this link. Keep it private."));
      var raw = el("input", { type: "text", readonly: "readonly", hidden: "hidden", class: "field", "aria-label": "Private pairing link" });
      // Reveal the full link only when the user asks for the camera alternative.
      var reveal = button("Show pairing link", function () { raw.hidden = !raw.hidden; if (!raw.hidden) { raw.value = url; raw.focus(); raw.select(); }
        else raw.value = ""; reveal.textContent = raw.hidden ? "Show pairing link" : "Hide pairing link"; }, "text-btn");
      copy.appendChild(reveal); copy.appendChild(raw);
      box.appendChild(copy); card.appendChild(box);
    }
    function controlRow(outer) {
      var row = el("div", { class: "link-controls" }); outer.appendChild(row); return row;
    }
    function forgetControl(body) {
      var container = el("div", { class: "forget-row" });
      container.appendChild(button("Forget link", function () { forgetPrompt = true; redrawLink(); }, "text-btn"));
      if (forgetPrompt) {
        lines(container);
        container.appendChild(el("span", null, "Remove this pairing and its history from this browser?"));
        container.appendChild(button("Remove pairing", function () {
          try { forgetPrompt = false; drafts = { note: "", place: "" }; link.forget(); } catch (e) { ui.notice("This browser blocked the change."); }
        }, "btn"));
        container.appendChild(button("Keep link", function () { forgetPrompt = false; redrawLink(); }, "text-btn"));
      }
      body.appendChild(container);
    }
    function chooseKind(k) { formKind = k; paintFields(); }
    function paintFields() {
      var box = get("send-fields");
      if (!box) return;
      lines(box);
      var choices = get("send-kinds").querySelectorAll("button");
      Array.from(choices).forEach(function (b) {
        var on = b.getAttribute("data-kind") === formKind;
        b.setAttribute("aria-pressed", String(on)); b.className = on ? "chip is-on" : "chip";
      });
      var label = el("label", { for: "send-value" }, formKind === "app" ? "App on the other screen" : formKind === "place" ? "Place or street address" : "Note text");
      box.appendChild(label);
      var input;
      if (formKind === "app") {
        input = el("select", { id: "send-value", class: "field" });
        Object.keys(link.appNames).forEach(function (k) { input.appendChild(el("option", { value: k }, link.appNames[k])); });
      } else {
        input = el("textarea", { id: "send-value", maxlength: link.maxText, rows: "2",
          placeholder: formKind === "place" ? "Place name or address" : "Write a note…" });
        input.value = drafts[formKind];
        input.addEventListener("input", function () { drafts[formKind] = input.value; });
      }
      box.appendChild(input);
    }
    function composer(body, role) {
      var section = panel(role === "display" ? "Send to phone" : "Send to display", body);
      var form = el("form", { class: "link-form" });
      var choices = el("div", { class: "chips", id: "send-kinds", "aria-label": "Item type" });
      Object.keys(kinds).forEach(function (k) {
        var b = button(kinds[k], function () { chooseKind(k); }, "chip");
        b.setAttribute("data-kind", k); choices.appendChild(b);
      });
      form.appendChild(choices);
      form.appendChild(el("div", { id: "send-fields" }));
      var row = controlRow(form);
      row.appendChild(el("button", { class: "btn primary", type: "submit" }, role === "display" ? "Send to phone" : "Send to display"));
      row.appendChild(el("span", { class: "subtle", id: "send-feedback", role: "status" }));
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var input = get("send-value"), feedback = get("send-feedback");
        try {
          link.send(formKind, input.value);
          if (formKind !== "app") { drafts[formKind] = ""; input.value = ""; }
          feedback.textContent = "Added to handoffs.";
        } catch (err) { feedback.textContent = err.message || "Could not save the handoff."; }
      });
      section.appendChild(form);
    }
    function renderHistory(s) {
      var list = get("handoffs");
      if (!list) return;
      var stamp = JSON.stringify(s.items);
      if (stamp === historyStamp) return;
      historyStamp = stamp; lines(list);
      if (!s.items.length) { list.appendChild(el("p", { class: "subtle" }, "Your first handoff will appear here.")); return; }
      s.items.forEach(function (item) {
        var row = el("article", { class: "handoff" });
        var incoming = item.dir === "in";
        var opposite = s.role === "display" ? "phone" : "display";
        var mark = (incoming ? "From " : "To ") + opposite + " · " + kinds[item.kind];
        var meta = el("div", { class: "item-meta" });
        meta.appendChild(el("span", null, mark));
        var stateText = statuses[item.status];
        if (item.status === "queued" && item.expires && Date.now() >= item.expires) stateText = "Delivery unconfirmed";
        meta.appendChild(el("span", { class: item.status === "received" || item.status === "opened" ? "receipt" : "" }, stateText));
        row.appendChild(meta);
        var value = item.kind === "app" ? link.appNames[item.value] : item.value;
        row.appendChild(el("p", { class: "handoff-text" }, value));
        var actions = controlRow(row);
        actions.appendChild(el("time", { class: "subtle", datetime: new Date(item.at).toISOString() },
          new Date(item.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })));
        if (incoming) {
          if (item.kind === "place") {
            var maps = el("a", { class: "text-btn", target: "_blank", rel: "noopener noreferrer",
              href: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(item.value) }, "Open in Maps");
            maps.addEventListener("click", function () { link.openItem(item.id); }); actions.appendChild(maps);
          } else if (item.kind === "app") {
            actions.appendChild(button("Open " + value, function () { link.openItem(item.id); ui.go(item.value); }, "text-btn"));
          } else {
            actions.appendChild(button("Save to Notes", function () {
              try { ui.saveHandoff(item); link.openItem(item.id); ui.notice("Saved to Notes on this device."); }
              catch (err) { ui.notice("Could not save the note on this device."); }
            }, "text-btn"));
          }
          if (item.status !== "opened") actions.appendChild(button("Mark read", function () { link.openItem(item.id); }, "text-btn"));
        }
        list.appendChild(row);
      });
    }
    function linkMode(s) {
      if (s.invalid) return "invalid";
      if (s.invite) return "invite";
      if (!s.role) return "setup";
      return s.role + (s.paired ? "-paired" : "-waiting");
    }
    function drawLink(body, s) {
      lines(body); pageMode = linkMode(s); historyStamp = "";
      var intro;
      if (pageMode === "invalid") {
        intro = panel("This pairing link is incomplete", body);
        intro.appendChild(el("p", null, "Scan the QR code shown on the parked display."));
        intro.appendChild(button("Back to Phone Link", link.dismissInvite));
      } else if (pageMode === "invite") {
        intro = panel(s.role ? "Use this display instead?" : "Connect this phone", body);
        intro.appendChild(el("p", null, s.role ? "Connecting replaces the pairing stored in this browser." :
          "Connect to the display that showed this QR code. You can send notes, destinations and app shortcuts both ways."));
        var join = button("Connect this phone", function () { link.start("phone"); }, "btn primary");
        join.disabled = !s.supported || s.working; intro.appendChild(join);
        intro.appendChild(button("Cancel", link.dismissInvite, "text-btn"));
      } else if (pageMode === "setup") {
        intro = panel("Pair your parked display", body);
        intro.appendChild(el("p", null, "On the Tesla, show the pairing code. On your iPhone, scan it with Camera."));
        var begin = button("Show pairing code", function () { link.start("display"); }, "btn primary");
        begin.disabled = !s.supported || s.working; intro.appendChild(begin);
      } else if (pageMode === "display-waiting") showQR(body);
      else if (pageMode === "phone-waiting") {
        intro = panel("Waiting for the display", body);
        intro.appendChild(el("p", null, "Keep NEXUS open on the parked display. It will confirm this pairing here."));
      } else {
        composer(body, s.role);
        var history = panel("Handoffs", body); history.appendChild(el("div", { id: "handoffs" }));
        paintFields();
      }
      if (!s.supported) body.appendChild(el("p", { class: "error" }, "This browser needs HTTPS and Web Crypto for pairing."));
      if (pageMode === "setup" || pageMode === "invite") {
        body.appendChild(el("p", { class: "link-fineprint" }, "NEXUS encrypts handoffs on your device and uses ntfy.sh for delivery. The pairing key and handoff history are stored in this browser."));
      }
      body.appendChild(el("p", { class: "error", id: "link-problem", role: "status" }));
      if (s.role && !s.invite) {
        var r = controlRow(body);
        r.appendChild(el("span", { id: "link-health", class: "subtle", role: "status" }));
        r.appendChild(button("Check now", link.sync, "text-btn"));
        forgetControl(body);
      }
    }
    function refresh() {
      var body = get("link-body");
      if (!body) return;
      var s = link.state();
      if (linkMode(s) !== pageMode) { forgetPrompt = false; drawLink(body, s); }
      var problem = get("link-problem"); if (problem) problem.textContent = s.problem;
      var health = get("link-health");
      if (health) health.textContent = (s.pending ? s.pending + " queued operation(s). " : "") + (s.offline ? "Device offline. Saved locally until connection returns." : s.retry ? "Relay unavailable. Retrying automatically." :
        s.checked ? "Relay checked " + new Date(s.checked).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) :
        "Checking relay…");
      renderHistory(s);
    }
    function redrawLink() { var body = get("link-body"); if (body) { drawLink(body, link.state()); refresh(); } }
    function phone(body) { body.id = "link-body"; pageMode = ""; refresh(); }

    function audioStatus() {
      var title = get("track-title"); if (!title) return;
      var t = tracks[index];
      title.textContent = t.name;
      get("track-source").textContent = t.origin;
      var preparing = index === 0 && !sampleReady;
      get("audio-state").textContent = playbackError || (preparing ? "Loading track…" : player.ended ? "Finished" : player.paused ? "Paused" : "Playing on this device");
      var play = get("track-play"); play.textContent = player.paused ? "Play" : "Pause";
      play.disabled = preparing;
      get("track-prev").disabled = tracks.length < 2;
      get("track-next").disabled = tracks.length < 2;
      var playlist = get("track-list");
      Array.from(playlist.children).forEach(function (child, i) {
        if (i === index) child.setAttribute("aria-current", "true"); else child.removeAttribute("aria-current");
      });
      audioTime();
    }
    function clock(t) {
      t = Math.max(0, Math.floor(t || 0));
      return Math.floor(t / 60) + ":" + ("0" + t % 60).slice(-2);
    }
    function audioTime() {
      var seek = get("track-seek");
      if (!seek) return;
      var d = Number.isFinite(player.duration) ? player.duration : 0;
      seek.disabled = !d; seek.max = d || 1; seek.value = player.currentTime || 0;
      get("track-time").textContent = clock(player.currentTime) + " / " + (d ? clock(d) : "—");
      seek.setAttribute("aria-valuetext", clock(player.currentTime));
    }
    function play() {
      playbackError = ""; var attempt = player.play();
      if (attempt && attempt.catch) attempt.catch(function (err) {
        if (err.name !== "AbortError") playbackError = "Playback did not start. Tap Play or try an MP3 file.";
        audioStatus();
      });
      audioStatus();
    }
    function selectTrack(n, autoplay) {
      player.pause(); index = n; playbackError = "";
      if (!n && !sampleReady) { audioStatus(); return; }
      player.src = tracks[n].source; player.load();
      if (autoplay) play();
      audioStatus();
    }
    function prepareSample() {
      if (sampleRequested) return;
      sampleRequested = true;
      // A small local blob is seekable even when a static host omits byte-range support.
      fetch(tracks[0].source).then(function (r) {
        if (!r.ok) throw new Error("Sample unavailable");
        return r.blob();
      }).then(function (blob) { tracks[0].source = URL.createObjectURL(blob); })
        .catch(function () { /* The media element can still try the direct URL. */ })
        .then(function () { sampleReady = true; if (!index) selectTrack(0, false); else audioStatus(); });
    }
    function fillPlaylist() {
      var box = get("track-list"); if (!box) return;
      lines(box); tracks.forEach(function (track, n) {
        box.appendChild(button(track.name, function () { selectTrack(n, true); }, "track-row"));
      }); audioStatus();
    }
    player.addEventListener("play", audioStatus); player.addEventListener("pause", audioStatus);
    player.addEventListener("timeupdate", audioTime); player.addEventListener("loadedmetadata", audioTime);
    player.addEventListener("error", function () { playbackError = "This file could not play. Try an MP3 or another supported audio file."; audioStatus(); });
    player.addEventListener("ended", function () {
      if (index + 1 < tracks.length) selectTrack(index + 1, true); else audioStatus();
    });
    function audio(body) {
      var now = panel("Player", body); now.classList.add("now-playing");
      now.appendChild(el("p", { id: "track-source", class: "track-source" }));
      now.appendChild(el("h3", { id: "track-title" }));
      now.appendChild(el("p", { id: "audio-state", class: "subtle", role: "status" }));
      prepareSample();
      var scrubbing = el("div", { class: "scrubbing" });
      var seek = el("input", { type: "range", id: "track-seek", min: "0", step: "0.1", value: "0", "aria-label": "Seek in track" });
      seek.addEventListener("input", function () { if (Number.isFinite(player.duration)) player.currentTime = Number(seek.value); });
      scrubbing.appendChild(seek); scrubbing.appendChild(el("span", { id: "track-time" })); now.appendChild(scrubbing);
      var row = controlRow(now);
      var prev = button("Previous", function () { selectTrack((index - 1 + tracks.length) % tracks.length, true); });
      prev.id = "track-prev";
      var playBtn = button("Play", function () { if (player.paused) play(); else player.pause(); }, "btn primary"); playBtn.id = "track-play";
      var next = button("Next", function () { selectTrack((index + 1) % tracks.length, true); }); next.id = "track-next";
      row.appendChild(prev); row.appendChild(playBtn); row.appendChild(next);
      var lib = panel("Queue", body); lib.appendChild(el("div", { id: "track-list" }));
      var label = el("label", { class: "file-button" }, "Add audio files");
      var files = el("input", { type: "file", accept: "audio/*,.mp3,.m4a,.aac,.ogg,.wav", multiple: "multiple" });
      files.addEventListener("change", function () {
        var oldLength = tracks.length;
        Array.from(files.files || []).forEach(function (file) { tracks.push({ name: file.name, source: URL.createObjectURL(file), origin: "Local file" }); });
        if (tracks.length > oldLength && player.paused) selectTrack(oldLength, false);
        files.value = ""; fillPlaylist();
      });
      label.appendChild(files); lib.appendChild(label);
      lib.appendChild(el("p", { class: "subtle" }, "Tap Play on the screen you want to hear. Files you add stay in this tab."));
      fillPlaylist();
    }
    window.addEventListener("pagehide", function (e) {
      if (!e.persisted) tracks.forEach(function (track) { if (track.source.indexOf("blob:") === 0) URL.revokeObjectURL(track.source); });
    });
    return { apps: apps, audio: audio, phone: phone, refresh: refresh };
  };
})();
