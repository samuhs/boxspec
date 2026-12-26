We want to run an experiment called "Sentence embeddings for ticket routing". The objective is to see whether replacing bag-of-words features with sentence embeddings raises macro F1 of support ticket routing.

The hypothesis is that sentence embeddings raise macro F1 by more than 0.02 over the bag-of-words baseline. The null hypothesis H0 is that the macro F1 gap is at most 0.02, and the alternative H1 is that the macro F1 gap is greater than 0.02. The minimum effect of interest is 0.02 macro F1.

We assume that one row is one ticket, which we check by counting distinct ticket ids. We also assume that tickets from the same customer stay in the same fold, which we check by confirming that no customer id appears in both train and test of a fold.

The data comes from a synthetic support ticket archive, covering March to August 2026. The analysis unit is the ticket, and the target is the routing queue, with 12 classes. We use a group split, and the leakage rules are to group folds by customer id and to fit the vectorizer only on training folds.

The baseline is logistic regression on TF-IDF bag-of-words, whose reference value is macro F1 0.74. The variant replaces TF-IDF with frozen sentence embeddings.

The primary metric is macro F1, and higher is better. The secondary metric is accuracy, also higher is better. The guardrail is p95 inference latency, where lower is better, and it is an online metric.

The protocol uses seeds 100 to 109, with 10 repetitions, GroupKFold by customer with 5 folds, and a 95% confidence level. The compute budget is six CPU hours.

The pre-registered decision rule is that the macro F1 gap is entirely above +0.02. If the result confirms the hypothesis, we adopt embeddings, that is, promote the embedding model, provided that p95 latency is at most 150 ms. If it refutes the hypothesis, we keep bag of words, that is, keep the TF-IDF model. If it is inconclusive, we label more tickets, that is, repeat with more labeled tickets. The experiment has not been run yet, so there is no result.
