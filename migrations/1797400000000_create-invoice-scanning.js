/**
 * Invoice scanning: departments with target margins, scanned invoices waiting for review,
 * and a queue of price changes for the store agent to push to the POS.
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

exports.up = (pgm) => {
    const store = { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' };
    const money = { type: 'numeric(12,4)' };

    pgm.createTable('departments', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        name: { type: 'varchar(60)', notNull: true },
        // Department number on the POS (Verifone Commander), so price changes land in the right department
        pos_dept_number: { type: 'varchar(20)' },
        // Target gross margin in percent: price = cost / (1 - margin)
        margin_pct: { type: 'numeric(5,2)', notNull: true, default: 30 },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
    });
    pgm.addConstraint('departments', 'unique_department_name', { unique: ['store_id', 'name'] });

    pgm.addColumns('store_inventory', {
        department_id: { type: 'integer', references: 'departments(id)', onDelete: 'SET NULL' },
        units_per_case: { type: 'integer' },
        vendor: { type: 'varchar(100)' },
    });

    pgm.createTable('invoice_scans', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        vendor: { type: 'varchar(100)' },
        invoice_number: { type: 'varchar(50)' },
        invoice_date: { type: 'date' },
        total_amount: { type: 'numeric(12,2)' },
        file_name: { type: 'varchar(255)' },
        source: { type: 'varchar(20)', notNull: true }, // claude | textract | csv | mock
        status: { type: 'varchar(20)', notNull: true, default: 'review' }, // review | applied
        lines: { type: 'jsonb', notNull: true, default: '[]' },
        result: { type: 'jsonb' }, // what apply did (counts)
        invoice_id: { type: 'integer', references: 'invoices(id)', onDelete: 'SET NULL' },
        created_by: { type: 'integer', references: 'users(id)', onDelete: 'SET NULL' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        applied_at: { type: 'timestamp' },
    });
    pgm.createIndex('invoice_scans', ['store_id', 'created_at']);

    pgm.createTable('pos_price_changes', {
        id: { type: 'serial', primaryKey: true },
        store_id: store,
        upc: { type: 'varchar(30)', notNull: true },
        description: { type: 'varchar(150)' },
        dept_number: { type: 'varchar(20)' },
        price: { type: 'numeric(10,2)', notNull: true },
        old_price: { type: 'numeric(10,2)' },
        cost: money,
        is_new_item: { type: 'boolean', notNull: true, default: false },
        // pending -> sent (agent picked it up) -> applied | failed; pending can be cancelled
        status: { type: 'varchar(20)', notNull: true, default: 'pending' },
        error: { type: 'text' },
        scan_id: { type: 'integer', references: 'invoice_scans(id)', onDelete: 'SET NULL' },
        created_by: { type: 'integer', references: 'users(id)', onDelete: 'SET NULL' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        sent_at: { type: 'timestamp' },
        applied_at: { type: 'timestamp' },
    });
    pgm.createIndex('pos_price_changes', ['store_id', 'status']);
};

exports.down = (pgm) => {
    pgm.dropTable('pos_price_changes');
    pgm.dropTable('invoice_scans');
    pgm.dropColumns('store_inventory', ['department_id', 'units_per_case', 'vendor']);
    pgm.dropTable('departments');
};
