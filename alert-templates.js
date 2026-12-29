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

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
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
  const unavailable = journey ? "No location was recorded at the start of the journey." : "No location was shared with this SOS.";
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

  const ackCard = ack ? `
    <a href="${escapeHtml(ackUrl)}" style="display:block;background:#244ca5;border-radius:9px;padding:15px 8px;color:#fff;text-align:center;text-decoration:none;font:bold 16px Arial,sans-serif">Confirm receipt</a>
    <p style="margin:10px 0 20px;color:#385661;font:14px/20px Arial,sans-serif">Confirm within one hour to let the sender know you saw this alert. Keep this link private.</p>` : "";
  const liveCard = live ? `
    <a href="${escapeHtml(live.url)}" style="display:block;background:#14213d;border-radius:9px;padding:15px 8px;color:#fff;text-align:center;text-decoration:none;font:bold 16px Arial,sans-serif">View live location</a>
    <p style="margin:10px 0 20px;color:#385661;font:14px/20px Arial,sans-serif">${note}</p>` : "";
  const accent = start ? "#47d4bb" : journey ? "#f4ad45" : "#ff6570";
  const tagBg = start ? "#d7faf2" : journey ? "#fff1d6" : "#ffe7e9";
  const tagInk = start ? "#075e58" : journey ? "#874206" : "#aa2036";
  const map = url ? `
    <p style="margin:0 0 6px;color:#285861;font:bold 15px/21px Arial,sans-serif">${where}</p>
    <p style="margin:0 0 16px;font:15px/21px 'Courier New',monospace;color:#385661">${lat.toFixed(6)}, ${lng.toFixed(6)}</p>
    <table role="presentation" cellspacing="0" cellpadding="0" width="100%"><tr>
      <td bgcolor="#006961" align="center" style="border-radius:9px;mso-padding-alt:15px">
        <a href="${escapeHtml(url)}" style="display:block;padding:15px 8px;color:#ffffff;text-decoration:none;font:bold 16px/21px Arial,sans-serif">Open in Google Maps</a>
      </td>
    </tr></table>` : `
    <p style="margin:0 0 5px;color:#285861;font:bold 16px/22px Arial,sans-serif">Location unavailable</p>
    <p style="margin:0;color:#385661;font:15px/22px Arial,sans-serif">${unavailable}</p>`;

  const html = emailCard({
    subject, preview:headline + ". " + action, accent, tagBg, tagInk,
    label, headline, action, panel:ackCard+liveCard+map, tip,
    details:`  <p style="margin:0 0 22px;font:13px/20px Arial,sans-serif;color:#526779">${timing}</p>`,
    footer:"You received this alert as a trusted contact in SafeHer."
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
  const panel = `<div style="text-align:center;color:#075e58">
    <p style="margin:0;font:bold 12px/18px Arial,sans-serif;letter-spacing:1.4px;text-transform:uppercase">Verification code</p>
    <p dir="ltr" style="margin:9px 0 7px;padding-left:5px;letter-spacing:5px;white-space:nowrap;color:#112741;font-size:36px;line-height:44px;font-weight:bold;font-family:'Courier New',monospace;user-select:all">${code}</p>
    <p style="margin:0;font:15px/21px Arial,sans-serif">${expiry}</p>
  </div>`;
  const html = emailCard({
    subject, preview:(reset ? "Reset your SafeHer password." : "Finish setting up your SafeHer account.") +
      " Your one-time code expires in " + minutes + (minutes === 1 ? " minute." : " minutes."),
    accent:"#72e2c9", tagBg:"#d6f7ee", tagInk:"#08574f", label:reset ? "Password reset" : "Sign-up",
    headline:reset ? "Reset your password" : "Verify your email", action, panel, tip, footer
  });
  return {subject,text,html};
}

function emailCard({subject,preview,accent,tagBg,tagInk,label,headline,action,details="",panel,tip,footer}) {
  // Inline styles and presentation tables also work when remote images are blocked.
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${subject}</title></head>
<body style="margin:0;padding:0;background:#eef3f6;color:#132841;font-family:Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef3f6"><tr>
<td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:540px;table-layout:fixed;border-radius:16px;overflow:hidden">
<tr><td bgcolor="#112741" style="border-top:5px solid ${accent};padding:19px 6%">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
    <td style="font:bold 25px/32px Arial,sans-serif;letter-spacing:-1px;color:#ffffff">Safe<span style="color:#72e2c9">Her</span></td>
    <td align="right"><span style="display:inline-block;border-radius:6px;padding:5px 9px;background:${tagBg};color:${tagInk};font:bold 11px/17px Arial,sans-serif;letter-spacing:1px;text-transform:uppercase">${label}</span></td>
  </tr></table>
</td></tr>
<tr><td style="padding:28px 6% 24px">
  <h1 style="margin:0 0 10px;color:#112741;font:bold 29px/35px Arial,sans-serif;letter-spacing:-.7px;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(headline)}</h1>
  <p style="margin:0 0 12px;font:17px/25px Arial,sans-serif;color:#253c51">${action}</p>
${details}
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td bgcolor="#edf8f6" style="padding:18px;border-radius:12px">${panel}</td></tr>
  </table>
  <p style="margin:20px 0 0;font:14px/21px Arial,sans-serif;color:#445b70">${tip}</p>
</td></tr>
<tr><td style="border-top:1px solid #e0e9ed;padding:16px 6%;font:13px/19px Arial,sans-serif;color:#526779">${escapeHtml(footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

function passwordChangedTemplate() {
  const subject="Your SafeHer password was changed";
  const action="Your password has been reset. You’re signed out on all devices.";
  const tip="If you didn’t make this change, secure your email account and reset your SafeHer password immediately.";
  const footer="SafeHer will never ask you to share a verification code.";
  const html=emailCard({subject,preview:action,accent:"#72e2c9",tagBg:"#d6f7ee",tagInk:"#08574f",
    label:"Security",headline:"Password changed",action,panel:tip,tip:"Sign in again with your new password.",footer});
  return {subject,text:[action,tip,footer].join("\n\n"),html};
}

module.exports = {alertTemplate,locationText,verificationTemplate,passwordChangedTemplate};
