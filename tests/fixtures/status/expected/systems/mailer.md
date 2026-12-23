# mailer
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: Node

- Relations: orders-api GET /orders/{id}

## Build
### POST /receipts
- Protocol: HTTP
- Input: order_id (string, required)

## Already exists, do not modify
### orders-api GET /orders/{id}

## Contracts
### orders-api OrderService -> mailer POST /receipts
- Protocol: HTTP
- Mode: async
- Input: order_id (string, required)

### mailer -> orders-api GET /orders/{id}
- Protocol: HTTP
- Mode: sync
- Output: status (string, required)
- Business note: usado pelo app publicado
