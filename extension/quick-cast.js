import {hasCastableVideo} from "./action-state.js";

function playable(source) {
  return hasCastableVideo([source]) && source.info?.audio !== false &&
    !/(?:^|[\/_.-])(?:ads?|advertisement|trailer|teaser|promo)(?:[\/_.-]|$)/i.test(new URL(source.url).pathname);
}

function durationMatches(video, source) {
  return Math.abs(source.info.duration - video.duration) <= Math.max(2, video.duration * .002);
}

export function needsChoice(video, videos, choices, loadedAt) {
  if (choices.length !== 1) return true;
  if (!video.src.startsWith("blob:")) return false;
  const source = choices[0];
  if (source.info?.duration && video.duration && !durationMatches(video, source)) return true;
  // A previous episode can remain in the request history of a single-page app.
  // Allow the playlist to be fetched shortly before the blob is attached.
  if (!source.hits && source.seen < loadedAt - 10000) return true;
  return videos.some(v => v.frameId === video.frameId && v.index !== video.index && v.src?.startsWith("blob:"));
}

// A master and its renditions are one choice, even with separate audio.
export function quickSources(video, videos, sources) {
  const local = sources.filter(s => s.frameId === video.frameId);
  const parents = new Map(local.filter(playable).map(s => [s.url, s]));
  const root = s => parents.get(s.info?.parent) || s;
  if (/^https?:/.test(video.src)) {
    const exact = local.find(s => s.url === video.src);
    return exact && playable(root(exact)) ? [root(exact)] : [];
  }
  if (!video.src.startsWith("blob:")) return [];

  const others = new Set();
  for (const other of videos) {
    if (other.frameId !== video.frameId || other.index === video.index) continue;
    for (const url of [other.src, ...other.sources]) {
      others.add(url);
      const match = local.find(s => s.url === url);
      if (match) others.add(root(match).url);
    }
  }
  let choices = local.filter(s => playable(s) && root(s) === s && !others.has(s.url));
  // Only complete VOD playlists provide comparable durations. A live window
  // or unknown duration cannot rule out a competing source.
  if (video.duration > 0) {
    const matches = choices.filter(s => s.info?.duration > 0 && durationMatches(video, s));
    if (matches.length) choices = choices.filter(s => !s.info?.duration || matches.includes(s));
  }
  const active = choices.filter(s => s.hits > 0);
  if (active.length === 1 && active[0].hits >= 2 && active[0].info?.role === "master" &&
      video.duration > 0 && active[0].info.duration && durationMatches(video, active[0])) return active;
  return choices.sort((a,b) => (b.hits || 0) - (a.hits || 0));
}

// Runs in the extension's isolated world in the clicked document. Some CDNs
// allow the player's origin to read playlists but reject extension requests.
export async function inspectPlayback(urls, loadedAt) {
  const cutoff = Math.max(loadedAt || 0, Date.now() - 45000);
  const recent = new Set([...performance.getEntriesByType("resource"), ...(globalThis.flixerResources || [])]
    .filter(e => performance.timeOrigin + e.startTime >= cutoff).map(e => e.name));
  const results = [];
  let index = 0;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  async function read(url) {
    let reader;
    try {
      const response = await fetch(url, {signal:controller.signal, credentials:"same-origin", redirect:"error"});
      if (!response.ok || !response.body) return;
      reader = response.body.getReader();
      const decoder = new TextDecoder();
      let text = "", size = 0;
      while (true) {
        const {value,done} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 512000) return;
        text += decoder.decode(value, {stream:true});
      }
      text += decoder.decode();
      if (!text.trimStart().startsWith("#EXTM3U")) return;
      const hits = new Set();
      if (text.includes("#EXTINF:") && !text.includes("#EXT-X-STREAM-INF:")) {
        for (const line of text.split(/\r?\n/)) {
          const path = line.trim();
          if (!path || path.startsWith("#")) continue;
          const segment = new URL(path, url).href;
          if (recent.has(segment)) hits.add(segment);
        }
      }
      results.push({url, text, hits:hits.size});
    } catch { /* The background reader may still have access. */ }
    finally { if (reader) await reader.cancel().catch(() => {}); }
  }
  try {
    await Promise.all(Array.from({length:Math.min(4, urls.length)}, async () => {
      while (index < urls.length && !controller.signal.aborted) await read(urls[index++]);
    }));
    return results;
  } finally { clearTimeout(timer); }
}
