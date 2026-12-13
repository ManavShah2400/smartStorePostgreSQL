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
