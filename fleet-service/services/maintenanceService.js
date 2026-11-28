// Maintenance: schedule, list, service-due list, complete, cancel, reschedule.

const { db } = require('../db/sql');
const { notFound, conflict, badRequest } = require('../utils/errors');
const bookingClient = require('../clients/bookingClient');
const vehicleService = require('./vehicleService');

function toView(row) {
  return {
    id: row.id,
    vehicleId: row.vehicle_id,
    plateNumber: row.plate_number,
    type: row.type,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    cost: row.cost === null ? null : Number(row.cost),
    notes: row.notes,
    createdBy: row.created_by,
    createdAt: row.created_at
  };
}

async function findRow(id) {
  const rows = await db`
    SELECT m.*, v.plate_number FROM maintenance m
    JOIN vehicles v ON v.id = m.vehicle_id
    WHERE m.id = ${id}`;
  return rows[0] || null;
}

// The two clash checks every schedule / reschedule must pass.
async function checkClashes(vehicleId, start, end, authorizationHeader, exceptId = null) {
  const overlapping = await db`
    SELECT id FROM maintenance
    WHERE vehicle_id = ${vehicleId} AND status = 'Scheduled'
      AND start_date < ${end} AND end_date > ${start}
      AND (${exceptId}::uuid IS NULL OR id <> ${exceptId}::uuid)`;
  if (overlapping.length > 0) {
    throw conflict('MAINTENANCE_CLASH', 'This car already has maintenance scheduled in that period.');
  }

  if (await bookingClient.hasBookingClash(vehicleId, start, end, authorizationHeader)) {
    throw conflict('BOOKING_CLASH', 'This car has an approved booking in that period. Choose other dates.');
  }
}

async function schedule(vehicleId, { type, start, end, notes }, user, authorizationHeader) {
  const vehicle = await vehicleService.findRow(vehicleId);
  if (!vehicle) throw notFound('Vehicle');
  if (vehicle.status === 'Retired') throw conflict('VEHICLE_RETIRED', 'A retired car cannot be scheduled for maintenance.');

  await checkClashes(vehicleId, start, end, authorizationHeader);

  const rows = await db`
    INSERT INTO maintenance (vehicle_id, type, start_date, end_date, notes, created_by)
    VALUES (${vehicleId}, ${type}, ${start}, ${end}, ${notes ?? null}, ${user.id})
    RETURNING id`;
  return toView(await findRow(rows[0].id));
}

async function list({ status, vehicleId }) {
  const statusFilter = status || null;
  const vehicleFilter = vehicleId || null;
  const rows = await db`
    SELECT m.*, v.plate_number FROM maintenance m
    JOIN vehicles v ON v.id = m.vehicle_id
    WHERE (${statusFilter}::text IS NULL OR m.status = ${statusFilter})
      AND (${vehicleFilter}::uuid IS NULL OR m.vehicle_id = ${vehicleFilter}::uuid)
    ORDER BY m.start_date DESC
    LIMIT 200`;
  return rows.map(toView);
}

// Cars that have driven at least their service interval since the last service.
async function dueForService() {
  const rows = await db`
    SELECT * FROM vehicles
    WHERE status <> 'Retired'
      AND current_mileage - last_service_mileage >= service_interval_km
    ORDER BY plate_number`;
  return rows.map(vehicleService.toAdminView);
}

async function update(id, body, authorizationHeader) {
  const record = await findRow(id);
  if (!record) throw notFound('Maintenance record');
  if (record.status !== 'Scheduled') {
    throw conflict('INVALID_STATUS', `This maintenance is already ${record.status} and cannot be changed.`);
  }

  if (body.action === 'cancel') {
    await db`UPDATE maintenance SET status = 'Cancelled' WHERE id = ${id}`;
  } else if (body.action === 'reschedule') {
    await checkClashes(record.vehicle_id, body.start, body.end, authorizationHeader, id);
    await db`UPDATE maintenance SET start_date = ${body.start}, end_date = ${body.end} WHERE id = ${id}`;
  } else if (body.action === 'complete') {
    const vehicle = await vehicleService.findRow(record.vehicle_id);
    const serviceMileage = body.mileageAtService ?? vehicle.current_mileage;
    if (serviceMileage < vehicle.last_service_mileage) {
      throw badRequest(`mileageAtService cannot be lower than the last service (${vehicle.last_service_mileage} km).`);
    }
    const newCurrent = Math.max(vehicle.current_mileage, serviceMileage);
    const newStatus = vehicle.status === 'InMaintenance' ? 'Available' : vehicle.status;
    const isService = record.type === 'Service';

    await db`UPDATE maintenance SET status = 'Completed', cost = ${body.cost ?? null},
             notes = ${body.notes ?? record.notes} WHERE id = ${id}`;
    await db`UPDATE vehicles SET current_mileage = ${newCurrent},
             last_service_mileage = ${isService ? serviceMileage : vehicle.last_service_mileage},
             status = ${newStatus}, updated_at = ${new Date()}
             WHERE id = ${record.vehicle_id}`;
  }
  return toView(await findRow(id));
}

module.exports = { schedule, list, dueForService, update };
