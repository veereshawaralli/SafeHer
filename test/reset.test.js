const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { randomBytes } = require("node:crypto");
const { mkdtempSync,rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const { setTimeout:wait } = require("node:timers/promises");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { verifier } = require("../verification");
const { openStore } = require("../database");
const email = "tester@example.invalid";

test("reset tokens are distinct from signup, throttled, short lived and single use",async t=>{
  const db=openStore(":memory:");
  t.after(()=>db.close());
  db.create("Tester",email,"hash");
  const user=db.findByEmail(email);
  let now=Date.now(), code, outcome="accepted";
  const v=verifier(db.verification,"test",async(to,subject,text)=>{
    code=text.match(/\b\d{6}\b/)[0];
    return outcome;
  },()=>now);
  async function issue() {
    const result=await v.prepareReset(email,"ip",db.findByEmail);
    assert.equal(result.status,202);
    await result.deliver();
    return result.challenge;
  }
  const check=(challenge,value=code)=>v.verifyReset(email,challenge,value,user);
  const signup=await v.request(email,"ip");
  assert.equal(await check(signup.challenge),false);
  const first=await issue();
  assert.equal(await v.verify(email,first,code),false);
  assert.equal((await v.prepareReset(email,"ip",db.findByEmail)).status,429);
  const oldCode=code;
  now+=60000;
  const next=await issue();
  assert.equal(await check(first,oldCode),false);
  const wrong=code==="000000"?"111111":"000000";
  for (let i=0;i<5;i++) assert.equal(await check(next,wrong),false);
  assert.equal(await check(next),false);
  now+=60000;
  const expired=await issue();
  now+=600000;
  assert.equal(await check(expired),false);
  outcome="failed";
  const failed=await issue();
  assert.equal(await check(failed),false);
  now+=60000;
  outcome="accepted";
  const good=await issue();
  assert.deepEqual((await Promise.all([check(good),check(good)])).sort(),[false,true]);
  assert.equal(await check(good),false);
  now+=60000;
  assert.equal((await v.prepareReset(email,"ip",db.findByEmail)).status,429);
});

test("reset preserves an existing SQLite account, replaces credentials and revokes earlier sessions", {timeout:20000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),"safeher-reset-"));
  const file=join(dir,"old.db");
  const secret=randomBytes(32).toString("hex");
  const id="test-user";
  const original="before-change", password="after-change";
  const db=new DatabaseSync(file);
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT UNIQUE COLLATE NOCASE NOT NULL,passwordHash TEXT NOT NULL) STRICT");
  db.prepare("INSERT INTO users VALUES(?,?,?,?)").run(id,"Tester",email,bcrypt.hashSync(original,4));
  db.close();
  // Child only sees fake credentials. No network requests to external providers.
  const child=spawn(process.execPath,["-e",`
    global.fetch=async (url,options)=>{
      process.send(JSON.parse(options.body));
      return {ok:true,json:async()=>({messageId:"mock"})};
    };
    require("./server");
  `],{cwd:join(__dirname,".."),stdio:["ignore","pipe","inherit","ipc"],
      env:{PORT:"0",HOST:"127.0.0.1",NODE_ENV:"test",RENDER:"",SQLITE_PATH:file,DATABASE_URL:"",
        BREVO_API_KEY:"mock",BREVO_SENDER_EMAIL:"sender@example.invalid",JWT_SECRET:secret}});
  t.after(async()=>{
    if (child.exitCode===null && !child.signalCode) {
      const stopped=once(child,"exit");
      child.kill();
      await stopped;
    }
    rmSync(dir,{recursive:true,force:true});
  });
  const emails=[];
  child.on("message",msg=>emails.push(msg));
  let base;
  for await(const line of createInterface({input:child.stdout})) {
    const port=line.match(/listening on port (\d+)/);
    if (port) {base="http://127.0.0.1:"+port[1]+"/api/";break;}
  }
  assert.ok(base);
  async function api(path,body,status,token) {
    const r=await fetch(base+path,{method:body?"POST":"GET",
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+(token||"")},
      body:JSON.stringify(body)});
    assert.equal(r.status,status,path);
    return r.json();
  }
  const legacy=jwt.sign({id},secret,{expiresIn:"1h"});
  const old=await api("login",{email,password:original},200);
  await api("contacts",{name:"Friend",email:"friend@example.invalid"},201,old.token);
  const unknown=await api("password/forgot",{email:"missing@example.invalid"},202);
  const known=await api("password/forgot",{email:email.toUpperCase()},202);
  for (const response of [unknown,known]) {
    assert.deepEqual(Object.keys(response),["challenge"]);
    assert.match(response.challenge,/^[a-f0-9]{48}$/);
  }
  for(let i=0;i<100 && !emails.length;i++) await wait(10);
  assert.equal(emails.length,1);
  const mail=emails[0];
  assert.equal(mail.to[0].email,email);
  assert.match(mail.htmlContent,/guardian\.png/);
  assert.match(mail.subject,/password reset code/i);
  const code=mail.textContent.match(/\b\d{6}\b/)[0];
  assert.ok(mail.htmlContent.includes(">"+code+"<"));
  const data={email,code,challenge:known.challenge,password};
  await api("password/reset",{...data,challenge:unknown.challenge},400);
  await api("password/reset",{...data,password:"short"},400);
  await api("password/reset",{...data,password:"x".repeat(73)},400);
  await api("me",undefined,200,legacy);
  await api("me",undefined,200,old.token);
  assert.deepEqual(await api("password/reset",data,200),{ok:true});
  await api("password/reset",data,400);
  await api("me",undefined,401,legacy);
  await api("me",undefined,401,old.token);
  await api("login",{email,password:original},401);
  const fresh=await api("login",{email,password},200);
  const contacts=await api("contacts",undefined,200,fresh.token);
  assert.equal(contacts[0].name,"Friend");
  assert.equal(emails.length,2);
  assert.match(emails[1].htmlContent,/guardian\.png/);
  assert.match(emails[1].subject,/password was changed/);
  assert.ok(!JSON.stringify(emails[1]).includes(password));
});
