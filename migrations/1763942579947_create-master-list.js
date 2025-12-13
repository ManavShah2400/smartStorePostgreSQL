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
    pgm.createTable('items', {
        id: { type: 'serial', primaryKey: true },
        name: { type: 'varchar(255)', notNull: true },
        category: { type: 'varchar(255)' },
        sku: { type: 'varchar(50)' },
        // cost_price: { type: 'numeric(10,2)' },
        brand: { type: 'varchar(255)' },
        // threshold: { type: 'integer', default: 0 },
        package_size: { type: 'varchar(100)' },
        default_markup: { type: 'numeric(10,2)', default: 0 },
        plu: { type: 'varchar(255)' },
        created_at: { type: 'timestamp', default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', default: pgm.func('NOW()') }
    });

    pgm.addConstraint('items', 'unique_upc', { unique: ['sku'] });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('items');
};
