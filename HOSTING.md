# Deploy SafeHer on Render Free with Supabase

This setup is for a college demo. Render Free sleeps after 15 minutes without inbound requests. An overdue check-in can trigger an alert when the service wakes up, possibly much later. Do not rely on it for emergencies. Free-tier limits and account verification still apply.

## 1. Set up an isolated database

1. Open the [Supabase dashboard](https://supabase.com/dashboard) and create a **new Free project** called SafeHer. Leave EventHub untouched. Check that your account has a free project slot available.
2. Choose a region near your web service. Generate and store a strong database password privately. A long random alphanumeric password avoids URI escaping problems.
3. Once the project is ready, click **Connect**, choose **Session pooler** and copy the PostgreSQL URI on port 5432. Replace the entire password placeholder including brackets with your database password. Percent-encode special characters in the password only. Do not use the project API URL, an anon key or your Supabase login password.
4. Keep this URI in your password manager until you enter it into Render. Never post it in chat or commit it to GitHub. The server checks TLS certificates and creates the safeher schema and its users, contacts, journeys, live_locations, signup_codes and request_limits tables. No manual SQL is needed. Keep this schema outside the Supabase Data API's exposed schemas.

## 2. Configure the web service

For an existing Render service, open **SafeHer → Environment → Edit**. Preserve the current database URL, JWT secret and certificate configuration. Remove the obsolete `REGISTRATION_CODE` and `WHATSAPP_OWNER_ID` variables. The application ignores both. No user data needs to be reset.

For a new service, choose **New → Web Service** and connect the main branch of the repository. Use Node, the Free plan, an empty root directory, `npm ci --omit=dev` for the build, `node server.js` to start and `/healthz` as the health check. The included Blueprint is an alternative for new services.

| Variable | Value |
|---|---|
| NODE_VERSION | 24 |
| NODE_ENV | production |
| HOST | 0.0.0.0 |
| DATABASE_URL | Supabase Session pooler URI |
| JWT_SECRET | A private random value of at least 32 characters |
| BREVO_API_KEY | Private Brevo API key for transactional email |
| BREVO_SENDER_EMAIL | Verified Brevo sender address without a display name |
| WHATSAPP_MODE | demo for simulation, off to disable automatic WhatsApp, live for Meta |

### Live location links

Render supplies `RENDER_EXTERNAL_URL` automatically. To use your own domain or if you disabled the onrender.com address, set `PUBLIC_BASE_URL` to your public HTTPS origin, for example `https://safeher.veeresh.tech`. Other production hosts require this setting. Use no path or query. Without a valid address the app still sends ordinary alerts. The server migrates the schema on startup. No map key is needed.

The server stores only the latest live fix per sharing session, separately from the timer’s starting point. A link expires after one hour for SOS or one hour after a missed check-in. Expiry is enforced on every read and write. Cleanup runs at startup and once per minute while awake. Stopping a link deletes its live fix. Never log request bodies or share viewer links publicly. Keep the existing JWT secret stable to preserve links across deployments.

For a Supabase certificate trust error, save the Supabase CA certificate in **Secret Files** as `supabase.crt` and set `NODE_EXTRA_CA_CERTS` to `/etc/secrets/supabase.crt`. Keep TLS verification enabled. Leave PORT to Render.

Save and deploy. Check that `/healthz` returns OK. The public `/api/config` endpoint reports signup configuration and WhatsApp mode. It cannot validate provider credentials. New users must verify a six-digit email code. Existing users log in as before. Without both Brevo settings, new signups are disabled. Keep all keys on the server.

## 3. Test notifications

Each account can send SOS and missed check-in alerts to its own contacts. **Configuring Brevo for signup also enables real email alerts, even during WhatsApp simulation.** Use consenting contacts only. Cancel any active test journeys and review earlier contact selections before enabling live providers. Test with your own address first. Verification emails, resends and alert emails all use the same account quota.

For live WhatsApp, set these additional variables and switch WHATSAPP_MODE to live.

| Key | Value |
|---|---|
| WHATSAPP_VERSION | Graph API version from the Meta dashboard including v |
| WHATSAPP_PHONE_NUMBER_ID | Sender Phone Number ID |
| WHATSAPP_TOKEN | Private Meta access token, renewed when it expires |
| WHATSAPP_ALLOWED | Optional comma-separated test recipient list with country codes. Leave blank for all opted-in numbers on a production sender. |

The test number can message only recipients verified with Meta. Each contact must consent and automatic alerts must be selected in SafeHer. This app sends free-form WhatsApp messages within the 24-hour customer service window. Ask each tester to message the sender first. There is no paid template fallback. Confirm receipt directly because API acceptance alone does not confirm delivery.

The database stores the journey's initial coordinates until the timer is cancelled or claimed. A submission interrupted after claiming is marked unknown after two minutes of scheduler availability. It is not automatically retried. Check recipients manually before repeating a test.

[Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Render Free limits](https://render.com/docs/free) · [Brevo](https://developers.brevo.com/docs/send-a-transactional-email) · [Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started)
