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
    pgm.createTable('stores', {
        id: { type: 'serial', primaryKey: true },
        business_name: { type: 'varchar(255)', notNull: true },
        address: { type: 'text' },
        city: { type: 'varchar(100)' },
        state: { type: 'varchar(100)' },
        zipcode: { type: 'varchar(20)' },
        phone: { type: 'varchar(20)' },
        business_type: { type: 'varchar(100)' },
        created_at: { type: 'timestamp', default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', default: pgm.func('NOW()') }
    });

    // User-Stores join table (flexible many-to-many)
    pgm.createTable('user_stores', {
        user_id: { type: 'integer', notNull: true, references: 'users(id)', onDelete: 'CASCADE' },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' }
    });

    pgm.addConstraint('user_stores', 'user_stores_pkey', {
        primaryKey: ['user_id', 'store_id']
    });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('user_stores');
    pgm.dropTable('stores');
};
