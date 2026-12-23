# boxspec (nome provisório): design

Status: aguardando aprovação

## Intenção
Quem projeta desenhando caixas e setas hoje precisa redigitar tudo para o LLM: stack, endpoints, latência, banco, regras de negócio. O boxspec guarda esses detalhes no próprio desenho e exporta, sem LLM, um texto pronto para fluxos como grill-with-docs, Superpowers e OpenSpec.

## Objetivos
- Desenhar um ou mais sistemas, com campos próprios por tipo de caixa e de seta.
- Exportar sempre o mesmo texto para o mesmo desenho.
- Gerar uma visão geral e um arquivo por sistema, com contratos iguais nos dois lados.
- Mostrar o que ficou indefinido, sem inventar respostas.
- Permitir que agentes leiam e editem o mesmo desenho por MCP.
- Ser open source, com formato de arquivo próprio e documentado.

## Não objetivos (primeira versão)
- Gerar código ou executar agentes.
- Contas, nuvem ou edição simultânea entre várias pessoas.
- Importar draw.io, gerar OpenAPI ou sincronizar com código existente.

## Seria um fracasso se
- Preencher o desenho desse mais trabalho que digitar o prompt.
- O export precisasse ser reescrito à mão antes do uso.
- Humano e agente sobrescrevessem o trabalho um do outro.

## Abordagens
| Opção | Prós | Contras |
|---|---|---|
| A. draw.io + exportador | Barato | Campos desajeitados; agente edita XML visual |
| **B. Canvas próprio (escolhida)** | Campos certos, formato próprio, boa base para MCP | Mais trabalho de interface |

Escolha do usuário: B, pela visão de open source com MCP e por entregar algo mais completo.

## Modelo
Um arquivo `*.boxspec.json`, versionado no git, é a fonte da verdade. Posições visuais ficam em uma seção separada e nunca entram no export.

| Elemento | Campos principais |
|---|---|
| Projeto | nome, objetivo, notas de negócio |
| Sistema | nome, repositório, stack, requisitos (ex.: p95), notas |
| Endpoint | método, rota, entrada, saída, erros, autenticação, latência, notas |
| Componente | nome, responsabilidade, notas |
| Banco / fila / externo | tecnologia, entidades ou tópicos, notas |
| Tool de agente | nome, descrição, entrada, saída, notas |
| Relação | origem, destino, protocolo, síncrona ou não, timeout, notas |

- Endpoint, componente e tool pertencem a um sistema. Banco, fila e externo podem ser compartilhados.
- Só nome e tipo são obrigatórios. Todo elemento aceita campos livres.

## Export
```
export/
  overview.md            objetivo, sistemas, relações, notas gerais
  systems/orders-api.md  tudo que esse repositório precisa
  systems/stock-api.md
```
Exemplo de `systems/orders-api.md`:
```
# orders-api
Stack: FastAPI | p95: 200 ms
## Endpoints
### POST /orders
- Uses: OrderService
- Business note: rejeita pedido sem estoque
## Depends on
- stock-api GET /stock/{sku}, HTTP/JSON, timeout 1 s
  (contrato completo repetido aqui)
## Open decisions
- POST /orders: error responses not defined
```
- Contratos entre sistemas aparecem inteiros nos dois arquivos, gerados do mesmo dado.
- Títulos em inglês; notas saem exatamente como foram escritas.
- Avisos (campo vazio relevante, relação sem protocolo, endpoint sem uso) não bloqueiam. Erros (referência quebrada, id duplicado) bloqueiam.

## Arquitetura
```
 canvas (navegador) -> servidor local --+
 agente -> MCP -------------------------+--> core --> arquivo .boxspec.json
 terminal -> CLI -----------------------+      \--> export .md
```
- **core**: modelo, validação, operações (criar, editar, ligar, remover) e export. Sem interface nem rede.
- **canvas**: arrastar caixas, painel lateral de campos, avisos, prévia do export e botão Exportar.
- **CLI**: abre o canvas, valida e exporta.
- **MCP**: ler, editar, validar e exportar, usando as mesmas operações do core.
- **Conflitos**: cada gravação informa a revisão que leu. Se o arquivo mudou, é recusada e quem gravou relê. O canvas atualiza quando o arquivo muda.
- **Segurança**: o servidor escuta só em localhost e recusa outras origens; o MCP só acessa a pasta do projeto. Notas são dados, inclusive para agentes.

## Entregas
1. **Core, export e CLI**, com um exemplo de 2 APIs escrito direto no arquivo. Testar o texto num projeto real com grill-with-docs, contra o XML do draw.io. Se não ajudar, ajustar o export antes de seguir.
2. **Canvas** completo para humano.
3. **MCP** e atualização ao vivo.
4. **Publicação**: documentação, exemplos, licença.

Critério da entrega 1: o grilling não pergunta nada que já esteja no desenho.
Testes: export comparado com arquivos esperados, validação, conflito de revisão e um teste de ponta a ponta no canvas.

## Decisões minhas, abertas a correção
- TypeScript em tudo, para core, canvas e MCP compartilharem código; React Flow no canvas.
- Roda localmente, sem hospedagem.
- "Proprietário" entendido como formato e produto próprios, não código fechado.
- Licença Apache-2.0, pela cláusula de patentes.
- MCP na entrega 3, mas o core já nasce preparado.

## Fica com quem constrói
Visual do canvas, atalhos, nomes exatos dos campos e organização interna dos pacotes.
