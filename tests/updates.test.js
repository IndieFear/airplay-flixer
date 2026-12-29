import test from "node:test";
import assert from "node:assert/strict";
import {watchUpdates, idle, newerVersion} from "../extension/updates.js";

const ready = {casting:false, pairing:false, videoDownload:{state:"idle"}, autoSync:{state:"idle"}};

test("only newer numeric releases qualify", () => {
  assert.ok(newerVersion("0.9.9", "0.10.0"));
  for (const v of ["0.23.0", "0.22.9", "0.24.0-dev", undefined]) assert.ok(!newerVersion("0.23.0", v));
});

test("incomplete or active companion status prevents reload", () => {
  assert.ok(idle(ready));
  for (const change of [{casting:true}, {pairing:true}, {autoSync:{state:"running"}},
    {videoDownload:{state:"running"}}, {videoDownload:null}, {casting:undefined}]) {
    assert.ok(!idle({...ready,...change}));
  }
  assert.ok(!idle(null));
});

test("managed updates retry after playback, popup and offline states without reloading standalone copies", async () => {
  let managed = false, popups = [], status = null, calls = 0, reloads = 0, alarm;
  const event = () => ({addListener(fn) { this.run = fn; }});
  const current = {version:"0.23.0",key:"stable"};
  const next = {...current};
  globalThis.chrome = {
    runtime:{onInstalled:event(), onStartup:event(), getManifest:()=>current, getURL:s=>s,
      getContexts:async()=>popups, reload:()=>reloads++},
    alarms:{onAlarm:event(), create:async name=>alarm=name, clear:async()=>alarm=null}
  };
  globalThis.fetch = async path => ({ok:true,json:async()=>path==="manifest.json" ? next : managed});
  watchUpdates(async()=>{calls++; if (!status) throw Error("offline"); return status;});
  await chrome.runtime.onInstalled.run();
  assert.equal(alarm,null);
  managed=true;
  await chrome.runtime.onStartup.run();
  assert.ok(alarm);
  const tick=()=>chrome.alarms.onAlarm.run({name:alarm});
  next.version="0.24.0";
  next.key="different";
  await tick();
  assert.equal(calls,0);
  next.key=current.key;
  await tick();
  assert.equal(calls,1);
  status={...ready,casting:true};
  await tick();
  status=ready;
  popups=[{}];
  await tick();
  popups=[];
  managed=false;
  await tick();
  assert.equal(reloads,0);
  managed=true;
  await Promise.all([tick(),tick()]);
  assert.equal(reloads,1);
});
