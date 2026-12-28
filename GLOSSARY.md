# Open BoxSpec

Desenho de sistemas em caixas e setas que vira texto pronto para agentes de desenvolvimento. Os termos ficam em inglês porque são os mesmos usados no export.

## Language

### Desenho

**Diagram**:
O conjunto de sistemas, itens e relações de um trabalho, visto em uma única tela. Pode ter partes de mais de um **project**. O `diagramKind` diz se é um desenho de arquitetura ou de experimento; ausente, é arquitetura.
_Avoid_: Canvas (é a tela de edição), board

**Experiment**:
Um desenho com `diagramKind: "experiment"`. As caixas ficam em `elements` e descrevem hipótese, premissas, dados, baseline, variantes, métricas, protocolo, critério de decisão e resultado. Há um experimento por desenho.
_Avoid_: pipeline, architecture diagram

**System**:
Uma unidade que roda sozinha, como uma API, um worker ou um front. Dois systems podem viver no mesmo repositório, e um serviço de terceiros também é um system.
_Avoid_: Repositório, projeto, serviço, externo

**Project**:
Um nome que diz de que projeto é cada system, shared resource e shape. Um item é do project do seu system. Na tela, é uma moldura em volta do que é dele. Um repositório pode ter mais de um project, e um diagram também.
_Avoid_: Grupo, área, pasta, repositório, diagram

**Kind**:
O que um system ou componente é, nas palavras do autor, como api, worker ou dag. Não é o tipo do elemento, que diz se ele é um system, um endpoint, um componente ou outra parte do desenho.
_Avoid_: Tipo, type, categoria

**Tool**:
Uma função que um system oferece para um agente de IA chamar.
_Avoid_: Ferramenta, plugin

**Model**:
Um modelo de Machine Learning dentro de um system. Diz a tarefa, se é próprio ou uma API, a versão, a entrada e a saída tipadas e a latência e o custo alvo. No arquivo, o `type` é `model`.
Exemplo: `{ "type": "model", "name": "offer-ranker", "task": "ordenar ofertas", "modelType": "own", "version": "2026-12-01" }`.
_Avoid_: kind de system, component genérico

**Inference endpoint**:
O `endpoint` de sempre, ligado a um Model por uma relation. Diz se serve online ou em batch (`serving`), o SLA e o fallback. Sem essa relation, esses campos são erro.
Exemplo: `{ "type": "endpoint", "name": "POST /score", "serving": "online", "sla": "80 ms", "fallback": "devolver a lista sem rank" }`, com uma relation para o Model.
_Avoid_: um type novo para inferência

**Training**:
O pipeline que gera o modelo, dentro de um system. Diz o gatilho, os dados de entrada e o artefato de saída. No arquivo, o `type` é `training`.
Exemplo: `{ "type": "training", "name": "fit-ranker", "trigger": "nightly", "inputData": "offers and clicks", "outputArtifact": "offer-ranker" }`.
_Avoid_: kind de system, component genérico

**Evaluation**:
Como um modelo é julgado antes de ser promovido, dentro de um system. Diz a métrica, o limiar de promoção e o conjunto de avaliação fixo. No arquivo, o `type` é `evaluation`.
Exemplo: `{ "type": "evaluation", "name": "holdout", "metric": "NDCG@10", "promotionThreshold": "0.35", "evaluationSet": "offers-holdout-2026-12" }`.
_Avoid_: kind de system, component genérico

**Monitoring**:
O que é acompanhado depois do deploy, dentro de um system. Diz o que mede (`data-drift`, `prediction-drift` ou `metric-drift`), o limiar e a ação. No arquivo, o `type` é `monitoring`.
Exemplo: `{ "type": "monitoring", "name": "ranker-drift", "measures": "prediction-drift", "threshold": "0.1", "action": "retrain" }`.
_Avoid_: kind de system, component genérico

**LLM**:
Um modelo de linguagem dentro de um system. Diz o modelo e os parâmetros. No arquivo, o `type` é `llm`.
Exemplo: `{ "type": "llm", "name": "writer", "model": "gpt-4.1", "parameters": "temperature 0.2" }`.
_Avoid_: kind de system, agent

**Prompt**:
Um prompt versionado dentro de um system. Diz a versão e, se o autor quiser, o texto. No arquivo, o `type` é `prompt`.
Exemplo: `{ "type": "prompt", "name": "rank-explain", "version": "3" }`.
_Avoid_: kind de system, component genérico

**Relation**:
Uma ligação com direção entre dois systems ou entre itens dentro deles.
_Avoid_: Seta, edge, conexão

