// Proves the least-privilege IAM policies really work on Floci.
//   npm run iam-check
//
// For each Lambda policy it makes a temporary IAM user with exactly that policy attached,
// then uses the user's own keys to try things the policy ALLOWS and things it should BLOCK.
// Nothing destructive is attempted: the "delete" test targets an id that doesn't exist.
// The temporary users and keys are removed at the end. Results go to iam-check-results.md.
//
// Needs Floci with FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true (docker-compose.yml sets it)
// and a finished `npm run deploy`.
const fs = require('fs');
const path = require('path');
const {
  IAMClient, CreateUserCommand, AttachUserPolicyCommand, CreateAccessKeyCommand, DeleteAccessKeyCommand,
  DetachUserPolicyCommand, DeleteUserCommand, ListAccessKeysCommand, ListAttachedUserPoliciesCommand,
  ListRolesCommand, GetPolicyCommand
} = require('@aws-sdk/client-iam');
const {
  DynamoDBClient, DescribeTableCommand, QueryCommand, GetItemCommand, DeleteItemCommand, ListTablesCommand, ScanCommand
} = require('@aws-sdk/client-dynamodb');
const { SNSClient, PublishCommand, ListTopicsCommand } = require('@aws-sdk/client-sns');
const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const ENDPOINT = process.env.FLOCI_URL || 'http://localhost:4566';
const REGION = process.env.AWS_REGION || 'us-east-1';
const ACCOUNT = process.env.FLOCI_ACCOUNT || '000000000000';
// The deploy uses the "test" key, which Floci treats as an admin and never checks.
const admin = {
  endpoint: ENDPOINT,
  region: REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'test',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'test'
  }
};
const iam = new IAMClient(admin);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BOOKINGS = 'FleetDeskBookings';
const EVENTS = 'FleetDeskBookingEvents';
const topicArn = (name) => `arn:aws:sns:${REGION}:${ACCOUNT}:${name}`;
const missingKey = { id: { S: 'iam-check-this-id-does-not-exist' } };
// Reads a secret but never prints or keeps its value: only "allowed" or "blocked" matters here.
const readSecret = (c, name) => c.sm.send(new GetSecretValueCommand({ SecretId: name })).then(() => true);
const secretChecks = (own, other) => [
  { allow: true, what: `Secrets Manager read own secret ${own}`, run: (c) => readSecret(c, own) },
  { allow: false, what: `Secrets Manager read another service's secret ${other}`, run: (c) => readSecret(c, other) }
];

