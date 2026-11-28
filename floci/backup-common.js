// Shared by backup.js and restore.js: what is backed up, and how to reach it on Floci.
const fs = require('fs');
const path = require('path');
const { Client, types } = require('pg');
const { RDSClient, DescribeDBInstancesCommand } = require('@aws-sdk/client-rds');
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient } = require('@aws-sdk/lib-dynamodb');
const { TABLE, EVENTS_TABLE } = require('./bookingsTable');

const aws = {
  endpoint: process.env.FLOCI_URL || 'http://localhost:4566',
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' }
};

// Tables in the order they must be restored (parents before the rows that point to them).
const DATABASES = [
  { id: 'fleetdesk-fleet-db', tables: ['users', 'vehicles', 'maintenance', 'vehicle_reports'] },
  { id: 'fleetdesk-booking-db', tables: ['bookings', 'booking_events'] },   // only with BOOKING_STORE=rds
  { id: 'fleetdesk-trip-db', tables: ['trips', 'fuel_logs'] }
];
const DYNAMO_TABLES = [TABLE, EVENTS_TABLE];

const BACKUP_DIR = path.join(__dirname, 'backups');

// Keep dates and times exactly as Postgres writes them (microseconds and time zone), instead of
// JavaScript Date objects that only keep milliseconds, so a restore gives back identical rows.
for (const oid of [1082, 1114, 1184]) types.setTypeParser(oid, (value) => value);   // date, timestamp, timestamptz

function loadState() {
  const file = path.join(__dirname, '.state.json');
  if (!fs.existsSync(file)) throw new Error('No .state.json: run "npm run deploy" first.');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

const envName = (id, suffix) => `${id.toUpperCase().replace(/-/g, '_')}_${suffix}`;

// Port of an RDS instance on this PC, or null if that database does not exist.
async function portOf(id) {
  if (process.env[envName(id, 'PORT')]) return Number(process.env[envName(id, 'PORT')]);
  try {
    const { DBInstances } = await new RDSClient(aws).send(new DescribeDBInstancesCommand({ DBInstanceIdentifier: id }));
    return DBInstances[0].Endpoint.Port;
  } catch (error) {
    if (/NotFound/.test(error.name || '')) return null;
    throw error;
  }
}

// Connects as the database owner (the master user), never as the limited API users,
// because a restore must be able to empty and refill tables.
async function connect(id, port, state) {
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port,
    user: process.env.DB_MASTER_USER || 'fleetdesk',
    password: state.masterPassword,
    database: process.env[envName(id, 'NAME')] || 'postgres',   // the _NAME override is only for testing
    connectionTimeoutMillis: 5000
  });
  await client.connect();
  return client;
}

const dynamo = () => DynamoDBDocumentClient.from(new DynamoDBClient({
  ...aws,
  ...(process.env.DYNAMODB_ENDPOINT ? { endpoint: process.env.DYNAMODB_ENDPOINT } : {})
}));

module.exports = { DATABASES, DYNAMO_TABLES, BACKUP_DIR, loadState, portOf, connect, dynamo };
