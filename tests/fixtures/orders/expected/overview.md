# Orders and stock
> Everything below is decided. Ask only about "Open decisions".

- Objective: vender pela web sem prometer produto que não existe
- Business note: o estoque físico é a fonte da verdade

## Systems
### orders-api
Status: build | Stack: FastAPI | Repo: orders-api

### stock-api
Status: build | Stack: Go | Repo: stock-api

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

### stock-api -> orders-api
- Protocol: webhook
- Mode: async
- Business note: avisa quando um produto volta ao estoque

## Open decisions
- stock-api -> orders-api: destination endpoint not defined
- stock-api -> orders-api: failure behavior not defined
