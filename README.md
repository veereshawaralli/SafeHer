# SafeHer

SafeHer supports SOS alerts, trusted contacts and missed check-ins. It uses SQLite locally and PostgreSQL on Render Free. A sleeping server can delay notifications. This demo is for testing only.

For cloud deployment see [HOSTING.md](HOSTING.md). The steps below describe local setup.

## Local startup on Windows, macOS or Linux

1. Install Node.js 24 LTS with npm. Extract the entire ZIP to a writable folder.
2. Open the folder containing package.json in VS Code and open a terminal. On Windows you can also double-click Start-SafeHer.cmd to install dependencies and start the app.
3. For manual startup run these commands.

```sh
npm ci
npm run setup
```

Set `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` in the generated `.env` file. Use a Brevo API key and a verified sender address. If you used the Windows launcher, restart it after editing the file. Run **npm start** and open http://localhost:3000.

Choose **Create a new account**, enter your name, email and password of at least eight characters, then enter the six digits from your email. Each code expires after ten minutes or five wrong attempts. You can request a replacement after one minute, up to five sends per address per hour. A new code replaces the previous one. Verification and rate limits persist in the database. Existing accounts can still log in with their passwords if Brevo is unavailable.

Keep the terminal open. Press Ctrl+C to stop. For later launches just run **npm start**. A Node.js warning about experimental SQLite support on some versions is expected.

The first local start creates **safeher.db** beside package.json. SQLite is built into Node.js. No separate database service is needed. Accounts, password hashes, contacts and consent settings persist across restarts. The original MongoDB data is not imported. The database contains private contact details in plain text. Protect both files and keep them out of Git. Stop the server before making a private backup.

## Reset a forgotten password

Choose **Forgot password?** on the login screen. Enter the address you registered with and keep the reset page open. Enter the latest six-digit code from Brevo, type the new password twice and select **Reset password**. Then log in again. SafeHer sends a confirmation email when the password changes.

Reset codes expire after ten minutes or five incorrect attempts. You can request a new code after one minute, up to five per address per hour. Signup codes and password reset codes are separate. Resetting the password signs out existing sessions without changing contacts or cancelling active journeys. Both SQLite and PostgreSQL update existing accounts automatically on startup. This uses the same Brevo settings as signup.

## Emergency acknowledgements

SOS and missed check-in messages include a private **Confirm receipt** link for each contact. The same contact can respond through either email or automatic WhatsApp. Opening a link previews the alert. Selecting **I received this alert** records the first confirmation time, even if the contact taps again. Journey start messages do not request a response.

After sending, look under **Alert responses** below SOS. This panel refreshes about every six seconds while the page is visible and responses are pending. It shows each alert separately, including confirmed names and times. The count covers unique contacts whose message requests were accepted or have an uncertain outcome. A confirmation shows that someone used the private link. It cannot verify identity, promise help or cancel a timer or live location link.

Links and results expire an hour after alert creation. Removing a contact revokes their links and removes their responses. Resetting the sender’s password invalidates all previous response links. The database stores a hash of each random token, with no additional location history. Anyone who receives a forwarded link can confirm under the original contact’s name, so keep it private.

SafeHer uses the same public address as live sharing. If the link service is unavailable, SafeHer still attempts ordinary alerts. Localhost links only work on the machine running the server. To test with a phone, use a public HTTPS deployment and only contacts who agreed to a test.

## Siren and fake call

Lower the device volume before testing **Siren**. The sound repeats a long sweep and two shorter sweeps. **Stop siren** or closing the dialog stops playback. Starting the siren cancels a pending fake call.

**Fake call** rings immediately or after 5, 15 or 30 seconds. Keep the page open and visible. You can cancel the delay, choose **Remind Me** to ring again, or answer to show a call timer and keypad. The buttons simulate a call locally. They never dial, send messages, use the microphone or contact trusted people. Browser audio and vibration support varies by device.

## Journey timer

Choose **15 min**, **30 min**, **1 hour** or **Custom** (1–720 minutes), then **Start journey**. The circular countdown uses the server deadline. Choose **I’m safe** to cancel before the deadline. At zero, wait for the server to report the alert status.

SQLite and PostgreSQL add an optional journey duration column on startup. Existing timers keep their deadline. For older timers without a saved duration, the ring starts at the remaining time when you open the dashboard.

## Live location sharing

