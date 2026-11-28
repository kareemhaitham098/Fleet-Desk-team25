// FleetDesk Fleet & Maintenance service: server.js -> routes -> controllers -> services.

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const authRoutes = require('./routes/auth');
const vehicleRoutes = require('./routes/vehicles');
const maintenanceRoutes = require('./routes/maintenance');
const reportRoutes = require('./routes/vehicleReports');
const userRoutes = require('./routes/users');
const { requestLogger } = require('./middleware/logger');
const requireJson = require('./middleware/requireJson');
const { apiLimiter } = require('./middleware/rateLimits');
const { notFoundRoute, errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 3001;

// One proxy (API Gateway) sits in front of the app; this makes req.ip the client address.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Security headers for API responses. The API only returns JSON, so nothing may load.
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }
}));

// CORS allow-list from the settings (never "*").
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080')
  .split(',')
  .map((origin) => origin.trim());
app.use(cors({
  origin: allowedOrigins,
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Turnstile-Token']
}));

app.use(requestLogger);
app.use(express.json({ limit: '10kb' }));
// On Lambda the body is parsed in lambda.js; pass on its 400/413 errors the same way.
app.use((req, res, next) => next(req.lambdaBodyError));

// Friendly root route and health check (no database needed).
app.get('/', (req, res) => {
  res.status(200).json({
    name: 'FleetDesk Fleet & Maintenance API',
    endpoints: ['/api/health', '/api/auth/login', '/api/vehicles', '/api/maintenance', '/api/vehicle-reports', '/api/users']
  });
});
app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok', service: 'fleet', environment: process.env.NODE_ENV || 'development' });
});

app.use('/api', apiLimiter, requireJson);
app.use('/api/auth', authRoutes);
app.use('/api/vehicles', vehicleRoutes);
app.use('/api/maintenance', maintenanceRoutes);
app.use('/api/vehicle-reports', reportRoutes);
app.use('/api/users', userRoutes);

app.use(notFoundRoute);
app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Fleet & Maintenance API running on http://localhost:${PORT}`);
  });
}

// Exported for lambda.js and the tests.
module.exports = app;
