require("dotenv").config();
const express = require("express");
const path = require("path");
let alerts;
const {passwordChangedTemplate}=require("./alert-templates");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const hosted = process.env.NODE_ENV === "production" || !!process.env.RENDER;
const {verifier,validEmail}=require("./verification");
const uri = process.env.DATABASE_URL?.trim();
if (hosted && (!(process.env.JWT_SECRET?.length >= 32) || !uri)) {
  throw Error("Set JWT_SECRET and DATABASE_URL before hosting.");
}
const tracking = require("./tracking");
let store, journeys, signup, shares;
const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || require("node:crypto").randomBytes(32).toString("hex");

const origin = tracking.publicOrigin(process.env,PORT);

if (!process.env.JWT_SECRET) {
  console.log("Note: set JWT_SECRET in .env before you share or deploy this app.");
}

app.disable("x-powered-by");
if (process.env.RENDER) app.set("trust proxy",1);
app.use((req,res,next) => {
  const frames = req.path==="/track.html" ? "frame-src https://www.openstreetmap.org; " : "";
  const streets = ["/", "/index.html"].includes(req.path) ? "img-src 'self' https://tile.openstreetmap.org; " : "";
  res.set("Content-Security-Policy", frames + streets + "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  res.set("Referrer-Policy","no-referrer");
  res.set("X-Content-Type-Options","nosniff");
  if (req.path.startsWith("/api/")) res.set("Cache-Control","no-store");
  next();
});
app.get("/healthz", async (req,res) => {
  try { res.sendStatus(await store.healthy() ? 200 : 503); }
  catch { res.sendStatus(503); }
});

app.use(express.json({limit:"16kb"}));
// Expose just the browser module. The dashboard works independently of WebGL.
app.get("/vendor/three.module.min.js", (req, res) => {
  res.sendFile(path.join(path.dirname(require.resolve("three")), "three.module.min.js"), {maxAge:"1d"});
});
app.use(express.static(path.join(__dirname, "public")));

function makeToken(user) {
  return jwt.sign({ id: user.id, version:user.sessionVersion ?? 0 }, JWT_SECRET, { expiresIn: "7d" });
}

// Express 4 does not catch errors inside async routes, so wrap them.
// Any error is passed to the error handler at the bottom of this file.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- login check: runs before every protected route ----------
async function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Please log in." });

  let session;
  try { session = jwt.verify(token, JWT_SECRET); }
  catch { return res.status(401).json({error:"Please log in again."}); }
  try {
    const user = await store.findById(session.id);
    if (!user || (session.version ?? 0)!==user.sessionVersion) return res.status(401).json({ error: "Please log in again." });
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// Public configuration reports available features, never credentials.
app.get("/api/config", (req,res) => {
  res.json({signupEnabled:alerts.otpEnabled, whatsapp:alerts.settings().whatsapp});
});

// Registration has two steps. Never accept a client assertion of email ownership.
const normalize = input => typeof input === "string" ? input.trim().toLowerCase() : "";
const passwordRule="Use a password with at least 8 characters and at most 72 bytes.";
const validPassword=password=>typeof password==="string" && password.length>=8 && Buffer.byteLength(password)<=72;
function credentials(body = {}) {
  const email = normalize(body.email);
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g," ") : "";
  const password = body.password;
  if (!name || name.length>80 || !validEmail(email))
    return {error:"Enter your name (up to 80 characters) and a valid email address."};
  if (!validPassword(password)) return {error:passwordRule};
  return {email,name,password};
}
app.post("/api/register", wrap(async (req,res)=>{
  const {email,error}=credentials(req.body);
  if (error) return res.status(400).json({error});
  if (!alerts.otpEnabled)
    return res.status(503).json({error:"Email verification is unavailable. Please contact the site administrator."});
  if (await store.findByEmail(email))
    return res.status(409).json({error:"An account with this email already exists. Please log in."});
  const {status,...data}=await signup.request(email,req.ip);
  res.status(status).json(data);
}));

app.post("/api/register/verify", wrap(async(req,res)=>{
  const {email,name,password,error}=credentials(req.body);
  if (error) return res.status(400).json({error});
  if (!await signup.limit("verify-ip",req.ip,60,15))
    return res.status(429).json({error:"Too many verification attempts. Please try later."});
  if (!await signup.verify(email,req.body.challenge,req.body.code))
    return res.status(400).json({error:"Invalid or expired code. Use the latest email or request a new code."});
  const user=await store.create(name,email,await bcrypt.hash(password,10));
  if (!user) return res.status(409).json({error:"Account already created. Please log in."});
  res.status(201).json({token:makeToken(user),user:{name:user.name,email:user.email}});
}));

// Respond before contacting Brevo so mail latency and provider failures cannot
// tell the caller which addresses are registered. Never serialize the mail job.
app.post("/api/password/forgot",wrap(async(req,res)=>{
  const email=normalize(req.body?.email);
  if (!validEmail(email)) return res.status(400).json({error:"Enter a valid email address."});
  if (!alerts.otpEnabled) return res.status(503).json({error:"Password reset is temporarily unavailable."});
  const {status,challenge,error,deliver}=await signup.prepareReset(email,req.ip,store.findByEmail);
  if (!deliver) return res.status(status).json({error});
  res.status(202).json({challenge});
  deliver().then(result=>{
    if (result && result!=="accepted") console.warn("Password reset email could not be confirmed.");
  }).catch(()=>console.error("Password reset email processing failed."));
}));

app.post("/api/password/reset",wrap(async(req,res)=>{
  const {challenge,code,password}=req.body || {};
  const email=normalize(req.body?.email);
  const invalid=()=>res.status(400).json({error:"Invalid or expired code. Use the latest reset email or request a new code."});
  if (!validEmail(email)) return invalid();
  if (!validPassword(password)) return res.status(400).json({error:passwordRule});
  if (!await signup.limit("reset-verify-ip",req.ip,60,15))
    return res.status(429).json({error:"Too many attempts. Try again later."});
  const user=await store.findByEmail(email);
  if (!await signup.verifyReset(email,challenge,code,user)) return invalid();
  const hash=await bcrypt.hash(password,10);
  if (!await store.changePassword(user.id,user.sessionVersion,hash)) return invalid();
  res.json({ok:true});
  // A delivery failure here must not undo a successful password change.
  const notice=passwordChangedTemplate();
  alerts.sendBrevo(email,notice.subject,notice.text,notice.html).then(result=>{
    if (result!=="accepted") console.warn("Password change notification could not be confirmed.");
  }).catch(()=>console.error("Password change notification failed."));
}));

app.post("/api/login", wrap(async (req, res) => {
  const email = normalize(req.body.email);
  const password = typeof req.body.password==="string" ? req.body.password : "";
  const limited=()=>res.status(429).json({error:"Too many login attempts. Please try later."});
  if (!await signup.limit("login-ip",req.ip,60,15)) return limited();
  const user = await store.findByEmail(email);
  // A successful reset starts a fresh per-account login attempt budget.
  if (!await signup.limit("login",[email,user?.sessionVersion ?? 0],15,15)) return limited();
  if (!user || !await bcrypt.compare(password, user.passwordHash)) {
    return res.status(401).json({ error: "Wrong email or password." });
  }
  res.json({ token: makeToken(user), user: { name: user.name, email: user.email } });
}));

app.get("/api/me", auth, (req, res) => {
  res.json({ name: req.user.name, email: req.user.email });
});

app.get("/api/channels", auth, (req, res) => {
  res.set("Cache-Control","no-store").json(alerts.settings(req.user.id));
});

// ---------- contacts API (only this user's contacts) ----------
app.get("/api/contacts", auth, (req, res) => {
  res.json(req.user.contacts.map(c => ({
    ...c, whatsappEligible: alerts.eligible(req.user.id,c.phone)
  })));
});

app.post("/api/contacts", auth, wrap(async (req, res) => {
  const { name, phone, email } = req.body;
  if (typeof name !== "string" || !name.trim() || name.trim().length>80 || !validEmail(normalize(email)) || (phone != null && (typeof phone !== "string" || phone.length>40))) {
    return res.status(400).json({ error: "Check the contact name, email and phone number." });
  }
  if (req.user.contacts.length >= 25 && hosted) return res.status(400).json({error:"You can save up to 25 trusted contacts."});
  const whatsappOptIn = req.body.whatsappOptIn === true;
  if (whatsappOptIn && !alerts.eligible(req.user.id, phone)) {
    return res.status(400).json({ error: "Check the mobile number and the server’s approved recipient list, or uncheck automatic WhatsApp." });
  }
  const contact = { id: require("node:crypto").randomUUID(), name:name.trim(), phone: phone || "", email:normalize(email), whatsappOptIn };
  await store.addContact(req.user.id, contact);
  res.status(201).json(contact);
}));

app.patch("/api/contacts/:id/whatsapp", auth, wrap(async (req, res) => {
  const contact = req.user.contacts.find(c => c.id === req.params.id);
  if (!contact) return res.status(404).json({ error: "Contact not found." });
  if (typeof req.body.whatsappOptIn !== "boolean" ||
      (req.body.whatsappOptIn && !alerts.eligible(req.user.id, contact.phone))) {
    return res.status(400).json({ error: "Check the phone number and approved recipient list." });
  }
  contact.whatsappOptIn = req.body.whatsappOptIn;
  await store.setOptIn(req.user.id, contact.id, contact.whatsappOptIn);
  res.json({ whatsappOptIn: contact.whatsappOptIn });
}));

app.delete("/api/contacts/:id", auth, wrap(async (req, res) => {
  // Contacts receive a shared link. Removing a recipient must invalidate it.
  if (req.user.contacts.some(c=>c.id===req.params.id)) await store.locations.revokeAll(req.user.id);
  await store.removeContact(req.user.id, req.params.id);
  res.json({ ok: true });
}));

// A failed sharing request must never prevent a regular SOS or missed check-in.
function requestedShare(body) {
  return origin && body.live===true && tracking.validPoint(body.lat,body.lng) ? tracking.newId() : null;
}
async function beginShare(user,kind,id,lat,lng,expires) {
  if (!id) return null;
  try {
    return await store.locations.begin(user,kind,id,lat,lng,expires);
  } catch {
    console.warn("Live location unavailable. Keeping the original alert.");
    return null;
  }
}
function summary(row) {
  if (!row) return null;
  const {id,kind,expires,updated}=row;
  return {id,kind,expires,updated};
}
function forContact(row) {
  return row && {url:shares.link(row),updated:row.updated,expires:row.expires};
}

app.get("/api/live",auth,wrap(async(req,res)=>{
  res.json({sessions:await store.locations.active(req.user.id)});
}));

app.post("/api/live/update",auth,wrap(async(req,res)=>{
  const {id,lat,lng}=req.body || {};
  if (!tracking.validId(id) || !tracking.validPoint(lat,lng))
    return res.status(400).json({error:"Invalid location."});
  if (!await store.locations.update(req.user.id,id,lat,lng))
    return res.status(410).json({error:"Sharing ended."});
  res.json({ok:true});
}));

app.post("/api/live/stop",auth,wrap(async(req,res)=>{
  if (!tracking.validId(req.body?.id)) return res.sendStatus(400);
  await store.locations.stop(req.user.id,req.body.id);
  res.json({ok:true});
}));

app.post("/api/live/view",wrap(async(req,res)=>{
  const point=await shares.view(req.body?.key);
  if (!point) return res.status(410).json({error:"Link unavailable."});
  res.json(point);
}));

// Opening a link, including by a message scanner, never records a response.
app.get("/api/acknowledgements",auth,wrap(async(req,res)=>{
  res.json({events:await store.receipts.recent(req.user.id)});
}));
for (const action of ["preview","confirm"]) {
  app.post("/api/acknowledgements/"+action,wrap(async(req,res)=>{
    if (!req.is("application/json")) return res.sendStatus(415);
    const result=await store.receipts.access(req.body?.key,action==="confirm");
    if (!result) return res.status(410).json({error:"Link unavailable."});
    res.json(result);
  }));
}

// ---------- SOS API ----------
app.post("/api/sos", auth, wrap(async (req, res) => {
  const { lat, lng } = req.body;

  if (req.user.contacts.length === 0) {
    return res.status(400).json({ error: "Add at least one trusted contact first." });
  }

  if (!await signup.limit("sos",req.user.id,6,10))
    return res.status(429).json({error:"Too many SOS requests. No alert was sent. Call for help directly."});
  const row=await beginShare(req.user,"sos",requestedShare(req.body),lat,lng,Date.now()+tracking.hour);
  const result = await alerts.notify(req.user, "sos", lat, lng, forContact(row));
  res.json({...result,live:summary(row)});
}));

// ---------- Safe-journey timer API ----------

app.get("/api/journey", auth, wrap(async (req,res) => res.json({...await journeys.get(req.user.id),serverNow:Date.now()})));

app.post("/api/journey/start", auth, wrap(async (req, res) => {
  const { minutes, lat, lng } = req.body;
  const mins = Number(minutes);
  const id = req.user.id;

  if (!mins || mins < 1 || mins > 720) {
    return res.status(400).json({ error: "Enter minutes between 1 and 720." });
  }
  if (req.user.contacts.length === 0) {
    return res.status(400).json({ error: "Add at least one trusted contact first." });
  }
  if (!await signup.limit("journey",id,12,10))
    return res.status(429).json({error:"Too many journey starts. Please try later."});
  const durationMs = Math.round(mins * 60000);
  const endsAt = Date.now() + durationMs;
  const shareId=requestedShare(req.body);
  if (!await journeys.start(id,endsAt,lat,lng,shareId,durationMs))
    return res.status(409).json({error:"Alert submission in progress."});
  const row=await beginShare(req.user,"journey",shareId,lat,lng,endsAt+tracking.hour);
  const dispatch=row ? await alerts.notify(req.user,"journey-start",lat,lng,forContact(row)) : null;
  res.json({status:"active",endsAt,durationMs,serverNow:Date.now(),live:summary(row),dispatch});
}));

app.post("/api/journey/cancel", auth, wrap(async (req,res) => {
  const id = req.user.id;
  if (!await journeys.cancel(id) && (await journeys.get(id)).status !== "none")
    return res.status(409).json({error:"The timer has expired. Alerts may already have been submitted."});
  // The deleted timer already invalidates its link. Purge the last fix too.
  await store.locations.purge().catch(()=>console.warn("Location cleanup deferred."));
  res.json({status:"none"});
}));

// ---------- last resort: any unexpected error ends up here ----------
app.use((err, req, res, next) => {
  console.error("Request failed:", err.name);
  res.status(500).json({ error: "Something went wrong on the server. Try again." });
});

async function start() {
  store = uri ? await require("./postgres").openPostgres(uri)
              : require("./database").openStore(process.env.SQLITE_PATH || undefined);
  alerts = require("./alerts").createAlerts(process.env,global.fetch,require("nodemailer"),store.receipts,origin);
  signup = verifier(store.verification,JWT_SECRET,alerts.sendBrevo);
  if (!alerts.otpEnabled) console.warn("Signup requires BREVO_API_KEY and BREVO_SENDER_EMAIL.");
  const purge = () => store.verification.purge(Date.now()).catch(()=>console.error("Could not expire verification records."));
  purge();
  setInterval(purge, 600000).unref();
  shares=tracking.sharing(store.locations,JWT_SECRET,origin);
  journeys = store.journeys({
    async notify(user,type,lat,lng,id) {
      if (id && origin) {
        const row=await store.locations.read(id).catch(()=>null);
        if (row) return alerts.notify(user,type,row.lat,row.lng,forContact(row));
      }
      return alerts.notify(user,type,lat,lng);
    }
  });
  const expire=()=>{
    store.locations.purge().catch(()=>console.warn("Location cleanup deferred."));
    store.receipts.purge().catch(()=>console.warn("Acknowledgement cleanup deferred."));
  };
  expire();
  setInterval(expire,60000).unref();
  const server = app.listen(PORT, process.env.HOST || (hosted ? "0.0.0.0" : "127.0.0.1"), () => {
    console.log((uri ? "PostgreSQL" : "SQLite") + " ready. SafeHer listening on port " + server.address().port);
  });
}
start().catch(err => {
  // Connection strings may contain passwords.
  console.error("Database startup failed. Check the connection and permissions.",err.code || err.name);
  process.exitCode = 1;
});
