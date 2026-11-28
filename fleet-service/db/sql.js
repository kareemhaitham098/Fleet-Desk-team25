// db`... ${value} ...` sends values separately from the SQL text (parameterised
// queries), so user input can never change a query. Driver: pg for RDS (Floci/AWS),
// Neon for *.neon.tech URLs; DB_SSL=true turns on TLS. Tests use an in-memory Postgres.

let sql = null;

function chooseDriver(databaseUrl) {
  if (process.env.DB_DRIVER) return process.env.DB_DRIVER.toLowerCase();
  return /\.neon\.tech/i.test(databaseUrl) ? 'neon' : 'pg';
}

// pg uses $1, $2 placeholders; this turns db`... ${a} ... ${b}` into that form.
function pgTag(pool) {
  return async (strings, ...values) => {
    let text = strings[0];
    values.forEach((_, i) => { text += `$${i + 1}${strings[i + 1]}`; });
    const result = await pool.query(text, values);
    return result.rows;
  };
}

function getSql() {
  if (sql) return sql;

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    // Fail with a clear message; /api/health still works without the database.
    throw new Error('DATABASE_URL is not set (fleet-service/.env locally, Vercel env vars, or the Lambda secret).');
  }

  if (chooseDriver(databaseUrl) === 'neon') {
    const { neon } = require('@neondatabase/serverless');
    sql = neon(databaseUrl);
  } else {
    const { Pool } = require('pg');
    const pool = new Pool({
      connectionString: databaseUrl,
      // Lambda runs one request at a time per instance, so a tiny pool is enough
      // and avoids using up the database's connection limit.
      max: Number(process.env.DB_POOL_MAX || 2),
      idleTimeoutMillis: 10000,
      ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: process.env.DB_SSL_ALLOW_SELF_SIGNED !== 'true' } : undefined
    });
    sql = pgTag(pool);
  }
  return sql;
}

// The tag every service uses: db`SELECT ... WHERE id = ${id}`
function db(strings, ...values) {
  return getSql()(strings, ...values);
}

// Used only by the tests to plug in the in-memory database.
function setSqlForTests(fakeSql) {
  sql = fakeSql;
}

module.exports = { db, setSqlForTests, chooseDriver, pgTag };
