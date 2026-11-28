const express = require('express');
const users = require('../controllers/users');
const { requireAuth } = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

const router = express.Router();

// Account management is for Fleet Admins only. The role check is here, on the
// server; hiding the Users link for employees is only for convenience.
router.use(requireAuth, requireRole('FleetAdmin'));

router.get('/', users.listUsers);        // list accounts (never password hashes)
router.post('/', users.createUser);      // create an account with a starting password
router.patch('/:id', users.updateUser);  // change role, unlock / disable, or reset password

module.exports = router;
