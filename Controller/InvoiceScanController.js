// Scan a vendor invoice -> review lines (cost, suggested price, department) -> apply to inventory
// and queue the new prices for the POS. See utlis/invoiceExtract.js for how the file is read.
const pool = require('../db');
const stockStatusSql = require('../utlis/stockStatus');
const { extractInvoice, normalizeUpc } = require('../utlis/invoiceExtract');
const { suggestPrice } = require('../utlis/pricing');
const { runPythonInvoice } = require('./InvoiceController');

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const money = (v) => (num(v) === null ? null : Math.round(num(v) * 100) / 100);

// UPC keys that should count as "the same barcode": leading zeros dropped, and with or without the check digit
// (some invoices and POS price books leave it off).
const upcKeys = (upc) => {
    const d = normalizeUpc(upc);
    if (!d) return [];
    const full = d.replace(/^0+/, '');
    return [full, d.slice(0, -1).replace(/^0+/, '')].filter((k) => k.length >= 5);
};

const loadDepartments = async (storeId) => {
    const { rows } = await pool.query(`SELECT * FROM departments WHERE store_id = $1 ORDER BY name`, [storeId]);
    return rows;
};

// Adds match / current price / suggested department and price to every extracted line
const enrichLines = async (storeId, lines, departments) => {
    const [{ rows: inventory }, { rows: pricebook }] = await Promise.all([
        pool.query(
            `SELECT id, store_item_name, store_item_sku, cost_price, sell_price, quantity, department_id, units_per_case
             FROM store_inventory WHERE store_id = $1`, [storeId]),
        pool.query(`SELECT plu, description, dept_number, price FROM pos_pricebook WHERE store_id = $1`, [storeId]),
    ]);
    const invByUpc = new Map();
    inventory.forEach((i) => upcKeys(i.store_item_sku).forEach((k) => { if (!invByUpc.has(k)) invByUpc.set(k, i); }));
    const pbByUpc = new Map();
    pricebook.forEach((p) => upcKeys(p.plu).forEach((k) => { if (!pbByUpc.has(k)) pbByUpc.set(k, p); }));
    const find = (map, upc) => upcKeys(upc).map((k) => map.get(k)).find(Boolean) || null;

    // Lines without a barcode match: closest name in inventory (needs pg_trgm, already installed)
    const unmatched = lines.map((l, idx) => ({ l, idx })).filter(({ l }) => !find(invByUpc, l.upc) && l.description);
    const byName = new Map();
    if (unmatched.length) {
        const { rows } = await pool.query(
            `SELECT DISTINCT ON (x.idx) x.idx, si.id, similarity(lower(si.store_item_name), lower(x.d)) AS sim
             FROM unnest($2::text[], $3::int[]) AS x(d, idx)
             JOIN store_inventory si ON si.store_id = $1
             WHERE similarity(lower(si.store_item_name), lower(x.d)) >= 0.45
             ORDER BY x.idx, sim DESC`,
            [storeId, unmatched.map((u) => u.l.description), unmatched.map((u) => u.idx)]
        );
        const invById = new Map(inventory.map((i) => [i.id, i]));
        rows.forEach((r) => byName.set(r.idx, { item: invById.get(r.id), sim: Number(r.sim) }));
    }

    const deptById = new Map(departments.map((d) => [d.id, d]));
    const deptByPos = new Map(departments.filter((d) => d.pos_dept_number).map((d) => [String(d.pos_dept_number), d]));
    const deptByName = new Map(departments.map((d) => [d.name.toLowerCase(), d]));

    return lines.map((l, idx) => {
        let item = find(invByUpc, l.upc);
        let matchType = item ? 'upc' : null;
        let confidence = item ? 1 : null;
        if (!item && byName.has(idx)) {
            ({ item } = byName.get(idx));
            matchType = 'name';
            confidence = Math.round(byName.get(idx).sim * 100) / 100;
        }
        const pos = find(pbByUpc, l.upc);
        const dept = (item?.department_id && deptById.get(item.department_id))
            || (pos?.dept_number && deptByPos.get(String(pos.dept_number)))
            || (l.department_guess && deptByName.get(String(l.department_guess).toLowerCase()))
            || null;
        const currentPrice = num(item?.sell_price) ?? num(pos?.price);
        return {
            ...l,
            idx,
            match: item ? {
                inventory_id: item.id, name: item.store_item_name, upc: item.store_item_sku,
                cost_price: num(item.cost_price), sell_price: num(item.sell_price), quantity: item.quantity,
            } : null,
            match_type: matchType,
            confidence,
            pos: pos ? { price: num(pos.price), dept_number: pos.dept_number, description: pos.description } : null,
            current_price: currentPrice,
            old_cost: num(item?.cost_price),
            department_id: dept?.id || null,
            suggested_price: dept ? suggestPrice(l.unit_cost, dept.margin_pct) : null,
        };
    });
};

