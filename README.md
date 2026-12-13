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
