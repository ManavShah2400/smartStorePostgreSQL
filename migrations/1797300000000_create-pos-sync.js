/**
 * POS sync (Verifone Commander / Ruby).
 * A store agent on the store network reads the Commander's XML reports and posts
 * them to /pos/ingest. One row per business day (and per department / item / fuel grade / tender / hour)
 * is replaced on every sync, so the open day keeps updating until it closes.
 *
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

exports.up = (pgm) => {
    const store = { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' };
    const money = { type: 'numeric(12,2)', notNull: true, default: 0 };

    // Agents that may push data for a store. The key is stored as a SHA-256 hash only.
    pgm.createTable('pos_agents', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        name: { type: 'varchar(100)', notNull: true, default: 'Store agent' },
        vendor: { type: 'varchar(30)', notNull: true, default: 'verifone' },
        key_hash: { type: 'char(64)', notNull: true, unique: true },
        key_hint: { type: 'varchar(8)', notNull: true },
        mode: { type: 'varchar(10)' },              // 'live' or 'mock', reported by the agent
        last_seen_at: { type: 'timestamp' },
        last_error: { type: 'text' },
        revoked_at: { type: 'timestamp' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
    });

    pgm.createTable('pos_daily_summary', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        business_date: { type: 'date', notNull: true },
        status: { type: 'varchar(10)', notNull: true, default: 'open' }, // open | closed
        gross_sales: money,
        net_sales: money,         // gross - refunds - discounts, before tax
        tax: money,
        refunds: money,
        discounts: money,
        voids_count: { type: 'integer', notNull: true, default: 0 },
        voids_amount: money,
        transactions: { type: 'integer', notNull: true, default: 0 },
        items_sold: { type: 'integer', notNull: true, default: 0 },
        merch_sales: money,
        fuel_sales: money,
        fuel_gallons: { type: 'numeric(12,3)', notNull: true, default: 0 },
        source: { type: 'varchar(10)', notNull: true, default: 'live' },  // live | mock
        synced_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
    });
    pgm.addConstraint('pos_daily_summary', 'pos_daily_summary_day', { unique: ['store_id', 'business_date'] });

    pgm.createTable('pos_department_sales', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        business_date: { type: 'date', notNull: true },
        dept_number: { type: 'varchar(20)', notNull: true },
        dept_name: { type: 'varchar(100)', notNull: true },
        items: { type: 'integer', notNull: true, default: 0 },
        amount: money,
    });
    pgm.addConstraint('pos_department_sales', 'pos_department_sales_day', { unique: ['store_id', 'business_date', 'dept_number'] });

    pgm.createTable('pos_item_sales', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        business_date: { type: 'date', notNull: true },
        plu: { type: 'varchar(30)', notNull: true },
        description: { type: 'varchar(150)' },
        dept_number: { type: 'varchar(20)' },
        quantity: { type: 'numeric(12,3)', notNull: true, default: 0 },
        amount: money,
    });
    pgm.addConstraint('pos_item_sales', 'pos_item_sales_day', { unique: ['store_id', 'business_date', 'plu'] });

    pgm.createTable('pos_fuel_sales', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        business_date: { type: 'date', notNull: true },
        grade: { type: 'varchar(50)', notNull: true },
        gallons: { type: 'numeric(12,3)', notNull: true, default: 0 },
        amount: money,
    });
    pgm.addConstraint('pos_fuel_sales', 'pos_fuel_sales_day', { unique: ['store_id', 'business_date', 'grade'] });

    pgm.createTable('pos_tender_sales', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        business_date: { type: 'date', notNull: true },
        tender: { type: 'varchar(50)', notNull: true },
        count: { type: 'integer', notNull: true, default: 0 },
        amount: money,
    });
    pgm.addConstraint('pos_tender_sales', 'pos_tender_sales_day', { unique: ['store_id', 'business_date', 'tender'] });

    pgm.createTable('pos_hourly_sales', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        business_date: { type: 'date', notNull: true },
        hour: { type: 'smallint', notNull: true },
        transactions: { type: 'integer', notNull: true, default: 0 },
        amount: money,
    });
    pgm.addConstraint('pos_hourly_sales', 'pos_hourly_sales_day', { unique: ['store_id', 'business_date', 'hour'] });

    // Latest price book from the register (items and prices as the POS knows them)
    pgm.createTable('pos_pricebook', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        plu: { type: 'varchar(30)', notNull: true },
        description: { type: 'varchar(150)' },
        dept_number: { type: 'varchar(20)' },
        price: money,
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
    });
    pgm.addConstraint('pos_pricebook', 'pos_pricebook_plu', { unique: ['store_id', 'plu'] });
};

exports.down = (pgm) => {
    ['pos_pricebook', 'pos_hourly_sales', 'pos_tender_sales', 'pos_fuel_sales',
        'pos_item_sales', 'pos_department_sales', 'pos_daily_summary', 'pos_agents']
        .forEach((t) => pgm.dropTable(t));
};
