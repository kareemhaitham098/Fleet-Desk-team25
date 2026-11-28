const maintenanceService = require('../services/maintenanceService');
const validate = require('../utils/validate');
const { notFound, badRequest } = require('../utils/errors');
const { securityLog } = require('../middleware/logger');

const STATUSES = ['Scheduled', 'Completed', 'Cancelled'];

async function listMaintenance(req, res) {
  const status = req.query.status ? validate.oneOf(req.query, 'status', STATUSES) : undefined;
  let vehicleId;
  if (req.query.vehicleId) {
    if (!validate.isUuid(req.query.vehicleId)) throw badRequest('vehicleId is not a valid id.');
    vehicleId = req.query.vehicleId;
  }
  res.status(200).json(await maintenanceService.list({ status, vehicleId }));
}

async function listDue(req, res) {
  res.status(200).json(await maintenanceService.dueForService());
}

// PATCH /api/maintenance/:id  { "action": "complete" | "cancel" | "reschedule", ... }
async function updateMaintenance(req, res) {
  if (!validate.isUuid(req.params.id)) throw notFound('Maintenance record');
  const body = req.body;
  const action = validate.oneOf(body, 'action', ['complete', 'cancel', 'reschedule']);
  const input = { action };

  if (action === 'reschedule') {
    const { start, end } = validate.dateRange(body, 'startDate', 'endDate');
    input.start = start;
    input.end = end;
  }
  if (action === 'complete') {
    input.cost = validate.money(body, 'cost');
    input.mileageAtService = validate.integer(body, 'mileageAtService', { min: 0, max: 2000000, required: false });
    input.notes = validate.text(body, 'notes', { max: 500, required: false });
  }

  const result = await maintenanceService.update(req.params.id, input, req.get('Authorization'));
  securityLog(req, `maintenance_${action}`, 200, { maintenanceId: req.params.id });
  res.status(200).json(result);
}

module.exports = { listMaintenance, listDue, updateMaintenance };
