// Reads a vendor invoice (PDF, photo or CSV) and returns its header and line items in one shape:
// { vendor, invoice_number, invoice_date, total, lines: [{ upc, vendor_code, description, size,
//   case_qty, units_per_case, case_cost, unit_cost, ext_cost, department_guess }] }
//
// Which reader is used (INVOICE_PARSER in .env):
//   claude   (default) Claude reads the PDF/photo. Needs ANTHROPIC_API_KEY (or `ant auth login`).
//   textract the older AWS Textract path (Microservices/invoiceParser.py). No UPCs, weaker on photos.
//   mock     a sample invoice, for trying the screens without any API key.
// CSV / Excel-exported files are always read locally, no API call.
const { z } = require('zod');

// A problem with the uploaded file (not the server): the API answers 400, not 500
const badInput = (message) => Object.assign(new Error(message), { status: 400 });

const CLAUDE_MODEL = process.env.INVOICE_MODEL || 'claude-opus-5-5';
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

const toNum = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(String(v).replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : null;
};
const round = (n, d = 4) => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d);

// UPCs: digits only. Anything shorter than 6 digits is a vendor code, not a barcode.
const normalizeUpc = (v) => {
    const d = String(v || '').replace(/\D/g, '');
    return d.length >= 6 && d.length <= 14 ? d : null;
};

// Fill in what the invoice left out: unit cost from case cost and pack, and the reverse.
const finishLine = (l) => {
    const units = toNum(l.units_per_case);
    const caseCost = toNum(l.case_cost);
    let unitCost = toNum(l.unit_cost);
    if (unitCost === null && caseCost !== null) unitCost = units ? caseCost / units : caseCost;
    const caseQty = toNum(l.case_qty);
    return {
        upc: normalizeUpc(l.upc),
        vendor_code: l.vendor_code ? String(l.vendor_code).trim().slice(0, 40) : null,
        description: String(l.description || '').trim().slice(0, 150),
        size: l.size ? String(l.size).trim().slice(0, 50) : null,
        case_qty: caseQty,
        units_per_case: units ? Math.round(units) : null,
        case_cost: round(caseCost),
        unit_cost: round(unitCost),
        ext_cost: round(toNum(l.ext_cost) ?? (caseQty !== null && caseCost !== null ? caseQty * caseCost : null), 2),
        department_guess: l.department_guess || null,
    };
};

const finish = (inv, source) => ({
    source,
    vendor: inv.vendor ? String(inv.vendor).slice(0, 100) : null,
    invoice_number: inv.invoice_number ? String(inv.invoice_number).slice(0, 50) : null,
    invoice_date: /^\d{4}-\d{2}-\d{2}$/.test(inv.invoice_date || '') ? inv.invoice_date : null,
    total: toNum(inv.total),
    lines: (inv.lines || []).map(finishLine).filter((l) => l.description || l.upc),
});

// ---------- Claude ----------

const InvoiceSchema = z.object({
    vendor: z.string().nullable(),
    invoice_number: z.string().nullable(),
    invoice_date: z.string().nullable().describe('YYYY-MM-DD'),
    total: z.number().nullable(),
    lines: z.array(z.object({
        upc: z.string().nullable().describe('Barcode digits exactly as printed (UPC-A, EAN or UPC-E). null if the line has none.'),
        vendor_code: z.string().nullable().describe("The distributor's own item number, if shown."),
        description: z.string(),
        size: z.string().nullable().describe('Unit size, e.g. "20 OZ", "12PK 12OZ CAN".'),
        case_qty: z.number().nullable().describe('Quantity shipped (cases or units, as invoiced).'),
        units_per_case: z.number().nullable().describe('Sellable units in one invoiced quantity (pack). 1 if sold by the unit.'),
        case_cost: z.number().nullable().describe('Cost of one invoiced quantity (case), after line discounts.'),
        unit_cost: z.number().nullable().describe('Cost of one sellable unit, if printed.'),
        ext_cost: z.number().nullable().describe('Line total.'),
        department_guess: z.string().nullable().describe('Best matching department from the list given, or null.'),
    })),
});

