const verification = require("./verification");
const {Pool} = require("pg");
const {randomBytes} = require("node:crypto");

// Use the Session pooler URL from Supabase. URL query flags cannot disable TLS.
function connection(uri) {
  const url = new URL(uri);
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.username || !url.password ||
      !url.hostname || url.hash || url.password.includes("YOUR-PASSWORD") || url.password.includes("YOUR-DATABASE-PASSWORD"))
    throw Error("Invalid database configuration");
  return {
    user:decodeURIComponent(url.username), password:decodeURIComponent(url.password),
    database:decodeURIComponent(url.pathname.slice(1)) || "postgres",
    host:url.hostname, port:Number(url.port || 5432), max:4, idleTimeoutMillis:30000,
    connectionTimeoutMillis:10000, statement_timeout:15000,
    ssl:{rejectUnauthorized:true}
  };
}

async function openPostgres(uri) {
  const pool = new Pool(connection(uri));
  pool.on("error",()=>console.error("Database connection interrupted"));
  const query = (sql,params) => pool.query(sql,params);
  // Keep contacts, location data and password hashes outside Supabase's public API schema.
  try {
    // This single multi-statement query runs in one implicit transaction.
    // Serialize overlapping startup migrations, including schema privilege updates.
    await query(`
      SELECT pg_advisory_xact_lock(hashtext('safeher.schema'));
      CREATE SCHEMA IF NOT EXISTS safeher;
      REVOKE ALL ON SCHEMA safeher FROM PUBLIC;
      CREATE TABLE IF NOT EXISTS safeher.users (
        id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, password_hash text NOT NULL
      );
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='safeher'
            AND table_name='users' AND column_name='session_version') THEN
          ALTER TABLE safeher.users ADD COLUMN IF NOT EXISTS session_version integer NOT NULL DEFAULT 0;
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS safeher.contacts (
        id text PRIMARY KEY, owner text NOT NULL REFERENCES safeher.users ON DELETE CASCADE,
        name text NOT NULL, phone text NOT NULL, email text NOT NULL,
        opted_in boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS contacts_owner ON safeher.contacts(owner);
      CREATE TABLE IF NOT EXISTS safeher.journeys (
        owner text PRIMARY KEY REFERENCES safeher.users ON DELETE CASCADE,
        ends_at bigint NOT NULL, status text NOT NULL, lat double precision, lng double precision,
        claimed_at timestamptz, result jsonb
      );
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='safeher'
            AND table_name='journeys' AND column_name='share_id') THEN
          ALTER TABLE safeher.journeys ADD COLUMN IF NOT EXISTS share_id text;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='safeher'
            AND table_name='journeys' AND column_name='duration_ms') THEN
          ALTER TABLE safeher.journeys ADD COLUMN IF NOT EXISTS duration_ms integer;
        END IF;
      END $$;
      ${require("./tracking").schema(true)}
      ${require("./acknowledgements").schema(true)}
      CREATE INDEX IF NOT EXISTS journeys_due ON safeher.journeys(status,ends_at);
      ${verification.schema(true)}
      REVOKE ALL ON ALL TABLES IN SCHEMA safeher FROM PUBLIC;
    `);
  } catch (err) { await pool.end(); throw err; }
  async function findById(id) {
    const {rows} = await query(`SELECT u.id,u.name,u.email,u.session_version AS "sessionVersion",
        COALESCE((SELECT json_agg(json_build_object(
          'id',c.id,'name',c.name,'phone',c.phone,'email',c.email,'whatsappOptIn',c.opted_in)
          ORDER BY c.created_at,c.id) FROM safeher.contacts c WHERE c.owner=u.id),'[]'::json) AS contacts
        FROM safeher.users u WHERE u.id=$1`,[id]);
    return rows[0];
  }
  return {
    receipts: require("./acknowledgements").acknowledgementStore(pool,true),
    locations: require("./tracking").locationStore(pool,true),
    verification: verification.verificationStore(pool,true),
    async create(name,email,hash) {
      const id = randomBytes(12).toString("hex");
      const r = await query(`INSERT INTO safeher.users(id,name,email,password_hash)
        VALUES($1,$2,lower($3),$4) ON CONFLICT(email) DO NOTHING RETURNING id,name,email`,
        [id,name,email,hash]);
      return r.rows[0] || null;
    },
    async changePassword(id,version,hash) {
      const r=await query(`UPDATE safeher.users SET password_hash=$3,session_version=session_version+1
        WHERE id=$1 AND session_version=$2`,[id,version,hash]);
      return r.rowCount===1;
    },
    async findByEmail(email) {
      return (await query('SELECT id,name,email,session_version AS "sessionVersion",password_hash AS "passwordHash" FROM safeher.users WHERE email=lower($1)',[email])).rows[0];
    },
    findById,
    async addContact(owner,c) {
      await query(`INSERT INTO safeher.contacts(owner,id,name,phone,email,opted_in)
        VALUES($1,$2,$3,$4,$5,$6)`,[owner,c.id,c.name,c.phone,c.email,c.whatsappOptIn]);
    },
    async setOptIn(owner,id,on) {
      return (await query("UPDATE safeher.contacts SET opted_in=$3 WHERE owner=$1 AND id=$2",[owner,id,on])).rowCount;
    },
    async removeContact(owner,id) {
      return (await query("DELETE FROM safeher.contacts WHERE owner=$1 AND id=$2",[owner,id])).rowCount;
    },
    journeys(alerts) { return schedule(query,findById,alerts); },
    async healthy() { await query("SELECT 1 FROM safeher.users LIMIT 1"); return true; },
    close() { return pool.end(); }
  };
}

