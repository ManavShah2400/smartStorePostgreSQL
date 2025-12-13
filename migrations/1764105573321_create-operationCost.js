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
    pgm.createTable('operationalCost', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        date: { type: 'date', notNull: true, default: 'NOW()' },
        category: { type: 'varchar(50)', notNull: true },
        description: { type: 'varchar(100)' },
        staff_id: { type: 'integer', references: 'users(id)', onDelete: 'CASCADE' },
        amount: { type: 'numeric(10,2)', notNull: true },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });

    pgm.addConstraint('operationalCost', 'unique_operating_cost', {
        unique: ['store_id', 'date', 'category', 'staff_id']
    });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('operationalCost')
};
