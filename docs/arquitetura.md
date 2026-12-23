# Arquitetura proposta — GridPulse

## Visão geral
O GridPulse é organizado em camadas, da coleta de dados até a apresentação dos alertas:

1. **Ingestão** — recebe medições, eventos e histórico de ocorrências da rede de distribuição por APIs e integrações com sistemas existentes da distribuidora.
2. **Tratamento** — limpeza, normalização e construção de séries temporais por ativo/trecho da rede.
3. **Modelos de IA** — detecção de anomalias e modelos preditivos que estimam probabilidade de falha em janelas de tempo definidas.
4. **Motor de risco** — combina probabilidade de falha com impacto estimado (clientes afetados, contribuição potencial para DEC/FEC) e gera uma fila priorizada de alertas.
5. **Apresentação** — painel operacional web e aplicativo para equipes de campo, com alertas, justificativas do modelo e histórico de ações.

O conteúdo de cada alerta, a priorização da fila e o ciclo de vida (do alerta novo ao desfecho registrado) estão especificados em [alertas-e-priorizacao.md](alertas-e-priorizacao.md).

## Princípios
- **Explicabilidade:** todo alerta deve indicar os principais sinais que o motivaram.
- **Integração, não substituição:** o GridPulse complementa os sistemas de operação existentes.
- **Validação com dados reais:** métricas de acerto só serão afirmadas após testes com dados autorizados de uma distribuidora parceira.
