const express = require('express');
const maintenance = require('../controllers/maintenance');
const { requireAuth } = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

const router = express.Router();

// Maintenance is admin-only.
router.use(requireAuth, requireRole('FleetAdmin'));

router.get('/', maintenance.listMaintenance);
router.get('/due', maintenance.listDue);
router.patch('/:id', maintenance.updateMaintenance);

module.exports = router;
