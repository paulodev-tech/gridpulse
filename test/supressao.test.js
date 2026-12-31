const { test } = require('node:test');
const assert = require('node:assert/strict');
const { aplicarSupressaoManutencao } = require('../src/supressao');

const BASE = Date.parse('2026-12-31T08:00:00.000Z');
const minutos = (n) => BASE + n * 60_000;
const iso = (ms) => new Date(ms).toISOString();

// Janela de manutenção do TR-101 das 08:00 às 12:00 (BASE até BASE+240min).
const janelaTR101 = {
  id: 'manutencao-tr101',
  ativoId: 'TR-101',
  inicio: minutos(0),
  fim: minutos(240),
  motivo: 'troca de buchas programada',
};

test('alerta dentro da janela do próprio ativo é suprimido com motivo e janela registrados', () => {
  const { fila, suprimidos, resumo } = aplicarSupressaoManutencao(
    [{ ativoId: 'TR-101', tipo: 'desligamento', prioridade: 'media', timestamp: minutos(60) }],
    [janelaTR101],
  );
  assert.equal(fila.length, 0);
  assert.equal(suprimidos.length, 1);
  assert.equal(suprimidos[0].suprimido, true);
  assert.equal(suprimidos[0].motivoSupressao, 'troca de buchas programada');
  assert.equal(suprimidos[0].janelaManutencaoId, 'manutencao-tr101');
  assert.equal(suprimidos[0].janelaInicio, iso(minutos(0)));
  assert.equal(suprimidos[0].janelaFim, iso(minutos(240)));
  assert.equal(resumo.suprimidos, 1);
  assert.equal(resumo.porJanela[0].suprimidos, 1);
});

test('prioridade máxima nunca é suprimida, mesmo dentro da janela (segurança primeiro)', () => {
  const { fila, suprimidos, resumo } = aplicarSupressaoManutencao(
    [{ ativoId: 'TR-101', tipo: 'sobrecarga', prioridade: 'maxima', timestamp: minutos(60) }],
    [janelaTR101],
  );
  assert.equal(suprimidos.length, 0);
  assert.equal(fila.length, 1);
  assert.equal(fila[0].suprimido, false);
  assert.equal(fila[0].emJanelaManutencao, true);
  assert.equal(fila[0].janelaManutencaoId, 'manutencao-tr101');
  assert.equal(resumo.maximaEmManutencao, 1);
  assert.equal(resumo.porJanela[0].suprimidos, 0);
});

test('máxima vinda da matriz probabilidade x impacto também não é suprimida', () => {
  const { fila, suprimidos } = aplicarSupressaoManutencao(
    [
      {
        ativoId: 'TR-101',
        tipo: 'sobrecarga',
        probabilidade: 0.95,
        clientesAfetados: 2000,
        timestamp: minutos(60),
      },
      {
        ativoId: 'TR-101',
        tipo: 'anomalia-medicao',
        probabilidade: 0.2,
        clientesAfetados: 10,
        timestamp: minutos(61),
      },
    ],
    [janelaTR101],
  );
  assert.deepEqual(
    fila.map((a) => a.prioridade),
    ['maxima'],
  );
  assert.deepEqual(
    suprimidos.map((a) => a.prioridade),
    ['baixa'],
  );
});

test('alerta de outro ativo não é suprimido pela janela', () => {
  const { fila, suprimidos } = aplicarSupressaoManutencao(
    [{ ativoId: 'AL-55', tipo: 'desligamento', prioridade: 'baixa', timestamp: minutos(60) }],
    [janelaTR101],
  );
  assert.equal(suprimidos.length, 0);
  assert.equal(fila[0].emJanelaManutencao, false);
  assert.equal('janelaManutencaoId' in fila[0], false);
});

test('limites da janela: no início suprime, no fim já não suprime ([inicio, fim))', () => {
  const { fila, suprimidos } = aplicarSupressaoManutencao(
    [
      { ativoId: 'TR-101', tipo: 'a', prioridade: 'media', timestamp: minutos(0) },
      { ativoId: 'TR-101', tipo: 'b', prioridade: 'media', timestamp: minutos(240) },
      { ativoId: 'TR-101', tipo: 'c', prioridade: 'media', timestamp: minutos(-1) },
    ],
    [janelaTR101],
  );
  assert.deepEqual(
    suprimidos.map((a) => a.tipo),
    ['a'],
  );
  assert.deepEqual(
    fila.map((a) => a.tipo),
    ['b', 'c'],
  );
});

test('janela com tipos só suprime os tipos listados', () => {
  const janela = { ...janelaTR101, tipos: ['desligamento'] };
  const { fila, suprimidos } = aplicarSupressaoManutencao(
    [
      { ativoId: 'TR-101', tipo: 'desligamento', prioridade: 'media', timestamp: minutos(10) },
      { ativoId: 'TR-101', tipo: 'temperatura', prioridade: 'media', timestamp: minutos(10) },
      { ativoId: 'TR-101', prioridade: 'media', timestamp: minutos(10) },
    ],
    [janela],
  );
  assert.deepEqual(
    suprimidos.map((a) => a.tipo),
    ['desligamento'],
  );
  assert.equal(fila.length, 2);
});

