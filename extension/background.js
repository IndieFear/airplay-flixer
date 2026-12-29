import {receiverView, subtitleOptions, fixedVariants} from "./player-menu.js";
import {quickSources, needsChoice, inspectPlayback} from "./quick-cast.js";
import {mediaKind, rank, labelFor, inspectPage, downloadable} from "./detection.js";

import {parseManifest, fetchManifest, describeStream, metadataRank} from "./stream-info.js";

import {fetchArtwork} from "./artwork.js";

import {preferredSubtitle, subtitleSet} from "./subtitles.js";

import {hasCastableVideo, iconPaths} from "./action-state.js";

import {watchUpdates} from "./updates.js";

const HOST = "com.airplay_flixer.companion";
const tabs = new Map();
const ready = chrome.storage.session.get(null).then(saved => {
  for (const [key, value] of Object.entries(saved)) if (key.startsWith("tab-") && Date.now() - value.updated < 6 * 3600 * 1000 && !tabs.has(Number(key.slice(4)))) {
    const id = Number(key.slice(4)); tabs.set(id, value); updateAction(id);
  }
});
const pending = new Set();
const actionStates = new Map();
function updateAction(tabId, detected) {
  const state = tabs.get(tabId);
  const available = detected ?? !!(state?.domVideo || hasCastableVideo(state?.candidates));
  if (actionStates.get(tabId) === available) return;
  actionStates.set(tabId, available);
  Promise.all([
    chrome.action.setIcon({tabId, path: iconPaths(available)}),
    chrome.action.setTitle({tabId, title: available ? "Video stream found · Open to cast" : "Airplay Flixer · No video stream detected"})
  ]).catch(() => {}); // A tab can close between detection and the toolbar update.
}
function stateFor(tabId) {
  if (!tabs.has(tabId)) tabs.set(tabId, {candidates: [], headers: {}, updated: Date.now()});
  return tabs.get(tabId);
}
function persist(tabId) {
  if (pending.has(tabId)) return;
  pending.add(tabId);
  setTimeout(() => {
    pending.delete(tabId);
    const state = tabs.get(tabId);
    if (state) chrome.storage.session.set({[`tab-${tabId}`]: state});
  }, 200);
}
function observe(details, mime = "") {
  if (details.tabId < 0) return;
  const kind = mediaKind(details.url, mime);
  if (!kind) return;
  const state = stateFor(details.tabId);
  const existing = state.candidates.find(item => item.url === details.url);
  if (existing) { existing.kind = kind; existing.seen = Date.now(); existing.requestId = details.requestId; }
  else state.candidates.push({url: details.url, kind, seen: Date.now(), frameId: details.frameId, requestId: details.requestId});
  const observed = existing || state.candidates.at(-1);
  observed.documents ||= {};
  observed.documents[details.frameId] = {id:details.documentId, seen:observed.seen};
  state.candidates = state.candidates.slice(-100);
  state.updated = Date.now();
  persist(details.tabId);
  updateAction(details.tabId);
}
chrome.webRequest.onBeforeRequest.addListener(details => {
  if (details.tabId >= 0 && details.type === "main_frame") {
    tabs.set(details.tabId, {candidates: [], headers: {}, updated: Date.now()});
    updateAction(details.tabId, false);
    chrome.action.setBadgeText({tabId: details.tabId, text: ""});
    chrome.storage.session.remove(`tab-${details.tabId}`);
  }
  observe(details);
}, {urls: ["http://*/*", "https://*/*"]});
function forgetFailedRequest(details) {
  const state = tabs.get(details.tabId);
  if (!state) return;
  const current = state.candidates.find(c => c.url === details.url);
  if (current && current.requestId !== details.requestId) return;
  state.candidates = state.candidates.filter(c => c.url !== details.url);
  if (state.domSources?.includes(details.url)) {
    state.domSources = state.domSources.filter(url => url !== details.url);
    state.domVideo = state.domSources.length > 0;
  }
  persist(details.tabId); updateAction(details.tabId);
}
chrome.webRequest.onHeadersReceived.addListener(details => {
  if (details.statusCode >= 400) { forgetFailedRequest(details); return; }
  observe(details, details.responseHeaders?.find(h => h.name.toLowerCase() === "content-type")?.value || "");
}, {urls: ["http://*/*", "https://*/*"]}, ["responseHeaders"]);
chrome.webRequest.onErrorOccurred.addListener(forgetFailedRequest, {urls: ["http://*/*", "https://*/*"]});
chrome.webRequest.onSendHeaders.addListener(details => {
  if (details.tabId < 0 || !["media", "xmlhttprequest", "other"].includes(details.type)) return;
  const state = stateFor(details.tabId);
  const origin = new URL(details.url).origin;
  const headers = {};
  for (const header of details.requestHeaders || []) if (["referer", "origin", "user-agent", "cookie", "authorization"].includes(header.name.toLowerCase()) && header.value?.length < 16384) headers[header.name] = header.value;
  // Credentials stay in session memory and are forwarded only to relevant media origins.
  if (Object.keys(headers).length) {
    state.headers[origin] = headers;
    const origins = Object.keys(state.headers);
    if (origins.length > 40) delete state.headers[origins[0]];
    if (state.candidates.length) persist(details.tabId);
  }
}, {urls: ["http://*/*", "https://*/*"]}, ["requestHeaders", "extraHeaders"]);
chrome.tabs.onRemoved.addListener(id => { tabs.delete(id); actionStates.delete(id); chrome.storage.session.remove(`tab-${id}`); });

