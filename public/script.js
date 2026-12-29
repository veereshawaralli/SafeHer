// ---------- grab page elements ----------
const sosBtn = document.getElementById("sos-btn");
const sosStatus = document.getElementById("sos-status");
const addBtn = document.getElementById("add-btn");
const contactList = document.getElementById("contact-list");
const contactMsg = document.getElementById("contact-msg");

// ---------- last known location (used by the WhatsApp button) ----------
let lastLocation = null;

// ---------- WhatsApp alert ----------
// Opens WhatsApp with the alert already typed. The user taps Send.
function openWhatsApp(contact) {
  const who = currentUser?.name.replace(/[*_`~]/g," ").replace(/\s+/g," ").trim() || "Your contact";
  const where = lastLocation && Date.now() - lastLocation.at < 60000
    ? `📍 *Last recorded location*\nhttps://maps.google.com/?q=${lastLocation.lat},${lastLocation.lng}`
    : "I couldn’t share my location.";
  const text = `🚨 *SafeHer • SOS alert*\n\nThis is *${who}*. I need help.\n*Please call me now.*\n\n${where}`;

  let number = contact.phone.replace(/\D/g, "");
  if (!contact.phone.trim().startsWith("+") && number.length === 10) number = "91" + number;
  else if (number.length === 11 && number.startsWith("0")) number = "91" + number.slice(1);

  // Open first (browsers block popups that wait), then refresh the location for next time.
  window.open(`https://wa.me/${number}?text=${encodeURIComponent(text)}`, "_blank");
  getLocation();
}

// ---------- login state ----------
let token = localStorage.getItem("safeher-token");
let currentUser = null;

// Like fetch, but sends the login token. If the server says we are not
// logged in (401), we go back to the login screen.
async function api(path, options = {}) {
  options.headers = { ...(options.headers || {}), Authorization: "Bearer " + token };
  const res = await fetch(path, options);
  if (res.status === 401) logout();
  return res;
}

const autoCheck = document.getElementById("c-auto");
const optRow = document.getElementById("opt-row");
async function channelSettings() {
  const session = token;
  try {
    const res = await api("/api/channels");
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (session !== token) return;
    optRow.hidden = !["demo","live"].includes(data.whatsapp);
  } catch {
    if (session === token) optRow.hidden = true;
  }
}

function resultText(result) {
  const w = result.whatsapp, e = result.email;
  const parts = [];
  if (w.accepted) parts.push("WhatsApp accepted " + w.accepted + " request(s).");
  if (e.accepted) parts.push("Mail server accepted " + e.accepted + " request(s).");
  if (w.simulated) parts.push("WhatsApp simulation only (" + w.simulated + ").");
  if (w.windowClosed) parts.push("WhatsApp window closed. Ask the contact to message the sender.");
  if (w.authError) parts.push("WhatsApp authorization failed. Check the server token.");
  if (w.unknown) parts.push("WhatsApp status unknown for " + w.unknown + ".");
  if (w.failed) parts.push("WhatsApp rejected " + w.failed + " request(s).");
  if (w.skipped) parts.push("Skipped " + w.skipped + " ineligible WhatsApp contact(s).");
  if (e.unknown) parts.push("Email status unknown for " + e.unknown + " contact(s).");
  if (e.failed) parts.push("Email failed for " + e.failed + " contact(s).");
  if (w.accepted || e.accepted) parts.push("Delivery unconfirmed.");
  else if (!w.unknown) parts.push("No live alert confirmed. Contact someone directly.");
  return parts.join(" ");
}

// ---------- contacts ----------
async function loadContacts() {
  const session = token;
  const res = await api("/api/contacts");
  const contacts = await res.json();
  if (!res.ok || session !== token) return;
  contactList.innerHTML = "";

  if (contacts.length === 0) {
    contactList.innerHTML = "<li>No contacts yet. Add someone you trust above.</li>";
    return;
  }

  contacts.forEach((c) => {
    const li = document.createElement("li");
    const info = document.createElement("div");
    info.innerHTML = `<strong></strong><small></small>`;
    info.querySelector("strong").textContent = c.name;
    info.querySelector("small").textContent = c.email + (c.phone ? " | " + c.phone : "");

    const del = document.createElement("button");
    del.textContent = "Remove";
    del.className = "mini";
    del.addEventListener("click", async () => {
      if (sharing.hasLinks() && !confirm("Removing this contact will revoke all live links, including those sent to other contacts. Your timer will continue. Remove contact?")) return;
      const result = await api("/api/contacts/" + c.id, {method:"DELETE"});
      if (!result.ok) return loadContacts();
      sharing.sync();
      loadContacts();
    });

    const actions = document.createElement("div");
    actions.className = "row-actions";
    if (c.phone) {
      const wa = document.createElement("button");
      wa.textContent = "WhatsApp draft";
      wa.className = "mini wa";
      wa.addEventListener("click", () => openWhatsApp(c));
      actions.appendChild(wa);
      if (c.whatsappEligible || c.whatsappOptIn) {
        const toggle = document.createElement("button");
        toggle.className = "mini";
        toggle.textContent = c.whatsappOptIn ? "Turn off auto" : "Enable auto";
        toggle.onclick = async () => {
          if (!c.whatsappOptIn && !confirm("Has this contact agreed to automatic WhatsApp messages with your location for SOS, shared journeys and missed check-ins?")) return;
          toggle.disabled = true;
          try {
            const r = await api("/api/contacts/" + c.id + "/whatsapp", {
              method:"PATCH",headers:{"Content-Type":"application/json"},
              body:JSON.stringify({whatsappOptIn:!c.whatsappOptIn})
            });
            contactMsg.textContent = r.ok ? "" : (await r.json()).error;
            await loadContacts();
          } catch { contactMsg.textContent = "Could not confirm this change. Refresh the page."; }
          finally { toggle.disabled = false; }
        };
        actions.appendChild(toggle);
      }
      const status = document.createElement("small");
      status.textContent = "Auto WhatsApp: " + (c.whatsappOptIn ?
        (c.whatsappEligible ? "selected" : "unavailable") : "off");
      info.appendChild(status);
    }
    actions.appendChild(del);

    li.append(info, actions);
    contactList.appendChild(li);
  });
}

addBtn.addEventListener("click", async () => {
  const name = document.getElementById("c-name").value.trim();
  const phone = document.getElementById("c-phone").value.trim();
  const email = document.getElementById("c-email").value.trim();
  contactMsg.textContent = "";

  if (!name || !email) {
    contactMsg.textContent = "Please enter a name and an email.";
    return;
  }

  const res = await api("/api/contacts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, phone, email, whatsappOptIn: !optRow.hidden && autoCheck.checked }),
  });

  if (!res.ok) {
    const data = await res.json();
    contactMsg.textContent = data.error || "Could not add contact.";
    return;
  }

  autoCheck.checked = false;
  document.getElementById("c-name").value = "";
  document.getElementById("c-phone").value = "";
  document.getElementById("c-email").value = "";
  loadContacts();
});

// ---------- SOS ----------
function setStatus(text, type) {
  sosStatus.textContent = text;
  sosStatus.className = type || "";
}

function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude, at: Date.now() };
        resolve(lastLocation);
      },
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

