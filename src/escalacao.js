// Protótipo da escalação de alertas por envelhecimento na fila, descrito em
// docs/alertas-e-priorizacao.md.
//
// Isto NÃO é um modelo de IA nem usa dados reais: é só uma regra pura de
// fila para poder ser testada. Sem escalação, um alerta de prioridade baixa
// ou média pode ficar parado para sempre atrás dos novos alertas máximos
// (inanição da fila), mesmo que o problema continue existindo. A regra aqui:
// cada nível de prioridade tem um prazo máximo de espera; vencido o prazo
// sem atendimento, o alerta sobe um nível. Os prazos padrão são um ponto de
// partida da proposta e devem ser calibrados com a capacidade real das
// equipes e com dados autorizados de uma distribuidora parceira.

const { PRIORIDADES, classificarPrioridade } = require('./priorizacao');

// Prazo máximo de espera em cada nível antes de subir (em minutos):
// máxima 1 h, média 4 h, baixa 24 h. Na prioridade máxima não há para onde
// subir: vencido o prazo, o alerta é apenas sinalizado como prazo excedido.
const PRAZOS_PADRAO_MINUTOS = {
  [PRIORIDADES.MAXIMA]: 60,
  [PRIORIDADES.MEDIA]: 240,
  [PRIORIDADES.BAIXA]: 1440,
};

// Nível seguinte na escalação (null = já está no topo).
const PROXIMO_NIVEL = {
  [PRIORIDADES.BAIXA]: PRIORIDADES.MEDIA,
  [PRIORIDADES.MEDIA]: PRIORIDADES.MAXIMA,
  [PRIORIDADES.MAXIMA]: null,
};

function validarPrazos(opcoes) {
  if (opcoes === undefined) return { ...PRAZOS_PADRAO_MINUTOS };
  if (!opcoes || typeof opcoes !== 'object' || Array.isArray(opcoes)) {
    throw new TypeError('opcoes deve ser um objeto');
  }
  const informados = opcoes.prazosMinutos ?? {};
  if (typeof informados !== 'object' || Array.isArray(informados)) {
    throw new TypeError('opcoes.prazosMinutos deve ser um objeto');
  }
  const prazos = { ...PRAZOS_PADRAO_MINUTOS };
  for (const [nivel, prazo] of Object.entries(informados)) {
    if (!(nivel in PRAZOS_PADRAO_MINUTOS)) {
      throw new RangeError(
        `opcoes.prazosMinutos.${nivel} inválido: níveis aceitos são 'maxima', 'media' e 'baixa'`,
      );
    }
    if (typeof prazo !== 'number' || !Number.isFinite(prazo) || prazo <= 0) {
      throw new RangeError(`opcoes.prazosMinutos.${nivel} deve ser um número maior que 0`);
    }
    prazos[nivel] = prazo;
  }
  return prazos;
}

// Aceita timestamp como número (ms desde a época Unix), Date ou string
// ISO 8601; devolve sempre ms — mesmo contrato de src/deduplicacao.js.
function normalizarTimestamp(timestamp, rotulo) {
  let ms;
  if (typeof timestamp === 'number') {
    ms = timestamp;
  } else if (timestamp instanceof Date) {
    ms = timestamp.getTime();
  } else if (typeof timestamp === 'string' && timestamp.trim() !== '') {
    ms = Date.parse(timestamp);
  }
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new TypeError(
      `${rotulo} inválido: esperado número (ms), Date ou string ISO 8601`,
    );
  }
  return ms;
}

// A espera conta desde que o problema apareceu, não desde a última
// repetição: por isso `primeiraOcorrencia` (saída da deduplicação) tem
// precedência sobre `timestamp`. Sem ela, aceita `criadoEm` ou `timestamp`.
function inicioDaEspera(alerta, indice) {
  const bruto = alerta.primeiraOcorrencia ?? alerta.criadoEm ?? alerta.timestamp;
  if (bruto === undefined) {
    throw new TypeError(
      `alertas[${indice}] sem instante de criação: esperado primeiraOcorrencia, criadoEm ou timestamp`,
    );
  }
  return normalizarTimestamp(bruto, `alertas[${indice}].timestamp`);
}

// Prioridade de partida reutilizando src/priorizacao.js: usa o campo
// `prioridade` explícito quando presente; senão classifica pela matriz a
// partir de probabilidade/clientesAfetados. Sem nenhum dos dois não há de
// onde escalar, então é erro claro em vez de chute silencioso.
function prioridadeInicial(alerta, indice, limites) {
  if (alerta.prioridade !== undefined) {
    if (!Object.values(PRIORIDADES).includes(alerta.prioridade)) {
      throw new RangeError(
        `alertas[${indice}].prioridade inválida: esperado 'maxima', 'media' ou 'baixa'`,
      );
    }
    return alerta.prioridade;
  }
  if ('probabilidade' in alerta || 'clientesAfetados' in alerta) {
    return classificarPrioridade(alerta, limites);
  }
  throw new TypeError(
    `alertas[${indice}] sem prioridade: esperado prioridade ou probabilidade/clientesAfetados`,
  );
}