function native(message) {
  return new Promise((resolve, reject) => chrome.runtime.sendNativeMessage(HOST, message, result => {
    if (chrome.runtime.lastError) return reject(new Error("Companion unavailable. Open Airplay Flixer on your Mac and try again."));
    if (!result?.ok) return reject(new Error(result?.error || "The companion did not respond."));
    resolve(result.result);
  }));
}

if (chrome.alarms) watchUpdates(() => native({action:"update_status"}));

const analyses = new WeakMap();
async function enrich(candidates, state, playback = []) {
  const hls = candidates.filter(c => c.kind === "hls").sort((a,b) => rank(b)-rank(a)).slice(0, 12);
  // Four concurrent bounded reads; cache belongs to this tab and its credentials.
  const results = new Map();
  for (const {url, text, hits} of playback) {
    const source = hls.find(c => c.url === url);
    const parsed = source && parseManifest(text, url);
    if (!parsed) continue;
    results.set(url, parsed);
    source.hits = hits;
  }
  let index = 0;
  await Promise.all(Array.from({length: Math.min(4, hls.length)}, async () => {
    while (index < hls.length) {
      const c = hls[index++];
      const key = c.url;
      if (results.has(key)) continue;
      state.manifests ||= {};
      for (const old of Object.keys(state.manifests)) if (!hls.some(item => item.url === old)) delete state.manifests[old];
      let cached = state.manifests[key];
      if (!cached || Date.now() - cached.time > (cached.value ? 300000 : 15000)) {
        let jobs = analyses.get(state);
        if (!jobs) { jobs = new Map(); analyses.set(state, jobs); }
        if (!jobs.has(key)) jobs.set(key, fetchManifest(key, state.headers[new URL(key).origin]).finally(() => jobs.delete(key)));
        cached = {time: Date.now(), value: await jobs.get(key)};
        state.manifests[key] = cached;
      }
      if (cached.value) results.set(key, cached.value);
    }
  }));
  for (const c of candidates) if (results.has(c.url)) c.info = results.get(c.url).info;
  for (const c of candidates) {
    if (c.info?.role === "master") c.variants = results.get(c.url)?.children || [];
  }
  // The parent declaration is authoritative for separate audio and variant quality.
  for (const [parent, result] of results) for (const child of result.children) {
    const c = candidates.find(c => c.url === child.url);
    if (c && c.info?.role !== "master") {
      const duration = c.info?.duration;
      c.info = {...child, parent, duration};
      if (child.role === "video" || child.role === "variant") {
        const master = candidates.find(item => item.url === parent);
        if (master && duration) master.info = {...master.info, duration};
        if (master && c.hits) master.hits = Math.max(master.hits || 0, c.hits);
      }
    }
  }
}

