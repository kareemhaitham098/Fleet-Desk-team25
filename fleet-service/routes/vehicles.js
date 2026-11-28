const express = require('express');
const vehicles = require('../controllers/vehicles');
const { requireAuth } = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

const router = express.Router();
const admin = requireRole('FleetAdmin');

// Every route needs a valid login token.
router.use(requireAuth);

router.get('/', vehicles.listVehicles);                          // Employee (limited fields), FleetAdmin
router.post('/', admin, vehicles.createVehicle);                 // FleetAdmin
router.get('/:id', vehicles.getVehicle);                         // Employee (limited fields), FleetAdmin
router.patch('/:id', admin, vehicles.updateVehicle);             // FleetAdmin: edit or retire
router.get('/:id/availability', vehicles.checkAvailability);     // Booking service
router.patch('/:id/mileage', admin, vehicles.updateMileage);     // Trip, Fuel & Reporting service
router.post('/:id/maintenance', admin, vehicles.scheduleMaintenance);

module.exports = router;
