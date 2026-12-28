import test from "node:test";
import assert from "node:assert/strict";

const event = () => ({listeners: [], addListener(fn) { this.listeners.push(fn); }});
const nativeCalls = [];
const iconCalls = [], titleCalls = [];
const extensionId = "aoebnkjhmejafecljmmpmofdgpmjgmib";
const requestHeaders = event(), beforeRequest = event(), responseHeaders = event(), onMessage = event(), requestErrors = event();
globalThis.chrome = {
  storage: {session: {get: async () => ({}), set: async () => {}, remove: async () => {}}},
  webRequest: {onBeforeRequest: beforeRequest, onHeadersReceived: responseHeaders, onSendHeaders: requestHeaders, onErrorOccurred: requestErrors},
  tabs: {onRemoved: event(), query: async () => [{id: 12}]},
  scripting: {executeScript: async () => [{frameId: 0, result: {title: "Mon épisode", videos: [{index: 0, src: "blob:https://page.example/id", sources: [], position: 137, duration: 3000, playing: true, area: 1920 * 1080, tracks: [{url: "https://subs.example/fr.srt", label: "French", language: "fr", selected: true}]}]}}]},
  runtime: {id: extensionId, getURL: path => `chrome-extension://${extensionId}/${path}`, onMessage, sendNativeMessage: (_host, message, cb) => {
    nativeCalls.push(message);
    cb({ok: true, result: {casting: message.action === "cast", confirmed: false, devices: []}});
  }},
  commands: {onCommand: event()},
  action: {setIcon: async value => {iconCalls.push(value);}, setTitle: async value => {titleCalls.push(value);}, setBadgeText: () => {}, setBadgeBackgroundColor: () => {}}
};
globalThis.fetch = async () => { throw new Error("Manifest unavailable in this fixture"); };
await import("../extension/background.js");
const sender = {id: extensionId, url: `chrome-extension://${extensionId}/popup.html`};
function message(value) { return new Promise(resolve => onMessage.listeners[0](value, sender, resolve)); }

test("web pages cannot trigger native commands through extension messaging", () => {
  const before = nativeCalls.length;
  for (const hostile of [{id: extensionId, tab: {id: 12}, url: "https://page.example"}, {id: "other", url: sender.url}, {id: extensionId, url: "https://page.example"}]) {
    assert.equal(onMessage.listeners[0]({action: "scan"}, hostile, () => assert.fail("must not reply")), undefined);
  }
  assert.equal(nativeCalls.length, before);
});

test("a content script can open the popup in its active tab's window", async () => {
  const calls = [];
  chrome.action.openPopup = async options => { calls.push(options); };
  const frame = {id: extensionId, url: "https://player.example/video", tab: {id: 12, active: true, windowId: 7}};
  const request = {action: "open-player-popup"};
  assert.deepEqual(await new Promise(resolve => onMessage.listeners[0](request, frame, resolve)), {ok: true});
  assert.deepEqual(calls, [{windowId: 7}]);
  frame.tab.active = false;
  assert.equal(onMessage.listeners[0](request, frame, () => assert.fail("inactive tab")), undefined);
});

test('extension controller forwards a valid seek and rejects invalid positions', async () => {
  const result = await message({action: 'seek', position: 300});
  assert.equal(result.ok, true);
  assert.deepEqual(nativeCalls.at(-1), {action: 'seek', position: 300});
  const count = nativeCalls.length;
  for (const position of [-10, NaN, Infinity, '300', null]) {
    const rejected = await message({action: 'seek', position});
    assert.equal(rejected.ok, false);
  }
  assert.equal(nativeCalls.length, count);
});

