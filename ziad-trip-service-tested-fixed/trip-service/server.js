require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const tripRoutes = require('./routes/trips');
const { requestLogger } = require('./middleware/logger');
const requireJson = require('./middleware/requireJson');
const { apiLimiter } = require('./middleware/rateLimits');
const { notFoundRoute, errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 3003;
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }
}));
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080')
  .split(',').map(origin => origin.trim());
app.use(cors({ origin: allowedOrigins, allowedHeaders: ['Content-Type', 'Authorization'] }));
app.use(requestLogger);
app.use(express.json({ limit: '10kb' }));

app.get('/', (req, res) => res.status(200).json({
  name: 'FleetDesk Trip, Fuel & Reporting API',
  endpoints: ['/api/health', '/api/trips', '/api/trips/:id/check-in', '/api/trips/:id/check-out',
    '/api/trips/fuel-logs', '/api/trips/reports/summary']
}));
app.get('/api/health', (req, res) => res.status(200).json({
  status: 'ok', service: 'trips', environment: process.env.NODE_ENV || 'development'
}));
app.use('/api', apiLimiter, requireJson);
app.use('/api/trips', tripRoutes);
app.use(notFoundRoute);
app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, error => {
    if (error) {
      console.error(error.message);
      process.exit(1);
    }
    console.log(`Trip API running on http://localhost:${PORT}`);
  });
}

module.exports = app;
