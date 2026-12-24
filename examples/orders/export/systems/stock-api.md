# stock-api
> Everything below is decided. Ask only about "Open decisions".

Status: change | Project: Estoque | Kind: api | Stack: Go | Repo: stock-api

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
- Requirements: p95 100 ms
- Relations: StockCounter
- Custom field "Cache": nenhum, porque o saldo muda a cada venda

## Change
### StockCounter
- Responsibility: soma entradas e passa a descontar reservas
- Relations: stock-db (SQL)

## Do not modify
### stock-db
- Type: database
- Technology: MySQL
- Entities: entries; reservations
- Used by: StockCounter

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
