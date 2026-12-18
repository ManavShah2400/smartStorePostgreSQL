const crypto = require('crypto');
const pool = require('../db');

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s));
const num = (v) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? 0 : Number(v));
const int = (v) => Math.round(num(v));
const str = (v, max) => (v === null || v === undefined ? null : String(v).slice(0, max));

// ---------- Agent auth (used by the store agent, not by people) ----------

// The agent sends its key in the X-Agent-Key header. Sets req.agent = { id, store_id }.
const agentAuth = async (req, res, next) => {
    const key = req.headers['x-agent-key'];
    if (!key) return res.status(401).json({ message: 'Missing agent key', success: false });
    try {
        const { rows } = await pool.query(
            `SELECT id, store_id FROM pos_agents WHERE key_hash = $1 AND revoked_at IS NULL`,
            [hashKey(key)]
        );
        if (!rows.length) return res.status(401).json({ message: 'Invalid agent key', success: false });
        req.agent = rows[0];
        next();
    } catch (err) {
        console.error('Agent auth error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// ---------- Ingest ----------

const replaceRows = async (client, table, columns, storeId, date, rows) => {
    await client.query(`DELETE FROM ${table} WHERE store_id = $1 AND business_date = $2`, [storeId, date]);
    if (!rows.length) return;
    const defs = columns.map(([name, type]) => `${name} ${type}`).join(', ');
    const names = columns.map(([name]) => name).join(', ');
    await client.query(
        `INSERT INTO ${table} (store_id, business_date, ${names})
         SELECT $1, $2, ${names} FROM jsonb_to_recordset($3::jsonb) AS x(${defs})`,
        [storeId, date, JSON.stringify(rows)]
    );
};

// Normalised payload from the agent (it turns Commander XML into this shape):
// { agent: { mode, version, error }, days: [{ businessDate, status, summary, departments, items, fuel, tenders, hourly }], pricebook: [] }
const ingest = async (req, res) => {
    const { store_id: storeId, id: agentId } = req.agent;
    const { days = [], pricebook = [], agent = {} } = req.body || {};
    if (!Array.isArray(days) || !Array.isArray(pricebook))
        return res.status(400).json({ message: 'days and pricebook must be arrays', success: false });
    const bad = days.find((d) => !isDate(d?.businessDate));
    if (bad) return res.status(400).json({ message: 'Each day needs businessDate as YYYY-MM-DD', success: false });

    const source = agent.mode === 'mock' ? 'mock' : 'live';
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        for (const d of days) {
            const s = d.summary || {};
            const date = d.businessDate;
            await client.query(
                `INSERT INTO pos_daily_summary (store_id, business_date, status, gross_sales, net_sales, tax, refunds, discounts,
                    voids_count, voids_amount, transactions, items_sold, merch_sales, fuel_sales, fuel_gallons, source, synced_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())
                 ON CONFLICT (store_id, business_date) DO UPDATE SET
                    status = EXCLUDED.status, gross_sales = EXCLUDED.gross_sales, net_sales = EXCLUDED.net_sales,
                    tax = EXCLUDED.tax, refunds = EXCLUDED.refunds, discounts = EXCLUDED.discounts,
                    voids_count = EXCLUDED.voids_count, voids_amount = EXCLUDED.voids_amount,
                    transactions = EXCLUDED.transactions, items_sold = EXCLUDED.items_sold,
                    merch_sales = EXCLUDED.merch_sales, fuel_sales = EXCLUDED.fuel_sales,
                    fuel_gallons = EXCLUDED.fuel_gallons, source = EXCLUDED.source, synced_at = NOW()`,
                [storeId, date, d.status === 'closed' ? 'closed' : 'open', num(s.grossSales), num(s.netSales), num(s.tax),
                    num(s.refunds), num(s.discounts), int(s.voidsCount), num(s.voidsAmount), int(s.transactions),
                    int(s.itemsSold), num(s.merchSales), num(s.fuelSales), num(s.fuelGallons), source]
            );
            await replaceRows(client, 'pos_department_sales',
                [['dept_number', 'varchar'], ['dept_name', 'varchar'], ['items', 'integer'], ['amount', 'numeric']],
                storeId, date, (d.departments || []).map((x) => ({
                    dept_number: str(x.number, 20) || '0', dept_name: str(x.name, 100) || `Dept ${x.number}`,
                    items: int(x.items), amount: num(x.amount),
                })));
            await replaceRows(client, 'pos_item_sales',
                [['plu', 'varchar'], ['description', 'varchar'], ['dept_number', 'varchar'], ['quantity', 'numeric'], ['amount', 'numeric']],
                storeId, date, (d.items || []).filter((x) => x.plu).map((x) => ({
                    plu: str(x.plu, 30), description: str(x.description, 150), dept_number: str(x.dept, 20),
                    quantity: num(x.quantity), amount: num(x.amount),
                })));
            await replaceRows(client, 'pos_fuel_sales',
                [['grade', 'varchar'], ['gallons', 'numeric'], ['amount', 'numeric']],
                storeId, date, (d.fuel || []).filter((x) => x.grade).map((x) => ({
                    grade: str(x.grade, 50), gallons: num(x.gallons), amount: num(x.amount),
                })));
            await replaceRows(client, 'pos_tender_sales',
                [['tender', 'varchar'], ['count', 'integer'], ['amount', 'numeric']],
                storeId, date, (d.tenders || []).filter((x) => x.tender).map((x) => ({
                    tender: str(x.tender, 50), count: int(x.count), amount: num(x.amount),
                })));
            await replaceRows(client, 'pos_hourly_sales',
                [['hour', 'smallint'], ['transactions', 'integer'], ['amount', 'numeric']],
                storeId, date, (d.hourly || []).filter((x) => int(x.hour) >= 0 && int(x.hour) <= 23).map((x) => ({
                    hour: int(x.hour), transactions: int(x.transactions), amount: num(x.amount),
                })));
        }
        if (pricebook.length) {
            await client.query(
                `INSERT INTO pos_pricebook (store_id, plu, description, dept_number, price, updated_at)
                 SELECT $1, plu, description, dept_number, price, NOW()
                 FROM jsonb_to_recordset($2::jsonb) AS x(plu varchar, description varchar, dept_number varchar, price numeric)
                 WHERE plu IS NOT NULL
                 ON CONFLICT (store_id, plu) DO UPDATE SET description = EXCLUDED.description,
                    dept_number = EXCLUDED.dept_number, price = EXCLUDED.price, updated_at = NOW()`,
                [storeId, JSON.stringify(pricebook.map((p) => ({
                    plu: str(p.plu, 30), description: str(p.description, 150), dept_number: str(p.dept, 20), price: num(p.price),
                })))]
            );
        }
        await client.query(
            `UPDATE pos_agents SET last_seen_at = NOW(), mode = $2, last_error = $3 WHERE id = $1`,
            [agentId, source, str(agent.error, 1000)]
        );
        await client.query('COMMIT');
        res.json({ success: true, days: days.length, pricebook: pricebook.length });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('POS ingest error:', err.message);
        res.status(500).json({ message: 'Could not save POS data', success: false });
    } finally {
        client.release();
    }
};

// Lets the agent report "I'm alive but the Commander is unreachable" without data
const heartbeat = async (req, res) => {
    try {
        await pool.query(`UPDATE pos_agents SET last_seen_at = NOW(), mode = COALESCE($2, mode), last_error = $3 WHERE id = $1`,
            [req.agent.id, req.body?.mode === 'mock' ? 'mock' : req.body?.mode ? 'live' : null, str(req.body?.error, 1000)]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// ---------- Agents (owner manages keys) ----------

const listAgents = async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, name, vendor, key_hint, mode, last_seen_at, last_error, created_at
             FROM pos_agents WHERE store_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
            [req.params.storeId]);
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error('List agents error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// Returns the key ONCE. Only its hash is kept.
const createAgent = async (req, res) => {
    try {
        const key = `ssa_${crypto.randomBytes(24).toString('hex')}`;
        const name = str(req.body?.name, 100) || 'Store agent';
        const { rows } = await pool.query(
            `INSERT INTO pos_agents (store_id, name, key_hash, key_hint) VALUES ($1, $2, $3, $4)
             RETURNING id, name, vendor, key_hint, created_at`,
            [req.params.storeId, name, hashKey(key), key.slice(-6)]);
        res.status(201).json({ success: true, data: { ...rows[0], key } });
    } catch (err) {
        console.error('Create agent error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const revokeAgent = async (req, res) => {
    try {
        const { rowCount } = await pool.query(
            `UPDATE pos_agents SET revoked_at = NOW() WHERE id = $1 AND store_id = $2 AND revoked_at IS NULL`,
            [req.params.id, req.params.storeId]);
        if (!rowCount) return res.status(404).json({ message: 'Agent not found', success: false });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// ---------- Reports ----------

const SUMMARY_COLS = `business_date::text AS business_date, status, gross_sales::float, net_sales::float, tax::float, refunds::float,
    discounts::float, voids_count, voids_amount::float, transactions, items_sold, merch_sales::float, fuel_sales::float,
    fuel_gallons::float, source, synced_at`;

const dayDetail = async (storeId, date, itemLimit) => {
    const q = (sql) => pool.query(sql, [storeId, date]).then((r) => r.rows);
    const [summary, departments, items, fuel, tenders, hourly] = await Promise.all([
        q(`SELECT ${SUMMARY_COLS} FROM pos_daily_summary WHERE store_id = $1 AND business_date = $2`),
        q(`SELECT dept_number, dept_name, items, amount::float FROM pos_department_sales
           WHERE store_id = $1 AND business_date = $2 ORDER BY amount DESC`),
        q(`SELECT i.plu, COALESCE(i.description, p.description) AS description, i.dept_number, i.quantity::float, i.amount::float
           FROM pos_item_sales i LEFT JOIN pos_pricebook p ON p.store_id = i.store_id AND p.plu = i.plu
           WHERE i.store_id = $1 AND i.business_date = $2 ORDER BY i.amount DESC ${itemLimit ? `LIMIT ${itemLimit}` : ''}`),
        q(`SELECT grade, gallons::float, amount::float FROM pos_fuel_sales
           WHERE store_id = $1 AND business_date = $2 ORDER BY amount DESC`),
        q(`SELECT tender, count, amount::float FROM pos_tender_sales
           WHERE store_id = $1 AND business_date = $2 ORDER BY amount DESC`),
        q(`SELECT hour, transactions, amount::float FROM pos_hourly_sales
           WHERE store_id = $1 AND business_date = $2 ORDER BY hour`),
    ]);
    return { summary: summary[0] || null, departments, items, fuel, tenders, hourly };
};

const agentStatus = async (storeId) => {
    const { rows } = await pool.query(
        `SELECT id, name, mode, last_seen_at, last_error FROM pos_agents
         WHERE store_id = $1 AND revoked_at IS NULL ORDER BY last_seen_at DESC NULLS LAST LIMIT 1`, [storeId]);
    return rows[0] || null;
};

// Today's running numbers (the open business day), with yesterday and same day last week to compare
const live = async (req, res) => {
    const { storeId } = req.params;
    try {
        const { rows } = await pool.query(
            `SELECT business_date::text AS d FROM pos_daily_summary WHERE store_id = $1
             ORDER BY business_date DESC LIMIT 1`, [storeId]);
        const agent = await agentStatus(storeId);
        if (!rows.length) return res.json({ success: true, data: { agent, today: null } });
        const date = rows[0].d;
        const today = await dayDetail(storeId, date, 10);
        // Compare with yesterday and the same weekday last week, both full day and up to the same hour,
        // so an open day is not compared with a whole finished day
        const lastHour = today.hourly.length ? Math.max(...today.hourly.map((h) => h.hour)) : 23;
        const { rows: compare } = await pool.query(
            `SELECT s.business_date::text AS business_date, s.net_sales::float, s.transactions, s.fuel_gallons::float,
                    COALESCE((SELECT SUM(h.amount) FROM pos_hourly_sales h
                              WHERE h.store_id = s.store_id AND h.business_date = s.business_date AND h.hour <= $3), 0)::float AS same_time_sales
             FROM pos_daily_summary s WHERE s.store_id = $1
               AND s.business_date IN ($2::date - 1, $2::date - 7)`, [storeId, date, lastHour]);
        const at = (offset) => {
            const d = new Date(`${date}T00:00:00Z`);
            d.setUTCDate(d.getUTCDate() - offset);
            return compare.find((c) => c.business_date === d.toISOString().slice(0, 10)) || null;
        };
        res.json({ success: true, data: { agent, date, ...today, yesterday: at(1), lastWeek: at(7) } });
    } catch (err) {
        console.error('POS live error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const daily = async (req, res) => {
    const { storeId } = req.params;
    const date = req.query.date;
    if (!isDate(date)) return res.status(400).json({ message: 'date must be YYYY-MM-DD', success: false });
    try {
        const [detail, agent] = await Promise.all([dayDetail(storeId, date, null), agentStatus(storeId)]);
        res.json({ success: true, data: { date, agent, ...detail } });
    } catch (err) {
        console.error('POS daily error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const monthly = async (req, res) => {
    const { storeId } = req.params;
    const month = req.query.month;
    if (!/^\d{4}-\d{2}$/.test(month || '')) return res.status(400).json({ message: 'month must be YYYY-MM', success: false });
    const start = `${month}-01`;
    try {
        const range = [storeId, start];
        const q = (sql) => pool.query(sql, range).then((r) => r.rows);
        const inMonth = `store_id = $1 AND business_date >= $2::date AND business_date < ($2::date + INTERVAL '1 month')`;
        const [totals, prev, days, departments, fuel, tenders, items] = await Promise.all([
            q(`SELECT COUNT(*)::int AS days, COALESCE(SUM(gross_sales),0)::float AS gross_sales, COALESCE(SUM(net_sales),0)::float AS net_sales,
                 COALESCE(SUM(tax),0)::float AS tax, COALESCE(SUM(refunds),0)::float AS refunds, COALESCE(SUM(discounts),0)::float AS discounts,
                 COALESCE(SUM(transactions),0)::int AS transactions, COALESCE(SUM(items_sold),0)::int AS items_sold,
                 COALESCE(SUM(merch_sales),0)::float AS merch_sales, COALESCE(SUM(fuel_sales),0)::float AS fuel_sales,
                 COALESCE(SUM(fuel_gallons),0)::float AS fuel_gallons, COALESCE(SUM(voids_count),0)::int AS voids_count
               FROM pos_daily_summary WHERE ${inMonth}`),
            q(`SELECT COALESCE(SUM(net_sales),0)::float AS net_sales, COALESCE(SUM(transactions),0)::int AS transactions,
                 COALESCE(SUM(fuel_gallons),0)::float AS fuel_gallons, COUNT(*)::int AS days
               FROM pos_daily_summary WHERE store_id = $1
                 AND business_date >= ($2::date - INTERVAL '1 month') AND business_date < $2::date`),
            q(`SELECT ${SUMMARY_COLS} FROM pos_daily_summary WHERE ${inMonth} ORDER BY business_date`),
            q(`SELECT dept_number, MAX(dept_name) AS dept_name, SUM(items)::int AS items, SUM(amount)::float AS amount
               FROM pos_department_sales WHERE ${inMonth} GROUP BY dept_number ORDER BY amount DESC`),
            q(`SELECT grade, SUM(gallons)::float AS gallons, SUM(amount)::float AS amount
               FROM pos_fuel_sales WHERE ${inMonth} GROUP BY grade ORDER BY amount DESC`),
            q(`SELECT tender, SUM(count)::int AS count, SUM(amount)::float AS amount
               FROM pos_tender_sales WHERE ${inMonth} GROUP BY tender ORDER BY amount DESC`),
            q(`SELECT plu, MAX(description) AS description, SUM(quantity)::float AS quantity, SUM(amount)::float AS amount
               FROM pos_item_sales WHERE ${inMonth} GROUP BY plu ORDER BY amount DESC LIMIT 15`),
        ]);
        res.json({ success: true, data: { month, totals: totals[0], previous: prev[0], days, departments, fuel, tenders, items } });
    } catch (err) {
        console.error('POS monthly error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

module.exports = { agentAuth, ingest, heartbeat, listAgents, createAgent, revokeAgent, live, daily, monthly, hashKey };
