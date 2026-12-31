// Protótipo da supressão de alertas durante janela de manutenção
// programada, descrito em docs/alertas-e-priorizacao.md.
//
// Isto NÃO é um modelo de IA nem usa dados reais: é só uma regra pura de
// fila para poder ser testada. Quando um ativo está em manutenção
// planejada, alertas esperados dele (ex.: desligamento programado) não
// devem encher a fila da equipe — mas também não podem sumir sem rastro:
// ficam registrados à parte, com o motivo e a contagem por janela, para
// auditoria e para medir a qualidade dos alertas depois.
//
// Regra de segurança, sem exceção configurável: alerta de prioridade
// máxima NUNCA é suprimido, mesmo dentro da janela. Se o risco é máximo,
// ele entra na fila e a janela que tentou suprimi-lo fica sinalizada no
// próprio alerta, para a equipe saber que há manutenção em curso naquele
// ativo ao atender.

const { PRIORIDADES, classificarPrioridade } = require('./priorizacao');

const MOTIVO_PADRAO = 'manutenção programada';

function ativoValido(ativoId) {
  return (
    (typeof ativoId === 'string' && ativoId.trim() !== '') ||
    (typeof ativoId === 'number' && Number.isFinite(ativoId))
  );
}

// Aceita timestamp como número (ms desde a época Unix), Date ou string
// ISO 8601; devolve sempre ms — mesmo contrato de src/deduplicacao.js e
// src/escalacao.js.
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

function validarJanelas(janelas) {
  if (!Array.isArray(janelas)) {
    throw new TypeError('janelas deve ser um array');
  }
  const idsVistos = new Set();
  return janelas.map((janela, indice) => {
    if (!janela || typeof janela !== 'object' || Array.isArray(janela)) {
      throw new TypeError(`janelas[${indice}] deve ser um objeto`);
    }
    if (!ativoValido(janela.ativoId)) {
      throw new TypeError(
        `janelas[${indice}].ativoId inválido: esperado identificador não vazio do ativo/equipamento`,
      );
    }
    const inicioMs = normalizarTimestamp(janela.inicio, `janelas[${indice}].inicio`);
    const fimMs = normalizarTimestamp(janela.fim, `janelas[${indice}].fim`);
    if (fimMs <= inicioMs) {
      throw new RangeError(
        `janelas[${indice}] inválida: fim deve ser depois de inicio`,
      );
    }
    if (
      janela.motivo !== undefined &&
      (typeof janela.motivo !== 'string' || janela.motivo.trim() === '')
    ) {
      throw new TypeError(
        `janelas[${indice}].motivo inválido: esperado texto não vazio`,
      );
    }
    let tipos;
    if (janela.tipos !== undefined) {
      if (
        !Array.isArray(janela.tipos) ||
        janela.tipos.length === 0 ||
        janela.tipos.some((tipo) => typeof tipo !== 'string' || tipo.trim() === '')
      ) {
        throw new TypeError(
          `janelas[${indice}].tipos inválido: esperado array não vazio de tipos de alerta`,
        );
      }
      tipos = new Set(janela.tipos);
    }
    const id = janela.id ?? `janela-${indice + 1}`;
    if (
      !((typeof id === 'string' && id.trim() !== '') ||
        (typeof id === 'number' && Number.isFinite(id)))
    ) {
      throw new TypeError(`janelas[${indice}].id inválido: esperado identificador não vazio`);
    }
    if (idsVistos.has(String(id))) {
      throw new RangeError(`janelas[${indice}].id duplicado: ${id}`);
    }
    idsVistos.add(String(id));
    return {
      id,
      ativoId: janela.ativoId,
      inicioMs,
      fimMs,
      motivo: janela.motivo ?? MOTIVO_PADRAO,
      tipos,
      indice,
    };
  });
}

function validarAlerta(alerta, indice) {
  if (!alerta || typeof alerta !== 'object' || Array.isArray(alerta)) {
    throw new TypeError(`alertas[${indice}] deve ser um objeto`);
  }
  if (!ativoValido(alerta.ativoId)) {
    throw new TypeError(
      `alertas[${indice}].ativoId inválido: esperado identificador não vazio do ativo/equipamento`,
    );
  }
  if (
    alerta.tipo !== undefined &&
    (typeof alerta.tipo !== 'string' || alerta.tipo.trim() === '')
  ) {
    throw new TypeError(
      `alertas[${indice}].tipo inválido: esperado tipo de alerta não vazio`,
    );
  }
}

// O instante que decide a supressão é o da ocorrência do alerta. Sem
// `timestamp`, aceita `criadoEm` ou `primeiraOcorrencia` (saída da
// deduplicação) — mas não `ultimaOcorrencia`: um consolidado que começou
// antes da janela não deve ser escondido só porque se repetiu dentro dela.
function instanteDoAlerta(alerta, indice) {
  const bruto = alerta.timestamp ?? alerta.criadoEm ?? alerta.primeiraOcorrencia;
  if (bruto === undefined) {
    throw new TypeError(
      `alertas[${indice}] sem instante da ocorrência: esperado timestamp, criadoEm ou primeiraOcorrencia`,
    );
  }
  return normalizarTimestamp(bruto, `alertas[${indice}].timestamp`);
}

