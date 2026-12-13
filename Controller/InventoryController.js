const pool = require('../db');
const stockStatusSql = require('../utlis/stockStatus');

const DEFAULT_MARKUP = 25; // percent, same default as the invoice screen

// category lives on the shared items table
const INVENTORY_SELECT = `
    SELECT si.*, i.category
    FROM store_inventory si
    JOIN items i ON i.id = si.item_id
    WHERE si.store_id = $1`;

const toNumber = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

const addItem = async (req, res) => {
    try {
        const {
            store_id,
            store_item_name,
            store_item_sku,
            category,
            brand,
            cost_price,
            package_size,
            sell_price,
            markup,
            quantity,
            threshold,
            plu
        } = req.body;

        if (!store_id) return res.status(400).json({ message: "Invalid Store Id" });
        if (!store_item_name || !store_item_sku || !sell_price)
            return res.status(400).json({ message: "Missing required fields" });

        // 1. Check if item exists by SKU
        let item_id = null;

        const bySKU = await pool.query(
            `SELECT id FROM items WHERE sku = $1`,
            [store_item_sku]
        );

        if (bySKU.rows.length > 0) {
            item_id = bySKU.rows[0].id;
        } else {
            // 2. If not found by SKU, try by sanitized name
            const byName = await pool.query(
                `SELECT id FROM items WHERE LOWER(TRIM(name)) = LOWER(TRIM($1))`,
                [store_item_name]
            );

            if (byName.rows.length > 0) {
                item_id = byName.rows[0].id;
            }
        }

        // 3. Insert new item ONLY if not found
        if (!item_id) {
            const inserted = await pool.query(
                `INSERT INTO items (name, category, sku, brand, package_size, plu)
                VALUES ($1, $2, $3, $4, $5, $6)
                RETURNING id`,
                [store_item_name, category, store_item_sku, brand, package_size, plu]
            );
            item_id = inserted.rows[0].id;
        }

        // 4. Check if inventory record exists for this store + item
        const storeInv = await pool.query(
            `SELECT id FROM store_inventory WHERE store_id = $1 AND item_id = $2`,
            [store_id, item_id]
        );

        if (storeInv.rows.length > 0) {
            return res.status(400).json({ message: "Item already exists in inventory" });
        }

        // 5. Insert into store inventory
        await pool.query(
            `INSERT INTO store_inventory 
            (store_id, item_id, store_item_name, store_item_sku, cost_price,
            package_size, sell_price, markup, quantity, threshold, status)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::int,$10::int,${stockStatusSql('$9::int', '$10::int')})`,
            [
                store_id, item_id, store_item_name, store_item_sku,
                cost_price, package_size, sell_price, markup,
                toNumber(quantity) ?? 0, toNumber(threshold) ?? 0
            ]
        );

        res.status(200).json({ message: "Item added successfully", success: true });

    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", error: err.message });
    }
};

const bulkUpdateInventory = async (req, res) => {
    const { storeId } = req.params;
    const { matchedItems } = req.body;

    if (!storeId || !Array.isArray(matchedItems)) {
        return res.status(400).json({ success: false, message: "Invalid payload" });
    }

    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        for (const item of matchedItems) {
            const invoice = item.invoice_item;
            const match = item.matched_item;

            if (!invoice?.item_name) {
                await client.query("ROLLBACK");
                return res.status(400).json({ success: false, message: "Every item needs an invoice_item with an item_name" });
            }

            const costPrice = toNumber(invoice.unit_price); // what the store pays the vendor
            const sellPrice = toNumber(invoice.sell_price); // only set when the caller chose one
            const quantityValue = toNumber(invoice.quantity);
            const quantity = quantityValue === null ? null : Math.round(quantityValue);

            // Exact matches return the store_inventory row (id); fuzzy ones return the same id as itemId
            const inventoryId = match?.id ?? match?.itemId;

            if (inventoryId) {
                // -------------------------------------------------------
                // MATCH → update this store's row. Anything the invoice
                // does not mention keeps its current value.
                // -------------------------------------------------------
                const { rowCount } = await client.query(
                    `UPDATE store_inventory
                     SET cost_price = COALESCE($1, cost_price),
                         sell_price = COALESCE($2, sell_price),
                         package_size = COALESCE(package_size, $3),
                         quantity = COALESCE($4::int, quantity),
                         status = ${stockStatusSql('COALESCE($4::int, quantity)')},
                         last_updated = NOW()
                     WHERE id = $5 AND store_id = $6`,
                    [costPrice, sellPrice, invoice.size, quantity, inventoryId, storeId]
                );
                if (rowCount === 0) {
                    await client.query("ROLLBACK");
                    return res.status(404).json({ success: false, message: `Inventory item not found for "${invoice.item_name}"` });
                }
                continue;
            }

            // -------------------------------------------------------
            // NO MATCH → find or create the global item, then stock it
            // -------------------------------------------------------
            const sku = invoice.vendor_item_id || null;
            const { rows: sameSku } = await client.query(
                `SELECT id, LOWER(TRIM(name)) = LOWER(TRIM($2)) AS same_name FROM items WHERE sku = $1`,
                [sku, invoice.item_name]
            );

            let itemId = sameSku[0]?.same_name ? sameSku[0].id : null;
            if (!itemId) {
                // Vendor codes are not unique between vendors, so leave the global sku
                // empty when another product already uses it
                const { rows } = await client.query(
                    `INSERT INTO items (name, sku, package_size, plu)
                     VALUES ($1, $2, $3, $4)
                     RETURNING id`,
                    [invoice.item_name, sameSku.length ? null : sku, invoice.size, sku]
                );
                itemId = rows[0].id;
            }

            const newSellPrice = sellPrice
                ?? (costPrice === null ? null : Number((costPrice * (1 + DEFAULT_MARKUP / 100)).toFixed(2)));

            await client.query(
                `INSERT INTO store_inventory
                 (store_id, item_id, store_item_name, store_item_sku, cost_price, sell_price, package_size, quantity, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::int, 0), ${stockStatusSql('$8::int', '0')})
                 ON CONFLICT (store_id, item_id) DO UPDATE
                 SET cost_price = COALESCE(EXCLUDED.cost_price, store_inventory.cost_price),
                     quantity = COALESCE($8::int, store_inventory.quantity),
                     status = ${stockStatusSql('COALESCE($8::int, store_inventory.quantity)', 'store_inventory.threshold')},
                     last_updated = NOW()`,
                [storeId, itemId, invoice.item_name, sku, costPrice, newSellPrice, invoice.size, quantity]
            );
        }

        await client.query("COMMIT");
        return res.json({
            success: true,
            message: "Bulk update completed",
        });

    } catch (err) {
        await client.query("ROLLBACK");
        console.error("Bulk update failed:", err);
        return res.status(500).json({
            success: false,
            message: "Bulk update error",
        });
    } finally {
        client.release();
    }
};

