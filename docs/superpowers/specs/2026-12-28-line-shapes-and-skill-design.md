# Tipos de linha e skill do boxspec

Status: aprovado em 2026-12-28

Complementa `2026-12-23-canvas-design.md` e `2026-12-28-mcp-design.md`. Itens marcados com **(proposta)** foram decididos por quem escreveu este documento e podem ser corrigidos.

## Intenção
O autor pediu a uma IA o desenho de um projeto real. O conteúdo ficou certo, mas muitas ligações passavam por cima de caixas. Ele quer mais opções de linha, sem perder a atual, e uma skill que ensine a IA a usar bem o MCP.

## Causa e medida
Cada ligação é uma só curva, que só sobe ou desce um pouco. Com várias caixas no caminho, nenhuma curva desvia de todas. No desenho do projeto real, 8 de 28 ligações da visão geral passavam sobre caixas alheias, e 14 de 65 com a lógica de um endpoint. Em um protótipo com linhas retas e quebras, nenhuma, em cerca de 0,1 s. O protótipo ainda juntava linhas demais em alguns corredores.

## Parte 1: tipos de linha
- **Tipos**: `curved`, a de hoje; `elbow`, trechos horizontais e verticais com cantos arredondados, que desvia das caixas; `straight`, reta de ponta a ponta, que pode cruzar caixas. Na tela: `Curved`, `Elbow` e `Straight`.
- **Desenho todo**: campo opcional `lineShape` no diagram, mudado com a operação `set`. Sem ele, vale `curved`, e os desenhos atuais não mudam.
- **Uma seta**: campo de estilo `lineShape` na entrada dela em `layout`, mudado com a operação `style`. Prevalece sobre o do desenho. Vale para relations e flows, e não para caixas.
- **Elbow** não passa sobre uma caixa que não seja uma das suas pontas, sempre que houver caminho. Linhas diferentes não ficam uma em cima da outra ao longo de um corredor, a não ser perto de uma ponta em comum. Prefere caminhos curtos e com poucas quebras.
- **Se não houver caminho**, a seta é desenhada mesmo assim, do melhor jeito possível.
- As relations dentro de um system continuam pela lateral dele **(proposta)**.
- **Arrastar uma caixa** continua fluido em desenhos com cerca de 30 systems e 60 setas. Durante o arraste, o traçado pode ser simplificado, desde que fique certo ao soltar **(proposta)**.
- O texto de cada seta, a seleção, as cores, o tipo e a espessura da linha e o leitor de tela funcionam nos três tipos.
- Repetir a aparência com o rolo de pintura leva também o tipo de linha.
- É só desenho: não vai para nenhum texto exportado.
- Fora: arrastar as quebras à mão e mudar o arranjo automático das caixas.

## Parte 2: skill
- Fica em `.claude/skills/boxspec/`, neste repositório, no formato de skills para agentes, com instalação documentada. O MCP continua servindo sem ela.
- Ensina quando usar cada caixa e quando não usar; como organizar as ligações (`elbow` no desenho, endpoint certo como destino, sem setas repetidas, fontes parecidas agrupadas em poucas caixas); projetos com moldura e uma cor cada, e cor neutra para serviços externos; e o trabalho em etapas, com a visão geral primeiro, a lógica só quando o autor pedir e uma conferência no fim.
- Não repete a lista de campos, que vem de `describe_format`, nem contradiz as instruções do MCP.
- As operações mostradas como exemplo são conferidas por um teste contra o formato real.
- Funciona também com uma versão do MCP sem `lineShape`: se a operação for recusada, a IA segue sem ela **(proposta)**.
- Comprovação: a IA desenha de novo o projeto real com a skill, e o resultado é comparado com o anterior.
