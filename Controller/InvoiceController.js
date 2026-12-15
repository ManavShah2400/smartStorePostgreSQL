const pool = require("../db");
const { spawn } = require("child_process");
const stringSimilarity = require("string-similarity");
const stockStatusSql = require("../utlis/stockStatus");
const {
  PYTHON_BIN,
  PYTHON_SCRIPT_PATH_GLOBAL,
  PYTHON_SCRIPT_PATH_INVOICE,
} = require("../config");

const masterList = async (req, res) => {
  const { storeId } = req.params;
  const fileBuffer = req.file ? req.file.buffer : null;

  if (!fileBuffer) {
    return res
      .status(400)
      .json({ message: "No CSV file uploaded.", success: false });
  }

  const csvContent = fileBuffer.toString("utf8");
  let client;

  try {
    // STEP 1 — Run Python microservice
    const cleanItems = await new Promise((resolve, reject) => {
      const python = spawn(PYTHON_BIN, [PYTHON_SCRIPT_PATH_GLOBAL]);

      // Without these a missing Python or an early exit crashes the whole server
      python.on("error", (err) =>
        reject(new Error(`Failed to start Python: ${err.message}`))
      );
      python.stdin.on("error", (err) =>
        reject(new Error(`Python stdin error: ${err.message}`))
      );
      python.stdin.end(csvContent);

      let stdout = "";
      let stderr = "";

      python.stdout.on("data", (chunk) => (stdout += chunk.toString()));
      python.stderr.on("data", (chunk) => (stderr += chunk.toString()));

      python.on("close", (code) => {
        if (code !== 0) {
          return reject(new Error(stderr || stdout || "Python script failed."));
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("Failed to parse Python output"));
        }
      });
    });

    // Filter out items without essential data
    const validItems = cleanItems.filter((i) => i.sku && i.name);
    if (validItems.length === 0) {
      return res.status(400).json({
        message: "No valid items extracted from CSV.",
        success: false,
      });
    }

    // STEP 2 — Connect PG
    client = await pool.connect();
    await client.query("BEGIN");

    let itemsInserted = 0;
    let itemsSkipped = 0;
    let inventoryInserted = 0;
    let inventoryUpdated = 0;

    for (const item of validItems) {
      const {
        name,
        sku,
        plu,
        cost_price,
        sell_price,
        package_size,
        brand,
        category,
      } = item;

      // STEP 3 — ITEMS TABLE: insert-only
      let itemId;
      const existingItem = await client.query(
        `SELECT id FROM items WHERE sku = $1 LIMIT 1`,
        [sku]
      );

      if (existingItem.rows.length > 0) {
        itemId = existingItem.rows[0].id;
        itemsSkipped++;
      } else {
        const newItem = await client.query(
          `INSERT INTO items (name, sku, plu, package_size, default_markup, brand, category)
                     VALUES ($1, $2, $3, $4, 0, $5, $6)
                     RETURNING id`,
          [name, sku, plu, package_size, brand, category]
        );
        itemId = newItem.rows[0].id;
        itemsInserted++;
      }

      // STEP 4 — STORE INVENTORY: insert or update
      const existingInventory = await client.query(
        `SELECT id FROM store_inventory WHERE store_id = $1 AND item_id = $2 LIMIT 1`,
        [storeId, itemId]
      );

      if (existingInventory.rows.length > 0) {
        await client.query(
          `UPDATE store_inventory
                     SET sell_price = COALESCE($1, sell_price),
                         store_item_name = $2,
                         store_item_sku = $3,
                         package_size = $4,
                         cost_price = COALESCE($7, cost_price),
                         last_updated = NOW()
                     WHERE store_id = $5 AND item_id = $6`,
          [sell_price, name, sku, package_size, storeId, itemId, cost_price]
        );
        inventoryUpdated++;
      } else {
        await client.query(
          `INSERT INTO store_inventory
                     (store_id, item_id, store_item_name, store_item_sku, sell_price, package_size, cost_price, status)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, ${stockStatusSql("0", "0")})`,
          [storeId, itemId, name, sku, sell_price, package_size, cost_price]
        );
        inventoryInserted++;
      }
    }

    await client.query("COMMIT");

    return res.status(200).json({
      message: "Master list imported successfully.",
      totalParsed: validItems.length,
      itemsInserted,
      itemsSkipped,
      inventoryInserted,
      inventoryUpdated,
      success: true,
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("MasterList Sync Error:", error);
    return res.status(500).json({
      message: "Import failed.",
      details: error.message,
      success: false,
    });
  } finally {
    // Always give the connection back, otherwise the pool runs dry and the server hangs
    if (client) client.release();
  }
};

function runPythonInvoice(fileBuffer) {
  return new Promise((resolve, reject) => {
    const python = spawn(PYTHON_BIN, [PYTHON_SCRIPT_PATH_INVOICE], {
      env: {
        ...process.env,
        AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
        AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
        AWS_REGION: process.env.AWS_REGION,
        S3_BUCKET_NAME: process.env.S3_BUCKET_NAME,
      },
    });

    let stdout = "";
    let stderr = "";

    python.stdout.on("data", (data) => {
      stdout += data.toString();
    });

    python.stderr.on("data", (data) => {
      stderr += data.toString();
    });

    python.on("error", (err) => {
      reject(new Error(`Failed to start Python: ${err.message}`));
    });

    python.stdin.on("error", (err) => {
      // Prevent EPIPE crash
      reject(new Error(`Python stdin error: ${err.message}`));
    });

    python.on("close", (code) => {
      if (code !== 0) {
        console.error("PYTHON STDERR:", stderr);
        return reject(new Error(`Python exited with code ${code}: ${stderr}`));
      }

      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (err) {
        console.error("BAD PYTHON OUTPUT:", stdout);
        reject(new Error("Invalid JSON from Python"));
      }
    });

    // IMPORTANT: use end instead of write
    python.stdin.end(fileBuffer);
  });
}

function parsePrice(value) {
  if (!value) return null;
  const clean = String(value).replace(/[^0-9.]/g, "");
  return clean ? parseFloat(clean) : null;
}

const uploadInvoice = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  try {
    const pythonResult = await runPythonInvoice(req.file.buffer);

    if (!pythonResult || pythonResult.error) {
      return res.status(400).json({
        message: "Invoice processing failed",
        error: pythonResult?.error || "Invalid processor response",
      });
    }

    if (
      !pythonResult.invoice_items ||
      !Array.isArray(pythonResult.invoice_items)
    ) {
      return res.status(400).json({
        message: "Invalid invoice format returned from processor",
        success: false,
      });
    }

    const normalizedItems = pythonResult.invoice_items
      .filter(Boolean)
      .map((item) => ({
        id: item._id || null,
        vendor_item_id: item["Vendor Item Id"] || null,
        item_name: item["Item Name"]?.trim() || null,
        unit_price: parsePrice(item["Unit Price"]),
        case_price: parsePrice(item["Case Price"]),
        size: item["Size"] || null,
        quantity: parsePrice(item["Quantity"]),
      }))
      .filter((x) => x.item_name);

    return res.status(200).json({
      message: "Invoice processed successfully",
      invoice: {
        invoice_type: req.body.invoice_type || "default",
        invoice_items: normalizedItems,
      },
    });
  } catch (err) {
    console.error("🔥 FATAL INVOICE ERROR:", err);
    return res.status(500).json({
      message: "Failed to process invoice",
      error: err.message,
    });
  }
};

