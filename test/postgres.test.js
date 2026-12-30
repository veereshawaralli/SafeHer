const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {Pool} = require("pg");
const {connection,openPostgres} = require("../postgres");
const {setTimeout:wait} = require("node:timers/promises");

test("session pooler credentials are decoded and TLS verification stays on",()=>{
  const c = connection("postgresql://postgres.ref:abc%40def%23@host.invalid:5432/postgres?sslmode=disable");
  assert.equal(c.user,"postgres.ref");
  assert.equal(c.password,"abc@def#");
  assert.equal(c.port,5432);
  assert.equal(c.ssl.rejectUnauthorized,true);
  assert.throws(()=>connection("https://example.invalid"));
  assert.throws(()=>connection("postgresql://user:[YOUR-PASSWORD]@host.invalid/postgres"));
});

// Use only a disposable local database. No query is ever made against DATABASE_URL.
const uri = process.env.SAFEHER_TEST_POSTGRES;
test("PostgreSQL partitions accounts and competing workers claim a check-in once",
  {skip: !uri, timeout:20000}, async t=>{
    const cfg=connection(uri);
    assert.ok(["127.0.0.1","localhost"].includes(cfg.host));
    const store=await openPostgres(uri);
    const cleanup=new Pool(cfg);
    const ids=[], jobs=[];
    t.after(async()=>{
      jobs.forEach(j=>j.stop());
      await cleanup.query("DELETE FROM safeher.users WHERE id=ANY($1::text[])",[ids]);
      await cleanup.end();
      await store.close();
    });
    const address=randomUUID()+"@example.invalid";
    let code;
    const signup=require("../verification").verifier(store.verification,randomUUID(),async(to,subject,text)=>{
      code=text.match(/\b\d{6}\b/)[0];
      return "accepted";
    });
    const {challenge}=await signup.request(address,"local");
    assert.equal((await signup.request(address,"local")).status,429);
    const consume=()=>signup.verify(address,challenge,code);
    assert.deepEqual((await Promise.all([consume(),consume()])).sort(),[false,true]);
    for (let i=0;i<2;i++) {
      const email=randomUUID()+"@example.invalid";
      const u=await store.create("Tester",email,"hash");
      ids.push(u.id);
      assert.equal((await store.findByEmail(email)).passwordHash,"hash");
      assert.equal(await store.create("Duplicate",email.toUpperCase(),"hash"),null);
    }
    const account=await store.findById(ids[0]);
    const pending=await signup.prepareReset(account.email,"local",store.findByEmail);
    await pending.deliver();
    const check=()=>signup.verifyReset(account.email,pending.challenge,code,account);
    assert.deepEqual((await Promise.all([check(),check()])).sort(),[false,true]);
    assert.equal(account.sessionVersion,0);
    assert.equal(await store.changePassword(account.id,0,"new-hash"),true);
    assert.equal(await store.changePassword(account.id,0,"stale-hash"),false);
    assert.equal((await store.findByEmail(account.email)).passwordHash,"new-hash");
    assert.equal((await store.findById(account.id)).sessionVersion,1);
    assert.equal((await store.findById(ids[1])).sessionVersion,0);
    const c={id:randomUUID(),name:"Tester",phone:"",email:"demo@example.invalid",whatsappOptIn:false};
    await store.addContact(ids[0],c);
    assert.equal(await store.setOptIn(ids[1],c.id,true),0);
    assert.equal(await store.removeContact(ids[1],c.id),0);
    assert.deepEqual((await store.findById(ids[1])).contacts,[]);
    assert.deepEqual((await store.findById(ids[0])).contacts,[c]);
    const calls=[];
    const alerts={notify:async (u,type,lat,lng)=>{
      if (u.id===ids[0]) calls.push([type,lat,lng]);
      return {status:"simulated"};
    }};
    const first=store.journeys(alerts);
    jobs.push(first);
    await first.start(ids[0],Date.now()+60000,0,77,null,60000);
    assert.equal((await first.get(ids[0])).durationMs,60000);
    await first.start(ids[0],Date.now()+900000,0,77,null,900000);
    assert.equal((await first.get(ids[0])).durationMs,900000);
    assert.equal(await first.cancel(ids[0]),true);
    await first.start(ids[0],Date.now()-1,0,77);
    jobs.push(store.journeys(alerts),store.journeys(alerts));
    for(let i=0;i<50 && (await first.get(ids[0])).status!=="simulated";i++) await wait(100);
    assert.equal((await first.get(ids[0])).status,"simulated");
    assert.deepEqual(calls,[["journey",0,77]]);
    const r=await cleanup.query("SELECT lat,lng FROM safeher.journeys WHERE owner=$1",[ids[0]]);
    assert.deepEqual(r.rows,[{lat:null,lng:null}]);
  });
