// Protótipo do relatório/métricas da fila de alertas, descrito em
// docs/alertas-e-priorizacao.md.
//
// Isto NÃO é um modelo de IA nem usa dados reais: é só agregação pura sobre
// a fila que os outros protótipos produzem (priorização, deduplicação,
// escalação e supressão). Serve para a equipe enxergar, num relance, onde a
// fila está pesando: quantos alertas por nível de prioridade, quanto tempo
// estão esperando (média, mediana, máximo e faixas de espera) e quais
// alimentadores/regiões concentram os alertas — inclusive os de prioridade
// máxima. Nenhum número daqui mede desempenho de modelo nem de operação:
// sem dados autorizados de uma distribuidora, é só a forma do relatório.

const { PRIORIDADES, classificarPrioridade } = require('./priorizacao');

const NIVEIS = [PRIORIDADES.MAXIMA, PRIORIDADES.MEDIA, PRIORIDADES.BAIXA];
const SEM_ALIMENTADOR = 'não informado';

// Faixas de espera alinhadas aos prazos padrão da escalação
// (src/escalacao.js: máxima 1 h, média 4 h, baixa 24 h), para o relatório
// mostrar quantos alertas já passaram de cada prazo. Intervalos [min, max).
const FAIXAS_ESPERA = [
  { faixa: 'ate-1h', minimoMinutos: 0, maximoMinutos: 60 },
  { faixa: '1h-a-4h', minimoMinutos: 60, maximoMinutos: 240 },
  { faixa: '4h-a-24h', minimoMinutos: 240, maximoMinutos: 1440 },
  { faixa: 'mais-de-24h', minimoMinutos: 1440, maximoMinutos: null },
];

function arredondar(valor) {
  return Math.round(valor * 100) / 100;
}

// Aceita timestamp como número (ms desde a época Unix), Date ou string
// ISO 8601; devolve sempre ms — mesmo contrato dos outros protótipos.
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

// A espera conta desde que o problema apareceu: `primeiraOcorrencia` (saída
// da deduplicação) tem precedência, como na escalação; sem ela, `criadoEm`
// ou `timestamp`.
function inicioDaEspera(alerta, indice) {
  const bruto = alerta.primeiraOcorrencia ?? alerta.criadoEm ?? alerta.timestamp;
  if (bruto === undefined) {
    throw new TypeError(
      `alertas[${indice}] sem instante de criação: esperado primeiraOcorrencia, criadoEm ou timestamp`,
    );
  }
  return normalizarTimestamp(bruto, `alertas[${indice}].timestamp`);
}

