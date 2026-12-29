const test=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {openStore}=require("../database");
const {connection,openPostgres}=require("../postgres");
const {Pool}=require("pg");
const {createAlerts}=require("../alerts");
const {acknowledgementStore}=require("../acknowledgements");
const origin="https://test.invalid";
const uri=process.env.SAFEHER_TEST_POSTGRES;
const key=url=>new URL(url).hash.slice(1);
const env={BREVO_API_KEY:"mock",BREVO_SENDER_EMAIL:"from@example.invalid",
  WHATSAPP_MODE:"live",WHATSAPP_PHONE_NUMBER_ID:"123",WHATSAPP_TOKEN:"mock",JWT_SECRET:"a".repeat(40)};
const fakeContact=(name,i)=>({id:randomUUID(),name,email:name+"@example.invalid",
  phone:"+91900000000"+i,whatsappOptIn:true});

for (const pg of [false,true]) {
  test((pg?"Postgres":"SQLite")+" isolates SOS and missed check-in links and records the first response only",
    {skip:pg && !uri},async t=>{
      if (pg) assert.ok(["localhost","127.0.0.1"].includes(connection(uri).host));
      const store=pg?await openPostgres(uri):openStore(":memory:");
      const {id}=await store.create("Tester",randomUUID()+"@example.invalid","hash");
      t.after(async()=>{
        if (pg) {
          const pool=new Pool(connection(uri));
          await pool.query("DELETE FROM safeher.users WHERE id=$1",[id]);
          await pool.end();
        }
        await store.close();
      });
      const [a,b]=[fakeContact("One",1),fakeContact("Two",2)];
      for(const c of [a,b]) await store.addContact(id,c);
      const user=await store.findById(id);
      const receipts=store.receipts;
      const sos=await receipts.issue(user,"sos",[a,b],origin);
      const journey=await receipts.issue(user,"journey",[a,b],origin);
      const first=key(sos.links.get(a.id)),second=key(sos.links.get(b.id));
      assert.notEqual(first,second);
      assert.equal((await receipts.access(first)).answeredAt,null);
      assert.equal(await receipts.access(sos.id,true),null);
      assert.equal(await receipts.access("f".repeat(64),true),null);
      assert.equal(await receipts.access({},true),null);
      assert.deepEqual(await receipts.recent("someone-else"),[]);
      const [x,y]=await Promise.all([receipts.access(first,true),receipts.access(first,true)]);
      assert.deepEqual(x,y);
      assert.deepEqual(Object.keys(x).sort(),["answeredAt","createdAt","kind"]);
      assert.ok(x.answeredAt);
      assert.deepEqual(await receipts.access(first,true),x);
      assert.equal((await receipts.access(second)).answeredAt,null);
      const recent=await receipts.recent(id);
      assert.equal(recent.length,2);
      assert.deepEqual(recent.find(e=>e.kind==="sos").replies,[{name:a.name,at:x.answeredAt}]);
      assert.equal(recent.find(e=>e.kind==="journey").replies.length,0);
      assert.ok(!JSON.stringify(recent).includes(first));
      await receipts.discard(journey.id,[b.id]);
      assert.equal(await receipts.access(key(journey.links.get(b.id)),true),null);
      await store.removeContact(id,a.id);
      assert.equal(await receipts.access(first,true),null);
      assert.ok(await receipts.access(second));
      await store.changePassword(id,0,"reset");
      assert.equal(await receipts.access(second,true),null);
      assert.deepEqual(await receipts.recent(id),[]);
      await receipts.purge();
    });
}

test("links expire at one hour and the database keeps only the hash",async t=>{
  const db=new (require("node:sqlite").DatabaseSync)(":memory:");
  t.after(()=>db.close());
  db.exec("CREATE TABLE users(id TEXT PRIMARY KEY,session_version INTEGER); INSERT INTO users VALUES('u',0); CREATE TABLE contacts(id TEXT PRIMARY KEY); INSERT INTO contacts VALUES('c');"+
    require("../acknowledgements").schema(false));
  let now=100;
  const receipts=acknowledgementStore(db,false,()=>now);
  const item=await receipts.issue({id:"u",sessionVersion:0},"sos",[{id:"c"}],origin);
  const token=key(item.links.get("c"));
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM alert_receipts").all()).includes(token));
  now+=3599999;
  assert.ok(await receipts.access(token));
  now++;
  assert.equal(await receipts.access(token,true),null);
  await receipts.purge();
  assert.equal(db.prepare("SELECT count(*) n FROM alert_receipts").get().n,0);
});

test("per-contact links match across channels and failures do not block emergency sends",async t=>{
  const store=openStore(":memory:");
  t.after(()=>store.close());
  const {id}=store.create("Tester","test@example.invalid","hash");
  const a=fakeContact("One",1),b=fakeContact("Two",2);
  for(const c of [a,b]) store.addContact(id,c);
  const user=store.findById(id);
  const sent=[];
  let reject=false;
  const request=async(url,options)=>{
    const payload=JSON.parse(options.body);
    sent.push(payload);
    if (reject && (payload.to===a.phone || payload.to[0].email===a.email)) return {ok:false,json:async()=>({})};
    return {ok:true,json:async()=>({messageId:"stub",messages:[{id:"stub"}]})};
  };
  const alerts=createAlerts(env,request,null,store.receipts,origin);
  const token=body=>body.match(/https:\/\/test\.invalid\/ack\.html#([a-f0-9]{64})/)[1];
  for(const kind of ["sos","journey"]) {
    sent.length=0;
    const result=await alerts.notify(user,kind,null,null);
    assert.equal(result.acknowledgements,true);
    assert.equal(sent.length,4);
    const tokens=new Set();
    for (const c of [a,b]) {
      const email=sent.find(p=>p.to[0].email===c.email);
      const wa=sent.find(p=>p.to===c.phone);
      const issued=token(email.textContent);
      assert.equal(issued,token(email.htmlContent));
      assert.equal(issued,token(wa.text.body));
      assert.ok(!JSON.stringify(result).includes(issued));
      tokens.add(issued);
    }
    assert.equal(tokens.size,2);
  }
  sent.length=0;
  await alerts.notify(user,"journey-start",1,2);
  assert.doesNotMatch(JSON.stringify(sent),/ack\.html/);
  reject=true;
  const partial=await alerts.notify(user,"sos",1,2);
  assert.equal(partial.email.accepted,1);
  assert.ok((await store.receipts.recent(id)).some(e=>e.count===1));
  sent.length=0;
  const fallback=createAlerts(env,request,null,{issue:async()=>{throw Error("offline")}},origin);
  const result=await fallback.notify(user,"sos",1,2);
  assert.equal(result.acknowledgements,false);
  assert.equal(sent.length,4);
  assert.doesNotMatch(JSON.stringify(sent),/ack\.html/);
});
