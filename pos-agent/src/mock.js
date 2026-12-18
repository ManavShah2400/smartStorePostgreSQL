// Sample Commander data for testing without a POS.
// Produces XML in the same layout parse.js reads, for a typical gas station / c-store day.
// Numbers are random but repeatable per date, and "today" only counts sales up to the current hour.

const DEPARTMENTS = [
    { number: '1', name: 'Cigarettes', share: 0.27 },
    { number: '2', name: 'Other Tobacco', share: 0.09 },
    { number: '3', name: 'Beer', share: 0.13 },
    { number: '4', name: 'Wine & Liquor', share: 0.05 },
    { number: '5', name: 'Packaged Drinks', share: 0.13 },
    { number: '6', name: 'Candy & Gum', share: 0.06 },
    { number: '7', name: 'Salty Snacks', share: 0.06 },
    { number: '8', name: 'Grocery', share: 0.05 },
    { number: '9', name: 'Hot Food', share: 0.07 },
    { number: '10', name: 'Coffee & Fountain', share: 0.05 },
    { number: '11', name: 'Automotive', share: 0.02 },
    { number: '12', name: 'Health & Beauty', share: 0.02 },
];

const ITEMS = [
    ['028200003577', 'Marlboro Red King Box', '1', 11.49], ['028200003843', 'Marlboro Gold King Box', '1', 11.49],
    ['012300000154', 'Newport Menthol Box', '1', 11.99], ['012300141015', 'Camel Blue Box', '1', 10.99],
    ['070137500128', 'Black & Mild Wine', '2', 1.29], ['073100000115', 'Grizzly Wintergreen LC', '2', 6.49],
    ['082000732005', 'Zyn Cool Mint 6mg', '2', 5.99], ['018200000164', 'Bud Light 12pk Can', '3', 13.99],
    ['034100000453', 'Miller Lite 12pk Can', '3', 13.99], ['071990000202', 'Busch Light 30pk', '3', 24.99],
    ['018200250019', 'Michelob Ultra 6pk', '3', 10.99], ['080480280024', 'Twisted Tea 24oz', '3', 3.49],
    ['086003000012', 'Barefoot Moscato 750ml', '4', 8.99], ['088004000072', "Tito's Vodka 375ml", '4', 12.99],
    ['049000000443', 'Coca-Cola 20oz', '5', 2.49], ['012000001291', 'Pepsi 20oz', '5', 2.39],
    ['070847811169', 'Monster Energy 16oz', '5', 3.29], ['611269991000', 'Red Bull 12oz', '5', 3.99],
    ['078000082401', 'Dr Pepper 2L', '5', 3.29], ['786162650016', 'Aquafina Water 20oz', '5', 1.99],
    ['040000004325', "M&M's Peanut", '6', 2.29], ['040000000327', 'Snickers Bar', '6', 2.19],
    ['034000002405', "Reese's Cups", '6', 2.19], ['012546011099', 'Trident Spearmint', '6', 1.79],
    ['028400090858', 'Doritos Nacho 2.75oz', '7', 2.49], ['028400040112', "Lay's Classic 2.6oz", '7', 2.29],
    ['028400310413', 'Cheetos Flamin Hot', '7', 2.49], ['020685000034', 'Better Made Original', '7', 2.99],
    ['041196910759', 'Bread White Loaf', '8', 3.49], ['070038000563', 'Milk Gallon 2%', '8', 4.29],
    ['000000009001', 'Hot Dog', '9', 1.99], ['000000009002', 'Pizza Slice', '9', 3.49],
    ['000000009003', 'Chicken Tenders 3pc', '9', 5.99], ['000000010001', 'Coffee 20oz', '10', 1.89],
    ['000000010002', 'Fountain Drink 32oz', '10', 1.69], ['000000010003', 'Bag of Ice 7lb', '8', 2.99],
    ['071924111057', 'Motor Oil 5W-30 Qt', '11', 8.99], ['073575221107', 'Windshield Washer Fluid', '11', 4.99],
    ['300450444035', 'Advil 2ct', '12', 2.49], ['300450122025', 'Tylenol 2ct', '12', 2.49],
];

const FUEL = [
    { grade: 'Regular 87', price: 2.89, share: 0.72 },
    { grade: 'Plus 89', price: 3.29, share: 0.07 },
    { grade: 'Premium 93', price: 3.69, share: 0.07 },
    { grade: 'Diesel', price: 3.59, share: 0.14 },
];

