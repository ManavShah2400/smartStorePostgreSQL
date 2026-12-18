const pool = require('../db');

// Ticket numbers on a pack run 0 .. tickets_per_pack - 1. A count stores the NEXT ticket
// to sell at the start and at the end of the day, so tickets sold = end - start and a
// sold-out pack ends at tickets_per_pack.

const ok = (res, data, message = 'OK', status = 200) => res.status(status).json({ success: true, message, data });
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const serverError = (res, err) => {
    console.log('Lottery error:', err.message);
    fail(res, 500, 'Internal server error');
};
const isDuplicate = (err) => err.code === '23505';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const money = (v) => Math.round(Number(v || 0) * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
const isMoney = (v) => v === null || (Number.isFinite(v) && Math.abs(v) < 1e8);

/* ------------------------------ Games ------------------------------ */

const validateGame = ({ game_number, name, ticket_price, tickets_per_pack }) => {
    if (!String(game_number || '').trim() || !String(name || '').trim()) return 'Game number and name are required';
    if (!(Number(ticket_price) > 0)) return 'Ticket price must be more than 0';
    if (!Number.isInteger(Number(tickets_per_pack)) || Number(tickets_per_pack) <= 0) return 'Tickets per pack must be a whole number above 0';
    return null;
};

const getGames = async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT g.*,
                    COUNT(p.id) FILTER (WHERE p.status = 'active')::int AS active_packs,
                    COUNT(p.id) FILTER (WHERE p.status = 'received')::int AS packs_in_stock
             FROM lottery_games g
             LEFT JOIN lottery_packs p ON p.game_id = g.id
             WHERE g.store_id = $1
             GROUP BY g.id
             ORDER BY g.active DESC, g.ticket_price DESC, g.game_number`,
            [req.params.storeId]
        );
        ok(res, rows, 'Games fetched');
    } catch (err) { serverError(res, err); }
};

const addGame = async (req, res) => {
    const error = validateGame(req.body);
    if (error) return fail(res, 400, error);
    const { game_number, name, ticket_price, tickets_per_pack } = req.body;
    try {
        const { rows } = await pool.query(
            `INSERT INTO lottery_games (store_id, game_number, name, ticket_price, tickets_per_pack)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [req.params.storeId, String(game_number).trim(), String(name).trim(), ticket_price, tickets_per_pack]
        );
        ok(res, rows[0], 'Game added', 201);
    } catch (err) {
        if (isDuplicate(err)) return fail(res, 409, 'This game number is already added');
        serverError(res, err);
    }
};

const editGame = async (req, res) => {
    const error = validateGame(req.body);
    if (error) return fail(res, 400, error);
    const { game_number, name, ticket_price, tickets_per_pack, active = true } = req.body;
    try {
        const { rows } = await pool.query(
            `UPDATE lottery_games SET game_number = $1, name = $2, ticket_price = $3, tickets_per_pack = $4,
                    active = $5, updated_at = NOW()
             WHERE id = $6 AND store_id = $7 RETURNING *`,
            [String(game_number).trim(), String(name).trim(), ticket_price, tickets_per_pack, !!active,
                req.params.id, req.params.storeId]
        );
        if (!rows.length) return fail(res, 404, 'Game not found');
        ok(res, rows[0], 'Game updated');
    } catch (err) {
        if (isDuplicate(err)) return fail(res, 409, 'This game number is already added');
        serverError(res, err);
    }
};

const deleteGame = async (req, res) => {
    try {
        const { rowCount } = await pool.query(
            `DELETE FROM lottery_games WHERE id = $1 AND store_id = $2`, [req.params.id, req.params.storeId]);
        if (!rowCount) return fail(res, 404, 'Game not found');
        ok(res, null, 'Game deleted');
    } catch (err) {
        // Packs still point at it: keep history, mark it inactive instead
        if (err.code === '23503') return fail(res, 409, 'This game has packs. Mark it inactive instead of deleting it.');
        serverError(res, err);
    }
};

