# ranker
> Everything below is decided. Ask only about "Open decisions".

Status: build | Kind: api | Stack: Python | Repo: ranker

## Build
### POST /score
- Protocol: HTTP
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Errors:
  - 400: pedido inválido
- Authentication: API key
- Serving: online
- SLA: 80 ms
- Fallback: devolver a lista sem rank
- Relations: offer-ranker

### offer-ranker
- Type: model
- Task: ordenar ofertas
- Model type: own
- Version: 2026-12-01
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Latency: 80 ms
- Target cost: 0.002 USD
- Business note: usa só features já calculadas

### fit-ranker
- Type: training
- Trigger: nightly
- Input data: offers and clicks
- Output artifact: offer-ranker
- Relations: offers; models

### holdout
- Type: evaluation
- Metric: NDCG@10
- Promotion threshold: 0.35
- Evaluation set: offers-holdout-2026-12
- Relations: offer-ranker; models

### ranker-drift
- Type: monitoring
- Measures: prediction-drift
- Threshold: 0.1
- Action: retrain
- Relations: POST /score

### writer
- Type: llm
- Model: gpt-4.1
- Parameters: temperature 0.2
- Relations: rank-explain; explanations

### rank-explain
- Type: prompt
- Version: 3

### offers
Status: build | Owner: ranker
- Type: dataset
- Schema: offer_id (string, required), user_id (string, required), clicked (boolean, required)
- Update frequency: hourly
- PII: no
- Used by: ranker fit-ranker

### models
Status: build | Owner: ranker
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout
- Used by: ranker fit-ranker; ranker holdout

### explanations
Status: build | Owner: ranker
- Type: vectorStore
- Embedding: text-embedding-3-small
- Chunking: 512 tokens, 64 overlap
- Top k: 8
- Used by: ranker writer

## Contracts
### shop-api POST /rank -> ranker POST /score
- Protocol: HTTP/JSON
- Mode: sync
- Timeout: 80 ms
- On failure: devolve a lista sem rank
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Errors:
  - 400: pedido inválido
- Authentication: API key
- Serving: online
- SLA: 80 ms
- Fallback: devolver a lista sem rank

### ranker fit-ranker -> offers
- Protocol: SQL
- On failure: aborta o treino e avisa
- Type: dataset
- Schema: offer_id (string, required), user_id (string, required), clicked (boolean, required)
- Update frequency: hourly
- PII: no

### ranker fit-ranker -> models
- Protocol: MLflow
- On failure: mantém a versão em produção
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout

### ranker holdout -> models
- Protocol: MLflow
- On failure: não promove
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout

### ranker writer -> explanations
- Protocol: HTTP
- On failure: explica sem recuperar trechos
- Type: vectorStore
- Embedding: text-embedding-3-small
- Chunking: 512 tokens, 64 overlap
- Top k: 8
