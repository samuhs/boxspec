# notifier
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: Node | Repo: notifier

## Build
### Sender
- Responsibility: envia o e-mail de cada evento
- Relations: sent-db; customers-db

### sent-db
- Type: database
- Technology: Redis
- Entities: sent_emails
- Used by: Sender
- Business note: evita enviar o mesmo e-mail duas vezes

## Do not modify
### order-events
Status: build | Owner: orders-api

### customers-db
Status: existing

## Contracts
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
