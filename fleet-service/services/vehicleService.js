// Cars: list, search, add, edit, retire, availability and mileage.

const { db } = require('../db/sql');
const { notFound, conflict } = require('../utils/errors');

// Employees only see what they need to pick a car.
function toEmployeeView(row) {
  return {
    id: row.id,
    plateNumber: row.plate_number,
    make: row.make,
    model: row.model,
    year: row.year,
    type: row.type,
    seats: row.seats,
    status: row.status
  };
}

function toAdminView(row) {
  return {
    ...toEmployeeView(row),
    currentMileage: row.current_mileage,
    serviceIntervalKm: row.service_interval_km,
    lastServiceMileage: row.last_service_mileage,
    kmUntilService: row.service_interval_km - (row.current_mileage - row.last_service_mileage),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function view(row, role) {
  return role === 'FleetAdmin' ? toAdminView(row) : toEmployeeView(row);
}

async function findRow(id) {
  const rows = await db`SELECT * FROM vehicles WHERE id = ${id}`;
  return rows[0] || null;
}

async function list({ type, status }, role) {
  const typeFilter = type || null;
  const statusFilter = status || null;
  const rows = await db`
    SELECT * FROM vehicles
    WHERE (${typeFilter}::text IS NULL OR type = ${typeFilter})
      AND (${statusFilter}::text IS NULL OR status = ${statusFilter})
    ORDER BY plate_number
    LIMIT 200`;
  // Employees never see retired cars.
  return rows
    .filter((row) => role === 'FleetAdmin' || row.status !== 'Retired')
    .map((row) => view(row, role));
}

async function getById(id, role) {
  const row = await findRow(id);
  if (!row || (role !== 'FleetAdmin' && row.status === 'Retired')) throw notFound('Vehicle');
  return view(row, role);
}

async function plateTaken(plateNumber, exceptId = null) {
  const rows = await db`
    SELECT id FROM vehicles
    WHERE upper(plate_number) = upper(${plateNumber})
      AND (${exceptId}::uuid IS NULL OR id <> ${exceptId}::uuid)`;
  return rows.length > 0;
}

async function create(data) {
  if (await plateTaken(data.plateNumber)) {
    throw conflict('DUPLICATE_PLATE', 'A car with this plate number already exists.');
  }
  const rows = await db`
    INSERT INTO vehicles (plate_number, make, model, year, type, seats, current_mileage, service_interval_km, last_service_mileage)
    VALUES (${data.plateNumber.toUpperCase()}, ${data.make}, ${data.model}, ${data.year}, ${data.type}, ${data.seats},
            ${data.currentMileage}, ${data.serviceIntervalKm}, ${data.currentMileage})
    RETURNING *`;
  return toAdminView(rows[0]);
}

async function update(id, changes) {
  const existing = await findRow(id);
  if (!existing) throw notFound('Vehicle');

  if (changes.plateNumber && await plateTaken(changes.plateNumber, id)) {
    throw conflict('DUPLICATE_PLATE', 'A car with this plate number already exists.');
  }
  if (existing.status === 'Retired' && changes.status && changes.status !== 'Retired') {
    throw conflict('VEHICLE_RETIRED', 'A retired car cannot be brought back into service.');
  }

  const merged = {
    plateNumber: changes.plateNumber ? changes.plateNumber.toUpperCase() : existing.plate_number,
    make: changes.make ?? existing.make,
    model: changes.model ?? existing.model,
    year: changes.year ?? existing.year,
    type: changes.type ?? existing.type,
    seats: changes.seats ?? existing.seats,
    serviceIntervalKm: changes.serviceIntervalKm ?? existing.service_interval_km,
    status: changes.status ?? existing.status
  };

  const rows = await db`
    UPDATE vehicles SET
      plate_number = ${merged.plateNumber}, make = ${merged.make}, model = ${merged.model},
      year = ${merged.year}, type = ${merged.type}, seats = ${merged.seats},
      service_interval_km = ${merged.serviceIntervalKm}, status = ${merged.status},
      updated_at = ${new Date()}
    WHERE id = ${id}
    RETURNING *`;
  return toAdminView(rows[0]);
}

// Used by the Booking service: can this car be booked between from and to?
async function availability(id, from, to) {
  const vehicle = await findRow(id);
  if (!vehicle) throw notFound('Vehicle');

  if (vehicle.status !== 'Available') {
    return { vehicleId: id, available: false, reason: vehicle.status === 'Retired' ? 'RETIRED' : 'IN_MAINTENANCE' };
  }
  const clashes = await db`
    SELECT id FROM maintenance
    WHERE vehicle_id = ${id} AND status = 'Scheduled'
      AND start_date < ${to} AND end_date > ${from}`;
  if (clashes.length > 0) {
    return { vehicleId: id, available: false, reason: 'MAINTENANCE_SCHEDULED' };
  }
  return { vehicleId: id, available: true, reason: null };
}

// Used by the Trip, Fuel & Reporting service at check-in.
// Mileage can only go up.
async function updateMileage(id, mileage) {
  const rows = await db`
    UPDATE vehicles SET current_mileage = ${mileage}, updated_at = ${new Date()}
    WHERE id = ${id} AND current_mileage <= ${mileage}
    RETURNING *`;
  if (rows[0]) return toAdminView(rows[0]);

  const existing = await findRow(id);
  if (!existing) throw notFound('Vehicle');
  throw conflict('MILEAGE_LOWER_THAN_CURRENT', `Mileage cannot go down. The car's current mileage is ${existing.current_mileage} km.`);
}

module.exports = { findRow, list, getById, create, update, availability, updateMileage, toAdminView };
