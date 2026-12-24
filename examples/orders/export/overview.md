# Orders and stock
> Everything below is decided. Ask only about "Open decisions".

- Objective: vender pela web sem prometer produto que não existe
- Business note: o estoque físico é a fonte da verdade

## Systems
### orders-api
Status: build | Project: Loja | Kind: api | Stack: FastAPI | Repo: orders-api
Requirements: p95 300 ms; disponibilidade 99,9%

### stock-api
Status: change | Project: Estoque | Kind: api | Stack: Go | Repo: stock-api

## Relations
- orders-api OrderService -> stock-api GET /stock/{sku}
- stock-api -> orders-api

## Contracts
### orders-api OrderService -> stock-api GET /stock/{sku}
- Protocol: HTTP/JSON
- Mode: sync
- Timeout: 1 s
- On failure: recusa o pedido com 503
- Business note: consulta um sku por vez
- Input: sku (string, required)
- Output:
  - sku (string, required)
  - available (integer, required): já desconta as reservas
- Errors:
  - 404: sku desconhecido
- Authentication: API key
- Requirements: p95 100 ms
- Custom field "Cache": nenhum, porque o saldo muda a cada venda

### stock-api -> orders-api
- Protocol: webhook
- Mode: async
- Business note: avisa quando um produto volta ao estoque
- Requirements: p95 300 ms; disponibilidade 99,9%

## Open decisions
- stock-api -> orders-api: destination endpoint not defined
- stock-api -> orders-api: failure behavior not defined
- Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?
