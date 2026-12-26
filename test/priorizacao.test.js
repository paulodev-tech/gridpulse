const { test } = require('node:test');
const assert = require('node:assert/strict');
const { classificarPrioridade, ordenarFila } = require('../src/priorizacao');

test('probabilidade alta + impacto alto = prioridade máxima', () => {
  assert.equal(
    classificarPrioridade({ probabilidade: 0.9, clientesAfetados: 2000 }),
    'maxima',
  );
});

test('probabilidade alta + impacto baixo = prioridade média', () => {
  assert.equal(
    classificarPrioridade({ probabilidade: 0.9, clientesAfetados: 50 }),
    'media',
  );
});

test('probabilidade baixa + impacto alto = prioridade média', () => {
  assert.equal(
    classificarPrioridade({ probabilidade: 0.3, clientesAfetados: 2000 }),
    'media',
  );
});

test('probabilidade baixa + impacto baixo = prioridade baixa', () => {
  assert.equal(
    classificarPrioridade({ probabilidade: 0.3, clientesAfetados: 50 }),
    'baixa',
  );
});

test('valores exatamente no limite contam como alto', () => {
  assert.equal(
    classificarPrioridade({ probabilidade: 0.7, clientesAfetados: 500 }),
    'maxima',
  );
});

test('limites são configuráveis', () => {
  const alerta = { probabilidade: 0.5, clientesAfetados: 100 };
  assert.equal(classificarPrioridade(alerta), 'baixa');
  assert.equal(
    classificarPrioridade(alerta, { probabilidadeAlta: 0.5, clientesImpactoAlto: 100 }),
    'maxima',
  );
});

test('probabilidade fora de 0..1 é rejeitada', () => {
  assert.throws(
    () => classificarPrioridade({ probabilidade: 1.5, clientesAfetados: 10 }),
    RangeError,
  );
  assert.throws(
    () => classificarPrioridade({ probabilidade: -0.1, clientesAfetados: 10 }),
    RangeError,
  );
});

test('clientesAfetados negativo é rejeitado', () => {
  assert.throws(
    () => classificarPrioridade({ probabilidade: 0.5, clientesAfetados: -1 }),
    RangeError,
  );
});

test('ordenarFila coloca máxima primeiro e desempata por probabilidade', () => {
  const fila = ordenarFila([
    { id: 'baixa', probabilidade: 0.2, clientesAfetados: 10 },
    { id: 'media-prob', probabilidade: 0.95, clientesAfetados: 10 },
    { id: 'maxima-menor', probabilidade: 0.75, clientesAfetados: 600 },
    { id: 'media-impacto', probabilidade: 0.4, clientesAfetados: 5000 },
    { id: 'maxima-maior', probabilidade: 0.9, clientesAfetados: 600 },
  ]);
  assert.deepEqual(
    fila.map((a) => a.id),
    ['maxima-maior', 'maxima-menor', 'media-prob', 'media-impacto', 'baixa'],
  );
  assert.deepEqual(
    fila.map((a) => a.prioridade),
    ['maxima', 'maxima', 'media', 'media', 'baixa'],
  );
});

test('ordenarFila não altera o array original', () => {
  const original = [
    { id: 'a', probabilidade: 0.2, clientesAfetados: 10 },
    { id: 'b', probabilidade: 0.9, clientesAfetados: 2000 },
  ];
  ordenarFila(original);
  assert.deepEqual(
    original.map((a) => a.id),
    ['a', 'b'],
  );
  assert.equal(original[0].prioridade, undefined);
});