test('resumo conta suprimidos por janela, inclusive janela sem supressão', () => {
  const outraJanela = {
    id: 'manutencao-al55',
    ativoId: 'AL-55',
    inicio: iso(minutos(300)),
    fim: iso(minutos(420)),
  };
  const { resumo } = aplicarSupressaoManutencao(
    [
      { ativoId: 'TR-101', tipo: 'a', prioridade: 'baixa', timestamp: minutos(10) },
      { ativoId: 'TR-101', tipo: 'b', prioridade: 'media', timestamp: minutos(20) },
      { ativoId: 'TR-101', tipo: 'c', prioridade: 'maxima', timestamp: minutos(30) },
      { ativoId: 'AL-55', tipo: 'a', prioridade: 'baixa', timestamp: minutos(10) },
    ],
    [outraJanela, janelaTR101],
  );
  assert.equal(resumo.total, 4);
  assert.equal(resumo.naFila, 2);
  assert.equal(resumo.suprimidos, 2);
  // porJanela vem na ordem de início, não na ordem de entrada.
  assert.deepEqual(
    resumo.porJanela.map((j) => [j.janelaId, j.suprimidos]),
    [
      ['manutencao-tr101', 2],
      ['manutencao-al55', 0],
    ],
  );
  // Janela sem motivo informado usa o motivo padrão no resumo.
  assert.equal(resumo.porJanela[1].motivo, 'manutenção programada');
});

test('janelas sobrepostas: vale a que começou primeiro, de forma determinística', () => {
  const tardia = {
    id: 'tardia',
    ativoId: 'TR-101',
    inicio: minutos(60),
    fim: minutos(300),
    motivo: 'segunda janela',
  };
  const { suprimidos } = aplicarSupressaoManutencao(
    [{ ativoId: 'TR-101', tipo: 'a', prioridade: 'media', timestamp: minutos(90) }],
    [tardia, janelaTR101],
  );
  assert.equal(suprimidos[0].janelaManutencaoId, 'manutencao-tr101');
  assert.equal(suprimidos[0].motivoSupressao, 'troca de buchas programada');
});

test('sem janelas, nada é suprimido e a ordem de entrada é preservada', () => {
  const alertas = [
    { ativoId: 'B', tipo: 'a', prioridade: 'baixa', timestamp: minutos(0) },
    { ativoId: 'A', tipo: 'a', prioridade: 'media', timestamp: minutos(0) },
  ];
  const { fila, suprimidos, resumo } = aplicarSupressaoManutencao(alertas, []);
  assert.deepEqual(
    fila.map((a) => a.ativoId),
    ['B', 'A'],
  );
  assert.equal(suprimidos.length, 0);
  assert.deepEqual(resumo.porJanela, []);
  // Originais não são alterados.
  assert.equal('suprimido' in alertas[0], false);
});

test('aceita timestamp/inicio/fim como Date e string ISO 8601, e ativoId numérico', () => {
  const { suprimidos } = aplicarSupressaoManutencao(
    [{ ativoId: 101, tipo: 'a', prioridade: 'media', timestamp: new Date(minutos(30)) }],
    [{ ativoId: '101', inicio: iso(minutos(0)), fim: new Date(minutos(120)) }],
  );
  assert.equal(suprimidos.length, 1);
  // Sem id informado, a janela ganha um identificador posicional.
  assert.equal(suprimidos[0].janelaManutencaoId, 'janela-1');
});

test('consolidado da deduplicação usa a primeira ocorrência, não a última repetição', () => {
  // Começou antes da janela e se repetiu dentro dela: não pode ser escondido.
  const { fila, suprimidos } = aplicarSupressaoManutencao(
    [
      {
        ativoId: 'TR-101',
        tipo: 'sobrecarga',
        prioridade: 'media',
        ocorrencias: 5,
        primeiraOcorrencia: iso(minutos(-30)),
        ultimaOcorrencia: iso(minutos(60)),
      },
    ],
    [janelaTR101],
  );
  assert.equal(suprimidos.length, 0);
  assert.equal(fila.length, 1);
});

test('sem prioridade nem probabilidade/clientes é rejeitado (não suprime no escuro)', () => {
  assert.throws(
    () =>
      aplicarSupressaoManutencao(
        [{ ativoId: 'TR-101', tipo: 'a', timestamp: minutos(10) }],
        [janelaTR101],
      ),
    TypeError,
  );
});

test('janela inválida é rejeitada: fim antes do início, ativo vazio, tipos vazios, id duplicado', () => {
  const alerta = { ativoId: 'TR-101', tipo: 'a', prioridade: 'media', timestamp: minutos(10) };
  assert.throws(
    () =>
      aplicarSupressaoManutencao([alerta], [
        { ativoId: 'TR-101', inicio: minutos(120), fim: minutos(60) },
      ]),
    RangeError,
  );
  assert.throws(
    () =>
      aplicarSupressaoManutencao([alerta], [
        { ativoId: ' ', inicio: minutos(0), fim: minutos(60) },
      ]),
    TypeError,
  );
  assert.throws(
    () => aplicarSupressaoManutencao([alerta], [{ ...janelaTR101, tipos: [] }]),
    TypeError,
  );
  assert.throws(
    () => aplicarSupressaoManutencao([alerta], [janelaTR101, { ...janelaTR101 }]),
    RangeError,
  );
});

test('entradas inválidas são rejeitadas com erro claro', () => {
  assert.throws(() => aplicarSupressaoManutencao('não é array', []), TypeError);
  assert.throws(() => aplicarSupressaoManutencao([], 'não é array'), TypeError);
  assert.throws(
    () =>
      aplicarSupressaoManutencao(
        [{ ativoId: 'TR-101', tipo: 'a', prioridade: 'urgente', timestamp: minutos(0) }],
        [],
      ),
    RangeError,
  );
  assert.throws(
    () =>
      aplicarSupressaoManutencao(
        [{ ativoId: 'TR-101', tipo: 'a', prioridade: 'media', timestamp: 'amanhã' }],
        [],
      ),
    TypeError,
  );
  assert.throws(
    () =>
      aplicarSupressaoManutencao([{ tipo: 'a', prioridade: 'media', timestamp: minutos(0) }], []),
    TypeError,
  );
});