const readWithClaude = async (file, departments) => {
    let Anthropic;
    try {
        Anthropic = require('@anthropic-ai/sdk');
    } catch {
        throw new Error('Run npm install in the backend (missing @anthropic-ai/sdk).');
    }
    const { betaZodOutputFormat } = require('@anthropic-ai/sdk/helpers/beta/zod');
    const mime = file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
    let block;
    if (mime === 'application/pdf') {
        block = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: file.buffer.toString('base64') } };
    } else if (IMAGE_TYPES.includes(mime)) {
        block = { type: 'image', source: { type: 'base64', media_type: mime, data: file.buffer.toString('base64') } };
    } else {
        throw badInput(`Can't read ${mime || 'this file type'}. Use a PDF, JPG/PNG photo or CSV.`);
    }

    const client = new Anthropic.default();
    const response = await client.beta.messages.parse({
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        // If Claude declines, the API retries on another model by itself
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: betaZodOutputFormat(InvoiceSchema) },
        system: 'You read wholesale vendor invoices for a convenience store and copy every product line exactly. '
            + 'Never invent a UPC or a cost: use null when it is not printed. Skip deposit, fee, tax, credit and freight lines '
            + 'unless they are products. Costs are per invoiced quantity after discounts; if only a unit cost is printed, '
            + 'put it in unit_cost.',
        messages: [{
            role: 'user',
            content: [
                block,
                { type: 'text', text: `Extract the invoice. Store departments: ${departments.join(', ') || 'none yet'}.` },
            ],
        }],
    });
    if (response.stop_reason === 'refusal') throw new Error('The invoice could not be read (declined).');
    if (response.stop_reason === 'max_tokens') throw badInput('Invoice too long to read in one go. Split it into fewer pages.');
    if (!response.parsed_output) throw new Error('Could not read the invoice.');
    return response.parsed_output;
};

// ---------- CSV ----------

const parseCsv = (text) => {
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
        } else if (c === '"') quoted = true;
        else if (c === ',' || c === '\t') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(cell); rows.push(row); row = []; cell = '';
        } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((x) => x.trim()));
};

// Header words distributors commonly use, per field
const CSV_FIELDS = {
    upc: ['upc', 'barcode', 'upc code', 'item upc', 'unit upc', 'ean', 'gtin'],
    vendor_code: ['item', 'item #', 'item no', 'item number', 'vendor item', 'product code', 'code', 'sku'],
    description: ['description', 'item description', 'product', 'product description', 'desc', 'name', 'item name'],
    size: ['size', 'unit size', 'uom'],
    case_qty: ['qty', 'quantity', 'qty shipped', 'shipped', 'ship qty', 'cases'],
    units_per_case: ['pack', 'pk', 'units per case', 'case pack', 'units', 'unit qty'],
    case_cost: ['case cost', 'cost', 'price', 'case price', 'net cost', 'unit price'],
    unit_cost: ['unit cost', 'each cost', 'cost each', 'price each', 'retail unit cost'],
    ext_cost: ['ext', 'extended', 'ext cost', 'extension', 'amount', 'total', 'line total'],
};

const readCsv = (buffer) => {
    const rows = parseCsv(buffer.toString('utf8').replace(/^﻿/, ''));
    // The header is the first row that names a description column
    const headerIdx = rows.findIndex((r) => r.some((c) => CSV_FIELDS.description.includes(c.trim().toLowerCase())));
    if (headerIdx < 0) throw badInput('CSV needs a header row with a Description column.');
    const header = rows[headerIdx].map((h) => h.trim().toLowerCase());
    const col = {};
    for (const [field, names] of Object.entries(CSV_FIELDS)) {
        const idx = names.map((n) => header.indexOf(n)).find((i) => i >= 0 && !Object.values(col).includes(i));
        if (idx !== undefined) col[field] = idx;
    }
    const lines = rows.slice(headerIdx + 1).map((r) => {
        const l = {};
        for (const [field, idx] of Object.entries(col)) l[field] = r[idx];
        return l;
    });
    return { vendor: null, invoice_number: null, invoice_date: null, total: null, lines };
};

// ---------- Sample ----------

