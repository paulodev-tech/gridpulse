# GridPulse

Plataforma de **inteligência artificial para monitoramento preditivo e antecipação de falhas em redes de distribuição de energia elétrica**, com foco na redução dos indicadores **DEC** (Duração Equivalente de Interrupção) e **FEC** (Frequência Equivalente de Interrupção).

> **Status:** projeto em desenvolvimento. Uma proposta de P&D foi enviada à Equatorial Energia no âmbito do programa de P&D ANEEL em outubro de 2026.

## O problema
Distribuidoras de energia são avaliadas por indicadores de continuidade como DEC e FEC. Falhas em alimentadores, transformadores e demais ativos da rede geram interrupções que afetam clientes, geram compensações financeiras e exigem manutenção corretiva emergencial — geralmente mais cara e lenta do que a manutenção planejada. Grande parte dessas falhas apresenta sinais prévios nos dados de operação, mas eles nem sempre são detectados a tempo.

## A solução proposta
O GridPulse propõe usar modelos de IA sobre dados operacionais da rede para:
- **Monitorar** continuamente sinais de ativos e trechos da rede de distribuição;
- **Antecipar** falhas prováveis antes da interrupção, gerando alertas priorizados por risco e impacto;
- **Apoiar a decisão** das equipes de operação e manutenção, indicando onde agir primeiro para reduzir DEC/FEC.

## Arquitetura proposta
```
Fontes de dados da rede (medições, eventos, histórico de ocorrências)
        │
        ▼
Ingestão e tratamento de dados
        │
        ▼
Modelos de IA (detecção de anomalias e predição de falhas)
        │
        ▼
Motor de risco e priorização (impacto em clientes e em DEC/FEC)
        │
        ▼
Painel operacional e alertas para as equipes
```
Detalhes em [docs/arquitetura.md](docs/arquitetura.md), a especificação proposta dos alertas e da priorização em [docs/alertas-e-priorizacao.md](docs/alertas-e-priorizacao.md) e o plano de evolução em [docs/roadmap.md](docs/roadmap.md).

## Stack planejada
- **Backend:** Node.js + TypeScript (APIs REST)
- **Mobile/web:** React Native e React
- **IA:** modelos de machine learning para anomalias e predição, com apoio de APIs de IA (OpenAI e Google Gemini) em etapas de análise
- **Dados:** banco relacional (SQL) para histórico operacional

## O que este repositório contém
Este repositório apresenta o projeto, o problema, a solução proposta e a arquitetura. Ele não contém dados de nenhuma distribuidora nem resultados de campo; qualquer validação com dados reais depende de parceria e de acesso autorizado aos dados.

## Protótipos das regras de alertas
A matriz probabilidade × impacto da [especificação de alertas](docs/alertas-e-priorizacao.md) está implementada como função pura em [`src/priorizacao.js`](src/priorizacao.js): classifica cada alerta em prioridade máxima, média ou baixa (limites configuráveis) e ordena a fila de atendimento.

A deduplicação de alertas repetidos está em [`src/deduplicacao.js`](src/deduplicacao.js): agrupa repetições do mesmo ativo e tipo dentro de uma janela configurável (30 min por padrão), retornando um alerta consolidado por grupo com a contagem de ocorrências, a primeira e a última ocorrência, preservando o alerta mais severo do grupo.

A escalação por envelhecimento está em [`src/escalacao.js`](src/escalacao.js): cada nível de prioridade tem um prazo máximo de espera na fila (máxima 1 h, média 4 h, baixa 24 h, configuráveis); vencido o prazo sem atendimento, o alerta sobe um nível — assim nenhum alerta fica parado para sempre atrás dos novos. A espera conta da primeira ocorrência, então alertas consolidados pela deduplicação envelhecem desde que o problema apareceu. Alerta já na prioridade máxima e parado além do prazo é sinalizado como vencido.

A supressão em janela de manutenção programada está em [`src/supressao.js`](src/supressao.js): alertas de um ativo dentro da sua janela de manutenção planejada (opcionalmente só de tipos listados) não entram na fila, mas ficam registrados à parte com motivo, janela e contagem por janela, para auditoria. Alerta de prioridade máxima nunca é suprimido — entra na fila sinalizado como em janela de manutenção.

O relatório da fila está em [`src/relatorio.js`](src/relatorio.js): métricas da fila num instante de referência — quantidade e percentual por nível de prioridade, tempo de espera médio/mediano/máximo (geral e por nível), faixas de espera alinhadas aos prazos da escalação (até 1 h, 1–4 h, 4–24 h, mais de 24 h), agrupamento por alimentador/região (ordenado por alertas de prioridade máxima) e o alerta esperando há mais tempo. A soma de clientes afetados sinaliza quando é parcial (nem todo alerta informa o campo) e alerta sem alimentador cadastrado aparece como "não informado", em vez de sumir.

São só as regras de priorização, agrupamento, escalação, supressão e o relatório da fila — não são um modelo de IA, não usam dados reais e não validam o sistema em produção; o GridPulse continua sendo uma proposta.

Para rodar os testes (Node.js 18+, sem dependências):

```bash
npm test
```

## Autor
Paulo Geovany da Silva Júnior, estudante de Engenharia de Software — [LinkedIn](https://www.linkedin.com/in/paulogeovany)
