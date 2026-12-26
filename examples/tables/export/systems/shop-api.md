# shop-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: Go

- Relations: orders

## Build
### shop-db
Status: build | Owner: shop-api
- Type: database
- Technology: PostgreSQL
- Entities: orders; customers

### orders
Status: build | Owner: shop-db
- Type: table
- Columns: order_id (string, PK), customer_id (string, FK), total (number, none)
- Source: database: postgres: shop.orders
- Used by: shop-api

## Contracts
### shop-api -> orders
- Protocol: SQL
- On failure: devolve 503
- Type: table
- Columns: order_id (string, PK), customer_id (string, FK), total (number, none)
- Source: database: postgres: shop.orders