async function inspect(tabId, target) {
  await ready;
  let frames = [];
  try { frames = await chrome.scripting.executeScript({target: {tabId, allFrames: true}, func: inspectPage}); } catch { /* Chrome internal pages cannot be inspected. */ }
  const videos = frames.flatMap(frame => (frame.result?.videos || []).map(video => ({...video, frameId: frame.frameId, title: frame.result.title, mediaTitle: frame.result.mediaTitle})));
  videos.sort((a, b) => Number(b.playing) - Number(a.playing) || b.area - a.area);
  const video = target ? videos.find(v => v.frameId === target.frameId && v.index === target.index) : videos[0];
  if (target) {
    const frame = frames.find(f => f.frameId === target.frameId);
    if (!video || video.src !== target.src || frame.documentId !== target.documentId) throw new Error("Video changed. Try again.");
    if (video.protected) throw new Error("Protected video cannot be cast.");
  }
  const candidates = stateFor(tabId).candidates.filter(c => !target ||
    c.documents?.[target.frameId]?.id === target.documentId)
    .map(c => target ? {...c, frameId:target.frameId, seen:c.documents[target.frameId].seen} : {...c});
  for (const item of target ? [video] : videos) for (const url of [item.src, ...item.sources]) {
    if (!url?.startsWith("http")) continue;
    const existing = candidates.find(c => c.url === url);
    if (existing) existing.fromVideo = true;
    else candidates.push({url, kind: mediaKind(url) || "mp4", fromVideo: true, frameId: item.frameId});
  }
  if (!target || !/^https?:/.test(video.src) || candidates.some(c => c.url === video.src && c.kind === "hls")) {
    let playback = [];
    if (target && video.src.startsWith("blob:")) {
      const urls = candidates.filter(c => c.kind === "hls").sort((a,b) => rank(b)-rank(a)).slice(0,12).map(c => c.url);
      if (urls.length > 1) {
        const [frame] = await chrome.scripting.executeScript({
          target:{tabId, documentIds:[target.documentId]}, func:inspectPlayback, args:[urls, target.loadedAt]
        }).catch(() => []);
        if (Array.isArray(frame?.result)) playback = frame.result;
      }
    }
    await enrich(candidates, stateFor(tabId), playback);
  }
  const score = candidate => rank(candidate) + metadataRank(candidate.info) + (video && candidate.frameId === video.frameId ? 30 : 0);
  const sources = candidates.filter(c => !c.kind.startsWith("subtitle") && c.info?.role !== "subtitle")
    .sort((a, b) => score(b) - score(a) || b.seen - a.seen)
    .map(c => {
      const player = videos.find(v => v.src === c.url);
      return {...c, ...describeStream(c, player?.height)};
    });
  const labelCounts = new Map();
  for (const source of sources) labelCounts.set(source.label, (labelCounts.get(source.label) || 0) + 1);
  const duplicates = new Map();
  for (const source of sources) {
    if (labelCounts.get(source.label) < 2) continue;
    const number = (duplicates.get(source.label) || 0) + 1;
    duplicates.set(source.label, number);
    source.label += ` · #${number}`;
  }
  const state = stateFor(tabId);
  state.domSources = videos.flatMap(v => [v.src, ...v.sources]).filter(url => /^https?:/.test(url || "") && ['hls','mp4','mkv','webm'].includes(mediaKind(url) || "mp4"));
  state.domVideo = state.domSources.length > 0;
  state.updated = Date.now();
  updateAction(tabId, state.domVideo || hasCastableVideo(sources));
  persist(tabId);
  const importTitle = frames.find(f => f.frameId === 0)?.result?.title || video?.title || "";
  if (state.importTitle && state.importTitle !== importTitle) state.imported = [];
  state.importTitle = importTitle;
  const subtitles = [...(state.imported || []), ...(video?.tracks || [])];
  for (const item of candidates.filter(c => c.kind === "subtitle")) if (!subtitles.some(t => t.url === item.url)) subtitles.push({url: item.url, label: labelFor(item.url, subtitles.length), language: /(?:^|[\/_.-])(fr|fra|fre)(?:[\/_.-]|$)/i.test(item.url) ? "fr" : "und"});
  const artwork = [...new Set([...(frames.find(f => f.frameId === 0)?.result?.artwork || []), ...(frames.find(f => f.frameId === video?.frameId)?.result?.artwork || [])])].slice(0,3);
  return {video, videos, sources, subtitles, artwork, recommendedSubtitle: state.imported?.length ? 0 : null, title: video?.mediaTitle || frames.find(f => f.frameId === 0)?.result?.mediaTitle || frames.find(f => f.frameId === 0)?.result?.title || video?.title || frames[0]?.result?.title || "Web video"};
}

