const db = require('../lib/db');
const make = require('../lib/app');
let handler;
module.exports = (req, res) => {
  if (!handler) handler = make(db());
  return handler(req, res);
};
