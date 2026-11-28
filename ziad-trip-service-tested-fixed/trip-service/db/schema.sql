-- Tables owned by the Trip, Fuel & Reporting service (Ziad).
-- Run in the Neon SQL Editor using the database owner, then use a least-privilege
-- DATABASE_URL for the API. Cross-service IDs are stored as UUIDs without
-- foreign keys because each API owns a separate database.

CREATE TABLE IF NOT EXISTS trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  user_name TEXT NOT NULL,
  booking_id UUID UNIQUE NOT NULL,
  vehicle_id UUID NOT NULL,
  purpose TEXT NOT NULL,
  destination TEXT NOT NULL,
  planned_start_at TIMESTAMPTZ,
  planned_end_at TIMESTAMPTZ,
  estimated_km NUMERIC(10,2) CHECK (estimated_km >= 0), -- nullable: no estimate when the route service is unavailable
  actual_km NUMERIC(10,2) CHECK (actual_km >= 0),
  status TEXT NOT NULL DEFAULT 'Planned'
    CHECK (status IN ('Planned', 'InProgress', 'Completed', 'Cancelled')),
  check_in_mileage INTEGER CHECK (check_in_mileage >= 0),
  checked_in_at TIMESTAMPTZ,
  check_out_mileage INTEGER CHECK (check_out_mileage >= 0),
  checked_out_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (planned_end_at IS NULL OR planned_start_at IS NULL OR planned_end_at > planned_start_at),
  CHECK (check_out_mileage IS NULL OR check_in_mileage IS NULL OR check_out_mileage >= check_in_mileage)
);
CREATE INDEX IF NOT EXISTS trips_user_idx ON trips (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trips_vehicle_idx ON trips (vehicle_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trips_status_idx ON trips (status, created_at DESC);

CREATE TABLE IF NOT EXISTS fuel_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  user_name TEXT NOT NULL,
  vehicle_id UUID NOT NULL,
  trip_id UUID REFERENCES trips(id),
  litres NUMERIC(8,2) NOT NULL CHECK (litres > 0 AND litres <= 2000),
  cost NUMERIC(10,2) NOT NULL CHECK (cost >= 0 AND cost <= 1000000),
  mileage INTEGER NOT NULL CHECK (mileage >= 0),
  fuelled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  station TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fuel_logs_vehicle_idx ON fuel_logs (vehicle_id, fuelled_at DESC);
CREATE INDEX IF NOT EXISTS fuel_logs_user_idx ON fuel_logs (user_id, fuelled_at DESC);

-- Least privilege example (run as owner after choosing a strong password):
-- CREATE ROLE trips_api LOGIN PASSWORD 'choose-a-long-random-password';
-- GRANT SELECT, INSERT, UPDATE ON trips, fuel_logs TO trips_api;
-- The API never deletes records.

-- Additive migration for existing installations. booking_id remains nullable for old
-- historical rows; all new trips are validated by the API and require an approved booking.
ALTER TABLE trips ADD COLUMN IF NOT EXISTS booking_id UUID;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS planned_start_at TIMESTAMPTZ;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS planned_end_at TIMESTAMPTZ;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS estimated_km NUMERIC(10,2);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS actual_km NUMERIC(10,2);
ALTER TABLE trips ADD COLUMN IF NOT EXISTS check_in_mileage INTEGER;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS check_out_mileage INTEGER;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE trips ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE UNIQUE INDEX IF NOT EXISTS trips_booking_unique_idx ON trips (booking_id) WHERE booking_id IS NOT NULL;
ALTER TABLE trips ALTER COLUMN estimated_km DROP NOT NULL;