let latestCast;

async function cast(tabId, url, subtitle, subtitleOffset = 0, dlnaSubtitleMode = "auto") {
  if (typeof subtitleOffset !== "number" || !Number.isFinite(subtitleOffset) || Math.abs(subtitleOffset) > 600) throw new Error("Invalid subtitle offset.");
  const page = await inspect(tabId);
  const source = page.sources.find(item => item.url === url) || (!url ? page.sources[0] : null);
  if (!source) throw new Error("No stream detected. Reload the page and play the video before casting.");
  const video = page.videos.find(v => v.src === source.url || v.sources.includes(source.url)) || page.videos.find(v => v.frameId === source.frameId) || page.video;
  return sendCast(tabId, page, video, source, subtitle, subtitleOffset, dlnaSubtitleMode);
}

async function playerAction(message, sender) {
  const tabId = sender.tab.id;
  const status = await native({action:"status"});
  if (message.action === "player-status") return receiverView(status);
  if (message.action === "player-scan") return receiverView(await native({action:"scan"}));
  if (["player-search","player-download"].includes(message.action)) {
    const prefix = message.catalog === "opensubtitles" ? "os" : message.catalog === "subdl" ? "sd" : null;
    if (!prefix || !status[message.catalog]?.configured) throw new Error("Configure a subtitle catalog in Settings.");
    const state = stateFor(tabId);
    const key = JSON.stringify([sender.documentId, message.index, message.src, prefix]);
    if (message.action === "player-search") {
      const {query, language} = message;
      if (typeof query !== "string" || query.length > 200 || typeof language !== "string") throw new Error("Invalid search.");
      const episode = query.match(/\bS(\d{1,3})E(\d{1,3})\b/i);
      const data = await native({action:prefix+"_search", query:episode ? query.slice(0,episode.index).trim() : query,
        language, type:episode ? "episode" : "movie", season_number:Number(episode?.[1] || 1), episode_number:Number(episode?.[2] || 1), page:1});
      const results = data.results.slice(0,20).map(({fileId,title,release,filename}) => ({fileId,title,release:release || filename}));
      state.search = {key, ids:results.map(r => r.fileId)};
      persist(tabId);
      return {results};
    }
    if (state.search?.key !== key || !state.search.ids.includes(message.fileId)) throw new Error("Search again before downloading.");
    const {track} = await native({action:prefix+"_download", fileId:message.fileId});
    state.playerTrack = {documentId:sender.documentId, index:message.index, src:message.src, track};
    persist(tabId);
    return {subtitle:subtitleOptions([track]).options[2].key};
  }
  if (message.action === "player-control") {
    const {command, session, selected, title} = message;
    if (!status.casting || status.selected !== selected || (status.subtitleSession || null) !== session ||
        status.title !== title) throw new Error("Playback changed. Open the controls again.");
    let request;
    if (command === "toggle" && (status.pauseable !== false || status.paused)) request = {action:"toggle"};
    if (command === "stop") request = {action:"stop"};
    if (["back","forward"].includes(command) && status.duration > 0 && status.seekable !== false) {
      request = {action:"seek", position:Math.min(status.duration, Math.max(0, (status.position || 0) + (command === "back" ? -10 : 10)))};
    }
    if (!request) throw new Error("Control unavailable.");
    const result = await native(request);
    if (command === "stop") {
      latestCast = undefined;
      chrome.action.setBadgeText({tabId, text:""});
    }
    return receiverView(result);
  }
  return quickCast(message, sender, status);
}

