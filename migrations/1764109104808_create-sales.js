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
    pgm.createTable('sales', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', references: 'stores(id)', notNull: true, onDelete: 'CASCADE' },
        from: { type: 'date', notNull: true },
        to: { type: 'date', notNull: true },
        note: {type: 'varchar(100)'},
        sale_amount: { type: 'numeric(10,2)', notNull: true },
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
    pgm.dropTable('sales');
};
