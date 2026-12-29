# SafeHer

SafeHer supports SOS alerts, trusted contacts and missed check-ins. It uses SQLite locally and PostgreSQL on Render Free. A sleeping server can delay notifications. This demo is for testing only.

For cloud deployment see [HOSTING.md](HOSTING.md). The steps below describe local setup.

## Local startup on Windows, macOS or Linux

1. Install Node.js 24 LTS with npm. Extract the entire ZIP to a writable folder.
2. Open the folder containing package.json in VS Code and open a terminal. On Windows you can also double-click Start-SafeHer.cmd to install dependencies and start the app.
3. For manual startup run these commands.

```sh
npm install
npm start
```

Open http://localhost:3000 and create a new account. Keep the terminal open. Press Ctrl+C to stop. For later launches just run **npm start**. A Node.js warning about experimental SQLite support on some versions is expected.

The first start creates **safeher.db** and **.env** beside package.json. SQLite is built into Node.js. No separate database service is needed. Accounts, password hashes, contacts and consent settings persist across restarts. The original MongoDB data is not imported. Use the new account ID for WhatsApp. The database contains private contact details in plain text. Protect both files and keep them out of Git. Stop the server before making a private backup.

## Try the simulation

Add a test contact with name, email and phone. Use a consenting tester and select the automatic alert checkbox. For an existing contact choose **Enable auto**.

Try SOS. Then start a one-minute journey and allow it to expire. Check the simulation count. Repeat and cancel before expiry to test a safe check-in.

The default configuration sends no automatic messages. Email runs independently in every mode. Leave BREVO_API_KEY, BREVO_SENDER_EMAIL, EMAIL_USER and EMAIL_PASS empty for a simulation. The draft button opens an external service and may share the message text and location with it.

## Use Brevo for SOS and missed check-ins

In your local .env set BREVO_API_KEY to a dedicated Brevo API key and BREVO_SENDER_EMAIL to your verified sender address. Use a plain email address without a display name. Leave EMAIL_USER and EMAIL_PASS blank and restart with npm start. For hosted use also set WHATSAPP_OWNER_ID to the hosted account ID shown in WhatsApp setup. Keep the API key private. Use a Brevo API key, not an SMTP key.

Cancel active journeys and test with only your own email saved. Email goes to all saved addresses even when WhatsApp is in demo mode. Brevo receives each recipient address and the alert text, including location if available. Any Brevo setting disables SMTP fallback. Verify receipt in your inbox. The Render Free configuration uses Supabase and Brevo over HTTPS.

## Enable real WhatsApp messages for one SafeHer account

1. Ask each tester for permission to receive alerts containing your name and location. Explain the demo before triggering an alert. Turn off automatic alerts for any simulated contacts first.
2. Follow [Meta's setup guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started). Use the WhatsApp test business account and test sender if available. Add and verify your test recipients in Meta's dashboard. Copy the sender's Phone Number ID and access token. The ID differs from the visible phone number and Business Account ID.
3. In SafeHer open **WhatsApp setup** after signing in. Copy the SafeHer account ID. Stop the server with Ctrl+C. Edit the existing lines in .env using your own values.

```dotenv
WHATSAPP_MODE=live
WHATSAPP_PHONE_NUMBER_ID=replace_with_numeric_sender_id
WHATSAPP_TOKEN=replace_with_private_access_token
WHATSAPP_OWNER_ID=replace_with_safeher_account_id
WHATSAPP_ALLOWED=+91XXXXXXXXXX,+91YYYYYYYYYY
```

Use full international numbers separated by commas. A local 10-digit Indian mobile number is also recognised. Keep the generated JWT_SECRET. Never upload .env, expose the token in browser code or paste it into chat.

4. Have each recipient message the WhatsApp **sender number** first. A reply such as Hi opens a 24-hour customer service window for that recipient. Repeat when necessary throughout a multi-day demo. Replace expired tokens and restart the app. This app sends only free-form text. It has no template fallback and offers no guaranteed multi-day free trial. Check [Meta messaging rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages) and [pricing](https://business.whatsapp.com/products/platform-pricing).
5. Run **npm start** again, refresh SafeHer and verify live status. Select **Enable auto** for each approved recipient. Saved selections persist across mode changes. Submit a planned test with the recipient present and confirm on their device.
6. Use **Turn off auto** if consent is withdrawn. Remove the number from WHATSAPP_ALLOWED and restart. To disable all automatic WhatsApp requests set WHATSAPP_MODE=off and restart.

## Limits and tests

- Accepted means Meta accepted the request. Delivery can still fail, including after the 24-hour window closes. This version has no delivery webhook or automatic retries. Check the recipient's phone. Use another way to contact help if needed.
- Active timers and their starting coordinates persist in SQLite. After downtime, missed check-ins can trigger delayed alerts when the service restarts. Cancel test journeys before enabling live messaging. Keep the computer awake and the server running. This demo should not be relied on for emergencies.
- Run **npm test** for offline tests of consent, access controls, phone numbers, location, duplicate contacts, error handling and email independence. The tests use simulated providers.

Based on [Safe-Her](https://github.com/HarshitaKatti/Safe-Her). This copy adds server-side WhatsApp messaging in alerts.js, contact preferences and status information.
