# FleetDesk team guide: one site, three services

Users see **one website**: https://fleetdesk-frontend-eta.vercel.app
Behind it are **three separately deployed APIs**, one per person (as the Phase 1 feedback asked).

| Person | API folder | Pages in `frontend/` | Local port |
|---|---|---|---|
| Kareem | `fleet-service/` (also the shared login) | `index.html` (login), `vehicles.html`, `maintenance.html`, `reports.html` | 3001 |
| Youssef | `booking-service/` | `bookings.html` (+ `js/bookings.js`) | 3002 |
| Ziad | `trip-service/` | `trips.html` (+ `js/trips.js`) | 3003 |

## Git rules (important: Vercel free plan)

1. `git checkout main` then `git pull` before you start.
2. Work on your own branch: `git checkout -b booking/<what>` or `trips/<what>`.
3. Only change **your** API folder and **your** pages. Ask before touching shared files
   (`frontend/js/api.js`, `frontend/js/config.js`, `frontend/css/style.css`, the top menu).
4. Push your branch and open a **pull request**. Never push to `main` directly.
5. Kareem reviews and clicks **Merge pull request** using **"Create a merge commit"**.
   On Vercel's free plan only the account owner's commits deploy, so the merge must be his.
   "Blocked" preview builds on your branch are normal.
6. Never commit `.env`, passwords or the JWT secret.

## Shared login

- Log in through the Fleet API: `POST https://fleetdesk-fleet-api.vercel.app/api/auth/login`.
- The browser sends the same token to every API as `Authorization: Bearer <token>`.
- In your API, copy `fleet-service/middleware/auth.js` and `middleware/requireRole.js`, and use the
  **same `JWT_SECRET`** (Kareem sends it privately). Take the user from `req.user` only.
- Roles: `Employee`, `FleetAdmin`.

## Your pages

Copy the structure of `frontend/reports.html`: same `<header class="topbar">`, then load
`js/config.js`, `js/api.js`, then your own script. No inline `<script>` or `onclick` (the CSP blocks them).

Call your API with the shared helper:

```js
const bookings = await api('/api/bookings', { base: BOOKING_API_URL });
await api('/api/trips', { method: 'POST', body: { ... }, base: TRIPS_API_URL });
```

Show user text with `el(tag, text)` (it uses `textContent`), never `innerHTML`.

## Your API on Vercel

Deployed from **Kareem's** Vercel account (free plan rule above). Send Kareem privately:
- your Neon `DATABASE_URL` (use a least-privilege role, like `fleet_api` in `fleet-service/db/schema.sql`)

Project settings: Root Directory = your folder; env vars `DATABASE_URL`, `JWT_SECRET` (same as Fleet),
`NODE_ENV=production`, `CORS_ORIGINS=https://fleetdesk-frontend-eta.vercel.app,http://localhost:8080`.
Your `server.js` must export the Express app (`module.exports = app`), like `fleet-service/server.js`.

When your API has a URL, it goes into `frontend/js/config.js` (`BOOKING_API_URL` / `TRIPS_API_URL`)
and the `connect-src` list in `frontend/vercel.json`.

## What each service needs from the others

See `docs/fleet-api.md` for the full contract. In short:
- **Youssef** must provide `GET /api/bookings/conflicts?vehicleId=&from=&to=` → `200 { "conflict": true|false }`
  (true = an Approved booking overlaps). Fleet calls it before scheduling maintenance.
  Youssef calls Fleet's `GET /api/vehicles/{id}/availability?from=&to=` before creating or approving a booking.
- **Ziad** calls Fleet's `PATCH /api/vehicles/{id}/mileage` with `{ "mileage": 18750 }` (FleetAdmin token) at trip check-in.
