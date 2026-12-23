# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: change | Stack: FastAPI | Repo: orders-api

## Build
### order-events
Status: build | Owner: orders-api
- Type: queue
- Technology: RabbitMQ
- Topic "order.created":
  - order_id (string, required)
  - total (integer, required): em centavos
- Topic "order.canceled": order_id (string, required), reason (string, optional)
- Relations: notifier Sender
- Used by: orders-api OrderService; notifier Sender
- Business note: um evento pode chegar mais de uma vez

## Change
### OrderService
- Responsibility: grava o pedido e publica o evento
- Relations: orders-db (SQL); order-events

## Already exists, do not modify
### orders-db
- Type: database
- Technology: PostgreSQL
- Entities: orders; order_items
- Used by: OrderService

## Contracts
### orders-api OrderService -> order-events
- Protocol: AMQP
- Mode: async
- On failure: tenta de novo por 1 h
- Type: queue
- Technology: RabbitMQ
- Topic "order.created":
  - order_id (string, required)
  - total (integer, required): em centavos
- Topic "order.canceled": order_id (string, required), reason (string, optional)
- Business note: um evento pode chegar mais de uma vez

### order-events -> notifier Sender
- Protocol: AMQP
- Mode: async
- On failure: devolve o evento para a fila
- Type: queue
- Technology: RabbitMQ
- Topic "order.created":
  - order_id (string, required)
  - total (integer, required): em centavos
- Topic "order.canceled": order_id (string, required), reason (string, optional)
- Business note: um evento pode chegar mais de uma vez
- Responsibility: envia o e-mail de cada evento
