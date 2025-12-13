const express = require('express');
const app = express();
const cors = require('cors');
require('dotenv').config();
const { Pool } = require('pg');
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
// const invoiceTypeRoute = require('./Routes/InvoiceTypeRoutes');
const operatinfCostRoutes = require('./Routes/OperatingRoute');
const salesAndProfileRoutes = require('./Routes/SalesReportRoute');
const DashboardRoutes = require('./Routes/DashboardRoute');
// const CustomerRoutes = require('./Routes/CustomerRoutes');

const PORT = process.env.PORT || 5433;


// const storage = multer.memoryStorage();
// const upload = multer({ storage: storage });

// // Middleware
app.use(cors());
app.use(express.json());

const SERVER_PORT = process.env.SERVER_PORT || 4000;

const pool = new Pool({
  user: process.env.PG_USER,       // pgAdmin username
  host: process.env.PG_HOST,
  database: process.env.PG_DATABASE, // your database name
  password: process.env.PG_PASSWORD,
  port: PORT,
  options: '-c timezone=America/New_York',
});

// Test connection
pool.connect()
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
// API Routes
app.use('/auth', authRoute);
app.use('/store', storeRoute);
app.use('/inventory', inventoryRoute);
app.use('/staff', staffRoute);
app.use('/schedule', schdeuleRoute);
app.use('/task', taskRoute);
app.use('/invoice', invoiceRoute);
// app.use('/invoiceType', invoiceTypeRoute);
app.use('/operatingCost', operatinfCostRoutes);
app.use('/salesAndProfile', salesAndProfileRoutes);
app.use('/dashboard', DashboardRoutes);
// app.use('/customer', CustomerRoutes);

app.listen(SERVER_PORT, () => console.log(`App listening on ${SERVER_PORT}`));
module.exports = { query, pool };