async function quickCast(message, sender, status) {
  const tabId = sender.tab.id;
  const target = {frameId:sender.frameId, documentId:sender.documentId, index:message.index, src:message.src, loadedAt:message.loadedAt};
  if (status.casting) return {controls:receiverView(status)};
  const page = await inspect(tabId, target);
  const video = page.video;
  const choices = quickSources(video, page.videos, page.sources);
  const imported = stateFor(tabId).playerTrack;
  if (imported && imported.documentId === target.documentId && imported.index === target.index && imported.src === target.src) {
    page.subtitles.unshift(imported.track);
  }
  const {defaultSubtitleLanguage:preference} = await chrome.storage.local.get("defaultSubtitleLanguage");
  const subtitles = subtitleOptions(page.subtitles, preference);
  if (message.action === "player-menu") {
    const variants = choices.length === 1 ? fixedVariants(choices[0]) : [];
    return {receiver:receiverView(status), subtitles, title:page.title,
      qualities:[...new Set(variants.map(v => v.height))]};
  }
  if (!choices.length) throw new Error("No suitable stream. Play the video or open the extension.");
  if (!status.selected && !message.destination) {
    await chrome.action.openPopup({windowId:sender.tab.windowId});
    return {popup:true};
  }
  if (!message.choice && needsChoice(video, page.videos, choices, message.loadedAt)) {
    return {choices:choices.map(s => ({
      active:!!s.hits,
      url:s.url, label:s.label, duration:s.info?.duration,
      detail:new URL(s.url).hostname + " · " + labelFor(s.url, 0)
    }))};
  }
  let source = message.choice ? choices.find(s => s.url === message.choice) : choices[0];
  if (!source) throw new Error("Source changed. Try again.");
  if (message.quality) {
    const variant = fixedVariants(source).find(v => v.height === message.quality);
    if (!variant) throw new Error("Quality unavailable. Choose Automatic.");
    source = {url:variant.url, kind:"hls", label:variant.height + "p"};
  }
  const option = subtitles.options.find(o => o.key === (message.subtitle ?? subtitles.preferred));
  if (!option) throw new Error("Subtitle track changed. Choose it again.");
  if (message.destination && message.destination !== status.selected) {
    if (!status.devices?.some(d => d.id === message.destination && d.canCast !== false)) throw new Error("Device unavailable. Scan again.");
    status = await native({action:"select", id:message.destination});
  }
  const result = await sendCast(tabId, page, video, source, option.index ?? option.key, 0, "auto", status, target);
  return {started:true, receiver:receiverView(result)};
}

async function sendCast(tabId, page, video, source, subtitle, subtitleOffset, dlnaSubtitleMode, status, target) {
  subtitle ??= preferredSubtitle(page.subtitles, (await chrome.storage.local.get("defaultSubtitleLanguage")).defaultSubtitleLanguage);
  const selected = subtitleSet(page.subtitles, subtitle === "auto" && page.recommendedSubtitle != null ? page.recommendedSubtitle : subtitle);
  const track = selected.primary;
  if (track && !track.off) track.offset = subtitleOffset;
  const relevantOrigins = new Set([source.url, ...selected.tracks.map(t => t.url)].filter(Boolean).map(value => new URL(value).origin));
  const headersByOrigin = Object.fromEntries(Object.entries(stateFor(tabId).headers).filter(([origin]) => relevantOrigins.has(origin)));
  const media = {url:source.url, kind:source.kind, title:page.title, position:video?.position || 0, duration:video?.duration || 0, subtitle:track, subtitles:selected.tracks, headersByOrigin, dlnaSubtitleMode};
  if ((status || await native({action:"status"})).selectedProtocol !== "dlna") media.artwork = await fetchArtwork(page.artwork);
  if (new TextEncoder().encode(JSON.stringify(media)).length > 850000) delete media.artwork;
  if (new TextEncoder().encode(JSON.stringify(media)).length > 850000) throw new Error('These subtitle tracks are too large to send together. Choose another language or turn off external subtitles.');
  if (target) {
    const [check] = await chrome.scripting.executeScript({
      target:{tabId, documentIds:[target.documentId]},
      func: (index, src) => {
        const player = document.querySelectorAll("video")[index];
        return player && player === globalThis.flixerClickedVideo && !player.mediaKeys &&
          (player.currentSrc || player.src) === src ? player.currentTime : null;
      },
      args:[video.index, video.src]
    });
    if (!Number.isFinite(check?.result)) throw new Error("Video changed. Try again.");
    media.position = check.result;
    video.documentId = target.documentId;
  }
  const attempt = latestCast = Symbol();
  const result = await native({action:"cast", media});
  chrome.action.setBadgeText({tabId, text: "TV"});
  chrome.action.setBadgeBackgroundColor({tabId, color: "#bb390f"});
  confirmAndPause(tabId, video, result, source, track, attempt).catch(() => {});
  return result;
}

