# IAM: one role per Lambda, least privilege (like Lab 7, Part 3)

| File | What it is |
|---|---|
| `trust-policy.json` | **Who** may use a role: only the Lambda service. Used by all three roles. |
| `booking-api-policy.json` | **What** `fleetdesk-booking-api-role` may do |
| `fleet-api-policy.json` | **What** `fleetdesk-fleet-api-role` may do |
| `trip-api-policy.json` | **What** `fleetdesk-trip-api-role` may do |

`npm run deploy` creates the roles and policies, attaches them, and gives each Lambda its own role.
`{{REGION}}`, `{{ACCOUNT}}` and the topic addresses are filled in during the deploy.

**Booking** (`fleetdesk-booking-api-role` + policy `fleetdesk-booking-api-access`)
- DynamoDB: read, add and update items, only in `FleetDeskBookings` and `FleetDeskBookingEvents` (and their indexes).
  **No `DeleteItem`, no `DeleteTable`**: cancelling keeps the booking, and the audit trail can never be erased.
- SNS: publish only to `fleetdesk-booking-events` and `fleetdesk-alerts` (not subscribe, not delete topics).
- Lambda: invoke only `fleetdesk-fleet-api` (the availability check).
- Secrets Manager: read only its own secret (`fleetdesk/<service>`), never another service's.
- Logs: only its own log group.

**Fleet** (`fleetdesk-fleet-api-role` + policy `fleetdesk-fleet-api-access`)
- Lambda: invoke only `fleetdesk-booking-api` (the clash check before maintenance).
- Secrets Manager: read only its own secret (`fleetdesk/<service>`), never another service's.
- Logs: only its own log group.
- No AWS data permissions: its data is in RDS Postgres, reached with the limited database user `fleet_api`
  (SELECT, INSERT, UPDATE; no DELETE). IAM controls AWS APIs; the database user controls the tables.

**Trip** (`fleetdesk-trip-api-role` + policy `fleetdesk-trip-api-access`)
- Lambda: invoke only `fleetdesk-fleet-api` (car mileage at check-in and check-out) and `fleetdesk-booking-api`
  (read the approved booking, complete it at check-out).
- Secrets Manager: read only its own secret (`fleetdesk/<service>`), never another service's.
- Logs: only its own log group.
- No AWS data permissions: trips and fuel logs are in its own RDS Postgres database, reached with `trips_api`
  (SELECT, INSERT, UPDATE on `trips` and `fuel_logs`; no DELETE).

`docker-compose.yml` turns on Floci's IAM enforcement, and `npm run iam-check` proves each policy allows what
its Lambda needs and blocks everything else.
