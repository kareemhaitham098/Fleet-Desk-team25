// Self-registration (Floci copy): normal, invalid and security cases.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';
process.env.SIGNUP_ENABLED = 'true';
process.env.SIGNUP_EMAIL_DOMAINS = 'fleetdesk.test,company.eg';

jest.mock('../clients/bookingClient', () => ({ hasBookingClash: jest.fn().mockResolvedValue(false) }));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createTestDb } = require('./testDb');
const app = require('../server');

let sql;
const good = (over = {}) => ({ name: 'Mona Hassan', email: 'mona@fleetdesk.test', password: 'Blue-Car-2026', ...over });

beforeAll(async () => { ({ sql } = await createTestDb()); });

test('settings tell the page sign-up is on and which domains are allowed', async () => {
  const res = await request(app).get('/api/auth/signup-settings');
  expect(res.body).toEqual({ enabled: true, domains: ['fleetdesk.test', 'company.eg'] });
});

test('sign-up creates an Employee, logs them in, and they can log in again later', async () => {
  const res = await request(app).post('/api/auth/register').send(good());
  expect(res.status).toBe(201);
  expect(res.body.user).toMatchObject({ name: 'Mona Hassan', email: 'mona@fleetdesk.test', role: 'Employee' });
  const payload = jwt.verify(res.body.token, process.env.JWT_SECRET, { issuer: 'fleetdesk' });
  expect(payload.role).toBe('Employee');
  const login = await request(app).post('/api/auth/login').send({ email: 'MONA@fleetdesk.test', password: 'Blue-Car-2026' });
  expect(login.status).toBe(200);
});

test('the password is stored only as a bcrypt hash', async () => {
  const rows = await sql`SELECT password_hash FROM users WHERE email = 'mona@fleetdesk.test'`;
  expect(rows[0].password_hash).toMatch(/^\$2[aby]\$10\$/);
  expect(rows[0].password_hash).not.toContain('Blue-Car-2026');
});

test('nobody can make themselves an admin (role in the body is ignored)', async () => {
  const res = await request(app).post('/api/auth/register').send(good({ email: 'eve@fleetdesk.test', role: 'FleetAdmin', id: 'x' }));
  expect(res.status).toBe(201);
  expect(res.body.user.role).toBe('Employee');
  const rows = await sql`SELECT role FROM users WHERE email = 'eve@fleetdesk.test'`;
  expect(rows[0].role).toBe('Employee');
});

test('the same email twice -> 409, and the first account is untouched', async () => {
  const res = await request(app).post('/api/auth/register').send(good({ name: 'Someone Else', password: 'Other-Pass-2026' }));
  expect(res.status).toBe(409);
  const login = await request(app).post('/api/auth/login').send({ email: 'mona@fleetdesk.test', password: 'Blue-Car-2026' });
  expect(login.status).toBe(200);
});

test.each([
  ['a personal email domain', { email: 'mona@gmail.com' }, /company email/],
  ['a look-alike domain', { email: 'mona@fleetdesk.test.evil.com' }, /company email/],
  ['a bad email', { email: 'not-an-email' }, /valid email/],
  ['a short password', { email: 'a1@fleetdesk.test', password: 'Short-1' }, /at least 10/],
  ['a password without numbers', { email: 'a2@fleetdesk.test', password: 'OnlyLettersHere' }, /letters and numbers/],
  ['a password with the email name', { email: 'karim.adel@fleetdesk.test', password: 'karim.adel2026' }, /email name/],
  ['a common password', { email: 'a3@fleetdesk.test', password: 'password123' }, /too common/],
  ['a 1-letter name', { email: 'a4@fleetdesk.test', name: 'M' }, /.+/]
])('rejects %s -> 400', async (label, change, message) => {
  const res = await request(app).post('/api/auth/register').send(good(change));
  expect(res.status).toBe(400);
  expect(res.body.error.message).toMatch(message);
});

test('the other allowed domain works', async () => {
  expect((await request(app).post('/api/auth/register').send(good({ email: 'omar@company.eg' }))).status).toBe(201);
});

test('switched off -> 404 (the original "no self-registration" behaviour)', async () => {
  process.env.SIGNUP_ENABLED = 'false';
  const res = await request(app).post('/api/auth/register').send(good({ email: 'late@fleetdesk.test' }));
  process.env.SIGNUP_ENABLED = 'true';
  expect(res.status).toBe(404);
});

