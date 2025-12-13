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
    pgm.createTable('store_inventory', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        item_id: { type: 'integer', notNull: true, references: 'items(id)', onDelete: 'CASCADE' },

        store_item_name: { type: 'varchar(255)', notNull: true },
        store_item_sku: { type: 'varchar(255)' },
        // category: { type: 'varchar(255)' },
        cost_price: { type: 'numeric(10,2)' },
        sell_price: { type: 'numeric(10,2)' },
        package_size: { type: 'varchar(100)' },
        markup: { type: 'numeric(10,2)', default: 0 },
        quantity: { type: 'integer', default: 0 },
        threshold: { type: 'integer', default: 0 },
        status: { type: 'varchar(50)', default: 'In Stock' },
        last_updated: { type: 'timestamp', default: pgm.func('NOW()') },
    });

    pgm.addConstraint('store_inventory', 'unique_store_item', {
        unique: ['store_id', 'item_id']
    });

};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('store_inventory');
};
