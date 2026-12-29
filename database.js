const verification = require("./verification");
const { DatabaseSync } = require("node:sqlite");
const { randomBytes } = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");

function openStore(file = path.join(__dirname, "safeher.db")) {
  const db = new DatabaseSync(file);
  if (file !== ":memory:" && process.platform !== "win32") fs.chmodSync(file, 0o600);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    ${verification.schema(false)}
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE, passwordHash TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL,
      whatsappOptIn INTEGER NOT NULL DEFAULT 0 CHECK (whatsappOptIn IN (0,1))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS contacts_owner ON contacts(owner);
  `);
  const insert = db.prepare("INSERT INTO users(id,name,email,passwordHash) VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING");
  const login = db.prepare("SELECT id,name,email,passwordHash FROM users WHERE email=?");
  const account = db.prepare("SELECT id,name,email FROM users WHERE id=?");
  const list = db.prepare("SELECT id,name,phone,email,whatsappOptIn FROM contacts WHERE owner=? ORDER BY rowid");
  const add = db.prepare("INSERT INTO contacts(owner,id,name,phone,email,whatsappOptIn) VALUES(?,?,?,?,?,?)");
  const consent = db.prepare("UPDATE contacts SET whatsappOptIn=? WHERE owner=? AND id=?");
  const remove = db.prepare("DELETE FROM contacts WHERE owner=? AND id=?");
  return {
    verification: verification.verificationStore(db),
    create(name,email,hash) {
      // Keep the 24-character account ID format expected by WhatsApp settings.
      const id = randomBytes(12).toString("hex");
      return insert.run(id,name,email,hash).changes ? {id,name,email} : null;
    },
    findByEmail(email) { return login.get(email); },
    findById(id) {
      const user = account.get(id);
      if (!user) return null;
      user.contacts = list.all(id).map(c => ({...c, whatsappOptIn: Boolean(c.whatsappOptIn)}));
      return user;
    },
    addContact(owner,c) { add.run(owner,c.id,c.name,c.phone,c.email,Number(c.whatsappOptIn)); },
    setOptIn(owner,id,on) { return consent.run(Number(on),owner,id).changes; },
    removeContact(owner,id) { return remove.run(owner,id).changes; },
    journeys(alerts) { return require("./journeys")(db, this.findById, alerts); },
    healthy() { return db.prepare("SELECT 1 FROM users LIMIT 1").all().length <= 1; },
    close() { db.close(); }
  };
}
module.exports = {openStore};
