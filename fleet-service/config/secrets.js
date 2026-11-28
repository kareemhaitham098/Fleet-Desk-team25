// Loads secrets from AWS before the first request, so they are never plain Lambda settings.
// SECRETS_SOURCE: ssm (Parameter Store) or secretsmanager (one JSON secret); unset = .env.
// Only the names below are accepted, so a secret can never overwrite other settings.

const ALLOWED = ['DATABASE_URL', 'JWT_SECRET', 'BOOKING_API_URL', 'TURNSTILE_SECRET_KEY'];

function apply(values) {
  const loaded = [];
  for (const name of ALLOWED) {
    if (typeof values[name] === 'string' && values[name] && !process.env[name]) {
      process.env[name] = values[name];
      loaded.push(name);
    }
  }
  return loaded;
}

async function fromSsm(prefix) {
  const { SSMClient, GetParametersByPathCommand } = require('@aws-sdk/client-ssm');
  const client = new SSMClient({});
  const values = {};
  let NextToken;
  do {
    const page = await client.send(new GetParametersByPathCommand({ Path: prefix, WithDecryption: true, NextToken }));
    for (const p of page.Parameters || []) values[p.Name.slice(p.Name.lastIndexOf('/') + 1)] = p.Value;
    NextToken = page.NextToken;
  } while (NextToken);
  return values;
}

async function fromSecretsManager(secretId) {
  const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
  const client = new SecretsManagerClient({});
  const result = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  return JSON.parse(result.SecretString || '{}');
}

async function loadSecrets() {
  const source = (process.env.SECRETS_SOURCE || '').toLowerCase();
  if (!source) return [];

  let values;
  if (source === 'ssm') {
    values = await fromSsm(process.env.SSM_PARAMETER_PREFIX || '/fleetdesk/fleet/');
  } else if (source === 'secretsmanager') {
    if (!process.env.FLEET_SECRET_ID) throw new Error('FLEET_SECRET_ID is not set.');
    values = await fromSecretsManager(process.env.FLEET_SECRET_ID);
  } else {
    throw new Error(`Unknown SECRETS_SOURCE "${source}". Use ssm or secretsmanager.`);
  }

  const loaded = apply(values);
  // Log the names only, never the values.
  console.log(JSON.stringify({ time: new Date().toISOString(), type: 'startup', event: 'secrets_loaded', source, names: loaded }));
  return loaded;
}

module.exports = { loadSecrets, apply, ALLOWED };
