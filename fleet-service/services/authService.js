// Shared login (T1). Passwords are stored only as bcrypt hashes. After 5 wrong
// passwords the account is locked for 15 minutes; the counter lives in Postgres.

const bcrypt = require('bcryptjs');
const { db } = require('../db/sql');
const { signToken } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;

// Used when the email does not exist, so a wrong email takes as long as a
// wrong password and an attacker cannot tell which one was wrong.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const invalidLogin = () => new HttpError(401, 'INVALID_CREDENTIALS', 'Wrong email or password.');

async function login(email, password) {
  const rows = await db`
    SELECT id, name, email, password_hash, role, failed_logins, locked_until
    FROM users
    WHERE email = ${email.toLowerCase()}`;
  const user = rows[0];

  if (!user) {
    await bcrypt.compare(password, DUMMY_HASH);
    throw invalidLogin();
  }

  if (user.locked_until && new Date(user.locked_until) > new Date()) {
    // A lock in the year 9999 means a Fleet Admin disabled the account (userService.js).
    if (new Date(user.locked_until).getUTCFullYear() >= 9999) {
      throw new HttpError(403, 'ACCOUNT_DISABLED', 'This account is disabled. Contact your Fleet Admin.');
    }
    throw new HttpError(429, 'ACCOUNT_LOCKED', `Too many wrong attempts. Try again after ${LOCK_MINUTES} minutes.`);
  }

  const passwordOk = await bcrypt.compare(password, user.password_hash);
  if (!passwordOk) {
    const failed = user.failed_logins + 1;
    if (failed >= MAX_FAILED_LOGINS) {
      const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
      await db`UPDATE users SET failed_logins = 0, locked_until = ${lockedUntil} WHERE id = ${user.id}`;
      const error = invalidLogin();
      error.locked = true;
      throw error;
    }
    await db`UPDATE users SET failed_logins = ${failed}, locked_until = NULL WHERE id = ${user.id}`;
    throw invalidLogin();
  }

  await db`UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ${user.id}`;

  return {
    token: signToken(user),
    expiresIn: 3600,
    user: { id: user.id, name: user.name, email: user.email, role: user.role }
  };
}

// Self-registration (Floci copy). The role is ALWAYS Employee: admins are only made by an admin
// (npm run add-user). Returns the same login answer, so the new user is logged in straight away.
async function register(name, email, password) {
  const hash = await bcrypt.hash(password, 10);
  let rows;
  try {
    // The UNIQUE rule on users.email decides, so two sign-ups at the same moment cannot both win.
    rows = await db`
      INSERT INTO users (name, email, password_hash, role)
      VALUES (${name}, ${email.toLowerCase()}, ${hash}, 'Employee')
      RETURNING id, name, email, role`;
  } catch (error) {
    if (error.code === '23505') throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Log in instead.');
    throw error;
  }
  const user = rows[0];
  return {
    token: signToken(user),
    expiresIn: 3600,
    user: { id: user.id, name: user.name, email: user.email, role: user.role }
  };
}

async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

module.exports = { login, register, hashPassword, MAX_FAILED_LOGINS };
