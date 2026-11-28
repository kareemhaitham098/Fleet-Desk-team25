// Lambda entry point (lambda.handler): serverless-http turns each API Gateway or
// Lambda Invoke event into a normal Express request. Secrets load once per cold start.

const serverless = require('serverless-http');
const { loadSecrets } = require('./config/secrets');

const BODY_LIMIT = 10 * 1024; // same 10 KB limit as express.json() in server.js

// Express 5's express.json() skips the raw body serverless-http passes, so parse it
// here with the same rules (JSON only, 10 KB max, same 400/413 errors).
function parseJsonBody(req) {
  if (!Buffer.isBuffer(req.body)) return;
  const raw = req.body;
  req.body = undefined;
  if (raw.length === 0 || !/application\/(.+\+)?json/i.test(req.headers['content-type'] || '')) return;

  if (raw.length > BODY_LIMIT) {
    req.lambdaBodyError = Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413 });
    return;
  }
  try {
    const parsed = JSON.parse(raw.toString('utf8'));
    if (parsed === null || typeof parsed !== 'object') throw new Error('not an object');
    req.body = parsed;
  } catch (error) {
    req.lambdaBodyError = Object.assign(new Error('invalid json'), { type: 'entity.parse.failed', status: 400 });
  }
}

let ready = null;

function getHandler() {
  if (!ready) {
    ready = loadSecrets()
      .then(() => serverless(require('./server'), { request: parseJsonBody }))
      .catch((error) => {
        ready = null; // try again on the next request instead of staying broken
        throw error;
      });
  }
  return ready;
}

module.exports.handler = async (event, context) => {
  const handle = await getHandler();
  return handle(event, context);
};
