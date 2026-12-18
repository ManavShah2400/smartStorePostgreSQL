/**
 * Lets each store switch SmartStore modules on or off, and adds notes to the
 * daily activity log ("Cooler repaired", "Short-staffed in the morning").
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
exports.up = (pgm) => {
    // NULL = not chosen yet, which means every module stays on
    pgm.addColumn('stores', { modules: { type: 'jsonb' } });

    pgm.createTable('activity_notes', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        business_date: { type: 'date', notNull: true },
        note: { type: 'varchar(500)', notNull: true },
        created_by: { type: 'integer', references: 'users(id)', onDelete: 'SET NULL' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
    });
    pgm.createIndex('activity_notes', ['store_id', 'business_date']);
};

exports.down = (pgm) => {
    pgm.dropTable('activity_notes');
    pgm.dropColumn('stores', 'modules');
};
