const {randomBytes, createHash} = require("node:crypto");
const lifetime = 60 * 60 * 1000;
const digest = key => createHash("sha256").update(key).digest("hex");

function schema(pg) {
  const p = pg ? "safeher." : "";
  return `CREATE TABLE IF NOT EXISTS ${p}alert_receipts (
    token_hash TEXT PRIMARY KEY, event_id TEXT NOT NULL,
    owner TEXT NOT NULL REFERENCES ${p}users(id) ON DELETE CASCADE,
    contact_id TEXT NOT NULL REFERENCES ${p}contacts(id) ON DELETE CASCADE,
    version INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('sos','journey')),
    created_at BIGINT NOT NULL, expires BIGINT NOT NULL, answered_at BIGINT,
    UNIQUE(event_id,contact_id)
  );
  CREATE INDEX IF NOT EXISTS receipts_owner ON ${p}alert_receipts(owner,created_at);
  CREATE INDEX IF NOT EXISTS receipts_expiry ON ${p}alert_receipts(expires);`;
}

function acknowledgementStore(db, pg=false, clock=Date.now) {
  async function rows(sql, params) {
    if (!pg) return db.prepare(sql).all(...params);
    let i=0;
    const query=sql.replace(/\b(alert_receipts|contacts|users)\b/g,"safeher.$1")
      .replace(/\?/g,()=>"$"+(++i));
    return (await db.query(query,params)).rows;
  }
  const current = `EXISTS (SELECT 1 FROM users u WHERE u.id=r.owner AND u.session_version=r.version)`;
  return {
    async issue(user,kind,contacts,origin) {
      if (!origin || !contacts.length || !["sos","journey"].includes(kind)) return null;
      const id=randomBytes(16).toString("hex"), now=clock();
      const links=new Map(), params=[];
      for (const contact of contacts) {
        const key=randomBytes(32).toString("hex");
        links.set(contact.id,origin+"/ack.html#"+key);
        params.push(digest(key),id,user.id,contact.id,user.sessionVersion,kind,now,now+lifetime);
      }
      await rows(`INSERT INTO alert_receipts
        (token_hash,event_id,owner,contact_id,version,kind,created_at,expires)
        VALUES ${contacts.map(()=>"(?,?,?,?,?,?,?,?)").join(",")}`,params);
      return {id,links};
    },
    // An explicit rejection on every channel leaves no response to wait for.
    async discard(id,contacts) {
      if (!contacts.length) return;
      await rows(`DELETE FROM alert_receipts WHERE event_id=? AND answered_at IS NULL
        AND contact_id IN (${contacts.map(()=>"?").join(",")})`,[id,...contacts]);
    },
    async access(key,confirm=false) {
      if (typeof key!=="string" || !/^[a-f0-9]{64}$/.test(key)) return null;
      const now=clock();
      const where=`token_hash=? AND expires>? AND ${current}`;
      const fields="kind,created_at,answered_at";
      // COALESCE preserves the first response even for concurrent taps on two devices.
      const [row]=confirm
        ? await rows(`UPDATE alert_receipts AS r SET answered_at=COALESCE(answered_at,?)
            WHERE ${where} RETURNING ${fields}`,[now,digest(key),now])
        : await rows(`SELECT ${fields} FROM alert_receipts r WHERE ${where}`,[digest(key),now]);
      return row ? {kind:row.kind,createdAt:Number(row.created_at),
        answeredAt:row.answered_at===null ? null : Number(row.answered_at)} : null;
    },
    async recent(owner) {
      const events=new Map();
      for (const row of await rows(`SELECT r.event_id,r.kind,r.created_at,r.expires,r.answered_at,c.name
        FROM alert_receipts r JOIN contacts c ON c.id=r.contact_id AND c.owner=r.owner
        WHERE r.owner=? AND r.expires>? AND ${current}
        ORDER BY r.created_at DESC,r.event_id,r.answered_at,c.name,c.id`,[owner,clock()])) {
        if (!events.has(row.event_id)) events.set(row.event_id,{id:row.event_id,
          kind:row.kind,createdAt:Number(row.created_at),expires:Number(row.expires),
          count:0,replies:[]});
        const event=events.get(row.event_id);
        event.count++;
        if (row.answered_at!==null) event.replies.push({name:row.name,at:Number(row.answered_at)});
      }
      return [...events.values()];
    },
    async purge() {
      await rows(`DELETE FROM alert_receipts AS r WHERE expires<=? OR NOT (${current})`,[clock()]);
    }
  };
}
module.exports={schema,acknowledgementStore};
