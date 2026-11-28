// Automated tests for the Fleet & Maintenance service.
// Normal, invalid and security cases (brief: testing 5%, security controls 10%).
// Run with:  npm test

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';

jest.mock('../clients/bookingClient', () => ({ hasBookingClash: jest.fn().mockResolvedValue(false) }));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createTestDb } = require('./testDb');
const { hashPassword } = require('../services/authService');
const bookingClient = require('../clients/bookingClient');
const app = require('../server');

let sql;
let adminToken;
let saraToken;
let omarToken;
let carId;

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const inDays = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString();

async function addUser(name, email, role, password) {
  const hash = await hashPassword(password);
  const rows = await sql`INSERT INTO users (name, email, password_hash, role)
                         VALUES (${name}, ${email}, ${hash}, ${role}) RETURNING id`;
  return rows[0].id;
}

async function login(email, password) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res;
}

beforeAll(async () => {
  ({ sql } = await createTestDb());
  await addUser('Fleet Admin', 'admin@test.com', 'FleetAdmin', 'AdminPass123!');
  await addUser('Sara', 'sara@test.com', 'Employee', 'SaraPass123!');
  await addUser('Omar', 'omar@test.com', 'Employee', 'OmarPass123!');
  await addUser('Locked', 'locked@test.com', 'Employee', 'LockedPass123!');
  adminToken = (await login('admin@test.com', 'AdminPass123!')).body.token;
  saraToken = (await login('sara@test.com', 'SaraPass123!')).body.token;
  omarToken = (await login('omar@test.com', 'OmarPass123!')).body.token;
});

beforeEach(() => {
  bookingClient.hasBookingClash.mockResolvedValue(false);
});

