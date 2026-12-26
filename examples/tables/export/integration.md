# Shop tables: integration
> Everything below is decided. Ask only about "Open decisions".

- Objective: mostrar pedidos e clientes, com uma tabela no warehouse e outra sem dono

## Systems
### shop-api
Status: build | Stack: Go

## Shared resources
### orders
Status: build | Owner: shop-db
- Type: table
- Columns: order_id (string, PK), customer_id (string, FK), total (number, none)
- Source: database: postgres: shop.orders
- Used by: shop-api

## Integrations
### shop-api -> orders
- Protocol: SQL
- On failure: devolve 503
- Type: table
- Columns: order_id (string, PK), customer_id (string, FK), total (number, none)
- Source: database: postgres: shop.orders
