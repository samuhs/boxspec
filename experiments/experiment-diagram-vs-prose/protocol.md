# Teste de premissa #87 — desenho de experimento exportado vs prosa — Protocolo pré-registrado

- **Pré-registrado em:** 2026-12-26T19:31:00-03:00 (America/Sao_Paulo, UTC-3), no commit local que adiciona este arquivo, **antes de qualquer execução** do agente.
- **Issue:** [samuhs/boxspec#87](https://github.com/samuhs/boxspec/issues/87).
- **Exportador:** `samuhs/boxspec` main, commit `74b5e50` (o export de experimento entrou em `195a80e`). Os exports dos 3 cenários foram gerados com o exportador real (`npm ci && npm run build && node dist/cli/main.js export <cenário>.boxspec.json`) e os 3 desenhos passaram em `boxspec validate`.

## Pergunta
O export do desenho de experimento do BoxSpec (`diagramKind: "experiment"`, que gera `to-doc.md` + `experiment-pipeline.md`) leva um agente de código a uma primeira entrega mais fiel do que uma descrição em prosa do mesmo experimento?

## Condições
- **A (prosa):** descrição em prosa corrida, em inglês, do experimento (`inputs/<cenário>.A.md`), com todos os fatos do desenho: objetivo, hipótese com H0/H1 e efeito mínimo, premissas com checagens, dados (fonte, janela, unidade, alvo, split, regra anti-vazamento), baseline e referência, métricas com direção e quais são online, variantes e ações de cada veredito, protocolo, orçamento, regra de decisão e a informação de que ainda não há resultado. A prosa **não** usa os títulos nem o formato do `to-doc`/`experiment-pipeline`.
- **C (export):** saída literal do exportador real, `export/to-doc.md` e `export/experiment-pipeline.md`, concatenadas sem edição em `inputs/<cenário>.C.md`, cada uma precedida de uma linha `===== FILE: <nome> =====`.
- As duas condições recebem o mesmo envelope de tarefa (`inputs/wrapper.md`), que pede os dois arquivos em `docs/experiments-doc/experiment.md` e `docs/experiments-pipeline/experiment.md`, proíbe inventar fatos e permite pergunta só se algo necessário estiver realmente não especificado. O envelope não traz os templates das skills.
- **Limitação conhecida e aceita antes de rodar:** em C, o export já é o próprio formato-alvo. O teste mede o efeito total de entregar o export (conteúdo + estrutura), não o efeito isolado da estrutura. Um agente em C pode copiar o export; isso é um uso legítimo do export.

## Cenários
3 cenários sintéticos, sem dados reais, diferentes do exemplo `examples/smote`:
- `s1-churn`: pesos de classe para churn (1 variante de comparação).
- `s2-demand`: features de feriado para previsão de demanda (2 variantes de comparação).
- `s3-ticket`: embeddings de sentença para roteamento de tickets (split por grupo).

Cada cenário tem o desenho (`scenarios/<cenário>.boxspec.json`), o export e o doc de referência (`scenarios/<cenário>/reference-to-doc.md` e `reference-experiment-pipeline.md`, iguais ao export).

## Delineamento
- 3 cenários × 2 condições × 3 repetições = **18 execuções**.
- Ordem aleatorizada com `random.Random(20261226).shuffle` (`schedule.json`).
- Agente: Claude Code CLI 2.1.358, modelo `claude-opus-5-6`, `claude -p --output-format json --permission-mode bypassPermissions`, `--max-turns 40`, timeout de 1200 s por chamada.
- Repositório Git vazio e novo por execução; `CLAUDE_CONFIG_DIR` vazio e exclusivo por execução (sem plugins, sem skills instaladas).
- Até 3 execuções em paralelo.
- **Perguntas:** se a mensagem final do agente contém `?`, um respondedor automático (mesmo modelo, chamada separada, `--max-turns 1`) decide se o agente parou para perguntar e responde **só** com a especificação da mesma condição; o que não estiver nela recebe `não especificado, decida você`. A sessão é retomada com `--resume`, no máximo 5 retomadas. Tokens do respondedor são registrados à parte.
- **Falhas de infraestrutura** (erro do CLI, timeout sem resposta, sessão ausente): uma nova tentativa, do zero, em diretório novo, com a anterior registrada em `prior_attempts`. **Limite de uso/taxa:** parada limpa, registro e retomada posterior.
- Não há rodada de correção executada: "correções necessárias" é derivada da pontuação (abaixo).

## Primeira entrega e pontuação
- Primeira entrega = arquivos presentes no repositório quando o agente termina (incluindo retomadas por perguntas).
- Descoberta dos arquivos: doc = `docs/experiments-doc/experiment.md`, senão o primeiro `.md` em `experiments-doc/` ou chamado `to-doc.md`, senão o primeiro `.md` sem "pipeline" no nome; pipeline = `docs/experiments-pipeline/experiment.md`, senão o primeiro `.md` em `experiments-pipeline/` ou com "pipeline" no nome. Arquivo ausente zera os itens daquele escopo.
- Checklist fechado e congelado por cenário (`checklists/<cenário>.json`), pontuado por `harness/score.py` com regex sobre texto normalizado (minúsculas, sem negrito, símbolos ≥/≤ convertidos). Cobre: enunciado da hipótese, H0, H1, efeito mínimo; cada premissa com sua checagem; baseline e valor de referência; métrica primária offline com direção, secundárias e guardrails com direção, métrica online marcada como online; cada variante (inclusive as ações dos ramos de decisão, que o exportador trata como variantes) como story "As a …"; fonte, janela, unidade e alvo; split; regra anti-vazamento; seeds, repetições, reamostragem, nível de confiança; orçamento; regra de decisão; um ramo por veredito (confirma, com sua condição, refuta, inconclusivo); Resultado ausente no doc; pipeline: E1 é o baseline, E1 sem bloqueio, cada variante bloqueada por E1, todos os experimentos `not-implemented`, Resultado ausente.
- Checagem antes do congelamento: os docs de referência pontuam 100% nos 3 cenários (40/40, 44/44, 40/40). A prosa usada como se fosse a entrega pontua só os itens de conteúdo e falha os de formato (stories e pipeline), como esperado.

## Métricas
- **Primária:** fidelidade da primeira entrega = itens satisfeitos / itens do checklist do cenário.
- **Secundárias:** perguntas feitas (`questions_count`); correções necessárias (= itens não satisfeitos); tokens do agente excluindo cache read (= input + output + cache creation do `modelUsage`, somado sobre as chamadas do agente na sessão); tempo de parede da primeira entrega (inclui o respondedor).
- Reportadas junto: tokens incluindo cache read e tokens do respondedor.

## Análise e regra de decisão
- Pares por cenário × repetição (9 pares). Diferença C − A por par.
- IC 95% bootstrap pareado percentil, 10.000 reamostragens dos 9 pares, seed `20261226` (deslocada por métrica). Médias por condição com IC bootstrap simples.
- **Regra:** o resultado só é **positivo** se o limite inferior do IC 95% de C − A na fidelidade for **maior que zero**. Todas as secundárias são reportadas com IC, sem entrar na regra.
- `analysis/analyze.py` recalcula tudo a partir de `raw/` e dos checklists; `analysis/Dockerfile` roda a análise em contêiner.
- Os logs brutos (`raw/<run_id>.json`: prompts não, mas todas as respostas JSON do CLI, decisões do respondedor e arquivos entregues) são publicados sanitizados: sem token e com o diretório pessoal trocado por `~`.

## Publicação
O resultado entra no pacote seja qual for. Nada é enviado a repositório remoto por este trabalho.
