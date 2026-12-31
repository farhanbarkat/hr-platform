import dotenv from 'dotenv';
import path from 'node:path';
import { configureDnsResolvers } from './config/dns.js';
// Coolify / Docker inject env vars directly. Local monorepo still uses root .env.
const dotenvPath =
  process.env.DOTENV_CONFIG_PATH
  || path.resolve(process.cwd(), '.env');
dotenv.config({ path: dotenvPath });
if (!process.env.MONGODB_URI) {
  dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
}
configureDnsResolvers();
import { createServer } from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { initTaxCertificateWorker } from './workers/taxCertificate.worker.js';
import { setupChatSocket } from './sockets/chat.socket.js';
import { setRealtimeServer } from './sockets/realtime.js';

import app from '../app.js';
import connectDB  from './db/db.js';
import { migrateDeferredArrearsIndex, runDataIntegrityChecks } from './services/dataIntegrity.service.js';

const PORT = process.env.PORT || 5000;
const httpServer = createServer(app);
const socketOrigins = [
  'http://localhost:5173',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  process.env.FRONTEND_URL,
].filter(Boolean);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: socketOrigins,
    credentials: true,
  },
});

setupChatSocket(io);
setRealtimeServer(io);

// Start BullMQ Worker
initTaxCertificateWorker();

// Database Connection then Server Init
connectDB()
  .then(async () => {
    try {
      // Deduplicate legacy arrears before the unique index is built.
      await migrateDeferredArrearsIndex();
    } catch (err) {
      console.error('[Data Integrity] Deferred arrears index prep failed:', err.message);
    }
    httpServer.listen(PORT, () => {
      console.log(`⚙️  Server is running at http://localhost:${PORT}`);
    });
    // Safe, idempotent repairs (staff without Employee records, legacy
    // indexes, invalid statuses). Runs in the background; never blocks boot.
    runDataIntegrityChecks().catch((err) => {
      console.error('[Data Integrity] Startup checks failed:', err.message);
    });
  })
  .catch((err) => {
    console.error('Mongo DB connection failed !!!', err);
  });