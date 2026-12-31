import dotenv from 'dotenv';
import path from 'node:path';
import mongoose from 'mongoose';
import { runPreproductionBackfill } from '../services/preproductionBackfill.service.js';

const dotenvPath = process.env.DOTENV_CONFIG_PATH || path.resolve(process.cwd(), '.env');
dotenv.config({ path: dotenvPath });
if (!process.env.MONGODB_URI) {
  dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
}

const run = async () => {
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const result = await runPreproductionBackfill();
  console.log('[Preproduction Backfill] Complete:', JSON.stringify(result));
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('[Preproduction Backfill] Failed:', error.message);
  try { await mongoose.disconnect(); } catch { /* already closed */ }
  process.exit(1);
});
