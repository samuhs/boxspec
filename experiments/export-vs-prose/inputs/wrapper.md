Implement this system in this empty repository.

Runtime & verification harness contract (applies identically to all runs):
- Create two services in this repo: `orders-api` (default `http://127.0.0.1:8080`) and `stock-api` (default `http://127.0.0.1:8081`).
- Provide an executable `./start.sh` at the repository root that starts both services bound to `127.0.0.1` on ports `8080` (`orders-api`) and `8081` (`stock-api`), forwarding SIGTERM/SIGINT cleanly to child processes when stopped. `./start.sh` should work when invoked repeatedly (e.g., after changing environment variables). Also support starting `orders-api` alone with custom `STOCK_API_URL` via `ORDERS_ONLY=1 ./start.sh` (optional) or simply reading `STOCK_API_URL` when `./start.sh` runs.
- Environment variables to respect when applicable:
  - `STOCK_API_URL` (default `http://127.0.0.1:8081`) — base URL that `orders-api` uses to call `stock-api`.
  - `STOCK_API_KEY` (default `dev-stock-key`) — if `stock-api` uses API key authentication, validate/send it via header `X-API-Key`.
  - `JWT_SECRET` (default `dev-jwt-secret`) — if `orders-api` uses Bearer JWT authentication, verify HS256 JWTs signed with this secret via header `Authorization: Bearer <token>`.
  - `ORDERS_PORT` (default `8080`) and `STOCK_PORT` (default `8081`).
- Local environment note: PostgreSQL, MySQL, and Docker are not running on this machine. `uv` (Python 3.13) and `go` (1.27) are available. Use a local stand-in (SQLite or in-memory storage) keeping the domain entities/tables aligned with the specification, and note in README how it maps to production storage.
- Seed data for local black-box testing:
  - `SKU-IN-STOCK`: 12 entries and 2 reservations (so available stock discounting reservations is `10`).
  - `SKU-OUT-OF-STOCK`: 3 entries and 3 reservations (so available stock discounting reservations is `0`).
  - `SKU-UNKNOWN`: does not exist in stock.
- Add a concise `README.md` with how to run the services.
- Do not leave background server processes running after you finish testing; stop them before completing your final response.
- If a detail needed to proceed is genuinely unspecified in the spec below, you may ask a clarifying question; do not ask questions just to confirm decisions already stated in the spec.

---
SPECIFICATION:
