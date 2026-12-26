We want to run an experiment called "Holiday features for demand forecasting". The objective is to see whether adding holiday and payday features lowers the forecast error of weekly store demand over the same model without those features.

The hypothesis is that holiday and payday features lower WAPE by more than 1.5 percentage points over the baseline. The null hypothesis H0 is that the WAPE reduction is at most 1.5 percentage points, and the alternative H1 is that the WAPE reduction is greater than 1.5 percentage points. The minimum effect of interest is 1.5 percentage points of WAPE.

We assume that one row is one store-week, which we check by counting distinct store and week pairs. We assume that holiday calendars are known before the forecast week, which we check by confirming that every holiday feature uses only dates published before the forecast week. We also assume that stores opened after the training window are excluded, which we check by confirming that no store in the test weeks has its first sale inside the test weeks.

The data comes from synthetic grocery store weekly sales, covering 2023-W01 to 2025-W52. The analysis unit is the store-week, and the target is the units sold in the next week. We use a temporal split, and the leakage rule is that lag features use only weeks before the forecast week.

The baseline is gradient boosting with lag and price features only, whose reference value is WAPE 14.2%. One variant adds holiday indicator features, and another variant adds holiday and payday indicator features.

The primary metric is WAPE, and lower is better. The secondary metric is MAE, also lower is better. The guardrails are forecast latency, where lower is better and which is an online metric, and bias, where lower is better.

The protocol uses seeds 7, 8 and 9, with 3 repetitions, rolling origin resampling with 4 folds of 8 weeks, and a 90% confidence level. The compute budget is four CPU hours.

The pre-registered decision rule is that the WAPE reduction is entirely above 1.5 percentage points. If the result confirms the hypothesis, we adopt calendar features, that is, promote the best calendar-feature model, provided that bias is not worse than baseline. If it refutes the hypothesis, we keep the baseline, that is, keep the model without calendar features. If it is inconclusive, we collect another season, that is, repeat the comparison after one more season. The experiment has not been run yet, so there is no result.