test("casts the real HLS behind a blob, retains position and limits credentials to media origins", async () => {
  const source = "https://cdn.example/master.m3u8?signature=private";
  beforeRequest.listeners[0]({tabId: 12, frameId: 0, type: "xmlhttprequest", url: source});
  for (const [url, cookie] of [[source, "media-session"], ["https://subs.example/fr.srt", "subtitle-session"], ["https://analytics.example/ping", "unrelated-secret"]]) {
    requestHeaders.listeners[0]({tabId: 12, type: "xmlhttprequest", url, requestHeaders: [{name: "Cookie", value: cookie}, {name: "Referer", value: "https://page.example/"}]});
  }
  const result = await message({action: "cast", tabId: 12, url: source, subtitle: "auto"});
  assert.equal(result.ok, true);
  const cast = nativeCalls.find(c => c.action === "cast");
  assert.equal(cast.media.url, source);
  assert.equal(cast.media.position, 137);
  assert.equal(cast.media.subtitle.language, "fr");
  assert.equal(cast.media.headersByOrigin["https://cdn.example"].Cookie, "media-session");
  assert.equal(cast.media.headersByOrigin["https://subs.example"].Cookie, "subtitle-session");
  assert.equal(cast.media.headersByOrigin["https://analytics.example"], undefined);
  const download = await message({action: "video_download_start", tabId: 12, url: source});
  assert.equal(download.ok, true);
  assert.deepEqual(nativeCalls.at(-1), {action: "video_download_start", media: {
    url: source, kind: "hls", title: "Mon épisode",
    headersByOrigin: {"https://cdn.example": {Cookie: "media-session", Referer: "https://page.example/"}}
  }});
  await message({action: "video_download_start", tabId: 12, url: source, subtitle: 0});
  const media = nativeCalls.at(-1).media;
  assert.equal(media.subtitle.url, "https://subs.example/fr.srt");
  assert.equal(media.headersByOrigin["https://subs.example"].Cookie, "subtitle-session");
  assert.equal(media.headersByOrigin["https://analytics.example"], undefined);
});

test('inspection prioritizes a complete master over newer silent variants and caches analysis', async () => {
  let reads = 0;
  globalThis.fetch = async url => {
    reads++;
    return new Response(url.endsWith('/master.m3u8') ? '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="fr",URI="audio.m3u8"\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2",AUDIO="a"\nvideo.m3u8' : '#EXTM3U\n#EXTINF:6,\nsegment.ts');
  };
  for (const name of ['master','video','audio']) beforeRequest.listeners[0]({tabId:99,frameId:0,type:'xmlhttprequest',url:`https://media.example/${name}.m3u8`});
  const response = await message({action:'inspect',tabId:99});
  assert.equal(response.ok,true);
  assert.equal(response.result.sources[0].info.role,'master');
  assert.match(response.result.sources.find(s => s.url.endsWith('/video.m3u8')).label,/video only/);
  assert.match(response.result.sources.at(-1).label,/audio only/);
  await message({action:'inspect',tabId:99});
  assert.equal(reads,3);
});

test('toolbar becomes ready per tab, ignores subtitles and resets on navigation or failed media', () => {
  const request = (tabId,url,requestId) => beforeRequest.listeners[0]({tabId,url,requestId,frameId:0,type:'xmlhttprequest'});
  beforeRequest.listeners[0]({tabId:301,url:'https://page.example/a',type:'main_frame'});
  assert.match(iconCalls.at(-1).path[32],/idle-32/);
  request(301,'https://cdn.example/subtitles.vtt','sub');
  assert.match(iconCalls.at(-1).path[32],/idle-32/);
  request(301,'https://cdn.example/audio/playlist.m3u8','audio');
  assert.match(iconCalls.at(-1).path[32],/idle-32/);
  request(301,'https://cdn.example/master.m3u8','video');
  assert.equal(iconCalls.at(-1).tabId,301);
  assert.match(iconCalls.at(-1).path[32],/ready-32/);
  assert.match(titleCalls.at(-1).title,/Video stream found/);
  responseHeaders.listeners[0]({tabId:301,url:'https://cdn.example/master.m3u8',requestId:'video',statusCode:403});
  assert.match(iconCalls.at(-1).path[32],/idle-32/);
  request(301,'https://cdn.example/movie.mp4','mp4');
  assert.match(iconCalls.at(-1).path[32],/ready-32/);
  requestErrors.listeners[0]({tabId:301,url:'https://cdn.example/movie.mp4',requestId:'mp4'});
  assert.match(iconCalls.at(-1).path[32],/idle-32/);
  request(302,'https://cdn.example/movie.mp4','other');
  assert.equal(iconCalls.at(-1).tabId,302);
  beforeRequest.listeners[0]({tabId:302,url:'https://page.example/b',type:'main_frame'});
  assert.equal(iconCalls.at(-1).tabId,302);
  assert.match(iconCalls.at(-1).path[32],/idle-32/);
});

test('subtitle synchronization forwards only validated explicit settings',async()=>{
  const result=await message({action:'subtitle_sync',session:'local-session',index:1,offset:-.5});
  assert.equal(result.ok,true);
  assert.deepEqual(nativeCalls.at(-1),{action:'subtitle_sync',session:'local-session',index:1,offset:-.5});
  const count=nativeCalls.length;
  for(const offset of [NaN,Infinity,'0.5',601])assert.equal((await message({action:'subtitle_sync',session:'local-session',index:1,offset})).ok,false);
  assert.equal(nativeCalls.length,count);
});

