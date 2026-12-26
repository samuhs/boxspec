# Experimento 4 — Custo até 100% correto com cache quente (warm-cache cost-to-correct) — Resultados

Pré-registro: commit `9a04623` (anterior a qualquer execução do Exp4). `feedback_mapping.json` SHA-256 `c8f132bfc912a6f23933b8d2e8d19a0cf1020ac15409bccfd0d5356475fb4cb4` (igual ao pré-registro). Entradas: mesmos `inputs/A.md`, `B.md`, `C.md`, `C2.md` e `wrapper.md` do piloto/Exp2.

## Execução
- 36/36 execuções com status `done` (4 condições × 3 fluxos × 3 repetições). Todas chegaram a 15/15. Nenhuma censurada, nenhum max-turns, nenhuma troca de sessão.
- 2026-12-25, horários BRT:
  - 13:32:15: início com 3 workers. 6 concluídas. Às 13:43:28, limite de uso (429, "5-hour limit · resets 4:20pm") em `exp4_aihero_C2_r3`; `exp4_pstack_C2_r3` e `exp4_superpowers_C2_r1` foram interrompidas.
  - 16:25:57: retomada com 2 workers. 15 concluídas nessa janela (21 acumuladas). Às 17:10:31, novo limite (429, "resets 9:20pm") em `exp4_pstack_A_r3`; `exp4_pstack_A_r2` foi interrompida.
  - 21:25:56–22:17:31: retomada com 2 workers. `exp4_pstack_A_r2` (stopped) e `exp4_pstack_A_r3` (rate_limited) refeitas do zero como `__a2`; as tentativas parciais foram arquivadas em `attempts/` e registradas em `prior_attempts`. 15 concluídas nessa janela. Fim às 22:17:31, sem novo limite.
- Desvios: o pré-registro previa 3 workers; só a primeira janela (13:32–13:43) usou 3, as demais usaram 2. As três execuções interrompidas às 13:43 foram reiniciadas às 16:25 com o mesmo nome de tentativa (sem sufixo `__a2` e sem registro em `prior_attempts`); as duas de 17:10 seguiram a regra de diretório novo `__a2`.

## Diagnóstico de cache quente
Das 15 execuções que precisaram de correção, 0 foram classificadas como cache frio pela regra pós-hoc do Exp3. O intervalo entre o fim da pontuação da primeira passada e o início da primeira correção foi no máximo 0,001 s.

## Por condição (agrupado sobre os fluxos, n = 9)

| Condição | 1ª passada (média/15) | Precisaram correção | Rodadas de correção (média / mediana) | Tokens até 15/15 excl. cache read (média / mediana) | Tokens até 15/15 incl. cache read (média / mediana) | Parede até 15/15 (média, s / min) | Perguntas (média) |
|---|---|---|---|---|---|---|---|
| A | 9,778 | 9/9 (100%) | 1,11 / 1 | 165.074,7 / 107.062 | 991.060,8 / 707.505 | 494,4 / 8,24 | 0,222 |
| B | 14,667 | 3/9 (33,3%) | 0,33 / 0 | 104.642,4 / 86.503 | 564.853,2 / 512.413 | 297,7 / 4,96 | 0 |
| C | 14,556 | 3/9 (33,3%) | 0,33 / 0 | 109.957,4 / 101.897 | 574.286,3 / 592.118 | 316,0 / 5,27 | 1,111 |
| C2 | 15,000 | 0/9 (0%) | 0 / 0 | 100.628,8 / 68.868 | 401.537,0 / 234.531 | 288,3 / 4,80 | 0 |

Tokens de correção (excl. cache read), média entre as execuções corrigidas: A 54.246,0; B 5.784,7; C 13.427,7; C2 sem correções. Tokens do respondedor automático ficam fora da métrica primária (somas por condição: A 53.166; B 92.695; C 104.328; C2 20.854).

Por fluxo, tokens até 15/15 excl. cache read (média, n = 3):

| Fluxo | A | B | C | C2 |
|---|---|---|---|---|
| superpowers | 102.142,3 | 82.765,7 | 66.715,3 | 68.805,0 |
| pstack | 312.487,7 | 167.274,3 | 159.928,3 | 176.255,7 |
| aihero | 80.594,0 | 63.887,3 | 103.228,7 | 56.825,7 |

## Diferenças vs A (agrupado, IC 95% bootstrap percentil, 10.000 reamostragens, seeds determinísticas)

| Par | Rodadas de correção | Tokens excl. cache read | Tokens incl. cache read | Parede (s) |
|---|---|---|---|---|
| C − A | −0,778 [−1,111; −0,444] | −55.117,2 [−140.150,0; +17.589,3] | −416.774,4 [−1.003.090,6; +51.526,0] | −178,4 [−320,9; −38,1] |
| C2 − A | −1,111 [−1,333; −1,000] | −64.445,9 [−151.472,0; +13.424,8] | −589.523,8 [−1.183.412,8; −104.973,8] | −206,2 [−362,0; −40,9] |
| B − A | −0,778 [−1,111; −0,444] | −60.432,2 [−146.938,9; +13.120,3] | −426.207,6 [−1.008.000,4; +67.404,6] | −196,8 [−346,1; −44,7] |
| C − B | 0,000 [−0,444; +0,444] | +5.315,0 [−35.040,3; +43.937,1] | +9.433,1 [−220.234,2; +232.742,6] | +18,3 [−81,7; +110,4] |
| C2 − B | −0,333 [−0,667; 0,000] | −4.013,7 [−49.765,0; +42.427,7] | −163.316,2 [−410.455,7; +80.010,7] | −9,4 [−127,9; +113,4] |

