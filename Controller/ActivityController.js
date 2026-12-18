const pool = require('../db');
const moment = require('moment');
const sendEmail = require('../utlis/sendEmail');
const { resolveModules } = require('../utlis/modules');
const { buildDay } = require('./LotteryController');

// Daily activity: one day of the store at a glance (summary cards) plus a timeline
// of what happened, built from the records each module already keeps. Only the
// modules the store has switched on are included.

const money = (v) => Math.round(Number(v || 0) * 100) / 100;
const fmt = (v) => `$${money(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// '14:00' -> '2:00 PM'
const time12 = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

const validTz = (tz) => {
    if (!tz) return 'UTC';
    try {
        Intl.DateTimeFormat('en-US', { timeZone: tz });
        return tz;
    } catch {
        return 'UTC';
    }
};

// Timestamps are saved in the database's own time zone; show them in the user's.
// $2 is always the user's time zone.
const local = (col) => `((${col}) AT TIME ZONE current_setting('TimeZone') AT TIME ZONE $2)`;
const onDay = (col) => `${local(col)}::date = $3::date`;
const hhmm = (col) => `to_char(${local(col)}, 'HH24:MI')`;

const loadDay = async (storeId, date, tz) => {
    const { rows: storeRows } = await pool.query(`SELECT id, business_name, business_type, modules FROM stores WHERE id = $1`, [storeId]);
    if (!storeRows.length) return null;
    const store = storeRows[0];
    const modules = resolveModules(store);
    const on = (m) => modules.includes(m);
    const p = [storeId, tz, date];
    const q = (sql, params = p) => pool.query(sql, params).then(r => r.rows);
    const none = Promise.resolve([]);

    const [
        pos, salesRows, expenses, invoices, scans, lotteryShifts, lotteryReport, lotteryPacks,
        lowStock, stockUpdated, shifts, tasksDone, tasksAdded, tasksOpen, customers, notes
    ] = await Promise.all([
        on('posReports') ? q(`SELECT *, ${hhmm('synced_at')} AS time FROM pos_daily_summary WHERE store_id = $1 AND business_date = $3::date AND $2::text IS NOT NULL`) : none,
        on('sales') ? q(`SELECT id, to_char("from", 'YYYY-MM-DD') AS "from", to_char("to", 'YYYY-MM-DD') AS "to", sale_amount, note,
                ${hhmm('created_at')} AS time, ${onDay('created_at')} AS added_today
            FROM sales WHERE store_id = $1 AND (${onDay('created_at')} OR ("from" = $3::date AND "to" = $3::date))`) : none,
        on('expenses') ? q(`SELECT oc.id, oc.category, oc.description, oc.amount, u.name AS staff_name,
                ${hhmm('oc.created_at')} AS time, ${onDay('oc.created_at')} AS added_today
            FROM "operationalCost" oc LEFT JOIN users u ON u.id = oc.staff_id
            WHERE oc.store_id = $1 AND (oc.date = $3::date OR ${onDay('oc.created_at')})
            ORDER BY oc.created_at`) : none,
        on('purchases') ? q(`SELECT id, invoice_number, company_name, category, total_amount, status, payment_method,
                to_char(invoice_date, 'YYYY-MM-DD') AS invoice_date, ${hhmm('created_at')} AS time, ${onDay('created_at')} AS added_today
            FROM invoices WHERE store_id = $1 AND (invoice_date = $3::date OR ${onDay('created_at')})`) : none,
        on('scanInvoice') ? q(`SELECT s.id, s.vendor, s.invoice_number, s.total_amount, s.status, s.result, u.name AS by_name,
                ${hhmm('s.created_at')} AS time, ${onDay('s.created_at')} AS scanned_today,
                CASE WHEN s.applied_at IS NULL THEN NULL ELSE ${hhmm('s.applied_at')} END AS applied_time,
                (s.applied_at IS NOT NULL AND ${onDay('s.applied_at')}) AS applied_today
            FROM invoice_scans s LEFT JOIN users u ON u.id = s.created_by
            WHERE s.store_id = $1 AND (${onDay('s.created_at')} OR (s.applied_at IS NOT NULL AND ${onDay('s.applied_at')}))`) : none,
        on('lottery') ? q(`SELECT c.shift, COUNT(*)::int AS packs, SUM(c.tickets_sold)::int AS tickets, SUM(c.amount) AS amount,
                string_agg(DISTINCT u.name, ', ') AS counted_by, ${hhmm('MAX(c.updated_at)')} AS time
            FROM lottery_counts c LEFT JOIN users u ON u.id = c.counted_by
            WHERE c.store_id = $1 AND c.business_date = $3::date AND $2::text IS NOT NULL
            GROUP BY c.shift ORDER BY MAX(c.updated_at)`) : none,
        on('lottery') ? q(`SELECT *, ${hhmm('updated_at')} AS time FROM lottery_daily_reports WHERE store_id = $1 AND business_date = $3::date`) : none,
        on('lottery') ? q(`SELECT
                COUNT(*) FILTER (WHERE received_date = $2::date)::int AS received,
                COUNT(*) FILTER (WHERE activated_date = $2::date)::int AS activated,
                COUNT(*) FILTER (WHERE closed_date = $2::date)::int AS closed
            FROM lottery_packs WHERE store_id = $1`, [storeId, date]) : none,
        on('inventory') ? q(`SELECT store_item_name AS name, quantity, threshold FROM store_inventory
            WHERE store_id = $1 AND COALESCE(quantity, 0) <= COALESCE(threshold, 0)
            ORDER BY COALESCE(quantity, 0) ASC, store_item_name LIMIT 50`, [storeId]) : none,
        on('inventory') ? q(`SELECT COUNT(*)::int AS count FROM store_inventory WHERE store_id = $1 AND ${onDay('last_updated')}`) : none,
        on('schedule') ? q(`SELECT s.id, u.name, s.role_in_store, to_char(s.start_time, 'HH24:MI') AS start_time,
                to_char(s.end_time, 'HH24:MI') AS end_time, s.status,
                EXTRACT(EPOCH FROM (CASE WHEN s.end_time > s.start_time THEN s.end_time - s.start_time
                    ELSE s.end_time - s.start_time + interval '24 hours' END)) / 3600 AS hours
            FROM schedules s JOIN users u ON u.id = s.user_id
            WHERE s.store_id = $1 AND s.shift_date = $2::date ORDER BY s.start_time`, [storeId, date]) : none,
        on('tasks') ? q(`SELECT t.id, t.title, t.priority, u.name AS assigned_to, ${hhmm('t.updated_at')} AS time
            FROM tasks t LEFT JOIN users u ON u.id = t."assignedTo"
            WHERE t.store_id = $1 AND t.is_personal = false AND t.status = 'Completed' AND ${onDay('t.updated_at')}`) : none,
        on('tasks') ? q(`SELECT t.id, t.title, t.priority, u.name AS assigned_to, b.name AS assigned_by, ${hhmm('t.created_at')} AS time
            FROM tasks t LEFT JOIN users u ON u.id = t."assignedTo" LEFT JOIN users b ON b.id = t."assignedBy"
            WHERE t.store_id = $1 AND t.is_personal = false AND ${onDay('t.created_at')}`) : none,
        on('tasks') ? q(`SELECT
                COUNT(*) FILTER (WHERE "dueDate" = $2::date)::int AS due_today,
                COUNT(*) FILTER (WHERE "dueDate" < $2::date)::int AS overdue
            FROM tasks WHERE store_id = $1 AND is_personal = false AND status <> 'Completed'`, [storeId, date]) : none,
        on('customers') ? q(`SELECT id, name, ${hhmm('created_at')} AS time FROM customers WHERE store_id = $1 AND ${onDay('created_at')}`) : none,
        q(`SELECT n.id, n.note, n.created_by, u.name AS by_name, ${hhmm('n.created_at')} AS time
            FROM activity_notes n LEFT JOIN users u ON u.id = n.created_by
            WHERE n.store_id = $1 AND n.business_date = $3::date AND $2::text IS NOT NULL ORDER BY n.created_at`),
    ]);

    const summary = {};
    const timeline = [];
    const add = (time, module, title, detail, who) => timeline.push({ time: time || null, module, title, detail: detail || null, who: who || null });

    if (on('posReports')) {
        const d = pos[0];
        summary.pos = d ? {
            status: d.status, net_sales: money(d.net_sales), gross_sales: money(d.gross_sales),
            transactions: d.transactions, fuel_sales: money(d.fuel_sales), merch_sales: money(d.merch_sales),
            avg_ticket: d.transactions ? money(d.net_sales / d.transactions) : 0, synced_time: d.time,
        } : null;
        if (d) add(d.time, 'posReports', `POS ${d.status === 'closed' ? 'day closed' : 'synced'}: ${fmt(d.net_sales)} net sales`, `${d.transactions} transactions`);
    }
    if (on('sales')) {
        const dayRows = salesRows.filter(r => r.from === date && r.to === date);
        summary.sales = { recorded: money(dayRows.reduce((a, r) => a + Number(r.sale_amount), 0)), entries: dayRows.length };
        salesRows.filter(r => r.added_today).forEach(r => add(r.time, 'sales', `Sales recorded: ${fmt(r.sale_amount)}`,
            r.from === r.to ? r.from : `${r.from} to ${r.to}`));
    }
    if (on('expenses')) {
        const dayRows = expenses;
        summary.expenses = { total: money(dayRows.reduce((a, r) => a + Number(r.amount), 0)), count: dayRows.length,
            items: dayRows.map(r => ({ category: r.category, description: r.description, amount: money(r.amount), staff: r.staff_name })) };
        dayRows.filter(r => r.added_today).forEach(r => add(r.time, 'expenses', `Expense: ${r.category} ${fmt(r.amount)}`, r.description || r.staff_name));
    }
    if (on('purchases')) {
        const dated = invoices.filter(r => r.invoice_date === date);
        summary.purchases = { total: money(dated.reduce((a, r) => a + Number(r.total_amount), 0)), count: dated.length,
            unpaid: dated.filter(r => String(r.status).toLowerCase() !== 'paid').length };
        invoices.filter(r => r.added_today).forEach(r => add(r.time, 'purchases', `Invoice from ${r.company_name}: ${fmt(r.total_amount)}`,
            `#${r.invoice_number} · ${r.category} · ${r.status}`));
    }
    if (on('scanInvoice')) {
        summary.scanInvoice = { scanned: scans.filter(s => s.scanned_today).length, applied: scans.filter(s => s.applied_today).length };
        scans.forEach(s => {
            if (s.scanned_today) add(s.time, 'scanInvoice', `Invoice scanned${s.vendor ? ` from ${s.vendor}` : ''}`,
                s.total_amount ? fmt(s.total_amount) : null, s.by_name);
            if (s.applied_today) {
                const r = s.result || {};
                const bits = [r.updated && `${r.updated} items updated`, r.created && `${r.created} new items`, r.queued && `${r.queued} POS price changes`].filter(Boolean);
                add(s.applied_time, 'scanInvoice', `Invoice applied to inventory${s.vendor ? ` (${s.vendor})` : ''}`, bits.join(', ') || null, s.by_name);
            }
        });
    }
    if (on('lottery')) {
        const instant = lotteryShifts.length
            ? { tickets: lotteryShifts.reduce((a, s) => a + s.tickets, 0), amount: lotteryShifts.reduce((a, s) => a + Number(s.amount), 0) }
            : null;
        const day = buildDay(date, lotteryReport[0], instant);
        const packs = lotteryPacks[0] || {};
        summary.lottery = {
            instant_sales: day.instant_sales, online_net_sales: day.online_net_sales, total_sales: day.total_sales,
            cashes: day.total_cashes, net_cash: day.net_cash, over_short: day.over_short,
            has_counts: lotteryShifts.length > 0, has_terminal_report: day.has_terminal_report,
            packs_received: packs.received || 0, packs_activated: packs.activated || 0, packs_closed: packs.closed || 0,
        };
        lotteryShifts.forEach(s => add(s.time, 'lottery', `Lottery count saved (${s.shift} shift): ${fmt(s.amount)}`,
            `${s.tickets} tickets from ${s.packs} packs`, s.counted_by));
        if (lotteryReport[0]) add(lotteryReport[0].time, 'lottery', 'Lottery terminal report entered',
            `Online ${fmt(day.online_net_sales)}, cashes ${fmt(day.total_cashes)}`);
    }
    if (on('inventory')) {
        summary.inventory = { low_stock: lowStock.length, low_stock_items: lowStock.slice(0, 8), updated_today: stockUpdated[0]?.count || 0 };
    }
    if (on('schedule')) {
        summary.schedule = { shifts: shifts.length, hours: money(shifts.reduce((a, s) => a + Number(s.hours), 0)),
            people: shifts.map(s => ({ name: s.name, role: s.role_in_store, start: s.start_time, end: s.end_time })) };
        shifts.forEach(s => add(s.start_time, 'schedule', `${s.name} on shift`, `${time12(s.start_time)} to ${time12(s.end_time)}${s.role_in_store ? ` · ${s.role_in_store}` : ''}`));
    }
    if (on('tasks')) {
        const open = tasksOpen[0] || {};
        summary.tasks = { completed: tasksDone.length, added: tasksAdded.length, due_today: open.due_today || 0, overdue: open.overdue || 0 };
        tasksDone.forEach(t => add(t.time, 'tasks', `Task done: ${t.title}`, null, t.assigned_to));
        tasksAdded.forEach(t => add(t.time, 'tasks', `Task added: ${t.title}`, t.assigned_to ? `For ${t.assigned_to}` : null, t.assigned_by));
    }
    if (on('customers')) {
        summary.customers = { added: customers.length };
        customers.forEach(c => add(c.time, 'customers', `New customer: ${c.name}`));
    }
    summary.notes = notes.length;
    notes.forEach(n => add(n.time, 'notes', n.note, null, n.by_name));

    // Untimed entries first, then by time
    timeline.sort((a, b) => (a.time || '00:00').localeCompare(b.time || '00:00'));

    return {
        store: { id: store.id, name: store.business_name, businessType: store.business_type },
        date, modules, summary, timeline,
        notes: notes.map(n => ({ id: n.id, note: n.note, by: n.by_name, created_by: n.created_by, time: n.time })),
    };
};