/* ------------------------------ Packs ------------------------------ */

const PACK_SELECT = `
    SELECT p.*, g.game_number, g.name AS game_name, g.ticket_price, g.tickets_per_pack,
           COALESCE(c.sold, 0)::int AS tickets_sold,
           COALESCE(c.amount, 0) AS sales_amount,
           c.last_ticket
    FROM lottery_packs p
    JOIN lottery_games g ON g.id = p.game_id
    LEFT JOIN LATERAL (
        SELECT SUM(tickets_sold) AS sold, SUM(amount) AS amount,
               (SELECT end_ticket FROM lottery_counts lc WHERE lc.pack_id = p.id
                ORDER BY business_date DESC, created_at DESC LIMIT 1) AS last_ticket
        FROM lottery_counts WHERE pack_id = p.id
    ) c ON TRUE`;

const getPacks = async (req, res) => {
    const { status } = req.query;
    const params = [req.params.storeId];
    let where = 'p.store_id = $1';
    if (status) {
        params.push(String(status).split(','));
        where += ` AND p.status = ANY($2)`;
    }
    try {
        const { rows } = await pool.query(
            `${PACK_SELECT} WHERE ${where}
             ORDER BY (p.status = 'active') DESC, p.bin_number NULLS LAST, p.received_date DESC, p.id DESC`,
            params
        );
        ok(res, rows, 'Packs fetched');
    } catch (err) { serverError(res, err); }
};

const findPack = async (storeId, id) => {
    const { rows } = await pool.query(`${PACK_SELECT} WHERE p.id = $1 AND p.store_id = $2`, [id, storeId]);
    return rows[0];
};

// Receive a pack from the lottery. activate=true puts it straight into a bin.
const addPack = async (req, res) => {
    const { storeId } = req.params;
    const { game_id, pack_number, received_date, activate, bin_number, start_ticket = 0, notes } = req.body;
    if (!game_id || !String(pack_number || '').trim()) return fail(res, 400, 'Game and pack number are required');
    if (received_date && !DATE_RE.test(received_date)) return fail(res, 400, 'Received date must be YYYY-MM-DD');
    try {
        const game = await pool.query(`SELECT * FROM lottery_games WHERE id = $1 AND store_id = $2`, [game_id, storeId]);
        if (!game.rows.length) return fail(res, 404, 'Game not found');
        const start = Number(start_ticket) || 0;
        if (start < 0 || start >= game.rows[0].tickets_per_pack) return fail(res, 400, 'Start ticket is outside this pack');
        const date = received_date || null;
        const { rows } = await pool.query(
            `INSERT INTO lottery_packs (store_id, game_id, pack_number, received_date, status, bin_number,
                                        start_ticket, activated_date, notes)
             VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), $5::varchar, $6, $7,
                     CASE WHEN $5::varchar = 'active' THEN COALESCE($4::date, CURRENT_DATE) END, $8)
             RETURNING id`,
            [storeId, game_id, String(pack_number).trim(), date, activate ? 'active' : 'received',
                activate ? num(bin_number) : null, start, notes || null]
        );
        ok(res, await findPack(storeId, rows[0].id), activate ? 'Pack activated' : 'Pack received', 201);
    } catch (err) {
        if (isDuplicate(err)) return fail(res, 409, 'This pack is already in the system');
        serverError(res, err);
    }
};

const editPack = async (req, res) => {
    const { storeId, id } = req.params;
    const { pack_number, bin_number, notes } = req.body;
    try {
        const { rowCount } = await pool.query(
            `UPDATE lottery_packs SET pack_number = COALESCE(NULLIF($1, ''), pack_number), bin_number = $2,
                    notes = $3, updated_at = NOW()
             WHERE id = $4 AND store_id = $5`,
            [String(pack_number || '').trim(), num(bin_number), notes || null, id, storeId]
        );
        if (!rowCount) return fail(res, 404, 'Pack not found');
        ok(res, await findPack(storeId, id), 'Pack updated');
    } catch (err) {
        if (isDuplicate(err)) return fail(res, 409, 'This pack number is already used for this game');
        serverError(res, err);
    }
};

