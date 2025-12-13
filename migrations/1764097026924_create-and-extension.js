/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
/* eslint-disable camelcase */

exports.up = async (pgm) => {
  // 1️⃣ Enable extensions (idempotent)
  pgm.createExtension("pg_trgm", { ifNotExists: true });
  pgm.createExtension("fuzzystrmatch", { ifNotExists: true });

  // 2️⃣ Fuzzy indexes
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_store_item_name_trgm
    ON store_inventory
    USING GIN (store_item_name gin_trgm_ops);
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_store_inventory_sku_trgm
    ON store_inventory
    USING GIN (store_item_sku gin_trgm_ops);
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_items_name_trgm
    ON items
    USING GIN (name gin_trgm_ops);
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS idx_items_sku_trgm
    ON items
    USING GIN (sku gin_trgm_ops);
  `);
};

exports.down = async (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS idx_store_item_name_trgm`);
  pgm.sql(`DROP INDEX IF EXISTS idx_store_inventory_sku_trgm`);
  pgm.sql(`DROP INDEX IF EXISTS idx_items_name_trgm`);
  pgm.sql(`DROP INDEX IF EXISTS idx_items_sku_trgm`);

  // I’m NOT dropping extensions automatically.
  // You only remove them manually if you WANT to.
};