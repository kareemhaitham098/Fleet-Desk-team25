const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../server');
const { setSqlForTests } = require('../db/sql');
const originalFetch = global.fetch;

process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
process.env.NODE_ENV = 'test';
const employeeId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const adminId = '55555555-5555-4555-8555-555555555555';
const tripId = '33333333-3333-4333-8333-333333333333';
const vehicleId = '44444444-4444-4444-8444-444444444444';
function token(sub, role = 'Employee') {
  return jwt.sign({ sub, role, name: 'Test User' }, process.env.JWT_SECRET, {
    algorithm: 'HS256', issuer: 'fleetdesk', expiresIn: '1h'
  });
}
const trip = {
  id: tripId, user_id: otherId, user_name: 'Other User', status: 'Planned',
  vehicle_id: vehicleId, check_in_mileage: null, booking_id: '66666666-6666-4666-8666-666666666666'
};

afterEach(() => {
  setSqlForTests(null);
  jest.restoreAllMocks();
  global.fetch = originalFetch;
});

test('rejects requests without a token', async () => {
  const response = await request(app).get('/api/trips');
  expect(response.status).toBe(401);
});

test('rejects check-in by an Employee role', async () => {
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-in`)
    .set('Authorization', `Bearer ${token(employeeId)}`)
    .send({ mileage: 100 });
  expect(response.status).toBe(403);
});

test('prevents a user from reading another user\'s trip', async () => {
  setSqlForTests(async (strings) => strings.join('?').includes('SELECT * FROM trips WHERE id=') ? [trip] : []);
  const response = await request(app)
    .get(`/api/trips/${tripId}`)
    .set('Authorization', `Bearer ${token(employeeId)}`);
  expect(response.status).toBe(403);
});

test('rejects invalid mileage input before changing a trip', async () => {
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-in`)
    .set('Authorization', `Bearer ${token(adminId, 'FleetAdmin')}`)
    .send({ mileage: -1 });
  expect(response.status).toBe(400);
});

test('requires a booking ID when creating a trip; hand-entered car IDs are not accepted', async () => {
  const response = await request(app)
    .post('/api/trips')
    .set('Authorization', `Bearer ${token(employeeId)}`)
    .send({ vehicleId, purpose: 'Business trip', destination: 'Cairo' });
  expect(response.status).toBe(400);
});


test('creates a trip using the approved booking values, not user-supplied vehicle or dates', async () => {
  const bookingId = '66666666-6666-4666-8666-666666666666';
  const createdTrip = {
    id: tripId, user_id: employeeId, booking_id: bookingId, vehicle_id: vehicleId,
    estimated_km: 75, planned_start_at: '2026-11-26T09:00:00.000Z',
    planned_end_at: '2026-11-26T12:00:00.000Z', status: 'Planned'
  };
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ booking: {
      id: bookingId, status: 'Approved', userId: employeeId, vehicleId,
      estimatedKm: 75, startDate: '2026-11-26T09:00:00.000Z',
      endDate: '2026-11-26T12:00:00.000Z', purpose: 'Site visit', destination: 'Cairo'
    } })
  });
  setSqlForTests(async strings => strings.join('?').includes('INSERT INTO trips') ? [createdTrip] : []);
  const response = await request(app)
    .post('/api/trips')
    .set('Authorization', `Bearer ${token(employeeId)}`)
    .send({ bookingId, vehicleId: '77777777-7777-4777-8777-777777777777', estimatedKm: 9999, plannedStartAt: '2030-01-01' });
  expect(response.status).toBe(201);
  expect(response.body.vehicle_id).toBe(vehicleId);
  expect(response.body.estimated_km).toBe(75);
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining(`/api/bookings/${bookingId}`), expect.any(Object));
});

test('rejects trip creation from a booking owned by another user', async () => {
  const bookingId = '66666666-6666-4666-8666-666666666666';
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ booking: { id: bookingId, status: 'Approved', userId: otherId, vehicleId, estimatedKm: 75 } })
  });
  const response = await request(app)
    .post('/api/trips')
    .set('Authorization', `Bearer ${token(employeeId)}`)
    .send({ bookingId });
  expect(response.status).toBe(403);
});

