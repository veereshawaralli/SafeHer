const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {openStore} = require("../database");
const {openPostgres,connection} = require("../postgres");
const {Pool} = require("pg");
const {alertTemplate} = require("../alert-templates");
const {publicOrigin,sharing,newId,hour} = require("../tracking");

test("sharing links use an explicit secure origin, including Render's default",()=>{
  const env={RENDER:"true",RENDER_EXTERNAL_URL:"https://example.onrender.com/"};
  assert.equal(publicOrigin(env),"https://example.onrender.com");
  assert.equal(publicOrigin({...env,PUBLIC_BASE_URL:"https://safe.example"}),"https://safe.example");
  for (const url of ["http://unsafe.example","broken","https://user:pass@example.com","https://x.test/path"])
    assert.equal(publicOrigin({...env,PUBLIC_BASE_URL:url}),null);
  assert.equal(publicOrigin({NODE_ENV:"production"}),null);
  assert.equal(publicOrigin({},3000),"http://localhost:3000");
});

test("email and WhatsApp distinguish a live journey from an emergency and keep a fallback",()=>{
  const live={url:"https://example.invalid/track.html#abc",expires:Date.now()+hour,updated:Date.now()};
  for (const type of ["journey-start","journey","sos"]) {
    const msg=alertTemplate("Ana",type,12,34,new Date(),live);
    for(const body of [msg.text,msg.whatsapp,msg.html]) {
      assert.ok(body.includes(live.url));
      assert.ok(body.includes("https://maps.google.com/?q=12,34"));
      if(type==="journey-start") {
        assert.match(body,/No emergency/);
        assert.doesNotMatch(body,/call them now|missed a check-in/i);
      }
      if(type==="journey") assert.match(body,/Last recorded position/);
    }
  }
});

const uri=process.env.SAFEHER_TEST_POSTGRES;
for (const pg of [false,true]) {
  test((pg?"PostgreSQL":"SQLite")+" enforces link lifetime, isolation, replacement and cancellation",
    {skip:pg && !uri},async t=>{
      if(pg) assert.ok(["127.0.0.1","localhost"].includes(connection(uri).host));
      const db=pg ? await openPostgres(uri) : openStore(":memory:");
      const id=(await db.create("Sender",randomUUID()+"@example.invalid","hash")).id;
      const user=await db.findById(id);
      const timers=db.journeys({notify:async()=>({status:"simulated"})});
      t.after(async()=>{
        timers.stop();
        if(pg) {
          const clean=new Pool(connection(uri));
          await clean.query("DELETE FROM safeher.users WHERE id=$1",[id]);
          await clean.end();
        }
        await db.close();
      });
      const store=db.locations;
      const secret=randomUUID();
      const api=sharing(store,secret,"https://test.invalid");
      const expires=Date.now()+hour;
      const start=(kind,session=newId(),end=expires)=>store.begin(user,kind,session,0,-76,end);
      const key=r=>new URL(api.link(r)).hash.slice(1);
      const sos=await start("sos");
      assert.equal(await api.view(sos.id),null);
      assert.equal(await api.view(key(sos).slice(0,-1)+"!"),null);
      assert.equal(await sharing(store,randomUUID(),"https://test.invalid").view(key(sos)),null);
      assert.equal(await store.update("another",sos.id,1,2),false);
      await store.stop("another",sos.id);
      assert.equal(await store.update(id,sos.id,91,2),false);
      assert.equal(await store.update(id,sos.id,4,null),false);
      assert.equal(await store.update(id,sos.id,4,181),false);
      assert.equal(await store.update(id,sos.id,4,80),true);
      const view=await api.view(key(sos));
      assert.equal(view.lat,4);
      assert.equal(view.lng,80);
      assert.deepEqual(Object.keys(view).sort(),["expires","kind","lat","lng","now","updated"]);
      const jid=newId();
      assert.equal(await start("journey",jid),null);
      await timers.start(id,expires,0,1,jid);
      const journey=await start("journey",jid);
      assert.equal((await store.active(id)).length,2);
      assert.equal(await store.update(id,jid,7,8),true);
      assert.equal((await api.view(key(journey))).lat,7);
      assert.equal((await api.view(key(sos))).lat,4);
      assert.ok(await timers.cancel(id));
      assert.equal(await api.view(key(journey)),null);
      assert.equal(await store.update(id,jid,0,0),false);
      await store.purge();
      const replacement=await start("sos");
      assert.equal(await api.view(key(sos)),null);
      await store.stop(id,replacement.id);
      assert.equal(await api.view(key(replacement)),null);
      assert.equal(await store.update(id,replacement.id,0,0),false);
      const expired=await start("sos",newId(),Date.now()-1);
      assert.equal(await api.view(key(expired)),null);
      assert.equal(await store.update(id,expired.id,0,0),false);
      const removed=await start("sos");
      await store.revokeAll(id);
      assert.equal(await api.view(key(removed)),null);
      const last=await start("sos");
      await db.changePassword(id,0,"new");
      assert.equal(await api.view(key(last)),null);
      assert.deepEqual(await store.active(id),[]);
    });
}
