// Optional Cloudflare Turnstile bot check on the login form.
// Switched on with TURNSTILE_ENABLED=true. When it is on, it fails closed:
// a missing secret key is a server error, not a silent pass.

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const { securityLog } = require('./logger');

function sendBotError(req, res, message) {
  securityLog(req, 'bot_check_failed', 403);
  return res.status(403).json({ error: { code: 'BOT_CHECK_FAILED', message } });
}

async function verifyTurnstile(req, res, next) {
  if (process.env.TURNSTILE_ENABLED !== 'true') return next();

  try {
    const token = req.get('X-Turnstile-Token');
    if (!token) return sendBotError(req, res, 'Bot check token is missing.');

    const secret = process.env.TURNSTILE_SECRET_KEY;
    if (!secret) throw new Error('TURNSTILE_SECRET_KEY is not set');

    const response = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, response: token }),
      signal: AbortSignal.timeout(5000)
    });
    const result = await response.json();
    if (!result.success) return sendBotError(req, res, 'Bot check failed. Please try again.');

    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = verifyTurnstile;
