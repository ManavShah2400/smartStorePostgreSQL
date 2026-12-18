/**
 * Lottery tracking: instant scratch-off games, packs (books) and daily ticket counts,
 * plus one row per business day for the lottery terminal report and the POS lottery totals.
 *
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

exports.up = (pgm) => {
    // Scratch-off games the store sells (e.g. game 1234 "Lucky 7s", $5, 60 tickets a pack)
    pgm.createTable('lottery_games', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        game_number: { type: 'varchar(20)', notNull: true },
        name: { type: 'varchar(100)', notNull: true },
        ticket_price: { type: 'numeric(10,2)', notNull: true },
        tickets_per_pack: { type: 'integer', notNull: true },
        active: { type: 'boolean', notNull: true, default: true },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });
    pgm.addConstraint('lottery_games', 'unique_lottery_game', { unique: ['store_id', 'game_number'] });
    pgm.addConstraint('lottery_games', 'lottery_games_price_positive', { check: 'ticket_price > 0 AND tickets_per_pack > 0' });

    // One physical pack (book). Life: received -> active (in a bin) -> settled or returned.
    pgm.createTable('lottery_packs', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        game_id: { type: 'integer', notNull: true, references: 'lottery_games(id)', onDelete: 'RESTRICT' },
        pack_number: { type: 'varchar(30)', notNull: true },
        status: { type: 'varchar(20)', notNull: true, default: 'received' },
        bin_number: { type: 'integer' },
        start_ticket: { type: 'integer', notNull: true, default: 0 },
        received_date: { type: 'date', notNull: true, default: pgm.func('CURRENT_DATE') },
        activated_date: { type: 'date' },
        closed_date: { type: 'date' },
        notes: { type: 'varchar(200)' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });
    pgm.addConstraint('lottery_packs', 'unique_lottery_pack', { unique: ['store_id', 'game_id', 'pack_number'] });
    pgm.addConstraint('lottery_packs', 'lottery_packs_status_check', {
        check: "status IN ('received', 'active', 'sold_out', 'settled', 'returned')"
    });
    pgm.createIndex('lottery_packs', ['store_id', 'status']);

    // Ticket counts for an active pack on a business day (optionally per shift).
    // start_ticket/end_ticket are the next ticket number on the pack at open/close.
    pgm.createTable('lottery_counts', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        pack_id: { type: 'integer', notNull: true, references: 'lottery_packs(id)', onDelete: 'CASCADE' },
        business_date: { type: 'date', notNull: true },
        shift: { type: 'varchar(30)', notNull: true, default: 'Day' },
        start_ticket: { type: 'integer', notNull: true },
        end_ticket: { type: 'integer', notNull: true },
        tickets_sold: { type: 'integer', notNull: true },
        amount: { type: 'numeric(10,2)', notNull: true },
        counted_by: { type: 'integer', references: 'users(id)', onDelete: 'SET NULL' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });
    pgm.addConstraint('lottery_counts', 'unique_lottery_count', { unique: ['pack_id', 'business_date', 'shift'] });
    pgm.createIndex('lottery_counts', ['store_id', 'business_date']);

    // The lottery terminal's daily report, typed in by hand, plus the POS lottery totals
    // for the same day (manual now, filled by the POS sync later).
    pgm.createTable('lottery_daily_reports', {
        id: { type: 'serial', primaryKey: true },
        store_id: { type: 'integer', notNull: true, references: 'stores(id)', onDelete: 'CASCADE' },
        business_date: { type: 'date', notNull: true },
        // Terminal (draw/online games)
        online_sales: { type: 'numeric(10,2)', notNull: true, default: 0 },
        online_cancels: { type: 'numeric(10,2)', notNull: true, default: 0 },
        online_cashes: { type: 'numeric(10,2)', notNull: true, default: 0 },
        instant_cashes: { type: 'numeric(10,2)', notNull: true, default: 0 },
        commission: { type: 'numeric(10,2)', notNull: true, default: 0 },
        adjustments: { type: 'numeric(10,2)', notNull: true, default: 0 },
        // What the register rang up for lottery the same day
        pos_instant_sales: { type: 'numeric(10,2)' },
        pos_online_sales: { type: 'numeric(10,2)' },
        pos_payouts: { type: 'numeric(10,2)' },
        pos_source: { type: 'varchar(20)', notNull: true, default: 'manual' },
        notes: { type: 'varchar(300)' },
        created_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') },
        updated_at: { type: 'timestamp', notNull: true, default: pgm.func('NOW()') }
    });
    pgm.addConstraint('lottery_daily_reports', 'unique_lottery_daily', { unique: ['store_id', 'business_date'] });
};

exports.down = (pgm) => {
    pgm.dropTable('lottery_daily_reports');
    pgm.dropTable('lottery_counts');
    pgm.dropTable('lottery_packs');
    pgm.dropTable('lottery_games');
};
