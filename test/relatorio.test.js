const { test } = require('node:test');
const assert = require('node:assert/strict');
const { gerarRelatorioFila } = require('../src/relatorio');

// Instante de referência do relatório; os alertas nascem "minutos atrás".
const AGORA = Date.parse('2027-01-01T12:00:00.000Z');
const atras = (minutos) => AGORA - minutos * 60_000;

test('conta por prioridade com percentual, espera média/mediana/máxima e clientes', () => {
  const relatorio = gerarRelatorioFila(
    [
      { prioridade: 'maxima', alimentador: 'AL-01', clientesAfetados: 800, timestamp: atras(30) },
      { prioridade: 'maxima', alimentador: 'AL-01', clientesAfetados: 600, timestamp: atras(90) },
      { prioridade: 'media', alimentador: 'AL-02', clientesAfetados: 100, timestamp: atras(120) },
      { prioridade: 'baixa', alimentador: 'AL-02', timestamp: atras(60) },
    ],
    AGORA,
  );
  assert.equal(relatorio.geradoEm, new Date(AGORA).toISOString());
  assert.equal(relatorio.total, 4);
  assert.deepEqual(relatorio.porPrioridade.maxima, {
    quantidade: 2,
    percentual: 50,
    esperaMediaMinutos: 60,
    esperaMedianaMinutos: 60,
    esperaMaximaMinutos: 90,
    clientesAfetados: 1400,
    clientesAfetadosInformados: 2,
  });
  assert.equal(relatorio.porPrioridade.media.quantidade, 1);
  assert.equal(relatorio.porPrioridade.baixa.percentual, 25);
  // Baixa sem clientesAfetados: soma parcial sinalizada, não total fingido.
  assert.equal(relatorio.porPrioridade.baixa.clientesAfetados, 0);
  assert.equal(relatorio.porPrioridade.baixa.clientesAfetadosInformados, 0);
  assert.deepEqual(relatorio.espera, {
    esperaMediaMinutos: 75,
    esperaMedianaMinutos: 75,
    esperaMaximaMinutos: 120,
  });
});

test('faixas de espera seguem os prazos da escalação, com limite inferior inclusivo', () => {
  const relatorio = gerarRelatorioFila(
    [0, 59, 60, 239, 240, 1439, 1440, 3000].map((minutos) => ({
      prioridade: 'media',
      timestamp: atras(minutos),
    })),
    AGORA,
  );
  assert.deepEqual(
    relatorio.faixasEspera.map(({ faixa, quantidade }) => [faixa, quantidade]),
    [
      ['ate-1h', 2],
      ['1h-a-4h', 2],
      ['4h-a-24h', 2],
      ['mais-de-24h', 2],
    ],
  );
});

test('agrupa por alimentador ordenando por máximas, total e nome; sem cadastro aparece', () => {
  const relatorio = gerarRelatorioFila(
    [
      { prioridade: 'baixa', alimentador: 'AL-02', timestamp: atras(10) },
      { prioridade: 'baixa', alimentador: 'AL-02', timestamp: atras(20) },
      { prioridade: 'baixa', alimentador: 'AL-02', timestamp: atras(30) },
      { prioridade: 'maxima', alimentador: 'AL-01', clientesAfetados: 900, timestamp: atras(45) },
      { prioridade: 'media', regiao: 'Centro', timestamp: atras(15) },
      { prioridade: 'media', timestamp: atras(5) },
    ],
    AGORA,
  );
  assert.deepEqual(
    relatorio.porAlimentador.map((grupo) => grupo.alimentador),
    ['AL-01', 'AL-02', 'Centro', 'não informado'],
  );
  const al02 = relatorio.porAlimentador[1];
  assert.equal(al02.quantidade, 3);
  assert.deepEqual(al02.porPrioridade, { maxima: 0, media: 0, baixa: 3 });
  assert.equal(al02.esperaMediaMinutos, 20);
  assert.equal(relatorio.porAlimentador[0].clientesAfetados, 900);
});

