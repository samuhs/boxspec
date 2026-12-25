O projeto se chama Orders and stock e tem como objetivo vender pela web sem prometer produto que não existe. Como nota de negócio geral, o estoque físico é a fonte da verdade. O projeto contém dois sistemas: orders-api e stock-api.

O sistema orders-api pertence ao projeto Loja, tem status build, é do tipo api, usa a stack FastAPI e fica no repositório orders-api. Seus requisitos são p95 de 300 ms e disponibilidade de 99,9%. Como nota de negócio, ele atende só o canal web nesta fase.

Dentro do orders-api há três endpoints a construir, um componente de domínio e um banco de dados. O primeiro endpoint é POST /orders, usando protocolo HTTP, com autenticação Bearer JWT e requisito de p95 de 1,5 s. Sua entrada exige sku (string, obrigatório), quantity (integer, obrigatório, com nota mínimo 1) e aceita coupon (string, opcional). Sua saída retorna order_id (string, obrigatório). Os erros previstos são 409 (sem estoque), 422 (quantidade inválida) e 503 (estoque fora do ar). Ele se relaciona com o componente OrderService e tem a nota de negócio de que rejeita pedido sem estoque. Sua lógica segue este fluxo: primeiro consulta o estoque do sku; depois verifica se tem estoque; se sim, calcula o total, com o cupom, e grava o pedido; se não, responde 409.

O segundo endpoint do orders-api é GET /orders/{order_id}, usando protocolo HTTP e autenticação Bearer JWT. Sua entrada exige order_id (string, obrigatório) e sua saída retorna status (string, obrigatório, com nota recebido, pago ou cancelado). Ele se relaciona com orders-db via SQL. As respostas de erro de GET /orders/{order_id} ainda não estão definidas.

O terceiro endpoint do orders-api é GET /health, usando protocolo HTTP. Sua saída retorna status (string, obrigatório). Para esse endpoint, entrada, respostas de erro e autenticação não se aplicam.

O componente OrderService do orders-api é do tipo domain service, com a responsabilidade de validar estoque, calcular total e gravar o pedido. Ele se relaciona com orders-db via SQL e com o endpoint GET /stock/{sku} do stock-api.

O banco de dados orders-db do orders-api usa tecnologia PostgreSQL, contém as entidades orders e coupons e é usado por OrderService e por GET /orders/{order_id}.

O sistema stock-api pertence ao projeto Estoque, tem status change, é do tipo api, usa a stack Go e fica no repositório stock-api. Ele possui uma relação com orders-api.

Dentro do stock-api há um endpoint a construir, um componente a alterar e um banco de dados existente que não deve ser modificado. O endpoint é GET /stock/{sku}, usando protocolo HTTP, com autenticação por API key e requisito de p95 de 100 ms. Sua entrada exige sku (string, obrigatório). Sua saída retorna sku (string, obrigatório) e available (integer, obrigatório, com nota de que já desconta as reservas). O erro previsto é 404 (sku desconhecido). Ele se relaciona com o componente StockCounter e possui um campo personalizado chamado Cache cujo valor é nenhum, porque o saldo muda a cada venda.

O componente StockCounter do stock-api está marcado para alteração e tem a responsabilidade de somar entradas e passar a descontar reservas. Ele se relaciona com stock-db via SQL.

O banco de dados stock-db do stock-api é existente e não deve ser modificado, usa tecnologia MySQL, contém as entidades entries e reservations e é usado por StockCounter.

Existem duas relações de integração entre os sistemas. A primeira é do OrderService do orders-api para GET /stock/{sku} do stock-api. Ela usa protocolo HTTP/JSON, modo síncrono, timeout de 1 s e comportamento em caso de falha de recusar o pedido com 503. Como nota de negócio, consulta um sku por vez. O contrato repete a entrada sku (string, obrigatório), a saída sku (string, obrigatório) e available (integer, obrigatório, já desconta as reservas), o erro 404 (sku desconhecido), autenticação por API key, requisito p95 de 100 ms e o campo personalizado Cache com valor nenhum, porque o saldo muda a cada venda. Os cenários de integração definidos são: sku com estoque resulta em pedido criado; stock-api fora do ar resulta em pedido recusado com 503.

A segunda relação é do stock-api para o orders-api. Ela usa protocolo webhook, modo assíncrono, nota de negócio avisar quando um produto volta ao estoque e requisitos p95 de 300 ms e disponibilidade de 99,9%. O endpoint de destino dessa relação não está definido, o comportamento em caso de falha não está definido e há uma dúvida do autor sobre se avisa também quando a volta vem de um pedido cancelado.
