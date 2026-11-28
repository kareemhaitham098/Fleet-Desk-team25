// Local demo with an in-memory database: no Neon account needed.
//   npm run demo
// Everything is lost when you stop it. Use it to try the pages before Neon is set up.

process.env.JWT_SECRET = process.env.JWT_SECRET || require('crypto').randomBytes(48).toString('base64url');
process.env.NODE_ENV = process.env.NODE_ENV || 'development';

const { createTestDb } = require('../tests/testDb');
const { hashPassword } = require('../services/authService');

const DEMO_PASSWORD = 'Demo-Pass-2026';

async function main() {
  const { sql } = await createTestDb();

  const users = [
    ['Fleet Admin', 'admin@fleetdesk.test', 'FleetAdmin'],
    ['Sara Employee', 'sara@fleetdesk.test', 'Employee'],
    ['Omar Employee', 'omar@fleetdesk.test', 'Employee']
  ];
  const hash = await hashPassword(DEMO_PASSWORD);
  for (const [name, email, role] of users) {
    await sql`INSERT INTO users (name, email, password_hash, role) VALUES (${name}, ${email}, ${hash}, ${role})`;
  }
  const cars = [
    ['ABC 123', 'Toyota', 'Corolla', 2022, 'Sedan', 5, 18500, 10000],
    ['XYZ 456', 'Hyundai', 'Elantra', 2023, 'Sedan', 5, 9200, 0],
    ['VAN 789', 'Toyota', 'Hiace', 2021, 'Van', 12, 41000, 30000],
    ['PKP 321', 'Nissan', 'Navara', 2020, 'Pickup', 5, 63000, 60000]
  ];
  for (const [plate, make, model, year, type, seats, mileage, lastService] of cars) {
    await sql`INSERT INTO vehicles (plate_number, make, model, year, type, seats, current_mileage, last_service_mileage)
              VALUES (${plate}, ${make}, ${model}, ${year}, ${type}, ${seats}, ${mileage}, ${lastService})`;
  }

  const app = require('../server');
  const port = process.env.PORT || 3001;
  app.listen(port, () => {
    console.log(`Demo API on http://localhost:${port} (in-memory database)`);
    console.log(`Log in as admin@fleetdesk.test, sara@fleetdesk.test or omar@fleetdesk.test, password: ${DEMO_PASSWORD}`);
  });
}

main();
