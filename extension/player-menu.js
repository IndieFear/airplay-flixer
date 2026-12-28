import {groupSubtitles, preferredSubtitle} from "./subtitles.js";

export function receiverView(status) {
  const devices = (status.devices || []).filter(d => d.canCast !== false)
    .map(({id, name, protocol}) => ({id, name, protocol}));
  if (status.selected && !devices.some(d => d.id === status.selected)) {
    devices.unshift({id:status.selected, name:status.selectedName || "Saved device", protocol:status.selectedProtocol});
  }
  return {
    devices, selected:status.selected, name:status.selectedName, casting:!!status.casting,
    confirmed:!!status.confirmed, paused:!!status.paused, pauseable:status.pauseable !== false,
    session:status.subtitleSession || null, title:status.casting ? status.title : "",
    seekable:status.seekable !== false && status.duration > 0,
    catalogs:["opensubtitles","subdl"].filter(key => status[key]?.configured)
  };
}

export function subtitleOptions(tracks, language) {
  const preferred = preferredSubtitle(tracks, language);
  const options = [{key:"off", label:"Off", language:"off"}, {key:"auto", label:"Automatic · active or French", language:"auto"}];
  for (const group of groupSubtitles(tracks)) {
    for (const track of group.tracks) {
      const t = tracks[track.index];
      const key = JSON.stringify([group.key, t.url || t.provider, t.fileId, t.label, t.url || t.fileId ? null : track.index]);
      options.push({key, language:group.key, index:track.index,
        label:group.label + (group.tracks.length > 1 ? " · " + track.label : "")});
    }
  }
  return {options, preferred:typeof preferred === "number" ? options.find(o => o.index === preferred)?.key || "off" : preferred};
}

export function fixedVariants(source) {
  return (source?.variants || []).filter(item => item.role === "video" && item.height > 0 &&
    item.audio === true && !item.externalAudio).sort((a,b) => b.height-a.height || b.bitrate-a.bitrate);
}
