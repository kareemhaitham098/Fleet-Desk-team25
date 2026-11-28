let sql = null;
function getSql() {
  if (sql) return sql;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL is not set. Add it to trip-service/.env locally or configure it in Vercel.');
  const { neon } = require('@neondatabase/serverless');
  sql = neon(databaseUrl);
  return sql;
}
function db(strings,...values) { return getSql()(strings,...values); }
function setSqlForTests(fakeSql) { sql=fakeSql; }
module.exports={db,setSqlForTests};
