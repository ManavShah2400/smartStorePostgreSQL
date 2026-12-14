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
