import test from "node:test";
import assert from "node:assert/strict";
import {quickSources, needsChoice} from "../extension/quick-cast.js";
import {parseManifest} from "../extension/stream-info.js";

const video = {frameId:2, index:0, src:"blob:https://page.example/id", duration:3600};
const stream = (name, info) => ({frameId:2, url:"https://cdn.example/" + name + ".m3u8", kind:"hls", info});
const main = stream("main", {role:"master", audio:true});
const child = stream("1080", {parent:main.url, audio:false, externalAudio:true});
const other = stream("other");
const choose = (...sources) => quickSources(video, [video], sources);

test("one adaptive choice covers separate audio and all known variants", () => {
  const sources = [child, main, stream("720", {parent:main.url}), stream("sound", {role:"audio"})];
  assert.deepEqual(choose(...sources), [main]);
  assert.deepEqual(quickSources({...video,src:child.url}, [], [other,...sources]), [main]);
});

test("exclude other frames, ads, trailers, audio, silent tracks and other players", () => {
  const sources = [main, other, {...stream("different"),frameId:1}, stream("ads/index"),
    stream("trailer"), stream("preview"), stream("audio/index"), stream("silent",{audio:false})];
  assert.deepEqual(quickSources(video, [video,{...video,index:1,src:other.url,sources:[]}], sources), [main]);
  assert.deepEqual(quickSources({...video,src:"https://cdn.example/lost.mp4"}, [], sources), []);
});

test("only complete playlists can distinguish films by duration", () => {
  const playlist = "#EXTM3U\n#EXTINF:1800.5,\na.ts\n#EXTINF:1799,\nb.ts\n";
  const film = stream("film",parseManifest(playlist+"#EXT-X-ENDLIST",main.url).info);
  const live = stream("live",parseManifest(playlist,main.url).info);
  const short = stream("short",{duration:60});
  assert.equal(film.info.duration,3599.5);
  assert.equal(live.info.duration,undefined);
  assert.deepEqual(choose(short,film),[film]);
  assert.deepEqual(choose(short,film,live),[film,live]);
  assert.deepEqual(choose(main,other),[main,other]);
});

test("ambiguous blobs need confirmation even with one stale or mismatched candidate", () => {
  const prior = {...main,seen:10000};
  assert.equal(needsChoice(video,[video],[prior],90000),true);
  assert.equal(needsChoice(video,[video],[prior],13000),false);
  assert.equal(needsChoice(video,[video],[stream("wrong",{duration:120})]),true);
  assert.equal(needsChoice(video,[video,{...video,index:1}],[main]),true);
  assert.equal(needsChoice({...video,src:main.url},[video],[prior],90000),false);
});
