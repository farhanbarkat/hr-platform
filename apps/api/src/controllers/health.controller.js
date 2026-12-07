import mongoose from 'mongoose';

const DB_STATE = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * Liveness / readiness probe for Coolify, load balancers, and mobile login telemetry.
 * Includes MongoDB connection state without exposing secrets.
 */
export const getHealth = (req, res) => {
  const readyState = mongoose.connection.readyState;
  const dbStatus = DB_STATE[readyState] || 'unknown';
  const dbOk = readyState === 1;
  const healthy = dbOk;

  return res.status(healthy ? 200 : 503).json({
    status: healthy ? 'OPERATIONAL' : 'DEGRADED',
    ok: healthy,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    nodeRegion: process.env.AWS_REGION || process.env.NODE_REGION || 'local',
    tlsStandard: 'TLS 1.3 / AES-256-GCM',
    database: {
      status: dbStatus,
      connected: dbOk,
      name: dbOk ? mongoose.connection.name : null,
    },
  });
};
