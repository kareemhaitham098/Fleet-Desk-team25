# FleetDesk: Fleet & Maintenance service (Kareem)

Part of the Team 25 Company Fleet Booking project (26CSCN29H).
This folder contains **my service only**, deployed on its own as the feedback asked:

| Folder | What it is |
|---|---|
| `fleet-service/` | Fleet & Maintenance API (Node.js + Express 5 + Neon Postgres). Also the shared login (`/api/auth/login`). |
| `frontend/` | My pages: login, Cars, Maintenance, Car problems. Plain HTML/CSS/JS, no inline scripts. |
| `docs/fleet-api.md` | API contract for Youssef (Booking) and Ziad (Trip, Fuel & Reporting). |
| `.github/workflows/` | Runs the automated tests on every push (GitHub Actions). |

## 1. Try it locally in 2 minutes (no Neon needed)

```bash
cd fleet-service
npm install
npm run demo          # API on http://localhost:3001 with an in-memory database
```
In a second terminal:
```bash
cd frontend
npx http-server -p 8080
```
Open http://localhost:8080 and log in as `admin@fleetdesk.test`, `sara@fleetdesk.test` or `omar@fleetdesk.test` with the password `Demo-Pass-2026`. The demo data is lost when you stop it.

## 2. Run the automated tests

```bash
cd fleet-service
npm test
```
There are 47 tests covering normal, invalid and security cases, for example:
- 401: no token, a forged token, an edited token, an "alg: none" token, an expired token
- 403: an employee adds a car, opens someone else's report (IDOR), or schedules maintenance
- 409: a duplicate plate, mileage going down, maintenance clashing with other maintenance or with a booking
- 400 / 415: invalid fields, broken JSON, non-JSON bodies
- account lockout after 5 wrong passwords, and the login rate limit (429)
- fail closed: if the Booking service is down, maintenance is **not** scheduled (503)

## 3. Real database (Neon)

1. In Neon, open the SQL Editor and run `fleet-service/db/schema.sql`.
2. Create the least-privilege role (the commented lines at the bottom of `schema.sql`), and use it in `DATABASE_URL`.
3. Copy `fleet-service/.env.example` to `fleet-service/.env` and fill in `DATABASE_URL` and `JWT_SECRET`.
4. Create the first users and sample cars with `npm run seed`. Random passwords are printed once, so save them.
5. Start the API with `npm run dev`.

## 4. Deploy to Vercel (same steps as Lab 5)

**API project**
- Add New → Project → import the repository, with **Root Directory = `fleet-service`**.
- Environment variables:
  - `DATABASE_URL`
  - `JWT_SECRET`: the same value in all three services
  - `CORS_ORIGINS`: the frontend URL
  - `BOOKING_API_URL`: Youssef's API URL
  - `NODE_ENV=production`
- Check that `https://<your-api>.vercel.app/api/health` answers `{"status":"ok"}`.

**Frontend project**
- Import the same repository again, with **Root Directory = `frontend`**.
- Put the API URL in `frontend/js/config.js` and in the CSP `connect-src` in `frontend/vercel.json`.
- Add the frontend URL to the API's `CORS_ORIGINS` and redeploy the API.

## 5. Security controls in the code (maps to section 6 of the proposal)

| Control | Where |
|---|---|
| bcrypt password hashes, same message for a wrong email or password, lockout after 5 failures | `services/authService.js` |
| JWT HS256 only, 1-hour expiry, issuer check, secret of at least 32 characters (fail closed) | `middleware/auth.js` |
| Role checks from the verified token only | `middleware/requireRole.js` |
| Ownership checks: an employee only sees their own reports (403 otherwise) | `services/reportService.js` |
| Server-owned fields ignored (`id`, `reporterId`, timestamps) | `utils/validate.js` → `pick()` |
| Input validation, 10 KB body limit, 415 for non-JSON | `utils/validate.js`, `middleware/requireJson.js`, `server.js` |
| Parameterised SQL only (no string-built queries) | every `services/*.js` file, through `db/sql.js` |
| Security headers (helmet on the API, `vercel.json` on the frontend), CORS allow-list | `server.js`, `frontend/vercel.json` |
| Rate limits (API, login, reports) and optional Cloudflare Turnstile on login | `middleware/rateLimits.js`, `middleware/turnstile.js` |
| Generic 500 errors, with no stack traces or secrets sent to the browser | `middleware/errorHandler.js` |
| JSON request logs and security-event logs, never logging tokens, passwords or bodies | `middleware/logger.js` |
| Text from users shown with `textContent` only (stored XSS defence) | `frontend/js/api.js` → `el()` |
| Fail closed when the Booking service cannot be reached | `clients/bookingClient.js` |
| Automated tests and `npm audit` on every push | `.github/workflows/fleet-service-tests.yml` |
