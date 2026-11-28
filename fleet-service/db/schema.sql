-- FleetDesk: tables owned by the Fleet & Maintenance service, plus the shared users table.
-- Run once in the Neon SQL Editor (Neon dashboard > SQL Editor), using the owner role.
-- The bookings, trips, fuel_logs and reports tables belong to the other two services.

-- Shared: one users table for the whole system (login is a shared task led by Fleet).
CREATE TABLE IF NOT EXISTS users (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL CHECK (role IN ('Employee', 'FleetAdmin')),
  failed_logins   INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plate_number          TEXT NOT NULL UNIQUE,
  make                  TEXT NOT NULL,
  model                 TEXT NOT NULL,
  year                  INTEGER NOT NULL CHECK (year BETWEEN 1990 AND 2100),
  type                  TEXT NOT NULL CHECK (type IN ('Sedan', 'Hatchback', 'SUV', 'Van', 'Pickup')),
  seats                 INTEGER NOT NULL CHECK (seats BETWEEN 1 AND 15),
  current_mileage       INTEGER NOT NULL DEFAULT 0 CHECK (current_mileage >= 0),
  service_interval_km   INTEGER NOT NULL DEFAULT 10000 CHECK (service_interval_km > 0),
  last_service_mileage  INTEGER NOT NULL DEFAULT 0 CHECK (last_service_mileage >= 0),
  status                TEXT NOT NULL DEFAULT 'Available' CHECK (status IN ('Available', 'InMaintenance', 'Retired')),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS maintenance (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id      UUID NOT NULL REFERENCES vehicles(id),
  type            TEXT NOT NULL CHECK (type IN ('Service', 'Tyres', 'Repair', 'Inspection')),
  start_date      TIMESTAMPTZ NOT NULL,
  end_date        TIMESTAMPTZ NOT NULL,
  status          TEXT NOT NULL DEFAULT 'Scheduled' CHECK (status IN ('Scheduled', 'Completed', 'Cancelled')),
  cost            NUMERIC(10, 2),
  notes           TEXT,
  created_by      UUID NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
CREATE INDEX IF NOT EXISTS maintenance_vehicle_idx ON maintenance (vehicle_id, start_date);

CREATE TABLE IF NOT EXISTS vehicle_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id      UUID NOT NULL REFERENCES vehicles(id),
  reporter_id     UUID NOT NULL REFERENCES users(id),
  description     TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Reviewed', 'Fixed')),
  admin_note      TEXT,
  maintenance_id  UUID REFERENCES maintenance(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vehicle_reports_reporter_idx ON vehicle_reports (reporter_id);

-- Least privilege: the API connects with this role, not the owner.
-- Run these lines once as the owner, after choosing a strong password:
--   CREATE ROLE fleet_api LOGIN PASSWORD 'choose-a-long-random-password';
--   GRANT SELECT, INSERT, UPDATE ON users, vehicles, maintenance, vehicle_reports TO fleet_api;
-- The API never deletes rows (cars are retired, maintenance is cancelled), so it gets no DELETE.
-- Then build DATABASE_URL with fleet_api instead of the owner user.
