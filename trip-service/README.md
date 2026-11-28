# FleetDesk Trip, Fuel & Reporting API (Ziad)

Runs independently on port `3003`; Vercel root directory is `trip-service`.

## Setup
1. `npm install`
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, the shared `JWT_SECRET` (privately supplied by Kareem), `CORS_ORIGINS`, and `FLEET_API_URL`.
3. Run `db/schema.sql` in the Neon SQL Editor.
4. `npm run dev`

Never commit `.env` or credentials. The API uses the same JWT issuer/secret as FleetDesk and takes the current user only from `req.user`.

## Endpoints
All `/api/trips` routes except `/api/health` require the shared bearer token.

- `GET /api/trips?status=Planned|InProgress|Completed|Cancelled`: own trips for Employee; all trips for FleetAdmin.
- `POST /api/trips`: create a planned trip. JSON: `{ "bookingId": "<approved booking uuid>", "notes": "<optional>" }`. Vehicle, dates, destination, purpose, and estimated kilometres are fetched from the booking; client-supplied vehicle/date/estimate fields are ignored. The booking must be Approved and owned by the authenticated user.
- `GET /api/trips/:id`: trip owner or FleetAdmin.
- `PATCH /api/trips/:id/check-in`: FleetAdmin only; JSON `{ "mileage": 18750 }`. Calls Fleet's `PATCH /api/vehicles/{vehicleId}/mileage` using the admin's verified bearer token before recording check-in.
- `PATCH /api/trips/:id/check-out`: FleetAdmin only; JSON `{ "mileage": 18820 }`. Updates Fleet mileage, computes actual kilometres as check-out minus check-in, completes the trip, and calls Booking API `PATCH /api/bookings/{bookingId}/status` with `{ "status": "Completed", "actualKm": <difference> }`. Checkout mileage must not be below check-in mileage. Database constraint/race conflicts return HTTP 409.
- `GET /api/trips/fuel-logs?vehicleId=`: own logs for Employee; all logs for FleetAdmin.
- `POST /api/trips/fuel-logs`: Employees must send a `tripId` that belongs to them (not cancelled); FleetAdmin can log for any car. `mileage` cannot be lower than the car's current mileage in Fleet. Body: `{ "vehicleId": "<uuid>", "litres": 35.5, "cost": 700, "mileage": 18780, "tripId": "<optional uuid>", "station": "<optional>", "notes": "<optional>", "fuelledAt": "<optional ISO date>" }`.
- `PATCH /api/trips/:id/cancel`: cancels a planned trip only; ownership is enforced.
- `GET /api/trips/reports/summary`: trip counts by status and fuel totals plus per-car kilometres driven, fuel cost/km, litres/100 km, and an alert when actual kilometres exceed estimate by more than 25%; Employee data is scoped to their own records and FleetAdmin can view all records.

## Neon schema and deployment
Run `db/schema.sql` with the database owner. Create a least-privilege login role and grant only `SELECT, INSERT, UPDATE` on `trips` and `fuel_logs`; set the API's `DATABASE_URL` to that role. On Vercel set `DATABASE_URL`, shared `JWT_SECRET`, `NODE_ENV=production`, `CORS_ORIGINS=https://fleetdesk-frontend-eta.vercel.app,http://localhost:8080`, and `FLEET_API_URL=https://fleetdesk-fleet-api.vercel.app`.

## Booking integration and mileage reporting

Set `BOOKING_API_URL` to the Booking service base URL. Trip creation requires an approved booking owned by the authenticated user; the Trip service fetches `/api/bookings/{id}` and derives the vehicle, planned dates and estimated kilometres from that response. The estimate is optional: if the booking has none (for example OpenRouteService is down), the trip is still created and the 25% estimate alert is skipped. Existing databases must also run `ALTER TABLE trips ALTER COLUMN estimated_km DROP NOT NULL;`. At checkout, Fleet mileage is updated and the Booking service is called at `PATCH /api/bookings/{id}/status` with `{ "status": "Completed", "actualKm": <difference> }`.

The schema now includes `estimated_km` and `actual_km`. Run the SQL in `db/schema.sql` against the database before deploying this version. A new booking should only be used for one trip. The report includes kilometres driven, fuel cost per kilometre, litres per 100 kilometres and a flag when actual kilometres exceed the estimate by more than 25%.

Run automated tests with `npm test`. Tests cover missing authentication, role enforcement, ownership checks, invalid mileage, booking-derived trip creation, another user's booking, checkout mileage validation, and database conflict handling.
