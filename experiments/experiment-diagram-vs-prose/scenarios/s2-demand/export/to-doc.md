# Holiday features for demand forecasting
> Everything below is decided. Ask only about "Open decisions".

- Objective: See whether adding holiday and payday features lowers the forecast error of weekly store demand over the same model without those features.

## Hypothesis
Holiday and payday features lower WAPE by more than 1.5 percentage points over the baseline.
- H0: The WAPE reduction is at most 1.5 percentage points.
- H1: The WAPE reduction is greater than 1.5 percentage points.
- Minimum effect of interest: 1.5 percentage points of WAPE

## Premises
- One row is one store-week.
  checagem: Count distinct store and week pairs.
- Holiday calendars are known before the forecast week.
  checagem: Every holiday feature uses only dates published before the forecast week.
- Stores opened after the training window are excluded.
  checagem: No store in the test weeks has its first sale inside the test weeks.

## Baseline & Current State
- gradient boosting with lag and price features only
- Reference: WAPE 14.2%

## Success Metrics & Goals
### Offline Metrics
- Primary: WAPE (lower)
- Secondary: MAE (lower)
- Guardrail: forecast latency (lower)
- Guardrail: bias (lower)

### Online/Business Metrics
- forecast latency (lower)

## Experiment Stories
1. As a Data Scientist, I want to test add holiday indicator features vs baseline, so that WAPE melhora ≥ 1.5 percentage points of WAPE
2. As a Data Scientist, I want to test add holiday and payday indicator features vs baseline, so that WAPE melhora ≥ 1.5 percentage points of WAPE
3. As a Data Scientist, I want to test promote the best calendar-feature model vs baseline, so that WAPE melhora ≥ 1.5 percentage points of WAPE
4. As a Data Scientist, I want to test keep the model without calendar features vs baseline, so that WAPE melhora ≥ 1.5 percentage points of WAPE
5. As a Data Scientist, I want to test repeat the comparison after one more season vs baseline, so that WAPE melhora ≥ 1.5 percentage points of WAPE

## Data Sources & Target Definition
- Source: Synthetic grocery store weekly sales
- Time window: 2023-W01 to 2025-W52
- Analysis unit: store-week
- Target: units sold in the next week

## Validation Strategy
- Split: temporal
- Leakage rules: Lag features use only weeks before the forecast week.
- Seeds: 7, 8 and 9
- Repetitions: 3
- Resampling: rolling origin, 4 folds of 8 weeks
- Confidence level: 90%

### Decision rule (pre-registered)
WAPE reduction entirely above 1.5 percentage points
- confirma: Adopt calendar features: promote the best calendar-feature model (bias not worse than baseline)
- refuta: Keep baseline: keep the model without calendar features
- inconclusivo: Collect another season: repeat the comparison after one more season

## Implementation Decisions

## Risks, Constraints & Caveats
- Compute budget: four CPU hours

## Further Notes
