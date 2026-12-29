# Deploy SafeHer on Render Free with Supabase

This setup is for a college demo. Render Free sleeps after 15 minutes without inbound requests. An overdue check-in can trigger an alert when the service wakes up, possibly much later. Do not rely on it for emergencies. Free-tier limits and account verification still apply.

## 1. Set up an isolated database

1. Open the [Supabase dashboard](https://supabase.com/dashboard) and create a **new Free project** called SafeHer. Leave EventHub untouched. Check that your account has a free project slot available.
2. Choose a region near your web service. Generate and store a strong database password privately. A long random alphanumeric password avoids URI escaping problems.
3. Once the project is ready, click **Connect**, choose **Session pooler** and copy the PostgreSQL URI on port 5432. Replace the entire password placeholder including brackets with your database password. Percent-encode special characters in the password only. Do not use the project API URL, an anon key or your Supabase login password.
4. Keep this URI in your password manager until you enter it into Render. Never post it in chat or commit it to GitHub. The server checks TLS certificates and creates the safeher schema and its users, contacts and journeys tables. No manual SQL is needed. Keep this schema outside the Supabase Data API's exposed schemas.

## 2. Create the web service

1. In [Render](https://dashboard.render.com/) select **New → Blueprint**. Connect the private SafeHer repository on branch main. Use the root render.yaml and give the Blueprint a name.
2. Confirm the preview shows **one Free web service and no disk**. If you see Starter, a paid disk or a card prompt, stop and check that you selected the latest commit. Do not approve charges. Render might independently request account verification.
3. Enter the complete Session pooler URI in DATABASE_URL and select **Deploy Blueprint**. The Blueprint generates JWT_SECRET and REGISTRATION_CODE. For an existing Blueprint, add DATABASE_URL manually under Environment before syncing. Back up any existing data first. This release does not migrate previous SQLite records.
4. For manual setup instead of a Blueprint, select **New → Web Service**, Node, main, Free, blank root directory, build command `npm ci --omit=dev`, start command `node server.js` and health check `/healthz`. Set NODE_VERSION to 24, NODE_ENV to production, HOST to 0.0.0.0 and DATABASE_URL as above. Generate independent random values of at least 32 characters each for JWT_SECRET and REGISTRATION_CODE. Leave PORT to Render. Never add a disk for this configuration.
5. Open the assigned HTTPS URL. Append /healthz to check for OK. In the web service's **Environment** panel reveal REGISTRATION_CODE and use it to register a new hosted account. Keep that code private. Local accounts remain on your laptop.
6. Add your own contact details and opt into the simulation. Test SOS and a one-minute journey. Refresh the page and verify your saved contact. If startup fails, check Logs and the project status, host, port and password. Avoid sharing logs or screenshots with secrets.

## 3. Enable notifications only after simulation

Cancel all active test journeys before enabling real alerts. In SafeHer open **WhatsApp setup** and copy the hosted SafeHer account ID. The hosted app restricts both channels to this owner. In Render open **Environment → Edit**, add the desired settings, then **Save and deploy**.

| Key | Value |
|---|---|
| WHATSAPP_OWNER_ID | Hosted SafeHer account ID, required for Brevo too |
| BREVO_API_KEY | Dedicated private Brevo API key for HTTPS |
| BREVO_SENDER_EMAIL | Verified Brevo sender address without a display name |
| WHATSAPP_MODE | Leave unset for simulation or set to live |
| WHATSAPP_VERSION | Graph API version from the Meta dashboard including v |
| WHATSAPP_PHONE_NUMBER_ID | Meta sender Phone Number ID |
| WHATSAPP_TOKEN | Private access token, renewed when it expires |
| WHATSAPP_ALLOWED | Verified recipients with country codes, separated by commas |

Leave SMTP and Gmail credentials blank. Email sends to all saved contact emails on the owner's account even during WhatsApp simulation. For a completely simulated run leave Brevo credentials blank too. Use only consenting recipients. Ask each WhatsApp tester to reply to the Meta test number within 24 hours and enable automatic WhatsApp for that contact. Confirm delivery on the receiving devices. Provider acceptance does not prove delivery.

The database stores the journey's initial coordinates until the timer is cancelled or claimed. A submission interrupted after claiming is marked unknown after two minutes of scheduler availability. It is not automatically retried. Check recipients manually before repeating a test.

[Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Render Free limits](https://render.com/docs/free) · [Brevo](https://developers.brevo.com/docs/send-a-transactional-email) · [Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started)
