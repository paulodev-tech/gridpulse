# Alertas e priorização — GridPulse (proposta)

> **Status:** especificação proposta, ainda não validada com dados reais.
> A matriz de priorização abaixo já tem um protótipo testável em
> [`src/priorizacao.js`](../src/priorizacao.js) (função pura, sem modelo de
> IA e sem dados reais). Os critérios devem ser calibrados com dados
> autorizados de uma distribuidora parceira antes de qualquer afirmação de
> desempenho.

Este documento detalha como um alerta gerado pelos modelos de IA deve ser
apresentado às equipes de operação e manutenção, e como a fila de alertas é
priorizada. Ele complementa a [arquitetura proposta](arquitetura.md).

## O que um alerta precisa conter

| Campo | Descrição |
|---|---|
| Ativo/trecho | Alimentador, transformador ou trecho da rede ao qual o alerta se refere |
| Tipo de risco | Falha provável identificada (ex.: sobrecarga, anomalia de medição, degradação) |
| Janela estimada | Horizonte em que a falha é considerada provável (ex.: próximas horas/dias), conforme a saída do modelo |
| Probabilidade estimada | Saída do modelo, sempre exibida junto da janela — nunca como certeza |
| Impacto estimado | Clientes potencialmente afetados e contribuição potencial para DEC/FEC |
| Sinais que motivaram | Principais variáveis e desvios que geraram o alerta (explicabilidade) |
| Ação sugerida | Inspeção, manutenção planejada ou monitoramento reforçado |
| Histórico | Alertas anteriores do mesmo ativo e o que foi feito |

## Priorização da fila

A ordem da fila combina **probabilidade de falha** e **impacto estimado** —
um risco moderado num trecho com muitos clientes pode vir antes de um risco
alto num trecho com poucos clientes:

|  | Impacto alto | Impacto baixo |
|---|---|---|
| **Probabilidade alta** | Prioridade máxima: ação imediata | Prioridade média: programar inspeção |
| **Probabilidade baixa** | Prioridade média: monitoramento reforçado | Prioridade baixa: apenas registrar |

Os limites entre "alto" e "baixo" não são fixos nesta proposta: devem ser
definidos a partir da distribuição real dos dados e da capacidade das equipes,
para a fila não gerar mais alertas do que é possível atender.

## Ciclo de vida do alerta

1. **Novo** — gerado pelo modelo e aguardando triagem.
2. **Em análise** — equipe avaliando os sinais e o histórico do ativo.
3. **Ação programada** — inspeção ou manutenção planejada criada a partir do alerta.
4. **Resolvido** — ação concluída, com registro do que foi encontrado.
5. **Descartado** — avaliado como falso alarme, com o motivo registrado.

O registro do desfecho (resolvido/descartado e o motivo) é o retorno que
permite medir a qualidade dos alertas e reajustar os modelos — sem esse
retorno, não há como saber se a priorização está funcionando.

## Como medir se está funcionando (quando houver dados reais)

- **Precisão dos alertas:** proporção de alertas que correspondiam a um
  problema real confirmado em campo.
- **Antecedência média:** tempo entre o alerta e a falha (ou a intervenção que
  a evitou), quando aplicável.
- **Alertas por equipe/período:** volume gerado versus capacidade de atendimento.
- **Impacto em DEC/FEC:** comparação dos indicadores nos trechos atendidos,
  feita apenas em piloto com metodologia definida com a distribuidora.

Nenhum desses números existe ainda: eles dependem de parceria e de acesso
autorizado aos dados de operação, como descrito no [README](../README.md).
