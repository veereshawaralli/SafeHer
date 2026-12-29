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
  const who = currentUser ? currentUser.name : "Your contact";
  const where = lastLocation && Date.now() - lastLocation.at < 60000
    ? `Last recorded position: https://maps.google.com/?q=${lastLocation.lat},${lastLocation.lng}`
    : "I could not get my location.";
  const text = `${who} here. I need help. ${where} Please call me now.`;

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
const channelStatus = document.getElementById("channel-status");
const channelHint = document.getElementById("channel-hint");
async function channelSettings() {
  const session = token;
  try {
    const res = await api("/api/channels");
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (session !== token) return;
    document.getElementById("account-id").textContent = data.accountId;
    const labels = {live:"Cloud API enabled",demo:"simulation only",off:"off",incomplete:"setup incomplete"};
    channelStatus.textContent = "Auto WhatsApp: " + labels[data.whatsapp] +
      " · Email: " + (data.emailEnabled ? data.emailProvider + " configured" : "off");
    channelHint.textContent = data.whatsapp === "live"
      ? "Only approved, opted-in numbers qualify. The 24-hour window applies. Delivery is unconfirmed."
      : (data.emailEnabled ? "Only email can send automatically." : "No automatic messages will leave this server.");
    optRow.hidden = !["demo","live"].includes(data.whatsapp);
  } catch {
    if (session === token) channelStatus.textContent = "Unable to check alert settings.";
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
      await api("/api/contacts/" + c.id, { method: "DELETE" });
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
          if (!c.whatsappOptIn && !confirm("Has this contact agreed to automatic WhatsApp alerts with your location for SOS and missed check-ins?")) return;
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
  try {
    const point = await getLocation();
    if (token !== session) return;
    const res = await api("/api/sos", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({lat:point?.lat ?? null,lng:point?.lng ?? null})
    });
    const data = await res.json();
    if (token !== session) return;
    if (!res.ok) return setStatus(data.error || "Alert failed.", "error");
    const w = data.whatsapp;
    const partial = w.skipped || w.failed || w.unknown || w.windowClosed || w.authError || data.email.failed || data.email.unknown;
    setStatus((point ? "" : "Location unavailable. ") + resultText(data),
      data.status === "submitted" && !partial ? "ok" : "error");
  } catch {
    if (token === session) setStatus("Request status unknown. Contact someone directly.", "error");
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

document.getElementById("journey-start").addEventListener("click", async () => {
  setJourneyMsg("Getting your location...");
  const location = await getLocation();

  const res = await api("/api/journey/start", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      minutes: document.getElementById("journey-mins").value,
      lat: location ? location.lat : null,
      lng: location ? location.lng : null,
    }),
  });
  const data = await res.json();

  if (!res.ok) {
    setJourneyMsg(data.error || "Could not start the journey.", "error");
    return;
  }
  setJourneyMsg("Journey started. Stay safe!", "ok");
  showJourney("active", data.endsAt);
});

document.getElementById("journey-cancel").addEventListener("click", async () => {
  const response = await api("/api/journey/cancel", { method: "POST" });
  if (!response.ok) return setJourneyMsg("Could not cancel. Check the timer status.", "error");
  setJourneyMsg("Glad you're safe. Timer cancelled.", "ok");
  showJourney("none");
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

let needsInvite = false;
fetch("/api/config").then(r=>r.json()).then(data=>{
  needsInvite = data.inviteRequired;
  document.getElementById("invite-row").hidden = !needsInvite || authMode !== "register";
});
function setAuthMode(mode) {
  document.getElementById("invite-row").hidden = !needsInvite || mode !== "register";
  authMode = mode;
  const reg = mode === "register";
  document.getElementById("auth-name-row").hidden = !reg;
  document.getElementById("auth-title").textContent = reg ? "Create your account" : "Log in";
  document.getElementById("auth-submit").textContent = reg ? "Create account" : "Log in";
  document.getElementById("auth-switch").textContent = reg
    ? "I already have an account"
    : "Create a new account";
  authMsg.textContent = "";
}

function showApp(user) {
  currentUser = user;
  channelSettings();
  authScreen.hidden = true;
  appArea.hidden = false;
  document.getElementById("who").textContent = "Signed in as " + user.name;
  loadContacts();
  refreshJourney();
}

function logout() {
  token = null;
  currentUser = null;
  lastLocation = null;
  optRow.hidden = true;
  autoCheck.checked = false;
  document.getElementById("account-id").textContent = "";
  channelStatus.textContent = "Checking alert settings…";
  channelHint.textContent = "";
  contactList.replaceChildren();
  contactMsg.textContent = "";
  for (const key of ["c-name","c-email","c-phone"]) document.getElementById(key).value = "";
  setStatus("");
  setJourneyMsg("");
  showJourney("none");
  localStorage.removeItem("safeher-token");
  appArea.hidden = true;
  authScreen.hidden = false;
  document.getElementById("auth-password").value = "";
  setAuthMode("login");
}

document.getElementById("auth-switch").addEventListener("click", () => {
  setAuthMode(authMode === "login" ? "register" : "login");
});

async function submitAuth() {
  authMsg.textContent = "";
  const body = {
    email: document.getElementById("auth-email").value,
    password: document.getElementById("auth-password").value,
  };
  if (authMode === "register" && needsInvite) body.invite = document.getElementById("invite").value;
  if (authMode === "register") body.name = document.getElementById("auth-name").value;

  const res = await fetch("/api/" + authMode, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();

  if (!res.ok) {
    authMsg.textContent = data.error || "Something went wrong. Try again.";
    return;
  }
  document.getElementById("invite").value = "";
  token = data.token;
  localStorage.setItem("safeher-token", token);
  document.getElementById("auth-password").value = "";
  showApp(data.user);
}

document.getElementById("auth-submit").addEventListener("click", submitAuth);
document.getElementById("auth-password").addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitAuth();
});
document.getElementById("logout-btn").addEventListener("click", logout);

// On page load: if we already have a token, check it and go straight in.
(async function start() {
  if (!token) return logout();
  const res = await fetch("/api/me", { headers: { Authorization: "Bearer " + token } });
  if (res.ok) showApp(await res.json());
  else logout();
})();
