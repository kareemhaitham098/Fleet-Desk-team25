// Car problem reports: employees report a problem and see only their own
// reports; the Fleet Admin sees all and can turn a report into maintenance.

const { db } = require('../db/sql');
const { notFound, forbidden, conflict } = require('../utils/errors');
const vehicleService = require('./vehicleService');
const maintenanceService = require('./maintenanceService');

function toView(row) {
  return {
    id: row.id,
    vehicleId: row.vehicle_id,
    plateNumber: row.plate_number,
    reporterId: row.reporter_id,
    reporterName: row.reporter_name,
    description: row.description,
    status: row.status,
    adminNote: row.admin_note,
    maintenanceId: row.maintenance_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

async function findRow(id) {
  const rows = await db`
    SELECT r.*, v.plate_number, u.name AS reporter_name
    FROM vehicle_reports r
    JOIN vehicles v ON v.id = r.vehicle_id
    JOIN users u ON u.id = r.reporter_id
    WHERE r.id = ${id}`;
  return rows[0] || null;
}

async function create({ vehicleId, description }, user) {
  const vehicle = await vehicleService.findRow(vehicleId);
  if (!vehicle || vehicle.status === 'Retired') throw notFound('Vehicle');

  // reporter_id always comes from the login token, never from the request body.
  const rows = await db`
    INSERT INTO vehicle_reports (vehicle_id, reporter_id, description)
    VALUES (${vehicleId}, ${user.id}, ${description})
    RETURNING id`;
  return toView(await findRow(rows[0].id));
}

async function list(user, { status }) {
  const statusFilter = status || null;
  // Employees: only their own reports, enforced inside the SQL itself.
  const ownerFilter = user.role === 'FleetAdmin' ? null : user.id;
  const rows = await db`
    SELECT r.*, v.plate_number, u.name AS reporter_name
    FROM vehicle_reports r
    JOIN vehicles v ON v.id = r.vehicle_id
    JOIN users u ON u.id = r.reporter_id
    WHERE (${ownerFilter}::uuid IS NULL OR r.reporter_id = ${ownerFilter}::uuid)
      AND (${statusFilter}::text IS NULL OR r.status = ${statusFilter})
    ORDER BY r.created_at DESC
    LIMIT 200`;
  return rows.map(toView);
}

// Returns 403 when an employee asks for someone else's report (IDOR, T4).
async function get(id, user, onForbidden) {
  const row = await findRow(id);
  if (!row) throw notFound('Report');
  if (user.role !== 'FleetAdmin' && row.reporter_id !== user.id) {
    if (onForbidden) onForbidden();
    throw forbidden('This report belongs to another employee.');
  }
  return toView(row);
}

async function review(id, { status, adminNote, maintenance }, user, authorizationHeader) {
  const row = await findRow(id);
  if (!row) throw notFound('Report');

  let maintenanceId = row.maintenance_id;
  if (maintenance) {
    if (maintenanceId) throw conflict('ALREADY_LINKED', 'This report is already linked to a maintenance job.');
    const job = await maintenanceService.schedule(row.vehicle_id, {
      ...maintenance,
      notes: `From car problem report: ${row.description}`.slice(0, 500)
    }, user, authorizationHeader);
    maintenanceId = job.id;
  }

  const newStatus = status ?? (maintenance ? 'Reviewed' : row.status);
  await db`
    UPDATE vehicle_reports
    SET status = ${newStatus}, admin_note = ${adminNote ?? row.admin_note},
        maintenance_id = ${maintenanceId}, updated_at = ${new Date()}
    WHERE id = ${id}`;
  return toView(await findRow(id));
}

module.exports = { create, list, get, review };
