const alarm = "check-bundled-extension";

export async function managedCopy() {
  const response = await fetch(chrome.runtime.getURL("managed.json"), {cache:"no-store"});
  return response.ok && await response.json() === true;
}

export function newerVersion(current, next) {
  const valid = value => typeof value === "string" && /^\d+(\.\d+){2}$/.test(value);
  return valid(current) && valid(next) && next.localeCompare(current, "en", {numeric:true}) > 0;
}

export function idle(status) {
  return status?.casting === false && status.pairing === false &&
    [status.autoSync, status.videoDownload].every(job => typeof job?.state === "string" && job.state !== "running");
}

export function watchUpdates(getStatus) {
  let checking = false;
  async function check() {
    if (checking) return;
    checking = true;
    try {
      const current = chrome.runtime.getManifest();
      const response = await fetch(chrome.runtime.getURL("manifest.json"), {cache:"no-store"});
      if (!response.ok) return;
      const next = await response.json();
      if (!current.key || current.key !== next.key || !newerVersion(current.version, next.version)) return;
      if (!await managedCopy() || !idle(await getStatus())) return;
      // Avoid interrupting an open settings form. Retry on the next alarm.
      if (chrome.runtime.getContexts && (await chrome.runtime.getContexts({contextTypes:["POPUP"]})).length) return;
      chrome.runtime.reload();
    } catch {
      // The app may still be starting. Keep the current worker and retry later.
    } finally {
      checking = false;
    }
  }

  chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) return check(); });
  async function schedule() {
    if (!await managedCopy()) { await chrome.alarms.clear(alarm); return; }
    await chrome.alarms.create(alarm, {periodInMinutes:1});
    await check();
  }
  chrome.runtime.onInstalled.addListener(() => schedule().catch(() => {}));
  chrome.runtime.onStartup.addListener(() => schedule().catch(() => {}));
}
