const { neon, neonConfig } = require('@neondatabase/serverless');

// Use the endpoint host in DATABASE_URL directly for HTTP queries. This works with
// both pooled and regional Neon endpoints and avoids the separate api.<region> host.
neonConfig.fetchEndpoint = host => 'https://' + host + '/sql';

let cached;
module.exports = function db() {
  if (!cached) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
    const sql = neon(process.env.DATABASE_URL);
    cached = (text, params = []) => sql.query(text, params);
  }
  return cached;
};