async function sendSOS() {
  sosBtn.disabled = true;
  setStatus("Getting your location...");

  const session = token;
  const live = document.getElementById("sos-live").checked;
  try {
    const point = await getLocation();
    if (token !== session) return;
    const res = await api("/api/sos", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({live,lat:point?.lat ?? null,lng:point?.lng ?? null})
    });
    const data = await res.json();
    if (token !== session) return;
    if (!res.ok) return setStatus(data.error || "Alert failed.", "error");
    if (data.live) sharing.start(data.live);
    const w = data.whatsapp;
    const partial = w.skipped || w.failed || w.unknown || w.windowClosed || w.authError || data.email.failed || data.email.unknown;
    setStatus((live && !data.live ? "Live sharing didn’t start. " : "") +
      (point ? "" : "Location unavailable. ") + resultText(data),
      (!live || data.live) && data.status === "submitted" && !partial ? "ok" : "error");
  } catch {
    if (token === session) {
      setStatus("Request status unknown. Contact someone directly.", "error");
      sharing.sync();
    }
  } finally { sosBtn.disabled = false; }
}

sosBtn.addEventListener("click", sendSOS);

// ---------- nearby help links ----------
function setHelpLinks(lat, lng) {
  const at = lat && lng ? `/@${lat},${lng},14z` : "";
  const base = "https://www.google.com/maps/search/";
  const suffix = lat && lng ? "" : "+near+me";
  document.getElementById("link-police").href = base + "police+station" + suffix + at;
  document.getElementById("link-hospital").href = base + "hospital" + suffix + at;
  document.getElementById("link-pharmacy").href = base + "pharmacy" + suffix + at;
}

