// Protótipo da regra de priorização de alertas descrita em
// docs/alertas-e-priorizacao.md.
//
// Isto NÃO é um modelo de IA nem usa dados reais: é só a matriz
// probabilidade x impacto da especificação, implementada como função pura
// para poder ser testada. Os limites entre "alto" e "baixo" são
// configuráveis porque, na proposta, eles devem ser calibrados com a
// distribuição real dos dados e a capacidade das equipes.

const PRIORIDADES = {
  MAXIMA: 'maxima', // probabilidade alta + impacto alto: ação imediata
  MEDIA: 'media', // um dos dois alto: programar inspeção / monitorar
  BAIXA: 'baixa', // probabilidade baixa + impacto baixo: apenas registrar
};

// Ordem numérica para ordenar a fila (menor = atender primeiro).
const ORDEM = { maxima: 0, media: 1, baixa: 2 };

const LIMITES_PADRAO = {
  // Probabilidade estimada pelo modelo, de 0 a 1.
  probabilidadeAlta: 0.7,
  // Clientes potencialmente afetados a partir dos quais o impacto é alto.
  clientesImpactoAlto: 500,
};

function validarAlerta(alerta) {
  if (!alerta || typeof alerta !== 'object') {
    throw new TypeError('alerta deve ser um objeto');
  }
  const { probabilidade, clientesAfetados } = alerta;
  if (
    typeof probabilidade !== 'number' ||
    Number.isNaN(probabilidade) ||
    probabilidade < 0 ||
    probabilidade > 1
  ) {
    throw new RangeError('probabilidade deve ser um número entre 0 e 1');
  }
  if (
    typeof clientesAfetados !== 'number' ||
    Number.isNaN(clientesAfetados) ||
    clientesAfetados < 0
  ) {
    throw new RangeError('clientesAfetados deve ser um número maior ou igual a 0');
  }
}

/**
 * Classifica um alerta na matriz probabilidade x impacto.
 *
 * @param {{ probabilidade: number, clientesAfetados: number }} alerta
 * @param {{ probabilidadeAlta?: number, clientesImpactoAlto?: number }} [limites]
 * @returns {'maxima' | 'media' | 'baixa'}
 */
function classificarPrioridade(alerta, limites = LIMITES_PADRAO) {
  validarAlerta(alerta);
  const probabilidadeAlta = limites.probabilidadeAlta ?? LIMITES_PADRAO.probabilidadeAlta;
  const clientesImpactoAlto =
    limites.clientesImpactoAlto ?? LIMITES_PADRAO.clientesImpactoAlto;

  const probAlta = alerta.probabilidade >= probabilidadeAlta;
  const impactoAlto = alerta.clientesAfetados >= clientesImpactoAlto;

  if (probAlta && impactoAlto) return PRIORIDADES.MAXIMA;
  if (probAlta || impactoAlto) return PRIORIDADES.MEDIA;
  return PRIORIDADES.BAIXA;
}

/**
 * Ordena a fila de alertas: prioridade máxima primeiro; dentro da mesma
 * prioridade, maior probabilidade primeiro e, em empate, mais clientes
 * afetados primeiro. Não altera o array original.
 *
 * @param {Array<{ probabilidade: number, clientesAfetados: number }>} alertas
 * @param {{ probabilidadeAlta?: number, clientesImpactoAlto?: number }} [limites]
 * @returns {Array} novo array com cada alerta acrescido de `prioridade`
 */
function ordenarFila(alertas, limites = LIMITES_PADRAO) {
  if (!Array.isArray(alertas)) {
    throw new TypeError('alertas deve ser um array');
  }
  return alertas
    .map((alerta) => ({ ...alerta, prioridade: classificarPrioridade(alerta, limites) }))
    .sort((a, b) => {
      if (ORDEM[a.prioridade] !== ORDEM[b.prioridade]) {
        return ORDEM[a.prioridade] - ORDEM[b.prioridade];
      }
      if (a.probabilidade !== b.probabilidade) return b.probabilidade - a.probabilidade;
      return b.clientesAfetados - a.clientesAfetados;
    });
}

// ORDEM é exportada para outros protótipos (ex.: src/deduplicacao.js)
// compararem severidade sem duplicar a regra de ordenação.
module.exports = { PRIORIDADES, ORDEM, LIMITES_PADRAO, classificarPrioridade, ordenarFila };
