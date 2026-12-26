# Experimento 4 — Custo até 100% correto com cache quente (warm-cache cost-to-correct) — Pré-registro

Data do pré-registro: 2026-12-25 (BRT). Commit próprio, anterior a qualquer execução do Exp4.

## Pergunta
O Exp3 mediu rodadas, tokens e tempo até 15/15 testes de aceitação, mas retomou as sessões do piloto/Exp2 um dia depois da primeira passada, com o cache de prompt frio, o que inflou o custo das correções (a primeira chamada após `--resume` regravou o histórico como `cache_creation`). O Exp4 remove essa ressalva: para cada execução, faz-se uma primeira passada nova e, logo em seguida, as rodadas de correção na mesma sessão, com o cache quente.

## Desenho
- Condições A (descrição curta, 117 palavras), B (prosa equivalente, 737 palavras), C (export BoxSpec atual, 1.122 palavras), C2 (export revisado, 651 palavras); mesmos arquivos `inputs/*.md` e mesmo `inputs/wrapper.md` do piloto/Exp2.
- Fluxos superpowers, pstack, aihero, com os mesmos plugins fixados e as mesmas configurações (`claude-configs/<flow>`, copiadas para um `CLAUDE_CONFIG_DIR` isolado por execução, como em `runner/run_parallel.py`): superpowers `522986dabe61efd8bee711a6ffe30df679cf6195`, pstack `01a302959b3b1645687ed8692d24945daf7b031a`, aihero `688f28b1fffc493a91d0d92f4a41ec1a8a853194`.
- 3 repetições por célula: 4 × 3 × 3 = 36 execuções novas.
- Ordem aleatorizada com seed fixa 20261226 (`schedule_exp4.json`, `random.Random(20261226).shuffle`).
- Modelo `claude-opus-5-6`, Claude Code 2.1.358, `--max-turns 60`, timeout de 1800 s por invocação, `--permission-mode bypassPermissions`.
- Concorrência: 3 workers, como no piloto paralelo, Exp2 e Exp3, com as mesmas portas exclusivas por worker (8080/8081, 8180/8181, 8280/8281). Cada worker executa a primeira passada e as correções da mesma execução em sequência, sem intercalar outra execução entre elas.
- Workspaces novos em `exp4_warm_cache/runs/<run_id>` e configs novas em `exp4_warm_cache/claude-configs-runs/<run_id>`. Nada em `runs/` ou `claude-configs-runs/` é escrito ou sobrescrito; o runner recusa diretórios já existentes.

## Protocolo por execução
1. Primeira passada exatamente como `runner/run_parallel.py`: prompt = wrapper + entrada; mesmo respondedor automático (mesma instrução, recebe a entrada da condição como especificação; até 5 retomadas por perguntas); mesmas variáveis de porta.
2. Pontuação pela suíte congelada `acceptance/run_acceptance.py` (T01–T15), nas portas do worker.
3. Se < 15/15, imediatamente (no mesmo worker, logo após a pontuação) aplica-se o protocolo de correção do Exp3 na MESMA sessão: `claude -p <feedback> --resume <session_id>`, cwd = workspace da execução, `CLAUDE_CONFIG_DIR` = config isolada da execução. Feedback padronizado de revisor de `feedback_mapping.json` (cópia byte a byte do arquivo do Exp3, sha256 `c8f132bfc912a6f23933b8d2e8d19a0cf1020ac15409bccfd0d5356475fb4cb4`): preâmbulo "I reviewed the project and these requirements are still missing:" + "- <frase>" por teste ainda falhando + "Fix them and confirm when you are done." Nunca código, id ou nome de teste. Sem respondedor nas correções. Nova pontuação após cada rodada; o feedback seguinte lista só o que ainda falha. Máximo de 5 rodadas.
4. Execução ainda < 15/15 após 5 rodadas: censurada.
5. Registra-se o intervalo (s) entre o fim da pontuação da primeira passada e o início da primeira correção, para documentar que o cache estava quente.

