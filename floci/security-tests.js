// Runs the Booking security tests (booking-service/scripts/security-tests.js) against the DEPLOYED
// Floci app, and copies the results into floci/evidence/ for the report's security test table.
//   npm run security-tests
// Uses the addresses from build/urls.json (written by npm run deploy) and the demo accounts.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const urlsFile = path.join(__dirname, 'build', 'urls.json');
if (!fs.existsSync(urlsFile)) {
  console.error('No build/urls.json. Run "npm run deploy" first.');
  process.exit(1);
}
const urls = JSON.parse(fs.readFileSync(urlsFile, 'utf8'));
const bookingDir = path.join(__dirname, '..', 'booking-service');
if (!fs.existsSync(path.join(bookingDir, 'node_modules'))) {
  console.error('Run "npm install" in booking-service first (the tests use its packages).');
  process.exit(1);
}

const run = spawnSync(process.execPath, [path.join('scripts', 'security-tests.js')], {
  cwd: bookingDir,
  stdio: 'inherit',
  env: { ...process.env, BOOKING_API_URL: urls.booking, FLEET_API_URL: urls.fleet }
});

const evidence = path.join(__dirname, 'evidence');
fs.mkdirSync(evidence, { recursive: true });
for (const name of ['security-test-results.md', 'security-test-results.json']) {
  const from = path.join(bookingDir, 'scripts', name);
  if (fs.existsSync(from)) fs.copyFileSync(from, path.join(evidence, name));
}
console.log('\nCopied to floci/evidence/security-test-results.md');
process.exit(run.status || 0);
