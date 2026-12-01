import env from './config/env.js';
import { connectDB, disconnectDB } from './config/db.js';
import { createApp } from './app.js';
import { checkMailer } from './utils/mailer.js';
import { sendEventReminders } from './modules/jobs/reminders.js';
import { communityHousekeeping } from './modules/communities/access.js';

await connectDB();
const app = createApp();
checkMailer();
if (!env.googleEnabled) console.log('🔑 Google sign-in: disabled (set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)');
else console.log('🔑 Google sign-in: enabled');
const server = app.listen(env.PORT, () => console.log(`🏘️  Neighborly API on http://localhost:${env.PORT} (${env.NODE_ENV})`));

// On a long-running server (local dev, Render) check for event reminders hourly.
// On Vercel the same job runs from Vercel Cron instead (see vercel.json).
const runReminders = () => sendEventReminders().then(({ events, people }) => events && console.log(`⏰ Event reminders: ${events} event(s), ${people} people`)).catch((e) => console.error('reminders failed', e.message));
const runHousekeeping = () => communityHousekeeping().catch((e) => console.error('community housekeeping failed', e.message));
const reminderTimer = setInterval(() => { runReminders(); runHousekeeping(); }, 60 * 60e3);
runReminders(); runHousekeeping();

const shutdown = async (signal) => {
  clearInterval(reminderTimer);
  console.log(`\n${signal} received, shutting down…`);
  server.close();
  await disconnectDB();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
