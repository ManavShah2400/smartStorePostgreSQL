const pool = require('../db');

const COLUMNS = 'id, store_id, name, created_by, created_at, updated_at';
const isDuplicate = (err) => err.code === '23505';

const getInvoiceTypes = async (req, res) => {
    const { storeId } = req.params;
    try {
        const { rows } = await pool.query(
            `SELECT ${COLUMNS} FROM invoice_types WHERE store_id = $1 ORDER BY name`,
            [storeId]
        );
        res.status(200).json({ message: "Invoice types fetched", success: true, data: rows });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const addInvoiceType = async (req, res) => {
    const { storeId } = req.params;
    const name = req.body?.name?.trim();
    if (!name) return res.status(400).json({ message: "Name is required", success: false });
    try {
        const { rows } = await pool.query(
            `INSERT INTO invoice_types (store_id, name, created_by) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
            [storeId, name, req.user.id]
        );
        res.status(201).json({ message: "Invoice type added", success: true, data: rows[0] });
    } catch (err) {
        if (isDuplicate(err)) return res.status(409).json({ message: "This invoice type already exists", success: false });
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const editInvoiceType = async (req, res) => {
    const { storeId, id } = req.params;
    const name = req.body?.name?.trim();
    if (!name) return res.status(400).json({ message: "Name is required", success: false });
    try {
        const { rows } = await pool.query(
            `UPDATE invoice_types SET name = $1, updated_at = NOW()
             WHERE id = $2 AND store_id = $3 RETURNING ${COLUMNS}`,
            [name, id, storeId]
        );
        if (rows.length === 0) return res.status(404).json({ message: "Invoice type not found", success: false });
        res.status(200).json({ message: "Invoice type updated", success: true, data: rows[0] });
    } catch (err) {
        if (isDuplicate(err)) return res.status(409).json({ message: "This invoice type already exists", success: false });
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

const deleteInvoiceType = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        const { rowCount } = await pool.query(
            `DELETE FROM invoice_types WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );
        if (rowCount === 0) return res.status(404).json({ message: "Invoice type not found", success: false });
        res.status(200).json({ message: "Invoice type deleted", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false });
    }
};

module.exports = { getInvoiceTypes, addInvoiceType, editInvoiceType, deleteInvoiceType };
