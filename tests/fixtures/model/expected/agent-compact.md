# Ranking
> Everything below is decided. For Open decisions, follow the policy at the end.

- Objective: ordenar ofertas para cada visita

## Systems

### ranker
Status: build | Stack: Python

#### Build
- **offer-ranker** | Type: model | Task: ordenar ofertas | Model type: own | Version: 2026-12-01 | Latency: 80 ms | Target cost: 0.002 USD
  - Input: user_id (string, required); offer_ids (string[], required)
  - Output: ranked_ids (string[], required)
  - Business note: usa só features já calculadas
- **POST /score** | Protocol: HTTP | Auth: API key | Serving: online | SLA: 80 ms | Fallback: devolver a lista sem rank | Relations: offer-ranker
  - Input: user_id (string, required)
  - Output: ranked_ids (string[], required)
  - Errors: 400 (pedido inválido)
  - Example: `POST /score` `{"user_id":"user-1"}` -> `{"ranked_ids":"abc"}`
  - Scenarios:
    - Given auth API key, When POST /score, Then ranked_ids
    - Given pedido inválido, When POST /score, Then 400
