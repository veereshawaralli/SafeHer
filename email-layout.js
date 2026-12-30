// Shared by Brevo and SMTP. All essential information stays in text if images are blocked.
const { publicOrigin } = require("./tracking");

function escapeHtml(value) {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

function logoUrl(env) {
  // Email clients cannot fetch localhost. Never include a recipient or a link token.
  const origin = publicOrigin(env);
  const site = origin?.startsWith("https://") ? origin : "https://safeher-wd9a.onrender.com";
  return site + "/guardian.png";
}

const themes = {
  account: ["#f3ebfc", "#70277e"],
  sos: ["#ffe8ed", "#ac1233"],
  journey: ["#fff0d9", "#924008"],
  "journey-start": ["#e2f6ef", "#116348"],
};

function button(url, label, secondary = false) {
  const bg = secondary ? "#ffffff" : "#6f267d";
  const ink = secondary ? "#6f267d" : "#ffffff";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr><td align="center" bgcolor="${bg}" style="border:1px solid ${secondary ? "#c7a5d4" : bg};border-radius:12px;mso-padding-alt:13px 10px">
      <a href="${escapeHtml(url)}" style="display:block;padding:13px 10px;color:${ink};font-size:16px;line-height:22px;font-weight:bold;text-decoration:none">${label}</a>
    </td></tr>
  </table>`;
}

function panel(content, align = "left") {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr><td align="${align}" bgcolor="#f8f3fc" style="padding:20px 5%;border:1px solid #e8d9f1;border-radius:16px;color:#32163e">${content}</td></tr>
  </table>`;
}

function emailCard({
  subject,
  preview,
  kind = "account",
  label,
  headline,
  action,
  timing,
  body,
  tip,
  footer,
}) {
  const [tint, ink] = themes[kind];
  const align = kind === "account" ? "center" : "left";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no">
<title>${escapeHtml(subject)}</title>
<style>
  table,td {mso-table-lspace:0;mso-table-rspace:0}
  td {font-family:Arial,Helvetica,sans-serif}
  @media only screen and (max-width:480px) {
    .outer {padding:14px 8px !important}
    .inset {padding-left:18px !important;padding-right:18px !important}
    .heading {font-size:25px !important;line-height:31px !important}
    .wordmark {font-size:21px !important}
    .symbol {width:34px !important;height:34px !important}
    .badge {font-size:11px !important;padding:5px 8px !important}
    .digits {font-size:32px !important;letter-spacing:4px !important}
  }
</style></head>
<body style="margin:0;padding:0;background:#f5f1fa;font-family:Arial,Helvetica,sans-serif;color:#2c1135">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f1fa"><tr>
<td align="center" class="outer" style="padding:32px 12px">
<!--[if mso]><table role="presentation" width="552" border="0" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:552px;table-layout:fixed">
<tr><td bgcolor="#ffffff" style="border:1px solid #e6daee;border-radius:22px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed">
<tr><td class="inset" style="padding:22px 6%;border-bottom:1px solid #efe7f5">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
    <td valign="middle" width="1%" style="padding-right:8px"><img class="symbol" src="${escapeHtml(logoUrl(process.env))}" alt="" width="44" height="44" style="display:block;border:0;width:44px;height:44px"></td>
    <td valign="middle" class="wordmark" style="font-weight:bold;font-size:25px;line-height:30px;letter-spacing:-1px;color:#2c1135">Safe<span style="color:#782d87">Her</span></td>
    <td align="right" valign="middle"><span class="badge" style="display:inline-block;padding:6px 11px;border-radius:25px;font-size:12px;font-weight:bold;line-height:17px;background:${tint};color:${ink}">${escapeHtml(label)}</span></td>
  </tr></table>
</td></tr>
<tr><td class="inset" align="${align}" style="padding:28px 6% 24px">
  <h1 class="heading" style="margin:0;color:#2c1135;font-size:30px;line-height:36px;font-weight:bold;letter-spacing:-.8px;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(headline)}</h1>
  <p style="margin:10px 0 0;font-size:16px;line-height:24px;color:#49364f">${escapeHtml(action)}</p>
  ${timing ? `<p style="margin:9px 0 0;font-size:13px;line-height:20px;color:#725e7b">${escapeHtml(timing)}</p>` : ""}
</td></tr>
<tr><td class="inset" align="${align}" style="padding:0 6% 26px">
  ${body}
  <p style="margin:20px 0 0;font-size:14px;line-height:21px;color:#5f4c68">${escapeHtml(tip)}</p>
</td></tr>
</table>
</td></tr>
<tr><td align="center" style="padding:18px 5% 0;font-size:13px;line-height:20px;color:#705f78">${escapeHtml(footer)}</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

module.exports = { emailCard, button, panel, escapeHtml, logoUrl };
