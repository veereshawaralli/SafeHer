const test=require("node:test");
const assert=require("node:assert/strict");
const {openStore}=require("../database");
const {verifier}=require("../verification");
const email="new@example.invalid";
function setup(t) {
  const db=openStore(":memory:");
  t.after(()=>db.close());
  let time=Date.now();
  const sent=[];
  const signup=verifier(db.verification,"test",async(to,subject,text)=>{
    sent.push({to,code:text.match(/\b\d{6}\b/)[0]});
    return "accepted";
  },()=>time);
  return {sent,signup,advance:seconds=>time+=seconds*1000,db};
}

test("a signup code is bound to one email and challenge and used once",async t=>{
  const {signup,sent,db}=setup(t);
  const response=await signup.request(email,"ip");
  assert.equal(response.status,202);
  assert.deepEqual(Object.keys(response).sort(),["challenge","status"]);
  assert.equal(sent[0].to,email);
  assert.ok(!db.findByEmail(email));
  const {challenge}=response;
  const {code}=sent[0];
  assert.equal(await signup.verify("other@example.invalid",challenge,code),false);
  assert.equal(await signup.verify(email,"a".repeat(48),code),false);
  const verify=()=>signup.verify(email,challenge,code);
  assert.deepEqual((await Promise.all([verify(),verify()])).sort(),[false,true]);
  assert.equal(await verify(),false);
});
test("resend invalidates previous code, expires after ten minutes and limits requests",async t=>{
  const {signup,sent,advance}=setup(t);
  const request=()=>signup.request(email,"ip");
  const first=await request();
  assert.equal((await request()).status,429);
  advance(60);
  const second=await request();
  assert.equal(second.status,202);
  assert.equal(await signup.verify(email,first.challenge,sent[0].code),false);
  advance(600);
  assert.equal(await signup.verify(email,second.challenge,sent[1].code),false);
  for(let i=0;i<3;i++){
    assert.equal((await request()).status,202);
    advance(60);
  }
  assert.equal((await request()).status,429);
  assert.equal(sent.length,5);
  advance(3600);
  assert.equal((await request()).status,202);
});
test("five wrong attempts invalidate the code",async t=>{
  const {signup,sent}=setup(t);
  const {challenge}=await signup.request(email,"ip");
  const wrong=sent[0].code==="111111"?"222222":"111111";
  for(let i=0;i<5;i++) assert.equal(await signup.verify(email,challenge,wrong),false);
  assert.equal(await signup.verify(email,challenge,sent[0].code),false);
});
test("provider failure discards the code and returns no challenge",async t=>{
  const {db}=setup(t);
  let removed=false;
  const storage={...db.verification,discard(...args){removed=true;return db.verification.discard(...args)}};
  const signup=verifier(storage,"test",async()=>"unknown");
  const result=await signup.request(email,"ip");
  assert.equal(result.status,503);
  assert.equal(result.challenge,undefined);
  assert.ok(removed);
});
