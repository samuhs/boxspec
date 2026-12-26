# ranker
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: Python

## Build
### offer-ranker
- Type: model
- Task: ordenar ofertas
- Model type: own
- Version: 2026-12-01
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Latency: 80 ms
- Target cost: 0.002 USD
- Business note: usa só features já calculadas

### POST /score
- Protocol: HTTP
- Input: user_id (string, required)
- Output: ranked_ids (string[], required)
- Errors:
  - 400: pedido inválido
- Authentication: API key
- Serving: online
- SLA: 80 ms
- Fallback: devolver a lista sem rank
- Relations: offer-ranker
