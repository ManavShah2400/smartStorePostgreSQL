/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
exports.shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
/* eslint-disable camelcase */

/* eslint-disable camelcase */

exports.up = async (pgm) => {
  pgm.sql(`
    CREATE OR REPLACE FUNCTION match_invoice_items(
      p_store_id INT,
      p_invoice_items JSONB
    ) RETURNS JSONB AS $$
    DECLARE
      result JSONB := '[]'::JSONB;
      invoice_item JSONB;
      matched_item JSONB;
      match_type TEXT;
      confidence NUMERIC;
      invoice_name TEXT;
      invoice_plu TEXT;
      invoice_size NUMERIC;
      master_item RECORD;
      master_size NUMERIC;
      top_matches JSONB := '[]'::JSONB;
      
      -- Temporary variables for safe parsing
      clean_size_text TEXT; 

    BEGIN
      FOR invoice_item IN SELECT * FROM jsonb_array_elements(p_invoice_items)
      LOOP
        matched_item := NULL;
        match_type := 'None';
        confidence := 0;

        invoice_name := lower(trim(coalesce(invoice_item->>'item_name')));

        invoice_plu := lower(trim(coalesce(invoice_item->>'PLU Code', invoice_item->>'plu_code')));
        invoice_size := NULL;

        -- Convert invoice size to ml safely (supports "Size" or "size")
        IF (invoice_item ? 'Size' OR invoice_item ? 'size') THEN
          clean_size_text := regexp_replace(
          coalesce(invoice_item->>'Size', invoice_item->>'size'),
            '[^0-9.]',
            '',
            'g'
          );

          IF clean_size_text <> '' THEN
            invoice_size := clean_size_text::NUMERIC;

            IF coalesce(invoice_item->>'Size', invoice_item->>'size') ILIKE '%l%'
              OR coalesce(invoice_item->>'Size', invoice_item->>'size') ILIKE '%lt%' THEN
              invoice_size := invoice_size * 1000;
            ELSIF coalesce(invoice_item->>'Size', invoice_item->>'size') ILIKE '%oz%' THEN
              invoice_size := invoice_size * 29.5735;
            END IF;
          END IF;
        END IF;

        -- 1️⃣ Exact PLU match
        IF invoice_plu IS NOT NULL AND invoice_plu <> '' THEN
          SELECT row_to_json(s) INTO matched_item
          FROM store_inventory s
          WHERE s.store_id = p_store_id
            AND lower(s.store_item_sku) = invoice_plu
          LIMIT 1;

          IF matched_item IS NOT NULL THEN
            match_type := 'PLU';
            confidence := 1.0;
          END IF;
        END IF;

        -- 2️⃣ Exact name + size match
        IF matched_item IS NULL THEN
          FOR master_item IN
            SELECT *
            FROM store_inventory
            WHERE store_id = p_store_id
          LOOP
            master_size := NULL;
            
            -- Convert master item size to ml safely (Fixes the EPIPE error source)
            IF master_item.package_size IS NOT NULL THEN
              -- Safely extract numeric part, checking for empty string result
              clean_size_text := regexp_replace(master_item.package_size, '[^0-9.]', '', 'g');
              
              IF clean_size_text <> '' THEN
                  master_size := clean_size_text::NUMERIC;
                  
                  IF master_item.package_size ILIKE '%l%' OR master_item.package_size ILIKE '%lt%' THEN
                    master_size := master_size * 1000;
                  ELSIF master_item.package_size ILIKE '%oz%' THEN
                    master_size := master_size * 29.5735;
                  END IF;
              END IF;
            END IF;

            IF lower(master_item.store_item_name) = invoice_name
               AND (invoice_size IS NULL OR master_size IS NULL OR abs(master_size - invoice_size) <= 50) THEN
              matched_item := row_to_json(master_item);
              match_type := 'Name+Size';
              confidence := 0.95;
              EXIT;
            END IF;
          END LOOP;
        END IF;

        -- 3️⃣ Fuzzy match (top 5)
        IF matched_item IS NULL THEN
          -- NOTE: This step assumes you have the pg_trgm extension enabled in your DB
          FOR master_item IN
            SELECT *, similarity(lower(store_item_name), invoice_name) AS sim
            FROM store_inventory
            WHERE store_id = p_store_id
            ORDER BY sim DESC
            LIMIT 5
          LOOP
            IF master_item.sim >= 0.3 THEN
              top_matches := top_matches || jsonb_build_object(
                'itemId', master_item.id,
                'name', master_item.store_item_name,
                'sku', master_item.store_item_sku,
                'size', master_item.package_size,
                'cost_price', master_item.cost_price,
                'rating', round(master_item.sim::NUMERIC, 2)
              );
            END IF;
          END LOOP;

          IF jsonb_array_length(top_matches) > 0 THEN
            matched_item := top_matches->0;
            match_type := 'Fuzzy';
            confidence := COALESCE((matched_item->>'rating')::NUMERIC, 0.6);
          END IF;
        END IF;

        result := result || jsonb_build_object(
          'invoice_item', invoice_item,
          'matched_item', matched_item,
          'match_type', match_type,
          'confidence', confidence,
          'fuzzy_options', top_matches
        );

        top_matches := '[]'::JSONB;
      END LOOP;

      RETURN result;
    END;
    $$ LANGUAGE plpgsql;
  `);
};

exports.down = async (pgm) => {
  pgm.sql(`DROP FUNCTION IF EXISTS match_invoice_items(INT, JSONB);`);
};  