(() => {
  const host = document.createElement("div");
  host.className = "flixer-surface";
  chrome.storage.local.get("theme").then(({theme}) => { host.dataset.theme = theme || "system"; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.theme) host.dataset.theme = changes.theme.newValue || "system";
  });
  host.style.cssText = "position:fixed;margin:0;padding:0;border:0;display:none;pointer-events:none;z-index:2147483647";
  const root = host.attachShadow({mode: "closed"});
  root.innerHTML = `
    <style>
      :host { font:13px/1.45 var(--font-ui); color:var(--text); text-align:left; direction:ltr }
      * { box-sizing:border-box }
      button,select,input { font:inherit; color:inherit; border:0; margin:0; min-width:0 }
      button,select { cursor:pointer }
      button { transition:transform .16s var(--ease),background .18s }
      button:enabled:active { transform:scale(.97) }
      button:disabled { opacity:.5; cursor:default }
      :focus-visible { outline:2px solid var(--signal); outline-offset:1px }
      #split {
        display:flex; align-items:stretch; height:38px; overflow:hidden;
        color:white; background:#101012df; backdrop-filter:blur(20px);
        border-radius:13px; border:1px solid #ffffff36; box-shadow:0 2px 6px #0002,0 6px 24px #0003;
        opacity:0; pointer-events:none; transform:translateY(-3px); transition:opacity .16s,transform .24s var(--ease);
      }
      :host([data-visible]) #split,#split:focus-within { opacity:1; pointer-events:auto; transform:none }
      #split button { background:transparent; color:inherit; padding:0 10px; display:flex; align-items:center; justify-content:center; font-weight:550; letter-spacing:-.12px }
      #split button:focus-visible { outline-offset:-3px }
      #split button:hover,#split #arrow[aria-expanded=true] { background:#ffffff19 }
      #split svg { width:20px; height:20px; flex:none }
      #cast svg path:last-child { color:var(--signal) }
      #split #arrow { padding:0 8px; border-left:1px solid #ffffff24 }
      #split #arrow svg { width:14px; height:14px; transition:transform .22s var(--ease) }
      #arrow[aria-expanded=true] svg { transform:rotate(180deg) }
      #device { max-width:0; opacity:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:max-width .32s var(--ease),opacity .16s,margin .24s var(--ease) }
      :host([data-active]) #split { background:#ff6832; color:#23130d; border-color:#ffffff30 }
      :host([data-active]) #cast svg path:last-child { color:inherit }
      :host([data-active]) #split #arrow { border-color:#0002 }
      :host([data-active]) #device,#split:is(:hover,:focus-within) #device,:host([data-open]) #device {
        margin-left:8px; max-width:min(146px,calc(var(--available) - 83px)); opacity:1
      }
      aside {
        position:absolute; right:0; top:45px; pointer-events:auto; overflow:auto;
        width:min(298px,var(--available)); max-height:min(480px,var(--room)); overscroll-behavior:contain;
        padding:14px; color:var(--text); font:13px/1.45 var(--font-ui); text-align:left; overflow-wrap:anywhere;
        background:color-mix(in srgb,var(--surface) 96%,transparent); backdrop-filter:blur(24px);
        border:1px solid var(--line); border-radius:18px; box-shadow:var(--shadow); transform-origin:94% 0;
      }
      aside strong { display:block; font-size:15px; font-weight:630; letter-spacing:-.32px }
      aside small { display:block; color:var(--muted); font-size:11.5px; font-weight:400; margin:3px 0 5px }
      aside small:empty { display:none }
      aside button { display:block; width:100%; margin-top:7px; padding:9px; font-weight:540; border-radius:10px; background:var(--field) }
      aside button:hover { background:var(--pressed) }
      aside .primary { margin-top:10px; background:var(--action); color:var(--on-action); font-weight:650; font-size:14px; padding:10px }
      aside .primary:hover { background:var(--action-hover) }
      aside .link { background:none; font-size:12px; color:var(--muted); padding:6px 2px 4px; margin-top:4px }
      aside .link:hover { background:var(--hover); color:var(--text) }
      aside .stop { color:var(--danger) }
      aside .row { display:flex; align-items:center; gap:5px }
      aside .row .link { background:var(--field); padding:7px 3px; font-size:11.5px; margin:1px 0 5px }
      aside .row .link:hover { background:var(--pressed) }
      aside label { display:grid; grid-template-columns:84px minmax(0,1fr); align-items:center; min-height:40px; font-weight:560; border-top:1px solid var(--line); padding:3px 0 }
      aside label:first-child { border:0; padding-top:0 }
      aside label:has(input) { display:block; padding:10px 0 }
      aside select,aside input { width:100%; background:transparent; padding:6px 4px; text-align:right; font-size:12.5px; color:var(--muted); border-radius:8px; font-weight:440; text-overflow:ellipsis }
      aside select:enabled:hover { background:var(--field) }
      aside input { text-align:left; padding:8px; margin-top:6px; background:var(--field); color:var(--text) }
      aside[data-loading]:not([hidden]) { display:flex; align-items:center; gap:10px; width:max-content; max-width:var(--available); padding:11px 15px; border-radius:14px }
      aside[data-loading]::before { content:""; flex:none; width:12px; height:12px; border-radius:50%; border:2px solid var(--line); border-top-color:var(--signal) }
      @media(prefers-reduced-motion:no-preference) {
        aside { animation:unfold .22s var(--ease) }
        aside[data-loading]::before { animation:turn .75s linear infinite }
      }
      @keyframes unfold { from { opacity:0; transform:translateY(-4px) scale(.96) } }
      @keyframes turn { to { transform:rotate(360deg) } }
      @media(prefers-reduced-motion:reduce) { * { transition:none!important } }
    </style>
    <div id="split"><button id="cast" type="button" aria-label="Cast this video · Shift-click for options" title="Cast this video · Shift-click for options">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/>
        <path d="m12 13 6 8H6z" fill="currentColor"/>
      </svg>
      <span id="device">Cast</span>
    </button><button type="button" id="arrow" title="Subtitles, quality and device" aria-label="Cast settings" aria-controls="panel" aria-expanded="false">
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button></div><aside id="panel" aria-label="Cast options" aria-live="polite" hidden></aside>`;
  const button = root.querySelector("button");
  const panel = root.querySelector("aside");
  const arrow = root.querySelector("#arrow");
  const device = root.querySelector("#device");
  const preferences = new WeakMap();
  let busy = false, panelTimer, revision = 0, lastStatus = 0;
  let video, pointer, pending = false;
  let videos = [];
  // Resource Timing's default buffer fills quickly on long videos.
  globalThis.flixerResources = [];
  new PerformanceObserver(list => {
    if (!videos.some(v => v.isConnected && v.currentSrc.startsWith("blob:"))) return;
    const recent = globalThis.flixerResources;
    for (const {name, startTime, initiatorType} of list.getEntries()) {
      if (["fetch", "xmlhttprequest", "video"].includes(initiatorType)) recent.push({name, startTime});
    }
    if (recent.length > 128) recent.splice(0, recent.length - 128);
  }).observe({type:"resource"});
  const loads = new WeakMap();
  document.addEventListener("loadstart", event => {
    if (event.target instanceof HTMLVideoElement) {
      loads.set(event.target, Date.now());
      if (event.target === video && !panel.hidden) dismiss();
    }
  }, true);
  let hideTimer;

  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(update);
  }

  const observer = new ResizeObserver(schedule);
  function update() {
    pending = false;
    const fullscreen = document.fullscreenElement;
    const hovered = pointer && videos.find(candidate => {
      if (!candidate.isConnected || (fullscreen && !fullscreen.contains(candidate))) return false;
      const bounds = candidate.getBoundingClientRect();
      return bounds.width >= 180 && bounds.height >= 100 &&
        pointer.x >= bounds.left && pointer.x <= bounds.right &&
        pointer.y >= bounds.top && pointer.y <= bounds.bottom;
    });
    if (!panel.hidden && !video?.isConnected) dismiss();
    const candidate = !panel.hidden && video?.isConnected ? video : hovered || (video?.isConnected ? video : null) ||
      videos.find(item => item.isConnected && !item.paused);
    const bounds = candidate?.getBoundingClientRect();
    const visible = bounds && bounds.width >= 180 && bounds.height >= 100 &&
      bounds.left < innerWidth - 50 && bounds.right > 50 &&
      bounds.top < innerHeight - 50 && bounds.bottom > Math.max(50, bounds.top + 50) &&
      (!fullscreen || fullscreen !== candidate && fullscreen.contains(candidate));
    if (!visible) {
      host.style.display = "none";
      return;
    }
    if (video !== candidate) {
      observer.disconnect();
      observer.observe(candidate);
      video = candidate;
    }
    const parent = fullscreen || document.documentElement;
    if (host.parentNode !== parent) parent.append(host);
    host.style.display = "block";
    host.style.right = Math.max(0, innerWidth - bounds.right) + 10 + "px";
    host.style.top = Math.max(0, bounds.top) + 10 + "px";
    host.style.setProperty("--room", Math.max(50, innerHeight - Math.max(0, bounds.top) - 62) + "px");
    host.style.setProperty("--available", Math.max(140, Math.min(innerWidth, bounds.right) - 20) + "px");
    host.toggleAttribute("data-visible", !!hovered || !panel.hidden);
  }

  // The player can be replaced when a playlist advances or a site navigates in place.
  function findVideos() {
    videos = Array.from(document.querySelectorAll("video"));
    schedule();
  }
  function trackPointer(event) {
    if (!videos.length) return;
    pointer = {x: event.clientX, y: event.clientY};
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hidePointer, document.fullscreenElement ? 1200 : 2500);
    schedule();
  }
  document.addEventListener("pointerover", findVideos, true);
  document.addEventListener("pointermove", trackPointer, {passive: true, capture: true});
  function hidePointer() {
    clearTimeout(hideTimer);
    pointer = null;
    schedule();
  }
  document.addEventListener("pointerleave", hidePointer);
  document.addEventListener("play", findVideos, true);
  document.addEventListener("fullscreenchange", () => {
    hidePointer();
    findVideos();
  });
  window.addEventListener("resize", schedule);
  window.addEventListener("scroll", schedule, {passive: true, capture: true});
  function dismiss() {
    revision++;
    host.removeAttribute("data-open");
    arrow.setAttribute("aria-expanded", "false");
    clearTimeout(panelTimer);
    panelTimer = undefined;
    panel.hidden = true;
    panel.removeAttribute("data-loading");
    panel.replaceChildren();
    schedule();
  }

  function show(text, timeout) {
    globalThis.flixerRemoveNotice?.();
    dismiss();
    panel.toggleAttribute("data-loading", text.endsWith("…"));
    panel.textContent = text;
    panel.hidden = false;
    host.setAttribute("data-open", "");
    arrow.setAttribute("aria-expanded", "true");
    panel.scrollTop = 0;
    if (timeout) panelTimer = setTimeout(dismiss, timeout);
  }

  // The confirmation is injected into this same isolated frame by the worker.
  globalThis.flixerConfirmed = () => {
    if (!panel.hidden && panel.hasAttribute("data-loading") && (busy || panelTimer)) dismiss();
    return panel.hidden;
  };

  function option(label, action, detail) {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = label;
    if (detail) {
      const note = document.createElement("small");
      note.textContent = detail;
      item.append(note);
    }
    item.addEventListener("click", event => {
      event.stopPropagation();
      if (event.isTrusted && !busy) action();
    });
    panel.append(item);
    return item;
  }

  function context() {
    const src = video.currentSrc || video.src;
    const loadedAt = loads.get(video);
    let prefs = preferences.get(video);
    if (!prefs || prefs.src !== src || prefs.loadedAt !== loadedAt) {
      prefs = {src, loadedAt};
      preferences.set(video, prefs);
    }
    return prefs;
  }

  function request(action, fields = {}) {
    return {action, ...context(), index:Array.from(document.querySelectorAll("video")).indexOf(video), ...fields};
  }

  function castCurrent() {
    if (!video?.isConnected) return;
    globalThis.flixerClickedVideo = video;
    start(request("quick-cast"));
  }

  function updateReceiver(state) {
    if (!state) return;
    device.textContent = state.name || "Cast";
    host.toggleAttribute("data-active", !!state.casting);
    button.title = state.casting ? "Playback controls" : "Cast to " + (state.name || "device");
    button.setAttribute("aria-label", button.title);
  }

  async function load(action, fields, label, render) {
    const player = video, prefs = context();
    const message = request(action, fields);
    show(label);
    const id = revision;
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (revision !== id || video !== player) return;
      if (context() !== prefs) return dismiss();
      if (!result?.ok) throw new Error(result?.error || "No response from the extension.");
      render(result);
    } catch (error) {
      if (revision !== id) return;
      show(error.message || "Refresh the page and try again.");
      option("Back", menu);
      option("Advanced options", openOptions);
    }
  }

  function row(...children) {
    const line = document.createElement("div");
    line.className = "row";
    line.append(...children);
    panel.append(line);
  }

  function textLine(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    panel.append(element);
    return element;
  }

  function select(label, entries, value, change) {
    const field = textLine("label", label);
    const input = document.createElement("select");
    for (const [key, name] of entries) input.add(new Option(name, key));
    if (entries.some(([key]) => key === value)) input.value = value;
    input.addEventListener("change", () => change?.(input.value));
    field.append(input);
    return input;
  }

  function controls(state) {
    updateReceiver(state);
    if (!state.casting) return show("Playback stopped", 1800);
    show("");
    textLine("strong", state.name || "Playback");
    textLine("small", state.title);
    const control = command => load("player-control", {
      command, selected:state.selected, title:state.title, session:state.session
    }, "Updating playback…", result => {
      controls(result);
      if (command === "toggle" && result.paused === state.paused) {
        const id = revision;
        setTimeout(async () => {
          if (revision !== id) return;
          try {
            const fresh = await chrome.runtime.sendMessage(request("player-status"));
            if (revision === id && fresh?.ok) controls(fresh);
          } catch { /* Leave the last confirmed state visible. */ }
        }, 500);
      }
    });
    const toggle = option(state.paused ? "Resume" : "Pause", () => control("toggle"));
    toggle.disabled = !state.pauseable && !state.paused;
    if (state.seekable) row(option("−10 s", () => control("back")), toggle, option("+10 s", () => control("forward")));
    option("Stop casting", () => control("stop")).className = "stop";
    option("Advanced options", openOptions).className = "link";
  }

  function search(data) {
    show("");
    textLine("strong", "Find subtitles online");
    const providers = data.receiver.catalogs;
    if (!providers.length) {
      textLine("small", "Set up OpenSubtitles or SubDL in Settings first.");
      option("Open Airplay Flixer", openOptions);
    } else {
      const provider = select("Catalog", providers.map(p => [p, p === "subdl" ? "SubDL" : "OpenSubtitles"]));
      const query = document.createElement("input");
      query.type = "search";
      query.maxLength = 200;
      query.value = data.title.slice(0,200);
      textLine("label", "Movie or series · S01E01").append(query);
      const names = new Intl.DisplayNames(["en"], {type:"language"});
      const language = select("Language", ["fr","en","es","de","it","pt","nl","ar","ja","ko","zh","ru"].map(code => [code,names.of(code)]));
      option("Search", () => {
        const catalog = provider.value;
        load("player-search", {catalog, query:query.value.trim(), language:language.value}, "Searching…", ({results}) => {
          show(results.length ? "Select a track to download" : "No results found.");
          option("Back to search", () => search(data));
          for (const result of results) {
            option(result.title, () => load("player-download", {catalog, fileId:result.fileId}, "Downloading subtitles…", downloaded => {
              context().subtitle = downloaded.subtitle;
              menu();
            }), result.release);
          }
        });
      }).className = "primary";
    }
    option("Back", menu);
  }

  function settings(data) {
    const {receiver, subtitles, qualities} = data;
    const prefs = context();
    updateReceiver(receiver);
    show("");
    const devices = receiver.devices.map(d => [d.id,d.name]);
    if (!receiver.selected) devices.unshift(["","Choose a device"]);
    const destination = select("Destination", devices, prefs.destination || receiver.selected, value => {
      prefs.destination = value;
      hint.textContent = value && value !== receiver.selected ? "Casting saves this device as default." : "";
      hint.hidden = !hint.textContent;
    });
    const hint = textLine("small", destination.value && destination.value !== receiver.selected ? "Casting saves this device as default." : "");
    hint.hidden = !hint.textContent;
    if (prefs.destination && !devices.some(([id]) => prefs.destination === id)) delete prefs.destination;
    if (receiver.selected !== "vlc") {
      option("Scan for devices", () => load("player-scan", {}, "Looking for devices…", next => {
        if (next.casting) controls(next);
        else settings({...data,receiver:next});
      })).className = "link";
    }
    const tracks = subtitles.options.map(o => [o.key, o.label]);
    if (!tracks.some(([key]) => key === prefs.subtitle)) delete prefs.subtitle;
    const subtitle = select("Subtitles", tracks, prefs.subtitle ?? subtitles.preferred, value => {
      prefs.subtitle = value;
      save.textContent = "Set as default";
      save.disabled = selected().language === "und";
    });
    if (tracks.length === 2) textLine("small", "No external tracks detected. Enable subtitles in the player or search online.");
    const selected = () => subtitles.options.find(o => o.key === subtitle.value);
    const save = option("Set as default", async () => {
      try {
        await chrome.storage.local.set({defaultSubtitleLanguage:selected().language});
        save.textContent = "Default saved";
      } catch { save.textContent = "Save failed"; }
    });
    save.disabled = selected().language === "und";
    save.className = "link";
    const find = option("Search online", () => search(data));
    find.className = "link";
    row(save, find);
    if (!qualities.includes(prefs.quality)) delete prefs.quality;
    const quality = select("Quality", [["0","Automatic"],...qualities.map(h => [String(h),h+"p"])],
      String(prefs.quality || 0), value => { prefs.quality = Number(value); });
    quality.disabled = !qualities.length;
    const cast = option("Cast now", castCurrent);
    cast.className = "primary";
    option("Advanced options", openOptions).className = "link";
    if (root.activeElement === arrow && arrow.matches(":focus-visible")) destination.focus({preventScroll:true});
  }

  function menu() {
    load("player-menu", {}, "Loading cast options…", data => data.controls ? controls(data.controls) : settings(data));
  }

  arrow.addEventListener("click", event => {
    event.stopPropagation();
    if (!event.isTrusted || busy || !video?.isConnected) return;
    if (panel.hidden) menu();
    else dismiss();
  });
  root.querySelector("#split").addEventListener("pointerenter", async event => {
    if (!event.isTrusted || busy || !video || Date.now() - lastStatus < 4000) return;
    lastStatus = Date.now();
    const id = revision;
    try {
      const result = await chrome.runtime.sendMessage(request("player-status"));
      if (id === revision && result?.ok) updateReceiver(result);
    } catch { /* The full menu will show connection errors. */ }
  });
  panel.addEventListener("keydown", event => {
    if (event.key !== "Escape") event.stopPropagation();
  });

  async function openOptions() {
    dismiss();
    try {
      if ((await chrome.runtime.sendMessage({action:"open-player-popup"}))?.ok) return;
    } catch { /* Extension reloaded. */ }
    show("Open Airplay Flixer from the Chrome toolbar.", 4500);
  }

  async function start(request) {
    busy = true;
    button.setAttribute("aria-busy", "true");
    show("Preparing video…");
    try {
      const id = revision;
      const result = await chrome.runtime.sendMessage(request);
      if (id !== revision) { if (result?.receiver) updateReceiver(result.receiver); return; }
      if (!result?.ok) {
        show(result?.error || "Could not cast this video.", 8000);
        option("Open Airplay Flixer", openOptions);
      } else if (result.controls) {
        controls(result.controls);
      } else if (result.choices) {
        const {choices} = result;
        const showChoices = () => {
          show("Choose a stream");
          for (const choice of choices) {
            const time = choice.duration ? " · " + Math.floor(choice.duration / 60) + " min" : "";
            option((choice.active ? "Recently loaded · " : "") + choice.label,
              () => start({...request, choice:choice.url}), choice.detail + time);
          }
          option("More options", openOptions);
        };
        show("Couldn’t identify the stream. Play a few seconds or skip ahead, then retry.");
        option("Retry detection", () => start(request));
        option("Choose manually (" + choices.length + ")", showChoices);
        option("More options", openOptions);
        panel.querySelector("button")?.focus({preventScroll:true});
      } else if (result.popup) dismiss();
      else {
        updateReceiver(result.receiver);
        if (result.receiver?.confirmed || globalThis.flixerRemoveNotice) dismiss();
        else show("Connecting to " + (result.receiver?.name || "device") + "…", 2000);
      }
    } catch {
      show("Refresh the page and try again.", 4500);
    } finally {
      busy = false;
      button.removeAttribute("aria-busy");
    }
  }

  document.addEventListener("pointerdown", event => {
    if (!busy && !panel.hidden && !event.composedPath().includes(host)) dismiss();
  }, true);
  root.addEventListener("keydown", event => {
    if (event.key === "Escape" && !busy && !panel.hidden) { event.stopPropagation(); dismiss(); arrow.focus(); }
  });
  button.addEventListener("click", event => {
    if (!event.isTrusted || busy) return;
    event.stopPropagation();
    if (event.shiftKey) return openOptions();
    castCurrent();
  });
  findVideos();
})();