// Each check: what we try, whether the policy should allow it, and the call.
const PROFILES = [
  {
    lambda: 'fleetdesk-booking-api',
    policy: 'fleetdesk-booking-api-access',
    checks: [
      ...secretChecks('fleetdesk/booking', 'fleetdesk/fleet'),
      { allow: true, what: 'DynamoDB DescribeTable on FleetDeskBookings', run: (c) => c.ddb.send(new DescribeTableCommand({ TableName: BOOKINGS })) },
      {
        allow: true,
        what: 'DynamoDB Query on FleetDeskBookings (status index)',
        run: (c) => c.ddb.send(new QueryCommand({
          TableName: BOOKINGS, IndexName: 'status-createdAt-index', Limit: 1,
          KeyConditionExpression: '#s = :s', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':s': { S: 'pending' } }
        }))
      },
      { allow: true, what: 'DynamoDB GetItem on FleetDeskBookingEvents', run: (c) => c.ddb.send(new GetItemCommand({ TableName: EVENTS, Key: missingKey })) },
      {
        allow: true,
        what: 'SNS Publish to fleetdesk-alerts',
        run: (c) => c.sns.send(new PublishCommand({
          TopicArn: topicArn('fleetdesk-alerts'), Subject: 'IAM check',
          Message: JSON.stringify({ type: 'iam.check', note: 'Test message from npm run iam-check. Safe to ignore.' })
        }))
      },
      { allow: true, what: 'Lambda Invoke fleetdesk-fleet-api (dry run)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-fleet-api', InvocationType: 'DryRun' })) },
      { allow: false, what: 'DynamoDB DeleteItem on FleetDeskBookings (no delete right)', run: (c) => c.ddb.send(new DeleteItemCommand({ TableName: BOOKINGS, Key: missingKey })) },
      { allow: false, what: 'DynamoDB ListTables (not needed, not granted)', run: (c) => c.ddb.send(new ListTablesCommand({})) },
      { allow: false, what: 'SNS ListTopics (not granted)', run: (c) => c.sns.send(new ListTopicsCommand({})) },
      { allow: false, what: 'Lambda Invoke fleetdesk-booking-api (may only call Fleet)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-booking-api', InvocationType: 'DryRun' })) },
      { allow: false, what: 'IAM ListRoles (no IAM rights)', run: (c) => c.iam.send(new ListRolesCommand({})) }
    ]
  },
  {
    lambda: 'fleetdesk-fleet-api',
    policy: 'fleetdesk-fleet-api-access',
    checks: [
      ...secretChecks('fleetdesk/fleet', 'fleetdesk/booking'),
      { allow: true, what: 'Lambda Invoke fleetdesk-booking-api (dry run)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-booking-api', InvocationType: 'DryRun' })) },
      { allow: false, what: 'DynamoDB Scan on FleetDeskBookings (Fleet must not read bookings)', run: (c) => c.ddb.send(new ScanCommand({ TableName: BOOKINGS, Limit: 1 })) },
      { allow: false, what: 'DynamoDB DeleteItem on FleetDeskBookings', run: (c) => c.ddb.send(new DeleteItemCommand({ TableName: BOOKINGS, Key: missingKey })) },
      {
        allow: false,
        what: 'SNS Publish to fleetdesk-booking-events (only Booking publishes)',
        run: (c) => c.sns.send(new PublishCommand({ TopicArn: topicArn('fleetdesk-booking-events'), Message: '{"type":"iam.check"}' }))
      },
      { allow: false, what: 'Lambda Invoke fleetdesk-fleet-api (may only call Booking)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-fleet-api', InvocationType: 'DryRun' })) },
      { allow: false, what: 'IAM ListRoles (no IAM rights)', run: (c) => c.iam.send(new ListRolesCommand({})) }
    ]
  },
  {
    lambda: 'fleetdesk-trip-api',
    policy: 'fleetdesk-trip-api-access',
    checks: [
      ...secretChecks('fleetdesk/trip', 'fleetdesk/booking'),
      { allow: true, what: 'Lambda Invoke fleetdesk-fleet-api (dry run)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-fleet-api', InvocationType: 'DryRun' })) },
      { allow: true, what: 'Lambda Invoke fleetdesk-booking-api (dry run)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-booking-api', InvocationType: 'DryRun' })) },
      { allow: false, what: 'Lambda Invoke fleetdesk-trip-api (may not call itself)', run: (c) => c.lambda.send(new InvokeCommand({ FunctionName: 'fleetdesk-trip-api', InvocationType: 'DryRun' })) },
      { allow: false, what: 'DynamoDB Scan on FleetDeskBookings (Trip goes through the Booking API)', run: (c) => c.ddb.send(new ScanCommand({ TableName: BOOKINGS, Limit: 1 })) },
      {
        allow: false,
        what: 'SNS Publish to fleetdesk-booking-events (only Booking publishes)',
        run: (c) => c.sns.send(new PublishCommand({ TopicArn: topicArn('fleetdesk-booking-events'), Message: '{"type":"iam.check"}' }))
      },
      { allow: false, what: 'IAM ListRoles (no IAM rights)', run: (c) => c.iam.send(new ListRolesCommand({})) }
    ]
  }
];

const DENIED = /AccessDenied|AuthorizationError|UnauthorizedOperation|NotAuthorized|Forbidden/i;

function isDenied(error) {
  const status = error.$metadata && error.$metadata.httpStatusCode;
  return DENIED.test(error.name || '') || DENIED.test(error.Code || '') || DENIED.test(error.message || '') || status === 403;
}

async function removeUser(UserName) {
  try {
    const { AccessKeyMetadata = [] } = await iam.send(new ListAccessKeysCommand({ UserName }));
    for (const k of AccessKeyMetadata) await iam.send(new DeleteAccessKeyCommand({ UserName, AccessKeyId: k.AccessKeyId }));
    const { AttachedPolicies = [] } = await iam.send(new ListAttachedUserPoliciesCommand({ UserName }));
    for (const p of AttachedPolicies) await iam.send(new DetachUserPolicyCommand({ UserName, PolicyArn: p.PolicyArn }));
    await iam.send(new DeleteUserCommand({ UserName }));
  } catch (error) {
    if (!/NoSuchEntity/.test(error.name || '')) console.log(`   (cleanup of ${UserName}: ${error.name || error.message})`);
  }
}

