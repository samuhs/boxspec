# Order events
> Everything below is decided. Ask only about "Open decisions".

- Objective: avisar o cliente a cada mudança do pedido

## Systems
### orders-api
Status: change | Stack: FastAPI | Repo: orders-api

### notifier
Status: build | Stack: Node | Repo: notifier

## Shared resources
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

### customers-db
Status: existing
- Type: database
- Technology: PostgreSQL
- Entities: customers
- Used by: notifier Sender

## Relations
- orders-api OrderService -> order-events
- order-events -> notifier Sender
- notifier Sender -> customers-db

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

### notifier Sender -> customers-db
- Protocol: SQL
- Business note: só leitura
- Type: database
- Technology: PostgreSQL
- Entities: customers

## Open decisions
- notifier Sender -> customers-db: failure behavior not defined