test('maisAntigo aponta o alerta esperando há mais tempo, pela primeira ocorrência', () => {
  const relatorio = gerarRelatorioFila(
    [
      { ativoId: 'TR-1', tipo: 'sobrecarga', prioridade: 'media', timestamp: atras(10) },
      {
        ativoId: 'TR-2',
        tipo: 'anomalia',
        prioridade: 'baixa',
        alimentador: 'AL-03',
        // Consolidado da deduplicação: espera desde a primeira ocorrência,
        // não desde a última repetição.
        primeiraOcorrencia: atras(600),
        timestamp: atras(5),
      },
    ],
    AGORA,
  );
  assert.deepEqual(relatorio.maisAntigo, {
    indice: 1,
    ativoId: 'TR-2',
    tipo: 'anomalia',
    alimentador: 'AL-03',
    prioridade: 'baixa',
    esperaMinutos: 600,
    desde: new Date(atras(600)).toISOString(),
  });
});

test('prioridade vem da matriz quando não há campo explícito, com limites configuráveis', () => {
  const alertas = [
    { probabilidade: 0.9, clientesAfetados: 900, timestamp: atras(10) },
    { probabilidade: 0.9, clientesAfetados: 10, timestamp: atras(10) },
    { probabilidade: 0.1, clientesAfetados: 10, timestamp: atras(10) },
  ];
  const padrao = gerarRelatorioFila(alertas, AGORA);
  assert.equal(padrao.porPrioridade.maxima.quantidade, 1);
  assert.equal(padrao.porPrioridade.media.quantidade, 1);
  assert.equal(padrao.porPrioridade.baixa.quantidade, 1);
  const limitesAltos = gerarRelatorioFila(alertas, AGORA, {
    limites: { probabilidadeAlta: 0.95, clientesImpactoAlto: 1000 },
  });
  assert.equal(limitesAltos.porPrioridade.baixa.quantidade, 3);
});

test('fila vazia gera relatório zerado com esperas nulas, sem inventar média', () => {
  const relatorio = gerarRelatorioFila([], AGORA);
  assert.equal(relatorio.total, 0);
  assert.equal(relatorio.maisAntigo, null);
  assert.deepEqual(relatorio.porAlimentador, []);
  assert.deepEqual(relatorio.espera, {
    esperaMediaMinutos: null,
    esperaMedianaMinutos: null,
    esperaMaximaMinutos: null,
  });
  for (const nivel of ['maxima', 'media', 'baixa']) {
    assert.equal(relatorio.porPrioridade[nivel].quantidade, 0);
    assert.equal(relatorio.porPrioridade[nivel].percentual, 0);
    assert.equal(relatorio.porPrioridade[nivel].esperaMediaMinutos, null);
  }
  assert.ok(relatorio.faixasEspera.every((faixa) => faixa.quantidade === 0));
});

test('aceita agora/timestamp como Date e string ISO 8601, e alimentador numérico', () => {
  const relatorio = gerarRelatorioFila(
    [{ prioridade: 'media', alimentador: 7, criadoEm: new Date(atras(30)).toISOString() }],
    new Date(AGORA),
  );
  assert.equal(relatorio.porAlimentador[0].alimentador, '7');
  assert.equal(relatorio.espera.esperaMaximaMinutos, 30);
});

test('não altera o array nem os alertas originais', () => {
  const alertas = [{ prioridade: 'media', alimentador: 'AL-01', timestamp: atras(10) }];
  const copia = JSON.parse(JSON.stringify(alertas));
  gerarRelatorioFila(alertas, AGORA);
  assert.deepEqual(alertas, copia);
});

test('entradas inválidas são rejeitadas com erro claro', () => {
  assert.throws(() => gerarRelatorioFila('fila', AGORA), /alertas deve ser um array/);
  assert.throws(() => gerarRelatorioFila([], 'agora'), /agora inválido/);
  assert.throws(
    () => gerarRelatorioFila([{ prioridade: 'media' }], AGORA),
    /sem instante de criação/,
  );
  assert.throws(
    () => gerarRelatorioFila([{ prioridade: 'media', timestamp: atras(-1) }], AGORA),
    /criado no futuro/,
  );
  assert.throws(
    () => gerarRelatorioFila([{ timestamp: atras(1) }], AGORA),
    /sem prioridade/,
  );
  assert.throws(
    () => gerarRelatorioFila([{ prioridade: 'urgente', timestamp: atras(1) }], AGORA),
    /prioridade inválida/,
  );
  assert.throws(
    () =>
      gerarRelatorioFila(
        [{ prioridade: 'media', alimentador: '  ', timestamp: atras(1) }],
        AGORA,
      ),
    /alimentador inválido/,
  );
  assert.throws(
    () =>
      gerarRelatorioFila(
        [{ prioridade: 'media', clientesAfetados: -5, timestamp: atras(1) }],
        AGORA,
      ),
    /clientesAfetados/,
  );
});