setHelpLinks();
getLocation().then((loc) => {
  if (loc) setHelpLinks(loc.lat, loc.lng);
});


// ---------- safe-journey timer ----------
const journeySetup = document.getElementById("journey-setup");
const journeyActive = document.getElementById("journey-active");
const journeyTime = document.getElementById("journey-time");
const journeyMsg = document.getElementById("journey-msg");

function setJourneyMsg(text, type) {
  journeyMsg.textContent = text;
  journeyMsg.className = type || "";
}

let journeyState = "none", journeyEnd = 0, refreshPending = false;
function showJourney(state, endsAt, result) {
  journeyState = state;
  journeyEnd = endsAt || 0;
  const running = state === "active";
  journeySetup.hidden = running;
  journeyActive.hidden = !running;

  if (running) {
    const secs = Math.max(0, Math.round((endsAt - Date.now()) / 1000));
    const mm = String(Math.floor(secs / 60)).padStart(2, "0");
    const ss = String(secs % 60).padStart(2, "0");
    journeyTime.textContent = `${mm}:${ss}`;
  }
  if (state === "unknown") setJourneyMsg("Alert delivery unknown. Contact someone directly.", "error");
  if (state === "submitting") setJourneyMsg("Check-in missed. Submitting alerts…");
  if (result) setJourneyMsg("Check-in missed. " + resultText(result), "error");
  else if (state === "failed") setJourneyMsg("Journey alert failed. Contact someone directly.", "error");
}

// Ask the server for the timer state (works even after a page refresh).
async function refreshJourney() {
  if (refreshPending) return;
  refreshPending = true;
  const session = token, previous = journeyEnd;
  try {
    const res = await api("/api/journey");
    if (!res.ok) throw Error("Status unavailable");
    const data = await res.json();
    if (session === token && previous === journeyEnd) showJourney(data.status, data.endsAt, data.result);
  } catch {
    if (session === token) setJourneyMsg("Cannot confirm timer status. Contact help directly.", "error");
  } finally { refreshPending = false; }
}

document.getElementById("journey-start").addEventListener("click", async event => {
  const button = event.currentTarget;
  const session = token;
  const live = document.getElementById("journey-live").checked;
  const minutes = document.getElementById("journey-mins").value;
  button.disabled = true;
  setJourneyMsg("Getting your location...");
  try {
    const point = await getLocation();
    if (session !== token) return;
    const res = await api("/api/journey/start", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({minutes,live,lat:point?.lat ?? null,lng:point?.lng ?? null})
    });
    const data = await res.json();
    if (session !== token) return;
    if (!res.ok) return setJourneyMsg(data.error || "Could not start the journey.", "error");
    sharing.clear("journey");
    if (data.live) sharing.start(data.live);
    const detail = data.dispatch ? resultText(data.dispatch) : live ? "Live sharing didn’t start." : "";
    setJourneyMsg("Journey started. " + detail, live && data.dispatch?.status!=="submitted" ? "error" : "ok");
    showJourney("active", data.endsAt);
  } catch {
    if (session === token) {
      setJourneyMsg("Could not confirm the journey. Check the timer before trying again.", "error");
      refreshJourney();
      sharing.sync();
    }
  } finally { button.disabled = false; }
});

document.getElementById("journey-cancel").addEventListener("click", async () => {
  const session = token;
  try {
    const response = await api("/api/journey/cancel", { method: "POST" });
    if (session !== token) return;
    if (!response.ok) throw Error();
    sharing.clear("journey");
    setJourneyMsg("Glad you're safe. Timer cancelled.", "ok");
    showJourney("none");
  } catch {
    if (session === token) setJourneyMsg("Could not confirm cancellation. Check the timer and sharing status.", "error");
  }
});