// Prioridade reutilizando src/priorizacao.js, como nos outros protótipos.
// Sem prioridade explícita nem probabilidade/clientesAfetados não dá para
// saber se o alerta é máximo — e suprimir sem saber poderia esconder
// justamente o alerta que nunca pode ser suprimido. Então é erro claro.
function prioridadeDoAlerta(alerta, indice, limites) {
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

// Janela vigente para o alerta: mesmo ativo (comparado como texto, como na
// deduplicação), instante em [inicio, fim) — no instante exato do fim a
// manutenção já acabou e o alerta volta a valer — e tipo abrangido, quando
// a janela restringe os tipos. Em janelas sobrepostas vale a que começou
// primeiro (empate: a primeira da lista), para o motivo registrado ser
// determinístico.
function janelaVigente(alerta, instanteMs, janelas) {
  let vigente;
  for (const janela of janelas) {
    const mesmoAtivo = String(janela.ativoId) === String(alerta.ativoId);
    const dentroDoPeriodo = instanteMs >= janela.inicioMs && instanteMs < janela.fimMs;
    const tipoAbrangido =
      janela.tipos === undefined ||
      (alerta.tipo !== undefined && janela.tipos.has(alerta.tipo));
    if (!mesmoAtivo || !dentroDoPeriodo || !tipoAbrangido) continue;
    if (
      vigente === undefined ||
      janela.inicioMs < vigente.inicioMs ||
      (janela.inicioMs === vigente.inicioMs && janela.indice < vigente.indice)
    ) {
      vigente = janela;
    }
  }
  return vigente;
}

/**
 * Separa os alertas entre a fila de atendimento e os suprimidos por janela
 * de manutenção programada.
 *
 * - Alerta de um ativo dentro da sua janela (e, se a janela tiver `tipos`,
 *   de um desses tipos) não entra na fila: vai para `suprimidos`, com
 *   `suprimido: true`, `motivoSupressao`, `janelaManutencaoId` e o período
 *   da janela (`janelaInicio`/`janelaFim`, ISO 8601).
 * - Alerta de prioridade máxima nunca é suprimido: entra na fila com
 *   `emJanelaManutencao: true` e `janelaManutencaoId`, sinalizando que há
 *   manutenção em curso no ativo. Os demais alertas da fila trazem
 *   `emJanelaManutencao: false`.
 * - `resumo` traz os totais e a contagem de suprimidos por janela
 *   (`porJanela`, na ordem de início das janelas, incluindo janelas sem
 *   nenhuma supressão), para auditoria.
 *
 * Preserva a ordem de entrada em `fila` e em `suprimidos` e não altera os
 * arrays nem os objetos originais. Cada alerta retornado traz a
 * `prioridade` resolvida (explícita ou pela matriz de src/priorizacao.js).
 *
 * @param {Array<{ ativoId: string|number, tipo?: string,
 *   timestamp?: number|Date|string, criadoEm?: number|Date|string,
 *   primeiraOcorrencia?: number|Date|string, prioridade?: string,
 *   probabilidade?: number, clientesAfetados?: number }>} alertas
 * @param {Array<{ id?: string|number, ativoId: string|number,
 *   inicio: number|Date|string, fim: number|Date|string, motivo?: string,
 *   tipos?: string[] }>} janelas janelas de manutenção programada
 * @param {{ limites?: { probabilidadeAlta?: number,
 *   clientesImpactoAlto?: number } }} [opcoes]
 * @returns {{ fila: Array, suprimidos: Array, resumo: Object }}
 */
function aplicarSupressaoManutencao(alertas, janelas, opcoes) {
  if (!Array.isArray(alertas)) {
    throw new TypeError('alertas deve ser um array');
  }
  if (opcoes !== undefined && (!opcoes || typeof opcoes !== 'object' || Array.isArray(opcoes))) {
    throw new TypeError('opcoes deve ser um objeto');
  }
  const janelasValidadas = validarJanelas(janelas);
  const contagemPorJanela = new Map(janelasValidadas.map((janela) => [janela, 0]));

  const fila = [];
  const suprimidos = [];
  let maximaEmManutencao = 0;

  alertas.forEach((alerta, indice) => {
    validarAlerta(alerta, indice);
    const instanteMs = instanteDoAlerta(alerta, indice);
    const prioridade = prioridadeDoAlerta(alerta, indice, opcoes?.limites);
    const janela = janelaVigente(alerta, instanteMs, janelasValidadas);

    if (janela !== undefined && prioridade !== PRIORIDADES.MAXIMA) {
      contagemPorJanela.set(janela, contagemPorJanela.get(janela) + 1);
      suprimidos.push({
        ...alerta,
        prioridade,
        suprimido: true,
        motivoSupressao: janela.motivo,
        janelaManutencaoId: janela.id,
        janelaInicio: new Date(janela.inicioMs).toISOString(),
        janelaFim: new Date(janela.fimMs).toISOString(),
      });
      return;
    }

    if (janela !== undefined) maximaEmManutencao += 1;
    fila.push({
      ...alerta,
      prioridade,
      suprimido: false,
      emJanelaManutencao: janela !== undefined,
      ...(janela !== undefined ? { janelaManutencaoId: janela.id } : {}),
    });
  });

  const porJanela = [...janelasValidadas]
    .sort((a, b) => a.inicioMs - b.inicioMs || a.indice - b.indice)
    .map((janela) => ({
      janelaId: janela.id,
      ativoId: janela.ativoId,
      motivo: janela.motivo,
      inicio: new Date(janela.inicioMs).toISOString(),
      fim: new Date(janela.fimMs).toISOString(),
      suprimidos: contagemPorJanela.get(janela),
    }));

  return {
    fila,
    suprimidos,
    resumo: {
      total: alertas.length,
      naFila: fila.length,
      suprimidos: suprimidos.length,
      maximaEmManutencao,
      porJanela,
    },
  };
}

// MOTIVO_PADRAO é exportado para quem exibe os suprimidos reconhecer o
// motivo padrão sem duplicar o texto.
module.exports = { MOTIVO_PADRAO, aplicarSupressaoManutencao };
