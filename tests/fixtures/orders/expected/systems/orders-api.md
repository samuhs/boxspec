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
- Business note: rejeita pedido sem estoque

### WatchOrder
- Protocol: gRPC

### OrderService
- Responsibility: valida estoque e calcula total
