# Racional do Export Revisado (C2)

Protótipo escrito manualmente em `inputs/C2.md` representando o que um modo compacto para agentes do exportador Open BoxSpec poderia gerar mecanicamente a partir de `boxspec/examples/orders/orders.boxspec.json` (sem alterar código do `boxspec`).

> **Regra de justiça:** `C2.md` foi redigido **antes** da leitura de `inputs/equivalence-checklist.md` e **sem** ler `acceptance/run_acceptance.py`. Nenhuma mudança foi motivada pelos testes de aceite.

## Contagem de Tamanho (`wc -l -w -c` e caracteres JS)

| Arquivo | Linhas | Palavras | Bytes (UTF-8) | Caracteres | Δ palavras vs B | Δ palavras vs C |
|---|---:|---:|---:|---:|---:|---:|
| `inputs/A.md` | 1 | 117 | 770 | 764 | −84,1% | −89,6% |
| `inputs/B.md` | 25 | 737 | 4.601 | 4.503 | — | −34,3% |
| `inputs/C.md` | 239 | 1.122 | 7.108 | 7.091 | +52,2% | — |
| `inputs/C2.md` | 72 | 651 | 4.330 | 4.310 | **−11,7%** | **−42,0%** |

*(Nota: em caracteres, `C` é +57,5% maior que `B`; `C2` é −4,3% menor que `B` e −39,2% menor que `C`.)*

## Mudanças Aplicadas (C → C2)

### (a) Fonte única por contrato + arquivo único compacto para agentes
- **O que mudou em C2:**
  - Concatenação em arquivo único (eliminando 4 cabeçalhos/arquivos repetidos, 4 blockquotes repetidos e duplicação de `Systems`/`Objective`).
  - O contrato `GET /stock/{sku}` (input, output, erro 404, auth API key, p95 100 ms, custom field `Cache`) é definido **uma única vez** dentro de `stock-api`; a integração `orders-api OrderService -> stock-api GET /stock/{sku}` apenas referencia `see stock-api GET /stock/{sku} above (do not duplicate)`.
  - A relação `stock-api -> orders-api` e a lista de `Open decisions` aparecem **uma única vez** (em `C`, cada uma aparecia 4 vezes).
  - Formatação inline compacta (`|`) para metadados e campos, preservando todos os nomes, tipos, obrigatoriedade, notas e relações originais.
- **Como o exportador gera mecanicamente:** flag `--format agent-compact` (ou `single-file`) que resolve `relation.to` por ID, imprime o contrato completo apenas no endpoint/nó dono e emite referência curta nas integrações e no resumo.
- **Efeito esperado:** redução direta de tokens de entrada/contexto e menor risco de o modelo reler ou divergir entre cópias.

### (b) Política padrão para `Open decisions` (sem novos fatos de domínio)
- **O que mudou em C2:**
  - Os mesmos 4 itens de `Open decisions` foram mantidos integralmente (1 em `orders-api`, 3 em `stock-api -> orders-api`).
  - O blockquote de topo passou de `Ask only about "Open decisions".` para `For Open decisions, follow the policy at the end.`.
  - Adicionada uma única linha genérica sob `## Open decisions`:
    > `Policy: se não houver resposta, assuma a opção mais simples compatível com o desenho e registre a suposição.`
- **Como o exportador gera mecanicamente:** template fixo no rodapé da seção `Open decisions`, idêntico para qualquer projeto.
- **Efeito esperado:** redução de perguntas bloqueantes (`questions_count`) e de retomadas caras (`--resume`), preservando transparência das suposições.

### (c) Exemplos request/response e cenários Given/When/Then derivados do desenho
- **O que mudou em C2:**
  - Exemplos JSON ilustrativos por endpoint gerados apenas dos tipos/notas declarados no schema (`POST /orders`, `GET /orders/{order_id}`, `GET /health`, `GET /stock/{sku}`). Nenhum fixture de teste foi usado (`"sku":"abc"`, `"quantity":1`, `"available":1`, `"ord-1"`, `"promo"`; `"status":"recebido"` é o primeiro valor listado no desenho; `"status":"ok"` em `GET /health` é placeholder convencional de exportador para health-check string).
  - Cenários Given/When/Then derivados estritamente de `authentication`, `input`/`note`, `output`, `errors`, `logic` e `relations[].scenarios` já presentes em `orders.boxspec.json`:
    - `POST /orders`: sucesso com auth válida e estoque; `409` sem estoque; `422` `quantity < 1`; `503` estoque fora do ar.
    - `GET /orders/{order_id}`: auth válida retorna `status` em `{recebido, pago, cancelado}`.
    - `GET /stock/{sku}`: auth válida retorna `sku` e `available` (descontando reservas); `404` sku desconhecido.
    - Integração `OrderService -> GET /stock/{sku}`: preserva literalmente os 2 cenários do desenho (`sku com estoque -> pedido criado`; `stock-api fora do ar -> pedido recusado com 503`).
- **Como o exportador gera mecanicamente:** mapeador determinístico de `type -> valor placeholder` + templates GWT a partir de `errors[]`, `authentication`, `input[].note`, `flows` e `relations[].scenarios`.
- **Efeito esperado:** alvo verificável direto para implementação e testes do próprio agente, sem inflar o tamanho total graças à deduplicação de (a).

## Confusão/Trade-off Declarado
- Como (a), (b) e (c) são testados juntos como um pacote `C2`, o experimento mede o **efeito combinado** do export revisado (não separa isoladamente o efeito de cada mudança). Indícios qualitativos (ex.: queda em `questions_count` aponta para (b); queda de tokens com `questions=0` aponta para (a); melhora em fidelidade aponta para (c)) serão discutidos como hipóteses para ablação futura.

## Verificação Pós-Escrita contra `inputs/equivalence-checklist.md`
Verificado **após** concluir `inputs/C2.md`:
- Todos os **23/23 itens** do checklist estão presentes em `C2.md`, sem omissões de campos, tipos, obrigatoriedade, notas, erros, SLAs, status, relações, cenários ou decisões abertas.
- Nenhum fato de domínio novo foi adicionado. Os únicos acréscimos são estruturais/genéricos: (1) a linha de política padrão de `Open decisions`, (2) placeholders ilustrativos de exemplo JSON (incluindo `"ok"` em `/health`) e (3) reformulação Given/When/Then dos contratos/erros/auth/cenários já existentes no desenho.
- **Nenhuma correção foi necessária** após a checagem contra o checklist.
