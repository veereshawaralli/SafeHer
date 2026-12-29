const {alertTemplate,locationText} = require("./alert-templates");
// Server only. Text messages require an open Meta customer service window.
// Never retry an ambiguous result or switch to a billable template.
function phoneNumber(raw) {
  if (typeof raw !== "string") return null;
  const n = raw.replace(/[\s().-]/g, "");
  if (/^0?[6-9]\d{9}$/.test(n)) return "91" + n.slice(-10);
  if (/^\+[1-9]\d{7,14}$/.test(n) || /^91[6-9]\d{9}$/.test(n)) return n.replace(/^\+/, "");
  return null;
}

function message(name,type,lat,lng) {
  return alertTemplate(name,type,lat,lng).whatsapp;
}

function createAlerts(env = process.env, request = global.fetch, mail = require("nodemailer"), receipts=null, origin=null) {
  const mode = env.WHATSAPP_MODE || "demo";
  const version = env.WHATSAPP_VERSION || "v27.0";
  const sender = env.WHATSAPP_PHONE_NUMBER_ID;
  const token = env.WHATSAPP_TOKEN;
  const restricted = Boolean(env.WHATSAPP_ALLOWED?.trim());
  const allowed = new Set((env.WHATSAPP_ALLOWED || "").split(",").map(phoneNumber).filter(Boolean));
  const ready = /^v\d+\.\d+$/.test(version) && /^\d+$/.test(sender || "") && token &&
    (!restricted || allowed.size) && env.JWT_SECRET?.length >= 32 &&
    env.JWT_SECRET !== "change-this-to-a-long-random-text";
  const key = env.BREVO_API_KEY?.trim();
  const from = env.BREVO_SENDER_EMAIL?.trim();
  const brevo = Boolean(key || from);
  const emailEnabled = brevo ? Boolean(key && from && /^[^@\s]+@[^@\s]+$/.test(from))
                             : Boolean(env.EMAIL_USER && env.EMAIL_PASS);
  const otpEnabled = brevo && emailEnabled;
  function settings(id) {
    let whatsapp = mode;
    if (!["demo","off","live"].includes(mode) || (mode === "live" && !ready)) whatsapp = "incomplete";
    return { whatsapp, emailEnabled,
      emailProvider: emailEnabled ? (brevo ? "Brevo" : "SMTP") : null };
  }
  function eligible(id, phone) {
    const n = phoneNumber(phone);
    const current = settings(id).whatsapp;
    return !!n && (current === "demo" || (current === "live" && (!restricted || allowed.has(n))));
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
  async function whatsapp(id, numbers, skipped, content, record) {
    const state = settings(id).whatsapp;
    const result = { mode: state, accepted: 0, skipped, simulated: 0,
      failed: 0, windowClosed: 0, authError: 0, unknown: 0 };
    if (state === "demo") result.simulated = numbers.size;
    if (state === "live") {
      const outcomes = await Promise.all([...numbers].map(async ([n,c]) =>
        record(c,await sendOne(n,content(c).whatsapp))));
      for (const key of outcomes) result[key]++;
    }
    return result;
  }
  async function sendBrevo(to, subject, text, html) {
    if (!otpEnabled) return "failed";
    try {
      const response = await request("https://api.brevo.com/v3/smtp/email", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
        headers: { "api-key": key, "content-type":"application/json", accept:"application/json" },
        body: JSON.stringify({ sender:{ name:"SafeHer", email:from },
          to:[{email:to}], subject, textContent:text, htmlContent:html })
      });
      if (!response.ok) return "failed";
      return (await response.json())?.messageId ? "accepted" : "unknown";
    } catch {
      // Provider may already have accepted the request. Never retry automatically.
      return "unknown";
    }
  }
  async function email(targets, content, record) {
    const result = { enabled: emailEnabled, accepted: 0, failed: 0 };
    if (!result.enabled) return result;
    if (brevo) {
      result.unknown = 0;
      // Separate requests keep contacts private from one another.
      const responses = await Promise.all([...targets].map(async ([to,c]) => {
        const {subject,text,html}=content(c);
        return record(c,await sendBrevo(to,subject,text,html));
      }));
      for (const outcome of responses) result[outcome]++;
      return result;
    }
    try {
      const auth = { user: env.EMAIL_USER, pass: env.EMAIL_PASS };
      const port = Number(env.SMTP_PORT) || 587;
      const transport = mail.createTransport({
        ...(env.SMTP_HOST ? {host: env.SMTP_HOST, port, secure: port === 465} : {service:"gmail"}),
        auth, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000
      });
      const results = await Promise.allSettled([...targets].map(async ([to,c]) => {
        const {subject,text,html}=content(c);
        const response=await transport.sendMail({
          from: env.EMAIL_FROM || env.EMAIL_USER, to: {address:to}, subject, text, html
        });
        if (response?.accepted?.length) record(c,"accepted");
        return response;
      }));
      result.accepted = results.filter(r => r.status==="fulfilled" && r.value?.accepted?.length).length;
    } catch { /* Return counts only. Provider errors may contain personal information. */ }
    result.failed = targets.size - result.accepted;
    return result;
  }
  async function notify(user, type, lat, lng, live=null) {
    // Keep a single destination per channel and one response link per contact.
    const numbers=new Map(), targets=new Map(), reached=new Set();
    let skipped=0;
    for (const c of user.contacts) {
      const address=c.email?.trim();
      if (emailEnabled && address && !targets.has(address)) targets.set(address,c);
      if (c.whatsappOptIn!==true) continue;
      if (!eligible(user.id,c.phone)) { skipped++; continue; }
      const n=phoneNumber(c.phone);
      if (!numbers.has(n)) numbers.set(n,c);
    }
    const recipients=new Set(targets.values());
    if (settings(user.id).whatsapp==="live") for (const c of numbers.values()) recipients.add(c);
    const emergency=type==="sos" || type==="journey";
    let batch=null;
    if (receipts && emergency && recipients.size && origin) {
      // An optional response link must never hold up emergency delivery indefinitely.
      let timer;
      try {
        const pending=receipts.issue(user,type,[...recipients],origin);
        batch=await Promise.race([
          pending,
          new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1500);})
        ]);
        if (!batch) {
          // A late insert has no corresponding message. Remove it when it completes.
          pending.then(late=>late && receipts.discard(late.id,[...late.links.keys()]))
            .catch(()=>console.warn("Late response cleanup deferred."));
        }
      } catch { console.warn("Sending alert without acknowledgement links."); }
      finally { clearTimeout(timer); }
    }
    const now=new Date();
    const content=c=>alertTemplate(user.name,type,lat,lng,now,live,batch?.links.get(c.id));
    function record(c,outcome) {
      if (outcome==="accepted" || outcome==="unknown") reached.add(c.id);
      return outcome;
    }
    const [wa, em] = await Promise.all([
      whatsapp(user.id,numbers,skipped,content,record), email(targets,content,record)
    ]);
    if (batch) {
      const failed=[...batch.links.keys()].filter(id=>!reached.has(id));
      await receipts.discard(batch.id,failed).catch(()=>console.warn("Response cleanup deferred."));
    }
    const status = wa.accepted + em.accepted ? "submitted" :
      (em.unknown || wa.unknown ? "unknown" : wa.simulated && !em.enabled ? "simulated" : "failed");
    const result={ status, whatsapp: wa, email: em };
    if (emergency && receipts && reached.size) result.acknowledgements=!!batch;
    return result;
  }
  return { settings, eligible, notify, otpEnabled, sendBrevo };
}
module.exports = { createAlerts, phoneNumber, locationText, message };
