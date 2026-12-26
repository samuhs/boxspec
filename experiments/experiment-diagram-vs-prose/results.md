# Teste de premissa #87 — desenho de experimento exportado vs prosa — Resultados

Protocolo pré-registrado: [`protocol.md`](protocol.md), commit local `ff4c23a179597321b4ee8fa6388ca2a623f6da85` (2026-12-26 19:31:00, horário de Brasília, UTC-3), feito antes da primeira execução (19:31:01). Nada foi enviado a repositório remoto.

18 de 18 execuções concluídas (3 cenários × 2 condições × 3 repetições), sem falha de infraestrutura, sem nova tentativa e sem limite de uso. Modelo `claude-opus-5-6`, Claude Code 2.1.358.

## Médias por condição (n = 9 por condição)

| Métrica | A (prosa) | C (export do desenho) |
|---|---|---|
| Fidelidade da primeira entrega (primária) | 0,690 [0,624; 0,745] | 0,971 [0,940; 0,994] |
| Perguntas bloqueantes | 0,00 [0,00; 0,00] | 0,00 [0,00; 0,00] |
| Correções necessárias (itens não satisfeitos) | 12,89 [10,44; 15,78] | 1,22 [0,00; 2,56] |
| Tokens do agente excl. cache read | 21.931 [19.129; 24.383] | 15.525 [13.943; 17.296] |
| Tempo de parede (s) | 44,7 [39,6; 49,6] | 27,9 [23,7; 33,0] |
| Tokens incl. cache read (descritivo) | 93.947 | 65.049 |

IC 95% bootstrap simples entre colchetes.

## Diferenças pareadas C − A (9 pares cenário × repetição)

| Métrica | C − A | IC 95% bootstrap pareado |
|---|---|---|
| Fidelidade (primária) | +0,281 | [+0,227; +0,335] |
| Perguntas bloqueantes | 0,00 | [0,00; 0,00] |
| Correções necessárias | −11,67 | [−14,00; −9,33] |
| Tokens excl. cache read | −6.406 | [−9.830; −2.535] |
| Tempo de parede (s) | −16,85 | [−23,99; −8,15] |

Diferença de fidelidade por par: s1 r1 +0,250; s1 r2 +0,425; s1 r3 +0,275; s2 r1 +0,295; s2 r2 +0,295; s2 r3 +0,386; s3 r1 +0,150; s3 r2 +0,275; s3 r3 +0,175. C ficou acima de A nos 9 pares.

Por cenário (média da fidelidade, A → C): s1-churn 0,683 → 1,000; s2-demand 0,636 → 0,962; s3-ticket 0,750 → 0,950.

## Veredito (regra pré-registrada)

O limite inferior do IC 95% de C − A na fidelidade é +0,227 > 0. **Resultado positivo.**

Leitura: com o export do desenho de experimento, a primeira entrega do agente ficou mais fiel ao doc de referência, com menos itens a corrigir, menos tokens e menos tempo. As secundárias não entram na regra.

## Onde A perde pontos
- Pipeline: em todas as 9 execuções de A, o pipeline não segue o contrato do export (E1 = baseline, cada variante bloqueada por E1). A montou etapas próprias (checagens de premissas, comparação, decisão) ou uma tabela de passos. Em 8 de 9, o pipeline traz um campo ou seção de resultado ("Not available", "None"), contado como Resultado presente.
- Stories: em A, as variantes raramente aparecem como stories "As a … I want to test … vs baseline"; A escreveu stories sobre etapas do trabalho.
- Conteúdo: algumas perdas de A são de forma, não de fato. Exemplo: "1.5 pp" em vez de "1.5 percentage points" (efeito mínimo e regra de decisão em s2), e H0/H1 em tabela com "≤" em vez de "at most". O checklist congelado é literal e não aceita essas paráfrases. Isso reduz a nota de A, mas não explica a diferença: só os itens de pipeline já separam as condições.

## Onde C perde pontos
As perdas de C são só nas stories, quando o agente reescreveu o export em vez de copiá-lo: "adding holiday indicator features" em vez de "add holiday indicator features" (s2-demand C r3, 39/44) e formas em gerúndio ou stories reescritas em s3-ticket C r1 (36/40) e C r2 (38/40). O conteúdo estava presente; o checklist exige o texto da variante como no export.

## Desvios e limitações
1. **Acesso ao sistema de arquivos da máquina.** O protocolo previa `CLAUDE_CONFIG_DIR` vazio, sem skills. Mas o agente rodou com permissões amplas e procurou as skills `to-doc` e `experiment-pipeline` no disco. Cópias dessas skills foram lidas em 6 execuções de A (todas menos s1 r2, s2 r3 e s3 r2) e em 3 de C (s2 r2, s2 r3, s3 r2); ver [`audit/tool_calls.json`](audit/tool_calls.json). Em 6 execuções de A e 2 de C, a busca também listou os caminhos dos docs de referência e exports em `scenarios/`. Nenhum comando abriu esses arquivos, e a execução de A que disse ter visto esses caminhos (s1 r1) afirmou não tê-los aberto. Isso não estava previsto no protocolo. Não há sinal de que tenha favorecido C: C já recebia o export.
2. **Perguntas.** O respondedor foi acionado em 4 execuções (A: s1 r3, s2 r1, s2 r3; C: s3 r2) porque a mensagem final tinha "?". Em todas, julgou que o agente já tinha terminado e só listava pontos em aberto, então `questions_count` = 0 nas 18. Pontos em aberto escritos no doc não foram contados.
3. **Tokens.** Cada execução teve uma única chamada do agente, então a soma por chamada é igual ao `modelUsage` da última rodada.
4. **Efeito total, não isolado.** Como registrado no protocolo, em C o export já está no formato-alvo; o resultado mede conteúdo + estrutura.
5. **Docker.** O Docker não está instalado nesta máquina e o pacote `docker.io` não está disponível no apt. `analysis/Dockerfile` e `analysis/analyze.py` estão no pacote, mas a análise foi executada com `python3 analysis/analyze.py` (só biblioteca padrão).
6. Checklist literal, como descrito acima. Nenhuma regra de pontuação foi alterada depois das execuções.

## Reproduzir a análise
```
python3 analysis/analyze.py
# ou, com Docker:
docker build -f analysis/Dockerfile -t boxspec-87 . && docker run --rm boxspec-87
```
Arquivos: `raw/<run_id>.json` (respostas JSON do CLI, decisões do respondedor e arquivos entregues), `analysis/runs.csv`, `analysis/scores.json` (item a item), `analysis/analysis.json`, `runner.log`, `schedule.json`.
