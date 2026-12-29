const {createHmac,randomInt,randomBytes} = require("node:crypto");

const minute = 60000;
const TTL = 10 * minute;
const MAX_ATTEMPTS = 5;

// Separate from users so an unverified registration can never log in.
const schema = `
  CREATE TABLE IF NOT EXISTS signup_codes (
    address TEXT PRIMARY KEY, challenge TEXT NOT NULL, digest TEXT NOT NULL,
    attempts INTEGER NOT NULL, expires BIGINT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS request_limits (
    bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires BIGINT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS signup_expiry ON signup_codes(expires);
  CREATE INDEX IF NOT EXISTS limit_expiry ON request_limits(expires);
`;
function dialect(sql,pg) {
  if (!pg) return sql;
  let n=0;
  return sql.replace(/\b(signup_codes|request_limits)\b/g,"safeher.$1").replace(/\?/g,()=>"$"+(++n));
}
function verificationStore(db,pg=false) {
  async function one(sql,...args) {
    if (pg) return (await db.query(dialect(sql,true),args)).rows[0];
    return db.prepare(sql).get(...args);
  }
  return {
    async limit(bucket,max,now,span) {
      return !!await one(`INSERT INTO request_limits AS old(bucket,hits,expires) VALUES(?,1,?)
        ON CONFLICT(bucket) DO UPDATE SET
          hits=CASE WHEN old.expires<=? THEN 1 ELSE old.hits+1 END,
          expires=CASE WHEN old.expires<=? THEN excluded.expires ELSE old.expires END
        WHERE old.expires<=? OR old.hits<? RETURNING hits`,bucket,now+span,now,now,now,max);
    },
    async purge(now) {
      await one("DELETE FROM signup_codes WHERE expires<=?",now);
      await one("DELETE FROM request_limits WHERE expires<=?",now);
    },
    issue(address,challenge,digest,expires) {
      return one(`INSERT INTO signup_codes(address,challenge,digest,attempts,expires) VALUES(?,?,?,?,?)
        ON CONFLICT(address) DO UPDATE SET challenge=excluded.challenge,digest=excluded.digest,
        attempts=excluded.attempts,expires=excluded.expires`,address,challenge,digest,MAX_ATTEMPTS,expires);
    },
    discard(address,challenge) {
      return one("DELETE FROM signup_codes WHERE address=? AND challenge=?",address,challenge);
    },
    async consume(address,challenge,digest,now) {
      // A single conditional update serializes concurrent guesses and double submits.
      const row=await one(`UPDATE signup_codes SET
        attempts=CASE WHEN digest=? THEN 0 ELSE attempts-1 END
        WHERE address=? AND challenge=? AND expires>? AND attempts>0
        RETURNING attempts,digest`,digest,address,challenge,now);
      if (row?.attempts===0) await this.discard(address,challenge);
      return row?.digest===digest;
    }
  };
}

function validEmail(email) {
  return typeof email==="string" && email.length<=254 &&
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email);
}

function verifier(storage,secret,send,clock=Date.now) {
  const hash=(...parts)=>createHmac("sha256",secret).update(JSON.stringify(parts)).digest("hex");
  const limit=(kind,key,max,minutes)=>storage.limit(hash("limit",kind,key),max,clock(),minutes*minute);
  return {
    limit,
    async request(email,ip) {
      if (!await limit("signup-ip",ip,30,15) || !await limit("resend",email,1,1) ||
          !await limit("signup-address",email,5,60)) return {status:429,error:"Please wait before requesting another code."};
      const challenge=randomBytes(24).toString("hex");
      const code=String(randomInt(1000000)).padStart(6,"0");
      const address=hash("address",email);
      await storage.issue(address,challenge,hash("signup",email,challenge,code),clock()+TTL);
      const result=await send(email,"Your SafeHer verification code",
        "Your SafeHer sign-up code is "+code+". It expires in 10 minutes. Never share it. If you did not request this code, ignore this email.");
      if (result!=="accepted") {
        await storage.discard(address,challenge);
        return {status:503,error:"Could not send a verification email. Check the address and try again in one minute."};
      }
      return {status:202,challenge};
    },
    async verify(email,challenge,code) {
      if (typeof challenge!=="string" || !/^[a-f0-9]{48}$/.test(challenge) ||
          typeof code!=="string" || !/^\d{6}$/.test(code)) return false;
      return storage.consume(hash("address",email),challenge,hash("signup",email,challenge,code),clock());
    }
  };
}
module.exports={schema:pg=>dialect(schema,pg),verificationStore,verifier,validEmail};