// Update the countdown locally. Poll only for active or pending journeys.
let nextCheck = 0;
setInterval(() => {
  if (!currentUser || document.hidden) return;
  if (journeyState === "active") showJourney("active",journeyEnd);
  if (journeyState !== "active" && journeyState !== "submitting") return;
  if (Date.now() >= nextCheck) {
    nextCheck = Date.now() + (journeyEnd > Date.now() + 10000 ? 10000 : 2000);
    refreshJourney();
  }
}, 1000);
document.addEventListener("visibilitychange", () => {
  if (currentUser && !document.hidden) refreshJourney();
});

// ---------- quick tools: sound helpers ----------
// Browsers only allow sound after a tap, so we create the audio inside button clicks.
let audioCtx = null;
function getAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

const toolsMsg = document.getElementById("tools-msg");

// ---------- loud siren ----------
const sirenBtn = document.getElementById("siren-btn");
let sirenOsc = null;
let sirenTimer = null;

function startSiren() {
  const ctx = getAudio();
  sirenOsc = ctx.createOscillator();
  sirenOsc.type = "sawtooth";
  sirenOsc.frequency.value = 700;
  sirenOsc.connect(ctx.destination);
  sirenOsc.start();

  let high = false;
  sirenTimer = setInterval(() => {
    high = !high;
    sirenOsc.frequency.setValueAtTime(high ? 1000 : 700, ctx.currentTime);
  }, 450);

  sirenBtn.textContent = "Stop siren";
  sirenBtn.classList.add("on");
}

function stopSiren() {
  clearInterval(sirenTimer);
  if (sirenOsc) sirenOsc.stop();
  sirenOsc = null;
  sirenBtn.textContent = "Start loud siren";
  sirenBtn.classList.remove("on");
}

sirenBtn.addEventListener("click", () => {
  if (sirenOsc) stopSiren();
  else startSiren();
});

// ---------- fake incoming call ----------
const callScreen = document.getElementById("call-screen");
const callStatus = document.getElementById("call-status");
const callName = document.getElementById("call-name");
const acceptBtn = document.getElementById("call-accept");
const declineBtn = document.getElementById("call-decline");
const endBtn = document.getElementById("call-end");
let ringTimer = null;
let callClock = null;

function ringOnce() {
  const ctx = getAudio();
  [0, 0.35].forEach((offset) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start(ctx.currentTime + offset);
    osc.stop(ctx.currentTime + offset + 0.25);
  });
  if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
}

function showIncomingCall() {
  callName.textContent = document.getElementById("fake-name").value.trim() || "Mom";
  callStatus.textContent = "Incoming call";
  acceptBtn.hidden = false;
  declineBtn.hidden = false;
  endBtn.hidden = true;
  callScreen.hidden = false;
  ringOnce();
  ringTimer = setInterval(ringOnce, 2000);
}

function closeCall() {
  clearInterval(ringTimer);
  clearInterval(callClock);
  if (navigator.vibrate) navigator.vibrate(0);
  callScreen.hidden = true;
}

acceptBtn.addEventListener("click", () => {
  clearInterval(ringTimer);
  if (navigator.vibrate) navigator.vibrate(0);
  acceptBtn.hidden = true;
  declineBtn.hidden = true;
  endBtn.hidden = false;

  let seconds = 0;
  callStatus.textContent = "00:00";
  callClock = setInterval(() => {
    seconds++;
    const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
    const ss = String(seconds % 60).padStart(2, "0");
    callStatus.textContent = `${mm}:${ss}`;
  }, 1000);
});

declineBtn.addEventListener("click", closeCall);
endBtn.addEventListener("click", closeCall);

document.getElementById("fake-btn").addEventListener("click", () => {
  getAudio(); // unlock sound now, while we have a tap
  const delay = Number(document.getElementById("fake-delay").value);
  toolsMsg.textContent = delay
    ? `Fake call will ring in ${delay} seconds.`
    : "";
  setTimeout(() => {
    toolsMsg.textContent = "";
    showIncomingCall();
  }, delay * 1000);
});

// ---------- login and register ----------
const authScreen = document.getElementById("auth-screen");
const appArea = document.getElementById("app");
const authMsg = document.getElementById("auth-msg");
let authMode = "login";