function avaliar(alerta, indice, agoraMs, prazosMinutos, limites) {
  if (!alerta || typeof alerta !== 'object' || Array.isArray(alerta)) {
    throw new TypeError(`alertas[${indice}] deve ser um objeto`);
  }
  const inicioMs = inicioDaEspera(alerta, indice);
  if (inicioMs > agoraMs) {
    throw new RangeError(
      `alertas[${indice}] criado no futuro em relação a "agora": confira os relógios/fontes de tempo`,
    );
  }
  const original = prioridadeInicial(alerta, indice, limites);

  // Cada nível vencido consome o seu prazo da espera total: um alerta baixo
  // parado há 30 h gastou as 24 h do nível baixo e já está há 6 h no médio
  // (prazo de 4 h), então sobe de novo para máxima. Assim o tempo parado
  // nunca é "perdoado" ao trocar de nível.
  let atual = original;
  let restanteMs = agoraMs - inicioMs;
  let niveisEscalados = 0;
  while (PROXIMO_NIVEL[atual] !== null && restanteMs >= prazosMinutos[atual] * 60_000) {
    restanteMs -= prazosMinutos[atual] * 60_000;
    atual = PROXIMO_NIVEL[atual];
    niveisEscalados += 1;
  }

  const proximaEscalacaoEm =
    PROXIMO_NIVEL[atual] === null
      ? null
      : new Date(agoraMs + (prazosMinutos[atual] * 60_000 - restanteMs)).toISOString();

  return {
    ...alerta,
    prioridadeOriginal: original,
    prioridade: atual,
    escalado: niveisEscalados > 0,
    niveisEscalados,
    tempoEsperaMinutos: (agoraMs - inicioMs) / 60_000,
    tempoNoNivelAtualMinutos: restanteMs / 60_000,
    // Só faz sentido no topo: máxima parada além do prazo não sobe mais,
    // mas precisa aparecer como vencida para a equipe.
    prazoExcedido:
      atual === PRIORIDADES.MAXIMA && restanteMs >= prazosMinutos[atual] * 60_000,
    proximaEscalacaoEm,
  };
}

/**
 * Avalia o envelhecimento de um alerta parado na fila.
 *
 * @param {{ prioridade?: string, probabilidade?: number,
 *   clientesAfetados?: number, primeiraOcorrencia?: number|Date|string,
 *   criadoEm?: number|Date|string, timestamp?: number|Date|string }} alerta
 * @param {number|Date|string} agora instante de referência (explícito, para
 *   a função continuar pura e testável)
 * @param {{ prazosMinutos?: { maxima?: number, media?: number, baixa?: number },
 *   limites?: { probabilidadeAlta?: number, clientesImpactoAlto?: number } }} [opcoes]
 * @returns {Object} cópia do alerta acrescida de `prioridadeOriginal`,
 *   `prioridade` (efetiva, após escalação), `escalado`, `niveisEscalados`,
 *   `tempoEsperaMinutos`, `tempoNoNivelAtualMinutos`, `prazoExcedido` e
 *   `proximaEscalacaoEm` (ISO 8601, ou null já na prioridade máxima)
 */
function avaliarEnvelhecimento(alerta, agora, opcoes) {
  const agoraMs = normalizarTimestamp(agora, 'agora');
  return avaliar(alerta, 0, agoraMs, validarPrazos(opcoes), opcoes?.limites);
}

/**
 * Aplica a escalação por envelhecimento a uma fila inteira, preservando a
 * ordem de entrada (reordenar continua sendo papel de `ordenarFila`, de
 * src/priorizacao.js, que pode ser chamado em seguida sobre o resultado).
 * Não altera o array nem os alertas originais.
 *
 * @param {Array} alertas
 * @param {number|Date|string} agora instante de referência
 * @param {Object} [opcoes] mesmas opções de `avaliarEnvelhecimento`
 * @returns {Array} alertas avaliados, na mesma ordem
 */
function aplicarEscalacao(alertas, agora, opcoes) {
  if (!Array.isArray(alertas)) {
    throw new TypeError('alertas deve ser um array');
  }
  const agoraMs = normalizarTimestamp(agora, 'agora');
  const prazosMinutos = validarPrazos(opcoes);
  return alertas.map((alerta, indice) =>
    avaliar(alerta, indice, agoraMs, prazosMinutos, opcoes?.limites),
  );
}

// PRAZOS_PADRAO_MINUTOS é exportado para quem exibe a fila poder mostrar os
// prazos vigentes sem duplicar os valores.
module.exports = { PRAZOS_PADRAO_MINUTOS, avaliarEnvelhecimento, aplicarEscalacao };
