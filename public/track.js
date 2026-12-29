(() => {
  const el=id=>document.getElementById(id);
  const key=location.hash.slice(1);
  let point, received, loading=false, ended=false, failed=false;
  const format=value=>new Date(value).toLocaleString([], {
    month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit"
  });
  function end() {
    ended=true;
    point=null;
    el("title").textContent="Location unavailable";
    el("state").textContent="Sharing stopped, the link expired or the address is incomplete.";
    el("fix").hidden=true;
    el("map").removeAttribute("src");
    el("maps").removeAttribute("href");
    for (const id of ["coords","when","expiry"]) el(id).textContent="";
  }
  function renderMap() {
    if (!point || el("map").hidden) return;
    const {lat,lng}=point;
    const box=[lng-.006,lat-.004,lng+.006,lat+.004].join(",");
    const url="https://www.openstreetmap.org/export/embed.html?bbox="+box+"&layer=mapnik&marker="+lat+","+lng;
    if (el("map").src!==url) el("map").src=url;
  }
  el("load-map").onclick=()=>{
    el("map").hidden=false;
    el("load-map").hidden=el("map-notice").hidden=true;
    renderMap();
  };
  function status() {
    if (ended) return;
    const now=point && point.now+Math.max(0,Date.now()-received);
    if (point && now>=point.expires) return end();
    const stale=point && now-point.updated>=30000;
    const text=failed ? "Connection lost. Trying again…" :
      stale ? "Updates paused. This is the last known position." :
      point ? "Recent location · Checking every 8 seconds" : "Checking the link…";
    if (el("state").textContent!==text) el("state").textContent=text;
    el("state").className=failed || stale ? "warning" : "";
    el("fix").hidden=!point || failed;
  }
  async function refresh() {
    if (ended || loading || document.hidden) return;
    if (!key) return end();
    loading=true;
    try {
      const response=await fetch("/api/live/view",{method:"POST",cache:"no-store",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({key}),
        signal:AbortSignal.timeout(12000)});
      if (response.status===410) return end();
      if (!response.ok) throw Error();
      const data=await response.json();
      if (ended) return;
      point=data;
      received=Date.now();
      failed=false;
      el("title").textContent=point.kind==="sos" ? "SOS location" : "Journey location";
      el("coords").textContent=point.lat.toFixed(6)+", "+point.lng.toFixed(6);
      el("maps").href="https://maps.google.com/?q="+point.lat+","+point.lng;
      el("when").textContent="Last update · "+format(point.updated);
      el("expiry").textContent="Link expires "+format(point.expires)+" or when sharing stops.";
      renderMap();
    } catch { failed=true; }
    finally { loading=false; status(); }
  }
  setInterval(status,1000);
  setInterval(refresh,8000);
  document.addEventListener("visibilitychange",refresh);
  window.addEventListener("online",refresh);
  window.addEventListener("hashchange",()=>location.reload());
  refresh();
})();
