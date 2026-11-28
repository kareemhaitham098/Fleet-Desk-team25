// Account management tests: normal, invalid and security cases.

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';

const request = require('supertest');
const { createTestDb } = require('./testDb');
const { hashPassword } = require('../services/authService');
const app = require('../server');

let sql;
let adminId;
let adminToken;
let saraToken;
let saraId;

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function addUser(name, email, role, password) {
  const hash = await hashPassword(password);
  const rows = await sql`INSERT INTO users (name, email, password_hash, role)
                         VALUES (${name}, ${email}, ${hash}, ${role}) RETURNING id`;
  return rows[0].id;
}
const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

beforeAll(async () => {
  ({ sql } = await createTestDb());
  adminId = await addUser('Fleet Admin', 'admin@test.com', 'FleetAdmin', 'AdminPass123!');
  saraId = await addUser('Sara', 'sara@test.com', 'Employee', 'SaraPass123!');
  adminToken = (await login('admin@test.com', 'AdminPass123!')).body.token;
  saraToken = (await login('sara@test.com', 'SaraPass123!')).body.token;
});

describe('Account management (FleetAdmin only)', () => {
  test('admin lists accounts, and password hashes are never returned', async () => {
    const res = await request(app).get('/api/users').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.map((u) => u.email)).toEqual(expect.arrayContaining(['admin@test.com', 'sara@test.com']));
    expect(JSON.stringify(res.body)).not.toMatch(/password|\$2[aby]\$/);
  });

  test('no token -> 401, employee -> 403', async () => {
    expect((await request(app).get('/api/users')).status).toBe(401);
    const res = await request(app).get('/api/users').set(auth(saraToken));
    expect(res.status).toBe(403);
    const create = await request(app).post('/api/users').set(auth(saraToken))
      .send({ name: 'Mallory', email: 'm@test.com', role: 'FleetAdmin', password: 'Takeover12345' });
    expect(create.status).toBe(403);
  });

  test('admin creates an employee, who can then log in', async () => {
    const res = await request(app).post('/api/users').set(auth(adminToken))
      .send({ name: 'Nour', email: 'Nour@Test.com', role: 'Employee', password: 'NourStart2026' });
    expect(res.status).toBe(201);
    expect(res.body.email).toBe('nour@test.com');
    expect(res.body.role).toBe('Employee');
    expect((await login('nour@test.com', 'NourStart2026')).status).toBe(200);
  });

  test('server-owned fields in the body are ignored (no choosing your own id)', async () => {
    const res = await request(app).post('/api/users').set(auth(adminToken))
      .send({ id: '11111111-1111-1111-1111-111111111111', name: 'Hana', email: 'hana@test.com', role: 'Employee', password: 'HanaStart2026', failed_logins: 99 });
    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe('11111111-1111-1111-1111-111111111111');
    expect(res.body.failedLogins).toBe(0);
  });

  test.each([
    [{ name: 'X', email: 'x@test.com', role: 'Employee', password: 'GoodPassword1' }, 'name'],
    [{ name: 'Xavier', email: 'not-an-email', role: 'Employee', password: 'GoodPassword1' }, 'email'],
    [{ name: 'Xavier', email: 'x@test.com', role: 'SuperAdmin', password: 'GoodPassword1' }, 'role'],
    [{ name: 'Xavier', email: 'x@test.com', role: 'Employee', password: 'short1' }, 'password'],
    [{ name: 'Xavier', email: 'x@test.com', role: 'Employee', password: 'nonumbersatallhere' }, 'password']
  ])('invalid input is rejected with 400 (%#: bad %s)', async (body, field) => {
    const res = await request(app).post('/api/users').set(auth(adminToken)).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain(field);
  });

  test('duplicate email -> 409', async () => {
    const res = await request(app).post('/api/users').set(auth(adminToken))
      .send({ name: 'Sara Two', email: 'SARA@test.com', role: 'Employee', password: 'AnotherPass123' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_EMAIL');
  });

  test('admin unlocks an account locked by 5 wrong passwords', async () => {
    const id = await addUser('Lina', 'lina@test.com', 'Employee', 'LinaPass12345');
    for (let i = 0; i < 5; i++) await login('lina@test.com', 'wrong-password');
    expect((await login('lina@test.com', 'LinaPass12345')).status).toBe(429);

    const listed = await request(app).get('/api/users').set(auth(adminToken));
    expect(listed.body.find((u) => u.id === id).locked).toBe(true);

    const res = await request(app).patch(`/api/users/${id}`).set(auth(adminToken)).send({ action: 'unlock' });
    expect(res.status).toBe(200);
    expect(res.body.locked).toBe(false);
    expect((await login('lina@test.com', 'LinaPass12345')).status).toBe(200);
  });

  test('admin disables an account: login gives 403 ACCOUNT_DISABLED until unlocked', async () => {
    const id = await addUser('Karim', 'karim@test.com', 'Employee', 'KarimPass1234');
    const res = await request(app).patch(`/api/users/${id}`).set(auth(adminToken)).send({ action: 'disable' });
    expect(res.status).toBe(200);
    expect(res.body.disabled).toBe(true);
    const blocked = await login('karim@test.com', 'KarimPass1234');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  test('admin resets a password; the old one stops working', async () => {
    const id = await addUser('Mona', 'mona@test.com', 'Employee', 'MonaOldPass123');
    const res = await request(app).patch(`/api/users/${id}`).set(auth(adminToken)).send({ password: 'MonaNewPass456' });
    expect(res.status).toBe(200);
    expect((await login('mona@test.com', 'MonaOldPass123')).status).toBe(401);
    expect((await login('mona@test.com', 'MonaNewPass456')).status).toBe(200);
  });

  test('admin promotes an employee to FleetAdmin', async () => {
    const res = await request(app).patch(`/api/users/${saraId}`).set(auth(adminToken)).send({ role: 'FleetAdmin' });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('FleetAdmin');
    await request(app).patch(`/api/users/${saraId}`).set(auth(adminToken)).send({ role: 'Employee' });
  });

  test('admin cannot change their own role or disable themselves (409)', async () => {
    const role = await request(app).patch(`/api/users/${adminId}`).set(auth(adminToken)).send({ role: 'Employee' });
    expect(role.status).toBe(409);
    expect(role.body.error.code).toBe('CANNOT_CHANGE_OWN_ROLE');
    const disable = await request(app).patch(`/api/users/${adminId}`).set(auth(adminToken)).send({ action: 'disable' });
    expect(disable.status).toBe(409);
  });

  test('bad id -> 404, unknown action -> 400, empty body -> 400', async () => {
    expect((await request(app).patch('/api/users/not-a-uuid').set(auth(adminToken)).send({ action: 'unlock' })).status).toBe(404);
    expect((await request(app).patch('/api/users/11111111-1111-4111-8111-111111111111').set(auth(adminToken)).send({ action: 'unlock' })).status).toBe(404);
    expect((await request(app).patch(`/api/users/${saraId}`).set(auth(adminToken)).send({ action: 'delete' })).status).toBe(400);
    expect((await request(app).patch(`/api/users/${saraId}`).set(auth(adminToken)).send({})).status).toBe(400);
  });
});
