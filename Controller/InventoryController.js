const pool = require('../db');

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

        console.log(storeInv);

        if (storeInv.rows.length > 0) {
            return res.status(400).json({ message: "Item already exists in inventory" });
        }

        const status =
            quantity > threshold
                ? 'In Stock'
                : quantity < threshold
                    ? 'Low Stock'
                    : 'Out of Stock';

        // 5. Insert into store inventory
        await pool.query(
            `INSERT INTO store_inventory 
            (store_id, item_id, store_item_name, store_item_sku, cost_price,
            package_size, sell_price, markup, quantity, threshold, status)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
                store_id, item_id, store_item_name, store_item_sku,
                cost_price, package_size, sell_price, markup,
                quantity, threshold, status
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

            const noMatch = !match || !match.id;
            // You MUST make sure unmatched items return match = null or empty.

            if (noMatch) {
                // -------------------------------------------------------
                // CASE A: NO MATCH → Create global item + store inventory
                // -------------------------------------------------------

                const insertItemRes = await client.query(
                    `INSERT INTO items (name, sku, package_size, plu)
                     VALUES ($1, $2, $3, $4)
                     RETURNING id`,
                    [
                        invoice.item_name,
                        invoice.vendor_item_id,
                        invoice.size,
                        invoice.vendor_item_id
                    ]
                );

                const newItemId = insertItemRes.rows[0].id;

                await client.query(
                    `INSERT INTO store_inventory
                     (store_id, item_id, store_item_name, store_item_sku, sell_price, package_size, quantity)
                     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                    [
                        storeId,
                        newItemId,
                        invoice.item_name,
                        invoice.vendor_item_id,
                        invoice.unit_price,
                        invoice.size,
                        invoice.quantity || 0
                    ]
                );

            } else {
                // -------------------------------------------------------
                // CASE B: MATCH → ONLY update store_inventory
                // -------------------------------------------------------

                await client.query(
                    `UPDATE store_inventory
                     SET sell_price = $1,
                         package_size = $2,
                         quantity = $3,
                         store_item_name = $4,
                         last_updated = NOW()
                     WHERE store_id = $5
                       AND item_id = $6`,
                    [
                        invoice.unit_price,
                        invoice.size,
                        invoice.quantity || 0,
                        invoice.item_name,
                        storeId,
                        match.id
                    ]
                );
            }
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
            `SELECT * FROM store_inventory WHERE store_id = $1 ORDER BY id OFFSET $2 LIMIT $3`,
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
            `SELECT * FROM store_inventory WHERE store_id = $1 AND status != 'In Stock' ORDER BY id OFFSET $2 LIMIT $3`,
            [storeId, offset, limit]
        );

        //Get totalLength
        const { rows: countRows } = await pool.query(
            `SELECT COUNT(*) FROM store_inventory WHERE store_id = $1`,
            [storeId]
        );
        console.log(countRows);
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
        const allowedColumns = ['store_item_name', 'store_item_sku', 'category', 'cost_price', 'package_size',
            'sell_price', 'markup', 'quantity', 'threshold', 'status'];
        const setClauses = [];
        const values = [];
        let index = 1;

        for (const [key, value] of Object.entries(updateData)) {
            // Map camelCase frontend fields to snake_case DB columns if needed
            const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

            if (allowedColumns.includes(column)) {
                setClauses.push(`${column} = $${index}`);
                values.push(value);
                index++;
            }
        }
        if (!setClauses.length) {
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

        res.status(200).json({ message: "Item updated successfully", success: true, data: rows[0] });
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
        let query = `SELECT * FROM store_inventory WHERE store_id = $1`;
        const values = [storeId];
        let index = 2; // for parameterized queries

        // Add filters dynamically
        if (sku) {
            query += ` AND sku ILIKE $${index}`;
            values.push(`%${sku}%`);
            index++;
        }
        if (category) {
            query += ` AND category ILIKE $${index}`;
            values.push(`%${category}%`);
            index++;
        }
        if (status) {
            query += ` AND status ILIKE $${index}`;
            values.push(`%${status}%`);
            index++;
        }
        if (minStock) {
            query += ` AND quantity >= $${index}`;
            values.push(Number(minStock));
            index++;
        }
        if (maxStock) {
            query += ` AND quantity <= $${index}`;
            values.push(Number(maxStock));
            index++;
        }
        if (minPrice) {
            query += ` AND price >= $${index}`;
            values.push(Number(minPrice));
            index++;
        }
        if (maxPrice) {
            query += ` AND price <= $${index}`;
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
        let sql = `SELECT * FROM store_inventory WHERE store_id = $1`;
        const values = [storeId];
        let index = 2;

        if (query) {
            sql += ` AND (
                store_item_name ILIKE $${index} OR  
                store_item_sku ILIKE $${index} OR 
                status ILIKE $${index}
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