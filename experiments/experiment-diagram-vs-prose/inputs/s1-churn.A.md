We want to run an experiment called "Class weights for churn". The objective is to see whether training the churn model with balanced class weights raises recall over the same model trained without weights.

The hypothesis is that balanced class weights raise churn recall by more than 0.03 over the unweighted baseline. The null hypothesis H0 is that the recall gap is at most 0.03, and the alternative H1 is that the recall gap is greater than 0.03. The minimum effect of interest is 0.03 recall.

We assume that one row is one customer-month, which we check by counting distinct customer and month pairs. We also assume that class weights are computed only from the training months, which we check by confirming that the weights do not use labels from the test months.

The data comes from synthetic telecom churn snapshots, covering January to December 2025. The analysis unit is the customer-month, and the target is whether the customer cancels within the next 30 days. We use a temporal split, and the leakage rule is to compute class weights only on the training months.

The baseline is gradient boosting without class weights, whose reference value is recall 0.61. The variant trains with balanced class weights.

The primary metric is recall, and higher is better. The secondary metric is precision, also higher is better. The guardrail is retention offer cost, where lower is better, and it is an online metric.

The protocol uses seeds 1 to 5, with 5 repetitions, rolling origin resampling with 3 folds, and a 95% confidence level. The compute budget is two CPU hours.

The pre-registered decision rule is that the recall gap is entirely above +0.03. If the result confirms the hypothesis, we adopt weights, that is, promote the weighted model, provided that the precision drop is at most 0.02. If it refutes the hypothesis, we keep the unweighted model. If it is inconclusive, we tune the threshold, that is, repeat with a tuned decision threshold. The experiment has not been run yet, so there is no result.
