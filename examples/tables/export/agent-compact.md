# Shop tables
> Everything below is decided. For Open decisions, follow the policy at the end.

- Objective: mostrar pedidos e clientes, com uma tabela no warehouse e outra sem dono

## Systems

### shop-api
Status: build | Stack: Go
Relations: orders

## Shared resources
### shop-db
Status: build | Owner: shop-api
**shop-db** | Type: database | Technology: PostgreSQL | Entities: orders; customers

### orders
Status: build | Owner: shop-db
**orders** | Type: table | Source: database: postgres: shop.orders | Used by: shop-api
  - Columns: order_id (string, PK); customer_id (string, FK); total (number, none)

### events
Status: build
**events** | Type: table | Source: warehouse: bigquery: shop.analytics.events
  - Columns: event_id (string, PK); payload (json, none)

## Integrations
- **shop-api -> orders** | Protocol: SQL | On failure: devolve 503 | Contract: see `orders` above (do not duplicate)