**Shape**:
Uma forma genérica com um texto livre, como um passo da lógica de um endpoint ou um lembrete. Pode ficar em qualquer lugar e não é parte de nenhum system. No export, os que partem de um elemento são a **Logic** dele, em passos, e os outros são **drawing notes**. Na tela, a paleta `Shapes` tem também as formas que criam systems, itens e projects.
_Avoid_: Caixa neutra, business note, item, componente

**Flow**:
Uma ligação com direção em que pelo menos uma das pontas é um shape. Diz o que vem depois, com um texto opcional, e não uma comunicação entre partes: isso é uma relation.
_Avoid_: Relation, fluxograma, seta, transição

**Status**:
A situação de uma parte do desenho em relação ao trabalho pedido: **build** (construir), **change** (alterar) ou **existing** (já existe). Um item herda o status do seu system, salvo indicação contrária.

**Shared resource**:
Um banco, uma fila, um dataset / feature store, um registro de modelos, um vector store ou uma tabela que não pertence a um único system.
_Avoid_: Banco externo

**Dataset**:
Um dataset ou feature store compartilhado. Diz o esquema, a frequência de atualização, o owner e se há PII. No arquivo, o `type` é `dataset`.
Exemplo: `{ "type": "dataset", "name": "offers", "schema": [{ "name": "offer_id", "type": "string" }], "updateFrequency": "hourly", "pii": false, "owner": "ranker" }`.
_Avoid_: database genérico, dois tipos separados para dataset e feature store

**Model registry**:
Onde as versões do modelo ficam guardadas. Diz os estágios e a regra de promoção. No arquivo, o `type` é `modelRegistry`.
Exemplo: `{ "type": "modelRegistry", "name": "models", "stages": ["staging", "production"], "promotionRule": "NDCG@10 >= 0.35 on the fixed holdout", "owner": "ranker" }`.
_Avoid_: database genérico

**Vector store**:
Um vector store compartilhado. Diz o embedding, o chunking e o top-k. No arquivo, o `type` é `vectorStore`.
Exemplo: `{ "type": "vectorStore", "name": "explanations", "embedding": "text-embedding-3-small", "chunking": "512 tokens, 64 overlap", "topK": "8", "owner": "ranker" }`.
_Avoid_: database genérico

**Table**:
Uma tabela com colunas. Cada coluna tem `name`, `type` e `key` (`PK`, `FK` ou `none`). O `owner` é opcional e pode ser o `id` de qualquer caixa de dados, como um database, um dataset ou um warehouse. Uma tabela sem owner é válida e não precisa pertencer a um database. `source` é opcional: `{ "kind": "database" | "datalake" | "warehouse" | "other", "location"?: string }`. Um `source` em texto, escrito depois do #109, é lido como `kind: "other"`. Sem `owner` e sem `source`, falta a origem e isso vira open decision. No arquivo, o `type` é `table`. Só vale em desenho de arquitetura.
Exemplo: `{ "type": "table", "name": "orders", "owner": "shop-db", "columns": [{ "name": "order_id", "type": "string", "key": "PK" }], "source": { "kind": "warehouse", "location": "bigquery: shop.sales.orders" } }`.
_Avoid_: database genérico, item de system

**Owner**:
O system responsável por criar e alterar um shared resource. Numa **table**, o owner é opcional e pode ser o `id` de uma caixa de dados.

**Contract**:
O que entra e o que sai na comunicação entre dois systems, igual para os dois lados.
_Avoid_: Schema, payload

**Business note**:
Texto livre com uma regra ou contexto de negócio, preso a qualquer parte do desenho.
_Avoid_: Comentário, descrição

**Style**:
As cores e a linha que o autor escolhe para uma parte do desenho. É só visual: fica em `layout` e nunca vai para o export. Nos textos em português, aparência.
_Avoid_: Tema, formato, status

**Line shape**:
Por onde passa uma relation ou um flow: em curva (`curved`), em trechos retos que desviam das caixas (`elbow`) ou direto de ponta a ponta (`straight`). O desenho tem um, e cada relation ou flow pode ter o seu, como parte do **Style**.
_Avoid_: Tipo de linha (é contínua, tracejada ou pontilhada), rota

### Saída

**Export**:
O texto gerado a partir do diagram, que descreve o que foi decidido e o que falta decidir, sem dizer como desenvolver.
_Avoid_: Prompt, spec

**Open decision**:
Algo importante que o desenho ainda não define, detectado por um campo vazio ou escrito pelo autor como dúvida.
_Avoid_: Warning, TODO, pendência
