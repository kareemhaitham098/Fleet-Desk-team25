// Floci / AWS Lambda entry point (added to each service only in the Floci build).
// Lambda setting: handler = lambda.handler
//
// 1. serverless-http turns the API Gateway event into an Express request and back (Lab 7).
// 2. On Lambda the body arrives as a ready Buffer, which Express 5's express.json() leaves
//    unparsed, so it is parsed here with the same rules (JSON only, 10 kb, 400 on bad JSON).
// 3. Secrets (DATABASE_URL, JWT_SECRET, ...) are read from Secrets Manager before the app loads (secrets.js).
// 4. lambda-fetch lets "lambda://<function>" addresses work, so Fleet and Booking call each
//    other with a Lambda Invoke inside Floci instead of going out through API Gateway.

require('./lambda-fetch');
const express = require('express');
const serverless = require('serverless-http');
const { loadSecrets } = require('./secrets');

const LIMIT = 10 * 1024;
const outer = express();
outer.disable('x-powered-by');
outer.set('trust proxy', 1);

outer.use((req, res, next) => {
  if (!Buffer.isBuffer(req.body)) return next();
  const raw = req.body;
  req.body = undefined;
  if (raw.length === 0 || !req.is('application/json')) return next();
  if (raw.length > LIMIT) {
    return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' } });
  }
  try {
    req.body = JSON.parse(raw.toString('utf8'));
    req._body = true;   // tells express.json() the body is already parsed
    return next();
  } catch (error) {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'The request body is not valid JSON.' } });
  }
});

let ready = null;

// The first request of a cold start loads the secrets, then the Express app. Later requests reuse both.
function getHandler() {
  if (!ready) {
    ready = loadSecrets()
      .then(() => {
        outer.use(require('./server'));
        return serverless(outer);
      })
      .catch((error) => {
        ready = null;   // try again on the next request instead of staying broken
        console.error(JSON.stringify({ time: new Date().toISOString(), type: 'startup_failed', message: error.message }));
        throw error;
      });
  }
  return ready;
}

module.exports.handler = async (event, context) => {
  const handle = await getHandler();
  return handle(event, context);
};
