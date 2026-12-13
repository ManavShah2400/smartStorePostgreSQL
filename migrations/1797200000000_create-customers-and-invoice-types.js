/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

exports.up = (pgm) => {
    pgm.createTable('customers', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        name: { type: 'varchar(100)', notNull: true },
        phone_number: { type: 'varchar(20)', notNull: true },
        driver_license: { type: 'varchar(20)' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });
    // One phone number per customer within a store
    pgm.addConstraint('customers', 'unique_customer_phone', { unique: ['store_id', 'phone_number'] });

    pgm.createTable('invoice_types', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        name: { type: 'varchar(50)', notNull: true },
        created_by: { type: 'integer', references: 'users(id)', onDelete: 'SET NULL' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });
    pgm.addConstraint('invoice_types', 'unique_invoice_type_name', { unique: ['store_id', 'name'] });
};

exports.down = (pgm) => {
    pgm.dropTable('invoice_types');
    pgm.dropTable('customers');
};
