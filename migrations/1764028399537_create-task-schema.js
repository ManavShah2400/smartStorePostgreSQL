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
    pgm.createTable('tasks', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        title: { type: 'varchar(255)', notNull: true },
        description: { type: 'text' },
        assignedTo: { type: 'integer', notNull: true, references: 'users(id)', onDelete: 'CASCADE' },
        assignedBy: { type: 'integer', notNull: true, references: 'users(id)', onDelete: 'CASCADE' },
        dueDate: { type: 'date', notNull: true },
        status: { type: 'varchar(50)', notNull: true, default: 'Pending' },
        priority: { type: 'varchar(50)', default: 'Low' },
        note: { type: 'varchar(100)' },
        is_personal: { type: 'boolean', notNull: true, default: false },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });

    pgm.addConstraint('tasks', 'unique_user_task', {
        unique: ['assignedTo', 'store_id', 'title']
    });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
exports.down = (pgm) => {
    pgm.dropTable('tasks');
};
