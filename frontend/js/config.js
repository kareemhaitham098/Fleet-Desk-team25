// Where the three APIs live (public values, not secrets): js/env.js written by the
// Floci deploy first, then localhost for development, then the Vercel backup.
const RUNTIME_CONFIG = window.FLEETDESK_CONFIG || {};
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname);

function apiAddress(name, localUrl, cloudUrl) {
  return RUNTIME_CONFIG[name] || (IS_LOCAL ? localUrl : cloudUrl);
}

// Fleet & Maintenance API (Kareem). Also the shared login for the whole site.
const FLEET_API_URL = apiAddress('FLEET_API_URL', 'http://localhost:3001', 'https://fleetdesk-fleet-api.vercel.app');

// Booking API (Youssef).
const BOOKING_API_URL = apiAddress('BOOKING_API_URL', 'http://localhost:3002', 'https://YOUR-BOOKING-API.vercel.app');

// Trip, Fuel & Reporting API (Ziad).
const TRIPS_API_URL = apiAddress('TRIPS_API_URL', 'http://localhost:3003', 'https://YOUR-TRIPS-API.vercel.app');
