// Loads this service's secrets from AWS Secrets Manager once per cold start (Floci build only).
// The deploy script stores DATABASE_URL, JWT_SECRET (and the ORS key for Booking) in one secret per
// service, e.g. "fleetdesk/booking", and gives the Lambda only its name in SECRET_ID. So the values are
// never plain Lambda environment variables, and each Lambda's IAM role may read only its own secret.

const ALLOWED = ['DATABASE_URL', 'JWT_SECRET', 'ORS_API_KEY', 'ALERT_WEBHOOK_URL'];

async function loadSecrets() {
  const secretId = process.env.SECRET_ID;
  if (!secretId) return [];   // nothing to load (local runs and tests use .env as before)

  const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
  const endpoint = process.env.FLOCI_ENDPOINT;
  const client = new SecretsManagerClient({
    region: process.env.AWS_REGION || 'us-east-1',
    // Inside Floci the Lambda reaches Secrets Manager at FLOCI_ENDPOINT; on real AWS the role's credentials are used.
    ...(endpoint ? { endpoint, credentials: { accessKeyId: 'test', secretAccessKey: 'test' } } : {})
  });
  const result = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  const values = JSON.parse(result.SecretString || '{}');

  const loaded = [];
  for (const name of ALLOWED) {
    // Only known names, and never overwrite a value that is already set.
    if (typeof values[name] === 'string' && values[name] && !process.env[name]) {
      process.env[name] = values[name];
      loaded.push(name);
    }
  }
  // Names only, never values.
  console.log(JSON.stringify({ time: new Date().toISOString(), type: 'secrets_loaded', secretId, names: loaded }));
  return loaded;
}

module.exports = { loadSecrets };
