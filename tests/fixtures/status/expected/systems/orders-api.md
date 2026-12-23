# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: change | Stack: FastAPI | Repo: orders-api

## Build
### POST /orders/{id}/payment
- Protocol: HTTP
- Input: card_token (string, required)
- Errors:
  - 402: pagamento recusado
- Relations: OrderService

## Change
### OrderService
- Responsibility: muda o pedido para pago após a cobrança
- Relations: payment-gateway POST /charges; mailer POST /receipts

## Already exists, do not modify
### GET /orders/{id}
- Protocol: HTTP
- Output: status (string, required)
- Business note: usado pelo app publicado

### payment-gateway
Status: existing
- Business note: serviço de terceiros, cobra por chamada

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
