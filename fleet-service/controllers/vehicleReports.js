const reportService = require('../services/reportService');
const validate = require('../utils/validate');
const { notFound, badRequest } = require('../utils/errors');
const { securityLog } = require('../middleware/logger');
const { MAINTENANCE_TYPES } = require('./vehicles');

const STATUSES = ['Open', 'Reviewed', 'Fixed'];

function idParam(req) {
  if (!validate.isUuid(req.params.id)) throw notFound('Report');
  return req.params.id;
}

// POST /api/vehicle-reports  (any logged-in user)
async function createReport(req, res) {
  const body = req.body;
  if (!validate.isUuid(body.vehicleId)) throw badRequest('vehicleId is required and must be a valid id.');
  const description = validate.text(body, 'description', { min: 5, max: 500 });
  res.status(201).json(await reportService.create({ vehicleId: body.vehicleId, description }, req.user));
}

// GET /api/vehicle-reports  (employee: own only; admin: all)
async function listReports(req, res) {
  const status = req.query.status ? validate.oneOf(req.query, 'status', STATUSES) : undefined;
  res.status(200).json(await reportService.list(req.user, { status }));
}

// GET /api/vehicle-reports/:id  (owner or admin, otherwise 403)
async function getReport(req, res) {
  const report = await reportService.get(idParam(req), req.user, () => {
    securityLog(req, 'idor_blocked', 403, { reportId: req.params.id });
  });
  res.status(200).json(report);
}

// PATCH /api/vehicle-reports/:id  (admin: review, add a note, or turn it into maintenance)
async function reviewReport(req, res) {
  const id = idParam(req);
  const body = validate.pick(req.body, ['status', 'adminNote', 'maintenance']);
  if (Object.keys(body).length === 0) throw badRequest('Send status, adminNote or maintenance.');

  const input = {
    status: validate.oneOf(body, 'status', STATUSES, { required: false }),
    adminNote: validate.text(body, 'adminNote', { max: 500, required: false })
  };
  if (body.maintenance !== undefined) {
    if (typeof body.maintenance !== 'object' || body.maintenance === null) throw badRequest('maintenance must be an object.');
    const { start, end } = validate.dateRange(body.maintenance, 'startDate', 'endDate');
    input.maintenance = { type: validate.oneOf(body.maintenance, 'type', MAINTENANCE_TYPES), start, end };
  }

  const result = await reportService.review(id, input, req.user, req.get('Authorization'));
  securityLog(req, 'report_reviewed', 200, { reportId: id, newStatus: result.status });
  res.status(200).json(result);
}

module.exports = { createReport, listReports, getReport, reviewReport };
