const pool = require('../db');

const COLUMNS = 'id, store_id, name, phone_number, driver_license, created_at, updated_at';

// Checks the fields shared by add and edit. Returns an error message or null.
const validate = ({ name, phone_number, driver_license }) => {
    if (!name?.trim() || !phone_number?.trim()) return "Name and phone number are required";
    if (!/^\d{10}$/.test(phone_number.trim())) return "Phone number must be exactly 10 digits";
    if (driver_license && !/^[A-Za-z0-9]{6,12}$/.test(driver_license.trim()))
        return "License number must be 6-12 letters or digits";
    return null;
};

const clean = (body) => ({
    name: body.name?.trim(),
    phone_number: body.phone_number?.trim(),
    driver_license: body.driver_license?.trim() || null,
});

const isDuplicate = (err) => err.code === '23505';

const getCustomers = async (req, res) => {
    const { storeId } = req.params;
    try {
        const { rows } = await pool.query(
            `SELECT ${COLUMNS} FROM customers WHERE store_id = $1 ORDER BY name`,
            [storeId]
        );
        res.status(200).json({ message: "Customers fetched", success: true, data: rows });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const searchCustomers = async (req, res) => {
    const { storeId } = req.params;
    const query = (req.query.query || '').trim();
    try {
        const { rows } = await pool.query(
            `SELECT ${COLUMNS} FROM customers
             WHERE store_id = $1
               AND ($2 = '' OR name ILIKE $3 OR phone_number ILIKE $3 OR driver_license ILIKE $3)
             ORDER BY name`,
            [storeId, query, `%${query}%`]
        );
        res.status(200).json({ message: "Search results fetched", success: true, data: rows });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const addCustomer = async (req, res) => {
    const { storeId } = req.params;
    const error = validate(req.body);
    if (error) return res.status(400).json({ message: error, success: false });
    const { name, phone_number, driver_license } = clean(req.body);
    try {
        const { rows } = await pool.query(
            `INSERT INTO customers (store_id, name, phone_number, driver_license)
             VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
            [storeId, name, phone_number, driver_license]
        );
        res.status(201).json({ message: "Customer added", success: true, data: rows[0] });
    } catch (err) {
        if (isDuplicate(err)) return res.status(409).json({ message: "A customer with this phone number already exists", success: false });
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const editCustomer = async (req, res) => {
    const { storeId, id } = req.params;
    const error = validate(req.body);
    if (error) return res.status(400).json({ message: error, success: false });
    const { name, phone_number, driver_license } = clean(req.body);
    try {
        const { rows } = await pool.query(
            `UPDATE customers SET name = $1, phone_number = $2, driver_license = $3, updated_at = NOW()
             WHERE id = $4 AND store_id = $5 RETURNING ${COLUMNS}`,
            [name, phone_number, driver_license, id, storeId]
        );
        if (rows.length === 0) return res.status(404).json({ message: "Customer not found", success: false });
        res.status(200).json({ message: "Customer updated", success: true, data: rows[0] });
    } catch (err) {
        if (isDuplicate(err)) return res.status(409).json({ message: "A customer with this phone number already exists", success: false });
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const deleteCustomer = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        const { rowCount } = await pool.query(
            `DELETE FROM customers WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );
        if (rowCount === 0) return res.status(404).json({ message: "Customer not found", success: false });
        res.status(200).json({ message: "Customer deleted", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

module.exports = { getCustomers, searchCustomers, addCustomer, editCustomer, deleteCustomer };
