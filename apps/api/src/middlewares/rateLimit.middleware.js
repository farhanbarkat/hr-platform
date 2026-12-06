const buckets = new Map();

const prune = (now) => {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
};

export const rateLimit = ({ windowMs, max, keyGenerator }) => (req, res, next) => {
  const now = Date.now();
  prune(now);
  const key = keyGenerator ? keyGenerator(req) : req.ip;
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return next();
  }
  if (current.count >= max) {
    const retryAfter = Math.ceil((current.resetAt - now) / 1000);
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ success: false, message: 'Too many requests. Please try again later.' });
  }
  current.count += 1;
  return next();
};

export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.email || '').trim().toLowerCase()}`,
});

export const inviteRateLimit = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `${req.ip}:${req.params?.id || req.body?.email || 'invite'}`,
});

export const passwordResetRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.email || req.body?.token || 'password-reset').trim().toLowerCase()}`,
});

export const signupRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.email || req.query?.slug || 'signup').trim().toLowerCase()}`,
});

