# shop-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Kind: api | Stack: TypeScript | Repo: shop-api

## Build
### POST /rank
- Protocol: HTTP
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Errors:
  - 502: ranker fora do ar
- Authentication: Bearer JWT
- Relations: ranker POST /score

## Contracts
### shop-api POST /rank -> ranker POST /score
- Protocol: HTTP/JSON
- Mode: sync
- Timeout: 80 ms
- On failure: devolve a lista sem rank
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Errors:
  - 400: pedido inválido
- Authentication: API key
- Serving: online
- SLA: 80 ms
- Fallback: devolver a lista sem rank
