const express = require('express');
const app = express();
const cors = require('cors');
require('dotenv').config();
const pool = require('./db');
// const multer = require('multer');
// const { PYTHON_SCRIPT_PATH_GLOBAL, PYTHON_SCRIPT_PATH_INVOICE } = require('./config');
// Routes
const authRoute = require('./Routes/AuthRoute');
const storeRoute = require('./Routes/StoreRoute');
const inventoryRoute = require('./Routes/InventoryRoute');
const staffRoute = require('./Routes/StaffRoute');
const schdeuleRoute = require('./Routes/ScheduleRoute');
const taskRoute = require('./Routes/TaskRoute');
const invoiceRoute = require('./Routes/InvoiceRoute');
const invoiceTypeRoute = require('./Routes/InvoiceTypeRoute');
const operatinfCostRoutes = require('./Routes/OperatingRoute');
const salesAndProfileRoutes = require('./Routes/SalesReportRoute');
const DashboardRoutes = require('./Routes/DashboardRoute');
const CustomerRoutes = require('./Routes/CustomerRoute');
const PosRoutes = require('./Routes/PosRoute');
const InvoiceScanRoutes = require('./Routes/InvoiceScanRoute');
const LotteryRoutes = require('./Routes/LotteryRoute');
const ActivityRoutes = require('./Routes/ActivityRoute');

// const storage = multer.memoryStorage();
// const upload = multer({ storage: storage });

// // Middleware
// CORS_ORIGIN: comma-separated list of allowed frontend origins (e.g. your Netlify URL).
// Unset = allow any origin (fine for local development).
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
// POS syncs can carry a few thousand item rows
app.use(express.json({ limit: '5mb' }));

// Hosts like Render set PORT; SERVER_PORT is kept for local setups.
const SERVER_PORT = process.env.PORT || process.env.SERVER_PORT || 4000;

// Test connection
pool.query('SELECT 1')
  .then(() => console.log("Connected to PostgreSQL"))
  .catch(err => console.error("Postgres connection error:", err));

const query = async (text, params) => {
  try {
    const res = await pool.query(text, params);
    return res.rows;
  } catch (err) {
    console.error('DB query error:', err);
    throw err;
  }
};
// Health check for the host (and a quick "is the backend up?" test)
app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'database unreachable' });
  }
});

// API Routes
app.use('/auth', authRoute);
app.use('/store', storeRoute);
app.use('/inventory', inventoryRoute);
app.use('/staff', staffRoute);
app.use('/schedule', schdeuleRoute);
app.use('/task', taskRoute);
app.use('/invoice', invoiceRoute);
app.use('/invoiceType', invoiceTypeRoute);
app.use('/operatingCost', operatinfCostRoutes);
app.use('/salesAndProfile', salesAndProfileRoutes);
app.use('/dashboard', DashboardRoutes);
app.use('/customer', CustomerRoutes);
app.use('/pos', PosRoutes);
app.use('/invoice-scan', InvoiceScanRoutes);
app.use('/lottery', LotteryRoutes);
app.use('/activity', ActivityRoutes);

// Unknown API paths and broken request bodies answer in JSON like every other route
app.use((req, res) => res.status(404).json({ message: 'Not found', success: false }));
app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'The request body is not valid JSON', success: false });
    }
    if (err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'The request is too large', success: false });
    }
    console.error('Unhandled error:', err);
    res.status(500).json({ message: 'Internal server error', success: false });
});

app.listen(SERVER_PORT, () => console.log(`App listening on ${SERVER_PORT}`));
module.exports = { query, pool };