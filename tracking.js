const {randomBytes, createHmac, timingSafeEqual} = require("node:crypto");
const hour = 3600000;
const validId = id => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
const newId = () => randomBytes(16).toString("hex");
function validPoint(lat,lng) {
  return Number.isFinite(lat) && Math.abs(lat)<=90 && Number.isFinite(lng) && Math.abs(lng)<=180;
}

// Never build a location link from Host or a forwarded header.
function publicOrigin(env, port) {
  const hosted = env.NODE_ENV === "production" || env.RENDER;
  try {
    const url = new URL(env.PUBLIC_BASE_URL || env.RENDER_EXTERNAL_URL ||
      (hosted ? "" : "http://localhost:" + port));
    if (url.username || url.password || url.pathname!=="/" || url.search || url.hash) return null;
    if (url.protocol==="https:" || (!hosted && url.protocol==="http:" &&
        ["localhost","127.0.0.1"].includes(url.hostname))) return url.origin;
  } catch { /* Keep ordinary alerts available if sharing is misconfigured. */ }
  return null;
}

function schema(pg) {
  const prefix = pg ? "safeher." : "";
  return `CREATE TABLE IF NOT EXISTS ${prefix}live_locations (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES ${prefix}users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('sos','journey')), version INTEGER NOT NULL,
    expires BIGINT NOT NULL, updated BIGINT NOT NULL, lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL, UNIQUE(owner,kind)
  );
  CREATE INDEX IF NOT EXISTS live_expiry ON ${prefix}live_locations(expires);`;
}

function locationStore(db,pg=false) {
  async function rows(sql,...values) {
    if (!pg) return db.prepare(sql).all(...values);
    let n=0;
    const statement=sql.replace(/\b(live_locations|journeys|users)\b/g,"safeher.$1")
      .replace(/\?/g,()=>"$"+(++n));
    return (await db.query(statement,values)).rows;
  }
  // A cancelled or replaced timer and a password reset invalidate access
  // immediately, even if cleanup has not run. A missed check-in stays visible.
  const current = `EXISTS (SELECT 1 FROM users u WHERE u.id=l.owner AND u.session_version=l.version)
    AND (l.kind='sos' OR EXISTS (SELECT 1 FROM journeys j WHERE j.owner=l.owner AND j.share_id=l.id))`;
  const fields = "id,kind,lat,lng,updated,expires";
  const decode = row => row && {...row,updated:Number(row.updated),expires:Number(row.expires)};
  return {
    async begin(user,kind,id,lat,lng,expires) {
      if (!validId(id) || !validPoint(lat,lng) || !Number.isSafeInteger(expires)) return null;
      const guard=kind==="journey" ? " WHERE EXISTS (SELECT 1 FROM journeys WHERE owner=? AND share_id=?)" : " WHERE TRUE";
      const result=await rows(`INSERT INTO live_locations(id,owner,kind,version,lat,lng,updated,expires)
        SELECT ?,?,?,?,?,?,?,?${guard}
        ON CONFLICT(owner,kind) DO UPDATE SET id=excluded.id,version=excluded.version,
        lat=excluded.lat,lng=excluded.lng,updated=excluded.updated,expires=excluded.expires
        RETURNING ${fields}`,id,user.id,kind,user.sessionVersion,lat,lng,Date.now(),expires,
        ...(kind==="journey" ? [user.id,id] : []));
      return decode(result[0]) ?? null;
    },
    async active(owner) {
      return (await rows(`SELECT id,kind,updated,expires FROM live_locations l
        WHERE owner=? AND expires>? AND ${current}`,owner,Date.now())).map(decode);
    },
    async read(id) {
      return decode((await rows(`SELECT ${fields} FROM live_locations l
        WHERE id=? AND expires>? AND ${current}`,id,Date.now()))[0]);
    },
    async update(owner,id,lat,lng) {
      if (!validPoint(lat,lng)) return false;
      const now=Date.now();
      return (await rows(`UPDATE live_locations AS l SET lat=?,lng=?,updated=?
        WHERE owner=? AND id=? AND expires>? AND ${current} RETURNING id`,lat,lng,now,owner,id,now)).length===1;
    },
    async stop(owner,id) {
      await rows("DELETE FROM live_locations WHERE owner=? AND id=?",owner,id);
    },
    async revokeAll(owner) {
      await rows("DELETE FROM live_locations WHERE owner=?",owner);
    },
    async purge() {
      await rows(`DELETE FROM live_locations AS l WHERE expires<=? OR NOT (${current})`,Date.now());
    }
  };
}

function sharing(store,secret,origin) {
  // The viewer capability is sent in the URL fragment, then POSTed in JSON.
  // Neither the stored ID alone nor the viewer capability authorizes a write.
  const sign=id=>createHmac("sha256",secret).update("safeher-location:"+id).digest("hex");
  const link=row=>origin && row ? origin+"/track.html#"+row.id+"."+sign(row.id) : null;
  async function view(key) {
    if (typeof key!=="string" || !/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(key)) return null;
    const [id,mac]=key.split(".");
    if (!timingSafeEqual(Buffer.from(mac),Buffer.from(sign(id)))) return null;
    const row=await store.read(id);
    if (!row) return null;
    const {kind,lat,lng,updated,expires}=row;
    return {kind,lat,lng,updated,expires,now:Date.now()};
  }
  return {link,view};
}

module.exports={schema,locationStore,sharing,publicOrigin,newId,validId,validPoint,hour};
