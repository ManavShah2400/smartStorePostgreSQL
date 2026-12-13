// One rule for stock status, shared by every query that writes it.
// quantity / threshold are SQL expressions: a column name or a cast placeholder such as "$3::int".
const stockStatusSql = (quantity = 'quantity', threshold = 'threshold') => `
    CASE
        WHEN COALESCE(${quantity}, 0) <= 0 THEN 'Out of Stock'
        WHEN ${quantity} <= COALESCE(${threshold}, 0) THEN 'Low Stock'
        ELSE 'In Stock'
    END`;

module.exports = stockStatusSql;
