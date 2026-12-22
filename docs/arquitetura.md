# Arquitetura do GridPulse

Este documento descreve a arquitetura proposta para o GridPulse, plataforma de inteligência artificial para monitoramento preditivo em redes de distribuição de energia elétrica, com foco na redução dos indicadores DEC e FEC.

## Visão geral

A plataforma é organizada em camadas independentes, do sensor de campo até o painel do centro de operação, permitindo evoluir cada parte sem interromper as demais.

## Camadas

1. **Coleta (edge):** sensores e medidores inteligentes em alimentadores e transformadores registram corrente, tensão, temperatura e eventos de falta, com buffer local para operar sem conectividade.
2. 2. **Ingestão:** gateway recebe telemetria via MQTT/HTTPS, valida, normaliza e publica em filas para processamento em tempo real e em lote.
   3. **Armazenamento:** banco de séries temporais para telemetria, banco relacional para cadastro de ativos e data lake para histórico de ocorrências e clima.
   4. **Modelos de IA:** detecção de anomalias, previsão de falhas em transformadores e estimativa de risco por alimentador, com retreino periódico e monitoramento de drift.
   5. **API e alertas:** API REST para integração com sistemas da distribuidora e serviço de alertas priorizados por risco e impacto em DEC/FEC.
   6. **Painel operacional:** mapa da rede, ranking de ativos críticos, histórico de eventos e acompanhamento dos indicadores DEC e FEC.
## Fluxo de dados
Sensores enviam telemetria ao gateway; os dados são validados, enriquecidos com cadastro de ativos e clima, pontuados pelos modelos e transformados em alertas acionáveis para as equipes de campo e para o centro de operação.


## Integrações previstas

- Sistemas SCADA/ADMS e cadastro georreferenciado de ativos da distribuidora.
- Histórico de ocorrências e ordens de serviço para rotulagem dos modelos.
- Dados meteorológicos para correlação com eventos de interrupção.
- Indicadores DEC e FEC apurados para avaliação de impacto do piloto.
## Segurança e governança

Autenticação por perfis de acesso, criptografia em trânsito, trilha de auditoria dos alertas e das decisões operacionais e conformidade com a LGPD no tratamento de dados de consumidores.

