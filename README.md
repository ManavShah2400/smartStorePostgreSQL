# smartStorePostgreSQL

## Setup

```bash
npm install
npm run migrate up
npm start
```

Invoice scanning needs Python with boto3:

```bash
python3 -m venv Microservices/venv
Microservices/venv/bin/pip install -r Microservices/requirements.txt
```

Optional `.env` settings:

- `FRONTEND_URL`: where password reset links point (default `http://localhost:3000`)
- `PYTHON_BIN`: Python to use (default `Microservices/venv`, then `python3`)

## Deploy (Render + Neon)

The API runs on Render (free web service) and the database on Neon (free Postgres, no expiry).

1. **Database (Neon):** create a project at neon.tech, then copy its connection string
   (`postgresql://...neon.tech/neondb?sslmode=require`).
2. **API (Render):** New > Blueprint, pick this repo. `render.yaml` creates `smartstore-api`.
   Paste the Neon string into `DATABASE_URL` when asked. Migrations run on every start.
3. **Check:** open `https://<your-service>.onrender.com/health`, it should say `{"ok":true}`.
4. **Frontend (Netlify):** set `REACT_APP_API_URL` to the Render URL and redeploy.

Environment variables are listed in `.env.example`. `CORS_ORIGIN` must contain the Netlify URL
(comma-separate several). The free Render service sleeps after 15 minutes idle, so the first
request after a pause takes about a minute.

## Verifone POS sync

`pos-agent/` is a small program that runs on a PC on the store network. Every few minutes it reads the
Verifone Commander's XML reports (summary, departments, items, fuel, payments, hourly, price book) and
posts them to `POST /pos/ingest`. The dashboard's live card and the Daily / Monthly reports read from
the `pos_*` tables.

1. In SmartStore: Store Settings > POS Connection > Create agent key.
2. On the store PC: `cd pos-agent && npm install && cp .env.example .env`, put the key in `AGENT_KEY`.
3. Try it with sample data: `npm run backfill` (sends 60 days), then `npm run mock` (keeps today updating).
4. Real POS: set `MODE=live` and the Commander URL, user and password from your Verifone dealer.

Real Commander access must be enabled by your Verifone dealer. The report commands
(`pos-agent/src/commander.js`) and XML field paths (`pos-agent/src/parse.js`) still need checking
against your Commander's real output before live mode is trusted.

Endpoints: `GET /pos/:storeId/live`, `/daily?date=YYYY-MM-DD`, `/monthly?month=YYYY-MM` (Owner, Manager);
`GET|POST /pos/:storeId/agents`, `DELETE /pos/:storeId/agents/:id` (Owner).

## Scan Invoice (cost, suggested price, department, send to POS)

Inventory > Scan Invoice reads a vendor invoice (PDF, phone photo, or the distributor's CSV), shows every line with its
unit cost, current price, department and a suggested price, and on **Add to inventory** updates costs, prices,
departments and stock, optionally saves the invoice as an expense, and queues the new prices for the POS.

- Reading: `INVOICE_PARSER=claude` (default) sends the PDF/photo to Claude (`claude-opus-5-5`) and needs
  `ANTHROPIC_API_KEY`. `mock` returns a sample invoice so the screens can be tried without a key. CSV files are read
  locally. `textract` keeps the older AWS path (no UPCs).
- Suggested price = unit cost / (1 - department margin), rounded up to the next price ending in 9 cents.
  Margins are set per department on the same page (defaults are a starting point, change them).
- Matching: by UPC (leading zeros and check digit ignored), then by closest name. Name matches are shown for checking.
- POS: changed or new prices go to `pos_price_changes`. The store agent picks them up every poll
  (`GET /pos/agent/price-changes`) and reports back. `PRICE_PUSH=mock` marks them applied, `log` (default in live mode)
  only prints the XML, `live` writes to the Commander. **The Commander write command (`uPLUs`) and its XML are not
  confirmed**; check with your Verifone dealer before using `live`.

Endpoints: `POST /invoice-scan/:storeId` (file), `GET /invoice-scan/:storeId[/:id]`, `POST /invoice-scan/:storeId/:id/apply`,
`GET|POST|PUT|DELETE /invoice-scan/:storeId/departments[/:id]`, `GET /pos/:storeId/price-changes`,
`DELETE /pos/:storeId/price-changes/:id`, `POST /pos/:storeId/price-changes/:id/retry`.
