// Turns Commander report XML into the JSON SmartStore's /pos/ingest expects.
//
// IMPORTANT: the element names below follow the sample layout in mock.js. Real Commander
// output differs by software version. Once we have real XML from your Commander, adjust the
// field paths here (each report has its own small function) and nothing else needs to change.
const { XMLParser } = require('fast-xml-parser');

const parser = new XMLParser({
    removeNSPrefix: true,
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    parseTagValue: false,
    isArray: (name) => ['deptInfo', 'pluInfo', 'fuelProdInfo', 'mopInfo', 'hourInfo', 'PLU'].includes(name),
});

const n = (v) => (v === undefined || v === null || v === '' ? 0 : Number(v));
const root = (xml) => {
    const doc = parser.parse(xml);
    const key = Object.keys(doc).find((k) => k !== '?xml');
    return doc[key] || {};
};
const periodOf = (r) => ({
    businessDate: r.period?.['@businessDate'],
    status: r.period?.['@status'] === 'closed' ? 'closed' : 'open',
});

const summary = (xml) => {
    const r = root(xml);
    const t = r.totals || {};
    return {
        ...periodOf(r),
        summary: {
            grossSales: n(t.grossSales), netSales: n(t.netSales), tax: n(t.tax), refunds: n(t.refunds),
            discounts: n(t.discounts), voidsCount: n(t.voidsCount), voidsAmount: n(t.voidsAmount),
            transactions: n(t.transactions), itemsSold: n(t.itemsSold), merchSales: n(t.merchSales),
            fuelSales: n(t.fuelSales), fuelGallons: n(t.fuelGallons),
        },
    };
};

const department = (xml) => (root(xml).deptInfo || []).map((d) => ({
    number: d['@sysid'], name: d.name, items: n(d.netSales?.count), amount: n(d.netSales?.amount),
}));

const plu = (xml) => (root(xml).pluInfo || []).map((p) => ({
    plu: p.upc, description: p.description, dept: p.department, quantity: n(p.count), amount: n(p.amount),
}));

const fuel = (xml) => (root(xml).fuelProdInfo || []).map((f) => ({
    grade: f.name, gallons: n(f.volume), amount: n(f.amount),
}));

const tender = (xml) => (root(xml).mopInfo || []).map((m) => ({
    tender: m.name, count: n(m.count), amount: n(m.amount),
}));

const hourly = (xml) => (root(xml).hourInfo || []).map((h) => ({
    hour: n(h['@hour']), transactions: n(h.count), amount: n(h.amount),
}));

const pricebook = (xml) => (root(xml).PLU || []).map((p) => ({
    plu: p.upc, description: p.description, dept: p.department, price: n(p.price),
}));

// reports = { summary, department, plu, fuel, tender, hourly } (XML strings) for one day
const day = (reports) => ({
    ...summary(reports.summary),
    departments: reports.department ? department(reports.department) : [],
    items: reports.plu ? plu(reports.plu) : [],
    fuel: reports.fuel ? fuel(reports.fuel) : [],
    tenders: reports.tender ? tender(reports.tender) : [],
    hourly: reports.hourly ? hourly(reports.hourly) : [],
});

module.exports = { day, pricebook };
