const express = require('express');
const controller = require('../controllers/trips');
const { requireAuth } = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

const router = express.Router();
router.use(requireAuth);

router.get('/', controller.list);
router.post('/', controller.create);
router.get('/reports/summary', controller.reportSummary);
router.get('/fuel-logs', controller.listFuel);
router.post('/fuel-logs', controller.createFuel);
router.get('/:id', controller.get);
router.patch('/:id/cancel', controller.cancel);
router.patch('/:id/check-in', requireRole('FleetAdmin'), controller.checkIn);
router.patch('/:id/check-out', requireRole('FleetAdmin'), controller.checkOut);

module.exports = router;
