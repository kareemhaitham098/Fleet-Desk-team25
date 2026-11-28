# FleetDesk on Floci (the team's cloud deployment)

This folder deploys the **whole** FleetDesk project (Kareem's Fleet API, Youssef's Booking API, Ziad's Trip API, the website)
to **Floci** (a local AWS emulator in Docker), the way Lab 7 deploys to AWS. Prepared by Youssef.
Run it from a clone of the repository: it uses the `fleet-service`, `booking-service`, `trip-service` and `frontend`
folders next to it. A service whose folder is not in the repository yet (for example `trip-service` before Ziad's
pull request) is skipped, and its menu link stays hidden.

Never commit `floci/.env`, `floci/.state.json` (generated passwords and the JWT secret) or `floci/backups/`:
`floci/.gitignore` keeps them out.

| Vercel + Neon (Phase 1 plan) | Floci (what is deployed) |
|---|---|
| Neon Postgres (Fleet) | **RDS Postgres**: `fleetdesk-fleet-db` (users, cars, maintenance, reports) |
| Neon Postgres (Booking) | **DynamoDB**: table `FleetDeskBookings` (bookings) |
| Neon Postgres (Trip) | **RDS Postgres**: `fleetdesk-trip-db` (trips, fuel logs), API user `trips_api` |
| Vercel runs each Express API | **Lambda**: `fleetdesk-fleet-api`, `fleetdesk-booking-api`, `fleetdesk-trip-api` (same Express code via `serverless-http`) |
| One Vercel URL per API | **API Gateway** (HTTP API): one per service |
| Services call each other over HTTPS | **Lambda Invoke**: Fleet ↔ Booking, and Trip → Fleet (mileage) and Trip → Booking (read / complete the booking) |
| Vercel hosts the website | **S3** bucket `fleetdesk-site` |
| Signed webhooks for booking events | **SNS** `fleetdesk-booking-events` → **SQS** `trip-booking-events` (for the Trip service) |
| Alerts to Discord/Teams | **SNS** `fleetdesk-alerts` → **SQS** `fleetdesk-alerts-inbox` (+ your `ALERT_WEBHOOK_URL` if set in `floci\.env`) |
| Audit trail in Postgres | **DynamoDB** table `FleetDeskBookingEvents` |

The service folders (`fleet-service`, `booking-service`, `trip-service`, `frontend`) are the team's code.
All Floci-only changes happen in `floci/build/` while deploying:

- `db/sql.js` is swapped for `runtime/sql.js` (the standard `pg` driver for RDS; it still uses Neon for neon.tech addresses)
- Booking's `services/bookingService.js` is swapped for `runtime/dynamoBookingService.js`: the same functions and rules,
  stored in DynamoDB. Overlapping approvals are stopped by a per-car lock item and a DynamoDB transaction
  (instead of the Postgres exclusion constraint). To keep bookings in Postgres instead: `$env:BOOKING_STORE="rds"; npm run deploy`
- `lambda.js` (the Lambda handler) and `lambda-fetch.js` (service-to-service Invoke) are added
- the website gets a `config.js` with the Floci API addresses (Fleet, Booking, Trip)

## Run it (PowerShell)

Needs Docker Desktop running, and Node.js 20+.

```powershell
cd "C:\Users\PC\Desktop\Uni\Cloud Computing\fleetdesk-floci\floci"
docker compose up -d        # start Floci (stop the Lab 7 Floci first: only one can use port 4566)
npm install                 # once
npm run deploy              # databases, Lambdas, API Gateway, website (takes a few minutes the first time)
```

At the end it prints the website address, `http://localhost:4566/fleetdesk-site/index.html`.
Log in as `sara@fleetdesk.test`, `omar@fleetdesk.test` or `admin@fleetdesk.test`, password `Demo-Pass-2026`.

If the S3 address does not show the site, run `npm run site` and open http://localhost:8080 instead.
The pages still use the APIs on Floci.

Trip estimates: put `ORS_API_KEY=...` in `floci\.env` (or `booking-service\.env`) and run `npm run deploy` again.

## See the data

| What | Where |
|---|---|
| Everything, in the terminal | `npm run db` (or `npm run db -- bookings`, `-- vehicles`, `-- users`) |
| **DynamoDB** bookings in the browser | http://localhost:8001 (no login): click **FleetDeskBookings** |
| **RDS Postgres** (Fleet) in the browser | http://localhost:8081 (Adminer), log in as below |
| What is deployed | `npm run status` |

Adminer login: System **PostgreSQL**, Server **`floci:7001`**, Username **`fleetdesk`**,
Password = the `masterPassword` in `floci\.state.json`, Database **`postgres`**.
Copy the password without showing it: `(Get-Content .state.json | ConvertFrom-Json).masterPassword | Set-Clipboard`

In the DynamoDB viewer you also see one `LOCK#<car id>` item per approved car: that is the approval lock, not a booking.

## Log in and create an account

Accounts are created by the Fleet Admin (the **Users** page, or `npm run add-user`), as the proposal says.
Self-registration is **off by default** (`SIGNUP_ENABLED=false`). It only exists if `fleet-service` has the
`/api/auth/register` endpoint (Youssef's private test copy has it with a **Create account** page); then
`SIGNUP_ENABLED=true` in `floci\.env` and `npm run deploy` turn it on. When it is on, sign-up is safe by design:
- new accounts are always **Employee** (a role sent in the request is ignored; admins only via `npm run add-user`)
- only company emails can sign up: `@fleetdesk.test` by default. To allow others, put
  `SIGNUP_EMAIL_DOMAINS=fleetdesk.test,yourcompany.com` in `floci\.env` and run `npm run deploy`
- strong passwords (10+ characters, letters and numbers, not your email name, not a common password), stored as bcrypt hashes
- at most 5 sign-ups per hour from one address; the same email twice is refused
- after signing up you are logged in straight away and land on Bookings

## Add users

Passwords are stored only as bcrypt hashes, so add users with this command (not by typing a row in Adminer):

```powershell
npm run add-user -- "Mona Hassan" mona@fleetdesk.test Employee "Mona-Pass-2026"
npm run add-user -- "Second Admin" admin2@fleetdesk.test FleetAdmin "Admin2-Pass-2026"
```

Role is `Employee` or `FleetAdmin`. Running it again for the same email changes that user's name, role or password
(and unlocks the account). Users are kept when Floci restarts (see "Data that survives restarts").

## Events, audit trail and alerts

Every booking change (created, edited, approved, rejected, cancelled, completed) is saved in
`FleetDeskBookingEvents` and published to SNS, which fans it out to the `trip-booking-events` SQS queue
(where Ziad's Trip service would read it). Denied requests (401/403), rate limits and Fleet failures are
counted too; when they spike, an alert goes to the `fleetdesk-alerts` topic.

```powershell
npm run events                 # messages waiting in both queues (add -- --clear to remove them)
npm run db -- events           # the audit trail / event log
```

On the website: **History** on each booking shows its audit trail; admins see the **Monitoring** panel.
To get alerts in Discord: put `ALERT_WEBHOOK_URL=<your Discord webhook>` in `floci\.env` and run `npm run deploy`.

## Evidence for the report (run against the deployed app)

```powershell
npm run security-tests   # 23 controlled security tests -> evidence\security-test-results.md   (report section 12)
npm run e2e              # all three services, normal + invalid cases -> evidence\integrated-test-results.md (section 13)
npm run iam-check        # least privilege really enforced -> iam-check-results.md
```

`security-tests` needs `npm install` done once in `booking-service`. `e2e` books a car starting about a minute later,
so it waits about a minute before the check-out (a booking can only be completed once its trip has started).
Both use the demo accounts and the addresses from the last `npm run deploy`.

## Data that survives restarts, backup and restore

Floci keeps its data in the Docker volume `fleetdesk-floci-data` (`FLOCI_STORAGE_MODE=persistent` in
`docker-compose.yml`), and each RDS database has its own volume, so data survives `docker compose down` / `up`
and PC restarts. Only `docker compose down -v` deletes it.

```powershell
npm run backup                       # saves every table and DynamoDB item to floci\backups\<date-time>\
npm run restore                      # shows what the latest backup contains (changes nothing)
npm run restore -- --yes             # puts the latest backup back (replaces the current data)
npm run restore -- <folder> --yes    # a specific backup
```

Recovery plan (report section 15):
- **Data deleted or damaged**: `npm run restore -- --yes`. Each database is restored in one transaction, so a failed
  restore changes nothing. Users keep their passwords (the hashes are in the backup).
- **Floci wiped or misconfigured**: `docker compose up -d`, `npm run deploy` (recreates databases, tables, roles,
  Lambdas, APIs, IAM, secrets and the website from code), then `npm run restore -- --yes`.
- **Secret leaked**: delete `.state.json` entries `jwtSecret` / `*ApiPassword` and run `npm run deploy`: new
  values go into Secrets Manager and the database roles (everyone logs in again).
- Backups contain password hashes: `backups\` is git-ignored; keep them private.

## Useful commands

```powershell
npm run logs -- booking     # recent Lambda logs (or: fleet)
npm run deploy              # after changing code: rebuilds and updates the Lambdas (safe to repeat)
docker compose down         # stop Floci (data is kept; "down -v" deletes it)
```

To see what is deployed, with the AWS CLI from Lab 7:

```powershell
aws --endpoint-url http://localhost:4566 lambda list-functions --query "Functions[].FunctionName"
aws --endpoint-url http://localhost:4566 dynamodb scan --table-name FleetDeskBookings
aws --endpoint-url http://localhost:4566 rds describe-db-instances --query "DBInstances[].[DBInstanceIdentifier,Endpoint.Port]"
aws --endpoint-url http://localhost:4566 apigatewayv2 get-apis --query "Items[].[Name,ApiId]"
aws --endpoint-url http://localhost:4566 s3 ls s3://fleetdesk-site
```

## Security, same as the real setup

- Each Lambda connects with its own **least-privilege** database role (`fleet_api`, `booking_api`): SELECT, INSERT, UPDATE only.
- One `JWT_SECRET` shared by the three Lambdas, generated once into `.state.json` (never commit that file).
- **Secrets Manager**: each service's `DATABASE_URL`, `JWT_SECRET` (and Booking's ORS key / alert webhook) are stored
  in one secret per service (`fleetdesk/fleet`, `fleetdesk/booking`, `fleetdesk/trip`). A Lambda only gets the
  secret's **name** (`SECRET_ID`) and reads the values at start-up (`runtime/secrets.js`), and its IAM role may read
  only its own secret. `npm run status` lists the secret names, never the values.
- Fleet and Booking call each other with **Lambda Invoke** inside Floci, not over the internet,
  and they still forward the user's own token, so each service applies its own role rules.

## IAM (least privilege, like Lab 7)

Each Lambda gets **its own IAM role** with only the permissions it needs. The policy files are in `iam/`, and `npm run deploy` creates the roles, creates or updates the policies, and attaches them (step 3a).

| Role | Policy | Allowed |
|---|---|---|
| `fleetdesk-booking-api-role` | `fleetdesk-booking-api-access` | DynamoDB read/write on the two booking tables only (**no delete**); publish to its two SNS topics only; invoke the Fleet Lambda; write its own logs |
| `fleetdesk-fleet-api-role` | `fleetdesk-fleet-api-access` | invoke the Booking Lambda; write its own logs |
| `fleetdesk-trip-api-role` | `fleetdesk-trip-api-access` | invoke the Fleet and Booking Lambdas; write its own logs |

- `iam/trust-policy.json`: only the Lambda service may assume these roles.
- No `*` actions, and nothing outside our own tables, topics, functions and log groups.
- With `BOOKING_STORE=rds` the DynamoDB statement is left out, because Booking doesn't use DynamoDB then.
- See them with `npm run status` (the "IAM roles" section, plus a `role` column on each Lambda), or in the Floci UI under IAM.
- `docker-compose.yml` turns on Floci's IAM enforcement (`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED`), so the policies are really applied.

**Test it:** `npm run iam-check`. For each policy it makes a temporary IAM user with exactly that policy, tries allowed actions (read bookings, publish an alert, call the other Lambda) and forbidden ones (delete a booking, list tables, Fleet reading bookings, a Lambda calling itself, IAM calls), then removes the user. Every line should say PASS. The results are saved to `iam-check-results.md` for the report. Nothing is deleted: the delete test uses an id that doesn't exist.
- The old shared role `fleetdesk-lambda-role` from earlier deploys is no longer used; it can stay or be deleted.

## If something goes wrong

| Message | Fix |
|---|---|
| `Cannot reach Floci at http://localhost:4566` | `docker compose up -d`, wait 20 seconds, try again |
| `port is already allocated` on `docker compose up` | another Floci (Lab 7) is running: stop it with `docker compose down` in that folder |
| Timed out waiting for `Postgres on port 70xx` | Docker is still downloading `postgres:16-alpine`; run `npm run deploy` again |
| The site loads but login says `Cannot reach the server` | first Lambda call starts a container: wait 30 s and retry; then check `npm run logs -- fleet` |
| Booking says `Could not check the car with the Fleet service` | check `npm run logs -- booking`: Lambda containers must reach `http://floci:4566` (the compose file sets this up) |

## Trips (Ziad's service)

Menu **Trips**. The flow:
1. An employee books a car and a Fleet Admin approves it (Bookings page).
2. The employee picks that approved booking under **Plan a trip**. The car, dates and estimated km come from the booking.
3. The admin clicks **Check in** with the odometer reading (the car's mileage in Fleet is updated).
4. The admin clicks **Check out** with the new reading. The trip and the booking both become Completed with the actual km.
   Check-out only works once the booking's start time has passed; before that it answers "This trip has not started yet".
   For a quick demo, book a car starting a few minutes from now.
5. Fuel can be logged against a car or a trip. The report shows km driven, fuel cost per km, litres per 100 km,
   and flags trips more than 25% over the estimate.

A trip needs an estimated distance, so ORS must be on (`ORS_API_KEY`). Data: `npm run db -- trips`, `npm run db -- fuel_logs`. Logs: `npm run logs -- trip`.
