if (process.env.NODE_ENV === "production" || process.env.RENDER) process.exit(0);
const fs = require("node:fs");
const crypto = require("node:crypto");
const config = fs.readFileSync(".env.example", "utf8")
  .replace(/^JWT_SECRET=$/m, "JWT_SECRET=" + crypto.randomBytes(32).toString("hex"));
try {
  fs.writeFileSync(".env", config, {flag:"wx", mode:0o600});
  console.log("Created .env in demo mode.");
} catch (err) {
  if (err.code !== "EEXIST") throw err;
  console.log("Kept your existing .env unchanged.");
}