async function confirmAndPause(tabId, video, castState, source, track, attempt) {
  if (!video) return;
  let state = castState;
  for (let poll = 0; poll < 40 && latestCast === attempt; poll++) {
    if (!state.casting || state.title !== castState.title || state.selected !== castState.selected ||
        state.subtitleSession !== castState.subtitleSession) return;
    if (state.confirmed) {
      const protocol = state.selectedProtocol === "vlc" ? "Local" : state.selectedProtocol === "dlna" ? "DLNA" : "AirPlay";
      const stream = state.stream;
      const rate = stream?.segmentBitrate ?? stream?.declaredBitrate;
      const height = stream?.height || source.info?.height;
      const picture = height ? (stream?.height || source.info?.role !== "master" ? "" : "Up to ") + height + "p" : source.kind.toUpperCase();
      const subtitles = track?.language && track.language !== "und" ? "CC " + track.language.toUpperCase() : "";
      const heading = "Casting to " + (state.selectedName || "your device");
      const details = [state.title || "Web video", protocol, picture, rate ? (rate / 1e6).toFixed(1) + " Mb/s" : "", subtitles].filter(Boolean);
      const {theme} = await chrome.storage.local.get("theme").catch(() => ({}));
      if (latestCast !== attempt) return;
      await chrome.scripting.executeScript({
        target: video.documentId ? {tabId, documentIds:[video.documentId]} : {tabId, frameIds: [video.frameId]},
        func: showCastNotice,
        args: [video.index, video.src, heading, details, theme || "system", !!video.documentId]
      });
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
    if (latestCast !== attempt) return;
    state = await native({action: "status"});
  }
}

// Serialized by Chrome and run inside the frame that owns the video.
function showCastNotice(index, originalSource, heading, details, theme, clicked) {
  const current = document.querySelectorAll("video")[index];
  if (!current || (clicked && current !== globalThis.flixerClickedVideo) || (current.currentSrc || current.src) !== originalSource) return;
  globalThis.flixerRemoveNotice?.();
  current.pause();

  const fullscreen = document.fullscreenElement;
  if (fullscreen === current || globalThis.flixerConfirmed?.() === false) return;
  const toast = document.createElement("div");
  toast.className = "flixer-surface";
  toast.dataset.theme = theme;
  toast.style.cssText = "position:fixed;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none";
  const root = toast.attachShadow({mode: "closed"});
  // Only the static shell is HTML. Titles, device names and track names are untrusted.
  root.innerHTML = `
    <style>
      section {
        display:flex; align-items:center; gap:13px; overflow:hidden; position:relative;
        background:color-mix(in srgb,var(--surface,#18181a) 91%,transparent);
        backdrop-filter:blur(26px) saturate(135%); color:var(--text,#fff);
        box-shadow:0 2px 6px #0001,0 12px 40px #0004; padding:14px 16px;
        border:1px solid var(--line,#ffffff26); border-radius:18px;
        font:13px/1.35 var(--font-ui,system-ui),sans-serif; text-align:left; direction:ltr;
      }
      svg { flex:none; width:27px; height:27px; color:var(--text,#fff) }
      div { min-width:0 }
      span,strong,small { display:block; white-space:nowrap; text-overflow:ellipsis; overflow:hidden }
      span { font-size:12px; font-weight:550; color:var(--accent,#ff9065) }
      strong { font-size:15px; font-weight:640; letter-spacing:-.3px; margin:2px 0 }
      small { color:var(--muted,#c0c0c0); font-size:11.5px; font-variant-numeric:tabular-nums }
      @media(prefers-reduced-motion:no-preference) {
        section { animation:enter .34s cubic-bezier(.15,.83,.3,1) both,leave .24s 4.75s ease-in forwards }
        section::after { content:""; position:absolute; inset:auto 0 0; height:2px; background:var(--signal,#ff622b); transform-origin:left; animation:expire 4.9s linear forwards }
        svg path:last-child { animation:lift .46s .08s cubic-bezier(.2,.8,.2,1) both }
      }
      @keyframes enter { from { opacity:0; transform:translateY(12px) scale(.97) } }
      @keyframes leave { to { opacity:0; transform:translateY(6px) } }
      @keyframes expire { to { transform:scaleX(0) } }
      @keyframes lift { from { opacity:0; transform:translateY(5px) } }
    </style>
    <section role="status">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-1"/>
        <path d="m12 13 6 8H6z" fill="#ff622b" stroke="#ff622b"/>
      </svg>
      <div><span></span><strong></strong><small></small></div>
    </section>`;
  root.querySelector("span").textContent = heading;
  root.querySelector("strong").textContent = details[0];
  root.querySelector("small").textContent = details.slice(1).join(" · ");
  const reposition = () => {
    if (!current.isConnected || !toast.isConnected) return remove();
    const bounds = current.getBoundingClientRect();
    const left = Math.max(0, bounds.left);
    const top = Math.max(0, bounds.top);
    const width = Math.min(innerWidth, bounds.right) - left;
    const height = Math.min(innerHeight, bounds.bottom) - top;
    const size = Math.min(width - 24, 354);
    toast.style.display = width >= 176 && height >= 108 ? "block" : "none";
    toast.style.left = `${left + (width - size) / 2}px`;
    toast.style.width = `${size}px`;
    toast.style.top = `${top + Math.max(6, height - toast.offsetHeight - Math.min(68,height * .16))}px`;
  };
  const remove = () => {
    window.removeEventListener("scroll", reposition, true);
    window.removeEventListener("resize", reposition);
    document.removeEventListener("fullscreenchange", remove);
    current.removeEventListener("play", remove);
    toast.remove();
    if (globalThis.flixerRemoveNotice === remove) delete globalThis.flixerRemoveNotice;
  };
  globalThis.flixerRemoveNotice = remove;
  (fullscreen || document.documentElement).append(toast);
  window.addEventListener("scroll", reposition, {capture: true, passive: true});
  window.addEventListener("resize", reposition);
  document.addEventListener("fullscreenchange", remove);
  current.addEventListener("play", remove);
  reposition();
  setTimeout(remove, 5000);
}

const probeKinds = new Set(["hls", "mp4", "mkv", "webm"]);
const probeJobs = new WeakSet();
let probeQueue = Promise.resolve();

function probeSnapshot(state) {
  return (state?.sourceProbes || []).map(({url, kind, metadata, result}) => ({url, kind, metadata, result}));
}

async function sourceProbes(tabId, sources) {
  await ready;
  const state = tabs.get(tabId);
  if (!state || !sources) return probeSnapshot(state);
  const previous = new Map((state.sourceProbes || []).map(entry => [entry.url, entry]));
  const detected = new Set([...state.candidates.map(c => c.url), ...(state.domSources || [])]);
  state.sourceProbes = sources.filter(source => probeKinds.has(source.kind) && detected.has(source.url))
    .map(({url, kind, info}) => {
      const metadata = JSON.stringify(info ?? null);
      const entry = previous.get(url);
      return entry?.kind === kind && entry.metadata === metadata ? entry : {url, kind, metadata};
    });
  persist(tabId);
  for (const entry of state.sourceProbes) {
    if (entry.result !== undefined || probeJobs.has(entry)) continue;
    probeJobs.add(entry);
    probeQueue = probeQueue.then(async () => {
      try {
        if (tabs.get(tabId) !== state || !state.sourceProbes.includes(entry)) return;
        const children = state.manifests?.[entry.url]?.value?.children || [];
        const origins = new Set([entry.url, ...children.map(child => child.url)].map(value => new URL(value).origin));
        const headersByOrigin = Object.fromEntries(Object.entries(state.headers).filter(([origin]) => origins.has(origin)));
        entry.result = await native({action:"source_analyze", media:{url:entry.url, kind:entry.kind, headersByOrigin}});
      } catch {
        entry.result = null;
      } finally {
        probeJobs.delete(entry);
        if (tabs.get(tabId) === state) persist(tabId);
      }
    });
  }
  return probeSnapshot(state);
}

async function downloadVideo(tabId, url, subtitle) {
  const page = await inspect(tabId);
  const source = page.sources.find(item => item.url === url);
  if (!downloadable(source)) throw new Error("Choose an HLS, MP4, MKV or WebM video source.");
  const video = page.videos.find(v => v.src === url || v.sources.includes(url)) || page.videos.find(v => v.frameId === source.frameId);
  if (video?.protected) throw new Error("This player uses DRM protection.");
  const selection = subtitle === "auto" && page.recommendedSubtitle != null ? page.recommendedSubtitle : subtitle;
  const track = subtitleSet(page.subtitles, selection).primary;
  const selected = track || (subtitle === "auto" && page.subtitles.length ? subtitleSet(page.subtitles, 0).primary : null);
  const state = stateFor(tabId);
  const children = state.manifests?.[source.url]?.value?.children || [];
  const origins = new Set([source.url, selected?.url, ...children.map(child => child.url)].filter(Boolean).map(value => new URL(value).origin));
  const headersByOrigin = Object.fromEntries(Object.entries(state.headers).filter(([origin]) => origins.has(origin)));
  const media = {url:source.url, kind:source.kind, title:page.title, headersByOrigin, ...(selected && !selected.off ? {subtitle:selected} : {})};
  return native({action:"video_download_start", media});
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (sender.tab) {
    if (!sender.tab.active || !/^https?:/.test(sender.url || "")) return;
    if (["quick-cast","player-menu","player-status","player-control","player-scan","player-search","player-download"].includes(message?.action) && Number.isInteger(sender.frameId) && sender.documentId &&
        Number.isInteger(message.index) && message.index >= 0 && typeof message.src === "string") {
      playerAction(message, sender).then(result => respond({ok:true, ...result}),
        error => respond({ok:false, error:error.message}));
      return true;
    }
    if (message?.action !== "open-player-popup" || !chrome.action.openPopup) return;
    chrome.action.openPopup({windowId: sender.tab.windowId}).then(
      () => respond({ok: true}),
      () => respond({ok: false})
    );
    return true;
  }
  if (!sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  (async () => {
    if (message.action === "inspect") return inspect(message.tabId);
    if (message.action === "source_probes") return sourceProbes(message.tabId, message.sources);
    if (["os_download","sd_download"].includes(message.action)) {
      const before = stateFor(message.tabId);
      const title = (await inspect(message.tabId)).title;
      const result = await native({action:message.action, fileId:message.fileId});
      const current = stateFor(message.tabId);
      if (current !== before || (await inspect(message.tabId)).title !== title) throw new Error("The page changed during the download. Search again.");
      current.imported = [result.track, ...(current.imported || []).filter(t => (t.provider !== result.track.provider || t.fileId !== result.track.fileId))].slice(0,3);
      persist(message.tabId);
      return {...result, page:await inspect(message.tabId)};
    }
    if (message.action === "cast") return cast(message.tabId, message.url, message.subtitle, message.subtitleOffset, message.dlnaSubtitleMode);
    if (message.action === "video_download_start") return downloadVideo(message.tabId, message.url, message.subtitle ?? "off");
    if (message.action === "video_download_cancel") return native({action:"video_download_cancel"});
    if (["sd_configure", "sd_search", "sd_apply", "os_configure", "os_search", "os_apply", "status", "scan", "select", "pair_begin", "pair_finish", "pair_cancel", "pair_forget", "toggle", "stop", "seek", "subtitle_sync", "subtitle_auto_start", "subtitle_auto_cancel"].includes(message.action)) {
      if (message.action === 'subtitle_auto_start' && (typeof message.session !== 'string' || !Number.isInteger(message.index) || message.index < 0)) throw new Error('Invalid subtitle track.');
      if (message.action === 'subtitle_sync' && (typeof message.offset !== 'number' || !Number.isFinite(message.offset) || Math.abs(message.offset) > 600 || !Number.isInteger(message.index) || typeof message.session !== 'string')) throw new Error('Invalid subtitle setting.');
      if (message.action === 'seek' && (typeof message.position !== 'number' || !Number.isFinite(message.position) || message.position < 0)) throw new Error('Invalid playback position.');
      const result = await native(message);
      if (message.action === "stop") {
        latestCast = undefined;
        if (message.tabId) chrome.action.setBadgeText({tabId: message.tabId, text: ""});
      }
      return result;
    }
    throw new Error("Unknown command.");
  })().then(result => respond({ok: true, result}), error => respond({ok: false, error: error.message}));
  return true;
});
chrome.commands.onCommand.addListener(async command => {
  if (command !== "cast-current") return;
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (!tab?.id) return;
  try { await cast(tab.id); } catch {
    chrome.action.setBadgeText({tabId: tab.id, text: "!"});
    chrome.action.setBadgeBackgroundColor({tabId: tab.id, color: "#b42318"});
  }
});