describe('Health and basics', () => {
  test('GET /api/health works without login', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  test('security headers are set and X-Powered-By is hidden', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  test('unknown route returns 404 ROUTE_NOT_FOUND', async () => {
    const res = await request(app).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});

describe('Login (shared authentication)', () => {
  test('correct password returns a token and the role', async () => {
    const res = await login('admin@test.com', 'AdminPass123!');
    expect(res.status).toBe(200);
    expect(res.body.token).toBeDefined();
    expect(res.body.user.role).toBe('FleetAdmin');
    expect(res.body.user.password_hash).toBeUndefined();
  });

  test('wrong password and unknown email give the same 401 message', async () => {
    const wrongPassword = await login('admin@test.com', 'nope');
    const unknownEmail = await login('nobody@test.com', 'nope');
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });

  test('account is locked after 5 wrong passwords, even with the right one', async () => {
    for (let i = 0; i < 5; i += 1) {
      await login('locked@test.com', 'wrong-password');
    }
    const res = await login('locked@test.com', 'LockedPass123!');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  test('missing fields return 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@test.com' });
    expect(res.status).toBe(400);
  });
});

describe('Token checks (401)', () => {
  test('no token returns 401', async () => {
    const res = await request(app).get('/api/vehicles');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  test('token signed with a different secret returns 401', async () => {
    const forged = jwt.sign({ sub: 'x', role: 'FleetAdmin' }, 'attacker-secret-attacker-secret-1234', { issuer: 'fleetdesk' });
    const res = await request(app).get('/api/vehicles').set(auth(forged));
    expect(res.status).toBe(401);
  });

  test('employee token edited to say FleetAdmin returns 401', async () => {
    const [header, , signature] = saraToken.split('.');
    const payload = JSON.parse(Buffer.from(saraToken.split('.')[1], 'base64url').toString());
    payload.role = 'FleetAdmin';
    const tampered = `${header}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${signature}`;
    const res = await request(app).post('/api/vehicles').set(auth(tampered)).send({});
    expect(res.status).toBe(401);
  });

  test('"alg: none" token returns 401', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'x', role: 'FleetAdmin', iss: 'fleetdesk' })).toString('base64url');
    const res = await request(app).get('/api/vehicles').set(auth(`${header}.${payload}.`));
    expect(res.status).toBe(401);
  });

  test('expired token returns 401', async () => {
    const expired = jwt.sign({ sub: 'x', role: 'Employee', iss: 'fleetdesk', exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET);
    const res = await request(app).get('/api/vehicles').set(auth(expired));
    expect(res.status).toBe(401);
  });
});

describe('Vehicles', () => {
  const car = { plateNumber: 'ABC 123', make: 'Toyota', model: 'Corolla', year: 2022, type: 'Sedan', seats: 5, currentMileage: 18000 };

  test('admin adds a car (201)', async () => {
    const res = await request(app).post('/api/vehicles').set(auth(adminToken)).send(car);
    expect(res.status).toBe(201);
    expect(res.body.plateNumber).toBe('ABC 123');
    carId = res.body.id;
  });

  test('employee adds a car -> 403', async () => {
    const res = await request(app).post('/api/vehicles').set(auth(saraToken)).send({ ...car, plateNumber: 'EMP 111' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  test('duplicate plate (any letter case) -> 409', async () => {
    const res = await request(app).post('/api/vehicles').set(auth(adminToken)).send({ ...car, plateNumber: 'abc 123' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_PLATE');
  });

  test('invalid year / seats / type -> 400', async () => {
    for (const bad of [{ year: 1800 }, { seats: 0 }, { type: 'Rocket' }, { year: '2022' }]) {
      const res = await request(app).post('/api/vehicles').set(auth(adminToken)).send({ ...car, plateNumber: 'BAD 999', ...bad });
      expect(res.status).toBe(400);
    }
  });

  test('non-JSON body -> 415, broken JSON -> 400', async () => {
    const text = await request(app).post('/api/vehicles').set(auth(adminToken)).set('Content-Type', 'text/plain').send('plate=ABC');
    expect(text.status).toBe(415);
    const broken = await request(app).post('/api/vehicles').set(auth(adminToken)).set('Content-Type', 'application/json').send('{"plate":');
    expect(broken.status).toBe(400);
  });

  test('employee sees limited fields, admin sees everything', async () => {
    const asEmployee = await request(app).get('/api/vehicles').set(auth(saraToken));
    expect(asEmployee.status).toBe(200);
    expect(asEmployee.body[0].currentMileage).toBeUndefined();
    const asAdmin = await request(app).get('/api/vehicles').set(auth(adminToken));
    expect(asAdmin.body[0].currentMileage).toBe(18000);
  });

  test('server-owned fields in the body are ignored (id, createdAt)', async () => {
    const res = await request(app).patch(`/api/vehicles/${carId}`).set(auth(adminToken))
      .send({ make: 'Toyota', id: '00000000-0000-0000-0000-000000000000', createdAt: '2000-01-01' });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(carId);
  });

  test('unknown or malformed id -> 404', async () => {
    const res = await request(app).get('/api/vehicles/not-a-uuid').set(auth(adminToken));
    expect(res.status).toBe(404);
  });

  test('availability: free car is available', async () => {
    const res = await request(app).get(`/api/vehicles/${carId}/availability?from=${inDays(1)}&to=${inDays(2)}`).set(auth(saraToken));
    expect(res.status).toBe(200);
    expect(res.body.available).toBe(true);
  });

  test('mileage can go up but never down (409)', async () => {
    const up = await request(app).patch(`/api/vehicles/${carId}/mileage`).set(auth(adminToken)).send({ mileage: 18500 });
    expect(up.status).toBe(200);
    const down = await request(app).patch(`/api/vehicles/${carId}/mileage`).set(auth(adminToken)).send({ mileage: 100 });
    expect(down.status).toBe(409);
    expect(down.body.error.code).toBe('MILEAGE_LOWER_THAN_CURRENT');
  });

  test('employee cannot change mileage -> 403', async () => {
    const res = await request(app).patch(`/api/vehicles/${carId}/mileage`).set(auth(saraToken)).send({ mileage: 99999 });
    expect(res.status).toBe(403);
  });
});

describe('Maintenance', () => {
  let jobId;

  test('admin schedules maintenance (201)', async () => {
    const res = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(adminToken))
      .send({ type: 'Service', startDate: inDays(5), endDate: inDays(6) });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('Scheduled');
    jobId = res.body.id;
  });

  test('car is not available during its maintenance', async () => {
    const res = await request(app).get(`/api/vehicles/${carId}/availability?from=${inDays(5)}&to=${inDays(7)}`).set(auth(saraToken));
    expect(res.body.available).toBe(false);
    expect(res.body.reason).toBe('MAINTENANCE_SCHEDULED');
  });

  test('overlapping maintenance -> 409 MAINTENANCE_CLASH', async () => {
    const res = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(adminToken))
      .send({ type: 'Tyres', startDate: inDays(5.5), endDate: inDays(8) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('MAINTENANCE_CLASH');
  });

  test('maintenance clashing with a booking -> 409 BOOKING_CLASH', async () => {
    bookingClient.hasBookingClash.mockResolvedValue(true);
    const res = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(adminToken))
      .send({ type: 'Repair', startDate: inDays(10), endDate: inDays(11) });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BOOKING_CLASH');
  });

  test('booking service down -> 503, maintenance is NOT scheduled (fail closed)', async () => {
    const { HttpError } = require('../utils/errors');
    bookingClient.hasBookingClash.mockRejectedValue(new HttpError(503, 'BOOKING_SERVICE_UNAVAILABLE', 'down'));
    const res = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(adminToken))
      .send({ type: 'Repair', startDate: inDays(20), endDate: inDays(21) });
    expect(res.status).toBe(503);
  });

  test('end before start / start in the past -> 400', async () => {
    const backwards = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(adminToken))
      .send({ type: 'Service', startDate: inDays(9), endDate: inDays(8) });
    expect(backwards.status).toBe(400);
    const past = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(adminToken))
      .send({ type: 'Service', startDate: inDays(-10), endDate: inDays(-9) });
    expect(past.status).toBe(400);
  });

  test('employee cannot schedule or list maintenance -> 403', async () => {
    const post = await request(app).post(`/api/vehicles/${carId}/maintenance`).set(auth(saraToken))
      .send({ type: 'Service', startDate: inDays(30), endDate: inDays(31) });
    expect(post.status).toBe(403);
    const list = await request(app).get('/api/maintenance').set(auth(saraToken));
    expect(list.status).toBe(403);
  });

  test('admin completes maintenance; it cannot be changed again (409)', async () => {
    const done = await request(app).patch(`/api/maintenance/${jobId}`).set(auth(adminToken))
      .send({ action: 'complete', cost: 1500.5, mileageAtService: 18600 });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('Completed');
    const again = await request(app).patch(`/api/maintenance/${jobId}`).set(auth(adminToken)).send({ action: 'cancel' });
    expect(again.status).toBe(409);
  });

  test('service-due list shows cars past their interval', async () => {
    const created = await request(app).post('/api/vehicles').set(auth(adminToken))
      .send({ plateNumber: 'OLD 777', make: 'Kia', model: 'Rio', year: 2018, type: 'Sedan', seats: 5, currentMileage: 0, serviceIntervalKm: 5000 });
    await request(app).patch(`/api/vehicles/${created.body.id}/mileage`).set(auth(adminToken)).send({ mileage: 6000 });
    const res = await request(app).get('/api/maintenance/due').set(auth(adminToken));
    expect(res.status).toBe(200);
    expect(res.body.map((v) => v.plateNumber)).toContain('OLD 777');
  });
});

describe('Car problem reports', () => {
  let saraReportId;

  test('employee reports a problem (201); reporter comes from the token', async () => {
    const omarId = jwt.decode(omarToken).sub;
    const res = await request(app).post('/api/vehicle-reports').set(auth(saraToken))
      .send({ vehicleId: carId, description: 'Brake light not working', reporterId: omarId });
    expect(res.status).toBe(201);
    expect(res.body.reporterId).toBe(jwt.decode(saraToken).sub);
    saraReportId = res.body.id;
  });

  test('another employee opens Sara\'s report -> 403 (IDOR blocked)', async () => {
    const res = await request(app).get(`/api/vehicle-reports/${saraReportId}`).set(auth(omarToken));
    expect(res.status).toBe(403);
  });

  test('Sara can open her own report; admin can too', async () => {
    expect((await request(app).get(`/api/vehicle-reports/${saraReportId}`).set(auth(saraToken))).status).toBe(200);
    expect((await request(app).get(`/api/vehicle-reports/${saraReportId}`).set(auth(adminToken))).status).toBe(200);
  });

  test('employee list contains only their own reports', async () => {
    await request(app).post('/api/vehicle-reports').set(auth(omarToken)).send({ vehicleId: carId, description: 'Strange noise from engine' });
    const omarList = await request(app).get('/api/vehicle-reports').set(auth(omarToken));
    expect(omarList.body.every((r) => r.reporterId === jwt.decode(omarToken).sub)).toBe(true);
    const adminList = await request(app).get('/api/vehicle-reports').set(auth(adminToken));
    expect(adminList.body.length).toBeGreaterThanOrEqual(2);
  });

  test('description too short -> 400; unknown car -> 404', async () => {
    const short = await request(app).post('/api/vehicle-reports').set(auth(saraToken)).send({ vehicleId: carId, description: 'x' });
    expect(short.status).toBe(400);
    const unknown = await request(app).post('/api/vehicle-reports').set(auth(saraToken))
      .send({ vehicleId: '11111111-1111-4111-8111-111111111111', description: 'Flat tyre today' });
    expect(unknown.status).toBe(404);
  });

  test('script in the description is stored as plain text, not run', async () => {
    const res = await request(app).post('/api/vehicle-reports').set(auth(saraToken))
      .send({ vehicleId: carId, description: '<script>alert(1)</script>' });
    expect(res.status).toBe(201);
    expect(res.headers['content-type']).toContain('application/json');
  });

  test('employee cannot review a report -> 403', async () => {
    const res = await request(app).patch(`/api/vehicle-reports/${saraReportId}`).set(auth(saraToken)).send({ status: 'Fixed' });
    expect(res.status).toBe(403);
  });

  test('admin turns a report into a maintenance job', async () => {
    const res = await request(app).patch(`/api/vehicle-reports/${saraReportId}`).set(auth(adminToken))
      .send({ adminNote: 'Booked into the workshop', maintenance: { type: 'Repair', startDate: inDays(40), endDate: inDays(41) } });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Reviewed');
    expect(res.body.maintenanceId).toBeDefined();
  });
});

describe('Retiring a car', () => {
  test('retired car is hidden from employees and cannot get maintenance', async () => {
    const created = await request(app).post('/api/vehicles').set(auth(adminToken))
      .send({ plateNumber: 'RET 001', make: 'Fiat', model: 'Tipo', year: 2015, type: 'Sedan', seats: 5 });
    const id = created.body.id;
    expect((await request(app).patch(`/api/vehicles/${id}`).set(auth(adminToken)).send({ status: 'Retired' })).status).toBe(200);
    expect((await request(app).get(`/api/vehicles/${id}`).set(auth(saraToken))).status).toBe(404);
    const job = await request(app).post(`/api/vehicles/${id}/maintenance`).set(auth(adminToken))
      .send({ type: 'Service', startDate: inDays(3), endDate: inDays(4) });
    expect(job.status).toBe(409);
  });
});