## Falhas de infraestrutura
- Erro de infraestrutura = primeira passada com erro (payload ausente, erro de API não relacionado a limite, timeout), sessão sem `session_id`, falha do harness de aceitação (arquivo de saída não gerado) ou exceção do runner. Nesse caso a execução é refeita uma única vez, do zero, em diretórios novos (`<run_id>__a2`); a tentativa falha é movida para `exp4_warm_cache/attempts/` (nada é apagado) e o fato é registrado.
- Limite de uso/taxa: parada limpa do pool; a execução interrompida é refeita do zero em diretório novo quando o runner for relançado, e a interrupção é registrada.
- Atingir `--max-turns` não é erro de infraestrutura (mesmo tratamento do piloto): a execução é pontuada como está.

## Métricas por execução
- `first_pass_passed`: pontuação da primeira passada (0–15).
- `correction_rounds`: rodadas de correção até 15/15 (0 se a primeira passada já deu 15/15).
- `total_tokens_excl_cache_read` (primária, mesma definição do Exp3): `modelUsage` cumulativo da última invocação do agente (última correção, ou última rodada da primeira passada se não houve correção) somando input + output + cache_creation sobre todos os modelos (inclui subagentes). Tokens do respondedor automático ficam fora, reportados à parte.
- `total_tokens_incl_cache_read`: idem, somando `cache_read_input_tokens`.
- `total_wall_s` (mesma definição do Exp3): parede da primeira passada (`started_at` até o fim da pontuação da primeira passada, inclui respondedor e suíte) + soma da parede das invocações de correção (sem a suíte entre rodadas).
- `questions_count`: perguntas contadas pelo respondedor na primeira passada (como no piloto).
- `censored`, `reached_100`, tentativas anteriores/infra.

## Estatística
- Por condição (agrupado sobre os fluxos, n = 9; e por fluxo): média da primeira passada, fração que precisou de correção, média/mediana de rodadas, média/mediana de tokens totais com e sem cache read, tempo de parede (média e soma), perguntas.
- Diferenças de médias C−A, C2−A, B−A, C−B, C2−B para rodadas, tokens (sem e com cache read) e tempo, com IC 95% bootstrap percentil (10.000 reamostragens, reamostragem independente dentro de cada condição), mesmo método do Exp3 (`boot_ci`). Seeds determinísticas: `20261224 + int(sha256("20261224|escopo|par|métrica|exp4")[:8], big) % 1000000`.
- Sensibilidade sem outliers: regra de Tukey pré-registrada, aplicada sobre `total_tokens_excl_cache_read` de todas as 36 execuções: outlier se > Q3 + 1,5·IQR ou < Q1 − 1,5·IQR (quartis pelo método exclusivo de `statistics.quantiles(n=4)`). Também se reporta a sensibilidade de censura com rodadas = 6 para censuradas, como no Exp3.
- **Critério primário (igual ao pedido, na linha do Exp3):** uma condição de export (C ou C2) vence A se seus tokens totais médios até 100% (sem cache read) forem menores e o IC 95% de export − A estiver totalmente abaixo de 0, agrupado sobre os fluxos. Reporta-se também o critério literal do Exp3 (médias menores em tokens E em rodadas).
- Comparação descritiva com os números do Exp3 (`exp3_cost_to_correct/results/`).

## Diagnóstico de cache quente
Para cada execução corrigida, a partir do transcript da sessão, verifica-se a primeira chamada de API da primeira correção: registra-se `cache_read` e `cache_creation` dessa chamada e aplica-se a regra pós-hoc do Exp3 (cache frio se `cache_read` ≤ 1,5 × cache_read da primeira chamada da sessão e `cache_creation` ≥ 50% do prompt da chamada anterior). É diagnóstico; não altera a métrica primária.
