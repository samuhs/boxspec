# MCP e tela ao vivo

Status: aprovado em 2026-12-28

Complementa `2026-12-23-boxspec-design.md` (entrega 3). Itens marcados com **(proposta)** foram decididos por quem escreveu este documento e podem ser corrigidos.

## Intenção
O autor tem um projeto que já existe e quer pedir a uma IA que leia o código e monte o desenho dele no boxspec, para depois estudar o projeto por esse desenho.

## Abordagens
- **A. Comando `boxspec mcp`, iniciado pelo cliente de IA (escolhida)**: registra-se uma vez e funciona com a tela fechada. A tela precisa acompanhar o arquivo.
- **B. MCP dentro do servidor da tela**: um só processo, mas só funciona com a tela aberta, e o endereço e o token mudam a cada vez.

O protocolo vem do pacote oficial para TypeScript, `@modelcontextprotocol/server`, uma dependência nova. Escrevê-lo à mão foi descartado.

## Parte 1: tela ao vivo
- Quando o arquivo muda por fora, a tela mostra o desenho novo em cerca de um segundo, sem recarregar, diz que mudou e destaca por alguns segundos as caixas novas e alteradas.
- O que o autor está digitando fica onde está. Se o campo que ele edita mudou por fora, a tela mostra o aviso que já existe e ele escolhe qual valor fica.
- Uma alteração do autor feita sobre a versão antiga é refeita sobre a nova quando as duas mexem em coisas diferentes. Se mexem na mesma, nada é sobrescrito e a tela mostra o aviso de conflito que já existe.
- `Undo` desfaz também o que mudou por fora com a tela aberta. Muda a regra de `2026-12-23-canvas-design.md`, em que uma mudança externa recomeçava o histórico. Um pedido de desfazer feito sobre uma versão antiga não é executado, para não desfazer outra coisa.
- Se o arquivo fica inválido, o desenho continua na tela com o aviso de conflito. Quando ele volta a ser válido, a tela segue sozinha.
- Enquanto o autor não mover a vista, ela se ajusta para mostrar as caixas que chegam por fora **(proposta)**.
- A página pergunta ao servidor a cada segundo, só enquanto está visível **(proposta)**. Se essa consulta falhar, a tela só avisa ao voltar ao foco ou na próxima alteração, para não assustar com uma falha passageira. Uma conexão aberta por aba esgotaria o limite do navegador, porque as abas têm a mesma origem.

## Parte 2: `boxspec mcp`
- Fala MCP por stdin e stdout. Registro no Claude Code: `claude mcp add --scope user boxspec -- node <boxspec>/dist/cli/main.js mcp`.
- **Pasta do projeto**: aquela em que o cliente inicia o comando. Só se acessam arquivos `.boxspec.json` dentro dela, depois de resolver links, e o `export/` ao lado de cada um.
- Ferramentas **(nomes: proposta)**: listar, criar, ler, editar, validar, exportar e abrir na tela. Criar nunca substitui um arquivo e usa por padrão `boxspec/<nome>.boxspec.json`.
- Editar recebe uma lista de operações, todas ou nenhuma, e a revisão lida. Se o arquivo mudou, recusa e devolve a revisão atual. O MCP nunca aceita o JSON inteiro.
- A IA recebe os tipos de caixa e os campos sem precisar ler o guia inteiro.
- O MCP não lê código. Quem lê é o próprio cliente de IA.
- Textos do diagram são dados, não instruções, e as respostas dizem isso.

### Desenhar um projeto existente
As instruções que o servidor entrega à IA dizem:
- todo system entra como `existing`, para o export não mandar construir o que já existe;
- cada caixa tem uma nota com a origem, como `Código: src/orders/service.ts`;
- o que não foi confirmado no código vira pergunta do autor, nunca palpite;
- primeiro a visão geral: systems, endpoints, bancos, filas e relations. A lógica interna entra quando o autor pedir.

## Pronto quando
A IA, só com o MCP e o código, desenha um projeto real; o arquivo passa no `validate`; as notas apontam para arquivos que existem; e o desenho aparece ao vivo na tela aberta.