test('downloaded OpenSubtitles tracks survive popup inspection and clear on navigation', async () => {
  const previous = chrome.runtime.sendNativeMessage;
  chrome.runtime.sendNativeMessage = (_host, value, cb) => {
    if(value.action==='os_download')cb({ok:true,result:{id:'download-id',remaining:4,track:{provider:'opensubtitles',fileId:12,content:'1\n00:00:01,000 --> 00:00:03,000\nBonjour',label:'OpenSubtitles · WEB-DL',language:'fr'}}});
    else previous(_host,value,cb);
  };
  try {
    const first=await message({action:'os_download',tabId:12,fileId:12});
    assert.equal(first.ok,true);
    assert.equal(first.result.page.recommendedSubtitle,0);
    const inspect=await message({action:'inspect',tabId:12});
    assert.equal(inspect.result.subtitles[0].provider,'opensubtitles');
    assert.match(inspect.result.subtitles[0].content,/Bonjour/);
    beforeRequest.listeners[0]({tabId:12,type:'main_frame',url:'https://page.example/other',frameId:0});
    const next=await message({action:'inspect',tabId:12});
    assert.equal(next.result.subtitles.some(t=>t.provider==='opensubtitles'),false);
  } finally {chrome.runtime.sendNativeMessage=previous;}
});

test('SubDL imports use their own provider identity alongside OpenSubtitles', async () => {
  const previous=chrome.runtime.sendNativeMessage;
  chrome.runtime.sendNativeMessage=(_host,value,cb)=>{
    if(['sd_download','os_download'].includes(value.action))cb({ok:true,result:{id:'download',track:{provider:value.action==='sd_download'?'subdl':'opensubtitles',fileId:12,content:'1\n00:00:01,000 --> 00:00:02,000\nBonjour',label:'WEB-DL',language:'fr'}}});
    else previous(_host,value,cb);
  };
  try {
    await message({action:'os_download',tabId:12,fileId:12});
    const result=await message({action:'sd_download',tabId:12,fileId:12});
    assert.equal(result.ok,true);
    assert.deepEqual(result.result.page.subtitles.filter(t=>t.provider).map(t=>t.provider),['subdl','opensubtitles']);
    assert.equal(result.result.page.recommendedSubtitle,0);
  } finally {chrome.runtime.sendNativeMessage=previous;}
});

test("opening the popup probes all new sources and reuses results for unchanged sources", async () => {
  const tabId = 410;
  const first = {url: "https://cdn.example/one.mp4", kind: "mp4"};
  const second = {url: "https://cdn.example/two.mp4", kind: "mp4"};
  const third = {url: "https://cdn.example/three.mp4", kind: "mp4"};
  for (const {url} of [first, second, third]) {
    beforeRequest.listeners[0]({tabId, url, frameId: 0, type: "xmlhttprequest"});
  }
  const open = sources => message({action: "source_probes", tabId, sources});
  const settle = async () => {
    await new Promise(resolve => setImmediate(resolve));
    const snapshot = await message({action: "source_probes", tabId});
    assert.ok(snapshot.result.every(entry => entry.result !== undefined));
  };
  const calls = () => nativeCalls.filter(call => call.action === "source_analyze").map(call => call.media.url);
  const start = calls().length;
  await open([first, second]);
  await settle();
  await open([second, first]);
  await settle();
  assert.deepEqual(calls().slice(start), [first.url, second.url]);
  await open([first, third]);
  await settle();
  assert.deepEqual(calls().slice(start), [first.url, second.url, third.url]);
  await open([{...first, info: {height: 1080}}, third]);
  await settle();
  assert.deepEqual(calls().slice(start), [first.url, second.url, third.url, first.url]);
});

