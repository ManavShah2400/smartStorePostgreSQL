const path = require('path');
require('dotenv').config();
module.exports = {
  migrationDirectory: './migrations',
  direction: 'up',
  host: process.env.PG_HOST,
  port: process.env.PORT,
  database: process.env.PG_DATABASE,
  user: process.env.PG_USER,
  password: process.env.PG_PASSWORD,
};


// Assuming config.js is in the root, relative to index.js
const ROOT_DIR = path.resolve(__dirname);

module.exports = {
  // MONGO_DATABASE_NAME: 'auth-db',
  PYTHON_SCRIPT_PATH_GLOBAL: path.join(ROOT_DIR, 'Microservices', 'inventoryparser.py'),
  PYTHON_SCRIPT_PATH_INVOICE: path.join(ROOT_DIR, 'Microservices', 'invoiceParser.py'),
  // Add other config variables here
};