const getInventoryItem = async (req, res) => {
    const { storeId } = req.params;
    try {
        const limit = parseInt(req.query.limit) || 15;
        const page = parseInt(req.query.page) || 1;
        const offset = (page - 1) * limit;

        if (!storeId) return res.status(400).json({ message: "Invalid Store id", success: false });

        //Get inventory
        const { rows: inventoryResult } = await pool.query(
            `${INVENTORY_SELECT} ORDER BY si.id OFFSET $2 LIMIT $3`,
            [storeId, offset, limit]
        );

        //Get totalLength
        const { rows: countRows } = await pool.query(
            `SELECT COUNT(*) FROM store_inventory WHERE store_id = $1`,
            [storeId]
        );
        const totalLength = parseInt(countRows[0].count, 10);
        res.status(200).json({
            message: "Inventory fetched successfully",
            success: true,
            data: inventoryResult,
            pagination: {
                currentPage: page,
                totalPages: Math.ceil(totalLength / limit),
                totalLength: totalLength,
                limit: limit
            }
        })
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const getLowStockInventory = async (req, res) => {
    const { storeId } = req.params;
    try {
        const limit = parseInt(req.query.limit) || 15;
        const page = parseInt(req.query.page) || 1;
        const offset = (page - 1) * limit;
        if (!storeId) return res.status(400).json({ message: "Invalid Store Id", success: false });

        //Get low stock Inventory
        const { rows: inventoryResult } = await pool.query(
            `${INVENTORY_SELECT} AND COALESCE(si.quantity, 0) <= COALESCE(si.threshold, 0) ORDER BY si.id OFFSET $2 LIMIT $3`,
            [storeId, offset, limit]
        );

        //Get totalLength
        const { rows: countRows } = await pool.query(
            `SELECT COUNT(*) FROM store_inventory
             WHERE store_id = $1 AND COALESCE(quantity, 0) <= COALESCE(threshold, 0)`,
            [storeId]
        );
        const totalLength = parseInt(countRows[0].count, 10);
        res.status(200).json({
            message: "Low inventory fetched successfully",
            success: true,
            data: inventoryResult,
            pagination: {
                currentPage: page,
                totalPages: Math.ceil(totalLength / limit),
                totalLength: totalLength,
                limit: limit
            }
        })
    } catch (err) {
        console.log("Error: ", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const editInventory = async (req, res) => {
    const { storeId, id } = req.params;
    const updateData = req.body;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Missing store Id or Item Id", success: false });
        //Check if any field are ther to update
        if (!updateData || !Object.keys(updateData).length) {
            return res.status(400).json({ message: "No fields provided to update", success: false });
        }
        const allowedColumns = ['store_item_name', 'store_item_sku', 'cost_price', 'package_size',
            'sell_price', 'markup', 'quantity', 'threshold', 'status'];
        const setClauses = [];
        const values = [];
        let index = 1;
        const placeholders = {};

        for (const [key, value] of Object.entries(updateData)) {
            // Map camelCase frontend fields to snake_case DB columns if needed
            const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

            if (allowedColumns.includes(column)) {
                placeholders[column] = `$${index}`;
                setClauses.push(`${column} = $${index}`);
                values.push(value);
                index++;
            }
        }
        if (placeholders.quantity || placeholders.threshold) {
            // Stock changed, so work the status out again instead of trusting the caller
            const status = stockStatusSql(
                placeholders.quantity ? `${placeholders.quantity}::int` : 'quantity',
                placeholders.threshold ? `${placeholders.threshold}::int` : 'threshold'
            );
            const given = setClauses.findIndex((clause) => clause.startsWith('status ='));
            if (given !== -1) {
                // keep the parameter in use, Postgres rejects unused ones
                setClauses[given] = `status = COALESCE(${status}, ${placeholders.status})`;
            } else {
                setClauses.push(`status = ${status}`);
            }
        }
        if (!setClauses.length && updateData.category === undefined) {
            return res.status(400).json({ message: "No valid fields to update", success: false });
        }

        // Always update updated_at timestamp
        setClauses.push(`last_updated = NOW()`);

        // Add id and storeId for WHERE clause
        values.push(id, storeId);

        const query = `
            UPDATE store_inventory
            SET ${setClauses.join(', ')}
            WHERE id = $${index} AND store_id = $${index + 1}
            RETURNING *;
        `;
        const { rows } = await pool.query(query, values);

        if (!rows.length) {
            return res.status(404).json({ message: "Item not found", success: false });
        }

        if (updateData.category !== undefined) {
            // items is shared between stores: only change it when no other store stocks this item
            await pool.query(
                `UPDATE items SET category = $1, updated_at = NOW()
                 WHERE id = $2 AND NOT EXISTS (
                     SELECT 1 FROM store_inventory WHERE item_id = $2 AND store_id <> $3
                 )`,
                [updateData.category, rows[0].item_id, storeId]
            );
        }
        const { rows: item } = await pool.query(`${INVENTORY_SELECT} AND si.id = $2`, [storeId, id]);

        res.status(200).json({ message: "Item updated successfully", success: true, data: item[0] });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const deleteInventory = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!id) return res.status(400).json({ message: "Missing Item id", success: false });

        const store = await pool.query(
            `DELETE FROM store_inventory WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );

        if (store.rowCount === 0) return res.status(404).json({ message: "Store not found", success: false });
        res.status(200).json({ message: "Item deleted successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const filterInventory = async (req, res) => {
    const { storeId } = req.params;
    const { sku, category, minStock, maxStock, status, minPrice, maxPrice } = req.query;

    if (!storeId) {
        return res.status(400).json({ message: "storeId is required", success: false });
    }

    try {
        let query = INVENTORY_SELECT;
        const values = [storeId];
        let index = 2; // for parameterized queries

        // Add filters dynamically
        if (sku) {
            query += ` AND si.store_item_sku ILIKE $${index}`;
            values.push(`%${sku}%`);
            index++;
        }
        if (category) {
            query += ` AND i.category ILIKE $${index}`;
            values.push(`%${category}%`);
            index++;
        }
        if (status) {
            query += ` AND si.status ILIKE $${index}`;
            values.push(`%${status}%`);
            index++;
        }
        if (minStock) {
            query += ` AND si.quantity >= $${index}`;
            values.push(Number(minStock));
            index++;
        }
        if (maxStock) {
            query += ` AND si.quantity <= $${index}`;
            values.push(Number(maxStock));
            index++;
        }
        if (minPrice) {
            query += ` AND si.sell_price >= $${index}`;
            values.push(Number(minPrice));
            index++;
        }
        if (maxPrice) {
            query += ` AND si.sell_price <= $${index}`;
            values.push(Number(maxPrice));
            index++;
        }

        const { rows } = await pool.query(query, values);

        if (rows.length === 0) {
            return res.status(404).json({ message: "No inventory found", success: false });
        }

        res.status(200).json({
            message: "Filtered inventory fetched successfully",
            success: true,
            data: rows,
            length: rows.length
        });

    } catch (err) {
        console.error("Error filtering inventory:", err);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
};

const searchInventory = async (req, res) => {
    const { query } = req.query;
    const { storeId } = req.params;

    if (!storeId) {
        return res.status(400).json({ message: "StoreId not valid", success: false });
    }

    try {
        let sql = INVENTORY_SELECT;
        const values = [storeId];
        let index = 2;

        if (query) {
            sql += ` AND (
                si.store_item_name ILIKE $${index} OR  
                si.store_item_sku ILIKE $${index} OR 
                si.status ILIKE $${index}
            )`;
            values.push(`%${query}%`);
        }

        const { rows } = await pool.query(sql, values);

        if (rows.length === 0) {
            return res.status(404).json({ message: "Item not found", success: false });
        }

        res.status(200).json({
            message: query ? "Search results fetched successfully" : "Query missing! Fetching all inventory",
            success: true,
            data: rows
        });

    } catch (err) {
        console.error("Error searching inventory:", err);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
};

module.exports = {
    addItem,
    bulkUpdateInventory,
    getInventoryItem,
    getLowStockInventory,
    editInventory,
    deleteInventory,
    filterInventory,
    searchInventory
}