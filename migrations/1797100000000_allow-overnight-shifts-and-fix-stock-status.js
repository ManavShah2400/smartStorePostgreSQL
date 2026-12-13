/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

exports.up = (pgm) => {
    // A shift that ends "before" it starts runs past midnight, e.g. 18:00 to 02:00
    pgm.dropConstraint('schedules', 'chk_shift_time');
    pgm.addConstraint('schedules', 'chk_shift_time', 'CHECK (end_time <> start_time)');

    // Recalculate statuses saved by the old, wrong rule (see utlis/stockStatus.js)
    pgm.sql(`
        UPDATE store_inventory SET status = CASE
            WHEN COALESCE(quantity, 0) <= 0 THEN 'Out of Stock'
            WHEN quantity <= COALESCE(threshold, 0) THEN 'Low Stock'
            ELSE 'In Stock'
        END;
    `);
};

// Fails if overnight shifts exist by then: the old rule cannot hold them
exports.down = (pgm) => {
    pgm.dropConstraint('schedules', 'chk_shift_time');
    pgm.addConstraint('schedules', 'chk_shift_time', 'CHECK (end_time > start_time)');
};
