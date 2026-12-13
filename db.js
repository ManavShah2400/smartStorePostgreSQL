// db.js
const { Pool } = require("pg");

const pool = new Pool({
    connectionString: process.env.DATABASE_URL
});

// A dropped idle connection must not take the whole server down
pool.on('error', (err) => console.error('Postgres pool error:', err.message));

module.exports = pool;
