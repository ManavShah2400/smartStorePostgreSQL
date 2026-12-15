const pool = require('../db');

// Starting set for a c-store, with typical target margins. Owners change them in Scan Invoice > Departments.
const DEFAULT_DEPARTMENTS = [
    ['Beverages', 35], ['Snacks', 38], ['Candy', 40], ['Grocery', 30], ['Dairy', 25],
    ['Beer', 22], ['Wine', 28], ['Tobacco', 12], ['Health & Beauty', 40], ['General Merchandise', 45],
];

const clean = (body) => {
    const name = String(body?.name || '').trim().slice(0, 60);
    const margin = Number(body?.margin_pct);
    const dept = body?.pos_dept_number === undefined || body?.pos_dept_number === null
        ? null : String(body.pos_dept_number).trim().slice(0, 20) || null;
    return { name, margin, dept };
};
const validMargin = (m) => Number.isFinite(m) && m >= 0 && m < 95;

const list = async (req, res) => {
    const { storeId } = req.params;
    try {
        let { rows } = await pool.query(`SELECT * FROM departments WHERE store_id = $1 ORDER BY name`, [storeId]);
        if (!rows.length) {
            await pool.query(
                `INSERT INTO departments (store_id, name, margin_pct)
                 SELECT $1, d->>0, (d->>1)::numeric FROM jsonb_array_elements($2::jsonb) d
                 ON CONFLICT DO NOTHING`,
                [storeId, JSON.stringify(DEFAULT_DEPARTMENTS)]
            );
            ({ rows } = await pool.query(`SELECT * FROM departments WHERE store_id = $1 ORDER BY name`, [storeId]));
        }
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Departments list error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const create = async (req, res) => {
    const { storeId } = req.params;
    const { name, margin, dept } = clean(req.body);
    if (!name || !validMargin(margin)) return res.status(400).json({ message: 'Name and a margin between 0 and 95% are required', success: false });
    try {
        const { rows } = await pool.query(
            `INSERT INTO departments (store_id, name, margin_pct, pos_dept_number) VALUES ($1, $2, $3, $4) RETURNING *`,
            [storeId, name, margin, dept]
        );
        res.json({ success: true, message: 'Department added', data: rows[0] });
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ message: 'That department already exists', success: false });
        console.error('Department create error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const update = async (req, res) => {
    const { storeId, id } = req.params;
    const { name, margin, dept } = clean(req.body);
    if (!name || !validMargin(margin)) return res.status(400).json({ message: 'Name and a margin between 0 and 95% are required', success: false });
    try {
        const { rows } = await pool.query(
            `UPDATE departments SET name = $3, margin_pct = $4, pos_dept_number = $5, updated_at = NOW()
             WHERE id = $1 AND store_id = $2 RETURNING *`,
            [id, storeId, name, margin, dept]
        );
        if (!rows.length) return res.status(404).json({ message: 'Department not found', success: false });
        res.json({ success: true, message: 'Department saved', data: rows[0] });
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ message: 'That department already exists', success: false });
        console.error('Department update error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const remove = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        const { rowCount } = await pool.query(`DELETE FROM departments WHERE id = $1 AND store_id = $2`, [id, storeId]);
        if (!rowCount) return res.status(404).json({ message: 'Department not found', success: false });
        res.json({ success: true, message: 'Department deleted' });
    } catch (err) {
        console.error('Department delete error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

module.exports = { list, create, update, remove, DEFAULT_DEPARTMENTS };
