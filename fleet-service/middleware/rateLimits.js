// Rate limits (T9). Counters are per Lambda instance; the login lockout in
// services/authService.js is stored in Postgres, so it holds across instances.

const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { securityLog } = require('./logger');

// Per logged-in user, otherwise per IP: on Floci every Lambda Invoke arrives from the
// same address, so counting by IP let one user block everyone. Only a verified token counts.
function userOrIpKey(req) {
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  const secret = process.env.JWT_SECRET;
  if (scheme === 'Bearer' && token && secret && secret.length >= 32) {
    try {
      const payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'fleetdesk' });
      if (payload.sub) return `user:${payload.sub}`;
    } catch {
      // invalid or expired token: count it by IP below
    }
  }
  return `ip:${req.ip}`;
}

function limiter({ windowMs, limit, message, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    ...(keyGenerator ? { keyGenerator } : {}),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test' && process.env.TEST_RATE_LIMIT !== 'on',
    handler: (req, res) => {
      securityLog(req, 'rate_limited', 429);
      res.status(429).json({ error: { code: 'TOO_MANY_REQUESTS', message } });
    }
  });
}

// Whole API: 100 requests per minute per logged-in user (per IP without a login).
const apiLimiter = limiter({ windowMs: 60 * 1000, limit: 100, message: 'Too many requests. Please wait a minute.', keyGenerator: userOrIpKey });

// Login: 10 attempts per 15 minutes per IP.
const loginLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: 10, message: 'Too many login attempts. Please wait 15 minutes.' });

// Creating car problem reports: 20 per hour per IP.
const reportLimiter = limiter({ windowMs: 60 * 60 * 1000, limit: 20, message: 'Too many reports. Please try again later.' });

// Self-registration (Floci copy): 5 new accounts per hour per IP, against mass account creation.
const registerLimiter = limiter({ windowMs: 60 * 60 * 1000, limit: 5, message: 'Too many sign-ups from this network. Please try again later.' });

module.exports = { apiLimiter, loginLimiter, reportLimiter, registerLimiter, userOrIpKey };