const parseDate = (value) => {
    const d = value ? moment(value, 'YYYY-MM-DD', true) : moment();
    return d.isValid() ? d.format('YYYY-MM-DD') : null;
};

const getDay = async (req, res) => {
    try {
        const date = parseDate(req.query.date);
        if (!date) return res.status(400).json({ success: false, message: 'Date must look like 2026-12-18' });
        const data = await loadDay(req.params.storeId, date, validTz(req.query.tz));
        if (!data) return res.status(404).json({ success: false, message: 'Store not found' });
        res.status(200).json({ success: true, data });
    } catch (err) {
        console.log('Error:', err.message);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
};

const addNote = async (req, res) => {
    try {
        const date = parseDate(req.body.date);
        const note = String(req.body.note || '').trim();
        if (!date) return res.status(400).json({ success: false, message: 'Date must look like 2026-12-18' });
        if (!note) return res.status(400).json({ success: false, message: 'Write a note first' });
        if (note.length > 500) return res.status(400).json({ success: false, message: 'Keep notes under 500 characters' });
        const { rows } = await pool.query(
            `INSERT INTO activity_notes (store_id, business_date, note, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
            [req.params.storeId, date, note, req.user.id]);
        res.status(201).json({ success: true, message: 'Note added', data: rows[0] });
    } catch (err) {
        console.log('Error:', err.message);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
};

// Anyone can delete their own note; owners can delete any note in their store
const deleteNote = async (req, res) => {
    try {
        const { rowCount } = await pool.query(
            `DELETE FROM activity_notes WHERE id = $1 AND store_id = $2 AND (created_by = $3 OR $4 = 'Owner')`,
            [req.params.noteId, req.params.storeId, req.user.id, req.storeRole]);
        if (!rowCount) return res.status(404).json({ success: false, message: 'Note not found' });
        res.status(200).json({ success: true, message: 'Note deleted' });
    } catch (err) {
        console.log('Error:', err.message);
        res.status(500).json({ success: false, message: 'Internal server error' });
    }
};

// Plain-text end-of-day summary, as emailed
const summaryText = (d) => {
    const s = d.summary;
    const lines = [`${d.store.name} — end of day ${moment(d.date).format('dddd, MMM D, YYYY')}`, ''];
    if (s.pos) lines.push(`POS: ${fmt(s.pos.net_sales)} net sales, ${s.pos.transactions} transactions (${s.pos.status})`);
    else if (s.pos === null) lines.push('POS: no data for this day');
    if (s.sales && s.sales.entries) lines.push(`Sales recorded: ${fmt(s.sales.recorded)}`);
    if (s.expenses) lines.push(`Expenses: ${fmt(s.expenses.total)} (${s.expenses.count})`);
    if (s.purchases) lines.push(`Purchase invoices: ${fmt(s.purchases.total)} (${s.purchases.count}, ${s.purchases.unpaid} unpaid)`);
    if (s.scanInvoice && (s.scanInvoice.scanned || s.scanInvoice.applied)) lines.push(`Invoices scanned: ${s.scanInvoice.scanned}, applied: ${s.scanInvoice.applied}`);
    if (s.lottery) {
        lines.push(`Lottery: ${fmt(s.lottery.total_sales)} sales, ${fmt(s.lottery.cashes)} cashes` +
            (s.lottery.over_short !== null ? `, over/short ${fmt(s.lottery.over_short)}` : ''));
        if (!s.lottery.has_counts) lines.push('  ! No scratch-off count saved');
    }
    if (s.schedule) lines.push(`Staff: ${s.schedule.shifts} shifts, ${s.schedule.hours} hours`);
    if (s.tasks) lines.push(`Tasks: ${s.tasks.completed} done, ${s.tasks.due_today} still due, ${s.tasks.overdue} overdue`);
    if (s.customers && s.customers.added) lines.push(`New customers: ${s.customers.added}`);
    if (s.inventory) {
        lines.push(`Low stock: ${s.inventory.low_stock} items`);
        s.inventory.low_stock_items.forEach(i => lines.push(`  - ${i.name} (${i.quantity ?? 0} left)`));
    }
    if (d.timeline.length) {
        lines.push('', 'Timeline:');
        d.timeline.forEach(t => lines.push(`${t.time || '     '}  ${t.title}${t.detail ? ` — ${t.detail}` : ''}${t.who ? ` (${t.who})` : ''}`));
    }
    lines.push('', 'Sent from SmartStore.');
    return lines.join('\n');
};

const emailSummary = async (req, res) => {
    try {
        const date = parseDate(req.body.date);
        if (!date) return res.status(400).json({ success: false, message: 'Date must look like 2026-12-18' });
        const data = await loadDay(req.params.storeId, date, validTz(req.body.tz));
        if (!data) return res.status(404).json({ success: false, message: 'Store not found' });
        const { rows } = await pool.query(`SELECT email FROM users WHERE id = $1`, [req.user.id]);
        if (!rows.length) return res.status(404).json({ success: false, message: 'User not found' });
        await sendEmail(rows[0].email, `${data.store.name}: end of day ${date}`, summaryText(data));
        res.status(200).json({ success: true, message: `Summary sent to ${rows[0].email}` });
    } catch (err) {
        console.log('Error:', err.message);
        const message = err.code === 'EMAIL_FAILED' ? 'Email could not be sent. Check the email settings.' : 'Internal server error';
        res.status(500).json({ success: false, message });
    }
};

module.exports = { getDay, addNote, deleteNote, emailSummary, loadDay, summaryText };
