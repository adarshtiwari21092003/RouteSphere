# RouteSphere

A logistics platform assessment starter with a polished responsive dashboard, Express API, PostgreSQL/Prisma schema, Redis infrastructure, FastAPI GPS ingestion and a route-optimization baseline.

## Run on Windows PowerShell

```powershell
Set-Location "$HOME\Downloads\RouteSphere"
Copy-Item .env.example .env
npm install
docker compose -f infra\docker-compose.yml up -d
npm run dev
```

Open http://localhost:3000 and http://localhost:4000/health.

## Python services

In separate PowerShell windows:

```powershell
Set-Location "$HOME\Downloads\RouteSphere\services\tracking"
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

```powershell
Set-Location "$HOME\Downloads\RouteSphere\services\route-optimizer"
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8001
```

## Honest scope notes

The dashboard uses illustrative sample metrics and map graphics. Its create-shipment interaction is local demo state. The Express API currently exposes a basic health route and in-memory demo shipment endpoints. GPS tracking uses in-memory storage, but demonstrates coordinate validation, event deduplication and recorded-time ordering. The optimizer is a nearest-neighbour distance baseline, not a road-network optimizer. No external map provider, notification provider, shipping-label service or LLM is called.

This package is a runnable foundation, not a fully production-complete implementation of all 15 assessments. The full roadmap is in `docs/assessment-matrix.md`. Do not use development credentials or in-memory data storage for production.
