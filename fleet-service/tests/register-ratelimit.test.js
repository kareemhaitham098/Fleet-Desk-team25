// Self-registration rate limit: at most 5 sign-ups per hour from one address.
process.env.NODE_ENV = 'test';
process.env.TEST_RATE_LIMIT = 'on';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';
process.env.SIGNUP_ENABLED = 'true';

jest.mock('../clients/bookingClient', () => ({ hasBookingClash: jest.fn().mockResolvedValue(false) }));

const request = require('supertest');
const { createTestDb } = require('./testDb');
const app = require('../server');

beforeAll(async () => { await createTestDb(); });

test('the 6th sign-up within an hour -> 429', async () => {
  const codes = [];
  for (let i = 0; i < 6; i += 1) {
    const res = await request(app).post('/api/auth/register')
      .send({ name: `Bulk User ${i}`, email: `bulk${i}@fleetdesk.test`, password: 'Blue-Car-2026' });
    codes.push(res.status);
  }
  expect(codes).toEqual([201, 201, 201, 201, 201, 429]);
});
