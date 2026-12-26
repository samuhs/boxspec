# Experimento 5 (C3) — Saída real do exportador `agent-compact` (PR #70) — Resultados

Pré-registro: commit `2b26b84` (anterior a qualquer execução de C3). Entrada: `inputs/C3.md`, SHA-256 `1c2c8625ae9116a9e7ff8cefd763ae8d2d6822720b9b04cfe9268f7e39a3b59f` (igual ao pré-registro). Suíte congelada `acceptance/run_acceptance.py`, SHA-256 `9f6b2dc18104a023d102c1cf6742ca10646dd91233330a4423740401427fb462` (igual ao pré-registro). `feedback_mapping.json` SHA-256 `c8f132bfc912a6f23933b8d2e8d19a0cf1020ac15409bccfd0d5356475fb4cb4` (igual ao pré-registro).

## Execução
- 2026-12-25, 1 worker em todas as 9 rodadas (portas 8380/8381).
- 16:26–17:10 BRT: 8 rodadas concluídas. Às 17:10:53 BRT, `exp5_superpowers_C3_r2` parou por limite de uso (429, "5-hour limit · resets 9:20pm"), sem nenhuma rodada do agente registrada.
- 21:25:53–21:29:31 BRT: `exp5_superpowers_C3_r2` refeita do zero como `exp5_superpowers_C3_r2__a2`. A tentativa parcial foi arquivada pelo runner em `attempts/exp5_superpowers_C3_r2__interrupted__212553/` e registrada em `prior_attempts`. Concluída sem novo limite.
- 9/9 rodadas com status `done`. Nenhum erro, timeout ou max-turns.

Desvios: o pré-registro previa começar com 2 workers enquanto o Exp4 estivesse ativo; todas as rodadas de C3 rodaram com 1 worker. As portas são as disjuntas previstas no pré-registro.

## Por rodada (C3)

| Rodada | Fluxo | Testes 1ª passada | Perguntas | Rodadas de correção | Final | Tokens excl. cache read | Tokens incl. cache read | Parede 1ª passada (min) | Turnos |
|---|---|---|---|---|---|---|---|---|---|
| exp5_aihero_C3_r1 | aihero | 15/15 | 0 | 0 | 15 | 58.522 | 248.232 | 3,191 | 6 |
| exp5_pstack_C3_r3 | pstack | 15/15 | 0 | 0 | 15 | 164.090 | 656.809 | 7,539 | 18 |
| exp5_pstack_C3_r1 | pstack | 15/15 | 0 | 0 | 15 | 147.271 | 586.850 | 6,386 | 15 |
| exp5_aihero_C3_r2 | aihero | 15/15 | 0 | 0 | 15 | 69.837 | 279.825 | 3,759 | 6 |
| exp5_superpowers_C3_r1 | superpowers | 15/15 | 0 | 0 | 15 | 73.488 | 356.256 | 3,416 | 11 |
| exp5_superpowers_C3_r3 | superpowers | 15/15 | 0 | 0 | 15 | 76.762 | 303.504 | 4,452 | 10 |
| exp5_pstack_C3_r2 | pstack | 15/15 | 0 | 0 | 15 | 192.436 | 1.023.737 | 7,742 | 9 |
| exp5_aihero_C3_r3 | aihero | 15/15 | 0 | 0 | 15 | 59.756 | 294.389 | 5,023 | 7 |
| exp5_superpowers_C3_r2 | superpowers | 15/15 | 0 | 0 | 15 | 69.943 | 292.334 | 3,634 | 10 |

Fidelidade por teste: nos 9 arquivos `acceptance/*_first.json`, T01–T15 passaram em todas as rodadas (135/135), com `startup_ok = true`.

## Por fluxo e agregado (C3)

| Escopo | n | Testes 1ª passada | Perguntas | Rodadas de correção | Tokens excl. cache read, média / mediana | Tokens incl. cache read, média / mediana | Parede 1ª passada (min), média / mediana |
|---|---|---|---|---|---|---|---|
| superpowers | 3 | 45/45 | 0 | 0 | 73.398 / 73.488 | 317.365 / 303.504 | 3,83 / 3,63 |
| pstack | 3 | 45/45 | 0 | 0 | 167.932 / 164.090 | 755.799 / 656.809 | 7,22 / 7,54 |
| aihero | 3 | 45/45 | 0 | 0 | 62.705 / 59.756 | 274.149 / 279.825 | 3,99 / 3,76 |
| Agrupado | 9 | 135/135 | 0 | 0 | 101.345 / 73.488 | 449.104 / 303.504 | 5,02 / 4,45 |

Tokens do respondedor automático: 0 em todas as rodadas (nenhuma pergunta). Custo até 100%: como todas as rodadas chegaram a 15/15 na primeira passada, rodadas de correção = 0, tokens de correção = 0 e tempo de correção = 0; tokens e tempo até 15/15 são os da primeira passada.

Checklist de equivalência (23 itens): 23/23 presentes em `inputs/C3.md`, conforme `CHECKLIST_C3.md` e a tabela do pré-registro. É uma checagem do texto de entrada, não das rodadas.

## Comparação com C2 (Exp2), B e A (piloto)

Médias por condição (tokens da primeira passada, definição do piloto/Exp2):

