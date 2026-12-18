const pool = require('../db');
const { posMonthlySales, pickSales } = require('../utlis/posSales');
const moment = require('moment');

const OwnerDashboard = async (req, res) => {
    try {
        const { storeId } = req.params;
        const { days = 7, month } = req.query;

        if (!storeId) return res.status(400).json({ success: false, message: "Invalid storeId" });
        if (!month) return res.status(400).json({ success: false, message: "Invalid month" });

        const currentMonth = moment(month, "MMMM YYYY");
        const months = [];
        for (let i = 5; i >= 0; i--) months.push(currentMonth.clone().subtract(i, "months"));

        const startMonth = months[0].startOf("month").toDate();
        const endMonth = months[months.length - 1].endOf("month").toDate();

        const today = moment().startOf("day").toDate();
        const endDate = moment().add(days, "days").endOf("day").toDate();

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
        ORDER BY year, month;
        `;
        const monthlySales = await pool.query(monthlySalesQuery, [storeId, startMonth, endMonth]);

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
            ORDER BY year, month
        `;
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

        const lowInventoryQuery = `
            SELECT *
            FROM store_inventory
            WHERE store_id = $1
              AND threshold IS NOT NULL
              AND quantity <= threshold;
        `;
        const lowInventory = await pool.query(lowInventoryQuery, [storeId]);

        const pendingInvoicesQuery = `
            SELECT *
            FROM invoices
            WHERE store_id = $1
              AND status = 'Pending'
            ORDER BY created_at DESC
            LIMIT 5;
        `;
        const pendingInvoices = await pool.query(pendingInvoicesQuery, [storeId]);

        const scheduleQuery = `
            SELECT s.*, users.name, users.role
            FROM schedules s
            JOIN users ON users.id = s.user_id
            WHERE s.store_id = $1
              AND shift_date >= $2
              AND shift_date <= $3
            ORDER BY shift_date ASC, start_time ASC;
        `;
        const futureSchedule = await pool.query(scheduleQuery, [storeId, today, endDate]);

        const tasksQuery = `
            SELECT 
                t.*,
                u1.name AS assigned_to_name,
                u1.role AS assigned_to_role,
                u2.name AS assigned_by_name,
                u2.role AS assigned_by_role
            FROM tasks t
            LEFT JOIN users u1 ON u1.id = t."assignedTo"
            LEFT JOIN users u2 ON u2.id = t."assignedBy"
            WHERE t.store_id = $1
                AND t.status = 'Pending'
            ORDER BY t.created_at DESC;
        `;
        const pendingTasks = await pool.query(tasksQuery, [storeId]);

        const result = {
            inventory: lowInventory.rows,
            invoice: pendingInvoices.rows,
            shift: futureSchedule.rows,
            task: pendingTasks.rows,
            merge: mergedData
        };

        res.status(200).json({
            success: true,
            message: `Dashboard for ${currentMonth.format("MMMM YYYY")}`,
            data: result
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: "Internal Server Error", error: err.message });
    }
};

module.exports = {
    OwnerDashboard
}