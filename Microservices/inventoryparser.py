import csv
import io
import json
import sys
import time
import re

def process_and_output_inventory(csv_data_string: str):
    try:
        csvfile = io.StringIO(csv_data_string)
        reader = csv.DictReader(csvfile)
    except Exception as e:
        return False, json.dumps({"error": f"Failed to read CSV: {e}"})

    cleaned_items = []

    for row in reader:
        try:
            # Raw CSV fields
            sku = str(row.get('ItemSKU', '')).strip()
            plu = str(row.get('ItemPLU', '')).strip()
            name = str(row.get('ItemName', '')).strip()
            price = str(row.get('ItemPrice', '')).strip()
            sellPrice = str(row.get('ItemSellPrice', '')).strip()
            size = str(row.get('SizeName', '')).strip()

            # Skip useless lines
            if not sku or not name:
                continue

            # Clean numeric price
            cleaned_sellPrice_str = re.sub(r'[^\d\.]', '', sellPrice)
            cleaned_price_str = re.sub(r'[^\d\.]', '', price)
            try:
                sell_price = float(cleaned_sellPrice_str)
                cost_price = float(cleaned_price_str)
            except:
                cost_price = 0.0
                sell_price = 0.0

            # Build item object matching Postgres schema
            item_doc = {
                "name": name,
                "sku": sku,
                "plu": plu,  # You can change later if your POS has true PLUs
                "package_size": size if size else None,
                "cost_price": cost_price,
                "sell_price": sell_price,
                "brand": None,      # Expand later
                "category": None    # Expand later
            }

            cleaned_items.append(item_doc)

        except Exception as e:
            return False, json.dumps({"error": f"Row processing error: {e}"})

    return True, json.dumps(cleaned_items)

if __name__ == "__main__":
    csv_data = sys.stdin.read()
    success, result = process_and_output_inventory(csv_data)
    print(result)
    if not success:
        sys.exit(1)
