// Price changes waiting to go to the POS. People see and cancel them; the store agent picks them up,
// writes them to the Commander price book and reports back what happened.
const pool = require('../db');

const COLS = `id, upc, description, dept_number, price::float, old_price::float, cost::float, is_new_item, status, error,
    scan_id, created_at, sent_at, applied_at`;

// ---------- People ----------

const list = async (req, res) => {
    const status = ['pending', 'sent', 'applied', 'failed', 'cancelled'].includes(req.query.status) ? req.query.status : null;
    try {
        const { rows } = await pool.query(
            `SELECT ${COLS} FROM pos_price_changes WHERE store_id = $1 AND ($2::text IS NULL OR status = $2)
             ORDER BY created_at DESC, id DESC LIMIT 200`,
            [req.params.storeId, status]);
        const { rows: counts } = await pool.query(
            `SELECT status, COUNT(*)::int AS n FROM pos_price_changes WHERE store_id = $1 GROUP BY status`, [req.params.storeId]);
        res.json({ success: true, data: rows, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) });
    } catch (err) {
        console.error('Price queue list error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const cancel = async (req, res) => {
    try {
        const { rowCount } = await pool.query(
            `UPDATE pos_price_changes SET status = 'cancelled' WHERE id = $1 AND store_id = $2 AND status = 'pending'`,
            [req.params.id, req.params.storeId]);
        if (!rowCount) return res.status(404).json({ message: 'Only waiting price changes can be cancelled', success: false });
        res.json({ success: true, message: 'Price change cancelled' });
    } catch (err) {
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// Failed (or stuck "sent") changes go back in the queue
const retry = async (req, res) => {
    try {
        const { rowCount } = await pool.query(
            `UPDATE pos_price_changes SET status = 'pending', error = NULL, sent_at = NULL
             WHERE id = $1 AND store_id = $2 AND status IN ('failed', 'sent')`,
            [req.params.id, req.params.storeId]);
        if (!rowCount) return res.status(404).json({ message: 'Nothing to retry', success: false });
        res.json({ success: true, message: 'Queued again' });
    } catch (err) {
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// ---------- Store agent ----------

// Hands the agent every waiting change and marks them sent
const agentPull = async (req, res) => {
    try {
        const { rows } = await pool.query(
            `UPDATE pos_price_changes SET status = 'sent', sent_at = NOW()
             WHERE id IN (SELECT id FROM pos_price_changes WHERE store_id = $1 AND status = 'pending' ORDER BY id LIMIT 500)
             RETURNING ${COLS}`,
            [req.agent.store_id]);
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Price queue pull error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// body: { results: [{ id, ok, error }] }. Applied prices also update our copy of the POS price book.
const agentResult = async (req, res) => {
    const results = Array.isArray(req.body?.results) ? req.body.results : [];
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        let applied = 0;
        for (const r of results) {
            const ok = r.ok === true;
            const { rows } = await client.query(
                `UPDATE pos_price_changes SET status = $3::varchar, error = $4, applied_at = CASE WHEN $3::varchar = 'applied' THEN NOW() END
                 WHERE id = $1 AND store_id = $2 AND status = 'sent' RETURNING upc, description, dept_number, price`,
                [r.id, req.agent.store_id, ok ? 'applied' : 'failed', ok ? null : String(r.error || 'POS rejected it').slice(0, 1000)]);
            if (ok && rows.length) {
                const c = rows[0];
                await client.query(
                    `INSERT INTO pos_pricebook (store_id, plu, description, dept_number, price, updated_at)
                     VALUES ($1, $2, $3, $4, $5, NOW())
                     ON CONFLICT (store_id, plu) DO UPDATE SET price = EXCLUDED.price,
                        description = COALESCE(pos_pricebook.description, EXCLUDED.description),
                        dept_number = COALESCE(EXCLUDED.dept_number, pos_pricebook.dept_number), updated_at = NOW()`,
                    [req.agent.store_id, c.upc, c.description, c.dept_number, c.price]);
                applied += 1;
            }
        }
        await client.query('COMMIT');
        res.json({ success: true, applied, failed: results.length - applied });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Price queue result error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    } finally {
        client.release();
    }
};

module.exports = { list, cancel, retry, agentPull, agentResult };
