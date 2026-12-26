# Ranking
> Everything below is decided. For Open decisions, follow the policy at the end.

- Objective: treinar, avaliar e servir o ranker, com um LLM para explicar

## Systems

### ranker
Status: build | Stack: Python

#### Build
- **fit-ranker** | Type: training | Trigger: nightly | Input data: offers and clicks | Output artifact: offer-ranker | Relations: offer-ranker
- **holdout** | Type: evaluation | Metric: NDCG@10 | Promotion threshold: 0.35 | Evaluation set: offers-holdout-2026-12 | Relations: offer-ranker
- **ranker-drift** | Type: monitoring | Measures: prediction-drift | Threshold: 0.1 | Action: retrain
- **writer** | Type: llm | Model: gpt-4.1 | Not applicable: parameters
- **rank-explain** | Type: prompt | Version: 3
- **offer-ranker** | Type: model | Task: ordenar ofertas | Model type: own | Version: 2026-12-01 | Latency: 80 ms | Target cost: 0.002 USD
  - Input: user_id (string, required)
  - Output: score (number, required)