const activatePack = async (req, res) => {
    const { storeId, id } = req.params;
    const { bin_number, start_ticket = 0, date } = req.body;
    if (date && !DATE_RE.test(date)) return fail(res, 400, 'Date must be YYYY-MM-DD');
    try {
        const pack = await findPack(storeId, id);
        if (!pack) return fail(res, 404, 'Pack not found');
        if (pack.status !== 'received') return fail(res, 400, 'Only packs in stock can be activated');
        const start = Number(start_ticket) || 0;
        if (start < 0 || start >= pack.tickets_per_pack) return fail(res, 400, 'Start ticket is outside this pack');
        await pool.query(
            `UPDATE lottery_packs SET status = 'active', bin_number = $1, start_ticket = $2,
                    activated_date = COALESCE($3::date, CURRENT_DATE), updated_at = NOW()
             WHERE id = $4 AND store_id = $5`,
            [num(bin_number), start, date || null, id, storeId]
        );
        ok(res, await findPack(storeId, id), 'Pack activated');
    } catch (err) { serverError(res, err); }
};

// Settle (paid to the lottery), return (unsold, sent back) or mark sold out.
const closePack = async (req, res) => {
    const { storeId, id } = req.params;
    const { status, date } = req.body;
    if (!['settled', 'returned', 'sold_out', 'active'].includes(status)) return fail(res, 400, 'Unknown pack status');
    if (date && !DATE_RE.test(date)) return fail(res, 400, 'Date must be YYYY-MM-DD');
    try {
        const pack = await findPack(storeId, id);
        if (!pack) return fail(res, 404, 'Pack not found');
        if (status === 'active' && !['sold_out', 'settled', 'returned'].includes(pack.status))
            return fail(res, 400, 'Pack is not closed');
        await pool.query(
            `UPDATE lottery_packs SET status = $1::varchar,
                    closed_date = CASE WHEN $1::varchar = 'active' THEN NULL ELSE COALESCE($2::date, closed_date, CURRENT_DATE) END,
                    activated_date = COALESCE(activated_date, CASE WHEN $1::varchar <> 'returned' THEN COALESCE($2::date, CURRENT_DATE) END),
                    bin_number = CASE WHEN $1::varchar = 'active' THEN bin_number ELSE NULL END,
                    updated_at = NOW()
             WHERE id = $3 AND store_id = $4`,
            [status, date || null, id, storeId]
        );
        ok(res, await findPack(storeId, id), 'Pack updated');
    } catch (err) { serverError(res, err); }
};

const deletePack = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        const used = await pool.query(`SELECT 1 FROM lottery_counts WHERE pack_id = $1 LIMIT 1`, [id]);
        if (used.rowCount) return fail(res, 409, 'This pack has ticket counts. Return or settle it instead.');
        const { rowCount } = await pool.query(`DELETE FROM lottery_packs WHERE id = $1 AND store_id = $2`, [id, storeId]);
        if (!rowCount) return fail(res, 404, 'Pack not found');
        ok(res, null, 'Pack deleted');
    } catch (err) { serverError(res, err); }
};

/* ------------------------------ Daily counts ------------------------------ */

