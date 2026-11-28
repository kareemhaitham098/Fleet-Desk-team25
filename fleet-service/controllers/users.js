// HTTP layer for account management (FleetAdmin only, checked in routes/users.js).

const userService = require('../services/userService');
const validate = require('../utils/validate');
const { notFound, badRequest } = require('../utils/errors');
const { securityLog } = require('../middleware/logger');

const ROLES = ['Employee', 'FleetAdmin'];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

function idParam(req) {
  if (!validate.isUuid(req.params.id)) throw notFound('User');
  return req.params.id;
}

// At least 12 characters with a letter and a number. Long passphrases are allowed.
function password(body, required) {
  const value = body.password;
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest('password is required.');
    return undefined;
  }
  if (typeof value !== 'string' || value.length < 12 || value.length > 72) {
    throw badRequest('password must be between 12 and 72 characters.');
  }
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    throw badRequest('password must contain at least one letter and one number.');
  }
  return value;
}

function email(body) {
  const value = validate.text(body, 'email', { min: 6, max: 254 }).toLowerCase();
  if (!EMAIL.test(value)) throw badRequest('email is not a valid email address.');
  return value;
}

async function listUsers(req, res) {
  res.status(200).json(await userService.list());
}

async function createUser(req, res) {
  const body = validate.pick(req.body, ['name', 'email', 'role', 'password']);
  const data = {
    name: validate.text(body, 'name', { min: 2, max: 80 }),
    email: email(body),
    role: validate.oneOf(body, 'role', ROLES),
    password: password(body, true)
  };
  const user = await userService.create(data);
  // Who did what to which account; never the password.
  securityLog(req, 'user_created', 201, { targetUserId: user.id, role: user.role });
  res.status(201).json(user);
}

async function updateUser(req, res) {
  const id = idParam(req);
  const body = validate.pick(req.body, ['role', 'action', 'password']);
  if (Object.keys(body).length === 0) throw badRequest('Send role, action (unlock / disable) or password.');
  const changes = {
    role: validate.oneOf(body, 'role', ROLES, { required: false }),
    action: validate.oneOf(body, 'action', ['unlock', 'disable'], { required: false }),
    password: password(body, false)
  };
  const { user, done } = await userService.update(id, changes, req.user);
  for (const event of done) securityLog(req, `user_${event}`, 200, { targetUserId: id, role: user.role });
  res.status(200).json(user);
}

module.exports = { listUsers, createUser, updateUser };