test('rejects checkout mileage lower than check-in mileage', async () => {
  const inProgress = { ...trip, user_id: adminId, status: 'InProgress', check_in_mileage: 1200 };
  setSqlForTests(async (strings) => strings.join('?').includes('SELECT * FROM trips WHERE id=') ? [inProgress] : []);
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-out`)
    .set('Authorization', `Bearer ${token(adminId, 'FleetAdmin')}`)
    .send({ mileage: 1199 });
  expect(response.status).toBe(400);
});

test('prevents cancelling another user\'s trip', async () => {
  setSqlForTests(async (strings) => strings.join('?').includes('SELECT * FROM trips WHERE id=') ? [trip] : []);
  const response = await request(app)
    .patch(`/api/trips/${tripId}/cancel`)
    .set('Authorization', `Bearer ${token(employeeId)}`)
    .send({});
  expect(response.status).toBe(403);
});

test('maps duplicate checkout/database constraint errors to HTTP 409', async () => {
  setSqlForTests(async (strings) => {
    const query = strings.join('?');
    if (query.includes('SELECT * FROM trips WHERE id=')) return [{ ...trip, user_id: adminId, status: 'InProgress', check_in_mileage: 100 }];
    throw Object.assign(new Error('unique constraint'), { code: '23505' });
  });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ vehicle: { id: vehicleId } }) });
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-out`)
    .set('Authorization', `Bearer ${token(adminId, 'FleetAdmin')}`)
    .send({ mileage: 150 });
  expect(response.status).toBe(409);
});

// ---------- Extra tests: roles, fuel-log rules, optional estimate ----------
const bookingId = '66666666-6666-4666-8666-666666666666';
const fuelBody = { vehicleId, litres: 30, cost: 600, mileage: 41500 };
const ownTrip = { id: tripId, user_id: employeeId, vehicle_id: vehicleId, status: 'InProgress', check_in_mileage: 41000 };
function mockFleet(currentMileage = 41000) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200, json: async () => ({ vehicle: { id: vehicleId, currentMileage } })
  });
}
function fuelSql(tripRow) {
  const inserts = [];
  setSqlForTests(async (strings, ...values) => {
    const query = strings.join('?');
    if (query.includes('FROM trips WHERE id=')) return tripRow ? [tripRow] : [];
    if (query.includes('INSERT INTO fuel_logs')) { inserts.push(values); return [{ id: 'fuel-1', vehicle_id: vehicleId }]; }
    return [];
  });
  return inserts;
}
const postFuel = (who, body) => request(app).post('/api/trips/fuel-logs').set('Authorization', `Bearer ${who}`).send(body);

