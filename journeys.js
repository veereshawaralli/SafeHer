// One persistent scheduler per SQLite file. Retain coordinates only while active.
function scheduler(db, lookup, alerts) {
  db.exec(`CREATE TABLE IF NOT EXISTS journeys(
    owner TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    endsAt INTEGER NOT NULL, status TEXT NOT NULL, lat REAL, lng REAL, result TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS due ON journeys(status, endsAt);
  UPDATE journeys SET status='unknown' WHERE status='submitting';`);
  if (!db.prepare("PRAGMA table_info(journeys)").all().some(c=>c.name==="share_id"))
    db.exec("ALTER TABLE journeys ADD COLUMN share_id TEXT");
  if (!db.prepare("PRAGMA table_info(journeys)").all().some(c=>c.name==="durationMs"))
    db.exec("ALTER TABLE journeys ADD COLUMN durationMs INTEGER");
  const get = db.prepare('SELECT status, endsAt, durationMs, result FROM journeys WHERE owner=?');
  const start = db.prepare(`INSERT OR REPLACE INTO journeys(owner,endsAt,status,lat,lng,share_id,durationMs)
    VALUES(?,?,'active',?,?,?,?)`);
  const cancel = db.prepare("DELETE FROM journeys WHERE owner=? AND status='active'");
  const due = db.prepare("SELECT owner,lat,lng,share_id FROM journeys WHERE status='active' AND endsAt<=?");
  const claim = db.prepare("UPDATE journeys SET status='submitting',lat=NULL,lng=NULL WHERE owner=? AND status='active'");
  const finish = db.prepare("UPDATE journeys SET status=?, result=? WHERE owner=? AND status='submitting'");
  async function deliver({owner,lat,lng,share_id}) {
    if (!claim.run(owner).changes) return;
    try {
      const result = await alerts.notify(lookup(owner), "journey", lat, lng, share_id);
      finish.run(result.status,JSON.stringify(result),owner);
    } catch {
      finish.run("unknown",null,owner);
    }
  }
  function tick() {
    for(const item of due.all(Date.now())) deliver(item).catch(()=>console.error("Journey update failed"));
  }
  tick();
  const timer = setInterval(tick,1000);
  timer.unref();
  return {
    get(id) {
      const row = get.get(id);
      return row ? {...row,result:JSON.parse(row.result)} : {status:"none"};
    },
    start(id,end,lat,lng,shareId=null,durationMs=null) {
      if (get.get(id)?.status === "submitting") return false;
      start.run(id,end,Number.isFinite(lat)?lat:null,Number.isFinite(lng)?lng:null,shareId,durationMs);
      return true;
    },
    cancel(id) { return cancel.run(id).changes > 0; },
    stop() { clearInterval(timer); }
  };
}
module.exports = scheduler;
