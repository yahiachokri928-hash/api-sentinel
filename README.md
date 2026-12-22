# API Sentinel

Real-time API uptime monitoring, dynamic latency anomaly detection, incident lifecycle tracking, and containerized k6 load testing platform.

## Architecture

```text
Angular 21 Dashboard (Chart.js + Socket.IO, :4200)
          |  REST + WebSocket
          v
Express + TypeScript Backend (:5000) <---- Redis Pub/Sub ----> BullMQ Worker
   |           |               |                                 |
   v           v               v                                 v
MongoDB      Redis       Docker grafana/k6                   Mailpit Alerts
                         (spawn, shell: false)
                               |
                               v
                   Target Demo API (:4000)
                   /healthy  /slow  /flaky
```

## Key Features

- **Scheduled Uptime Monitoring:** Recurring health checks via BullMQ + Redis with configurable HTTP method, expected status, interval, timeout, and failure threshold.
- **Incident Lifecycle & Anomaly Detection:** Automatic `DOWN` and `HIGH_LATENCY` incident opening/resolution with duration tracking and Mailpit email alerts.
- **Real-Time Live Updates:** Worker publishes `check:completed` and `incident:updated`, and the backend publishes `k6:finished` over Redis Pub/Sub to Socket.IO clients.
- **Containerized k6 Load Testing:** Runs `grafana/k6` in Docker via `child_process.spawn` (`shell: false`) with read-only script mounting (`:ro`), safety timeout, and a max concurrency cap of 2 runs (`429` when exceeded). Outputs `avg`, `min`, `max`, `p50`, `p95`, `p99`, `rps`, `totalRequests`, and `errorRate`.
- **Input & Network Safety:** Zod request validation and SSRF protection blocking cloud metadata targets such as `169.254.169.254` (HTTP `400`).
- **Angular 21 Dark Dashboard:** Built with standalone components, signals, lazy-loaded routes (`Overview`, `Monitor Detail`, `Incidents`, `Load Testing`), live toast notifications, and Chart.js visualizations.

## Verified k6 Benchmarks

Measured locally against `target-demo-api` (`10 VUs`, `5s` duration):

| Endpoint | Requests | RPS | Error % | Avg | p50 | p95 | p99 |
|---|---:|---:|---:|---:|---:|---:|---:|
| `/healthy` | 490 | 97.41 | 0% | 1.95 ms | 1.71 ms | 3.32 ms | 8.01 ms |
| `/slow` (250 ms delay) | 140 | 27.95 | 0% | 256.69 ms | 257.1 ms | 258.03 ms | 258.38 ms |
| `/healthy` (re-run) | 490 | 97.70 | 0% | 1.71 ms | 1.63 ms | 2.57 ms | 3.16 ms |
| `/slow` (1200 ms default) | 40 | 7.60 | 0% | 1,211.04 ms | 1,210.49 ms | 1,218.5 ms | 1,218.95 ms |

## Repository Structure

```text
api-sentinel/
|-- backend/            # Express, TypeScript, Mongoose, BullMQ, Socket.IO, k6Service
|-- frontend/           # Angular 21, signals, Chart.js, socket.io-client
|-- k6/                 # k6 load-test script with strict JSON handleSummary
|-- target-demo-api/    # Local demo API (/healthy, /slow, /flaky, /admin/*)
`-- docker-compose.yml  # Infrastructure services (MongoDB, Redis, Mailpit)
```

## API Overview

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Check backend, MongoDB, and Redis status |
| `GET` / `POST` | `/api/monitors` | List or create/schedule monitors |
| `GET` / `PATCH` / `DELETE` | `/api/monitors/:id` | Read, update, or remove a monitor |
| `PATCH` | `/api/monitors/:id/toggle` | Pause or resume monitoring |
| `POST` | `/api/monitors/:id/check` | Queue an immediate manual check |
| `GET` | `/api/monitors/:id/checks` | Fetch recent check results |
| `GET` | `/api/incidents` | List incidents (filters: `status`, `type`, `monitorId`, `limit`) |
| `GET` / `POST` | `/api/load-tests` | List benchmark runs or launch a k6 run (`202 Accepted`) |
| `GET` / `DELETE` | `/api/load-tests/:id` | Fetch or delete a completed/failed run |

## Quick Start (Local)

Prerequisites: Node.js, npm, and Docker Desktop (with `grafana/k6` image).

1. Start infrastructure services:
   ```powershell
   docker compose up -d
   docker pull grafana/k6
   ```
2. Start the backend API (`:5000`), worker, demo target API (`:4000`), and Angular dashboard (`:4200`) in separate terminals:
   ```powershell
   # Terminal 1 - Backend API
   cd backend; npm run dev

   # Terminal 2 - BullMQ Worker
   cd backend; npm run worker

   # Terminal 3 - Target Demo API
   cd target-demo-api; npm run dev

   # Terminal 4 - Frontend Dashboard
   cd frontend; npm start
   ```
3. Open `http://localhost:4200` and verify `Live Stream Active` in the sidebar.

## Security Test Example

```powershell
'{"targetUrl":"http://169.254.169.254/latest/meta-data/","vus":5,"durationSec":5}' |
  curl.exe -s -w "`nHTTP:%{http_code}`n" -X POST -H "Content-Type: application/json" `
  --data-binary "@-" http://127.0.0.1:5000/api/load-tests
# Returns HTTP:400 (blocked by SSRF policy)
```
