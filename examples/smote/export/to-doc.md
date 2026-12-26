# SMOTE on credit default
> Everything below is decided. Ask only about "Open decisions".

- Objective: See whether balancing the training fold with SMOTE raises average precision over the same model on the original data.

## Hypothesis
SMOTE raises average precision by more than 0.01 over the baseline.
- H0: The AP gap is at most 0.01.
- H1: The AP gap is greater than 0.01.
- Minimum effect of interest: 0.01 AP

## Premises
- One row is one client.
  checagem: Count distinct ids.
- SMOTE is fitted inside each training fold.
  checagem: Test folds are never resampled.

## Baseline & Current State
- same model on the original data
- Reference: AP 0.553

## Success Metrics & Goals
### Offline Metrics
- Primary: AP (higher)
- Secondary: ROC AUC (higher)
- Guardrail: latency (lower)

### Online/Business Metrics
- latency (lower)

## Experiment Stories
1. As a Data Scientist, I want to test balance the training fold with SMOTE vs baseline, so that AP melhora ≥ 0.01 AP
2. As a Data Scientist, I want to test promote the SMOTE model vs baseline, so that AP melhora ≥ 0.01 AP
3. As a Data Scientist, I want to test keep the original-data model vs baseline, so that AP melhora ≥ 0.01 AP
4. As a Data Scientist, I want to test repeat the comparison with more data vs baseline, so that AP melhora ≥ 0.01 AP

## Data Sources & Target Definition
- Source: UCI Default of Credit Card Clients
- Time window: 2005
- Analysis unit: client
- Target: default payment next month

## Validation Strategy
- Split: temporal
- Leakage rules: Fit SMOTE only inside the training fold.
- Seeds: 42 to 46
- Repetitions: 5
- Resampling: StratifiedKFold, 5 folds
- Confidence level: 95%

### Decision rule (pre-registered)
AP gap entirely above +0.01
- confirma: Ship SMOTE: promote the SMOTE model (AUC ≥ 0,85)
- refuta: Keep baseline: keep the original-data model
- inconclusivo: Collect more: repeat the comparison with more data

## Implementation Decisions

## Risks, Constraints & Caveats
- Compute budget: one CPU hour

## Further Notes