const mockInvoice = () => ({
    vendor: 'Metro Wholesale Distributors',
    invoice_number: 'INV-58213',
    invoice_date: new Date().toISOString().slice(0, 10),
    total: 612.41,
    lines: [
        { upc: '049000050103', vendor_code: '102311', description: 'COCA COLA 20OZ BTL', size: '20 OZ', case_qty: 2, units_per_case: 24, case_cost: 27.36, department_guess: 'Beverages' },
        { upc: '012000001291', vendor_code: '102877', description: 'PEPSI 20OZ BTL', size: '20 OZ', case_qty: 1, units_per_case: 24, case_cost: 26.88, department_guess: 'Beverages' },
        { upc: '070847811169', vendor_code: '118402', description: 'MONSTER ENERGY 16OZ CAN', size: '16 OZ', case_qty: 1, units_per_case: 24, case_cost: 36.24, department_guess: 'Beverages' },
        { upc: '028400090858', vendor_code: '220145', description: 'DORITOS NACHO CHEESE 2.75OZ', size: '2.75 OZ', case_qty: 1, units_per_case: 6, case_cost: 9.42, department_guess: 'Snacks' },
        { upc: '028400589864', vendor_code: '220198', description: 'CHEETOS CRUNCHY 3.25OZ', size: '3.25 OZ', case_qty: 1, units_per_case: 6, case_cost: 9.42, department_guess: 'Snacks' },
        { upc: '040000424314', vendor_code: '331090', description: "M&M'S PEANUT 1.74OZ", size: '1.74 OZ', case_qty: 2, units_per_case: 48, case_cost: 52.80, department_guess: 'Candy' },
        { upc: '034000002405', vendor_code: '331112', description: "REESE'S PB CUPS 1.5OZ", size: '1.5 OZ', case_qty: 1, units_per_case: 36, case_cost: 39.24, department_guess: 'Candy' },
        { upc: '041789001017', vendor_code: '440021', description: 'MARUCHAN RAMEN CHICKEN 3OZ', size: '3 OZ', case_qty: 1, units_per_case: 24, case_cost: 7.92, department_guess: 'Grocery' },
        { upc: '300450444116', vendor_code: '550340', description: 'ADVIL TABLETS 2CT', size: '2 CT', case_qty: 1, units_per_case: 50, case_cost: 31.50, department_guess: 'Health & Beauty' },
        { upc: '070330717534', vendor_code: '660017', description: 'BIC CLASSIC LIGHTER', size: '1 CT', case_qty: 1, units_per_case: 50, case_cost: 46.00, department_guess: 'General Merchandise' },
        { upc: '0', vendor_code: '990001', description: 'NEW ITEM - CELSIUS SPARKLING ORANGE 12OZ', size: '12 OZ', case_qty: 1, units_per_case: 12, case_cost: 17.88, department_guess: 'Beverages' },
        { upc: '889392000146', vendor_code: '118733', description: 'CELSIUS SPARKLING KIWI GUAVA 12OZ', size: '12 OZ', case_qty: 1, units_per_case: 12, case_cost: 17.88, department_guess: 'Beverages' },
    ],
});

// ---------- Entry ----------

const isCsv = (file) => /\.(csv|txt|tsv)$/i.test(file.originalname || '')
    || ['text/csv', 'text/plain', 'application/vnd.ms-excel', 'text/tab-separated-values'].includes(file.mimetype);

const extractInvoice = async (file, { departments = [], textract } = {}) => {
    if (isCsv(file)) return finish(readCsv(file.buffer), 'csv');
    const parser = (process.env.INVOICE_PARSER || 'claude').toLowerCase();
    if (parser === 'mock') return finish(mockInvoice(), 'mock');
    if (parser === 'textract') {
        const out = await textract(file.buffer);
        if (out?.error) throw new Error(out.error);
        return finish({
            lines: (out?.invoice_items || []).map((i) => ({
                vendor_code: i['Vendor Item Id'], upc: normalizeUpc(i['Vendor Item Id']) && String(i['Vendor Item Id']).replace(/\D/g, '').length >= 11 ? i['Vendor Item Id'] : null,
                description: i['Item Name'], size: i.Size, case_qty: i.Quantity, case_cost: i['Case Price'] || null, unit_cost: i['Unit Price'] || null,
            })),
        }, 'textract');
    }
    return finish(await readWithClaude(file, departments), 'claude');
};

module.exports = { extractInvoice, normalizeUpc, parseCsv, finishLine };