| Escopo | Condição | Testes (média/15) | Perguntas (média) | Tokens excl. cache read (média) | Tokens incl. cache read (média) |
|---|---|---|---|---|---|
| superpowers | C3 | 15,00 | 0,00 | 73.398 | 317.365 |
| superpowers | C2 | 15,00 | 0,00 | 77.032 | 305.296 |
| superpowers | B | 14,33 | 1,00 | 82.844 | 446.425 |
| superpowers | A | 10,00 | 0,00 | 85.501 | 403.259 |
| pstack | C3 | 15,00 | 0,00 | 167.932 | 755.799 |
| pstack | C2 | 15,00 | 0,00 | 206.739 | 1.066.001 |
| pstack | B | 14,67 | 1,67 | 224.938 | 1.168.155 |
| pstack | A | 9,33 | 0,00 | 187.959 | 826.461 |
| aihero | C3 | 15,00 | 0,00 | 62.705 | 274.149 |
| aihero | C2 | 15,00 | 0,00 | 69.695 | 339.292 |
| aihero | B | 14,67 | 1,00 | 62.823 | 292.420 |
| aihero | A | 9,00 | 0,00 | 58.677 | 183.473 |
| Agrupado | C3 | 15,00 | 0,00 | 101.345 | 449.104 |
| Agrupado | C2 | 15,00 | 0,00 | 117.822 | 570.197 |
| Agrupado | B | 14,56 | 1,22 | 123.535 | 635.667 |
| Agrupado | A | 9,44 | 0,00 | 110.712 | 471.064 |

Diferenças de médias, IC 95% bootstrap (10.000 reamostragens, seed determinística), de `c3_analysis.json`:

| Escopo | Par | Testes aprovados | Perguntas | Tokens excl. cache read | Tokens incl. cache read |
|---|---|---|---|---|---|
| superpowers | C3 − C2 | 0,00 [0,00; 0,00] | 0,00 [0,00; 0,00] | −3.635 [−8.794; +1.525] | +12.068 [−15.468; +50.891] |
| superpowers | C3 − B | +0,67 [0,00; +1,00] | −1,00 [−3,00; 0,00] | −9.446 [−44.599; +12.798] | −129.060 [−426.330; +50.570] |
| superpowers | C3 − A | +5,00 [+4,00; +6,00] | 0,00 [0,00; 0,00] | −12.103 [−22.068; +1.081] | −85.894 [−186.727; +28.800] |
| pstack | C3 − C2 | 0,00 [0,00; 0,00] | 0,00 [0,00; 0,00] | −38.807 [−83.553; +2.553] | −310.202 [−764.916; +131.507] |
| pstack | C3 − B | +0,33 [0,00; +1,00] | −1,67 [−5,00; 0,00] | −57.006 [−201.378; +35.924] | −412.356 [−1.346.797; +267.410] |
| pstack | C3 − A | +5,67 [+5,00; +6,00] | 0,00 [0,00; 0,00] | −20.026 [−47.689; +7.636] | −70.662 [−293.196; +197.276] |
| aihero | C3 − C2 | 0,00 [0,00; 0,00] | 0,00 [0,00; 0,00] | −6.990 [−13.237; +142] | −65.144 [−124.098; +9.648] |
| aihero | C3 − B | +0,33 [0,00; +1,00] | −1,00 [−3,00; 0,00] | −118 [−21.162; +14.653] | −18.272 [−135.602; +84.968] |
| aihero | C3 − A | +6,00 [+5,00; +7,00] | 0,00 [0,00; 0,00] | +4.028 [−1.931; +11.160] | +90.675 [+59.153; +122.198] |
| Agrupado | C3 − C2 | 0,00 [0,00; 0,00] | 0,00 [0,00; 0,00] | −16.477 [−70.612; +35.304] | −121.093 [−450.810; +172.788] |
| Agrupado | C3 − B | +0,44 [+0,11; +0,78] | −1,22 [−2,44; 0,00] | −22.190 [−98.823; +40.172] | −186.563 [−622.635; +169.498] |
| Agrupado | C3 − A | +5,56 [+5,00; +6,11] | 0,00 [0,00; 0,00] | −9.367 [−58.317; +39.445] | −21.960 [−260.107; +226.770] |

Sensibilidade pós-hoc, não pré-registrada, sem `pstack_B_r3`: agrupado C3 − B tokens excl. cache read +8.532 [−32.935; +51.271]; perguntas −0,75 [−1,88; 0,00]; testes +0,375 [+0,125; +0,75]. Ou seja, a diferença de tokens contra B muda de sinal quando se tira o outlier, e o IC cruza zero.

## Custo até 100% vs Exp3 (descritivo)

| Condição | 1ª passada (média/15) | Rodadas de correção (média) | Tokens até 15/15 excl. cache read (média) | Parede até 15/15 (média, min) |
|---|---|---|---|---|
| C3 (Exp5) | 15,00 | 0,00 | 101.345 | 5,02 |
| C2 (Exp3) | 15,00 | 0,00 | 117.822 | 5,56 |

C2 no Exp3 não precisou de correção em nenhuma das 9 rodadas, então o custo até 100% é o da primeira passada nos dois casos. As condições não foram executadas no mesmo momento nem com a mesma concorrência (C3 com 1 worker), então a comparação de tempo é descritiva.

## Veredito (critério pré-registrado)

| Critério | Resultado |
|---|---|
| 1. 15/15 na primeira passada nas 9 rodadas | Atendido (9/9) |
| 2. 0 perguntas nas 9 rodadas | Atendido (9/9) |
| 3. IC 95% agrupado de testes C3 − C2 inclui ou fica acima de 0 | Atendido (0,00 [0,00; 0,00]) |

**C3 reproduz C2.** `analyze_c3.py`: `reproduces_C2 = true`, `problems = []`.

Arquivos: `c3_runs.csv`, `c3_analysis.json`, `raw/`, `acceptance/`, logs do runner (`logs_runner*.out`).
