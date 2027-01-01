# Alertas e priorização — GridPulse (proposta)

> **Status:** especificação proposta, ainda não validada com dados reais.
> A matriz de priorização, a deduplicação de repetições, a escalação por
> envelhecimento, a supressão em janela de manutenção e o relatório da
> fila abaixo já têm protótipos testáveis em
> [`src/priorizacao.js`](../src/priorizacao.js),
> [`src/deduplicacao.js`](../src/deduplicacao.js),
> [`src/escalacao.js`](../src/escalacao.js),
> [`src/supressao.js`](../src/supressao.js) e
> [`src/relatorio.js`](../src/relatorio.js) (funções puras, sem modelo
> de IA e sem dados reais). Os critérios devem ser calibrados com dados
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

## Deduplicação de alertas repetidos

Sensores e modelos podem emitir o mesmo alerta várias vezes em poucos
minutos. Antes de entrar na fila, repetições do **mesmo ativo e mesmo tipo**
dentro de uma **janela de tempo configurável** (30 min como ponto de partida
nesta proposta) são agrupadas num único alerta consolidado, que mostra:

- **Ocorrências:** quantas vezes o alerta se repetiu no grupo;
- **Primeira e última ocorrência:** quando a sequência começou e quando foi a
  repetição mais recente;
- **Maior severidade do grupo:** o consolidado preserva os campos do alerta
  mais severo (prioridade máxima > média > baixa, pela mesma matriz acima),
  para uma repetição mais grave nunca ficar escondida atrás de uma leve.

A janela é ancorada na primeira ocorrência: repetições até o fim da janela
entram no mesmo grupo, e a primeira repetição depois dela abre um grupo novo
— assim uma sequência longa não vira um grupo infinito. Ativos diferentes ou
tipos diferentes nunca são agrupados. O tamanho da janela, como os limites da
matriz, deve ser calibrado com dados reais: janela curta demais enche a fila
de repetições; longa demais pode esconder um problema novo no mesmo ativo.

## Escalação por envelhecimento na fila

Priorizar só pela matriz tem um efeito colateral: se chegarem alertas
máximos o tempo todo, um alerta médio ou baixo pode ficar parado para
sempre, mesmo com o problema ainda existindo. Para evitar essa inanição,
cada nível tem um **prazo máximo de espera**; vencido o prazo sem
atendimento, o alerta **sobe um nível**:

| Nível | Prazo máximo de espera (ponto de partida) |
|---|---|
| Máxima | 1 h — vencido, é sinalizado como prazo excedido (não há nível acima) |
| Média | 4 h — vencido, sobe para máxima |
| Baixa | 24 h — vencido, sobe para média |

Regras da escalação:

- O tempo parado **não é perdoado** ao subir de nível: um alerta baixo
  parado há 30 h gastou as 24 h do nível baixo e já está há 6 h no médio,
  acima do prazo de 4 h dele — então sobe de novo, para máxima.
- A espera conta da **primeira ocorrência** do problema, não da última
  repetição: alertas consolidados pela deduplicação envelhecem desde que
  o problema apareceu.
- Cada alerta avaliado mostra a prioridade original e a efetiva, o tempo
  de espera e quando será a próxima escalação, para a equipe enxergar o
  que está prestes a vencer.
- Os prazos são configuráveis e, como os limites da matriz, devem ser
  calibrados com a capacidade real das equipes: prazo curto demais faz
  tudo virar máxima e a fila perde o sentido; longo demais deixa problema
  real esperando.

## Supressão em janela de manutenção programada

Quando um ativo está em manutenção planejada, alertas esperados dele (ex.:
desligamento programado) não devem encher a fila — mas também não podem
sumir sem rastro. A regra proposta:

- Alertas do ativo dentro da janela **[início, fim)** — no instante exato
  do fim a manutenção já acabou e o alerta volta a valer — não entram na
  fila. A janela pode restringir os **tipos** suprimidos; os demais tipos
  continuam entrando normalmente.
- Todo alerta suprimido fica **registrado à parte**, com o motivo da
  janela, o período e a **contagem de suprimidos por janela**, para
  auditoria e para medir a qualidade dos alertas depois — suprimir não é
  descartar.
- **Alerta de prioridade máxima nunca é suprimido**, mesmo dentro da
  janela: entra na fila sinalizado como em janela de manutenção, para a
  equipe saber que há manutenção em curso naquele ativo ao atender. Essa
  exceção não é configurável.
- Em janelas sobrepostas do mesmo ativo, vale a que começou primeiro, para
  o motivo registrado ser determinístico.
- Um alerta consolidado pela deduplicação é avaliado pela **primeira
  ocorrência**: se o problema começou antes da janela, ele não é escondido
  só porque se repetiu dentro dela.
- Sem prioridade conhecida (nem explícita, nem pela matriz) o alerta não é
  suprimido "no escuro": é erro de entrada, porque poderia ser justamente
  um alerta máximo.

## Relatório da fila

Para a equipe enxergar onde a fila está pesando, o relatório de um instante
de referência mostra:

- **Por nível de prioridade:** quantidade, percentual da fila e tempo de
  espera médio, mediano e máximo de cada nível (a espera conta da primeira
  ocorrência, como na escalação);
- **Faixas de espera** alinhadas aos prazos da escalação — até 1 h, 1–4 h,
  4–24 h e mais de 24 h — para ver quantos alertas já passaram de cada
  prazo;
- **Por alimentador/região:** quantidade, contagem por nível, espera média
  e máxima, ordenado por mais alertas de prioridade máxima. Alerta sem
  alimentador cadastrado aparece como "não informado": buraco de cadastro
  também precisa aparecer para ser corrigido;
- **Clientes afetados:** soma dos alertas que informam o campo, com a
  contagem de quantos informaram — soma parcial nunca é exibida como total;
- **Alerta mais antigo** da fila, para o caso que está esperando há mais
  tempo nunca ficar invisível atrás dos números agregados.

Fila vazia gera relatório zerado com esperas nulas (não zeros): "nenhum
alerta" não é "espera zero". É só agregação sobre a fila — nenhum número
daqui mede desempenho de modelo ou de operação sem dados reais autorizados.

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