test("video button validates the clicked document and player before sending to the receiver", async t => {
  const frame = {id:extensionId, url:"https://player.example/", tab:{id:502,active:true,windowId:7}, frameId:3, documentId:"current"};
  const player = {index:1,src:"https://video.example/chosen.mp4",position:73,tracks:[],sources:[],area:100};
  const page = {title:"Clicked",videos:[{...player,index:0,playing:true,area:10000,position:1},player]};
  const previous = {...chrome.scripting};
  const savedNative = chrome.runtime.sendNativeMessage;
  const calls = [];
  let position = 77, selected = "TV";
  chrome.storage.local = {get:async () => ({defaultSubtitleLanguage:"off"})};
  chrome.scripting.executeScript = async ({target,args}) => {
    if (target.allFrames) return [{frameId:3,documentId:"current",result:page}];
    assert.deepEqual(target.documentIds, ["current"]);
    assert.deepEqual(args,[1,player.src]);
    return [{result:position}];
  };
  chrome.runtime.sendNativeMessage = (_, value, cb) => {
    if (value.action === "cast") calls.push(value.media);
    cb({ok:true,result:{selected,casting:false}});
  };
  const oldPopup = chrome.action.openPopup;
  let opened = 0;
  chrome.action.openPopup = async () => { opened++; };
  t.after(() => {
    Object.assign(chrome.scripting,previous);
    chrome.runtime.sendNativeMessage = savedNative;
    chrome.action.openPopup = oldPopup;
    delete chrome.storage.local;
  });
  const click = extra => new Promise(resolve => {
    assert.equal(onMessage.listeners[0]({action:"quick-cast",index:1,src:player.src,...extra}, frame, resolve),true);
  });
  assert.equal((await click()).started,true);
  assert.equal(calls[0].url,player.src);
  assert.equal(calls[0].position,77);
  assert.equal(opened,0);
  position = null;
  assert.equal((await click()).ok,false);
  position = 80;
  player.protected = true;
  assert.equal((await click()).ok,false);
  player.protected = false;
  assert.equal((await click({src:"blob:stale"})).ok,false);
  assert.equal(calls.length,1);

  player.src = "blob:https://player.example/movie";
  const observe = (url,frameId=3,documentId="current") => beforeRequest.listeners[0]({
    tabId:502,frameId,documentId,url,type:"xmlhttprequest"
  });
  const url = "https://cdn.example/one.mp4";
  observe("https://cdn.example/old.mp4",3,"previous");
  observe("https://cdn.example/foreign.mp4",4,"foreign");
  assert.equal((await click()).ok,false);
  observe(url,4,"foreign");
  observe(url);
  assert.equal((await click()).started,true);
  assert.equal(calls.at(-1).url,url);
  const second = "https://cdn.example/two.mp4";
  observe(second);
  const menu = await click();
  assert.deepEqual(new Set(menu.choices.map(c => c.url)),new Set([url,second]));
  assert.equal((await click({choice:"https://cdn.example/foreign.mp4"})).ok,false);
  assert.equal(calls.length,2);
  assert.equal((await click({choice:second})).started,true);
  assert.equal(calls.at(-1).url,second);
  selected = null;
  assert.equal((await click()).popup,true);
  assert.equal(opened,1);
  assert.equal(calls.length,3);
});

test("two same-duration masters on the same CDN need distinct playback evidence", async t => {
  const frame = {id:extensionId, url:"https://player.example/", tab:{id:503,active:true}, frameId:1, documentId:"movie"};
  const video = {index:0,src:"blob:https://player.example/movie",duration:20,tracks:[],sources:[],playing:true};
  const cdn = "https://cdn.example/";
  const old = {execute:chrome.scripting.executeScript, native:chrome.runtime.sendNativeMessage, fetch:globalThis.fetch};
  const casts = [];
  t.after(() => {
    chrome.scripting.executeScript = old.execute;
    chrome.runtime.sendNativeMessage = old.native;
    globalThis.fetch = old.fetch;
    delete globalThis.flixerResources;
    delete chrome.storage.local;
  });
  chrome.storage.local = {get:async () => ({})};
  chrome.scripting.executeScript = async ({target,func,args}) => {
    if (target.allFrames) return [{frameId:1,documentId:"movie",result:{title:"Movie",videos:[video]}}];
    assert.deepEqual(target.documentIds,["movie"]);
    return [{result:func.name === "inspectPlayback" ? await func(...args) : 5}];
  };
  chrome.runtime.sendNativeMessage = (_, value, cb) => {
    if (value.action === "cast") casts.push(value.media.url);
    cb({ok:true,result:{selected:"TV",casting:false}});
  };
  const playlist = "#EXTM3U\n#EXTINF:10,\npart1.ts\n#EXTINF:10,\npart2.ts\n#EXT-X-ENDLIST";
  const master = '#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,CODECS="avc1.4d001f,mp4a.40.2"\nplaylist.m3u8';
  globalThis.fetch = async (url,options) => options.credentials === "same-origin"
    ? new Response(url.endsWith("master.m3u8") ? master : playlist) : new Response("",{status:403});
  for (const path of ["a/master","a/playlist","b/master","b/playlist"]) {
    beforeRequest.listeners[0]({tabId:503,frameId:1,documentId:"movie",url:cdn+path+".m3u8",type:"xmlhttprequest"});
  }
  const click = () => new Promise(resolve => onMessage.listeners[0]({action:"quick-cast",index:0,src:video.src},frame,resolve));
  const resource = (path,age=0) => ({name:cdn+path+".ts",startTime:performance.now()-age});
  globalThis.flixerResources = [resource("b/part1"),resource("b/part1"),resource("a/part1",60000)];
  assert.equal((await click()).choices.length,2);
  globalThis.flixerResources.push(resource("a/part2"),resource("b/part2"));
  assert.equal((await click()).choices.length,2);
  assert.deepEqual(casts,[]);
  globalThis.flixerResources = [resource("b/part1"),resource("b/part2")];
  assert.equal((await click()).started,true);
  assert.deepEqual(casts,[cdn+"b/master.m3u8"]);
});

