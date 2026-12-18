// Which parts of SmartStore a store uses. Every store picks a business type,
// which switches on a sensible set of modules; the owner can then turn any
// module on or off in Store Settings. Stores saved before this existed have
// no modules list and keep everything on.

const MODULES = [
    { key: 'inventory', label: 'Inventory', description: 'Products, stock levels and low-stock list' },
    { key: 'scanInvoice', label: 'Scan Invoice', description: 'Read vendor invoices into cost, price and stock' },
    { key: 'purchases', label: 'Purchases & Check Price', description: 'Vendor invoices you upload and price checks' },
    { key: 'schedule', label: 'Staff Scheduling', description: 'Shifts for your team' },
    { key: 'tasks', label: 'Tasks & To-do', description: 'Assign and track work' },
    { key: 'customers', label: 'Customers', description: 'Customer list and contact details' },
    { key: 'sales', label: 'Sales & Profit', description: 'Sales you record and profit over time' },
    { key: 'expenses', label: 'Expenses', description: 'Rent, wages, utilities and other costs' },
    { key: 'posReports', label: 'POS Reports', description: 'Live sales from a connected Verifone POS' },
    { key: 'lottery', label: 'Lottery', description: 'Scratch-off counts and terminal reports' },
];
const MODULE_KEYS = MODULES.map(m => m.key);

const CORE = ['schedule', 'tasks', 'customers', 'sales', 'expenses'];
const RETAIL = [...CORE, 'inventory', 'scanInvoice', 'purchases'];

const BUSINESS_TYPES = [
    { key: 'convenience', label: 'Convenience store / Gas station', modules: MODULE_KEYS },
    { key: 'grocery', label: 'Grocery / Supermarket', modules: [...RETAIL, 'posReports'] },
    { key: 'liquor', label: 'Liquor / Smoke shop', modules: [...RETAIL, 'posReports'] },
    { key: 'retail', label: 'Retail shop', modules: RETAIL },
    { key: 'restaurant', label: 'Restaurant / Cafe', modules: [...CORE, 'inventory', 'scanInvoice', 'purchases'] },
    { key: 'salon', label: 'Salon / Spa', modules: [...CORE, 'inventory'] },
    { key: 'services', label: 'Services (repair, cleaning, etc.)', modules: CORE },
    { key: 'other', label: 'Other', modules: [...CORE, 'inventory'] },
];

// Older stores typed their business type freely ("Gas Station", "Grocery"...).
const businessTypeFor = (value) => {
    const v = String(value || '').toLowerCase();
    const exact = BUSINESS_TYPES.find(t => t.key === v || t.label.toLowerCase() === v);
    if (exact) return exact;
    if (/gas|convenien|c-store|fuel/.test(v)) return BUSINESS_TYPES[0];
    if (/grocer|supermarket|market/.test(v)) return BUSINESS_TYPES[1];
    if (/liquor|wine|smoke|vape|tobacco/.test(v)) return BUSINESS_TYPES[2];
    if (/restaurant|cafe|café|coffee|food|bakery|bar\b|pizza/.test(v)) return BUSINESS_TYPES[4];
    if (/salon|spa|barber|beauty|nail/.test(v)) return BUSINESS_TYPES[5];
    if (/service|repair|clean|clinic/.test(v)) return BUSINESS_TYPES[6];
    if (/retail|shop|store|boutique/.test(v)) return BUSINESS_TYPES[3];
    return null;
};

// The modules a store has switched on.
const resolveModules = (store) => {
    if (Array.isArray(store?.modules)) return store.modules.filter(k => MODULE_KEYS.includes(k));
    // Not chosen yet: keep everything on so existing stores look the same as before
    return [...MODULE_KEYS];
};

const defaultModulesFor = (businessType) => {
    const type = businessTypeFor(businessType);
    return type ? [...type.modules] : [...BUSINESS_TYPES.find(t => t.key === 'other').modules];
};

// Returns a clean list, or null when the input is not a list of known module keys.
const cleanModules = (value) => {
    if (!Array.isArray(value)) return null;
    if (value.some(k => !MODULE_KEYS.includes(k))) return null;
    return MODULE_KEYS.filter(k => value.includes(k)); // stable order, no duplicates
};

module.exports = { MODULES, MODULE_KEYS, BUSINESS_TYPES, businessTypeFor, resolveModules, defaultModulesFor, cleanModules };
