# Order payments
> Everything below is decided. Ask only about "Open decisions".

- Objective: cobrar o pedido no momento da compra

## Systems
### orders-api
Status: change | Stack: FastAPI | Repo: orders-api

### mailer
Status: build | Stack: Node

### payment-gateway
Status: existing
- Business note: serviço de terceiros, cobra por chamada

#### POST /charges
- Protocol: HTTP
- Input:
  - amount (integer, required): em centavos
  - card_token (string, required)
- Output: charge_id (string, required)
- Errors:
  - 402: cartão recusado
- Authentication: API key

## Relations
- orders-api OrderService -> payment-gateway POST /charges
- orders-api OrderService -> mailer POST /receipts
- mailer -> orders-api GET /orders/{id}

## Contracts
### orders-api OrderService -> payment-gateway POST /charges
- Protocol: HTTP
- Mode: sync
- Timeout: 5 s
- On failure: mantém o pedido como não pago
- Input:
  - amount (integer, required): em centavos
  - card_token (string, required)
- Output: charge_id (string, required)
- Errors:
  - 402: cartão recusado
- Authentication: API key

### orders-api OrderService -> mailer POST /receipts
- Protocol: HTTP
- Mode: async
- Input: order_id (string, required)

### mailer -> orders-api GET /orders/{id}
- Protocol: HTTP
- Mode: sync
- Output: status (string, required)
- Business note: usado pelo app publicado

## Open decisions
- orders-api GET /orders/{id}: input not defined
- mailer POST /receipts: output not defined
- mailer POST /receipts: error responses not defined
- mailer POST /receipts: authentication not defined
- orders-api OrderService -> mailer POST /receipts: failure behavior not defined
- mailer -> orders-api GET /orders/{id}: failure behavior not defined
