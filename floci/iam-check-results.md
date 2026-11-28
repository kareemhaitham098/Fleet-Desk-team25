# IAM least-privilege check (Floci)

Run: 2026-11-28T00:07:36.820Z  -  endpoint http://localhost:4566

For each Lambda policy a temporary IAM user was given exactly that policy, then tried allowed and forbidden actions with its own keys.

**Result: 28 of 28 checks passed.**

| Policy | Action tried | Expected | Got | Result |
|---|---|---|---|---|
| fleetdesk-booking-api-access | Secrets Manager read own secret fleetdesk/booking | allowed | allowed | PASS |
| fleetdesk-booking-api-access | Secrets Manager read another service's secret fleetdesk/fleet | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-booking-api-access | DynamoDB DescribeTable on FleetDeskBookings | allowed | allowed | PASS |
| fleetdesk-booking-api-access | DynamoDB Query on FleetDeskBookings (status index) | allowed | allowed | PASS |
| fleetdesk-booking-api-access | DynamoDB GetItem on FleetDeskBookingEvents | allowed | allowed | PASS |
| fleetdesk-booking-api-access | SNS Publish to fleetdesk-alerts | allowed | allowed | PASS |
| fleetdesk-booking-api-access | Lambda Invoke fleetdesk-fleet-api (dry run) | allowed | allowed | PASS |
| fleetdesk-booking-api-access | DynamoDB DeleteItem on FleetDeskBookings (no delete right) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-booking-api-access | DynamoDB ListTables (not needed, not granted) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-booking-api-access | SNS ListTopics (not granted) | blocked | blocked (AuthorizationErrorException) | PASS |
| fleetdesk-booking-api-access | Lambda Invoke fleetdesk-booking-api (may only call Fleet) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-booking-api-access | IAM ListRoles (no IAM rights) | blocked | blocked (AccessDenied) | PASS |
| fleetdesk-fleet-api-access | Secrets Manager read own secret fleetdesk/fleet | allowed | allowed | PASS |
| fleetdesk-fleet-api-access | Secrets Manager read another service's secret fleetdesk/booking | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-fleet-api-access | Lambda Invoke fleetdesk-booking-api (dry run) | allowed | allowed | PASS |
| fleetdesk-fleet-api-access | DynamoDB Scan on FleetDeskBookings (Fleet must not read bookings) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-fleet-api-access | DynamoDB DeleteItem on FleetDeskBookings | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-fleet-api-access | SNS Publish to fleetdesk-booking-events (only Booking publishes) | blocked | blocked (AuthorizationErrorException) | PASS |
| fleetdesk-fleet-api-access | Lambda Invoke fleetdesk-fleet-api (may only call Booking) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-fleet-api-access | IAM ListRoles (no IAM rights) | blocked | blocked (AccessDenied) | PASS |
| fleetdesk-trip-api-access | Secrets Manager read own secret fleetdesk/trip | allowed | allowed | PASS |
| fleetdesk-trip-api-access | Secrets Manager read another service's secret fleetdesk/booking | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-trip-api-access | Lambda Invoke fleetdesk-fleet-api (dry run) | allowed | allowed | PASS |
| fleetdesk-trip-api-access | Lambda Invoke fleetdesk-booking-api (dry run) | allowed | allowed | PASS |
| fleetdesk-trip-api-access | Lambda Invoke fleetdesk-trip-api (may not call itself) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-trip-api-access | DynamoDB Scan on FleetDeskBookings (Trip goes through the Booking API) | blocked | blocked (AccessDeniedException) | PASS |
| fleetdesk-trip-api-access | SNS Publish to fleetdesk-booking-events (only Booking publishes) | blocked | blocked (AuthorizationErrorException) | PASS |
| fleetdesk-trip-api-access | IAM ListRoles (no IAM rights) | blocked | blocked (AccessDenied) | PASS |
