# Host SafeHer on Render

This private demo uses one always-on Node.js server and one SQLite disk. The included Blueprint creates a **paid Starter web service and 1 GB persistent disk**. Check the total before applying it. Local use remains free. No separate database account is required.

## Deploy in simulation mode

1. Extract this archive into a clean directory. Push the source files to a private GitHub repository you control, with render.yaml, package.json, public/ and server.js at the root. Include the .gitignore. Never upload .env, private keys, safeher.db, database side files or node_modules.
2. In [Render](https://dashboard.render.com/) choose New → Blueprint. Connect that repository. Review the plan, disk and cost before confirming. Leave the service at one instance. The Blueprint installs production dependencies and runs node server.js with the host's PORT. SQLite writes to /var/data/safeher.db.
3. Visit the service's HTTPS URL. Check /healthz for OK. Under the web service's Environment settings, reveal the generated REGISTRATION_CODE. Use this private code when creating your hosted account. Keep JWT_SECRET private and stable. Only share the registration code with invited testers.
4. Create a new account. Your laptop's accounts and contacts stay on your laptop. Open WhatsApp setup in the hosted app and copy the hosted account ID. Test a one-minute journey in simulation mode. Cancel any remaining journeys before changing channels.
5. After a restart, confirm your account and contacts remain. Back up your disk privately. Deleting the disk or changing the database path can remove access to your data.

## Enable notifications

Add variables to the Render service's **Environment** settings. Do not put credentials into render.yaml. Save and redeploy after editing. Start with your own test contact. Both hosted channels are restricted to the account identified by WHATSAPP_OWNER_ID, even if you only use email.

| Key | Value |
|---|---|
| WHATSAPP_OWNER_ID | Account ID from WhatsApp setup on your hosted site |
| WHATSAPP_MODE | live for real WhatsApp attempts, demo for simulation or off |
| WHATSAPP_VERSION | Graph API version shown in Meta's test request, including the v |
| WHATSAPP_PHONE_NUMBER_ID | Sender Phone Number ID from Meta |
| WHATSAPP_TOKEN | Private Meta token. Replace it when it expires |
| WHATSAPP_ALLOWED | Comma-separated verified international recipient numbers including + and country code |
| EMAIL_USER | Dedicated Gmail sender address |
| EMAIL_PASS | Google app password without spaces. Leave SMTP_HOST unset for Gmail |

See [Meta setup](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) and [Google app passwords](https://myaccount.google.com/apppasswords). Use only consenting recipients. Have each verified WhatsApp tester reply to the test sender within 24 hours and select Enable auto for that contact. Email sends to every saved email for the owner, independently of WhatsApp consent or mode. Leave both email variables unset until ready. Confirm receipt on the actual devices.

## Operational limits

Keep the server running. Active timers store the starting location on disk until cancellation or processing. Alerts missed while offline run late after recovery. If interrupted mid-send the result becomes unknown and no automatic retry is made to avoid duplicates. This demo has no delivery webhook. Do not rely on it for emergencies.

Use the HTTPS address for location permission. Keep one instance attached to the disk. Render Free lacks persistent disks and restricts SMTP. Vercel Functions cannot persist this SQLite file. See [Render disks](https://render.com/docs/disks) and [Render Free limits](https://render.com/docs/free).
