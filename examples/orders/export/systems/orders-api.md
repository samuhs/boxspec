# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Project: Loja | Kind: api | Stack: FastAPI | Repo: orders-api
Requirements: p95 300 ms; disponibilidade 99,9%

- Business note: atende só o canal web nesta fase

## Build
### POST /orders
- Protocol: HTTP
- Input:
  - sku (string, required)
  - quantity (integer, required): mínimo 1
  - coupon (string, optional)
- Output: order_id (string, required)
- Errors:
  - 409: sem estoque
  - 422: quantidade inválida
  - 503: estoque fora do ar
- Authentication: Bearer JWT
- Requirements: p95 1,5 s
- Relations: OrderService
- Business note: rejeita pedido sem estoque
- Logic:
  1. consulta o estoque do sku
  2. tem estoque?
     - sim:
       1. calcula o total, com o cupom, e grava o pedido
     - não:
       1. responde 409

### GET /orders/{order_id}
- Protocol: HTTP
- Input: order_id (string, required)
- Output:
  - status (string, required): recebido, pago ou cancelado
- Authentication: Bearer JWT
- Relations: orders-db (SQL)

### GET /health
- Protocol: HTTP
- Output: status (string, required)
- Not applicable: input; error responses; authentication

### OrderService
- Kind: domain service
- Responsibility: valida estoque, calcula total e grava o pedido
- Relations: orders-db (SQL); stock-api GET /stock/{sku}

### orders-db
- Type: database
- Technology: PostgreSQL
- Entities: orders; coupons
- Used by: OrderService; GET /orders/{order_id}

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
- orders-api GET /orders/{order_id}: error responses not defined
- stock-api -> orders-api: destination endpoint not defined
- stock-api -> orders-api: failure behavior not defined
- Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?
