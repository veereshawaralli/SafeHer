// The tab that started sharing supplies fixes. A second device can revoke
// a link, but signing in there must never publish that device's coordinates.
const sharing = (() => {
  const kinds = ["sos","journey"];
  const active = new Map();
  const field = (kind,part) => document.getElementById(kind+"-"+part);
  const storageKey = kind => "safeher-live-"+kind;
  let revision=0, polling=false;
  function message(row,text) {
    if (active.get(row.kind)===row) field(row.kind,"progress").textContent=text;
  }
  function clear(kind) {
    revision++;
    active.delete(kind);
    field(kind,"panel").hidden=true;
    field(kind,"live").checked=false;
    sessionStorage.removeItem(storageKey(kind));
  }
  function display(row) {
    const kind=row.kind;
    active.set(kind,row);
    field(kind,"panel").hidden=false;
    field(kind,"until").textContent=(kind==="sos" ? "SOS" : "Journey")+
      " link active until "+new Date(row.expires).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    message(row,row.local ? "Getting updates. Keep this page visible and unlocked."
      : "This tab is not sending updates. The link can still show the last position.");
  }
  function start(row) {
    revision++;
    sessionStorage.setItem(storageKey(row.kind),row.id);
    field(row.kind,"live").checked=false;
    display({...row,local:true});
    poll();
  }
  async function sync() {
    if (!token) return;
    const before=revision, session=token;
    try {
      const res=await api("/api/live");
      if (!res.ok) throw Error();
      const {sessions}=await res.json();
      if (session!==token || revision!==before) return;
      for (const kind of kinds) {
        const row=sessions.find(r=>r.kind===kind);
        if (!row) {
          if (active.has(kind) || sessionStorage.getItem(storageKey(kind))) clear(kind);
          continue;
        }
        if (row.id!==active.get(kind)?.id)
          display({...row,local:sessionStorage.getItem(storageKey(kind))===row.id});
      }
      poll();
    } catch {
      if (session===token) for (const kind of kinds) {
        if (sessionStorage.getItem(storageKey(kind))) {
          field(kind,"panel").hidden=false;
          field(kind,"progress").textContent="Cannot confirm sharing. Reconnect to check or stop it.";
        }
      }
    }
  }
  function post(path,data) {
    return api("/api/live/"+path,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});
  }
  async function publish(row,point) {
    if (active.get(row.kind)!==row || !row.local || document.hidden) return;
    try {
      const res=await post("update",{id:row.id,lat:point.lat,lng:point.lng});
      if (active.get(row.kind)!==row) return;
      if (res.status===410) return clear(row.kind);
      if (!res.ok) throw Error();
      message(row,"Updated at "+new Date().toLocaleTimeString()+". Keep this page visible and unlocked.");
    } catch { message(row,"Update failed. Contacts may see an older location."); }
  }
  // Request a fresh fix even when stationary. A movement-only watch can
  // leave viewers unsure whether the sender is still connected.
  async function poll() {
    if (polling || document.hidden || !token) return;
    const senders=[...active.values()].filter(row=>row.local);
    if (!senders.length) return;
    polling=true;
    try {
      const point=await getLocation();
      if (!point) {
        for (const row of senders) message(row,"No new fix. Check location access. Contacts may see an older position.");
        return;
      }
      await Promise.all(senders.map(row=>publish(row,point)));
    } finally { polling=false; }
  }
  for (const kind of kinds) {
    field(kind,"stop").onclick=async()=>{
      const row=active.get(kind);
      const id=row?.id || sessionStorage.getItem(storageKey(kind));
      if (!id) return;
      if (row) row.local=false;
      sessionStorage.removeItem(storageKey(kind));
      try {
        const res=await post("stop",{id});
        if (!res.ok) throw Error();
        if (active.get(kind)===row) clear(kind);
      } catch {
        if (active.get(kind)===row) {
          if (!row) sessionStorage.setItem(storageKey(kind),id);
          field(kind,"progress").textContent="Updates paused. Could not revoke the link. Reconnect and try again.";
        }
      }
    };
  }
  function logout() {
    for (const kind of kinds) clear(kind);
  }
  setInterval(poll,8000);
  setInterval(()=>{ if (hasLinks() && !document.hidden) sync(); },60000);
  document.addEventListener("visibilitychange",()=>{
    if (!document.hidden) sync();
    else for (const row of active.values()) if (row.local) message(row,"Updates paused while this page is hidden.");
  });
  window.addEventListener("online",sync);
  function hasLinks() { return active.size>0 || kinds.some(k=>sessionStorage.getItem(storageKey(k))); }
  return {sync,start,clear,logout,hasLinks};
})();