Por fluxo, tokens excl. cache read vs A:

| Fluxo | C − A | C2 − A | B − A |
|---|---|---|---|
| superpowers | −35.427,0 [−43.872,7; −25.838,0] | −33.337,3 [−38.918,7; −23.180,0] | −19.376,7 [−29.217,7; −9.098,0] |
| pstack | −152.559,3 [−262.941,3; −62.406,0] | −136.232,0 [−245.466,3; −47.226,3] | −145.213,3 [−256.108,7; −56.410,3] |
| aihero | +22.634,7 [+3.084,7; +39.135,3] | −23.768,3 [−42.486,3; −8.273,7] | −16.706,7 [−36.256,7; +187,0] |

No aihero, C gastou mais tokens até 15/15 que A (IC inteiro acima de 0); as três execuções de aihero C fizeram 3, 3 e 4 perguntas.

## Sensibilidade sem outliers (regra de Tukey pré-registrada)
Limites de Tukey sobre `total_tokens_excl_cache_read` das 36 execuções: [−66.397,9; 293.063,1]. Outlier: `exp4_pstack_A_r3` (423.383 tokens, 2 rodadas de correção). Sem ele (A com n = 8):

| Par | Rodadas de correção | Tokens excl. cache read | Tokens incl. cache read | Parede (s) |
|---|---|---|---|---|
| C − A | −0,667 [−0,889; −0,333] | −22.828,7 [−84.470,1; +30.819,6] | −182.237,0 [−553.962,9; +134.042,5] | −145,5 [−296,2; −9,5] |
| C2 − A | −1,000 [−1,000; −1,000] | −32.157,3 [−96.772,5; +28.345,9] | −354.986,4 [−734.251,8; −11.454,4] | −173,2 [−335,6; −14,0] |
| B − A | −0,667 [−1,000; −0,333] | −28.143,7 [−91.955,6; +28.230,0] | −191.670,2 [−564.573,3; +143.731,1] | −163,8 [−312,6; −16,2] |

Nenhuma execução censurada, então a sensibilidade de censura com rodadas = 6 coincide com a análise principal.

## Comparação descritiva com o Exp3 (cache frio)

| Condição | Exp3 tokens excl. cache read | Exp4 tokens excl. cache read | Exp3 tokens de correção (média entre corrigidas) | Exp4 tokens de correção (média entre corrigidas) | Exp3 rodadas | Exp4 rodadas |
|---|---|---|---|---|---|---|
| A | 216.405,7 | 165.074,7 | 105.693,4 | 54.246,0 | 1,000 | 1,111 |
| B | 165.691,7 | 104.642,4 | 94.852,8 | 5.784,7 | 0,556 | 0,333 |
| C | 125.346,1 | 109.957,4 | 79.196,0 | 13.427,7 | 0,222 | 0,333 |
| C2 | 117.822,1 | 100.628,8 | — | — | 0 | 0 |

O Exp3 retomou sessões com cache frio; o Exp4 corrigiu na mesma sessão logo após a pontuação. As execuções são novas e independentes, então a comparação é descritiva.

## Veredito (critério primário pré-registrado)
Uma condição de export (C ou C2) vence A se seus tokens totais médios até 100% (sem cache read) forem menores e o IC 95% de export − A estiver totalmente abaixo de 0, agrupado sobre os fluxos.

| Condição | Média menor que A | IC 95% totalmente abaixo de 0 | Vence A |
|---|---|---|---|
| C | Sim (−55.117,2) | Não ([−140.150,0; +17.589,3]) | Não |
| C2 | Sim (−64.445,9) | Não ([−151.472,0; +13.424,8]) | Não |

**Nem C nem C2 vencem A pelo critério primário.** As médias são menores, mas os dois ICs cruzam zero, e a conclusão se mantém sem o outlier.

Critério literal do Exp3 (médias menores em tokens E em rodadas): C e C2 atendem (menos tokens e menos rodadas que A, em média). É um critério de médias, sem exigência sobre o IC.

Observação: em tokens incluindo cache read, C2 − A tem IC inteiro abaixo de 0 (−589.523,8 [−1.183.412,8; −104.973,8]), mas essa não é a métrica primária pré-registrada.

Arquivos: `results/exp4_runs.csv`, `results/exp4_summary.csv`, `results/exp4_analysis.json`, `raw/`, `acceptance/`, `attempts/` (só os JSON das tentativas interrompidas), logs do runner (`logs_runner*.out`).
