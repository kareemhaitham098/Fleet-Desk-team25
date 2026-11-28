// Account management for the Fleet Admin (shared identity task, owned by Fleet).
// Accounts are only created by an admin: there is no public sign-up.
// The API's database role (fleet_api) has no DELETE, so accounts are never deleted here;
// an admin can lock an account instead.

const { db } = require('../db/sql');
const { hashPassword } = require('./authService');
const { conflict, notFound, HttpError } = require('../utils/errors');

// Far-future lock used when an admin disables an account (unlock clears it).
const DISABLED_UNTIL = new Date('9999-12-31T00:00:00Z');

function toView(row) {
  const lockedUntil = row.locked_until ? new Date(row.locked_until) : null;
  const locked = Boolean(lockedUntil && lockedUntil > new Date());
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    locked,
    disabled: Boolean(locked && lockedUntil.getUTCFullYear() >= 9999),
    lockedUntil: locked ? lockedUntil.toISOString() : null,
    failedLogins: row.failed_logins,
    createdAt: row.created_at
    // password_hash is never returned
  };
}

async function list() {
  const rows = await db`
    SELECT id, name, email, role, failed_logins, locked_until, created_at
    FROM users ORDER BY role, name`;
  return rows.map(toView);
}

async function getRow(id) {
  const rows = await db`SELECT id, name, email, role, failed_logins, locked_until, created_at FROM users WHERE id = ${id}`;
  if (!rows[0]) throw notFound('User');
  return rows[0];
}

async function create({ name, email, role, password }) {
  const existing = await db`SELECT id FROM users WHERE email = ${email}`;
  if (existing.length) throw conflict('DUPLICATE_EMAIL', 'An account with this email already exists.');
  const hash = await hashPassword(password);
  const rows = await db`
    INSERT INTO users (name, email, password_hash, role)
    VALUES (${name}, ${email}, ${hash}, ${role})
    RETURNING id, name, email, role, failed_logins, locked_until, created_at`;
  return toView(rows[0]);
}

async function countAdmins() {
  const rows = await db`SELECT COUNT(*)::int AS n FROM users WHERE role = 'FleetAdmin'`;
  return Number(rows[0].n);
}

// changes: { role?, action?: 'unlock' | 'disable', password? }
async function update(id, changes, actingUser) {
  const user = await getRow(id);
  const isSelf = user.id === actingUser.id;
  const done = [];

  if (changes.role && changes.role !== user.role) {
    // Stops an admin from removing their own access by mistake (or the last admin disappearing).
    if (isSelf) throw new HttpError(409, 'CANNOT_CHANGE_OWN_ROLE', 'You cannot change your own role.');
    if (user.role === 'FleetAdmin' && (await countAdmins()) <= 1) {
      throw new HttpError(409, 'LAST_ADMIN', 'There must always be at least one Fleet Admin.');
    }
    await db`UPDATE users SET role = ${changes.role} WHERE id = ${id}`;
    done.push('role_changed');
  }

  if (changes.action === 'unlock') {
    await db`UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ${id}`;
    done.push('unlocked');
  } else if (changes.action === 'disable') {
    if (isSelf) throw new HttpError(409, 'CANNOT_DISABLE_SELF', 'You cannot disable your own account.');
    await db`UPDATE users SET failed_logins = 0, locked_until = ${DISABLED_UNTIL} WHERE id = ${id}`;
    done.push('disabled');
  }

  if (changes.password) {
    const hash = await hashPassword(changes.password);
    await db`UPDATE users SET password_hash = ${hash}, failed_logins = 0, locked_until = NULL WHERE id = ${id}`;
    done.push('password_reset');
  }

  return { user: toView(await getRow(id)), done };
}

module.exports = { list, create, update, toView };
