const pool = require('../db');

// POS net sales per month for a store, between two dates (inclusive).
// Returns a Map of "YYYY-M" -> net sales. A month only appears if the POS sent
// at least one day for it, so callers can fall back to hand-entered sales.
// Plain YYYY-MM-DD from the Date's local parts, so time zones can't shift the day
const day = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const posMonthlySales = async (storeId, start, end) => {
    const { rows } = await pool.query(
        `SELECT EXTRACT(YEAR FROM business_date) AS year,
                EXTRACT(MONTH FROM business_date) AS month,
                COALESCE(SUM(net_sales), 0) AS net_sales
         FROM pos_daily_summary
         WHERE store_id = $1 AND business_date >= $2::date AND business_date <= $3::date
         GROUP BY year, month`,
        [storeId, day(start), day(end)]
    );
    return new Map(rows.map((r) => [`${Number(r.year)}-${Number(r.month)}`, parseFloat(r.net_sales)]));
};

// Sales for one month: the POS total when the POS has data for that month,
// otherwise the hand-entered total. Never both, so nothing is counted twice.
const pickSales = (posByMonth, year, month, manualTotal) => {
    const key = `${year}-${month}`;
    return posByMonth.has(key)
        ? { sales: posByMonth.get(key), source: 'pos' }
        : { sales: manualTotal, source: 'manual' };
};

module.exports = { posMonthlySales, pickSales };
