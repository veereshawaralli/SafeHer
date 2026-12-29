// Keep responses separate from provider acceptance and live-location state.
const responses=(()=>{
  const panel=document.getElementById("responses");
  const list=document.getElementById("response-list");
  const notice=document.getElementById("response-note");
  const format=at=>new Date(at).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit",second:"2-digit"});
  let timer, revision=0, last="";
  function clear() {
    revision++;
    clearTimeout(timer);
    panel.hidden=true;
    last="";
    notice.textContent="";
    list.replaceChildren();
  }
  function item(tag,text,parent) {
    const el=document.createElement(tag);
    el.textContent=text;
    parent.appendChild(el);
    return el;
  }
  function render(events) {
    const signature=JSON.stringify(events);
    if (signature===last) return;
    last=signature;
    list.replaceChildren();
    let older;
    events.forEach((event,index)=>{
      if (index===2) {
        older=item("details","",list);
        item("summary","Earlier alerts ("+(events.length-2)+")",older);
      }
      const card=item("div","",older || list);
      card.className="response";
      const kind=event.kind==="sos" ? "SOS" : "Missed check-in";
      item("strong",kind+" · "+format(event.createdAt),card);
      item("p",event.replies.length+" of "+event.count+" acknowledged",card);
      for (const reply of event.replies) {
        const line=item("p","",card);
        item("bdi",reply.name,line);
        line.append(" · Confirmed at "+format(reply.at));
        line.className="received";
      }
      item("small","Responses close at "+format(event.expires),card);
    });
  }
  async function sync() {
    clearTimeout(timer);
    const current=++revision;
    if (!token || !currentUser || document.hidden) return;
    let delay=0;
    try {
      const res=await api("/api/acknowledgements",{signal:AbortSignal.timeout(12000)});
      if (!res.ok) throw Error();
      const {events}=await res.json();
      if (revision!==current) return;
      panel.hidden=!events.length;
      notice.textContent="";
      render(events);
      if (events.length) delay=events.some(e=>e.replies.length<e.count)?6000:30000;
    } catch {
      if (revision!==current) return;
      panel.hidden=false;
      notice.textContent="Can’t refresh responses. Any times shown may be out of date.";
      delay=12000;
    }
    if (delay) timer=setTimeout(sync,delay);
  }
  document.addEventListener("visibilitychange",sync);
  window.addEventListener("online",sync);
  return {sync,clear};
})();