test('rejects check-out by an Employee role', async () => {
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-out`)
    .set('Authorization', `Bearer ${token(employeeId)}`)
    .send({ mileage: 100 });
  expect(response.status).toBe(403);
});

test('rejects forged tokens', async () => {
  const forged = jwt.sign({ sub: adminId, role: 'FleetAdmin' }, 'wrong-secret-wrong-secret-wrong-secret!', { algorithm: 'HS256', issuer: 'fleetdesk' });
  const response = await request(app).get('/api/trips').set('Authorization', `Bearer ${forged}`);
  expect(response.status).toBe(401);
});

test('Employee cannot add a fuel log without a tripId (no Fleet call, no insert)', async () => {
  mockFleet();
  const inserts = fuelSql(null);
  const response = await postFuel(token(employeeId), { vehicleId, litres: 1999, cost: 999999, mileage: 5, station: 'fake' });
  expect(response.status).toBe(403);
  expect(inserts).toHaveLength(0);
});

test('Employee cannot attach a fuel log to another employee\'s trip', async () => {
  mockFleet();
  const inserts = fuelSql({ ...ownTrip, user_id: otherId });
  const response = await postFuel(token(employeeId), { ...fuelBody, tripId });
  expect(response.status).toBe(403);
  expect(inserts).toHaveLength(0);
});

test('Employee can add a fuel log to their own trip', async () => {
  mockFleet();
  const inserts = fuelSql(ownTrip);
  const response = await postFuel(token(employeeId), { ...fuelBody, tripId });
  expect(response.status).toBe(201);
  expect(inserts).toHaveLength(1);
});

test('Employee cannot add a fuel log to a cancelled trip', async () => {
  mockFleet();
  const inserts = fuelSql({ ...ownTrip, status: 'Cancelled' });
  const response = await postFuel(token(employeeId), { ...fuelBody, tripId });
  expect(response.status).toBe(409);
  expect(inserts).toHaveLength(0);
});

test('FleetAdmin can add a fuel log for any car without a tripId', async () => {
  mockFleet();
  const inserts = fuelSql(null);
  const response = await postFuel(token(adminId, 'FleetAdmin'), fuelBody);
  expect(response.status).toBe(201);
  expect(inserts).toHaveLength(1);
});

test('rejects a fuel log mileage lower than the car\'s current mileage in Fleet (admin too)', async () => {
  mockFleet(41000);
  const inserts = fuelSql(null);
  const response = await postFuel(token(adminId, 'FleetAdmin'), { ...fuelBody, mileage: 5 });
  expect(response.status).toBe(400);
  expect(inserts).toHaveLength(0);
});

test('rejects a fuel log mileage lower than the car\'s current mileage for an Employee with a valid trip', async () => {
  mockFleet(41000);
  const inserts = fuelSql(ownTrip);
  const response = await postFuel(token(employeeId), { ...fuelBody, tripId, mileage: 5 });
  expect(response.status).toBe(400);
  expect(inserts).toHaveLength(0);
});

test('rejects a fuel log whose vehicle does not match the linked trip', async () => {
  mockFleet(0);
  fuelSql({ ...ownTrip, vehicle_id: '88888888-8888-4888-8888-888888888888' });
  const response = await postFuel(token(employeeId), { ...fuelBody, tripId });
  expect(response.status).toBe(400);
});

test('rejects negative litres in a fuel log', async () => {
  mockFleet();
  fuelSql(ownTrip);
  const response = await postFuel(token(employeeId), { ...fuelBody, tripId, litres: -5 });
  expect(response.status).toBe(400);
});

test('creates a trip when the booking has no estimated km (estimate is stored as null)', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ booking: { id: bookingId, status: 'Approved', userId: employeeId, vehicleId, estimatedKm: null, purpose: 'Site visit', destination: 'Cairo' } })
  });
  let insertValues = null;
  setSqlForTests(async (strings, ...values) => {
    if (strings.join('?').includes('INSERT INTO trips')) { insertValues = values; return [{ id: tripId, estimated_km: null, status: 'Planned' }]; }
    return [];
  });
  const response = await request(app).post('/api/trips').set('Authorization', `Bearer ${token(employeeId)}`).send({ bookingId });
  expect(response.status).toBe(201);
  expect(insertValues).toContain(null);
  expect(insertValues).not.toContain(0);
});

test('still rejects a booking with an invalid (negative) estimated km', async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true, status: 200,
    json: async () => ({ booking: { id: bookingId, status: 'Approved', userId: employeeId, vehicleId, estimatedKm: -5 } })
  });
  const response = await request(app).post('/api/trips').set('Authorization', `Bearer ${token(employeeId)}`).send({ bookingId });
  expect(response.status).toBe(400);
});

test('check-out is rejected when mileage is lower than check-in and Fleet is never called', async () => {
  const inProgress = { ...trip, user_id: employeeId, status: 'InProgress', check_in_mileage: 41000 };
  setSqlForTests(async (strings) => strings.join('?').includes('SELECT * FROM trips WHERE id=') ? [inProgress] : []);
  global.fetch = jest.fn();
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-out`)
    .set('Authorization', `Bearer ${token(adminId, 'FleetAdmin')}`)
    .send({ mileage: 40999 });
  expect(response.status).toBe(400);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('Employee cannot read or cancel another employee\'s trip (403, no update)', async () => {
  const updates = [];
  setSqlForTests(async (strings) => {
    const q = strings.join('?');
    if (q.includes('UPDATE trips')) updates.push(q);
    return q.includes('SELECT * FROM trips WHERE id=') ? [trip] : [];
  });
  const auth = `Bearer ${token(employeeId)}`;
  expect((await request(app).get(`/api/trips/${tripId}`).set('Authorization', auth)).status).toBe(403);
  expect((await request(app).patch(`/api/trips/${tripId}/cancel`).set('Authorization', auth).send({})).status).toBe(403);
  expect(updates).toHaveLength(0);
});

test('check-out keeps the trip InProgress when Booking refuses to complete the booking', async () => {
  const inProgress = { ...trip, user_id: employeeId, booking_id: bookingId, status: 'InProgress', check_in_mileage: 41000 };
  const updates = [];
  setSqlForTests(async (strings) => {
    const q = strings.join('?');
    if (q.includes('UPDATE trips')) { updates.push(q); return [{ ...inProgress, status: 'Completed' }]; }
    return q.includes('SELECT * FROM trips WHERE id=') ? [inProgress] : [];
  });
  global.fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ vehicle: { id: vehicleId, currentMileage: 41030 } }) })
    .mockResolvedValueOnce({ ok: false, status: 409, json: async () => ({ error: { code: 'TRIP_NOT_STARTED', message: 'This trip has not started yet.' } }) });
  const response = await request(app)
    .patch(`/api/trips/${tripId}/check-out`)
    .set('Authorization', `Bearer ${token(adminId, 'FleetAdmin')}`)
    .send({ mileage: 41030 });
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('TRIP_NOT_STARTED');
  expect(updates).toHaveLength(0);
});
