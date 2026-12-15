// Suggested selling price from unit cost and the department's target gross margin.
// price = cost / (1 - margin), then rounded UP to the next price ending in 9 cents (1.43 -> 1.49, 2.50 -> 2.59).
const suggestPrice = (unitCost, marginPct) => {
    const cost = Number(unitCost);
    const margin = Number(marginPct);
    if (!Number.isFinite(cost) || cost <= 0) return null;
    const m = Number.isFinite(margin) ? Math.min(Math.max(margin, 0), 95) / 100 : 0.3;
    const raw = cost / (1 - m);
    const cents = Math.round(raw * 100);
    const rounded = Math.ceil((cents + 1) / 10) * 10 - 1; // next ...9 cents at or above raw
    return rounded / 100;
};

const marginOf = (price, cost) => {
    const p = Number(price);
    const c = Number(cost);
    if (!(p > 0) || !Number.isFinite(c)) return null;
    return Math.round(((p - c) / p) * 1000) / 10;
};

module.exports = { suggestPrice, marginOf };
