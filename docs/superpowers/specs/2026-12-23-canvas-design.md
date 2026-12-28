# Entrega 2: canvas e texto de integração

Status: aprovado em 2026-12-23

Complementa `2026-12-23-boxspec-design.md`. Termos em `GLOSSARY.md`; formato em `docs/guia-do-formato.md`. Itens marcados com **(proposta)** foram decididos por quem escreveu este documento e podem ser corrigidos.

## Intenção
O autor é arquiteto de IA. Ele decide linguagem, framework e conexões, desenha o sistema e perde mais tempo **descrevendo o desenho para o agente** do que desenhando. Quando um projeto vira dois, escreve o mesmo conteúdo duas vezes e uma terceira para testar a integração.

Cada decisão deve ser registrada uma única vez, na hora do desenho, e virar os três textos.

## Objetivos
- Criar e editar um diagram no navegador, sem abrir o JSON.
- Registrar uma decisão digitando uma linha, sem passar por formulário.
- Copiar o texto pronto de cada system, da visão geral e da integração.
- Ver as open decisions enquanto desenha.
- Nunca perder nem sobrescrever trabalho, do autor ou de um agente.

## Não objetivos
- MCP e atualização ao vivo quando um agente edita (entrega 3).
- Interpretar texto livre com LLM. O texto rápido tem regras fixas.
- Contas, nuvem, edição em equipe, celular, exportar imagem, importar draw.io.
- Gerar ou executar os testes de integração. O export só descreve o que verificar.

## Seria um fracasso se
- Desenhar um projeto real levasse mais tempo que hoje (draw.io mais descrição).
- O autor ainda precisasse completar o texto à mão antes de colar.
- Uma gravação da tela apagasse uma edição feita por fora.

## Abordagens
| Opção | Prós | Contras |
|---|---|---|
| 1. Painel de formulário | Simples; mostra todos os campos | Muitos cliques |
| **2. Texto rápido na caixa, com painel de apoio (escolhida)** | Rápido para quem já decidiu | Mais trabalho; atalhos a aprender |
| 3. Agente preenche, autor revisa | Menos digitação | Gasta tokens; pode errar uma decisão |

A 3 continua possível: usa o mesmo arquivo.

Para o texto de integração, o autor escolheu gerar um arquivo próprio em vez de reaproveitar o `overview.md`, que não diz o que verificar.

## Parte 1: `integration.md`
Funciona pelo terminal, sem depender da tela.

- Uma relation aceita `scenarios`: lista de textos de uma linha, cada um com um caso e o resultado esperado.
- `export` gera `export/integration.md` quando há ao menos uma relation entre systems ou com um shared resource. Sem nenhuma, o arquivo não é gerado.
- Ele se basta: traz nome e objetivo do projeto, os dados dos systems e shared resources ligados por essas relations e, para cada uma, o contract seguido dos cenários.
- O contract é o mesmo texto dos outros arquivos. Os cenários aparecem só aqui **(proposta)**, para não alongar os arquivos de quem constrói.
- Relation sem cenários aparece só com o contract e não gera open decision **(proposta)**, para não criar avisos em todo diagram atual.
- `scenarios` em uma relation dentro de um único system é erro **(proposta)**, porque nenhum arquivo o mostraria.
- As open decisions das relations mostradas aparecem no fim.
- `overview.md` e `systems/*.md` não mudam. Schema e guia passam a incluir o campo.

```
# Orders and stock: integration
> Everything below is decided. Ask only about "Open decisions".

## Systems
### orders-api
Status: build | Stack: FastAPI | Repo: orders-api
### stock-api
Status: change | Stack: Go | Repo: stock-api

## Integrations
### orders-api OrderService -> stock-api GET /stock/{sku}
- Protocol: HTTP/JSON
- (restante do contract)
- Scenarios:
  - sku com estoque: pedido criado
  - stock-api fora do ar: pedido recusado com 503
```

## Parte 2: abrir o canvas
`boxspec open <diagram>` inicia o servidor local, abre o navegador e mostra o endereço no terminal. `Ctrl+C` encerra.

