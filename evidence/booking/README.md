# Booking evidence (Youssef)

Postman tests for the Booking API, promised in section 2.3 of the Phase 1 proposal.

| File | What it is |
|---|---|
| `FleetDesk-Booking.postman_collection.json` | 45 requests, 65 checks, in 6 folders (log in, search, request, view/search/edit, approve, cancel/history/monitoring) |
| `FleetDesk-Local.postman_environment.json` | addresses for `npm run demo:all` (Fleet on 3001, Booking on 3002) |
| `FleetDesk-Floci.postman_environment.json` | addresses for the Floci deployment: put in your API ids from `npm run status` |

## What it tests

- **Normal:** search free cars (also under `/api/vehicles/available`), trip estimate, request a car, list own,
  search by dates / status / employee, paging, edit while Pending, admin approves, audit trail, cancel (DELETE).
- **Invalid (400 / 409 / 415):** end before start, a date in the past, missing fields, not JSON, bad paging,
  overlapping own request, double booking of an approved car, approving twice, cancelling twice, reject without a reason.
- **Unauthenticated (401):** no token, a forged `alg: none` token.
- **Unauthorized (403):** a colleague opens, searches, edits or cancels your booking (IDOR); an employee approves;
  an admin approves their own booking; an employee calls the clash check or the monitoring numbers.
- **Mass assignment:** the request body tries to set `status` and `userId`; the server ignores both.

## Run it in Postman

1. Import the collection and the environment (Local or Floci). For Floci, edit `fleetUrl` and `bookingUrl`
   to the addresses that `npm run status` prints.
2. Pick the environment (top right), then **Run collection** on the whole collection, in order.
3. All 65 checks should pass. Take screenshots of the Runner summary and of one or two failing-on-purpose
   cases (for example the 403 and the 409 responses) and save them in this folder.

Test bookings are made 40-90 days ahead and cancelled at the end, so the data stays clean.
Wait about a minute between two runs: the API allows 100 requests a minute and the login 10 tries per
15 minutes per address, so back-to-back runs are (correctly) answered with 429.

## Run it from the command line (no Postman needed)

```powershell
npx newman run FleetDesk-Booking.postman_collection.json -e FleetDesk-Local.postman_environment.json
```
