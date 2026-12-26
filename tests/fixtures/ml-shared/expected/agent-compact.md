# Ranking
> Everything below is decided. For Open decisions, follow the policy at the end.

- Objective: guardar features, versões do modelo e embeddings das explicações

## Systems

### ranker
Status: build | Stack: Python
Relations: offers; models

## Shared resources
### offers
Status: build | Owner: ranker
**offers** | Type: dataset | Update frequency: hourly | PII: no | Used by: ranker
  - Schema: offer_id (string, required); user_id (string, required)

### models
Status: build | Owner: ranker
**models** | Type: modelRegistry | Stages: staging; production | Promotion rule: NDCG@10 >= 0.35 on the fixed holdout | Used by: ranker

### explanations
Status: build | Owner: ranker
**explanations** | Type: vectorStore | Embedding: text-embedding-3-small | Chunking: 512 tokens, 64 overlap | Top k: 8

## Integrations
- **ranker -> offers** | Protocol: SQL | Contract: see `offers` above (do not duplicate)
- **ranker -> models** | Contract: see `models` above (do not duplicate)

## Open decisions
> Policy: se não houver resposta, assuma a opção mais simples compatível com o desenho e registre a suposição.

- ranker -> offers: failure behavior not defined
- ranker -> models: protocol not defined
- ranker -> models: failure behavior not defined
