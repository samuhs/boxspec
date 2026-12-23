# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: FastAPI | Repo: orders-api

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
- Authentication: Bearer JWT
- Relations: OrderService
- Business note: rejeita pedido sem estoque

### WatchOrder
- Protocol: gRPC

### OrderService
- Responsibility: valida estoque e calcula total
- Relations: stock-api GET /stock/{sku}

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
- orders-api WatchOrder: input not defined
- orders-api WatchOrder: output not defined
- orders-api WatchOrder: error responses not defined
- orders-api WatchOrder: authentication not defined
- stock-api -> orders-api: destination endpoint not defined
- stock-api -> orders-api: failure behavior not defined
