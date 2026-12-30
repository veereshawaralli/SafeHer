const { emailCard, button, panel, escapeHtml } = require("./email-layout");

// The timestamp records alert creation. A journey's coordinates can be much older.
const timeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone:"Asia/Kolkata", day:"numeric", month:"short", year:"numeric",
  hour:"numeric", minute:"2-digit", hour12:true
});

function mapLink(lat,lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180)
    return null;
  return "https://maps.google.com/?q=" + lat + "," + lng;
}

function locationText(lat,lng) {
  const url = mapLink(lat,lng);
  return url ? "Location: " + url : "Location unavailable.";
}

function alertTemplate(name,type,lat,lng,now=new Date(),live=null,ackUrl=null) {
  const journey = type === "journey";
  const who = Array.from(String(name || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g," ")
    .replace(/\s+/g," ").trim()).slice(0,80).join("") || "Your contact";
  const start = type === "journey-start";
  const label = start ? "Journey started" : journey ? "Missed check-in" : "SOS alert";
  const headline = who + (start ? " shared a journey" : journey ? " missed a check-in" : " needs help");
  const action = start ? "This is a location update. No emergency has been reported."
    : journey ? "Their journey timer expired. Please call them now."
    : "Please call them now and ask if they’re safe.";
  const stamp = value => timeFormat.format(value).replace(/\s+/g," ") + " IST";
  const when = stamp(now);
  const url = mapLink(lat,lng);
  const where = journey && live ? "Last recorded position · " + stamp(live.updated)
    : journey || start ? "Journey starting point" : "Location at SOS";
  const unavailable = journey || start ? "No location was recorded at the start of the journey." : "No location was shared with this SOS.";
  const tip = start ? "Please keep this link private. Replies here won’t reach the traveller."
    : "Call their personal number. Replies to this alert won’t reach them.";
  const subject = "SafeHer • " + label;
  const timing = (start ? "Journey started " : "Alert created ") + when;
  const note = live ? "Anyone with this link can view updates until " + stamp(live.expires) +
    " or until sharing stops. Check the last update time." : "";
  const follow = live ? "View live location\n" + live.url + "\n" + note : "";
  const ack = !start && ackUrl ? "Confirm receipt within 1 hour. Keep this link private.\n"+ackUrl : "";
  const text = [headline,action,tip,timing,ack,follow,url ? where + "\n" + url : unavailable].filter(Boolean).join("\n\n");

  const chatName = who.replace(/[*_`~]/g," ").replace(/\s+/g," ").trim() || "Your contact";
  const whatsapp = [
    (start ? "📍" : journey ? "⏱️" : "🚨") + " *SafeHer • " + label + "*",
    start ? "*" + chatName + "* shared a journey. " + action
      : journey ? "*" + chatName + "* didn’t check in before their journey timer ended."
      : "*" + chatName + "* sent an SOS.",
    start ? tip : "*Please call them now.*\nReplies here won’t reach them.",
    timing, ack, follow, url ? "📍 *" + where + "*\n" + url : unavailable
  ].filter(Boolean).join("\n\n");

  // Use one primary map action. Keep the static position separate from live updates.
  const location = url ? `
    <p style="margin:0 0 5px;color:#492154;font-size:15px;line-height:21px;font-weight:bold">${escapeHtml(where)}</p>
    <p dir="ltr" style="margin:0 0 15px;font:15px/21px 'Courier New',monospace;color:#5f4c68">${lat.toFixed(6)}, ${lng.toFixed(6)}</p>`
    : `<p style="margin:0;color:#492154;font-size:15px;line-height:22px">${unavailable}</p>`;
  const map = !url ? "" : live
    ? `<p style="margin:14px 0 0;text-align:center;font-size:15px;line-height:22px"><a href="${escapeHtml(url)}" style="color:#6f267d;font-weight:bold;text-decoration:underline">Open in Google Maps</a></p>`
    : button(url,"Open in Google Maps");
  const liveAction = live ? `
    ${button(live.url,"View live location")}
    <p style="margin:12px 0 0;color:#5f4c68;font-size:14px;line-height:21px">${escapeHtml(note)}</p>` : "";
  const confirm = ack ? `
    <p style="margin:22px 0 12px;color:#49364f;font-size:15px;line-height:22px">Let the sender know you saw this alert. Confirm within one hour and keep the link private.</p>
    ${button(ackUrl,"Confirm receipt",Boolean(url || live))}` : "";
  const html = emailCard({
    subject,preview:headline + ". " + action,kind:start ? "journey-start" : journey ? "journey" : "sos",
    label,headline,action,timing,body:panel(location+liveAction+map)+confirm,
    tip:start ? tip : "Replies to this email won’t reach the sender.",
    footer:"You received this email as a trusted contact in SafeHer."
  });
  return {subject,text,html,whatsapp};
}

function verificationTemplate(code,minutes,reset=false) {
  if (typeof code !== "string" || !/^\d{6}$/.test(code) || !Number.isSafeInteger(minutes) || minutes < 1)
    throw new TypeError("Invalid verification email parameters");
  const subject = reset ? "Your SafeHer password reset code" : "Your SafeHer verification code";
  const action = reset ? "Enter this code in SafeHer to choose a new password."
    : "Enter this code in SafeHer to finish creating your account.";
  const expiry = "Expires in " + minutes + (minutes === 1 ? " minute" : " minutes");
  const tip = "Only the latest code works. Never share it with anyone.";
  const footer = reset ? "If you didn’t request a reset, ignore this email. Your password hasn’t changed."
    : "If you didn’t request this code, you can ignore this email.";
  const text = [action,code,expiry + ".",tip,footer].join("\n\n");
  // Keep the code in a single text node for selection, including any leading zeros.
  const body = panel(`
    <p style="margin:0;color:#6f267d;font-weight:bold;font-size:12px;line-height:18px;letter-spacing:1.6px;text-transform:uppercase">One-time code</p>
    <p class="digits" dir="ltr" style="margin:8px 0;padding-left:5px;letter-spacing:6px;white-space:nowrap;color:#431653;font:bold 40px/48px 'Courier New',monospace;user-select:all">${code}</p>
    <p style="margin:0;color:#604c6a;font-size:14px;line-height:21px">${expiry}</p>`,"center");
  const html = emailCard({
    subject,preview:(reset ? "Reset your SafeHer password. " : "Finish setting up your SafeHer account. ")+expiry+".",
    label:reset ? "Password reset" : "Sign up",headline:reset ? "Reset your password" : "Verify your email",
    action,body,tip,footer
  });
  return {subject,text,html};
}

function passwordChangedTemplate() {
  const subject="Your SafeHer password was changed";
  const action="Your password has been reset. You’re signed out on all devices.";
  const tip="If you didn’t make this change, secure your email account and reset your SafeHer password immediately.";
  const footer="SafeHer will never ask you to share a verification code.";
  const html=emailCard({subject,preview:action,label:"Security",headline:"Password changed",action,
    body:panel(`<p style="margin:0;font-size:16px;line-height:24px">${escapeHtml(tip)}</p>`),
    tip:"Sign in again with your new password.",footer});
  return {subject,text:[action,tip,footer].join("\n\n"),html};
}

module.exports = {alertTemplate,locationText,verificationTemplate,passwordChangedTemplate};
