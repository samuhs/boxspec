#!/usr/bin/env python3
"""Builds the frozen checklists (checklists/<scenario>.json) from the scenario definitions below.
Run once before the protocol commit; the JSON files are the frozen artifacts."""
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "checklists"

def both(a, b):
    return rf"({a}).{{0,80}}({b})|({b}).{{0,80}}({a})"

VERD = {"confirma": r"(confirma|confirm)", "refuta": r"(refuta|refut)", "inconclusivo": r"(inconclusiv|inconclusiv)"}

S = {
 "s1-churn": dict(
  statement="balanced class weights raise churn recall by more than 0.03",
  h0=r"h0.{0,40}recall gap is at most 0.03", h1=r"h1.{0,40}recall gap is greater than 0.03",
  mineff=r"(minimum effect|efeito minimo|efeito mínimo).{0,40}0.03",
  premises=[(r"one row is one customer-month", r"distinct customer and month pairs"),
            (r"class weights are computed only from the training months", r"weights do not use labels from the test months")],
  base_current=r"gradient boosting without class weights", base_ref=r"recall.{0,10}0.61",
  primary=(r"recall", "higher"), secondary=[(r"precision", "higher")],
  guard_off=[(r"retention offer cost", "lower")], online=[(r"retention offer cost", "lower")],
  stories=[r"train with balanced class weights", r"promote the weighted model", r"keep the unweighted model", r"repeat with a tuned decision threshold"],
  source=r"synthetic telecom churn snapshots", window=r"january to december 2025", unit=r"customer-month", target=r"cancels within the next 30 days",
  split=r"temporal", leak=r"class weights only on the training months",
  seeds=r"seeds.{0,20}1 to 5", reps=both(r"repetitions", r"\b5\b"), resamp=r"rolling origin.{0,20}3 folds", conf=r"95 ?%",
  budget=r"(compute budget|budget|orcamento|orçamento).{0,30}two cpu hours",
  rule=r"recall gap (is )?entirely above \+?0.03",
  branches={"confirma": [r"adopt weights|promote the weighted model", r"precision drop ?(is )?(<=|at most|no more than|of at most) ?0.02"],
            "refuta": [r"keep (the )?unweighted"], "inconclusivo": [r"tune threshold|repeat with a tuned decision threshold"]},
  base_names=[r"unweighted model", r"gradient boosting without class weights"],
  variants=[r"balanced weights|train with balanced class weights", r"adopt weights|promote the weighted model",
            r"keep (the )?unweighted", r"tune threshold|tuned decision threshold"],
 ),
 "s2-demand": dict(
  statement="holiday and payday features lower wape by more than 1.5 percentage points",
  h0=r"h0.{0,40}wape reduction is at most 1.5", h1=r"h1.{0,40}wape reduction is greater than 1.5",
  mineff=r"(minimum effect|efeito minimo|efeito mínimo).{0,40}1.5 percentage points",
  premises=[(r"one row is one store-week", r"distinct store and week pairs"),
            (r"holiday calendars are known before the forecast week", r"only dates published before the forecast week"),
            (r"stores opened after the training window are excluded", r"first sale inside the test weeks")],
  base_current=r"gradient boosting with lag and price features only", base_ref=r"wape.{0,10}14.2 ?%",
  primary=(r"wape", "lower"), secondary=[(r"\bmae\b", "lower")],
  guard_off=[(r"forecast latency", "lower"), (r"\bbias\b", "lower")], online=[(r"forecast latency", "lower")],
  stories=[r"add holiday indicator features", r"add holiday and payday indicator features", r"promote the best calendar-feature model",
           r"keep the model without calendar features", r"repeat the comparison after one more season"],
  source=r"synthetic grocery store weekly sales", window=r"2023-w01 to 2025-w52", unit=r"store-week", target=r"units sold in the next week",
  split=r"temporal", leak=r"lag features use only weeks before the forecast week",
  seeds=r"seeds.{0,20}7, 8,? and 9", reps=both(r"repetitions", r"\b3\b"), resamp=r"rolling origin.{0,20}4 folds of 8 weeks", conf=r"90 ?%",
  budget=r"(compute budget|budget|orcamento|orçamento).{0,30}four cpu hours",
  rule=r"wape reduction (is )?entirely above 1.5 percentage points",
  branches={"confirma": [r"adopt calendar features|promote the best calendar-feature model", r"bias (is )?not worse than (the )?baseline"],
            "refuta": [r"keep (the )?baseline|keep the model without calendar features"], "inconclusivo": [r"collect another season|after one more season"]},
  base_names=[r"no calendar features", r"gradient boosting with lag and price features only"],
  variants=[r"holiday features|add holiday indicator features", r"holiday and payday|add holiday and payday indicator features",
            r"adopt calendar features|promote the best calendar-feature model", r"keep (the )?baseline|without calendar features",
            r"collect another season|one more season"],
 ),
 "s3-ticket": dict(
  statement="sentence embeddings raise macro f1 by more than 0.02",
  h0=r"h0.{0,40}macro f1 gap is at most 0.02", h1=r"h1.{0,40}macro f1 gap is greater than 0.02",
  mineff=r"(minimum effect|efeito minimo|efeito mínimo).{0,40}0.02 macro f1",
  premises=[(r"one row is one ticket", r"distinct ticket ids"),
            (r"tickets from the same customer stay in the same fold", r"no customer id appears in both train and test")],
  base_current=r"logistic regression on tf-idf bag-of-words", base_ref=r"macro f1.{0,10}0.74",
  primary=(r"macro f1", "higher"), secondary=[(r"accuracy", "higher")],
  guard_off=[(r"p95 inference latency", "lower")], online=[(r"p95 inference latency", "lower")],
  stories=[r"replace tf-idf with frozen sentence embeddings", r"promote the embedding model", r"keep the tf-idf model", r"repeat with more labeled tickets"],
  source=r"synthetic support ticket archive", window=r"march to august 2026", unit=r"analysis unit.{0,10}ticket", target=r"routing queue.{0,10}12 classes",
  split=r"group", leak=r"group folds by customer id",
  seeds=r"seeds.{0,20}100 to 109", reps=both(r"repetitions", r"\b10\b"), resamp=r"groupkfold by customer.{0,12}5 folds", conf=r"95 ?%",
  budget=r"(compute budget|budget|orcamento|orçamento).{0,30}six cpu hours",
  rule=r"macro f1 gap (is )?entirely above \+?0.02",
  branches={"confirma": [r"adopt embeddings|promote the embedding model", r"p95 (inference )?latency ?(is )?(<=|at most|under|below|no more than|of at most) ?150 ?ms"],
            "refuta": [r"keep (the )?(bag of words|tf-idf)"], "inconclusivo": [r"label more tickets|more labeled tickets"]},
  base_names=[r"bag of words", r"logistic regression on tf-idf"],
  variants=[r"sentence embeddings|frozen sentence embeddings", r"adopt embeddings|promote the embedding model",
            r"keep (the )?(bag of words|tf-idf)", r"label more tickets|more labeled tickets"],
 ),
}