const authSubmit = document.getElementById("auth-submit");
const authSwitch = document.getElementById("auth-switch");
const resend = document.getElementById("otp-resend");
const codeInput = document.getElementById("auth-otp");
const emailInput = document.getElementById("auth-email");
const passwordInput = document.getElementById("auth-password");
const nameInput = document.getElementById("auth-name");
const forgot = document.getElementById("forgot-password");
const newPassword = document.getElementById("new-password");
const confirmPassword = document.getElementById("confirm-password");
const authInputs = [nameInput,emailInput,passwordInput,codeInput,newPassword,confirmPassword];
const codeStep = () => authMode==="verify" || authMode==="reset";
let challenge = "", resendAt = 0, busy = false;

function updateResend() {
  if (!codeStep()) return;
  const seconds = Math.max(0,Math.ceil((resendAt-Date.now())/1000));
  resend.disabled = busy || seconds>0;
  resend.textContent = seconds ? "Resend code in " + seconds + "s" : "Resend code";
}
setInterval(updateResend,1000);

function setAuthMode(mode) {
  authMode = mode;
  const verifying = mode === "verify", registering = mode === "register";
  const requesting = mode === "forgot", resetting = mode === "reset";
  if (!codeStep()) challenge = "";
  codeInput.value = "";
  if (!resetting) newPassword.value = confirmPassword.value = "";
  if (requesting || resetting) passwordInput.value = "";
  document.getElementById("auth-fields").hidden = codeStep();
  document.getElementById("auth-name-row").hidden = !registering;
  document.getElementById("auth-password-row").hidden = requesting;
  forgot.hidden = mode !== "login";
  document.getElementById("otp-row").hidden = !codeStep();
  document.getElementById("reset-fields").hidden = !resetting;
  document.getElementById("auth-title").textContent = requesting ? "Forgot password?" :
    resetting ? "Reset your password" : verifying ? "Verify your email" :
    registering ? "Create your account" : "Log in";
  document.getElementById("auth-hint").textContent = requesting
    ? "Enter the email you used to sign up. We’ll send a six-digit reset code if it matches an account."
    : resetting ? "If an account exists for " + emailInput.value.trim() +
      ", check your inbox or spam folder. The latest code expires in 10 minutes. Resetting signs you out on all devices."
    : verifying ? "Enter the six-digit code sent to " + emailInput.value.trim() + ". It expires in 10 minutes. Check your spam folder too."
    : registering ? "We’ll email you a one-time code to verify your address." :
    "Sign in to manage your private contacts and journey timer.";
  document.getElementById("password-label").textContent = registering ? "Password (at least 8 characters)" : "Password";
  passwordInput.autocomplete = registering ? "new-password" : "current-password";
  authSubmit.textContent = requesting ? "Send reset code" : resetting ? "Reset password" : verifying ? "Verify and create account" : registering ? "Send verification code" : "Log in";
  authSwitch.textContent = requesting || resetting ? "Back to log in" : verifying ? "Edit sign-up details" : registering ? "I already have an account" : "Create a new account";
  resend.hidden = !codeStep();
  authMsg.classList.remove("success");
  updateResend();
  authMsg.textContent = "";

}

function showApp(user) {
  currentUser = user;
  sharing.sync();
  channelSettings();
  authScreen.hidden = true;
  appArea.hidden = false;
  document.getElementById("who").textContent = "Signed in as " + user.name;
  loadContacts();
  refreshJourney();
}

function logout() {
  sharing.logout();
  token = null;
  currentUser = null;
  lastLocation = null;
  optRow.hidden = true;
  autoCheck.checked = false;
  contactList.replaceChildren();
  contactMsg.textContent = "";
  for (const key of ["c-name","c-email","c-phone"]) document.getElementById(key).value = "";
  setStatus("");
  setJourneyMsg("");
  showJourney("none");
  localStorage.removeItem("safeher-token");
  appArea.hidden = true;
  authScreen.hidden = false;
  passwordInput.value = nameInput.value = emailInput.value = "";
  setAuthMode("login");
}

forgot.addEventListener("click",()=>{
  setAuthMode("forgot");
  emailInput.focus();
});
authSwitch.addEventListener("click", () => {
  setAuthMode(authMode === "login" || authMode === "verify" ? "register" : "login");
  if (authMode === "login") passwordInput.value = "";
});

