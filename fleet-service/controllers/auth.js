const authService = require('../services/authService');
const validate = require('../utils/validate');
const { securityLog } = require('../middleware/logger');
const { badRequest, notFound } = require('../utils/errors');

// ---- Self-registration (Floci copy) ----
// SIGNUP_ENABLED=true turns it on (off by default, like the original "no self-registration" rule).
// SIGNUP_EMAIL_DOMAINS: comma-separated company domains allowed to sign up (default fleetdesk.test).
const COMMON_PASSWORDS = ['password', 'password1', 'password123', 'qwerty123', 'qwertyuiop', '1234567890', '12345678910', 'iloveyou1', 'letmein123', 'welcome123', 'admin12345'];

function signupSettings() {
  const domains = (process.env.SIGNUP_EMAIL_DOMAINS || 'fleetdesk.test')
    .split(',').map((d) => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  return { enabled: process.env.SIGNUP_ENABLED === 'true', domains };
}

// Same rules as the page shows; the server is the one that enforces them.
function passwordProblem(password, email) {
  if (password.length < 10) return 'The password must be at least 10 characters.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'The password must contain letters and numbers.';
  const local = email.split('@')[0].toLowerCase();
  if (local.length >= 3 && password.toLowerCase().includes(local)) return 'The password must not contain your email name.';
  if (COMMON_PASSWORDS.includes(password.toLowerCase())) return 'This password is too common. Choose another one.';
  return null;
}


async function login(req, res) {
  const email = validate.text(req.body, 'email', { min: 3, max: 120 });
  const password = validate.text(req.body, 'password', { min: 1, max: 200 });

  try {
    const result = await authService.login(email, password);
    res.status(200).json(result);
  } catch (error) {
    if (error.status === 401) securityLog(req, error.locked ? 'login_failed_account_locked' : 'login_failed', 401);
    if (error.status === 429) securityLog(req, 'login_blocked_locked_account', 429);
    if (error.status === 403) securityLog(req, 'login_blocked_disabled_account', 403);
    throw error;
  }
}

// GET /api/auth/signup-settings: lets the page know if sign-up is on and which domains are allowed.
function signupInfo(req, res) {
  res.status(200).json(signupSettings());
}

// POST /api/auth/register  { name, email, password }  (any other field, such as role, is ignored)
async function register(req, res) {
  const settings = signupSettings();
  if (!settings.enabled) throw notFound('Route');

  const body = validate.pick(req.body, ['name', 'email', 'password']);
  const name = validate.text(body, 'name', { min: 2, max: 100 });
  const email = validate.text(body, 'email', { min: 6, max: 120 }).toLowerCase();
  const password = validate.text(body, 'password', { min: 1, max: 200 });

  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) throw badRequest('Enter a valid email address.');
  const domain = email.split('@')[1];
  if (!settings.domains.includes(domain)) {
    securityLog(req, 'register_rejected_domain', 400);
    throw badRequest(`Use your company email (${settings.domains.map((d) => `@${d}`).join(' or ')}).`);
  }
  const problem = passwordProblem(password, email);
  if (problem) throw badRequest(problem);

  const result = await authService.register(name, email, password);
  securityLog(req, 'account_registered', 201, { userId: result.user.id });
  res.status(201).json(result);
}

function me(req, res) {
  res.status(200).json({ user: req.user });
}

module.exports = { login, me, register, signupInfo, passwordProblem };