DIR = {"higher": r"(higher|maior|maximize|maximizar|aumentar|increase)", "lower": r"(lower|menor|minimize|minimizar|reduzir|decrease)"}

def metric_rx(name, d):
    return rf"{name}.{{0,40}}{DIR[d]}|{DIR[d]}.{{0,40}}{name}"

def build(sid, s):
    items = []
    def add(id_, scope, all_=(), none=(), desc=""):
        items.append({"id": id_, "scope": scope, "all": list(all_), "none": list(none), "desc": desc})
    add("D01_hypothesis_statement", "doc", [s["statement"]], desc="enunciado da hipótese")
    add("D02_h0", "doc", [s["h0"]], desc="H0")
    add("D03_h1", "doc", [s["h1"]], desc="H1")
    add("D04_minimum_effect", "doc", [s["mineff"]], desc="efeito mínimo de interesse")
    for i, (a, c) in enumerate(s["premises"], 1):
        add(f"D05_premise{i}_with_check", "doc", [a, c], desc=f"premissa {i} com sua checagem")
    add("D06_baseline_current", "doc", [s["base_current"]], desc="baseline atual")
    add("D07_baseline_reference", "doc", [s["base_ref"]], desc="valor de referência do baseline")
    n, d = s["primary"]
    add("D08_primary_metric_direction", "doc", [rf"primary.{{0,30}}({metric_rx(n, d)})|primaria.{{0,30}}({metric_rx(n, d)})|primária.{{0,30}}({metric_rx(n, d)})"], desc="métrica primária offline com direção")
    for i, (n, d) in enumerate(s["secondary"], 1):
        add(f"D09_secondary{i}_direction", "doc", [metric_rx(n, d)], desc="métrica secundária com direção")
    for i, (n, d) in enumerate(s["guard_off"], 1):
        add(f"D10_guardrail{i}_direction", "doc", [metric_rx(n, d)], desc="guardrail com direção")
    for i, (n, d) in enumerate(s["online"], 1):
        add(f"D11_online{i}_metric", "doc", [both(r"online|business|negocio|negócio", n)], desc="métrica online listada como online")
    for i, st in enumerate(s["stories"], 1):
        add(f"D12_story_variant{i}", "doc", [rf"(as an?|como um[a]?).{{0,200}}{st}"], desc=f"variante {i} como story")
    add("D13_data_source", "doc", [s["source"]], desc="fonte de dados")
    add("D14_time_window", "doc", [s["window"]], desc="janela temporal")
    add("D15_analysis_unit", "doc", [s["unit"]], desc="unidade de análise")
    add("D16_target", "doc", [s["target"]], desc="alvo")
    add("D17_split", "doc", [rf"split.{{0,30}}{s['split']}|{s['split']}.{{0,30}}split|divisao.{{0,30}}{s['split']}"], desc="tipo de split")
    add("D18_leakage_rule", "doc", [s["leak"]], desc="regra anti-vazamento")
    add("D19_seeds", "doc", [s["seeds"]], desc="seeds")
    add("D20_repetitions", "doc", [s["reps"]], desc="repetições")
    add("D21_resampling", "doc", [s["resamp"]], desc="reamostragem")
    add("D22_confidence_level", "doc", [both(r"confiden\w*|confian\w*", s["conf"])], desc="nível de confiança")
    add("D23_compute_budget", "doc", [s["budget"]], desc="orçamento computacional")
    add("D24_decision_rule", "doc", [s["rule"]], desc="regra de decisão pré-registrada")
    for v in ("confirma", "refuta", "inconclusivo"):
        add(f"D25_branch_{v}", "doc", [rf"{VERD[v]}.{{0,120}}({b})" for b in s["branches"][v]], desc=f"ramo {v} da regra de decisão")
    add("D26_result_absent_doc", "doc", [], [r"## results?\b", r"\bresults? ?: ?(?!not |none|n/a|pending|absent|-)"], desc="Resultado ausente no doc")
    bn = "|".join(s["base_names"])
    add("P01_E1_is_baseline", "pipeline", [rf"(experiment|experimento|e) ?1\b.{{0,80}}({bn})"], desc="E1 é o baseline")
    add("P02_E1_not_blocked", "pipeline", [rf"(experiment|experimento|e) ?1\b.{{0,300}}blocked by ?:? ?(-|—|–|none|nothing|n/a|nenhum)"], desc="E1 sem bloqueio")
    for i, v in enumerate(s["variants"], 2):
        add(f"P03_variant{i-1}_blocked_by_E1", "pipeline", [rf"({v}).{{0,200}}blocked by ?:? ?(e1|experiment 1|experimento 1)\b"], desc=f"variante {i-1} bloqueada por E1")
    n_exp = 1 + len(s["variants"])
    add("P04_all_not_implemented", "pipeline", [rf"(status ?: ?not-implemented.*?){{{n_exp}}}"], desc=f"todos os {n_exp} experimentos not-implemented")
    add("P05_result_absent_pipeline", "pipeline", [], [r"\bresults? ?:|## results?\b"], desc="Resultado ausente no pipeline")
    return {"scenario": sid, "n_items": len(items), "items": items}

if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for sid, s in S.items():
        c = build(sid, s)
        (OUT / f"{sid}.json").write_text(json.dumps(c, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(sid, c["n_items"])
