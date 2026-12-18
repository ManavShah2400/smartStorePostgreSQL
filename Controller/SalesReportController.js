const pool = require('../db');
const { posMonthlySales, pickSales } = require('../utlis/posSales');
const moment = require('moment');

const getExpenseSummary = async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 5;
        const page = parseInt(req.query.page) || 1;
        const skip = (page - 1) * limit;

        const { storeId } = req.params;
        const { month } = req.query;

        if (!storeId) return res.status(404).json({ message: "Invalid Store Id", success: false });
        if (!month || typeof month !== 'string')
            return res.status(400).json({ message: 'Invalid Month Year', success: false });

        const parsedDate = new Date(`${month} 1`);
        if (isNaN(parsedDate)) return res.status(400).json({ message: 'Invalid month format', success: false });

        const startDate = new Date(parsedDate.getFullYear(), parsedDate.getMonth(), 1);
        const endDate = new Date(parsedDate.getFullYear(), parsedDate.getMonth() + 1, 1);

        // Last 6 months for merged data
        const currentMonth = moment(parsedDate);
        const months = [];
        for (let i = 5; i >= 0; i--) months.push(currentMonth.clone().subtract(i, "months"));
        const startMonth = months[0].startOf("month").toDate();
        const endMonth = months[months.length - 1].endOf("month").toDate();

        // Get sales for the requested month (pagination).
        // A sale belongs to the month it starts in, the same rule the 6 month chart uses.
        const salesQuery = `
            SELECT *
            FROM sales
            WHERE store_id = $1
              AND "from" >= $2
              AND "from" < $3
            ORDER BY "from" DESC
            OFFSET $4 LIMIT $5`;
        const salesCountQuery = `
            SELECT COUNT(*) AS total
            FROM sales
            WHERE store_id = $1
              AND "from" >= $2
              AND "from" < $3`;
        const [salesResult, salesCountResult] = await Promise.all([
            pool.query(salesQuery, [storeId, startDate, endDate, skip, limit]),
            pool.query(salesCountQuery, [storeId, startDate, endDate])
        ]);
        const salesData = salesResult.rows;
        const totalSalesCount = parseInt(salesCountResult.rows[0].total, 10);
        const totalPages = Math.ceil(totalSalesCount / limit);

        // Total Expense
        const expenseQuery = `
            SELECT COALESCE(SUM(total_amount), 0) AS total_expense
            FROM invoices
            WHERE store_id = $1
              AND invoice_date >= $2
              AND invoice_date < $3`;
        const expenseResult = await pool.query(expenseQuery, [storeId, startDate, endDate]);
        const totalExpense = parseFloat(expenseResult.rows[0].total_expense);

        // Total Sales
        const totalSalesQuery = `
            SELECT COALESCE(SUM(sale_amount), 0) AS total_sales
            FROM sales
            WHERE store_id = $1
              AND "from" >= $2
              AND "from" < $3`;
        const totalSalesResult = await pool.query(totalSalesQuery, [storeId, startDate, endDate]);
        const manualSales = parseFloat(totalSalesResult.rows[0].total_sales);
        // POS sales when the POS has this month, else the hand-entered sales
        const posThisMonth = await posMonthlySales(storeId, startDate, new Date(endDate.getTime() - 86400000));
        const { sales: totalSales, source: salesSource } =
            pickSales(posThisMonth, startDate.getFullYear(), startDate.getMonth() + 1, manualSales);

        // Operating Costs grouped by category
        const operatingCostsQuery = `
            SELECT category, COALESCE(SUM(amount),0) AS total
            FROM "operationalCost"
            WHERE store_id = $1
              AND date >= $2
              AND date < $3
            GROUP BY category`;
        const operatingCostsResult = await pool.query(operatingCostsQuery, [storeId, startDate, endDate]);
        const operatingCosts = { rent: 0, utilities: 0, payroll: 0, other: 0 };
        operatingCostsResult.rows.forEach(item => {
            const key = item.category.toLowerCase();
            if (key === "rent") operatingCosts.rent = parseFloat(item.total);
            if (key === "utility" || key === "utilities") operatingCosts.utilities = parseFloat(item.total);
            if (key === "payroll") operatingCosts.payroll = parseFloat(item.total);
            if (key === "other") operatingCosts.other = parseFloat(item.total);
        });

        const grandTotal = totalExpense +
            operatingCosts.rent +
            operatingCosts.utilities +
            operatingCosts.payroll +
            operatingCosts.other;
        const netProfit = totalSales - grandTotal;

        // Sales & Purchases for last 6 months
        const monthlySalesQuery = `
        SELECT 
            EXTRACT(YEAR FROM "from") AS year,
            EXTRACT(MONTH FROM "from") AS month,
        COALESCE(SUM(sale_amount), 0) AS total_sales
        FROM sales
        WHERE store_id = $1
            AND "from" >= $2
            AND "from" <= $3
        GROUP BY year, month
        ORDER BY year, month`;

        const monthlyPurchasesQuery = `
            SELECT 
                EXTRACT(YEAR FROM invoice_date) AS year,
                EXTRACT(MONTH FROM invoice_date) AS month,
            COALESCE(SUM(total_amount), 0) AS total_expense
            FROM invoices
            WHERE store_id = $1
                AND invoice_date >= $2
                AND invoice_date <= $3
            GROUP BY year, month
            ORDER BY year, month`;

        const [monthlySalesResult, monthlyPurchasesResult, posByMonth] = await Promise.all([
            pool.query(monthlySalesQuery, [storeId, startMonth, endMonth]),
            pool.query(monthlyPurchasesQuery, [storeId, startMonth, endMonth]),
            posMonthlySales(storeId, startMonth, endMonth)
        ]);

        const mergedData = months.map(m => {
            const y = m.year();
            const mo = m.month() + 1;

            const sale = monthlySalesResult.rows.find(
                s => Number(s.year) === y && Number(s.month) === mo
            );

            const expense = monthlyPurchasesResult.rows.find(
                e => Number(e.year) === y && Number(e.month) === mo
            );

            // POS sales when the POS has this month, else the hand-entered sales
            const { sales, source } = pickSales(posByMonth, y, mo, sale ? parseFloat(sale.total_sales) : 0);
            return {
                month: m.format("MMM"),
                sales,
                source,
                purchases: expense ? parseFloat(expense.total_expense) : 0
            };
        });


        res.status(200).json({
            storeId,
            success: true,
            month: month,
            sales: {
                data: salesData,
                totalPages,
                currentPage: page,
                total: totalSalesCount
            },
            totalExpense,
            netProfit,
            totalSales,
            salesSource,
            manualSales,
            operatingCosts,
            grandTotal,
            mergedData
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({ message: "Internal Server Error", success: false, error: err.message });
    }
};