const authPaths = {
  login:"/api/login", register:"/api/register", verify:"/api/register/verify",
  forgot:"/api/password/forgot", reset:"/api/password/reset"
};

async function submitAuth(resending=false) {
  if (busy || (resending && (!codeStep() || Date.now()<resendAt))) return;
  const initialMode=authMode;
  const action = resending ? (authMode==="reset" ? "forgot" : "register") : authMode;
  const body = {email:emailInput.value.trim()};
  authMsg.classList.remove("success");
  authMsg.textContent="";
  if (action==="forgot" && (!body.email || !emailInput.checkValidity())) {
    authMsg.textContent="Enter a valid email address.";
    emailInput.focus();
    return;
  }
  if (action==="register" || action==="verify") body.name=nameInput.value.trim();
  if (action!=="forgot") body.password=action==="reset" ? newPassword.value : passwordInput.value;
  if (action==="verify" || action==="reset") {
    body.challenge=challenge;
    body.code=codeInput.value.trim();
    if (!/^\d{6}$/.test(body.code)) {
      authMsg.textContent="Enter the six digits from your email.";
      codeInput.focus();
      return;
    }
  }
  if (action==="reset") {
    if (body.password.length<8) {
      authMsg.textContent="Use at least 8 characters for your new password.";
      newPassword.focus();
      return;
    }
    if (body.password!==confirmPassword.value) {
      authMsg.textContent="Passwords don’t match. Please confirm your new password.";
      confirmPassword.focus();
      return;
    }
  }
  busy = authSubmit.disabled = authSwitch.disabled = forgot.disabled = true;
  for (const input of authInputs) input.readOnly=true;
  updateResend();
  const label=authSubmit.textContent;
  authSubmit.textContent=({register:"Sending…",forgot:"Sending…",verify:"Verifying…",
    reset:"Resetting…",login:"Signing in…"})[action];
  try {
    const res=await fetch(authPaths[action], {
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)
    });
    const data=await res.json();
    if (!res.ok) {
      authMsg.textContent=data.error || "Could not complete your request.";
      if (codeStep() && !resending) codeInput.select();
      return;
    }
    if (action==="register" || action==="forgot") {
      challenge=data.challenge;
      resendAt=Date.now()+60000;
      setAuthMode(action==="forgot" ? "reset" : "verify");
      if (resending) authMsg.textContent="Use the latest code from your email.";
      codeInput.focus();
      return;
    }
    if (action==="reset") {
      setAuthMode("login");
      authMsg.classList.add("success");
      authMsg.textContent="Password reset. Log in with your new password.";
      passwordInput.focus();
      return;
    }
    token=data.token;
    localStorage.setItem("safeher-token",token);
    passwordInput.value="";
    setAuthMode("login");
    showApp(data.user);
  } catch {
    authMsg.textContent="Could not confirm your request. Check your connection and try again.";
  } finally {
    busy = authSubmit.disabled = authSwitch.disabled = forgot.disabled = false;
    for (const input of authInputs) input.readOnly=false;
    if (authMode===initialMode) authSubmit.textContent=label;
    updateResend();
  }
}
authSubmit.addEventListener("click",()=>submitAuth());
resend.addEventListener("click",()=>submitAuth(true));
for (const input of [passwordInput,codeInput,confirmPassword,emailInput,newPassword]) {
  input.addEventListener("keydown",e=>{
    if (e.key!=="Enter") return;
    if (input===emailInput && authMode!=="forgot") return passwordInput.focus();
    if (input===codeInput && authMode==="reset") return newPassword.focus();
    if (input===newPassword) return confirmPassword.focus();
    submitAuth();
  });
}
document.getElementById("logout-btn").addEventListener("click", () => {
  if (sharing.hasLinks() && !confirm("Logging out pauses updates from this tab. Anyone with a link can still see the last position until it expires. To revoke it first, cancel and use Stop sharing. Log out?")) return;
  logout();
});
window.addEventListener("storage", event => {
  if (event.key==="safeher-token" && event.newValue!==token) location.reload();
});

// On page load: if we already have a token, check it and go straight in.
(async function start() {
  if (!token) return logout();
  const res = await fetch("/api/me", { headers: { Authorization: "Bearer " + token } });
  if (res.ok) showApp(await res.json());
  else logout();
})();
