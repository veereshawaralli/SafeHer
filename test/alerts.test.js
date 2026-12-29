const test = require("node:test");
const assert = require("node:assert/strict");
const {createAlerts,phoneNumber,locationText} = require("../alerts");
const id = "a".repeat(24);
const phone = "+919000000001";
const contact = {phone, email:"a@example.invalid", whatsappOptIn:true};
const user = {id,name:"Demo",contacts:[contact]};
const live = {WHATSAPP_MODE:"live",WHATSAPP_TOKEN:"mock",WHATSAPP_PHONE_NUMBER_ID:"123",
  WHATSAPP_ALLOWED:phone,WHATSAPP_OWNER_ID:id,JWT_SECRET:"x".repeat(64)};
const ok = {ok:true,json:async()=>({messages:[{id:"test"}]})};
test("Indian and international numbers and coordinates",()=>{
  assert.equal(phoneNumber("09000000001"),phone.slice(1));
  assert.equal(phoneNumber("+1 202 555 0101"),"12025550101");
  assert.equal(phoneNumber("abc"),null);
  assert.match(locationText(0,0),/q=0,0/);
  assert.equal(locationText(null,70),"Location unavailable.");
  assert.equal(locationText(91,0),"Location unavailable.");
});
test("simulation, off, incomplete, other user and missing consent never send",async()=>{
  let calls=0;
  const run=(env,u=user)=>createAlerts(env,async()=>{calls++;return ok}).notify(u,"sos");
  assert.equal((await run({})).status,"simulated");
  for(const env of [{WHATSAPP_MODE:"off"},{WHATSAPP_TOKEN:""},{WHATSAPP_ALLOWED:""},{JWT_SECRET:"short"}])
    assert.equal((await run({...live,...env})).whatsapp.accepted,0);
  await run(live,{...user,id:"b".repeat(24)});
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
  assert.match(payload.text.body,/At journey start: .*q=17,76/);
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
test("hosted email is limited to the designated owner",async()=>{
  let calls=0;
  const api=createAlerts({...live,NODE_ENV:"production",WHATSAPP_MODE:"off",EMAIL_USER:"fake",EMAIL_PASS:"fake"},async()=>ok,
    {createTransport:()=>({sendMail:async()=>{calls++;return {accepted:[contact.email]}}})});
  assert.equal(api.settings("other").emailEnabled,false);
  await api.notify({...user,id:"other"},"sos");
  assert.equal(calls,0);
  await api.notify(user,"sos");
  assert.equal(calls,1);
});
