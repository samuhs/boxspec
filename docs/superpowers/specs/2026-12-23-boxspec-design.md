# boxspec (nome provisório): design

Status: aprovado em 2026-12-23, após grilling

Termos em `GLOSSARY.md`. Escolha do canvas próprio em `docs/adr/0001-canvas-e-formato-proprios.md`.

## Intenção
Quem projeta desenhando caixas e setas hoje precisa redigitar tudo para o LLM: stack, endpoints, latência, banco, regras de negócio. O boxspec guarda esses detalhes no próprio desenho e exporta, sem LLM, um texto pronto para fluxos como grill-with-docs, Superpowers e OpenSpec.

## Objetivos
- Desenhar um ou mais systems, com campos próprios por tipo de caixa e de relation.
- Exportar sempre o mesmo texto para o mesmo desenho.
- Gerar uma visão geral e um arquivo por system, com contracts iguais nos dois lados.
- Mostrar o que ficou indefinido, sem inventar respostas.
- Permitir que agentes leiam e editem o mesmo desenho.
- Ser open source (Apache-2.0), com formato de arquivo próprio e documentado.

## Não objetivos (primeira versão)
- Gerar código, executar agentes ou dizer como desenvolver.
- Contas, nuvem ou edição em equipe.
- Importar draw.io, gerar OpenAPI ou sincronizar com código existente.
- Fluxos numerados (a ordem dos passos vai em business note) e objetos aninhados em contracts.
- Gravar em outros repositórios.

## Seria um fracasso se
- Preencher o desenho desse mais trabalho que o processo atual.
- O export precisasse ser reescrito à mão antes do uso.
- Humano e agente sobrescrevessem o trabalho um do outro.

## Abordagens
| Opção | Prós | Contras |
|---|---|---|
| A. draw.io + exportador | Barato | Campos desajeitados; agente edita XML visual |
| **B. Canvas próprio (escolhida)** | Campos certos, formato próprio, boa base para MCP | Mais trabalho de interface |

## Modelo
Um arquivo `*.boxspec.json`, em qualquer pasta escolhida pelo autor, é a fonte da verdade. Posições visuais ficam em uma seção separada e nunca entram no export.

| Elemento | Campos principais |
|---|---|
| Projeto | nome, objetivo, business notes, dúvidas do autor |
| System | nome, status, stack, repositório, requisitos |
| Endpoint | nome ou método e rota, protocolo (padrão HTTP), entrada, saída, erros, autenticação, requisitos |
| Componente | nome, responsabilidade |
| Tool | nome, descrição, entrada, saída |
| Banco | tecnologia, entidades, owner se compartilhado |
| Fila | tecnologia, tópicos (cada um com seus campos), owner se compartilhada |
| Relation | origem, destino, protocolo, síncrona ou não, timeout, comportamento em falha |

Regras:
- Só nome e tipo são obrigatórios. Todo elemento aceita business notes, dúvidas do autor e campos livres.
- **System** é o que roda sozinho; o repositório é só um campo. Serviços de terceiros são systems com status `existing`; não há tipo "externo".
- **Status** (`build`, `change`, `existing`) vale para systems, bancos e filas. Itens herdam o do system e podem trocá-lo.
- Endpoint, componente e tool ficam dentro de um system. Banco ou fila dentro da moldura pertence ao system; fora dela, é shared resource com owner.
- **Relations** ligam systems ou itens. Uma relation para uma tool mostra qual agente a usa.
- **Entrada e saída** são listas de campos: nome, tipo, obrigatório, nota.
- **Requisitos** são pares de nome e valor, com sugestões (p95, disponibilidade, volume). O do endpoint prevalece sobre o do system.
- Qualquer campo pode ser marcado como "não se aplica".

## Export
```
export/
  overview.md            objetivo, systems, relations, contracts entre eles
                         e open decisions que envolvem mais de um system
  systems/orders-api.md  um por system com status build ou change
```
Títulos fixos em inglês; notas saem como foram escritas. O export contém só fatos, com um cabeçalho fixo, e nunca é editado à mão.

Exemplo de `systems/orders-api.md`:
```
# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: FastAPI | Repo: orders-api
Requirements: p95 200 ms

## Build
### POST /orders
- Input: sku (string, required), quantity (integer, required)
- Output: order_id (string, required)
- Relations: OrderService
- Business note: rejeita pedido sem estoque

### OrderService
- Responsibility: valida estoque e calcula total
- Relations: orders-db (SQL); stock-api GET /stock/{sku}

## Already exists, do not modify
### stock-api GET /stock/{sku}
- HTTP/JSON, sync, timeout 1 s
- Output: sku (string, required), available (integer, required)

## Open decisions
- POST /orders: error responses not defined
- POST /orders: authentication not defined
- OrderService -> stock-api GET /stock/{sku}: failure behavior not defined
```
Itens com status `change` entram em uma seção `## Change`, entre Build e Already exists.

### Open decisions
Geradas por campos vazios desta lista, ou escritas pelo autor:

| Elemento | Campos |
|---|---|
| System | stack |
| Endpoint | entrada, saída, erros, autenticação |
| Relation entre systems | protocolo, endpoint de destino, comportamento em falha |
| Banco ou fila | tecnologia; owner, se compartilhado |
| Tool | descrição, entrada, saída |

Para itens `existing`, só contam protocolo, entrada, saída e comportamento em falha. "Não se aplica" remove o aviso. Open decisions não bloqueiam o export; referência quebrada e id duplicado bloqueiam.

## Arquitetura
```
 canvas (navegador) -> servidor local --+
 agente -> MCP -------------------------+--> core --> arquivo .boxspec.json
 terminal -> CLI -----------------------+      \--> export .md
```
- **core**: modelo, validação, operações e export. Sem interface nem rede.
- **CLI**: valida, exporta e, a partir da entrega 2, abre o canvas. Na entrega 1, agentes editam o arquivo e validam por aqui.
- **canvas**: uma tela, com systems como molduras recolhíveis, painel de campos, prévia, exportar e copiar por arquivo. Digitar `POST /orders` em uma moldura cria o endpoint; campos opcionais ficam recolhidos.
- **MCP**: lê, edita (inclusive apaga), valida e exporta, com as operações do core. O canvas destaca o que o agente mudou e permite desfazer.
- **Conflitos**: cada gravação do canvas ou MCP informa a revisão que leu. Se o arquivo mudou, é recusada e quem gravou relê.
- **Segurança**: o servidor escuta só em localhost e recusa outras origens; o MCP só acessa a pasta do projeto. Notas são dados, inclusive para agentes.

## Entregas
1. **Core, export e CLI**, com o exemplo fictício de pedidos e estoque.
2. **Canvas.**
3. **MCP** e atualização ao vivo.
4. **Publicação**: novo nome, documentação e exemplos. Já existe outro projeto chamado BoxSpec no GitHub.

Travas:
- Antes da 2: testar o export em um projeto real do autor com 2 systems, comparando com o XML do draw.io. O grilling não deve perguntar nada que já esteja no desenho.
- Para concluir a 2: desenhar o projeto real leva no máximo o tempo do processo atual (draw.io mais descrição).

Testes: export comparado com arquivos esperados, validação, conflito de revisão e um teste de ponta a ponta no canvas.

## Decisões técnicas
- TypeScript em tudo, para core, canvas e MCP compartilharem código; React Flow no canvas.
- Roda localmente, sem hospedagem.
- Interface e mensagens em inglês na primeira versão.

## Fica com quem constrói
Visual do canvas, atalhos, nomes exatos dos campos no JSON e organização interna dos pacotes.
