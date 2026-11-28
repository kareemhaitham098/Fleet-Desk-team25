// HTTP layer for cars: reads and checks the request, calls the service, sends JSON.

const vehicleService = require('../services/vehicleService');
const maintenanceService = require('../services/maintenanceService');
const validate = require('../utils/validate');
const { notFound, badRequest } = require('../utils/errors');

const TYPES = ['Sedan', 'Hatchback', 'SUV', 'Van', 'Pickup'];
const STATUSES = ['Available', 'InMaintenance', 'Retired'];
const MAINTENANCE_TYPES = ['Service', 'Tyres', 'Repair', 'Inspection'];
const PLATE = /^[A-Za-z0-9؀-ۿ -]{2,15}$/;

function idParam(req) {
  if (!validate.isUuid(req.params.id)) throw notFound('Vehicle');
  return req.params.id;
}

function plate(body, required) {
  const value = validate.text(body, 'plateNumber', { min: 2, max: 15, required });
  if (value !== undefined && !PLATE.test(value)) {
    throw badRequest('plateNumber may only contain letters, numbers, spaces and dashes.');
  }
  return value;
}

async function listVehicles(req, res) {
  const type = req.query.type ? validate.oneOf(req.query, 'type', TYPES) : undefined;
  const status = req.query.status ? validate.oneOf(req.query, 'status', STATUSES) : undefined;
  res.status(200).json(await vehicleService.list({ type, status }, req.user.role));
}

async function getVehicle(req, res) {
  res.status(200).json(await vehicleService.getById(idParam(req), req.user.role));
}

async function createVehicle(req, res) {
  const body = req.body;
  const data = {
    plateNumber: plate(body, true),
    make: validate.text(body, 'make', { max: 40 }),
    model: validate.text(body, 'model', { max: 40 }),
    year: validate.integer(body, 'year', { min: 1990, max: new Date().getFullYear() + 1 }),
    type: validate.oneOf(body, 'type', TYPES),
    seats: validate.integer(body, 'seats', { min: 1, max: 15 }),
    currentMileage: validate.integer(body, 'currentMileage', { min: 0, max: 2000000, required: false }) ?? 0,
    serviceIntervalKm: validate.integer(body, 'serviceIntervalKm', { min: 1000, max: 100000, required: false }) ?? 10000
  };
  res.status(201).json(await vehicleService.create(data));
}

async function updateVehicle(req, res) {
  const id = idParam(req);
  // Only these fields can be changed. Mileage has its own endpoint, and
  // id / timestamps are never accepted from the client.
  const body = validate.pick(req.body, ['plateNumber', 'make', 'model', 'year', 'type', 'seats', 'serviceIntervalKm', 'status']);
  if (Object.keys(body).length === 0) {
    throw badRequest('Send at least one field to change.');
  }
  const changes = {
    plateNumber: plate(body, false),
    make: validate.text(body, 'make', { max: 40, required: false }),
    model: validate.text(body, 'model', { max: 40, required: false }),
    year: validate.integer(body, 'year', { min: 1990, max: new Date().getFullYear() + 1, required: false }),
    type: validate.oneOf(body, 'type', TYPES, { required: false }),
    seats: validate.integer(body, 'seats', { min: 1, max: 15, required: false }),
    serviceIntervalKm: validate.integer(body, 'serviceIntervalKm', { min: 1000, max: 100000, required: false }),
    status: validate.oneOf(body, 'status', STATUSES, { required: false })
  };
  res.status(200).json(await vehicleService.update(id, changes));
}

// GET /api/vehicles/:id/availability?from=...&to=...  (called by the Booking service)
async function checkAvailability(req, res) {
  const id = idParam(req);
  const { start, end } = validate.dateRange({ from: req.query.from, to: req.query.to }, 'from', 'to', { allowPast: true });
  res.status(200).json(await vehicleService.availability(id, start, end));
}

// PATCH /api/vehicles/:id/mileage  (called by the Trip, Fuel & Reporting service)
async function updateMileage(req, res) {
  const id = idParam(req);
  const mileage = validate.integer(req.body, 'mileage', { min: 0, max: 2000000 });
  res.status(200).json(await vehicleService.updateMileage(id, mileage));
}

// POST /api/vehicles/:id/maintenance
async function scheduleMaintenance(req, res) {
  const id = idParam(req);
  const body = req.body;
  const type = validate.oneOf(body, 'type', MAINTENANCE_TYPES);
  const { start, end } = validate.dateRange(body, 'startDate', 'endDate');
  const notes = validate.text(body, 'notes', { max: 500, required: false });
  const job = await maintenanceService.schedule(id, { type, start, end, notes }, req.user, req.get('Authorization'));
  res.status(201).json(job);
}

module.exports = {
  listVehicles, getVehicle, createVehicle, updateVehicle, checkAvailability, updateMileage, scheduleMaintenance,
  MAINTENANCE_TYPES
};