async function runProfile(profile) {
  const PolicyArn = `arn:aws:iam::${ACCOUNT}:policy/${profile.policy}`;
  await iam.send(new GetPolicyCommand({ PolicyArn })).catch(() => {
    throw new Error(`Policy ${profile.policy} not found. Run "npm run deploy" first.`);
  });
  const UserName = `fleetdesk-iam-check-${profile.lambda.replace('fleetdesk-', '')}`;
  await removeUser(UserName); // leftovers from an interrupted run
  await iam.send(new CreateUserCommand({ UserName }));
  try {
    await iam.send(new AttachUserPolicyCommand({ UserName, PolicyArn }));
    const { AccessKey } = await iam.send(new CreateAccessKeyCommand({ UserName }));
    const as = {
      endpoint: ENDPOINT,
      region: REGION,
      credentials: { accessKeyId: AccessKey.AccessKeyId, secretAccessKey: AccessKey.SecretAccessKey }
    };
    await sleep(1000);
    const clients = {
      ddb: new DynamoDBClient(as), sns: new SNSClient(as), lambda: new LambdaClient(as), iam: new IAMClient(as), sm: new SecretsManagerClient(as)
    };

    console.log(`\n== ${profile.policy}  (same policy as the ${profile.lambda} role)`);
    const rows = [];
    for (const check of profile.checks) {
      let denied = false;
      let detail = 'ok';
      try {
        await check.run(clients);
      } catch (error) {
        if (isDenied(error)) { denied = true; detail = error.name || 'AccessDenied'; }
        else detail = `passed IAM (then ${error.name || error.message})`;
      }
      const expected = check.allow ? 'allowed' : 'blocked';
      const got = denied ? 'blocked' : 'allowed';
      const pass = expected === got;
      rows.push({ policy: profile.policy, what: check.what, expected, got, pass, detail });
      console.log(`   ${pass ? 'PASS' : 'FAIL'}  ${check.what}\n         expected ${expected}, got ${got}${denied || detail !== 'ok' ? `  (${detail})` : ''}`);
    }
    return rows;
  } finally {
    await removeUser(UserName);
  }
}

function writeReport(rows) {
  const passed = rows.filter((r) => r.pass).length;
  const lines = [
    '# IAM least-privilege check (Floci)',
    '',
    `Run: ${new Date().toISOString()}  -  endpoint ${ENDPOINT}`,
    '',
    'For each Lambda policy a temporary IAM user was given exactly that policy, then tried allowed and forbidden actions with its own keys.',
    '',
    `**Result: ${passed} of ${rows.length} checks passed.**`,
    '',
    '| Policy | Action tried | Expected | Got | Result |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.policy} | ${r.what} | ${r.expected} | ${r.got}${r.detail !== 'ok' ? ` (${r.detail})` : ''} | ${r.pass ? 'PASS' : 'FAIL'} |`),
    ''
  ];
  const file = path.join(__dirname, 'iam-check-results.md');
  fs.writeFileSync(file, lines.join('\n'));
  return file;
}

async function main() {
  console.log(`IAM check against Floci at ${ENDPOINT}`);
  let rows = [];
  for (const profile of PROFILES) rows = rows.concat(await runProfile(profile));

  const passed = rows.filter((r) => r.pass).length;
  const blockedOk = rows.filter((r) => r.expected === 'blocked' && r.pass).length;
  const shouldBlock = rows.filter((r) => r.expected === 'blocked').length;
  const file = writeReport(rows);
  console.log(`\n${passed} of ${rows.length} checks passed. Saved to ${path.basename(file)}`);

  if (blockedOk === 0) {
    console.log('\nNothing was blocked, so Floci is not enforcing IAM right now.');
    console.log('docker-compose.yml turns it on (FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED). Recreate Floci and redeploy:');
    console.log('   docker compose up -d --force-recreate floci');
    console.log('   npm run deploy');
    console.log('   npm run iam-check');
  } else if (blockedOk < shouldBlock) {
    console.log('\nSome forbidden actions got through. See the FAIL lines above.');
  }
  process.exitCode = passed === rows.length ? 0 : 1;
}

main().catch((error) => {
  console.error(`\nIAM check failed: ${error.message}`);
  if (/ECONNREFUSED|AggregateError|fetch failed/i.test(`${error.name} ${error.message}`)) {
    console.error('Floci is not reachable. Start Docker Desktop, then: docker compose up -d   and   npm run deploy');
  }
  process.exitCode = 1;
});