const matchItems = async (req, res) => {
  try {
    const { invoiceItems, storeId } = req.body;

    // Basic validation
    if (!storeId || isNaN(storeId)) {
      return res.status(400).json({
        success: false,
        message: "Store ID is missing or invalid",
      });
    }

    if (
      !invoiceItems ||
      !Array.isArray(invoiceItems) ||
      invoiceItems.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "invoiceItems must be a non-empty array",
      });
    }

    // Ensure proper JSON format for Postgres
    const formattedItems = JSON.stringify(invoiceItems);

    const { rows } = await pool.query(
      `SELECT match_invoice_items($1::int, $2::jsonb) AS result`,
      [storeId, formattedItems]
    );

    return res.status(200).json({
      success: true,
      message: "Items matched successfully",
      data: rows[0].result,
    });
  } catch (err) {
    console.error("Error matching items:", err);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: err.message,
    });
  }
};

const saveInvoice = async (req, res) => {
  const { storeId } = req.params;
  const {
    invoice_number,
    category,
    invoice_date,
    company_name,
    note,
    payment_method,
    total_amount,
    status,
  } = req.body;
  try {
    if (!storeId)
      return res
        .status(400)
        .json({ message: "Invalid Store Id", success: false });

    if (
      !invoice_number ||
      !invoice_date ||
      !total_amount ||
      !company_name ||
      !category ||
      !payment_method
    ) {
      return res
        .status(400)
        .json({ message: "Missing required fields", success: false });
    }

    const invoiceResult = await pool.query(
      `INSERT INTO invoices (store_id, invoice_number, category, invoice_date, company_name, note,
            payment_method, total_amount, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        storeId,
        invoice_number,
        category,
        invoice_date,
        company_name,
        note,
        payment_method,
        total_amount,
        status || "Pending",
      ]
    );

    if (invoiceResult.rowCount === 0)
      return res
        .status(404)
        .json({ message: "Invoice not added", success: false });

    res
      .status(200)
      .json({ message: "Invoice added successfully", success: true });
  } catch (err) {
    console.log("Error:", err.message);
    res.status(500).json({
      message: "Internal server error",
      success: false,
      error: err.message,
    });
  }
};

const editInvoice = async (req, res) => {
  const { storeId, id } = req.params;
  const updateData = req.body;
  try {
    if (!storeId || !id)
      return res
        .status(400)
        .json({ message: "Invalid Store Id or Id", success: false });
    if (!updateData || Object.keys(updateData).length === 0) {
      return res
        .status(400)
        .json({ message: "No fields provided to update", success: false });
    }
    const allowedColumns = [
      "invoice_number",
      "category",
      "invoice_date",
      "company_name",
      "note",
      "payment_method",
      "total_amount",
      "status",
    ];
    const setClauses = [];
    const values = [];
    let index = 1;
    for (const [key, value] of Object.entries(updateData)) {
      // Map camelCase frontend fields to snake_case DB columns if needed
      const column = key.replace(
        /[A-Z]/g,
        (letter) => `_${letter.toLowerCase()}`
      );

      if (allowedColumns.includes(column)) {
        setClauses.push(`${column} = $${index}`);
        values.push(value);
        index++;
      }
    }
    if (!setClauses.length) {
      return res
        .status(400)
        .json({ message: "No valid fields to update", success: false });
    }

    // Always update updated_at timestamp
    setClauses.push(`updated_at = NOW()`);

    // Add id and storeId for WHERE clause
    values.push(id, storeId);

    const query = `
            UPDATE invoices
            SET ${setClauses.join(", ")}
            WHERE id = $${index} AND store_id = $${index + 1}
            RETURNING *;
        `;
    const { rows } = await pool.query(query, values);

    if (!rows.length) {
      return res
        .status(404)
        .json({ message: "Invoice not found", success: false });
    }

    res
      .status(200)
      .json({ message: "Invoice updated successfully", success: true });
  } catch (err) {
    console.log("Error: ", err.message);
    res.status(500).json({
      message: "Internal server error",
      success: false,
      error: err.message,
    });
  }
};

const getInvoice = async (req, res) => {
  const { storeId, monthYear } = req.params;
  try {
    if (!monthYear || typeof monthYear !== "string")
      return res.status(400).json({
        message: "Invalid Month Year",
        success: false,
      });
    if (!storeId)
      return res
        .status(404)
        .json({ message: "Store not found", success: false });
    const parsedDate = new Date(`${monthYear} 1`);
    if (isNaN(parsedDate)) {
      return res.status(400).json({ error: "Invalid monthYear format" });
    }

    // Get first day of month and start of next month
    const startDate = new Date(
      parsedDate.getFullYear(),
      parsedDate.getMonth(),
      1
    );
    const endDate = new Date(
      parsedDate.getFullYear(),
      parsedDate.getMonth() + 1,
      1
    );

    const { rows: result } = await pool.query(
      `SELECT * FROM invoices WHERE store_id = $1 AND invoice_date >= $2 AND invoice_date < $3`,
      [storeId, startDate, endDate]
    );

    const { rows: total_amount } = await pool.query(
      `SELECT SUM(total_amount) FROM invoices
            WHERE store_id = $1 AND invoice_date >= $2 AND invoice_date < $3`,
      [storeId, startDate, endDate]
    );

    res.status(200).json({
      message: "Invoices fetch successfully",
      success: true,
      data: result,
      total_amount: total_amount[0].sum || 0,
    });
  } catch (err) {
    console.log("Error:", err.message);
    res.status(500).json({
      message: "Internal server error",
      success: false,
      error: err.message,
    });
  }
};

const deleteInvoice = async (req, res) => {
  const { storeId, id } = req.params;
  try {
    if (!storeId || !id)
      return res
        .status(400)
        .json({ message: "Invalid Store Id or Id", success: false });

    const deleteResult = await pool.query(
      `DELETE FROM invoices WHERE id = $1 AND store_id = $2`,
      [id, storeId]
    );

    if (deleteResult.rowCount === 0)
      return res
        .status(404)
        .json({ message: "Invoice not found", success: false });

    res
      .status(200)
      .json({ message: "Invoice delted successfully", success: true });
  } catch (err) {
    console.log("Error:", err.message);
    res.status(500).json({
      message: "Internal server error",
      success: false,
      error: err.message,
    });
  }
};

module.exports = {
  masterList,
  uploadInvoice,
  matchItems,
  saveInvoice,
  editInvoice,
  getInvoice,
  deleteInvoice,
  runPythonInvoice,
};
