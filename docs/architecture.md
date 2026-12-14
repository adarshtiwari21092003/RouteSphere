# Architecture

```mermaid
flowchart LR
 Browser --> Next[Next.js UI]
 Next --> API[Express REST API]
 API --> DB[(PostgreSQL)]
 API --> Redis[(Redis)]
 API --> GPS[FastAPI Tracking]
 API --> Route[FastAPI Route Optimizer]
 API -. planned .-> AI[AI orchestration and retrieval]
```

PostgreSQL is intended as the system of record. GPS events must be ordered by recorded device timestamp, not arrival time. The included tracking service uses process memory and requires durable persistence before production.
