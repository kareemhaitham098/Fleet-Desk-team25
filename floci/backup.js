// Saves all FleetDesk data on Floci to floci/backups/<date-time>/ (recovery plan, report section 15).
//   npm run backup
//
// - RDS Postgres: every row of every table, per service database (Fleet, Trip, and Booking if it uses RDS)
// - DynamoDB: every item of FleetDeskBookings and FleetDeskBookingEvents
// The configuration needs no backup: deploy.js, the schema files and floci/iam/ recreate it.
//
// The backup holds password hashes (so accounts can be restored), so it is private:
// backups/ is git-ignored and must never be committed or shared.
const fs = require('fs');
const path = require('path');
const { ScanCommand } = require('@aws-sdk/lib-dynamodb');
const { DATABASES, DYNAMO_TABLES, BACKUP_DIR, loadState, portOf, connect, dynamo } = require('./backup-common');

const stamp = () => new Date().toISOString().replace(/:/g, '-').replace('T', '_').slice(0, 19);

async function main() {
  const state = loadState();
  const folder = path.join(BACKUP_DIR, process.argv[2] || stamp());
  fs.mkdirSync(folder, { recursive: true });
  const manifest = { createdAt: new Date().toISOString(), rds: {}, dynamodb: {} };

  for (const database of DATABASES) {
    const port = await portOf(database.id);
    if (!port) {
      console.log(`   ${database.id}: not deployed, skipped`);
      continue;
    }
    const client = await connect(database.id, port, state);
    try {
      manifest.rds[database.id] = {};
      for (const table of database.tables) {
        const { rows } = await client.query(`SELECT * FROM ${table}`);
        fs.writeFileSync(path.join(folder, `rds_${database.id}_${table}.json`), JSON.stringify(rows, null, 1));
        manifest.rds[database.id][table] = rows.length;
        console.log(`   ${database.id}.${table}: ${rows.length} row(s)`);
      }
    } finally {
      await client.end();
    }
  }

  const doc = dynamo();
  for (const TableName of DYNAMO_TABLES) {
    const items = [];
    let ExclusiveStartKey;
    try {
      do {
        const page = await doc.send(new ScanCommand({ TableName, ExclusiveStartKey }));
        items.push(...(page.Items || []));
        ExclusiveStartKey = page.LastEvaluatedKey;
      } while (ExclusiveStartKey);
    } catch (error) {
      if (error.name === 'ResourceNotFoundException') {
        console.log(`   DynamoDB ${TableName}: not deployed, skipped`);
        continue;
      }
      throw error;
    }
    fs.writeFileSync(path.join(folder, `dynamodb_${TableName}.json`), JSON.stringify(items, null, 1));
    manifest.dynamodb[TableName] = items.length;
    console.log(`   DynamoDB ${TableName}: ${items.length} item(s)`);
  }

  fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nBackup saved in floci/backups/${path.basename(folder)}  (private: contains password hashes, never commit it)`);
  console.log('Restore with: npm run restore -- --yes   (latest backup)   or   npm run restore -- <folder name> --yes');
}

main().catch((error) => {
  console.error(`Backup failed: ${error.message}`);
  console.error('Is Floci running, and did "npm run deploy" finish?');
  process.exit(1);
});
