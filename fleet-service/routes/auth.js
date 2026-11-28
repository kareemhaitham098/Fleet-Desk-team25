const express = require('express');
const authController = require('../controllers/auth');
const { requireAuth } = require('../middleware/auth');
const { loginLimiter, registerLimiter } = require('../middleware/rateLimits');
const verifyTurnstile = require('../middleware/turnstile');

const router = express.Router();

router.post('/login', loginLimiter, verifyTurnstile, authController.login);
router.get('/me', requireAuth, authController.me);
router.get('/signup-settings', authController.signupInfo);
router.post('/register', registerLimiter, verifyTurnstile, authController.register);

module.exports = router;
