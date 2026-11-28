// Puts a backup from floci/backups/ back (recovery plan, report section 15).
//   npm run restore -- --yes                 the latest backup
//   npm run restore -- 2026-11-27_21-30-00 --yes
//
// Each table is made EXACTLY like the backup: its current rows are replaced. That is why --yes is required.
// Run "npm run deploy" first if Floci was wiped, so the databases, tables and roles exist again.
// Everything for one database happens in one transaction: if any row fails, nothing in it changes.
const fs = require('fs');
const path = require('path');
const { ScanCommand, BatchWriteCommand } = require('@aws-sdk/lib-dynamodb');
const { DATABASES, DYNAMO_TABLES, BACKUP_DIR, loadState, portOf, connect, dynamo } = require('./backup-common');
const { TABLE, EVENTS_TABLE } = require('./bookingsTable');

const args = process.argv.slice(2);
const confirmed = args.includes('--yes');
const chosen = args.find((a) => !a.startsWith('--'));

function pickFolder() {
  if (!fs.existsSync(BACKUP_DIR)) throw new Error('No backups yet. Make one with: npm run backup');
  const all = fs.readdirSync(BACKUP_DIR).filter((name) => fs.existsSync(path.join(BACKUP_DIR, name, 'manifest.json'))).sort();
  if (!all.length) throw new Error('No backups yet. Make one with: npm run backup');
  if (chosen && !all.includes(chosen)) throw new Error(`No backup called "${chosen}". Available: ${all.join(', ')}`);
  return path.join(BACKUP_DIR, chosen || all[all.length - 1]);
}

const read = (folder, file) => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8'));
const quote = (name) => `"${name.replace(/"/g, '""')}"`;

// Values as Postgres expects them: objects (JSON columns) as text, everything else as it was saved.
const toParam = (value) => (value !== null && typeof value === 'object' && !(value instanceof Date) ? JSON.stringify(value) : value);

async function restoreDatabase(folder, database, manifest, state) {
  const saved = manifest.rds[database.id];
  if (!saved) return;
  const port = await portOf(database.id);
  if (!port) {
    console.log(`   ${database.id}: in the backup but not deployed. Run "npm run deploy" first.`);
    return;
  }
  const client = await connect(database.id, port, state);
  try {
    await client.query('BEGIN');
    // Empty all of this database's tables at once (children included), then refill parents first.
    await client.query(`TRUNCATE ${database.tables.map(quote).join(', ')} CASCADE`);
    for (const table of database.tables) {
      const rows = read(folder, `rds_${database.id}_${table}.json`);
      for (const row of rows) {
        const columns = Object.keys(row);
        const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
        await client.query(
          `INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${placeholders})`,
          columns.map((c) => toParam(row[c]))
        );
      }
      console.log(`   ${database.id}.${table}: ${rows.length} row(s) restored`);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw new Error(`${database.id}: ${error.message} (nothing in this database was changed)`);
  } finally {
    await client.end();
  }
}

const KEY = { [TABLE]: 'id', [EVENTS_TABLE]: 'id' };

async function batchWrite(doc, TableName, requests) {
  for (let i = 0; i < requests.length; i += 25) {
    let RequestItems = { [TableName]: requests.slice(i, i + 25) };
    for (let attempt = 0; attempt < 5 && RequestItems && Object.keys(RequestItems).length; attempt += 1) {
      const result = await doc.send(new BatchWriteCommand({ RequestItems }));
      RequestItems = result.UnprocessedItems;
    }
  }
}

async function restoreDynamo(folder, TableName, manifest) {
  if (manifest.dynamodb[TableName] === undefined) return;
  const doc = dynamo();
  const items = read(folder, `dynamodb_${TableName}.json`);
  const keep = new Set(items.map((item) => item[KEY[TableName]]));

  // Remove items that were added after the backup, then write every saved item back.
  const current = [];
  let ExclusiveStartKey;
  try {
    do {
      const page = await doc.send(new ScanCommand({ TableName, ExclusiveStartKey, ProjectionExpression: '#k', ExpressionAttributeNames: { '#k': KEY[TableName] } }));
      current.push(...(page.Items || []));
      ExclusiveStartKey = page.LastEvaluatedKey;
    } while (ExclusiveStartKey);
  } catch (error) {
    if (error.name === 'ResourceNotFoundException') {
      console.log(`   DynamoDB ${TableName}: in the backup but not deployed. Run "npm run deploy" first.`);
      return;
    }
    throw error;
  }
  const extra = current.filter((item) => !keep.has(item[KEY[TableName]]));
  await batchWrite(doc, TableName, extra.map((item) => ({ DeleteRequest: { Key: { [KEY[TableName]]: item[KEY[TableName]] } } })));
  await batchWrite(doc, TableName, items.map((Item) => ({ PutRequest: { Item } })));
  console.log(`   DynamoDB ${TableName}: ${items.length} item(s) restored${extra.length ? `, ${extra.length} newer item(s) removed` : ''}`);
}

async function main() {
  const folder = pickFolder();
  const manifest = read(folder, 'manifest.json');
  console.log(`Backup ${path.basename(folder)} (made ${manifest.createdAt})`);
  for (const [db, tables] of Object.entries(manifest.rds)) console.log(`   ${db}: ${Object.entries(tables).map(([t, n]) => `${t} ${n}`).join(', ')}`);
  for (const [t, n] of Object.entries(manifest.dynamodb)) console.log(`   DynamoDB ${t}: ${n}`);

  if (!confirmed) {
    console.log('\nThis REPLACES the current data with the backup above. To go ahead, run it again with --yes:');
    console.log(`   npm run restore -- ${chosen ? `${chosen} ` : ''}--yes`);
    return;
  }

  const state = loadState();
  console.log('\nRestoring...');
  for (const database of DATABASES) await restoreDatabase(folder, database, manifest, state);
  for (const TableName of DYNAMO_TABLES) await restoreDynamo(folder, TableName, manifest);
  console.log('\nDone. Users log in with the same passwords as at backup time.');
}

main().catch((error) => {
  console.error(`Restore failed: ${error.message}`);
  process.exit(1);
});