// The count sheet for a day: every pack that was on sale that day, with the saved count
// or, if not counted yet, the start number carried over from the last count.
const getCounts = async (req, res) => {
    const { storeId } = req.params;
    const date = req.query.date;
    const shift = (req.query.shift || 'Day').trim();
    if (!DATE_RE.test(date || '')) return fail(res, 400, 'Date must be YYYY-MM-DD');
    try {
        const { rows } = await pool.query(
            `SELECT p.id AS pack_id, p.pack_number, p.bin_number, p.status, p.activated_date, p.closed_date,
                    g.id AS game_id, g.game_number, g.name AS game_name, g.ticket_price, g.tickets_per_pack,
                    c.id AS count_id, c.start_ticket AS saved_start, c.end_ticket, c.tickets_sold, c.amount,
                    COALESCE(c.start_ticket, prev.end_ticket, p.start_ticket) AS start_ticket
             FROM lottery_packs p
             JOIN lottery_games g ON g.id = p.game_id
             LEFT JOIN lottery_counts c ON c.pack_id = p.id AND c.business_date = $2 AND c.shift = $3
             LEFT JOIN LATERAL (
                 SELECT end_ticket FROM lottery_counts pc
                 WHERE pc.pack_id = p.id
                   AND (pc.business_date < $2 OR (pc.business_date = $2 AND pc.shift <> $3
                        AND pc.created_at < COALESCE(c.created_at, NOW())))
                 ORDER BY pc.business_date DESC, pc.created_at DESC LIMIT 1
             ) prev ON TRUE
             WHERE p.store_id = $1
               AND p.status <> 'received'
               AND p.activated_date <= $2
               AND (p.closed_date IS NULL OR p.closed_date >= $2 OR c.id IS NOT NULL)
             ORDER BY p.bin_number NULLS LAST, g.ticket_price DESC, p.pack_number`,
            [storeId, date, shift]
        );
        // A pack that sold out on an earlier day has nothing left to count
        const sheet = rows.filter((r) => r.count_id || r.start_ticket < r.tickets_per_pack);
        const { rows: shifts } = await pool.query(
            `SELECT DISTINCT shift FROM lottery_counts WHERE store_id = $1 AND business_date = $2 ORDER BY shift`,
            [storeId, date]
        );
        ok(res, { date, shift, packs: sheet, shifts: shifts.map((s) => s.shift) }, 'Count sheet fetched');
    } catch (err) { serverError(res, err); }
};

// Save the count sheet: [{ pack_id, start_ticket, end_ticket }]. Empty end_ticket = skip.
const saveCounts = async (req, res) => {
    const { storeId } = req.params;
    const { date, counts } = req.body;
    const shift = String(req.body.shift || 'Day').trim() || 'Day';
    if (!DATE_RE.test(date || '')) return fail(res, 400, 'Date must be YYYY-MM-DD');
    if (!Array.isArray(counts)) return fail(res, 400, 'Counts must be a list');

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const saved = [];
        for (const row of counts) {
            const { rows: packRows } = await client.query(
                `SELECT p.*, g.ticket_price, g.tickets_per_pack, g.game_number
                 FROM lottery_packs p JOIN lottery_games g ON g.id = p.game_id
                 WHERE p.id = $1 AND p.store_id = $2`,
                [row.pack_id, storeId]
            );
            const pack = packRows[0];
            if (!pack) throw Object.assign(new Error('Pack not found'), { status: 404 });

            // Clearing the end number removes that day's count
            if (row.end_ticket === null || row.end_ticket === undefined || row.end_ticket === '') {
                await client.query(
                    `DELETE FROM lottery_counts WHERE pack_id = $1 AND business_date = $2 AND shift = $3`,
                    [pack.id, date, shift]);
                continue;
            }
            const start = Number(row.start_ticket);
            const end = Number(row.end_ticket);
            const label = `Game ${pack.game_number} pack ${pack.pack_number}`;
            if (!Number.isInteger(start) || !Number.isInteger(end))
                throw Object.assign(new Error(`${label}: ticket numbers must be whole numbers`), { status: 400 });
            if (start < 0 || end > pack.tickets_per_pack || end < start)
                throw Object.assign(new Error(`${label}: end ticket must be between ${start} and ${pack.tickets_per_pack}`), { status: 400 });

            const sold = end - start;
            const amount = money(sold * Number(pack.ticket_price));
            const { rows: c } = await client.query(
                `INSERT INTO lottery_counts (store_id, pack_id, business_date, shift, start_ticket, end_ticket,
                                             tickets_sold, amount, counted_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                 ON CONFLICT (pack_id, business_date, shift) DO UPDATE SET
                    start_ticket = EXCLUDED.start_ticket, end_ticket = EXCLUDED.end_ticket,
                    tickets_sold = EXCLUDED.tickets_sold, amount = EXCLUDED.amount,
                    counted_by = EXCLUDED.counted_by, updated_at = NOW()
                 RETURNING *`,
                [storeId, pack.id, date, shift, start, end, sold, amount, req.user?.id || null]
            );
            saved.push(c[0]);

            // Last ticket gone: the pack is sold out. Fixing a count reopens it.
            if (end === pack.tickets_per_pack && pack.status === 'active') {
                await client.query(
                    `UPDATE lottery_packs SET status = 'sold_out', closed_date = $1, bin_number = NULL, updated_at = NOW()
                     WHERE id = $2`, [date, pack.id]);
            } else if (end < pack.tickets_per_pack && pack.status === 'sold_out') {
                await client.query(
                    `UPDATE lottery_packs SET status = 'active', closed_date = NULL, updated_at = NOW() WHERE id = $1`,
                    [pack.id]);
            }
        }
        await client.query('COMMIT');
        ok(res, saved, 'Counts saved');
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        if (err.status) return fail(res, err.status, err.message);
        serverError(res, err);
    } finally {
        client.release();
    }
};

