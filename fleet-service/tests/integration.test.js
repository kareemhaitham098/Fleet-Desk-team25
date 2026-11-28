// Tests for the call to the Booking service (with a fake Booking server)
// and for the login rate limit.

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';

const http = require('http');
const request = require('supertest');

describe('bookingClient talks to the Booking service', () => {
  let server;
  let lastRequest;
  let reply;

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      lastRequest = { url: req.url, auth: req.headers.authorization };
      res.writeHead(reply.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(reply.body));
    }).listen(0, done);
    process.env.BOOKING_API_URL = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll((done) => {
    delete process.env.BOOKING_API_URL;
    server.close(done);
  });

  const { hasBookingClash } = require('../clients/bookingClient');
  const from = new Date('2026-12-01T09:00:00Z');
  const to = new Date('2026-12-02T09:00:00Z');

  test('sends vehicleId, dates and the user token; reads conflict=true', async () => {
    reply = { status: 200, body: { conflict: true } };
    const result = await hasBookingClash('car-1', from, to, 'Bearer abc');
    expect(result).toBe(true);
    expect(lastRequest.url).toContain('/api/bookings/conflicts?vehicleId=car-1');
    expect(lastRequest.url).toContain('from=2026-12-01T09');
    expect(lastRequest.auth).toBe('Bearer abc');
  });

  test('conflict=false means no clash', async () => {
    reply = { status: 200, body: { conflict: false } };
    expect(await hasBookingClash('car-1', from, to, 'Bearer abc')).toBe(false);
  });

  test('error from Booking -> 503 (fail closed)', async () => {
    reply = { status: 500, body: {} };
    await expect(hasBookingClash('car-1', from, to, 'Bearer abc')).rejects.toMatchObject({ status: 503 });
  });

  test('unexpected answer -> 503 (fail closed)', async () => {
    reply = { status: 200, body: { conflict: 'maybe' } };
    await expect(hasBookingClash('car-1', from, to, 'Bearer abc')).rejects.toMatchObject({ status: 503 });
  });

  test('BOOKING_API_URL missing in production -> 503', async () => {
    const saved = process.env.BOOKING_API_URL;
    delete process.env.BOOKING_API_URL;
    process.env.NODE_ENV = 'production';
    await expect(hasBookingClash('car-1', from, to, 'Bearer abc')).rejects.toMatchObject({ status: 503 });
    process.env.NODE_ENV = 'test';
    process.env.BOOKING_API_URL = saved;
  });
});

describe('Login rate limit', () => {
  test('the 11th login attempt within 15 minutes gets 429', async () => {
    jest.resetModules();
    process.env.TEST_RATE_LIMIT = 'on';
    const { createTestDb } = require('./testDb');
    await createTestDb();
    const app = require('../server');

    let last;
    for (let i = 0; i < 11; i += 1) {
      last = await request(app).post('/api/auth/login').send({ email: 'nobody@test.com', password: 'x' });
    }
    expect(last.status).toBe(429);
    expect(last.body.error.code).toBe('TOO_MANY_REQUESTS');
    delete process.env.TEST_RATE_LIMIT;
  });
});
