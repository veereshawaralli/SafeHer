const test = require("node:test");
const assert = require("node:assert/strict");
const {createAlerts,phoneNumber,locationText} = require("../alerts");
const id = "a".repeat(24);
const phone = "+919000000001";
const contact = {phone, email:"a@example.invalid", whatsappOptIn:true};
const user = {id,name:"Demo",contacts:[contact]};
const live = {WHATSAPP_MODE:"live",WHATSAPP_TOKEN:"mock",WHATSAPP_PHONE_NUMBER_ID:"123",
  WHATSAPP_ALLOWED:phone,JWT_SECRET:"x".repeat(64)};
const ok = {ok:true,json:async()=>({messages:[{id:"test"}]})};
test("Indian and international numbers and coordinates",()=>{
  assert.equal(phoneNumber("09000000001"),phone.slice(1));
  assert.equal(phoneNumber("+1 202 555 0101"),"12025550101");
  assert.equal(phoneNumber("abc"),null);
  assert.match(locationText(0,0),/q=0,0/);
  assert.equal(locationText(null,70),"Location unavailable.");
  assert.equal(locationText(91,0),"Location unavailable.");
});
test("simulation, off, incomplete and missing consent never send",async()=>{
  let calls=0;
  const run=(env,u=user)=>createAlerts(env,async()=>{calls++;return ok}).notify(u,"sos");
  assert.equal((await run({})).status,"simulated");
  for(const env of [{WHATSAPP_MODE:"off"},{WHATSAPP_TOKEN:""},{WHATSAPP_ALLOWED:"bad"},{JWT_SECRET:"short"}])
    assert.equal((await run({...live,...env})).whatsapp.accepted,0);
  await run(live,{...user,contacts:[{phone},{...contact,whatsappOptIn:false}]});
  assert.equal(calls,0);
});
test("deduplicate, allowlist, and mark the journey starting position",async()=>{
  const calls=[];
  const api=createAlerts(live,async(url,options)=>{calls.push({url,...options});return ok});
  const r=await api.notify({...user,contacts:[contact,{...contact,phone:"9000000001"},
    {...contact,phone:"+919000000002"}]},"journey",17,76);
  assert.equal(r.whatsapp.skipped,1);
  assert.equal(r.whatsapp.accepted,1);
  assert.equal(calls.length,1);
  assert.match(calls[0].url,/\/123\/messages$/);
  const payload=JSON.parse(calls[0].body);
  assert.equal(payload.to,phone);
  assert.equal(payload.type,"text");
  assert.match(payload.text.body,/Journey starting point\*\nhttps:\/\/maps\.google\.com\/\?q=17,76/);
  assert.equal(payload.text.preview_url,false);
});
for(const [code,key] of [[131047,"windowClosed"],[190,"authError"],[400,"failed"],[0,"unknown"]]){
  test(key+" does not retry or prevent email",async()=>{
    let calls=0;
    const api=createAlerts({...live,EMAIL_USER:"fake",EMAIL_PASS:"fake"},async()=>{
      calls++;
      if(!code) throw new Error("timeout");
      return {ok:false,json:async()=>({error:{code}})};
    },{createTransport:()=>({sendMail:async()=>({accepted:[contact.email]})})});
    const r=await api.notify(user,"sos");
    assert.equal(r.whatsapp[key],1);
    assert.equal(calls,1);
    assert.equal(r.email.accepted,1);
  });
}
test("email failure does not block SOS",async()=>{
  const api=createAlerts({...live,EMAIL_USER:"fake",EMAIL_PASS:"fake"},async()=>ok,
    {createTransport:()=>({sendMail:async()=>{throw Error("offline")}})});
  const r=await api.notify(user,"sos");
  assert.equal(r.whatsapp.accepted,1);
  assert.equal(r.email.failed,1);
});
test("hosted email works for both accounts",async()=>{
  let calls=0;
  const api=createAlerts({...live,NODE_ENV:"production",WHATSAPP_MODE:"off",EMAIL_USER:"fake",EMAIL_PASS:"fake"},async()=>ok,
    {createTransport:()=>({sendMail:async()=>{calls++;return {accepted:[contact.email]}}})});
  assert.equal(api.settings("other").emailEnabled,true);
  await api.notify({...user,id:"other"},"sos");
  assert.equal(calls,1);
  await api.notify(user,"sos");
  assert.equal(calls,2);
});
const brevo = {NODE_ENV:"production",BREVO_API_KEY:"mock-brevo-key",BREVO_SENDER_EMAIL:"demo@example.invalid"};
for (const type of ["sos","journey"]) test("Brevo private delivery for "+type, async()=>{
  const sent=[];
  const api=createAlerts(brevo,async(url,opts)=>{
    sent.push({url,opts});
    return {ok:true,json:async()=>({messageId:"mock"})};
  });
  const targets=[contact,contact,{email:"second@example.invalid"}];
  const r=await api.notify({...user,contacts:targets},type,17,76);
  assert.equal(r.email.accepted,2);
  assert.equal(sent.length,2);
  assert.equal(api.settings(id).emailProvider,"Brevo");
  for (const [i,{url,opts}] of sent.entries()){
    assert.equal(url,"https://api.brevo.com/v3/smtp/email");
    assert.equal(opts.headers["api-key"],brevo.BREVO_API_KEY);
    assert.equal(opts.redirect,"error");
    const payload=JSON.parse(opts.body);
    assert.deepEqual(payload.to,[{email:targets[i*2].email}]);
    assert.equal(payload.sender.email,brevo.BREVO_SENDER_EMAIL);
    assert.match(payload.textContent,/q=17,76/);
    assert.match(payload.htmlContent,/guardian\.png/);
    assert.match(payload.htmlContent,/href="https:\/\/maps\.google\.com\/\?q=17,76"/);
    assert.match(payload.htmlContent,type==="journey"?/Journey starting point/:/Location at SOS/);
    assert.match(payload.subject,type==="journey"?/missed check-in/i:/SOS/);
  }
  assert(!JSON.stringify([r,api.settings(id)]).includes(brevo.BREVO_API_KEY));
});
test("Partial Brevo configuration disables signup and email",async()=>{
  let calls=0;
  const stub=async()=>{calls++;throw Error("unexpected")};

  const partial=createAlerts({...brevo,BREVO_API_KEY:"",EMAIL_USER:"mock",EMAIL_PASS:"mock"},stub);
  assert.equal(partial.settings(id).emailEnabled,false);
  assert.equal(partial.otpEnabled,false);
  await partial.notify(user,"sos");
  assert.equal(calls,0);
});
test("Brevo timeout and rejection do not cause retries or block WhatsApp",async()=>{
  let calls=0;
  const api=createAlerts({...live,...brevo},async url=>{
    if(!url.includes("brevo.com")) return ok;
    if(++calls===1) throw Error("timeout");
    return {ok:false,status:401};
  });
  const r=await api.notify({...user,contacts:[contact,{email:"b@example.invalid"}]},"sos");
  assert.equal(calls,2);
  assert.equal(r.email.failed,1);
  assert.equal(r.email.unknown,1);
  assert.equal(r.whatsapp.accepted,1);
});
for (const type of ["sos","journey"]) test(type+" routes both channels independently for different users",async()=>{
  const sent=[];
  const api=createAlerts({...live,...brevo,WHATSAPP_ALLOWED:""},async(url,opts)=>{
    const body=JSON.parse(opts.body);
    if (url.includes("brevo.com")) {
      sent.push([body.to[0].email,body.textContent]);
      return {ok:true,json:async()=>({messageId:"mock"})};
    }
    sent.push([body.to,body.text.body]);
    return ok;
  });
  const second={phone:"+919000000002",email:"b@example.invalid",whatsappOptIn:true};
  const results=await Promise.all([api.notify(user,type,10,20),
    api.notify({id:"other",name:"Second",contacts:[second]},type,30,40)]);
  for (const r of results) {
    assert.equal(r.whatsapp.accepted,1);
    assert.equal(r.email.accepted,1);
  }
  assert.equal(sent.length,4);
  for (const [c,location] of [[contact,"q=10,20"],[second,"q=30,40"]]) {
    for(const target of [c.phone,c.email]) assert.ok(sent.some(([to,text])=>to===target && text.endsWith(location)));
  }
});
test("Brevo receives matching HTML and plain text for signup and resend", async t=>{
  const db=require("../database").openStore(":memory:");
  t.after(()=>db.close());
  const sent=[];
  const api=createAlerts(brevo,async(url,opts)=>{
    sent.push(JSON.parse(opts.body));
    return {ok:true,json:async()=>({messageId:"mock"})};
  });
  let now=Date.now();
  const signup=require("../verification").verifier(db.verification,"test",api.sendBrevo,()=>now);
  const first=await signup.request(contact.email,"local");
  now+=60000;
  const second=await signup.request(contact.email,"local");
  assert.equal(sent.length,2);
  for (const mail of sent) {
    assert.deepEqual(mail.to,[{email:contact.email}]);
    assert.equal(mail.subject,"Your SafeHer verification code");
    const code=mail.textContent.match(/\b\d{6}\b/)[0];
    assert.ok(mail.htmlContent.includes(">"+code+"<"));
    assert.match(mail.htmlContent,/guardian\.png/);
    assert.match(mail.htmlContent,/Expires in 10 minutes/);
    assert.doesNotMatch(mail.htmlContent,/missed check-in|maps\.google|SOS alert|trusted contact/);
  }
  const code=sent[1].textContent.match(/\b\d{6}\b/)[0];
  assert.equal(await signup.verify(contact.email,first.challenge,code),false);
  assert.equal(await signup.verify(contact.email,second.challenge,code),true);
});
test("SMTP sends the same HTML and text alternatives",async()=>{
  const sent=[];
  const api=createAlerts({EMAIL_USER:"fake",EMAIL_PASS:"fake"},async()=>ok,
    {createTransport:()=>({sendMail:async data=>{sent.push(data);return {accepted:[contact.email]};}})});
  await api.notify(user,"sos",0,0);
  assert.equal(sent.length,1);
  assert.match(sent[0].html,/guardian\.png/);
  assert.match(sent[0].html,/Open in Google Maps/);
  assert.match(sent[0].text,/q=0,0/);
});
