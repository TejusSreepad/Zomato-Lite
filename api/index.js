const { neon } = require('@neondatabase/serverless');
const make = require('../lib/app');
let handler;
module.exports = (req, res) => {
  if (!handler) { const sql = neon(process.env.DATABASE_URL); handler = make((t, p) => sql.query(t, p)); }
  return handler(req, res);
};
