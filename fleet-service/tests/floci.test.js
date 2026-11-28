// Tests for the Floci / AWS deployment path: driver choice, secrets loading,
// the Lambda handler, and calling Booking by Lambda Invoke (fail closed).

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-that-is-at-least-32-characters-long';

// Fake AWS Lambda client: each test sets what the "Booking Lambda" answers.
let mockLambdaAnswer;
let mockLastInvoke;
jest.mock('@aws-sdk/client-lambda', () => ({
  LambdaClient: class { async send(command) { mockLastInvoke = command.input; return mockLambdaAnswer(command.input); } },
  InvokeCommand: class { constructor(input) { this.input = input; } }
}));

const { chooseDriver, pgTag } = require('../db/sql');
const { apply } = require('../config/secrets');
const { hasBookingClash } = require('../clients/bookingClient');

const payload = (obj) => ({ Payload: Buffer.from(JSON.stringify(obj)) });
const from = new Date('2026-12-10T09:00:00Z');
const to = new Date('2026-12-10T17:00:00Z');

describe('database driver choice', () => {
  afterEach(() => { delete process.env.DB_DRIVER; });

  test('Neon URL uses the Neon driver, an RDS/Floci URL uses pg', () => {
    expect(chooseDriver('postgresql://u:p@ep-x-pooler.us-east-1.aws.neon.tech/neondb')).toBe('neon');
    expect(chooseDriver('postgres://fleet_api:p@localhost.localstack.cloud:4510/fleetdesk')).toBe('pg');
  });

  test('DB_DRIVER forces the driver', () => {
    process.env.DB_DRIVER = 'pg';
    expect(chooseDriver('postgresql://u:p@ep-x.neon.tech/db')).toBe('pg');
  });

  test('pg tag sends values separately as $1, $2 (parameterised)', async () => {
    const calls = [];
    const sql = pgTag({ query: async (text, values) => { calls.push({ text, values }); return { rows: [] }; } });
    const evil = "x'; DROP TABLE users; --";
    await sql`SELECT * FROM users WHERE email = ${evil} AND role = ${'FleetAdmin'}`;
    expect(calls[0].text).toBe('SELECT * FROM users WHERE email = $1 AND role = $2');
    expect(calls[0].values).toEqual([evil, 'FleetAdmin']);
  });
});

describe('secrets loading', () => {
  test('only DATABASE_URL, JWT_SECRET and the other allowed names are applied', () => {
    delete process.env.DATABASE_URL;
    const before = process.env.NODE_ENV;
    const loaded = apply({ DATABASE_URL: 'postgres://x', NODE_ENV: 'hacked', PATH: '/evil' });
    expect(loaded).toEqual(['DATABASE_URL']);
    expect(process.env.NODE_ENV).toBe(before);
    delete process.env.DATABASE_URL;
  });

  test('an existing value is never overwritten', () => {
    const current = process.env.JWT_SECRET;
    apply({ JWT_SECRET: 'something-else-entirely-but-also-long-enough' });
    expect(process.env.JWT_SECRET).toBe(current);
  });
});

describe('Lambda handler', () => {
  test('an API Gateway request reaches the same Express app', async () => {
    const { handler } = require('../lambda');
    const event = {
      version: '2.0', routeKey: '$default', rawPath: '/api/health', rawQueryString: '',
      headers: { host: 'fleet.execute-api.localhost' },
      requestContext: { http: { method: 'GET', path: '/api/health', sourceIp: '10.0.0.1' }, stage: '$default' },
      isBase64Encoded: false
    };
    const res = await handler(event, {});
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).service).toBe('fleet');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  test('a protected route through Lambda still needs a token (401)', async () => {
    const { handler } = require('../lambda');
    const res = await handler({
      version: '2.0', routeKey: '$default', rawPath: '/api/vehicles', rawQueryString: '', headers: { host: 'h' },
      requestContext: { http: { method: 'GET', path: '/api/vehicles', sourceIp: '10.0.0.1' }, stage: '$default' },
      isBase64Encoded: false
    }, {});
    expect(res.statusCode).toBe(401);
  });
});

describe('Lambda request bodies (same rules as express.json)', () => {
  const post = (body, contentType = 'application/json') => require('../lambda').handler({
    version: '2.0', routeKey: '$default', rawPath: '/api/auth/login', rawQueryString: '',
    headers: { host: 'h', 'content-type': contentType },
    requestContext: { http: { method: 'POST', path: '/api/auth/login', sourceIp: '10.0.0.1' }, stage: '$default' },
    body, isBase64Encoded: false
  }, {});

  test('a JSON body is parsed and validated (400 for a missing field, not a crash)', async () => {
    const res = await post(JSON.stringify({ email: '' }));
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).error.code).toBe('VALIDATION_ERROR');
  });

  test.each([
    ['broken JSON', '{bad json', 'application/json', 400, 'INVALID_JSON'],
    ['a bare string instead of an object', '"hello"', 'application/json', 400, 'INVALID_JSON'],
    ['a body over 10 KB', JSON.stringify({ a: 'x'.repeat(20000) }), 'application/json', 413, 'BODY_TOO_LARGE'],
    ['a non-JSON body', 'plate=ABC', 'text/plain', 415, 'UNSUPPORTED_MEDIA_TYPE']
  ])('%s is rejected safely', async (_name, body, type, status, code) => {
    const res = await post(body, type);
    expect(res.statusCode).toBe(status);
    expect(JSON.parse(res.body).error.code).toBe(code);
  });
});

describe('Booking check by Lambda Invoke', () => {
  beforeEach(() => {
    process.env.BOOKING_FUNCTION_NAME = 'fleetdesk-booking';
    delete process.env.BOOKING_API_URL;
  });
  afterAll(() => { delete process.env.BOOKING_FUNCTION_NAME; });

  test('sends the admin token and the dates, and reads conflict: true', async () => {
    mockLambdaAnswer = () => payload({ statusCode: 200, body: JSON.stringify({ conflict: true }) });
    await expect(hasBookingClash('car-1', from, to, 'Bearer admin-token')).resolves.toBe(true);
    const event = JSON.parse(Buffer.from(mockLastInvoke.Payload).toString());
    expect(mockLastInvoke.FunctionName).toBe('fleetdesk-booking');
    expect(event.rawPath).toBe('/api/bookings/conflicts');
    expect(event.headers.authorization).toBe('Bearer admin-token');
    expect(event.queryStringParameters.vehicleId).toBe('car-1');
  });

  test('conflict: false allows scheduling', async () => {
    mockLambdaAnswer = () => payload({ statusCode: 200, body: '{"conflict":false}' });
    await expect(hasBookingClash('car-1', from, to, 'Bearer t')).resolves.toBe(false);
  });

  test.each([
    ['the Booking Lambda crashes', () => ({ FunctionError: 'Unhandled', Payload: Buffer.from('{}') })],
    ['Booking rejects the token (403)', () => payload({ statusCode: 403, body: '{"error":{}}' })],
    ['Booking answers something unexpected', () => payload({ statusCode: 200, body: '{"ok":true}' })],
    ['the invoke itself fails', () => { throw new Error('connect ECONNREFUSED'); }]
  ])('fails closed (503) when %s', async (_name, answer) => {
    mockLambdaAnswer = answer;
    await expect(hasBookingClash('car-1', from, to, 'Bearer t'))
      .rejects.toMatchObject({ status: 503, code: 'BOOKING_SERVICE_UNAVAILABLE' });
  });
});
