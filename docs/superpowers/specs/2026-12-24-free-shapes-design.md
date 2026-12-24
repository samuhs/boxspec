# Formas genéricas, molduras de projeto e aparência

Status: aprovado em 2026-12-24

Complementa `2026-12-23-canvas-design.md`. Itens marcados com **(proposta)** foram decididos por quem escreveu este documento e podem ser corrigidos.

## Intenção
O autor quer completar o desenho com a liberdade do draw.io, sem deixar de obter o texto para o agente. O caso inicial: uma API com um endpoint e, ao lado, três caixas com a pseudológica do que acontece no código dele. Ele também quer dizer de qual projeto é cada parte do desenho e escolher cores e linhas.

## Regras gerais
- Todos os campos novos são opcionais. Diagrams atuais continuam válidos e o export deles não muda.
- Tudo segue as regras da tela: operações do core, desfazer, gravação com revisão, uso pelo teclado, modo claro e escuro, textos do autor nunca como HTML.
- Schema, guia, glossário e exemplo acompanham cada parte.

## Parte 1: formas genéricas
- Um grupo `Generic` na paleta tem retângulo, círculo, triângulo e losango. Cada forma tem um texto livre, de uma ou mais linhas, e pode ser solta em qualquer lugar, inclusive sobre um system. Ela nunca vira item dele.
- No formato:
```json
"shapes": [{ "id": "valida", "shape": "rectangle", "text": "valida estoque" }],
"flows": [{ "id": "create-valida", "from": "create", "to": "valida", "label": "sim" }]
```
- `shape` é `rectangle`, `circle`, `triangle` ou `diamond`. Os ids são únicos no diagram inteiro.
- **Flow** é a seta que tem uma forma em pelo menos uma das pontas; a outra pode ser uma forma, um system, um item ou um shared resource. `label` é opcional, de uma linha. Um flow não é uma relation: não tem protocolo nem contract e nunca gera open decision.
- Ligar duas caixas pela tela cria um flow se uma delas for uma forma e uma relation nos outros casos.
- Apagar uma forma ou um elemento apaga os flows ligados a ele. As outras formas ficam.
- Mover um system não move as formas ao redor **(proposta)**.
- Texto rápido, com uma caixa ou forma selecionada: `step valida estoque` cria um retângulo ligado a ela e o seleciona, para digitar o próximo; `-> nome` liga a uma caixa ou forma existente. Em um flow, `label: sim` **(proposta)**.

### No export
A seta define a que as formas pertencem. As que são alcançadas a partir de um elemento, seguindo os flows, são a lógica dele e aparecem na sua seção, no arquivo do system:
```
### POST /orders
- Logic:
  1. valida estoque
  2. tem estoque?
     - sim:
       1. grava pedido
     - não:
       1. erro 409
```
- Uma sequência vira lista numerada; mais de uma saída vira ramos, com o `label` ou, sem ele, só o texto. Um passo já escrito é citado em vez de repetido, para que laços e ramos que se juntam terminem.
- Um passo que chega a um elemento, como um banco, cita o nome dele e para ali.
- Uma forma que aponta para um elemento sem ser alcançada por nenhum aparece na seção dele como nota do desenho **(proposta)**.
- As demais saem em uma seção própria do `overview.md`, junto com as ligações entre elas.
- A forma geométrica não vai para o texto. A lógica é interna, então não aparece nos contracts nem no `integration.md`.

## Parte 2: moldura de projeto
- `Project`, na paleta, cria uma moldura de interior vazio que só recebe um nome. Ela pode ser redimensionada.
- Um system ou shared resource solto dentro dela passa a ser do projeto, e tirá-lo de lá desfaz isso. A caixa mostra a etiqueta com o nome. Os itens são do projeto do seu system.
- O vínculo fica no conteúdo, e não é deduzido da posição, para que um agente leia e edite sem conhecer o desenho: `projects: [{ id, name }]` e `project` com o id no elemento e na forma genérica **(proposta)**.
- Mover a moldura leva o que é dela. Apagá-la mantém as caixas, sem projeto. Uma moldura não fica dentro de outra, e cada caixa tem no máximo um projeto **(proposta)**.
- O export mostra `Project: Loja` nos dados de cada system e shared resource. O `repository` não é preenchido: um repositório pode ter dois projetos.

## Parte 3: aparência
- Vale para todas as caixas, formas, molduras, relations e flows: cor de fundo, da linha e do texto, por paleta ou código hex/RGB; linha contínua, tracejada ou pontilhada; espessura.
- Fica no `layout`, por id, e nunca vai para o export.
- Sem escolha do autor, a aparência é a atual. A linha tracejada deixa de ser sinal suficiente de `existing`: o status continua escrito na caixa.
- Uma ação volta à aparência padrão. A cor escolhida vale nos dois modos, claro e escuro. Quando só o fundo é escolhido, a tela escolhe um texto legível **(proposta)**.

## Ordem
1, 2 e 3, uma issue e um PR para cada. O autor vê a tela antes de cada merge.

## Testes
Export e validação pela CLI; a tela em um navegador real. Casos mínimos da parte 1: três passos em sequência a partir de um endpoint; decisão com dois ramos que se juntam; laço; forma que aponta para um elemento; forma solta; duas origens para a mesma forma; tudo só pelo teclado; diagram atual com export idêntico.
