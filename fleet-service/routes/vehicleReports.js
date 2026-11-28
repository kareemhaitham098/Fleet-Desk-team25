const express = require('express');
const reports = require('../controllers/vehicleReports');
const { requireAuth } = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const { reportLimiter } = require('../middleware/rateLimits');

const router = express.Router();

router.use(requireAuth);

router.post('/', reportLimiter, reports.createReport);              // Employee, FleetAdmin
router.get('/', reports.listReports);                               // Employee (own), FleetAdmin (all)
router.get('/:id', reports.getReport);                              // owner or FleetAdmin, else 403
router.patch('/:id', requireRole('FleetAdmin'), reports.reviewReport);

module.exports = router;