/* ------------------------------ Daily report and summaries ------------------------------ */

const DAILY_FIELDS = ['online_sales', 'online_cancels', 'online_cashes', 'instant_cashes', 'commission', 'adjustments'];
const POS_FIELDS = ['pos_instant_sales', 'pos_online_sales', 'pos_payouts'];

// Turns the stored numbers for one day into the figures the owner looks at.
// Over/short = what the register recorded minus what the lottery records say.
const buildDay = (date, report, instant) => {
    const r = report || {};
    const f = (k) => money(r[k]);
    const instantSales = money(instant?.amount);
    const onlineNet = money(f('online_sales') - f('online_cancels'));
    const totalSales = money(instantSales + onlineNet);
    const totalCashes = money(f('online_cashes') + f('instant_cashes'));
    const hasPos = POS_FIELDS.some((k) => r[k] !== null && r[k] !== undefined);
    const pos = (k) => (r[k] === null || r[k] === undefined ? null : money(r[k]));
    const diff = (a, b) => (a === null ? null : money(a - b));
    return {
        business_date: date,
        has_terminal_report: !!report,
        tickets_sold: Number(instant?.tickets || 0),
        instant_sales: instantSales,
        online_sales: f('online_sales'),
        online_cancels: f('online_cancels'),
        online_net_sales: onlineNet,
        online_cashes: f('online_cashes'),
        instant_cashes: f('instant_cashes'),
        total_sales: totalSales,
        total_cashes: totalCashes,
        commission: f('commission'),
        adjustments: f('adjustments'),
        // Cash the lottery side should have put in the drawer
        net_cash: money(totalSales - totalCashes),
        // What the store owes the lottery for the day
        net_due: money(totalSales - totalCashes - f('commission') + f('adjustments')),
        pos_instant_sales: pos('pos_instant_sales'),
        pos_online_sales: pos('pos_online_sales'),
        pos_payouts: pos('pos_payouts'),
        pos_source: r.pos_source || null,
        instant_over_short: diff(pos('pos_instant_sales'), instantSales),
        online_over_short: diff(pos('pos_online_sales'), onlineNet),
        payout_over_short: diff(pos('pos_payouts'), totalCashes),
        over_short: hasPos
            ? money((pos('pos_instant_sales') ?? instantSales) + (pos('pos_online_sales') ?? onlineNet)
                - (pos('pos_payouts') ?? totalCashes) - (totalSales - totalCashes))
            : null,
        notes: r.notes || null,
    };
};

