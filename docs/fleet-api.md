# Fleet & Maintenance API: contract for the other two services

Base URL: `https://<fleet-api>.vercel.app`, or `http://localhost:3001` locally.
All bodies are JSON. Every error has the same shape:
`{ "error": { "code": "SOME_CODE", "message": "Readable text" } }`

## Shared login (used by all three services)

`POST /api/auth/login` with `{ "email": "...", "password": "..." }`

Returns `200 { "token", "expiresIn": 3600, "user": { "id", "name", "email", "role" } }`.

Possible errors:
- `400`: missing fields
- `401 INVALID_CREDENTIALS`
- `429 ACCOUNT_LOCKED` or `TOO_MANY_REQUESTS`

The browser sends the token to **every** service as `Authorization: Bearer <token>`.

**Booking and Trip services:** copy `fleet-service/middleware/auth.js` (the `requireAuth` part) and `middleware/requireRole.js`, and set the **same `JWT_SECRET`**. The token contains:
- `sub`: the user id
- `role`: `Employee` or `FleetAdmin`
- `name`

Read the user only from `req.user` after `requireAuth`, never from the request body.

`GET /api/auth/me` returns the logged-in user.

## For Youssef (Booking)

### Is this car free?
`GET /api/vehicles/{vehicleId}/availability?from=2026-12-01T09:00:00Z&to=2026-12-02T17:00:00Z`

- **Who can call it:** any logged-in user. Forward the user's token.
- **Returns:** `200 { "vehicleId", "available": true|false, "reason": null | "RETIRED" | "IN_MAINTENANCE" | "MAINTENANCE_SCHEDULED" }`
- **Errors:** `400` (bad dates), `401`, `404` (unknown car)

Use it before creating and before approving a booking. The car search page can use `GET /api/vehicles?type=&status=Available`, then check availability for the chosen dates.

### What Fleet needs from Booking
Before scheduling maintenance, Fleet calls:

`GET {BOOKING_API_URL}/api/bookings/conflicts?vehicleId=...&from=...&to=...`

- **Token:** the admin's own token is forwarded.
- **Expected answer:** `200 { "conflict": true | false }`. `true` means there is an **Approved** booking for that car that overlaps the period.
- **If it fails:** Fleet refuses to schedule (503) when this call fails or returns anything else.

## For Ziad (Trip, Fuel & Reporting)

### Update the car's mileage at check-in
`PATCH /api/vehicles/{vehicleId}/mileage` with `{ "mileage": 18750 }`

- **Who can call it:** FleetAdmin token only.
- **Returns:** `200` with the updated car.
- **Errors:**
  - `409 MILEAGE_LOWER_THAN_CURRENT`: mileage can never go down
  - `400`, `401`, `403`, `404`

### Car details for reports
`GET /api/vehicles` and `GET /api/vehicles/{id}`.

With an admin token these include `currentMileage`, `serviceIntervalKm` and `kmUntilService`.

## All Fleet endpoints

| Method | Path | Who | Success | Errors |
|---|---|---|---|---|
| GET | /api/health | anyone | 200 | none |
| POST | /api/auth/login | anyone (rate-limited) | 200 | 400, 401, 403 (bot check), 429 |
| GET | /api/auth/me | logged in | 200 | 401 |
| GET | /api/vehicles?type=&status= | Employee (limited fields), FleetAdmin | 200 | 400, 401 |
| GET | /api/vehicles/{id} | Employee (limited fields), FleetAdmin | 200 | 401, 404 |
| POST | /api/vehicles | FleetAdmin | 201 | 400, 401, 403, 409, 415 |
| PATCH | /api/vehicles/{id} | FleetAdmin (edit or retire) | 200 | 400, 401, 403, 404, 409, 415 |
| GET | /api/vehicles/{id}/availability?from=&to= | logged in | 200 | 400, 401, 404 |
| PATCH | /api/vehicles/{id}/mileage | FleetAdmin | 200 | 400, 401, 403, 404, 409 |
| POST | /api/vehicles/{id}/maintenance | FleetAdmin | 201 | 400, 401, 403, 404, 409, 503 |
| GET | /api/maintenance?status=&vehicleId= | FleetAdmin | 200 | 400, 401, 403 |
| GET | /api/maintenance/due | FleetAdmin | 200 | 401, 403 |
| PATCH | /api/maintenance/{id} (`action`: complete / cancel / reschedule) | FleetAdmin | 200 | 400, 401, 403, 404, 409, 503 |
| POST | /api/vehicle-reports | Employee, FleetAdmin | 201 | 400, 401, 404, 429 |
| GET | /api/vehicle-reports?status= | Employee (own), FleetAdmin (all) | 200 | 400, 401 |
| GET | /api/vehicle-reports/{id} | owner or FleetAdmin | 200 | 401, 403, 404 |
| PATCH | /api/vehicle-reports/{id} | FleetAdmin | 200 | 400, 401, 403, 404, 409 |

Changes from the Phase 1 proposal, as the feedback asked:
- `/api/vehicles/available` moved to Booking. Fleet now offers `/api/vehicles/{id}/availability` instead.
- `PATCH /api/vehicles/{id}/mileage` was added for the Trip service.
