# stock-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: Go | Repo: stock-api

- Relations: orders-api

## Build
### GET /stock/{sku}
- Protocol: HTTP
- Input: sku (string, required)
- Output:
  - sku (string, required)
  - available (integer, required): já desconta as reservas
- Errors:
  - 404: sku desconhecido
- Authentication: API key
- Relations: StockCounter

### StockCounter
- Responsibility: soma entradas e desconta reservas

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
