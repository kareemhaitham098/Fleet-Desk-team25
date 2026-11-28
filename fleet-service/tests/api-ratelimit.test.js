// The whole-API limit (100 per minute) counts per logged-in user, so one busy user
// cannot block everyone when all internal calls come from one address (Floci 10.0.0.1).
process.env.NODE_ENV = 'test';
process.env.TEST_RATE_LIMIT = 'on';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';

jest.mock('../clients/bookingClient', () => ({ hasBookingClash: jest.fn().mockResolvedValue(false) }));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createTestDb } = require('./testDb');
const { signToken } = require('../middleware/auth');
const app = require('../server');

const SHARED_IP = '10.0.0.1';
const sara = signToken({ id: '11111111-1111-4111-8111-111111111111', role: 'Employee', name: 'Sara' });
const omar = signToken({ id: '22222222-2222-4222-8222-222222222222', role: 'Employee', name: 'Omar' });
const call = (token) => {
  const r = request(app).get('/api/vehicles').set('X-Forwarded-For', SHARED_IP);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

beforeAll(async () => { await createTestDb(); });

test('one user over the limit gets 429, another user from the same address still gets 200', async () => {
  const codes = [];
  for (let i = 0; i < 101; i += 1) codes.push((await call(sara)).status);
  expect(codes.slice(0, 100).every((c) => c === 200)).toBe(true);
  expect(codes[100]).toBe(429);

  expect((await call(omar)).status).toBe(200);
});

test('a forged token is counted by IP, not as the user it names', async () => {
  const forged = jwt.sign({ sub: '33333333-3333-4333-8333-333333333333', role: 'FleetAdmin' }, 'wrong-secret-that-is-also-long-enough-000000', { algorithm: 'HS256', issuer: 'fleetdesk' });
  const ipOnly = request(app).get('/api/vehicles').set('X-Forwarded-For', '203.0.113.9');
  const res = await ipOnly.set('Authorization', `Bearer ${forged}`);
  expect(res.status).toBe(401);
  const { userOrIpKey } = require('../middleware/rateLimits');
  const key = userOrIpKey({ get: () => `Bearer ${forged}`, ip: '203.0.113.9' });
  expect(key).toBe('ip:203.0.113.9');
});