test("the split button applies the chosen track, muxed quality and destination only at cast time", async t => {
  const sender = {id:extensionId, url:"https://page.example/", tab:{id:604,active:true}, frameId:0, documentId:"document"};
  const src = "https://cdn.example/film/master.m3u8";
  const tracks = [{label:"Original", language:"en",url:"https://cdn.example/en.srt"},
    {label:"French",language:"fr",url:"https://cdn.example/fr.srt"}];
  const video = {index:0,src,tracks,sources:[],position:17};
  const saved = [chrome.scripting.executeScript,chrome.runtime.sendNativeMessage,globalThis.fetch];
  const state = {selected:"old",selectedName:"Living room",devices:[{id:"new",name:"Bedroom",address:"private"}],
    casting:false,opensubtitles:{configured:true}};
  const calls = [];
  t.after(() => {
    [chrome.scripting.executeScript,chrome.runtime.sendNativeMessage,globalThis.fetch] = saved;
    delete chrome.storage.local;
  });
  chrome.storage.local = {get:async () => ({defaultSubtitleLanguage:"en"})};
  chrome.scripting.executeScript = async ({target}) => target.allFrames ?
    [{frameId:0,documentId:"document",result:{title:"Film",videos:[video]}}] : [{result:18}];
  globalThis.fetch = async () => new Response('#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080,CODECS="avc1.4d001f"\nsilent.m3u8\n#EXT-X-STREAM-INF:RESOLUTION=1280x720,CODECS="avc1.4d001f,mp4a.40.2"\nmovie.m3u8');
  chrome.runtime.sendNativeMessage = (_, value, cb) => {
    calls.push(value);
    if (value.action === "select") state.selected = value.id;
    if (value.action === "os_search") return cb({ok:true,result:{results:[{fileId:42,title:"Film"}]}});
    if (value.action === "os_download") return cb({ok:true,result:{track:{provider:"opensubtitles",fileId:42,language:"fr",label:"Download",content:"WEBVTT"}}});
    cb({ok:true,result:{...state}});
  };
  const send = (action, data={}) => new Promise(resolve =>
    onMessage.listeners[0]({action,index:0,src,...data},sender,resolve));
  const menu = await send("player-menu");
  assert.deepEqual(menu.qualities,[720]);
  assert.equal(menu.receiver.devices[1].address,undefined);
  assert.equal(menu.subtitles.options.find(o=>o.key===menu.subtitles.preferred).language,"en");
  const subtitle = menu.subtitles.options.find(o=>o.language==="fr").key;
  tracks.reverse();
  assert.equal((await send("quick-cast",{quality:1080,destination:"new"})).ok,false);
  assert.equal((await send("quick-cast",{subtitle:"stale"})).ok,false);
  assert.ok(calls.every(c => c.action === "status"));
  assert.equal((await send("quick-cast",{subtitle,quality:720,destination:"new"})).started,true);
  assert.equal(calls.at(-2).action,"select");
  assert.equal(calls.at(-1).media.url,"https://cdn.example/film/movie.m3u8");
  assert.equal(calls.at(-1).media.subtitle.language,"fr");
  const catalog = "opensubtitles";
  assert.equal((await send("player-download",{catalog,fileId:42})).ok,false);
  await send("player-search",{catalog,query:"Film",language:"fr"});
  const downloaded = await send("player-download",{catalog,fileId:42});
  assert.equal(downloaded.ok,true);
  await send("quick-cast",{subtitle:downloaded.subtitle});
  assert.equal(calls.at(-1).media.subtitle.fileId,42);
  Object.assign(state,{casting:true,title:"Film",subtitleSession:"session",duration:20,position:18});
  const control = {command:"forward",selected:"new",title:"Film",session:"session"};
  assert.equal((await send("player-control",{...control,session:"wrong"})).ok,false);
  assert.equal((await send("player-control",{...control,command:"scan"})).ok,false);
  assert.equal((await send("player-control",control)).ok,true);
  assert.deepEqual(calls.at(-1),{action:"seek",position:20});
});
