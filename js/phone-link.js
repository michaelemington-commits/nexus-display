/* Phone Link: the pairing key stays in the two browsers. Only encrypted envelopes go to the relay. */
(function () {
  "use strict";
  var STORE = "nexus9.link.v1";
  var PENDING_INVITE = "nexus9.invite";
  var RELAY = "https://ntfy.sh/";
  var MAX_TEXT = 320;
  var MAX_HISTORY = 48;
  var APP_NAMES = { weather: "Weather", briefing: "Briefing", notes: "Notes", audio: "Audio" };
  var LEVELS = { pending: 0, queued: 1, received: 2, opened: 3 };

  function base64(bytes) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function bytes(str) {
    return Uint8Array.from(atob(str.replace(/-/g, "+").replace(/_/g, "/")), function (c) { return c.charCodeAt(0); });
  }
  function random(size) { return crypto.getRandomValues(new Uint8Array(size)); }
  function keyOK(s) {
    if (typeof s !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(s)) return false;
    try { return base64(bytes(s)) === s; } catch (err) { return false; }
  }
  function hasCrypto() {
    return !!(window.isSecureContext && window.crypto && crypto.subtle && window.TextEncoder && window.TextDecoder);
  }
  function validItem(kind, text) {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) return false;
    return kind === "note" || kind === "place" || (kind === "app" && Object.prototype.hasOwnProperty.call(APP_NAMES, text));
  }
  function read() {
    try {
      var d = JSON.parse(localStorage.getItem(STORE));
      if (d && keyOK(d.secret) && (d.role === "display" || d.role === "phone") &&
          Array.isArray(d.items) && Array.isArray(d.outbox)) return d;
    } catch (err) { /* A fresh link can be created if storage becomes available. */ }
    return null;
  }
  async function derive(secret) {
    var raw = bytes(secret);
    var digest = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
    var room = Array.from(digest.slice(0, 18), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    return { topic: "nx9-" + room, key: await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]) };
  }
  function parameters(iv, topic) {
    return { name: "AES-GCM", iv: iv, additionalData: new TextEncoder().encode(topic) };
  }
  async function seal(key, topic, payload) {
    var iv = random(12);
    var encrypted = await crypto.subtle.encrypt(parameters(iv, topic), key, new TextEncoder().encode(JSON.stringify(payload)));
    return "NX9." + base64(iv) + "." + base64(encrypted);
  }
  async function unseal(key, topic, value) {
    if (typeof value !== "string" || value.length > 4000 || !/^NX9\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+$/.test(value)) return null;
    try {
      var parts = value.split(".");
      var plain = await crypto.subtle.decrypt(parameters(bytes(parts[1]), topic), key, bytes(parts[2]));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (err) { return null; }
  }
  function exchange(method, path, body) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open(method, RELAY + path);
      xhr.timeout = 14000;
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
        else {
          var error = new Error("Relay unavailable");
          error.status = xhr.status;
          reject(error);
        }
      };
      xhr.onerror = xhr.ontimeout = function () { reject(new Error("Network unavailable")); };
      xhr.send(body || null);
    });
  }
  function findItem(d, id) { return d.items.find(function (i) { return i.id === id; }); }
  function enqueue(d, payload) {
    var existing = d.outbox.find(function (p) { return p.type === payload.type && p.id === payload.id; });
    if (!existing) d.outbox.push(payload);
    else if (payload.type === "receipt" && payload.level === "opened") existing.level = "opened";
  }
  function trim(d) {
    // Keep pending items visible until the relay has accepted them.
    var count = 0;
    d.items = d.items.filter(function (i) { return i.status === "pending" || ++count <= MAX_HISTORY; });
  }
  function takeInvite() {
    var fragment = location.hash;
    if (fragment.indexOf("#pair=") !== 0) return null;
    var secret = fragment.slice(6);
    history.replaceState(null, "", location.pathname + location.search + "#phone-link");
    var value = keyOK(secret) ? secret : "invalid";
    try { sessionStorage.setItem(PENDING_INVITE, JSON.stringify({ value: value, until: Date.now() + 600000 })); } catch (err) {}
    return value;
  }
  function savedInvite() {
    try {
      var i = JSON.parse(sessionStorage.getItem(PENDING_INVITE));
      if (i && i.until > Date.now() && (i.value === "invalid" || keyOK(i.value))) return i.value;
    } catch (err) {}
    return null;
  }
  function clearInvite() {
    try { sessionStorage.removeItem(PENDING_INVITE); } catch (err) {}
  }

  window.createNexusLink = function (changed, incoming) {
    var active = null;
    var invite = takeInvite() || savedInvite();
    var problem = "";
    var working = false;
    var generation = 0;
    function notify() { changed(); }
    function makeContext(data, material) {
      return { data: data, material: material, sending: false, polling: false, checked: 0,
        readRetry: 0, writeRetry: 0, readFails: 0, writeFails: 0 };
    }
    function commit(ctx, update) {
      if (ctx !== active) return false;
      var d = read();
      if (!d || d.secret !== ctx.data.secret || d.role !== ctx.data.role) return false;
      update(d);
      trim(d);
      localStorage.setItem(STORE, JSON.stringify(d));
      ctx.data = d;
      return true;
    }
    function backoff(ctx, type, err) {
      var fails = ++ctx[type + "Fails"];
      var delay = err.status === 429 ? 90000 : Math.min(120000, 4000 * Math.pow(2, Math.min(fails, 5)));
      ctx[type + "Retry"] = Date.now() + delay;
    }
    async function flush(ctx) {
      if (!ctx || ctx !== active || ctx.sending || Date.now() < ctx.writeRetry) return;
      ctx.sending = true;
      try {
        var topic = ctx.material.topic + (ctx.data.role === "display" ? "-p" : "-d");
        for (var n = 0; n < 6 && ctx === active && ctx.data.outbox.length; n++) {
          var payload = ctx.data.outbox[0];
          var wire = await seal(ctx.material.key, topic, payload);
          if (ctx !== active) break;
          var accepted = JSON.parse(await exchange("POST", topic + "?firebase=no", wire));
          if (!accepted || accepted.event !== "message" || !accepted.id) throw new Error("Unconfirmed publish");
          if (!commit(ctx, function (d) {
            // A concurrent receipt may have advanced from received to opened while this write was in flight.
            d.outbox = d.outbox.filter(function (p) {
              return !(p.id === payload.id && p.type === payload.type && p.level === payload.level);
            });
            var item = payload.type === "item" && findItem(d, payload.id);
            if (item && item.status === "pending") item.status = "queued";
            if (item && Number.isFinite(accepted.expires)) item.expires = accepted.expires * 1000;
          })) break;
          ctx.writeFails = ctx.writeRetry = 0;
        }
      } catch (err) { if (ctx === active) backoff(ctx, "write", err); }
      finally { ctx.sending = false; if (ctx === active) notify(); }
    }
    function applyEvent(d, p) {
      if (!p || typeof p !== "object") return null;
      if (p.type === "hello" && d.role === "display") {
        d.paired = true;
        enqueue(d, { type: "ready" });
      } else if (p.type === "ready" && d.role === "phone") d.paired = true;
      else if (typeof p.id === "string" && /^[A-Za-z0-9_-]{16}$/.test(p.id)) {
        var old = findItem(d, p.id);
        if (p.type === "receipt" && old && old.dir === "out" &&
            (p.level === "received" || p.level === "opened") && LEVELS[p.level] > LEVELS[old.status]) old.status = p.level;
        if (p.type === "item" && validItem(p.kind, p.value)) {
          if (old && old.dir !== "in") return null;
          enqueue(d, { type: "receipt", id: p.id, level: old && old.status === "opened" ? "opened" : "received" });
          if (!old) {
            var item = { id: p.id, dir: "in", kind: p.kind, value: p.value, at: Date.now(), status: "received" };
            d.items.unshift(item);
            return item;
          }
        }
      }
      return null;
    }
    async function poll(ctx) {
      if (!ctx || ctx !== active || ctx.polling || Date.now() < ctx.readRetry) return;
      ctx.polling = true;
      try {
        var topic = ctx.material.topic + (ctx.data.role === "display" ? "-d" : "-p");
        var now = Math.floor(Date.now() / 1000);
        // Old relay IDs can leave the cache while the display is asleep.
        var since = ctx.data.cursor && ctx.data.cursorTime > now - 14400 ? ctx.data.cursor :
          ctx.data.cursorTime ? Math.max(ctx.data.cursorTime, now - 43200) : "12h";
        var reply = await exchange("GET", topic + "/json?poll=1&since=" + encodeURIComponent(since) + "&_t=" + Date.now());
        var lines = reply.trim() ? reply.trim().split(/\r?\n/) : [];
        for (var line of lines) {
          if (ctx !== active) return;
          var msg = JSON.parse(line);
          if (msg.event !== "message" || !msg.id || msg.topic !== topic) continue;
          var p = await unseal(ctx.material.key, topic, msg.message);
          var added = null;
          if (!commit(ctx, function (d) {
            added = applyEvent(d, p); d.cursor = msg.id; d.cursorTime = Number(msg.time) || now;
          })) return;
          if (added) incoming(added);
        }
        ctx.checked = Date.now();
        ctx.readFails = ctx.readRetry = 0;
      } catch (err) { if (ctx === active) backoff(ctx, "read", err); }
      finally {
        ctx.polling = false;
        if (ctx === active) { flush(ctx); notify(); }
      }
    }
    function sync() {
      if (!active || document.hidden || navigator.onLine === false) return;
      flush(active);
      poll(active);
    }
    function remember(data) {
      try { localStorage.setItem(STORE, JSON.stringify(data)); }
      catch (err) { throw new Error("Allow browser storage to keep this link and its receipts."); }
    }
    async function start(role) {
      if (working) return;
      if (!hasCrypto()) { problem = "Open NEXUS over HTTPS in a browser that supports encrypted pairing."; notify(); return; }
      if (role === "phone" && !keyOK(invite)) return;
      working = true;
      var next = ++generation;
      problem = "";
      notify();
      try {
        var secret = role === "phone" ? invite : base64(random(32));
        var material = await derive(secret);
        if (generation !== next) return;
        var existing = read();
        var d = existing && existing.secret === secret && existing.role === role ? existing :
          { secret: secret, role: role, paired: false, items: [], outbox: [], cursor: "" };
        if (role === "phone") enqueue(d, { type: "hello" });
        remember(d);
        active = makeContext(d, material);
        invite = null; clearInvite();
        sync();
      } catch (err) { problem = err.message; }
      finally { if (generation === next) working = false; notify(); }
    }
    async function restore() {
      var seq = ++generation;
      var saved = read();
      if (!saved) { active = null; notify(); return; }
      if (saved.role === "phone" && saved.secret === invite) { invite = null; clearInvite(); }
      if (!hasCrypto()) { problem = "This browser cannot open the encrypted link."; notify(); return; }
      try {
        var material = await derive(saved.secret);
        if (seq !== generation) return;
        active = makeContext(saved, material);
        sync();
      } catch (err) { problem = "Could not restore the private link."; }
      notify();
    }
    function send(kind, value) {
      var ctx = active;
      value = String(value || "").trim();
      if (!ctx || !validItem(kind, value)) throw new Error("Enter up to " + MAX_TEXT + " characters.");
      var id = base64(random(12));
      if (!commit(ctx, function (d) {
        if (d.outbox.length >= 80 || d.items.filter(function (i) { return i.status === "pending"; }).length >= 24)
          throw new Error("The outbox is full. Reconnect before sending another item.");
        enqueue(d, { type: "item", id: id, kind: kind, value: value });
        d.items.unshift({ id: id, dir: "out", kind: kind, value: value, at: Date.now(), status: "pending" });
      })) throw new Error("The link changed. Reopen Phone Link.");
      notify();
      flush(ctx);
    }
    function openItem(id) {
      if (!active) return;
      commit(active, function (d) {
        var item = findItem(d, id);
        if (item && item.dir === "in" && item.status !== "opened") {
          item.status = "opened";
          enqueue(d, { type: "receipt", id: id, level: "opened" });
        }
      });
      flush(active);
      notify();
    }
    function forget() {
      localStorage.removeItem(STORE);
      generation++;
      active = null; invite = null; clearInvite(); problem = ""; working = false;
      notify();
    }
    function acceptHash() {
      var found = takeInvite();
      if (!found) return false;
      invite = found; problem = ""; notify(); return true;
    }
    window.addEventListener("storage", function (ev) {
      if (ev.key !== STORE && ev.key !== null) return;
      var saved = read();
      if (active && saved && saved.secret === active.data.secret && saved.role === active.data.role) {
        active.data = saved; notify();
      } else restore();
    });
    function resume() {
      if (document.hidden || navigator.onLine === false) return;
      sync();
    }
    window.addEventListener("online", resume);
    window.addEventListener("offline", notify);
    window.addEventListener("pageshow", resume);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    setInterval(sync, 12000);
    return {
      init: restore, acceptHash: acceptHash, start: start, send: send, openItem: openItem, sync: sync, forget: forget,
      dismissInvite: function () { invite = null; clearInvite(); problem = ""; notify(); },
      pairingUrl: function () { return active && active.data.role === "display" ? location.origin + location.pathname + "?v=9#pair=" + active.data.secret : ""; },
      state: function () {
        var d = active && active.data;
        return { role: d ? d.role : "", paired: !!(d && d.paired), items: d ? d.items : [], invite: !!invite,
          invalid: invite === "invalid", supported: hasCrypto(), working: working, problem: problem,
          offline: navigator.onLine === false, pending: d ? d.outbox.length : 0,
          checked: active ? active.checked : 0, retry: !!(active && (active.readFails || active.writeFails)) };
      },
      appNames: APP_NAMES, maxText: MAX_TEXT
    };
  };
})();
