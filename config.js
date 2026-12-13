const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Assuming config.js is in the root, relative to index.js
const ROOT_DIR = path.resolve(__dirname);
const VENV_PYTHON = path.join(ROOT_DIR, 'Microservices', 'venv', 'bin', 'python3');

module.exports = {
  // Invoice scanning needs boto3, so prefer the project's own virtual environment
  PYTHON_BIN: process.env.PYTHON_BIN || (fs.existsSync(VENV_PYTHON) ? VENV_PYTHON : 'python3'),
  PYTHON_SCRIPT_PATH_GLOBAL: path.join(ROOT_DIR, 'Microservices', 'inventoryparser.py'),
  PYTHON_SCRIPT_PATH_INVOICE: path.join(ROOT_DIR, 'Microservices', 'invoiceParser.py'),
  // Add other config variables here
};