function schedule(query,lookup,alerts) {
  let busy=false;
  async function tick() {
    if (busy) return;
    busy=true;
    try {
      // A process lost after sending might already have notified someone. Do not resend.
      await query(`UPDATE safeher.journeys SET status='unknown'
        WHERE status='submitting' AND claimed_at < now()-interval '2 minutes'`);
      // Claim and clear coordinates atomically, including across overlapping deploys.
      const {rows} = await query(`WITH due AS (
         SELECT owner,lat,lng FROM safeher.journeys WHERE status='active' AND ends_at <= $1
         ORDER BY ends_at LIMIT 8 FOR UPDATE SKIP LOCKED
       ) UPDATE safeher.journeys j SET status='submitting', claimed_at=now(), lat=NULL, lng=NULL
         FROM due WHERE j.owner=due.owner RETURNING j.owner,j.ends_at,due.lat,due.lng,j.share_id`,[Date.now()]);
      await Promise.all(rows.map(async row=>{
        let result=null;
        try { result=await alerts.notify(await lookup(row.owner),"journey",row.lat,row.lng,row.share_id); }
        catch { /* delivery may be ambiguous */ }
        await query(`UPDATE safeher.journeys SET status=$3,result=$4
          WHERE owner=$1 AND ends_at=$2 AND status='submitting'`,
          [row.owner,row.ends_at,result?.status || "unknown",result]);
      }));
    } catch { console.error("Could not process journey check-ins. Check database connectivity."); }
    finally { busy=false; }
  }
  const timer=setInterval(tick,5000);
  timer.unref();
  tick();
  return {
    async get(id) {
      const row=(await query("SELECT status,ends_at,duration_ms,result FROM safeher.journeys WHERE owner=$1",[id])).rows[0];
      return row ? {status:row.status,endsAt:Number(row.ends_at),durationMs:row.duration_ms,result:row.result} : {status:"none"};
    },
    async start(id,end,lat,lng,shareId=null,durationMs=null) {
      const r=await query(`INSERT INTO safeher.journeys(owner,ends_at,status,lat,lng,share_id,duration_ms)
        VALUES($1,$2,'active',$3,$4,$5,$6)
        ON CONFLICT(owner) DO UPDATE SET ends_at=EXCLUDED.ends_at,status='active',
        lat=EXCLUDED.lat,lng=EXCLUDED.lng,share_id=EXCLUDED.share_id,
        duration_ms=EXCLUDED.duration_ms,result=NULL,claimed_at=NULL
        WHERE safeher.journeys.status <> 'submitting'`,
        [id,end,Number.isFinite(lat)?lat:null,Number.isFinite(lng)?lng:null,shareId,durationMs]);
      return r.rowCount===1;
    },
    async cancel(id) {
      return (await query("DELETE FROM safeher.journeys WHERE owner=$1 AND status='active'",[id])).rowCount===1;
    },
    stop() {clearInterval(timer);}
  };
}
module.exports={openPostgres,connection};
