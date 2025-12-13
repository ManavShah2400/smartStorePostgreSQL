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
    // Create schedules table
    pgm.createTable('schedules', {
        id: { type: 'serial', primaryKey: true },
        user_id: { type: 'integer', notNull: true, references: 'users(id)', onDelete: 'CASCADE' },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        role_in_store: { type: 'varchar(100)' },
        shift_date: { type: 'date', notNull: true },
        start_time: { type: 'time', notNull: true },
        end_time: { type: 'time', notNull: true },
        status: { type: 'varchar(50)', notNull: true, default: 'scheduled' },
        notes: { type: 'text' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });

    // Constraint: end_time must be after start_time
    pgm.addConstraint('schedules', 'chk_shift_time', 'CHECK (end_time > start_time)');

    // Optional: unique shift per user per store
    pgm.addConstraint('schedules', 'unique_user_shift', {
        unique: ['user_id', 'store_id', 'shift_date', 'start_time', 'end_time']
    });

    // Indexes to speed up queries
    pgm.createIndex('schedules', ['user_id', 'store_id']);
    pgm.createIndex('schedules', ['shift_date']);
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('schedules');
};