- Se o arquivo não existe, é criado um diagram vazio, com o nome tirado do nome do arquivo **(proposta)**. Se a pasta não existe, é erro.
- Se o arquivo tem erros de validação, a tela os lista com linha e correção, sem permitir edição, até que o arquivo seja corrigido por fora **(proposta)**.
- Um servidor começa com um diagram. `Import` abre outros no mesmo servidor, cada um com o seu token.

## Parte 3: a tela
Layout inspirado no draw.io, pedido pelo autor depois de usar a primeira versão da tela. O nome visível do produto é **Open BoxSpec**; o comando, o pacote, a extensão dos arquivos e o export continuam com `boxspec`.
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◧▶≡ Open BoxSpec │ Pedidos  ✓ Saved              ◐ Theme  [Export]  [Copy ▾] │
│                  │ File  Edit  View  Settings  Help                          │
├──────────────────────────────────────────────────────────────────────────────┤
│ [▤] ↶ ↷ [▸ Select] [✋ Move] [↗ Link] [Style]              pedidos.boxspec [▥]│
│┌ Shapes ────────┐                                    ┌ POST /orders ─── F4 x┐│
││ Search…        │   ╭─ ⇄ orders-api ────╮            │ ● ● ● ● ● ● ●       ⚙││
││ Systems        │   │ Python, FastAPI   │            │ ⇄ Contract  ? 1 open ⌄│
││  ⇄API ⚙Worker  │   │ ▸ POST /orders    │            │  Input               ││
││  ⤳DAG ▭Frontend│   │ ⚙ envia-email     │            │  sku  string required││
││  ✦Agent ◇System│   ╰────────┬──────────╯            │  Errors              ││
││ Data           │            ▼                       │  409  sem estoque    ││
││  ⛁Database ≡Queue       [≡ fila ≡]                  │ ☑ Requirements      ⌄││
││ Inside a system│                                    │ ▭ Notes and questions││
││  Endpoint Tool │  > quick text: POST /orders        │ ◇ General           ⌄││
│└────────────────┘  ? 3 open decisions   − 100% +  ⛶  └──────────────────────┘│
└──────────────────────────────────────────────────────────────────────────────┘
```
- **Paleta à esquerda**, com busca: arrastar uma forma para o desenho ou clicar nela cria a caixa, já selecionada e com o nome pronto para digitar.
- **Onde se solta define o que é criado:**

| Forma | No fundo | Dentro de um system |
|---|---|---|
| API, worker, DAG, frontend, agent | System com o `kind` | Componente com o `kind` |
| System, para um serviço de terceiros ou outro sem `kind` | System sem `kind` | Recusado, com o motivo |
| Database, queue | Shared resource | Banco ou fila do system |
| Endpoint, tool, component | Recusado, com o motivo | Item do system |

- Clicar em uma forma, ou `Enter` nela, vale como soltar no system selecionado ou, sem system selecionado, no fundo.
- **Cada entidade tem desenho próprio**, que a distingue sem depender de cor: banco em cilindro, fila com mensagens, DAG com nós ligados. Dentro de um system, os itens ficam em lista, cada um com seu ícone.
- Paleta e painel flutuam sobre o desenho e podem ser fechados. A tela lembra a escolha, também quando o comando é iniciado de novo. Um clique em uma caixa ou seta abre o painel fechado; arrastar, ligar, repetir um estilo e `Tab` não.
- **Cabeçalho**: em uma linha, marca e menus à esquerda; no centro da página, nome do diagram, que se muda ali mesmo, nome do arquivo, tipo do diagram e estado da gravação; à direita, tema, exportar e copiar. Em janela estreita, o diagram fica acima dos menus. Abaixo, em uma linha fina, as ferramentas do desenho: mostrar painéis, desfazer, refazer, selecionar, mover a vista, ligar e repetir um estilo. Embaixo do desenho: texto rápido, open decisions e zoom.
- **Menus** `File`, `Edit`, `View`, `Settings` e `Help`, só com o que funciona, cada entrada com o seu atalho. Seguem o padrão de teclado de uma barra de menus: setas, `Enter`, `Esc`, e o foco volta para onde estava.
- Ficam de fora: desenho livre, várias páginas e compartilhar. Formas genéricas, molduras de projeto, cores e linhas entraram depois, a pedido do autor: `2026-12-24-free-shapes-design.md`.

### Painel de campos
O painel é lido muito mais do que alterado. Um valor parece texto e só ganha contorno sob o mouse ou com o foco.

- Os campos ficam em **seções** com título e ícone, que podem ser fechadas. Uma seção fechada continua assim nas outras caixas, até a página ser recarregada. Ir a um campo por uma open decision abre a seção dele.

| O quê | Seções, em ordem |
|---|---|
| Diagram | General, Notes and questions |
| System | Technology, Requirements, Notes and questions, General |
| Endpoint | Contract, Requirements, Notes and questions, General |
| Tool | Contract, Notes and questions, General |
| Componente | What it does, Notes and questions, General |
| Banco, fila | Data, Notes and questions, General |
| Relation | Contract, Behavior, Ends, Notes and questions, General |
| Forma, flow, project | Uma só |

- O nome fica em General, porque o alto do painel já o mostra e `F2` o altera.
- Entrada e saída são uma tabela: nome, tipo e uma marca que alterna entre `required`, `optional` e `required?`, quando ninguém disse. A nota ocupa uma segunda linha só quando existe ou é pedida.
- Em `errors` e `scenarios`, o código ou o caso aparece separado do resto. É só apresentação: o texto digitado e o formato são os mesmos.
- Uma open decision tem a marca `? to decide` no campo, e o título da seção diz quantas há. Um campo vazio que não é uma decisão fica apenas claro.

### Tema e preferências
- `Theme`, no cabeçalho e em `Settings`: `System`, `Light` ou `Dark`. A página já abre no tema escolhido, sem mostrar o outro antes.
- `Settings` tem só mais duas escolhas: a grade do desenho e como os painéis ficam ao abrir a página (como foram deixados, abertos ou fechados). Nenhuma altera o diagram ou o export.
- As preferências ficam em um cookie de `127.0.0.1`, `boxspec-settings`. Cada execução usa outra porta, e o `localStorage` de uma não existe na outra; o cookie vale para todas. Outra aba o lê ao receber o foco.

### `kind`
- Systems e componentes aceitam `kind`, opcional: um texto de uma linha que diz o que a caixa é. `api`, `worker`, `dag`, `frontend` e `agent` têm desenho próprio; qualquer outro valor, como `cron`, é aceito e usa o desenho comum **(proposta)**.
- O export mostra `Kind: worker`. Sem `kind`, nada muda no export e não há open decision.
- `kind: worker` no texto rápido e um campo no painel alteram o valor.

### Regras da tela
- Systems são molduras recolhíveis, com seus itens dentro. Shared resources ficam fora das molduras.
- Status visível em cada system e nos itens que o trocam, com texto além da cor.
- Clicar em algo abre o painel lateral com **todos** os campos, inclusive "não se aplica", dúvidas, notas e campos livres.
- Relations são criadas arrastando de uma caixa a outra ou por texto rápido.
- Clicar em uma open decision seleciona a caixa ou seta e abre o campo.
- Mover caixas altera só `layout`. Um elemento sem posição recebe uma automática, gravada apenas quando o autor move algo **(proposta)**.
- Tudo o que se faz com o mouse, menos mover caixas, também se faz pelo teclado.
- Interface em inglês, como o export. O texto do autor fica como foi escrito.

### Texto rápido
Uma linha fica sempre visível embaixo do desenho, e `Enter` leva o cursor até ela. Sem nada selecionado, ela cria systems e shared resources. Com um system selecionado, cria itens ou altera o system. Com um item, shared resource ou relation, altera o selecionado. A tela mostra o que vai acontecer antes de `Enter`.

| Onde | Digitar | Resultado |
|---|---|---|
| Desenho | `orders-api: Python, FastAPI` | System com stack |
| Desenho | `db rates: PostgreSQL`, `queue events: RabbitMQ` | Shared resource com tecnologia |
| System | `POST /orders` | Endpoint (método HTTP conhecido e rota) |
| System | `endpoint Quote: gRPC` | Endpoint com protocolo |
| System | `OrderService: valida estoque` | Componente com responsabilidade |
| System | `tool find_orders: busca pedidos` | Tool com descrição |
| System | `db orders-db: PostgreSQL`, `queue jobs: Redis` | Banco ou fila do system |
| System | `stack: Python, FastAPI`, `repo: orders` | Campo do system |
| System ou componente | `kind: worker` | O que a caixa é |
| Endpoint ou tool | `in: sku string*, coupon string?` | Entrada; `*` obrigatório, `?` opcional, sem marca fica indefinido |
| Endpoint ou tool | `out: order_id string*` | Saída |
| Endpoint | `err: 409: sem estoque` | Acrescenta um erro |
| Endpoint | `auth: Bearer JWT` | Autenticação |
| Banco | `entities: orders, coupons` | Entidades |
| Fila | `topic order.created: order_id string*` | Acrescenta um tópico |
| Shared resource | `owner: orders-api` | Owner, pelo nome |
| System ou endpoint | `req p95: 300 ms` | Requisito |
| Item | `-> stock-api GET /stock/{sku}` | Relation; sugere os destinos enquanto digita |
| Relation | `protocol: gRPC`, `sync`, `async`, `timeout: 1 s`, `fail: recusa com 503` | Dados da relation |
| Relation | `case: sku sem estoque: pedido recusado` | Acrescenta um cenário |
| Qualquer um | `status: change`, `note: …`, `? …` | Status, business note, dúvida do autor |
| Campo que aceita | `auth: n/a` | "Não se aplica" |

- `-> destino` também vale em systems e shared resources. Ao criar uma relation, ela fica selecionada, pronta para receber os dados.
- Os prefixos da tabela são reservados em todo lugar. Fora de onde aparecem, a linha é recusada com o motivo, para que um texto digitado na caixa errada não crie nada. Sem prefixo, o texto antes do primeiro `:` é o nome. Para usar um prefixo como nome, crie com outro nome e renomeie.
- Várias linhas coladas valem para a mesma caixa, são aplicadas em ordem, param na primeira com problema e contam como um só passo para desfazer.
- Campos de valor único são substituídos; `in`, `out` e `entities` substituem a lista inteira; `err`, `topic`, `case`, `note`, `?` e `req` acrescentam. `req` com nome repetido e `topic` com nome repetido substituem o existente.
- Texto que não pode ser entendido ou deixaria o diagram inválido não altera nada: a linha continua lá, com o motivo.
- Uma lista de atalhos fica a um clique.

### Copiar e exportar
- Há um botão de copiar para cada system que gera arquivo, para a visão geral e para a integração. O texto é idêntico ao do `export`.
- `Export` grava os arquivos com as mesmas regras do comando, inclusive a recusa quando a pasta é de outro diagram e o aviso de arquivos que sobraram.

### Importar

`Import`, ao lado de `Export` e no menu `File`, troca o diagram da página por outro `.boxspec.json` do computador, que continua sendo editado no arquivo original.

- **Abordagens**: abrir o original, escolhida pelo autor, ou gravar uma cópia ao lado do diagram atual, que deixaria duas versões do mesmo desenho. O navegador não diz onde está um arquivo escolhido na janela dele, por isso a lista é da própria página.
- A lista tem os últimos diagrams abertos, guardados em `~/.boxspec/recent.json`, e as pastas do computador, só com pastas e arquivos `.boxspec.json`. O que começa com ponto não aparece.
- Antes da troca, tudo o que foi digitado é gravado. Se algo não puder ser gravado, ou se o arquivo escolhido tiver erros, a página diz o motivo e fica onde está.
- Cada diagram tem o seu token no mesmo servidor. Uma aba que ficou em outro diagram continua nele, e "Voltar" no navegador retorna ao anterior, com o seu histórico de desfazer.
- A pasta `export/` não pode ser importada: ela não guarda posições nem aparência.

## Salvar sem perder trabalho
- Cada alteração é uma operação do core: recebe o conteúdo atual do arquivo e devolve o novo ou os problemas. A tela nunca monta JSON por conta própria. O MCP usará as mesmas operações.
- Uma operação nunca grava um diagram inválido. Campos vazios são permitidos e viram open decisions.
- Só o trecho alterado muda no arquivo, para manter a formatação e diffs pequenos.
- Ids são criados a partir do nome, ficam únicos e não mudam quando o nome muda.
- A tela salva a cada operação concluída, sem botão. A gravação é atômica.
- Cada gravação informa a revisão lida, calculada do conteúdo do arquivo. Se ele mudou por fora, a gravação é recusada. Quando a alteração mexe em outra coisa, a tela a refaz sobre o arquivo novo. Quando mexe na mesma, ou o arquivo tem erro, a tela mostra a alteração que não entrou, com um botão para copiá-la, e oferece recarregar. Ela acompanha o arquivo enquanto está visível (ver `2026-12-28-mcp-design.md`).
- Desfazer e refazer valem para a sessão e incluem o que mudou por fora com a tela aberta.
- Apagar um system apaga seus itens e as relations ligadas a eles, e limpa o `owner` que apontava para ele. A tela diz quantos elementos saíram e oferece desfazer.
- Se o servidor cair, a tela avisa, para de aceitar edições e mantém visível o que não foi salvo.

## Segurança
- O servidor escuta só em `127.0.0.1`, em uma porta livre, e confere `Host` e `Origin`.
- O endereço leva um token da sessão, exigido em todas as chamadas que leem ou alteram o diagram.
- A tela só grava o diagram do seu token e o export dele. O único caminho que vem do navegador é o de `Import`, para listar uma pasta ou abrir um `.boxspec.json`.
- O cookie de preferências tem só tema, grade e painéis, com `SameSite=Strict`. O token e qualquer dado do diagram nunca entram nele, porque outros servidores locais também o recebem. O que se lê dele é comparado com os valores conhecidos, e o resto é ignorado. Com cookies bloqueados a tela funciona com os valores padrão.
- Textos do diagram são mostrados como texto, nunca como HTML. Nada é buscado na internet.
- Quem tem o token de um diagram pode listar pastas e abrir outros arquivos `.boxspec.json` do computador. Nenhum outro arquivo é lido, e a listagem dá só nomes e caminhos.

## Arquitetura
```
navegador (React, React Flow) --HTTP--> servidor local (node:http) --> core --> .boxspec.json
```
- Tudo no mesmo pacote. O core continua sem disco, rede ou interface, e passa a ter as operações e o texto rápido.
- O servidor lê, compara a revisão e grava. A escrita do export é a mesma da CLI.
- React, React Flow e a ferramenta de build são dependências de desenvolvimento: a tela é entregue já montada. **(proposta)**

## Testes
- `integration.md`: pela CLI, como na entrega 1.
- Tela: em um navegador real, sobre `boxspec open` com uma pasta temporária, conferindo o que aparece, o que é copiado e o arquivo gravado. Exige Playwright como dependência de desenvolvimento **(proposta)**.
- Regras puras da tela, como quem entra em uma moldura e o que fica parado, podem ser testadas direto na interface do módulo que as concentra, sem navegador. Arraste, foco, contraste e o que o autor vê continuam em um navegador real.
- O que a sessão aceita e quando, com conflito, gravação lenta ou resposta perdida, pode ser testado na interface dela, sobre um arquivo real e sem a rede no meio.
- Casos mínimos: criar dois systems e uma integração só pelo teclado e obter o mesmo export que a CLI; cada linha da tabela de texto rápido; arquivo alterado por fora; desfazer uma exclusão; arquivo com erros; chamada sem token ou de outra origem recusada.

## Ordem sugerida
1. `integration.md` e `scenarios`.
2. `boxspec open` mostrando o diagram, com open decisions e botões de copiar.
3. Operações do core, gravação com revisão, desfazer e mover caixas.
4. Texto rápido para systems, shared resources e itens.
5. Relations por texto e por arraste, com cenários.
6. Painel lateral com todos os campos.
7. `kind` no formato e no export.
8. Novo layout, com a paleta de formas.
9. Export pela tela e projeto real.

Cada passo é útil sozinho. O autor já pode copiar os textos pelo navegador no 2 e desenhar no 5.

## Pronto quando
O autor desenha um projeto real com dois systems em no máximo o tempo do processo atual, cola os três textos sem completar nada à mão, e o grilling não pergunta o que já está no desenho. Isso inclui o teste do export que o design original previa antes do canvas e que o autor preferiu fazer aqui.

## Fica com quem constrói
Visual, cores, atalhos de teclado além dos citados, posição automática das caixas e organização interna dos arquivos.
