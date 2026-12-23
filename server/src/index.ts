import 'dotenv/config';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { ensureDefaultUserAndMigrateExistingData } from './utils/migrateUser.js';

const PORT = Number(process.env.PORT || 5000);
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/order_management';

async function start() {
  await connectDB(MONGODB_URI);
  console.log(`Connected to MongoDB at ${MONGODB_URI}`);
  await ensureDefaultUserAndMigrateExistingData();

  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
