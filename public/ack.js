(() => {
  const key=location.hash.slice(1);
  const state=document.getElementById("state");
  const button=document.getElementById("answer");
  const format=at=>new Date(at).toLocaleString();
  const unavailable=()=>{
    state.textContent="This link is invalid or expired. Contact the sender directly.";
    button.hidden=true;
  };
  async function request(confirm) {
    if (!/^[a-f0-9]{64}$/.test(key)) return unavailable();
    button.disabled=true;
    if (confirm) state.textContent="Recording your response…";
    try {
      const res=await fetch("/api/acknowledgements/"+(confirm?"confirm":"preview"),{
        method:"POST", credentials:"omit", redirect:"error",
        headers:{"Content-Type":"application/json"},body:JSON.stringify({key}),
        signal:AbortSignal.timeout(15000)
      });
      if (res.status===410) return unavailable();
      if (!res.ok) throw Error();
      const data=await res.json();
      document.getElementById("title").textContent=data.kind==="sos"?"SOS alert":"Missed check-in";
      document.getElementById("issued").textContent="Alert created "+format(data.createdAt);
      if (data.answeredAt!==null) {
        button.hidden=true;
        state.textContent="Receipt confirmed at "+format(data.answeredAt)+". The sender can see your response in SafeHer.";
        return;
      }
      state.textContent="Let the sender know you saw this alert. The link expires one hour after the alert was created.";
      button.textContent="I received this alert";
      button.onclick=()=>request(true);
      button.hidden=false;
    } catch {
      state.textContent=confirm ? "Couldn’t verify your response. Check the status before trying again."
        : "Couldn’t load this alert. Check your connection.";
      button.textContent="Check status";
      button.onclick=()=>request(false);
      button.hidden=false;
    } finally { button.disabled=false; }
  }
  window.addEventListener("hashchange",()=>location.reload());
  request(false);
})();