const scan = async (req, res) => {
    const { storeId } = req.params;
    if (!req.file) return res.status(400).json({ message: 'Choose an invoice file (PDF, photo or CSV)', success: false });
    if (req.file.size > 25 * 1024 * 1024) return res.status(400).json({ message: 'File is over 25 MB', success: false });
    try {
        const departments = await loadDepartments(storeId);
        const invoice = await extractInvoice(req.file, { departments: departments.map((d) => d.name), textract: runPythonInvoice });
        if (!invoice.lines.length) return res.status(422).json({ message: 'No product lines were found on this invoice', success: false });
        const lines = await enrichLines(storeId, invoice.lines, departments);
        const { rows } = await pool.query(
            `INSERT INTO invoice_scans (store_id, vendor, invoice_number, invoice_date, total_amount, file_name, source, lines, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [storeId, invoice.vendor, invoice.invoice_number, invoice.invoice_date, invoice.total,
                String(req.file.originalname || '').slice(0, 255), invoice.source, JSON.stringify(lines), req.user?.id || null]
        );
        res.json({ success: true, data: rows[0], departments });
    } catch (err) {
        if (err.status === 400) return res.status(400).json({ message: err.message, success: false });
        console.error('Invoice scan error:', err);
        const msg = /api[_ ]key|authentication|credential/i.test(err.message)
            ? 'Invoice reading is not set up: add ANTHROPIC_API_KEY to the backend .env (or set INVOICE_PARSER=mock to try it).'
            : err.message;
        res.status(500).json({ message: msg || 'Could not read the invoice', success: false });
    }
};

const list = async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT id, vendor, invoice_number, invoice_date, total_amount, file_name, source, status, result,
                    jsonb_array_length(lines) AS line_count, created_at, applied_at
             FROM invoice_scans WHERE store_id = $1 ORDER BY created_at DESC LIMIT 50`,
            [req.params.storeId]
        );
        res.json({ success: true, data: rows });
    } catch (err) {
        console.error('Invoice scan list error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const get = async (req, res) => {
    try {
        const { rows } = await pool.query(`SELECT * FROM invoice_scans WHERE id = $1 AND store_id = $2`, [req.params.id, req.params.storeId]);
        if (!rows.length) return res.status(404).json({ message: 'Scan not found', success: false });
        const departments = await loadDepartments(req.params.storeId);
        res.json({ success: true, data: rows[0], departments });
    } catch (err) {
        console.error('Invoice scan get error:', err.message);
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

const remove = async (req, res) => {
    try {
        const { rowCount } = await pool.query(
            `DELETE FROM invoice_scans WHERE id = $1 AND store_id = $2 AND status = 'review'`, [req.params.id, req.params.storeId]);
        if (!rowCount) return res.status(404).json({ message: 'Scan not found or already applied', success: false });
        res.json({ success: true, message: 'Scan discarded' });
    } catch (err) {
        res.status(500).json({ message: 'Internal server error', success: false });
    }
};

// body: { lines: [{ include, inventory_id, upc, description, size, units_per_case, case_qty, unit_cost, sell_price,
//                   department_id, send_to_pos }], add_stock, header: { vendor, invoice_number, invoice_date, total },
//         expense: { category, payment_method } | null }
const apply = async (req, res) => {
    const { storeId, id } = req.params;
    const { lines = [], add_stock: addStock = true, header = {}, expense = null } = req.body || {};
    if (!Array.isArray(lines)) return res.status(400).json({ message: 'lines must be a list', success: false });
    const chosen = lines.filter((l) => l && l.include !== false);
    if (!chosen.length) return res.status(400).json({ message: 'Pick at least one line', success: false });
    for (const l of chosen) {
        if (!String(l.description || '').trim()) return res.status(400).json({ message: 'Every line needs a description', success: false });
        if (!(num(l.sell_price) > 0)) return res.status(400).json({ message: `Set a selling price for ${l.description}`, success: false });
        if (l.send_to_pos && !normalizeUpc(l.upc)) return res.status(400).json({ message: `${l.description} needs a UPC to send to the POS`, success: false });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const { rows: scans } = await client.query(
            `SELECT * FROM invoice_scans WHERE id = $1 AND store_id = $2 FOR UPDATE`, [id, storeId]);
        if (!scans.length) { await client.query('ROLLBACK'); return res.status(404).json({ message: 'Scan not found', success: false }); }
        if (scans[0].status === 'applied') {
            await client.query('ROLLBACK');
            return res.status(409).json({ message: 'This invoice was already added', success: false });
        }
        const { rows: depts } = await client.query(`SELECT * FROM departments WHERE store_id = $1`, [storeId]);
        const deptById = new Map(depts.map((d) => [d.id, d]));
        const { rows: pbRows } = await client.query(`SELECT plu, price, dept_number FROM pos_pricebook WHERE store_id = $1`, [storeId]);
        const pbByKey = new Map();
        pbRows.forEach((p) => upcKeys(p.plu).forEach((k) => pbByKey.set(k, p)));

        const result = { updated: 0, added: 0, queued: 0, stock_units: 0 };
        const vendor = header.vendor ? String(header.vendor).slice(0, 100) : scans[0].vendor;

        for (const l of chosen) {
            const upc = normalizeUpc(l.upc);
            const name = String(l.description).trim().slice(0, 150);
            const unitCost = num(l.unit_cost);
            const price = money(l.sell_price);
            const units = num(l.units_per_case) ? Math.round(num(l.units_per_case)) : null;
            const received = addStock ? Math.max(0, Math.round((num(l.case_qty) || 0) * (units || 1))) : 0;
            const dept = deptById.get(Number(l.department_id)) || null;
            const markup = unitCost > 0 ? Math.round(((price - unitCost) / unitCost) * 10000) / 100 : 0;

            let invRow = null;
            if (l.inventory_id) {
                const { rows } = await client.query(
                    `SELECT id, item_id, sell_price FROM store_inventory WHERE id = $1 AND store_id = $2`, [l.inventory_id, storeId]);
                invRow = rows[0] || null;
            }
            const oldPrice = num(invRow?.sell_price);

            if (invRow) {
                await client.query(
                    `UPDATE store_inventory SET
                        cost_price = COALESCE($3, cost_price), sell_price = $4, markup = $5,
                        department_id = COALESCE($6, department_id), units_per_case = COALESCE($7, units_per_case),
                        vendor = COALESCE($8, vendor), store_item_sku = COALESCE(NULLIF(store_item_sku, ''), $9),
                        quantity = COALESCE(quantity, 0) + $10,
                        status = ${stockStatusSql('(COALESCE(quantity, 0) + $10)', 'threshold')},
                        last_updated = NOW()
                     WHERE id = $1 AND store_id = $2`,
                    [invRow.id, storeId, money(unitCost), price, markup, dept?.id || null, units, vendor, upc, received]
                );
                if (dept) await client.query(`UPDATE items SET category = $2 WHERE id = $1 AND category IS NULL`, [invRow.item_id, dept.name]);
                result.updated += 1;
            } else {
                // Shared item record (one per UPC), then this store's inventory row
                let itemId = null;
                if (upc) {
                    const { rows } = await client.query(`SELECT id FROM items WHERE sku = $1 LIMIT 1`, [upc]);
                    itemId = rows[0]?.id || null;
                }
                if (!itemId) {
                    const { rows } = await client.query(
                        `INSERT INTO items (name, sku, package_size, category) VALUES ($1, $2, $3, $4) RETURNING id`,
                        [name, upc, l.size || null, dept?.name || null]);
                    itemId = rows[0].id;
                }
                await client.query(
                    `INSERT INTO store_inventory (store_id, item_id, store_item_name, store_item_sku, cost_price, sell_price,
                        package_size, markup, quantity, threshold, status, department_id, units_per_case, vendor)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::int, 0, ${stockStatusSql('$9::int', '0')}, $10, $11, $12)
                     ON CONFLICT (store_id, item_id) DO UPDATE SET
                        cost_price = EXCLUDED.cost_price, sell_price = EXCLUDED.sell_price, markup = EXCLUDED.markup,
                        department_id = COALESCE(EXCLUDED.department_id, store_inventory.department_id),
                        units_per_case = COALESCE(EXCLUDED.units_per_case, store_inventory.units_per_case),
                        vendor = COALESCE(EXCLUDED.vendor, store_inventory.vendor),
                        quantity = COALESCE(store_inventory.quantity, 0) + EXCLUDED.quantity,
                        last_updated = NOW()`,
                    [storeId, itemId, name, upc, money(unitCost), price, l.size || null, markup, received, dept?.id || null, units, vendor]
                );
                result.added += 1;
            }
            result.stock_units += received;

            const pb = upc ? upcKeys(upc).map((k) => pbByKey.get(k)).find(Boolean) : null;
            if (l.send_to_pos && upc && pb && Number(pb.price) === price) {
                result.unchanged_on_pos = (result.unchanged_on_pos || 0) + 1; // POS already has this price
            } else if (l.send_to_pos && upc) {
                // Items already on the POS keep the UPC exactly as the POS stores it (e.g. without check digit)
                const posUpc = pb?.plu || upc;
                // A newer price for the same item replaces one that has not gone out yet
                await client.query(
                    `UPDATE pos_price_changes SET status = 'cancelled' WHERE store_id = $1 AND upc = $2 AND status = 'pending'`,
                    [storeId, posUpc]);
                await client.query(
                    `INSERT INTO pos_price_changes (store_id, upc, description, dept_number, price, old_price, cost, is_new_item, scan_id, created_by)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                    [storeId, posUpc, name.slice(0, 150), dept?.pos_dept_number || pb?.dept_number || null, price,
                        num(pb?.price) ?? oldPrice, unitCost, !pb, id, req.user?.id || null]);
                result.queued += 1;
            }
        }

        let invoiceId = null;
        const total = num(header.total) ?? num(scans[0].total_amount);
        if (expense && expense.category && expense.payment_method) {
            const number = header.invoice_number || scans[0].invoice_number;
            const date = header.invoice_date || scans[0].invoice_date || new Date();
            if (!number || !vendor || !(total > 0)) {
                throw Object.assign(new Error('To save as an expense, fill in vendor, invoice number and total'), { status: 400 });
            }
            const { rows } = await client.query(
                `INSERT INTO invoices (store_id, invoice_number, category, invoice_date, company_name, note, payment_method, total_amount, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
                [storeId, String(number).slice(0, 50), String(expense.category).slice(0, 100), date, vendor,
                    'Added from Scan Invoice', String(expense.payment_method).slice(0, 100), total,
                    expense.payment_method === 'Cash' ? 'Paid' : 'Pending']);
            invoiceId = rows[0].id;
        }

        await client.query(
            `UPDATE invoice_scans SET status = 'applied', applied_at = NOW(), result = $3, invoice_id = $4,
                vendor = COALESCE($5, vendor), invoice_number = COALESCE($6, invoice_number),
                invoice_date = COALESCE($7, invoice_date), total_amount = COALESCE($8, total_amount), lines = $9
             WHERE id = $1 AND store_id = $2`,
            [id, storeId, JSON.stringify(result), invoiceId, vendor, header.invoice_number || null,
                header.invoice_date || null, total, JSON.stringify(lines)]);
        await client.query('COMMIT');
        res.json({ success: true, message: 'Invoice added to inventory', data: result });
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        console.error('Invoice apply error:', err);
        res.status(err.status || 500).json({ message: err.status ? err.message : 'Could not add the invoice', success: false });
    } finally {
        client.release();
    }
};

module.exports = { scan, list, get, remove, apply, enrichLines, upcKeys };
