// Asks Booking: GET /api/bookings/conflicts?vehicleId=&from=&to= -> { "conflict": true|false }.
// BOOKING_FUNCTION_NAME = Lambda Invoke (Floci/AWS), BOOKING_API_URL = HTTPS.
// Fails closed: if Booking cannot answer, no maintenance is scheduled (503).

const { HttpError } = require('../utils/errors');

const TIMEOUT_MS = Number(process.env.BOOKING_TIMEOUT_MS || 5000);

const unavailable = () => new HttpError(503, 'BOOKING_SERVICE_UNAVAILABLE',
  'Could not check bookings for this car right now. Please try again later.');

function conflictQuery(vehicleId, from, to) {
  const params = new URLSearchParams({ vehicleId, from: from.toISOString(), to: to.toISOString() });
  return params;
}

function readAnswer(status, body) {
  if (status !== 200 || !body || typeof body.conflict !== 'boolean') throw unavailable();
  return body.conflict;
}

// Floci / AWS: build the same request API Gateway would send (HTTP API, payload v2)
// and hand it straight to the Booking Lambda.
async function viaLambda(functionName, params, authorizationHeader) {
  const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
  const client = new LambdaClient({});
  const event = {
    version: '2.0',
    routeKey: '$default',
    rawPath: '/api/bookings/conflicts',
    rawQueryString: params.toString(),
    queryStringParameters: Object.fromEntries(params),
    headers: { authorization: authorizationHeader, accept: 'application/json', host: 'booking.internal' },
    requestContext: { http: { method: 'GET', path: '/api/bookings/conflicts', sourceIp: '127.0.0.1' }, stage: '$default' },
    isBase64Encoded: false
  };

  let result;
  try {
    result = await client.send(
      new InvokeCommand({ FunctionName: functionName, Payload: Buffer.from(JSON.stringify(event)) }),
      { abortSignal: AbortSignal.timeout(TIMEOUT_MS) }
    );
  } catch (error) {
    throw unavailable();
  }
  if (result.FunctionError) throw unavailable();

  try {
    const response = JSON.parse(Buffer.from(result.Payload).toString('utf8'));
    const body = typeof response.body === 'string'
      ? JSON.parse(response.isBase64Encoded ? Buffer.from(response.body, 'base64').toString('utf8') : response.body)
      : response.body;
    return readAnswer(response.statusCode, body);
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw unavailable();
  }
}

// Plain HTTPS call.
async function viaHttp(baseUrl, params, authorizationHeader) {
  const url = new URL('/api/bookings/conflicts', baseUrl);
  url.search = params.toString();

  let response;
  try {
    response = await fetch(url, {
      headers: { Authorization: authorizationHeader, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    throw unavailable();
  }
  const body = await response.json().catch(() => null);
  return readAnswer(response.status, body);
}

async function hasBookingClash(vehicleId, from, to, authorizationHeader) {
  const functionName = process.env.BOOKING_FUNCTION_NAME;
  const baseUrl = process.env.BOOKING_API_URL;
  const params = conflictQuery(vehicleId, from, to);

  if (functionName) return viaLambda(functionName, params, authorizationHeader);
  if (baseUrl) return viaHttp(baseUrl, params, authorizationHeader);

  if (process.env.NODE_ENV === 'production') throw unavailable();
  // Local development before the Booking service exists.
  console.warn('Neither BOOKING_FUNCTION_NAME nor BOOKING_API_URL is set: skipping the booking clash check (development only).');
  return false;
}

module.exports = { hasBookingClash };
