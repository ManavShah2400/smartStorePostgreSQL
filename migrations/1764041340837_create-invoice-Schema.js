/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.up = (pgm) => {
    pgm.createTable('invoices', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        invoice_number: { type: 'varchar(50)', notNull: true },
        category: { type: 'varchar(100)', notNull: true },
        invoice_date: { type: 'date', notNull: true },
        company_name: { type: 'varchar(100)', notNull: true },
        note: { type: 'varchar(100)' },
        payment_method: { type: 'varchar(100)', notNull: true },
        total_amount: { type: 'numeric(10,2)', notNull: true },
        status: { type: 'varchar(50)', notNull: true, default: "Pending" },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    })
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('invoices')
};