- Turn on **Share live location with SOS** before pressing **Send SOS** to send a one-hour link. When off, SOS still includes a one-time location if available.
- For a journey, turn on **Share live location from the start** before starting. This sends an immediate, non-emergency update through the configured alert channels. A missed check-in sends a separate alert with the latest recorded position, its time and the same link. If live sharing is unavailable, the timer uses its original starting point when available.
- Keep the sending tab visible, online and unlocked. The tab requests a fresh position roughly every eight seconds. Another device can stop sharing but cannot automatically take over sending. Closing the tab or logging out pauses updates and leaves the last position visible until revocation or expiry.
- **Stop sharing** revokes only that link. Stopping journey sharing leaves the timer running. **I'm safe** cancels the active timer and revokes its link. After a missed check-in, sharing lasts up to one more hour. A new live SOS replaces the previous SOS link. Removing a trusted contact revokes all shared links for that account.
- Anyone with the link can view it without logging in. Share only with consenting contacts. An alert already delivered may retain a static map link. The live page shows the last update time, warns after 30 seconds without a fix and offers an optional OpenStreetMap view. Opening a map sends coordinates to that map provider.
- For local testing, links default to localhost. See [hosting instructions](HOSTING.md) for a public address. Use a test contact you control. Verify that both links update when you move, then stop one and confirm that only that link expires.

## Test with your own contact details

Add a test contact with name, email and phone. Use a consenting tester and select the automatic alert checkbox. For an existing contact choose **Enable auto**.

Try SOS. Then start a one-minute journey and allow it to expire. Check the simulation count. Repeat and cancel before expiry to test a safe check-in.

WhatsApp defaults to simulation. **Email alerts are real when Brevo is configured.** For an offline test use an existing account and clear all mail credentials, or run `npm test` with simulated providers. If an alert fails or delivery is uncertain, contact someone directly.

## Use Brevo for SOS and missed check-ins

In your local .env set BREVO_API_KEY to a dedicated Brevo API key and BREVO_SENDER_EMAIL to your verified sender address. Use a plain email address without a display name. Leave EMAIL_USER and EMAIL_PASS blank and restart with npm start. Keep the API key private. Use a Brevo API key, not an SMTP key.

Cancel active journeys and test with only your own email saved. Email goes to all saved addresses even when WhatsApp is in demo mode. Brevo receives each recipient address and the alert text, including location if available. Any Brevo setting disables SMTP fallback. Verify receipt in your inbox. The Render Free configuration uses Supabase and Brevo over HTTPS.

## Enable automatic WhatsApp for all accounts

1. Ask each tester for permission to receive alerts containing your name and location. Explain the demo before triggering an alert. Turn off automatic alerts for any simulated contacts first.
2. Follow [Meta's setup guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started). Use the WhatsApp test business account and test sender if available. Add and verify your test recipients in Meta's dashboard. Copy the sender's Phone Number ID and access token. The ID differs from the visible phone number and Business Account ID.
3. Stop the server with Ctrl+C. Edit the existing lines in .env using your own values.

```dotenv
WHATSAPP_MODE=live
WHATSAPP_PHONE_NUMBER_ID=replace_with_numeric_sender_id
WHATSAPP_TOKEN=replace_with_private_access_token
WHATSAPP_ALLOWED=+91XXXXXXXXXX,+91YYYYYYYYYY
```

Use WHATSAPP_ALLOWED to restrict recipients during testing. Use full international numbers separated by commas. With a production sender you can leave this list empty to allow all opted-in contacts. Meta still restricts test senders to verified recipients. A local 10-digit Indian mobile number is also recognised. Keep the generated JWT_SECRET. Never upload .env, expose the token in browser code or paste it into chat.

4. Have each recipient message the WhatsApp **sender number** first. A reply such as Hi opens a 24-hour customer service window for that recipient. Repeat when necessary throughout a multi-day demo. Replace expired tokens and restart the app. This app sends only free-form text. It has no template fallback and offers no guaranteed multi-day free trial. Check [Meta messaging rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages) and [pricing](https://business.whatsapp.com/products/platform-pricing).
5. Run **npm start** again, refresh SafeHer and verify live status. Select **Enable auto** for each approved recipient. Saved selections persist across mode changes. Submit a planned test with the recipient present and confirm on their device.
6. Use **Turn off auto** if consent is withdrawn. If using a test allowlist, also update that list and restart. An empty list removes the application restriction. To disable all automatic WhatsApp requests set WHATSAPP_MODE=off and restart.

## Limits and tests

- Accepted means Meta accepted the request. Delivery can still fail, including after the 24-hour window closes. This version has no delivery webhook or automatic retries. Check the recipient's phone. Use another way to contact help if needed.
- Active timers and their starting coordinates persist in SQLite. After downtime, missed check-ins can trigger delayed alerts when the service restarts. Cancel test journeys before enabling live messaging. Keep the computer awake and the server running. This demo should not be relied on for emergencies.
- Run **npm test** for offline tests of email verification, consent, access controls, phone numbers, location, duplicate contacts, error handling and email independence. The tests use simulated providers.

Based on [Safe-Her](https://github.com/HarshitaKatti/Safe-Her). This copy adds server-side WhatsApp messaging in alerts.js, contact preferences and status information.