const TENDERS = [
    { tender: 'Cash', share: 0.31, avg: 12 },
    { tender: 'Credit', share: 0.44, avg: 28 },
    { tender: 'Debit', share: 0.21, avg: 21 },
    { tender: 'EBT', share: 0.02, avg: 14 },
    { tender: 'Fleet', share: 0.02, avg: 85 },
];

// Share of the day's sales in each hour, 0 to 23
const HOURLY = [0.4, 0.2, 0.1, 0.1, 0.3, 1.6, 4.2, 6.8, 7.1, 6.0, 5.4, 5.6, 6.4, 6.0, 5.8, 6.4, 7.4, 8.0, 6.9, 5.4, 4.2, 3.1, 1.9, 0.7];
const HOURLY_SUM = HOURLY.reduce((a, b) => a + b, 0);

const rng = (seedStr) => {
    let h = 2166136261;
    for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return () => {
        h += 0x6d2b79f5;
        let t = h;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
};
const round2 = (n) => Math.round(n * 100) / 100;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// fractionOfDay: 1 for a closed day; for today, how much of the day has happened
const buildDay = (businessDate, fractionOfDay = 1, hourNow = 24) => {
    const r = rng(businessDate);
    const dow = new Date(`${businessDate}T12:00:00Z`).getUTCDay();
    const weekend = dow === 5 || dow === 6 ? 1.18 : dow === 0 ? 1.05 : 1;
    const merchTarget = (4200 + r() * 1300) * weekend;
    const gallonsTarget = (2400 + r() * 900) * (dow === 1 || dow === 5 ? 1.1 : 1);
    const hours = HOURLY.map((w, h) => ({ h, w: h < hourNow ? w : 0 }));
    const soFar = hours.reduce((a, x) => a + x.w, 0) / HOURLY_SUM || 0;
    const f = Math.min(fractionOfDay, soFar || fractionOfDay);

    const departments = DEPARTMENTS.map((d) => {
        const amount = round2(merchTarget * d.share * (0.85 + r() * 0.3) * f);
        return { ...d, amount, items: Math.max(0, Math.round(amount / (3 + r() * 6))) };
    });
    const merchSales = round2(departments.reduce((a, d) => a + d.amount, 0));

    const items = ITEMS.map(([plu, description, dept, price]) => {
        const d = departments.find((x) => x.number === dept);
        const inDept = ITEMS.filter((i) => i[2] === dept).length;
        const qty = Math.max(0, Math.round((d.amount / inDept / price) * (0.5 + r() * 0.9)));
        return { plu, description, dept, quantity: qty, amount: round2(qty * price) };
    }).filter((i) => i.quantity > 0);

    const fuel = FUEL.map((g) => {
        const gallons = Math.round(gallonsTarget * g.share * (0.85 + r() * 0.3) * f * 1000) / 1000;
        return { grade: g.grade, gallons, amount: round2(gallons * g.price) };
    });
    const fuelSales = round2(fuel.reduce((a, g) => a + g.amount, 0));
    const fuelGallons = Math.round(fuel.reduce((a, g) => a + g.gallons, 0) * 1000) / 1000;

    const discounts = round2(merchSales * (0.008 + r() * 0.006));
    const refunds = round2(r() * 40 * f);
    const gross = round2(merchSales + fuelSales);
    const net = round2(gross - discounts - refunds);
    const tax = round2(merchSales * 0.06 * 0.85);
    const totalWithTax = round2(net + tax);

    let left = totalWithTax;
    const tenders = TENDERS.map((t, i) => {
        const amount = i === TENDERS.length - 1 ? round2(left) : round2(totalWithTax * t.share * (0.9 + r() * 0.2));
        left -= amount;
        return { tender: t.tender, amount, count: Math.max(0, Math.round(amount / t.avg)) };
    });
    const transactions = tenders.reduce((a, t) => a + t.count, 0);

    // Split the day's net sales across the hours that have happened, so they add up exactly
    const activeHours = hours.filter((x) => x.w > 0).map((x) => ({ ...x, w: x.w * (0.9 + r() * 0.2) }));
    const wSum = activeHours.reduce((a, x) => a + x.w, 0);
    let hLeft = net;
    const hourly = activeHours.map((x, i) => {
        const amount = i === activeHours.length - 1 ? round2(hLeft) : round2((net * x.w) / wSum);
        hLeft -= amount;
        return { hour: x.h, amount, transactions: Math.round((transactions * x.w) / wSum) };
    });

    return {
        businessDate,
        status: fractionOfDay >= 1 ? 'closed' : 'open',
        summary: {
            grossSales: gross, netSales: net, tax, refunds, discounts,
            voidsCount: Math.round(r() * 8 * f), voidsAmount: round2(r() * 60 * f),
            transactions, itemsSold: departments.reduce((a, d) => a + d.items, 0),
            merchSales, fuelSales, fuelGallons,
        },
        departments, items, fuel, tenders, hourly,
    };
};

// ---------- XML in Commander-style report layout ----------

const NS = 'xmlns:vs="urn:vfi-sapphire:vs.2001-10-01"';
const period = (d) => `<vs:period periodType="day" businessDate="${d.businessDate}" status="${d.status}"/>`;

const xml = {
    summary: (d) => `<?xml version="1.0"?><vs:summaryPd ${NS}>${period(d)}<vs:totals>${
        Object.entries(d.summary).map(([k, v]) => `<vs:${k}>${v}</vs:${k}>`).join('')}</vs:totals></vs:summaryPd>`,
    department: (d) => `<?xml version="1.0"?><vs:deptPd ${NS}>${period(d)}${d.departments.map((x) =>
        `<vs:deptInfo sysid="${x.number}"><vs:name>${esc(x.name)}</vs:name><vs:netSales><vs:count>${x.items}</vs:count><vs:amount>${x.amount}</vs:amount></vs:netSales></vs:deptInfo>`).join('')}</vs:deptPd>`,
    plu: (d) => `<?xml version="1.0"?><vs:pluPd ${NS}>${period(d)}${d.items.map((x) =>
        `<vs:pluInfo><vs:upc>${x.plu}</vs:upc><vs:description>${esc(x.description)}</vs:description><vs:department>${x.dept}</vs:department><vs:count>${x.quantity}</vs:count><vs:amount>${x.amount}</vs:amount></vs:pluInfo>`).join('')}</vs:pluPd>`,
    fuel: (d) => `<?xml version="1.0"?><vs:fuelProdPd ${NS}>${period(d)}${d.fuel.map((x) =>
        `<vs:fuelProdInfo><vs:name>${esc(x.grade)}</vs:name><vs:volume>${x.gallons}</vs:volume><vs:amount>${x.amount}</vs:amount></vs:fuelProdInfo>`).join('')}</vs:fuelProdPd>`,
    tender: (d) => `<?xml version="1.0"?><vs:mopPd ${NS}>${period(d)}${d.tenders.map((x) =>
        `<vs:mopInfo><vs:name>${esc(x.tender)}</vs:name><vs:count>${x.count}</vs:count><vs:amount>${x.amount}</vs:amount></vs:mopInfo>`).join('')}</vs:mopPd>`,
    hourly: (d) => `<?xml version="1.0"?><vs:hourlyPd ${NS}>${period(d)}${d.hourly.map((x) =>
        `<vs:hourInfo hour="${x.hour}"><vs:count>${x.transactions}</vs:count><vs:amount>${x.amount}</vs:amount></vs:hourInfo>`).join('')}</vs:hourlyPd>`,
};

const pricebookXml = () => `<?xml version="1.0"?><domain:PLUs xmlns:domain="urn:vfi-sapphire:np.domain.2001-07-01">${ITEMS.map(([plu, description, dept, price]) =>
    `<domain:PLU><upc>${plu}</upc><description>${esc(description)}</description><department>${dept}</department><price>${price}</price></domain:PLU>`).join('')}</domain:PLUs>`;

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Reports for one business date, as the Commander would return them
const reportsFor = (businessDate, now = new Date()) => {
    const isToday = businessDate === ymd(now);
    const hourNow = now.getHours() + 1; // include the running hour
    const day = buildDay(businessDate, isToday ? 0.999 : 1, isToday ? hourNow : 24);
    return Object.fromEntries(Object.entries(xml).map(([name, fn]) => [name, fn(day)]));
};

module.exports = { reportsFor, pricebookXml, ymd };