// Prioridade reutilizando src/priorizacao.js, como nos outros protótipos:
// campo `prioridade` explícito quando presente; senão a matriz a partir de
// probabilidade/clientesAfetados. Sem nenhum dos dois é erro claro, para o
// relatório nunca contar um alerta num nível chutado.
function prioridadeDoAlerta(alerta, indice, limites) {
  if (alerta.prioridade !== undefined) {
    if (!NIVEIS.includes(alerta.prioridade)) {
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

// Agrupamento por alimentador; sem `alimentador`, aceita `regiao`. Alerta
// sem nenhum dos dois cai em "não informado" em vez de sumir do relatório —
// buraco de cadastro também precisa aparecer para ser corrigido.
function alimentadorDoAlerta(alerta, indice) {
  const bruto = alerta.alimentador ?? alerta.regiao;
  if (bruto === undefined) return SEM_ALIMENTADOR;
  if (
    !(
      (typeof bruto === 'string' && bruto.trim() !== '') ||
      (typeof bruto === 'number' && Number.isFinite(bruto))
    )
  ) {
    throw new TypeError(
      `alertas[${indice}].alimentador inválido: esperado identificador não vazio do alimentador/região`,
    );
  }
  return String(bruto).trim();
}

function clientesDoAlerta(alerta, indice) {
  if (alerta.clientesAfetados === undefined) return null;
  const clientes = alerta.clientesAfetados;
  if (typeof clientes !== 'number' || !Number.isFinite(clientes) || clientes < 0) {
    throw new RangeError(
      `alertas[${indice}].clientesAfetados deve ser um número maior ou igual a 0`,
    );
  }
  return clientes;
}

// Estatísticas de espera de um conjunto de tempos (minutos). Conjunto vazio
// devolve nulls, não zeros: "nenhum alerta" não é "espera zero".
function estatisticasEspera(tempos) {
  if (tempos.length === 0) {
    return { esperaMediaMinutos: null, esperaMedianaMinutos: null, esperaMaximaMinutos: null };
  }
  const ordenados = [...tempos].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  const mediana =
    ordenados.length % 2 === 1
      ? ordenados[meio]
      : (ordenados[meio - 1] + ordenados[meio]) / 2;
  const soma = ordenados.reduce((total, tempo) => total + tempo, 0);
  return {
    esperaMediaMinutos: arredondar(soma / ordenados.length),
    esperaMedianaMinutos: arredondar(mediana),
    esperaMaximaMinutos: arredondar(ordenados[ordenados.length - 1]),
  };
}

function resumirGrupo(itens, total) {
  const comClientes = itens.filter((item) => item.clientes !== null);
  return {
    quantidade: itens.length,
    percentual: total === 0 ? 0 : arredondar((itens.length / total) * 100),
    ...estatisticasEspera(itens.map((item) => item.esperaMinutos)),
    // Soma só dos alertas que informaram clientesAfetados; a contagem ao
    // lado deixa claro quando a soma é parcial, em vez de fingir total.
    clientesAfetados: comClientes.reduce((soma, item) => soma + item.clientes, 0),
    clientesAfetadosInformados: comClientes.length,
  };
}

/**
 * Gera o relatório de métricas da fila de alertas num instante de referência.
 *
 * Retorna:
 * - `geradoEm` (ISO 8601) e `total` de alertas na fila;
 * - `porPrioridade`: para cada nível (maxima/media/baixa, sempre presente),
 *   quantidade, percentual, espera média/mediana/máxima em minutos e a soma
 *   de clientes afetados informados;
 * - `espera`: as mesmas estatísticas para a fila inteira;
 * - `faixasEspera`: contagem por faixa de espera (até 1 h, 1–4 h, 4–24 h,
 *   mais de 24 h — os prazos padrão da escalação);
 * - `porAlimentador`: agrupamento por `alimentador` (ou `regiao`; sem
 *   nenhum, "não informado"), com quantidade, contagem por nível, espera
 *   média/máxima e clientes afetados — ordenado por mais alertas de
 *   prioridade máxima, depois maior total, depois nome;
 * - `maisAntigo`: o alerta esperando há mais tempo (índice na fila, ativo,
 *   tipo, alimentador, prioridade, espera e desde quando), ou null se a
 *   fila estiver vazia.
 *
 * Não altera o array nem os alertas originais.
 *
 * @param {Array<{ prioridade?: string, probabilidade?: number,
 *   clientesAfetados?: number, alimentador?: string|number,
 *   regiao?: string|number, ativoId?: string|number, tipo?: string,
 *   primeiraOcorrencia?: number|Date|string, criadoEm?: number|Date|string,
 *   timestamp?: number|Date|string }>} alertas
 * @param {number|Date|string} agora instante de referência (explícito, para
 *   a função continuar pura e testável)
 * @param {{ limites?: { probabilidadeAlta?: number,
 *   clientesImpactoAlto?: number } }} [opcoes]
 * @returns {Object} relatório da fila
 */
function gerarRelatorioFila(alertas, agora, opcoes) {
  if (!Array.isArray(alertas)) {
    throw new TypeError('alertas deve ser um array');
  }
  if (opcoes !== undefined && (!opcoes || typeof opcoes !== 'object' || Array.isArray(opcoes))) {
    throw new TypeError('opcoes deve ser um objeto');
  }
  const agoraMs = normalizarTimestamp(agora, 'agora');

  const itens = alertas.map((alerta, indice) => {
    if (!alerta || typeof alerta !== 'object' || Array.isArray(alerta)) {
      throw new TypeError(`alertas[${indice}] deve ser um objeto`);
    }
    const inicioMs = inicioDaEspera(alerta, indice);
    if (inicioMs > agoraMs) {
      throw new RangeError(
        `alertas[${indice}] criado no futuro em relação a "agora": confira os relógios/fontes de tempo`,
      );
    }
    return {
      indice,
      alerta,
      prioridade: prioridadeDoAlerta(alerta, indice, opcoes?.limites),
      alimentador: alimentadorDoAlerta(alerta, indice),
      clientes: clientesDoAlerta(alerta, indice),
      inicioMs,
      esperaMinutos: (agoraMs - inicioMs) / 60_000,
    };
  });

  const porPrioridade = {};
  for (const nivel of NIVEIS) {
    porPrioridade[nivel] = resumirGrupo(
      itens.filter((item) => item.prioridade === nivel),
      itens.length,
    );
  }

  const faixasEspera = FAIXAS_ESPERA.map((faixa) => ({
    ...faixa,
    quantidade: itens.filter(
      (item) =>
        item.esperaMinutos >= faixa.minimoMinutos &&
        (faixa.maximoMinutos === null || item.esperaMinutos < faixa.maximoMinutos),
    ).length,
  }));

  const grupos = new Map();
  for (const item of itens) {
    if (!grupos.has(item.alimentador)) grupos.set(item.alimentador, []);
    grupos.get(item.alimentador).push(item);
  }
  const porAlimentador = [...grupos.entries()]
    .map(([alimentador, doGrupo]) => ({
      alimentador,
      ...resumirGrupo(doGrupo, itens.length),
      porPrioridade: Object.fromEntries(
        NIVEIS.map((nivel) => [
          nivel,
          doGrupo.filter((item) => item.prioridade === nivel).length,
        ]),
      ),
    }))
    .sort(
      (a, b) =>
        b.porPrioridade.maxima - a.porPrioridade.maxima ||
        b.quantidade - a.quantidade ||
        a.alimentador.localeCompare(b.alimentador, 'pt-BR'),
    );

  const maisAntigoItem = itens.reduce(
    (atual, item) => (atual === null || item.esperaMinutos > atual.esperaMinutos ? item : atual),
    null,
  );

  return {
    geradoEm: new Date(agoraMs).toISOString(),
    total: itens.length,
    porPrioridade,
    espera: estatisticasEspera(itens.map((item) => item.esperaMinutos)),
    faixasEspera,
    porAlimentador,
    maisAntigo:
      maisAntigoItem === null
        ? null
        : {
            indice: maisAntigoItem.indice,
            ativoId: maisAntigoItem.alerta.ativoId ?? null,
            tipo: maisAntigoItem.alerta.tipo ?? null,
            alimentador: maisAntigoItem.alimentador,
            prioridade: maisAntigoItem.prioridade,
            esperaMinutos: arredondar(maisAntigoItem.esperaMinutos),
            desde: new Date(maisAntigoItem.inicioMs).toISOString(),
          },
  };
}

// FAIXAS_ESPERA e SEM_ALIMENTADOR são exportados para quem exibe o
// relatório reconhecer as faixas e o grupo sem cadastro sem duplicar textos.
module.exports = { FAIXAS_ESPERA, SEM_ALIMENTADOR, gerarRelatorioFila };