const fetchRange = async (storeId, from, to) => {
    const [reports, instant, games] = await Promise.all([
        pool.query(
            `SELECT *, to_char(business_date, 'YYYY-MM-DD') AS day FROM lottery_daily_reports
             WHERE store_id = $1 AND business_date BETWEEN $2 AND $3`, [storeId, from, to]),
        pool.query(
            `SELECT to_char(business_date, 'YYYY-MM-DD') AS day, SUM(tickets_sold)::int AS tickets, SUM(amount) AS amount
             FROM lottery_counts WHERE store_id = $1 AND business_date BETWEEN $2 AND $3
             GROUP BY business_date`, [storeId, from, to]),
        pool.query(
            `SELECT g.game_number, g.name, g.ticket_price, SUM(c.tickets_sold)::int AS tickets, SUM(c.amount) AS amount
             FROM lottery_counts c JOIN lottery_packs p ON p.id = c.pack_id JOIN lottery_games g ON g.id = p.game_id
             WHERE c.store_id = $1 AND c.business_date BETWEEN $2 AND $3
             GROUP BY g.id ORDER BY SUM(c.amount) DESC`, [storeId, from, to]),
    ]);
    const reportBy = Object.fromEntries(reports.rows.map((r) => [r.day, r]));
    const instantBy = Object.fromEntries(instant.rows.map((r) => [r.day, r]));
    return { reportBy, instantBy, games: games.rows.map((g) => ({ ...g, amount: money(g.amount) })) };
};

const getDaily = async (req, res) => {
    const { storeId, date } = req.params;
    if (!DATE_RE.test(date)) return fail(res, 400, 'Date must be YYYY-MM-DD');
    try {
        const { reportBy, instantBy, games } = await fetchRange(storeId, date, date);
        const day = buildDay(date, reportBy[date], instantBy[date]);
        const packs = await pool.query(
            `SELECT status, COUNT(*)::int AS n FROM lottery_packs
             WHERE store_id = $1 AND (
                (status = 'received' AND received_date = $2) OR
                (activated_date = $2) OR (closed_date = $2))
             GROUP BY status`, [storeId, date]);
        ok(res, { ...day, games, pack_activity: packs.rows }, 'Daily lottery report fetched');
    } catch (err) { serverError(res, err); }
};

const saveDaily = async (req, res) => {
    const { storeId, date } = req.params;
    if (!DATE_RE.test(date)) return fail(res, 400, 'Date must be YYYY-MM-DD');
    const values = {};
    for (const k of DAILY_FIELDS) {
        const v = num(req.body[k]) ?? 0;
        if (!isMoney(v)) return fail(res, 400, `${k.replace(/_/g, ' ')} must be a number`);
        if (k !== 'adjustments' && v < 0) return fail(res, 400, `${k.replace(/_/g, ' ')} cannot be negative`);
        values[k] = v;
    }
    for (const k of POS_FIELDS) {
        const v = num(req.body[k]);
        if (!isMoney(v)) return fail(res, 400, `${k.replace(/_/g, ' ')} must be a number`);
        values[k] = v;
    }
    const notes = req.body.notes ? String(req.body.notes).slice(0, 300) : null;
    const source = req.body.pos_source === 'pos_sync' ? 'pos_sync' : 'manual';
    try {
        await pool.query(
            `INSERT INTO lottery_daily_reports (store_id, business_date, online_sales, online_cancels, online_cashes,
                instant_cashes, commission, adjustments, pos_instant_sales, pos_online_sales, pos_payouts, pos_source, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
             ON CONFLICT (store_id, business_date) DO UPDATE SET
                online_sales = EXCLUDED.online_sales, online_cancels = EXCLUDED.online_cancels,
                online_cashes = EXCLUDED.online_cashes, instant_cashes = EXCLUDED.instant_cashes,
                commission = EXCLUDED.commission, adjustments = EXCLUDED.adjustments,
                pos_instant_sales = EXCLUDED.pos_instant_sales, pos_online_sales = EXCLUDED.pos_online_sales,
                pos_payouts = EXCLUDED.pos_payouts, pos_source = EXCLUDED.pos_source, notes = EXCLUDED.notes,
                updated_at = NOW()`,
            [storeId, date, values.online_sales, values.online_cancels, values.online_cashes, values.instant_cashes,
                values.commission, values.adjustments, values.pos_instant_sales, values.pos_online_sales,
                values.pos_payouts, source, notes]
        );
        req.params.date = date;
        return getDaily(req, res);
    } catch (err) { serverError(res, err); }
};

