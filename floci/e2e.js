// Integrated test of the DEPLOYED app (report section 13): the main workflow across all three services,
// plus invalid and unauthorized cases. Run it after "npm run deploy":
//   npm run e2e
// Results: evidence/integrated-test-results.md (table for the report) and .json.
//
// It uses the Floci addresses in build/urls.json (or FLEET_API_URL / BOOKING_API_URL / TRIPS_API_URL)
// and the demo accounts. It books a car that starts about 70 seconds from now, so it waits about a minute
// before the check-out (a booking can only be completed once its trip has started).
const fs = require('fs');
const path = require('path');

const urlsFile = path.join(__dirname, 'build', 'urls.json');
const saved = fs.existsSync(urlsFile) ? JSON.parse(fs.readFileSync(urlsFile, 'utf8')) : {};
const FLEET = (process.env.FLEET_API_URL || saved.fleet || '').replace(/\/$/, '');
const BOOKING = (process.env.BOOKING_API_URL || saved.booking || '').replace(/\/$/, '');
const TRIPS = (process.env.TRIPS_API_URL || saved.trips || '').replace(/\/$/, '');
const PASSWORD = process.env.DEMO_PASSWORD || 'Demo-Pass-2026';

const results = [];
let n = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(base, method, pathname, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${base}${pathname}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(90000)
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

// One row of the results table. expected: a status code or a list of acceptable codes.
function record(kind, services, scenario, expected, res, extraCheck = true, note = '') {
  n += 1;
  const ok = [].concat(expected).includes(res.status) && extraCheck;
  const detail = res.status >= 400 && res.data && res.data.error ? `${res.data.error.code}: ${res.data.error.message}` : note;
  results.push({ id: `IT-${String(n).padStart(2, '0')}`, kind, services, scenario, expected: [].concat(expected).join(' or '), actual: res.status, result: ok ? 'PASS' : 'FAIL', detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  IT-${String(n).padStart(2, '0')}  ${scenario}  (expected ${[].concat(expected).join('/')}, got ${res.status})${detail ? `  - ${detail}` : ''}`);
  return ok;
}
const skip = (kind, services, scenario, reason) => {
  n += 1;
  results.push({ id: `IT-${String(n).padStart(2, '0')}`, kind, services, scenario, expected: '-', actual: '-', result: 'SKIPPED', detail: reason });
  console.log(`SKIP  IT-${String(n).padStart(2, '0')}  ${scenario}  - ${reason}`);
};

async function login(email) {
  const res = await call(FLEET, 'POST', '/api/auth/login', { body: { email, password: PASSWORD } });
  if (res.status !== 200) throw new Error(`Login as ${email} failed (${res.status}). Did the deploy finish, and is the password ${PASSWORD}?`);
  return res.data.token;
}

const iso = (msFromNow) => new Date(Date.now() + msFromNow).toISOString();
const booking = (b) => (b && b.booking) || b;

function writeReport() {
  const folder = path.join(__dirname, 'evidence');
  fs.mkdirSync(folder, { recursive: true });
  const pass = results.filter((r) => r.result === 'PASS').length;
  const fail = results.filter((r) => r.result === 'FAIL').length;
  const md = [
    '# Integrated test of the deployed app (Floci)',
    '',
    `Run ${new Date().toISOString()} against Fleet ${FLEET}, Booking ${BOOKING}, Trip ${TRIPS || '(not deployed)'}.`,
    '',
    `**${pass} passed, ${fail} failed, ${results.length - pass - fail} skipped.**`,
    '',
    '| ID | Type | Services | Scenario | Expected | Actual | Result | Details |',
    '|---|---|---|---|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${r.kind} | ${r.services} | ${r.scenario} | ${r.expected} | ${r.actual} | ${r.result} | ${String(r.detail || '').replace(/\|/g, '/')} |`),
    '',
    'Limitations: the test uses the demo accounts and the seeded cars; check-out waits for the booking start time;',
    'if OpenRouteService is off the booking has no estimated km, so the trip steps are skipped.',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(folder, 'integrated-test-results.md'), md);
  fs.writeFileSync(path.join(folder, 'integrated-test-results.json'), JSON.stringify(results, null, 2));
  console.log(`\n${pass} passed, ${fail} failed. Saved to floci/evidence/integrated-test-results.md`);
  process.exitCode = fail ? 1 : 0;
}

async function main() {
  if (!FLEET || !BOOKING) throw new Error('No API addresses. Run "npm run deploy" first (it writes build/urls.json).');
  const sara = await login('sara@fleetdesk.test');
  const omar = await login('omar@fleetdesk.test');
  const admin = await login('admin@fleetdesk.test');

  // ---------- normal workflow ----------
  const startAt = iso(70 * 1000);
  const endAt = iso(3 * 3600 * 1000);
  const free = await call(BOOKING, 'GET', `/api/bookings/availability?from=${encodeURIComponent(startAt)}&to=${encodeURIComponent(endAt)}&seats=2`, { token: sara });
  record('Normal', 'Booking -> Fleet', 'Employee searches free cars (Booking asks Fleet)', 200, free, free.data.cars && free.data.cars.length > 0, `${(free.data.cars || []).length} free car(s)`);
  if (!free.data.cars || !free.data.cars.length) throw new Error('No free car to test with.');
  const car = free.data.cars[0];

  const made = await call(BOOKING, 'POST', '/api/bookings', {
    token: sara, body: { vehicleId: car.id, startAt, endAt, purpose: 'Integrated test: client visit', destination: 'Smart Village, Giza', passengers: 2 }
  });
  const b = booking(made.data) || {};
  record('Normal', 'Booking -> Fleet, ORS', 'Employee requests the car (estimate from OpenRouteService)', 201, made, b.status === 'Pending',
    `Pending, estimated ${b.estimatedKm ?? 'no'} km`);

  const approved = await call(BOOKING, 'PATCH', `/api/bookings/${b.id}/status`, { token: admin, body: { status: 'Approved' } });
  record('Normal', 'Booking -> Fleet', 'Admin approves (availability checked again)', 200, approved, booking(approved.data).status === 'Approved');

  // ---------- invalid / unauthorized ----------
  record('Invalid', 'Booking', 'End date before start date', 400,
    await call(BOOKING, 'POST', '/api/bookings', { token: sara, body: { vehicleId: car.id, startAt: iso(48 * 3600e3), endAt: iso(47 * 3600e3), purpose: 'Wrong dates test', destination: 'Cairo', passengers: 1 } }));
  record('Invalid', 'Booking', 'Booking in the past', 400,
    await call(BOOKING, 'POST', '/api/bookings', { token: sara, body: { vehicleId: car.id, startAt: iso(-48 * 3600e3), endAt: iso(-47 * 3600e3), purpose: 'Past dates test', destination: 'Cairo', passengers: 1 } }));
  const clash = await call(BOOKING, 'POST', '/api/bookings', {
    token: omar, body: { vehicleId: car.id, startAt: iso(30 * 60e3), endAt: iso(2 * 3600e3), purpose: 'Double booking test', destination: 'Cairo', passengers: 1 }
  });
  record('Invalid', 'Booking -> Fleet', 'Second employee books the same car at the same time (double booking)', 409, clash);
  record('Unauthorized', 'Booking', 'Employee approves a booking', 403,
    await call(BOOKING, 'PATCH', `/api/bookings/${b.id}/status`, { token: omar, body: { status: 'Approved' } }));
  record('Unauthorized', 'Booking', "Employee opens a colleague's booking (IDOR)", 403, await call(BOOKING, 'GET', `/api/bookings/${b.id}`, { token: omar }));
  const maintenance = await call(FLEET, 'POST', `/api/vehicles/${car.id}/maintenance`, {
    token: admin, body: { type: 'Service', startDate: iso(30 * 60e3), endDate: iso(2 * 3600e3), notes: 'Integrated test: should clash' }
  });
  record('Invalid', 'Fleet -> Booking', 'Maintenance scheduled during the approved booking', 409, maintenance);
  if (TRIPS) record('Unauthenticated', 'Trip', 'Trip API without a login', 401, await call(TRIPS, 'GET', '/api/trips'));

  const pending = booking((await call(BOOKING, 'POST', '/api/bookings', {
    token: sara, body: { vehicleId: car.id, startAt: iso(5 * 24 * 3600e3), endAt: iso(5 * 24 * 3600e3 + 3 * 3600e3), purpose: 'Integrated test: not approved', destination: 'Cairo', passengers: 1 }
  })).data) || {};

  if (!TRIPS || b.estimatedKm === null || b.estimatedKm === undefined) {
    const why = !TRIPS ? 'Trip service not deployed (no trip-service/ folder yet).'
      : 'No estimated km on the booking (ORS_API_KEY not set, or ORS unreachable).';
    for (const s of ['Trip created from the approved booking', 'Admin checks in', 'Admin checks out', 'Booking completed with actual km', 'Fuel log', 'Report']) {
      skip('Normal', 'Trip', s, why);
    }
  } else {
    record('Invalid', 'Trip -> Booking', 'Trip from a booking that is not approved yet', 409,
      await call(TRIPS, 'POST', '/api/trips', { token: sara, body: { bookingId: pending.id } }));
    record('Unauthorized', 'Trip -> Booking', "Trip from a colleague's booking", 403,
      await call(TRIPS, 'POST', '/api/trips', { token: omar, body: { bookingId: b.id } }));

    const trip = await call(TRIPS, 'POST', '/api/trips', { token: sara, body: { bookingId: b.id, notes: 'Integrated test' } });
    record('Normal', 'Trip -> Booking', 'Employee creates the trip from the approved booking', 201, trip, trip.data.status === 'Planned',
      `Planned, estimated ${trip.data.estimated_km} km`);
    const t = trip.data;
    const before = await call(FLEET, 'GET', `/api/vehicles/${car.id}`, { token: admin });
    const startMileage = Number((before.data.vehicle || before.data).currentMileage) + 5;

    record('Unauthorized', 'Trip', 'Employee checks in (admin only)', 403,
      await call(TRIPS, 'PATCH', `/api/trips/${t.id}/check-in`, { token: sara, body: { mileage: startMileage } }));
    const checkIn = await call(TRIPS, 'PATCH', `/api/trips/${t.id}/check-in`, { token: admin, body: { mileage: startMileage } });
    record('Normal', 'Trip -> Fleet', 'Admin checks in (Fleet mileage updated)', 200, checkIn, (checkIn.data.trip || {}).status === 'InProgress');
    record('Invalid', 'Trip', 'Check-out mileage lower than check-in', 400,
      await call(TRIPS, 'PATCH', `/api/trips/${t.id}/check-out`, { token: admin, body: { mileage: startMileage - 1 } }));

    const wait = new Date(startAt).getTime() - Date.now() + 5000;
    if (wait > 0) {
      console.log(`      waiting ${Math.ceil(wait / 1000)} s for the booking start time...`);
      await sleep(wait);
    }
    const checkOut = await call(TRIPS, 'PATCH', `/api/trips/${t.id}/check-out`, { token: admin, body: { mileage: startMileage + 40 } });
    record('Normal', 'Trip -> Fleet, Booking', 'Admin checks out after 40 km', 200, checkOut, checkOut.data.status === 'Completed' && Number(checkOut.data.actual_km) === 40,
      `Completed, actual ${checkOut.data.actual_km} km`);
    const done = booking((await call(BOOKING, 'GET', `/api/bookings/${b.id}`, { token: sara })).data);
    record('Normal', 'Booking', 'Booking is Completed with the actual km', 200, { status: 200, data: done },
      done.status === 'Completed' && Number(done.actualKm) === 40, `${done.status}, ${done.actualKm} km`);
    const after = await call(FLEET, 'GET', `/api/vehicles/${car.id}`, { token: admin });
    const mileage = Number((after.data.vehicle || after.data).currentMileage);
    record('Normal', 'Fleet', 'Car mileage in Fleet updated by the trip', 200, after, mileage === startMileage + 40, `${mileage} km`);

    const fuel = await call(TRIPS, 'POST', '/api/trips/fuel-logs', {
      token: sara, body: { vehicleId: car.id, tripId: t.id, litres: 6.5, cost: 130, mileage: startMileage + 40, station: 'Integrated test' }
    });
    record('Normal', 'Trip -> Fleet', 'Employee logs fuel for the trip', 201, fuel);
    record('Invalid', 'Trip', 'Fuel log with negative litres', 400,
      await call(TRIPS, 'POST', '/api/trips/fuel-logs', { token: sara, body: { vehicleId: car.id, litres: -5, cost: 10, mileage: startMileage + 40 } }));
    const report = await call(TRIPS, 'GET', '/api/trips/reports/summary', { token: admin });
    const row = (report.data.vehicleReports || []).find((r) => r.vehicle_id === car.id);
    record('Normal', 'Trip', 'Admin report includes the trip and fuel', 200, report, Boolean(row && row.km_driven >= 40),
      row ? `${row.km_driven} km, ${Number(row.fuel_cost_per_km).toFixed(2)} cost/km` : 'car missing');
  }

  // Clean up the extra booking (cancelled, kept for the history).
  if (pending.id) await call(BOOKING, 'DELETE', `/api/bookings/${pending.id}`, { token: sara });
}

main()
  .catch((error) => {
    console.error(`\nIntegrated test stopped: ${error.message}`);
    results.push({ id: 'IT-ERR', kind: '-', services: '-', scenario: 'Run', expected: '-', actual: '-', result: 'FAIL', detail: error.message });
  })
  .finally(writeReport);