const addSales = async (req, res) => {
    const { storeId } = req.params;
    const { from, to, note, sale_amount } = req.body;
    try {
        if (!storeId) return res.status(400).json({ message: "Invalid Store Id", success: false });

        const saleResult = await pool.query(
            `INSERT INTO sales (store_id, "from", "to", note, sale_amount)
            VALUES ($1, $2, $3, $4, $5)`,
            [storeId, from, to, note, sale_amount]
        );

        if (saleResult.rowCount === 0)
            return res.status(400).json({ message: "Error while adding sale report", success: false });

        res.status(200).json({ message: "Sale report added successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const editSales = async (req, res) => {
    const { storeId, id } = req.params;
    const updateData = req.body;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store Id or Id", success: false });
        if (!updateData || Object.keys(updateData).length === 0) {
            return res.status(400).json({ message: "No fields provided to update", success: false });
        }
        const allowedColumns = ['from', 'to', 'note', 'sale_amount'];
        const setClauses = [];
        const values = [];
        let index = 1;
        for (const [key, value] of Object.entries(updateData)) {
            // Map camelCase frontend fields to snake_case DB columns if needed
            const column = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);

            if (allowedColumns.includes(column)) {
                setClauses.push(`"${column}" = $${index}`); // quoted: from and to are SQL keywords
                values.push(value);
                index++;
            }
        }
        if (!setClauses.length) {
            return res.status(400).json({ message: "No valid fields to update", success: false });
        }
        // Always update updated_at timestamp
        setClauses.push(`updated_at = NOW()`);

        // Add id and storeId for WHERE clause
        values.push(id, storeId);

        const query = `
            UPDATE sales
            SET ${setClauses.join(', ')}
            WHERE id = $${index} AND store_id = $${index + 1}
            RETURNING *;
        `;
        const { rows } = await pool.query(query, values);

        if (!rows.length) {
            return res.status(404).json({ message: "Sales not found", success: false });
        }

        res.status(200).json({ message: "Sales updated successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

const deleteSales = async (req, res) => {
    const { storeId, id } = req.params;
    try {
        if (!storeId || !id) return res.status(400).json({ message: "Invalid Store Id or Id", success: false });

        const deleteResult = await pool.query(
            `DELETE FROM sales WHERE id = $1 AND store_id = $2`,
            [id, storeId]
        );
        if (deleteResult.rowCount === 0)
            return res.status(404).json({ message: "Sales report not found", success: false });

        res.status(200).json({ message: "Sales report deleted successfully", success: true });
    } catch (err) {
        console.log("Error:", err.message);
        res.status(500).json({ message: "Internal server error", success: false, error: err.message });
    }
}

module.exports = {
    getExpenseSummary,
    addSales,
    editSales,
    deleteSales
};
