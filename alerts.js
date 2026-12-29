// Server only. Text messages require an open Meta customer service window.
// Never retry an ambiguous result or switch to a billable template.
function phoneNumber(raw) {
  if (typeof raw !== "string") return null;
  const n = raw.replace(/[\s().-]/g, "");
  if (/^0?[6-9]\d{9}$/.test(n)) return "91" + n.slice(-10);
  if (/^\+[1-9]\d{7,14}$/.test(n) || /^91[6-9]\d{9}$/.test(n)) return n.replace(/^\+/, "");
  return null;
}

function locationText(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180)
    return "Location unavailable.";
  return "Location: https://maps.google.com/?q=" + lat + "," + lng;
}

function message(name, type, lat, lng) {
  const who = String(name).replace(/\s+/g, " ").trim().slice(0, 80);
  const where = locationText(lat, lng);
  return type === "journey"
    ? "SafeHer | Missed check-in\n" + who + " did not check in on time. Please call them now.\nAt journey start: " + where
    : "SafeHer | SOS\n" + who + " needs help. Please call them now.\n" + where;
}

function createAlerts(env = process.env, request = global.fetch, mail = require("nodemailer")) {
  const mode = env.WHATSAPP_MODE || "demo";
  const version = env.WHATSAPP_VERSION || "v27.0";
  const sender = env.WHATSAPP_PHONE_NUMBER_ID;
  const token = env.WHATSAPP_TOKEN;
  const owner = env.WHATSAPP_OWNER_ID;
  const allowed = new Set((env.WHATSAPP_ALLOWED || "").split(",").map(phoneNumber).filter(Boolean));
  const ready = /^v\d+\.\d+$/.test(version) && /^\d+$/.test(sender || "") && token &&
    /^[0-9a-f]{24}$/.test(owner || "") && allowed.size && env.JWT_SECRET?.length >= 32 &&
    env.JWT_SECRET !== "change-this-to-a-long-random-text";
  const emailEnabled = Boolean(env.EMAIL_USER && env.EMAIL_PASS);
  const emailAllowed = id => emailEnabled && (!(env.NODE_ENV === "production" || env.RENDER) || (owner && id === owner)) === true;
  function settings(id) {
    let whatsapp = mode;
    if (!["demo","off","live"].includes(mode) || (mode === "live" && !ready)) whatsapp = "incomplete";
    else if (mode === "live" && id !== owner) whatsapp = "off";
    return { accountId: id, whatsapp, emailEnabled:emailAllowed(id) };
  }
  function eligible(id, phone) {
    const n = phoneNumber(phone);
    const current = settings(id).whatsapp;
    return !!n && (current === "demo" || (current === "live" && allowed.has(n)));
  }
  async function sendOne(to, body) {
    try {
      const res = await request("https://graph.facebook.com/" + version + "/" + sender + "/messages", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual",
          to: "+" + to, type: "text", text: { preview_url: false, body } })
      });
      const data = await res.json();
      if (res.ok && data.messages?.[0]?.id) return "accepted";
      if (data.error?.code === 131047) return "windowClosed";
      if (data.error?.code === 190 || res.status === 401) return "authError";
      return "failed";
    } catch {
      return "unknown";
    }
  }
  async function whatsapp(id, contacts, text) {
    const state = settings(id).whatsapp;
    const numbers = new Set();
    const result = { mode: state, accepted: 0, skipped: 0, simulated: 0,
      failed: 0, windowClosed: 0, authError: 0, unknown: 0 };
    for (const c of contacts) {
      if (c.whatsappOptIn !== true) continue;
      if (!eligible(id,c.phone)) { result.skipped++; continue; }
      numbers.add(phoneNumber(c.phone));
    }
    if (state === "demo") result.simulated = numbers.size;
    if (state === "live") {
      const outcomes = await Promise.all([...numbers].map(n => sendOne(n,text)));
      for (const key of outcomes) result[key]++;
    }
    return result;
  }
  async function email(id, contacts, subject, text) {
    const result = { enabled: emailAllowed(id), accepted: 0, failed: 0 };
    if (!result.enabled) return result;
    const targets = [...new Set(contacts.map(c => c.email).filter(Boolean))];
    try {
      const auth = { user: env.EMAIL_USER, pass: env.EMAIL_PASS };
      const port = Number(env.SMTP_PORT) || 587;
      const transport = mail.createTransport({
        ...(env.SMTP_HOST ? {host: env.SMTP_HOST, port, secure: port === 465} : {service:"gmail"}),
        auth, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
      });
      const results = await Promise.allSettled(targets.map(to => transport.sendMail({
        from: env.EMAIL_FROM || env.EMAIL_USER, to: {address:to}, subject, text
      })));
      result.accepted = results.filter(r => r.status==="fulfilled" && r.value?.accepted?.length).length;
    } catch { /* Return counts only. Provider errors may contain personal information. */ }
    result.failed = targets.length - result.accepted;
    return result;
  }
  async function notify(user, type, lat, lng) {
    const body = message(user.name, type, lat, lng);
    const subject = type === "journey" ? "SafeHer: missed check-in" : "SafeHer: SOS";
    const [wa, em] = await Promise.all([whatsapp(user.id,user.contacts,body), email(user.id,user.contacts,subject,body)]);
    const status = wa.accepted + em.accepted ? "submitted" :
      (wa.simulated && !em.enabled ? "simulated" : "failed");
    return { status, whatsapp: wa, email: em };
  }
  return { settings, eligible, notify };
}
module.exports = { createAlerts, phoneNumber, locationText, message };
