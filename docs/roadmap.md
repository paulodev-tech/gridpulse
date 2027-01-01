# Roadmap do GridPulse

Plano de evolução do GridPulse, da proposta de P&D ao piloto em rede real, com marcos de validação técnica e de impacto nos indicadores DEC e FEC.

## Fase 1 — Proposta e descoberta

- Consolidar a proposta de P&D ANEEL junto à Equatorial Energia, com escopo, orçamento e indicadores de sucesso.
- Mapear fontes de dados disponíveis: telemetria, histórico de ocorrências, cadastro de ativos e clima.
## Fase 2 — Prova de conceito

- Ingestão de dados históricos e construção da base de treinamento.
- Primeiros modelos de detecção de anomalias e previsão de falhas, avaliados com dados rotulados de ocorrências passadas.
- [x] Protótipo de deduplicação de alertas repetidos (com testes; sem dados reais)
- [x] Protótipo da regra de priorização de alertas (matriz probabilidade × impacto, com testes; sem dados reais)
- [x] Protótipo da escalação de alertas por envelhecimento na fila (prazo máximo de espera por nível, com testes; sem dados reais)
- [x] Protótipo de supressão de alertas em janela de manutenção programada (registro com motivo/contagem; prioridade máxima nunca suprimida, com testes; sem dados reais)
- [x] Relatório/métricas da fila de alertas (protótipo testável, sem dados reais)

## Fase 3 — Piloto em campo

- Instalação de sensores em alimentadores selecionados e coleta em tempo real.
- Painel operacional e alertas priorizados para o centro de operação, com medição de impacto em DEC e FEC no trecho piloto.
## Fase 4 — Escala e operação

- Expansão para novas regiões e integração com os sistemas operacionais da distribuidora.
- Retreino contínuo dos modelos, relatórios regulatórios e evolução do painel com feedback das equipes de campo.
- 
