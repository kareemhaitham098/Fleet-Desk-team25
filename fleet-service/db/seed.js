// Creates the first users and some sample cars in Neon.
// Run once after schema.sql:   npm run seed
//
// Passwords come from .env (SEED_ADMIN_PASSWORD, SEED_EMPLOYEE_PASSWORD).
// If they are missing, random passwords are generated and printed ONCE here,
// so no real password is ever written in the code or committed to GitHub.

require('dotenv').config();
const crypto = require('crypto');
const { db } = require('./sql');
const { hashPassword } = require('../services/authService');

function passwordFor(envName) {
  if (process.env[envName]) return { value: process.env[envName], generated: false };
  return { value: crypto.randomBytes(12).toString('base64url'), generated: true };
}

const USERS = [
  { name: 'Fleet Admin', email: 'admin@fleetdesk.test', role: 'FleetAdmin', env: 'SEED_ADMIN_PASSWORD' },
  { name: 'Sara Employee', email: 'sara@fleetdesk.test', role: 'Employee', env: 'SEED_EMPLOYEE_PASSWORD' },
  { name: 'Omar Employee', email: 'omar@fleetdesk.test', role: 'Employee', env: 'SEED_EMPLOYEE_PASSWORD' }
];

const VEHICLES = [
  ['ABC 123', 'Toyota', 'Corolla', 2022, 'Sedan', 5, 18500],
  ['XYZ 456', 'Hyundai', 'Elantra', 2023, 'Sedan', 5, 9200],
  ['VAN 789', 'Toyota', 'Hiace', 2021, 'Van', 12, 41000],
  ['PKP 321', 'Nissan', 'Navara', 2020, 'Pickup', 5, 63000]
];

async function main() {
  for (const u of USERS) {
    const password = passwordFor(u.env);
    const hash = await hashPassword(password.value);
    const existing = await db`SELECT id FROM users WHERE email = ${u.email}`;
    if (existing.length) {
      console.log(`User ${u.email} already exists, skipped.`);
      continue;
    }
    await db`INSERT INTO users (name, email, password_hash, role) VALUES (${u.name}, ${u.email}, ${hash}, ${u.role})`;
    console.log(`Created ${u.role} ${u.email}${password.generated ? `  password: ${password.value}  (save it now)` : ''}`);
  }

  for (const [plate, make, model, year, type, seats, mileage] of VEHICLES) {
    const existing = await db`SELECT id FROM vehicles WHERE plate_number = ${plate}`;
    if (existing.length) continue;
    await db`INSERT INTO vehicles (plate_number, make, model, year, type, seats, current_mileage, last_service_mileage)
             VALUES (${plate}, ${make}, ${model}, ${year}, ${type}, ${seats}, ${mileage}, ${Math.floor(mileage / 10000) * 10000})`;
    console.log(`Created car ${plate}`);
  }
  console.log('Seed finished.');
}

main().catch((error) => {
  console.error('Seed failed:', error.message);
  process.exit(1);
});