// Hook for the POS sync: set only the register's lottery totals for a day.
const savePosTotals = async (req, res) => {
    const { storeId, date } = req.params;
    if (!DATE_RE.test(date)) return fail(res, 400, 'Date must be YYYY-MM-DD');
    const v = POS_FIELDS.map((k) => num(req.body[k]));
    if (!v.every(isMoney)) return fail(res, 400, 'POS totals must be numbers');
    try {
        await pool.query(
            `INSERT INTO lottery_daily_reports (store_id, business_date, pos_instant_sales, pos_online_sales, pos_payouts, pos_source)
             VALUES ($1, $2, $3, $4, $5, 'pos_sync')
             ON CONFLICT (store_id, business_date) DO UPDATE SET
                pos_instant_sales = EXCLUDED.pos_instant_sales, pos_online_sales = EXCLUDED.pos_online_sales,
                pos_payouts = EXCLUDED.pos_payouts, pos_source = 'pos_sync', updated_at = NOW()`,
            [storeId, date, ...v]
        );
        ok(res, null, 'POS lottery totals saved');
    } catch (err) { serverError(res, err); }
};

const SUM_KEYS = ['tickets_sold', 'instant_sales', 'online_sales', 'online_cancels', 'online_net_sales', 'online_cashes',
    'instant_cashes', 'total_sales', 'total_cashes', 'commission', 'adjustments', 'net_cash', 'net_due'];

const getMonthly = async (req, res) => {
    const { storeId } = req.params;
    const month = req.query.month;
    if (!MONTH_RE.test(month || '')) return fail(res, 400, 'Month must be YYYY-MM');
    const [y, m] = month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const from = `${month}-01`;
    const to = `${month}-${String(last).padStart(2, '0')}`;
    try {
        const { reportBy, instantBy, games } = await fetchRange(storeId, from, to);
        const days = [];
        for (let d = 1; d <= last; d++) {
            const date = `${month}-${String(d).padStart(2, '0')}`;
            if (!reportBy[date] && !instantBy[date]) continue;
            days.push(buildDay(date, reportBy[date], instantBy[date]));
        }
        const totals = Object.fromEntries(SUM_KEYS.map((k) => [k, money(days.reduce((s, d) => s + Number(d[k] || 0), 0))]));
        const withPos = days.filter((d) => d.over_short !== null);
        totals.over_short = withPos.length ? money(withPos.reduce((s, d) => s + d.over_short, 0)) : null;
        totals.days_reported = days.length;
        totals.days_missing_terminal = days.filter((d) => !d.has_terminal_report).length;

        const packs = await pool.query(
            `SELECT
                COUNT(*) FILTER (WHERE received_date BETWEEN $2 AND $3)::int AS received,
                COUNT(*) FILTER (WHERE activated_date BETWEEN $2 AND $3)::int AS activated,
                COUNT(*) FILTER (WHERE status IN ('sold_out','settled') AND closed_date BETWEEN $2 AND $3)::int AS sold_out_or_settled,
                COUNT(*) FILTER (WHERE status = 'returned' AND closed_date BETWEEN $2 AND $3)::int AS returned
             FROM lottery_packs WHERE store_id = $1`, [storeId, from, to]);
        ok(res, { month, from, to, totals, days, games, packs: packs.rows[0] }, 'Monthly lottery report fetched');
    } catch (err) { serverError(res, err); }
};

module.exports = {
    getGames, addGame, editGame, deleteGame,
    getPacks, addPack, editPack, activatePack, closePack, deletePack,
    getCounts, saveCounts,
    getDaily, saveDaily, savePosTotals, getMonthly,
    buildDay,
};
