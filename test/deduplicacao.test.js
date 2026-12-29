const { test } = require('node:test');
const assert = require('node:assert/strict');
const { deduplicarAlertas } = require('../src/deduplicacao');

const BASE = Date.parse('2026-12-29T10:00:00.000Z');
const minutos = (n) => BASE + n * 60_000;
const iso = (ms) => new Date(ms).toISOString();

test('agrupa repetições do mesmo ativo e tipo dentro da janela padrão (30 min)', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(10) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(25) },
  ]);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].ativoId, 'TR-101');
  assert.equal(resultado[0].tipo, 'sobrecarga');
  assert.equal(resultado[0].ocorrencias, 3);
});

test('repetição exatamente no fim da janela ainda agrupa; depois, abre grupo novo', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(30) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(31) },
  ]);
  assert.equal(resultado.length, 2);
  assert.deepEqual(
    resultado.map((a) => a.ocorrencias),
    [2, 1],
  );
});

test('janela é configurável', () => {
  const alertas = [
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(45) },
  ];
  assert.equal(deduplicarAlertas(alertas).length, 2);
  assert.equal(deduplicarAlertas(alertas, { janelaMinutos: 60 }).length, 1);
  assert.equal(deduplicarAlertas(alertas, { janelaMinutos: 10 }).length, 2);
});

test('ativos diferentes não agrupam', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
    { ativoId: 'TR-102', tipo: 'sobrecarga', timestamp: minutos(5) },
  ]);
  assert.equal(resultado.length, 2);
  assert.deepEqual(
    resultado.map((a) => a.ocorrencias),
    [1, 1],
  );
});

test('tipos diferentes no mesmo ativo não agrupam', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
    { ativoId: 'TR-101', tipo: 'anomalia-medicao', timestamp: minutos(5) },
  ]);
  assert.equal(resultado.length, 2);
});

test('contagem, primeira e última ocorrência do grupo', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'AL-7', tipo: 'degradacao', timestamp: minutos(20) },
    { ativoId: 'AL-7', tipo: 'degradacao', timestamp: minutos(0) },
    { ativoId: 'AL-7', tipo: 'degradacao', timestamp: minutos(12) },
  ]);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].ocorrencias, 3);
  assert.equal(resultado[0].primeiraOcorrencia, iso(minutos(0)));
  assert.equal(resultado[0].ultimaOcorrencia, iso(minutos(20)));
  assert.equal(resultado[0].timestamp, iso(minutos(20)));
});

test('aceita timestamp como string ISO e como Date', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: iso(minutos(0)) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: new Date(minutos(5)) },
  ]);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].ocorrencias, 2);
});

test('preserva o alerta mais severo do grupo (prioridade explícita)', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0), prioridade: 'baixa' },
    {
      ativoId: 'TR-101',
      tipo: 'sobrecarga',
      timestamp: minutos(10),
      prioridade: 'maxima',
      detalhe: 'pico de carga',
    },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(20), prioridade: 'media' },
  ]);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].prioridade, 'maxima');
  assert.equal(resultado[0].detalhe, 'pico de carga');
  assert.equal(resultado[0].ocorrencias, 3);
});

test('severidade também vem de probabilidade/clientesAfetados (matriz da priorização)', () => {
  const resultado = deduplicarAlertas([
    {
      ativoId: 'TR-101',
      tipo: 'sobrecarga',
      timestamp: minutos(0),
      probabilidade: 0.3,
      clientesAfetados: 50,
    },
    {
      ativoId: 'TR-101',
      tipo: 'sobrecarga',
      timestamp: minutos(10),
      probabilidade: 0.9,
      clientesAfetados: 2000,
    },
  ]);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].prioridade, 'maxima');
  assert.equal(resultado[0].probabilidade, 0.9);
});

test('sem severidade informada, o consolidado não inventa prioridade', () => {
  const resultado = deduplicarAlertas([
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(5) },
  ]);
  assert.equal(resultado[0].prioridade, undefined);
});

test('lista vazia retorna lista vazia', () => {
  assert.deepEqual(deduplicarAlertas([]), []);
});

test('não altera o array nem os alertas originais', () => {
  const original = [
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(10) },
    { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
  ];
  deduplicarAlertas(original);
  assert.equal(original[0].timestamp, minutos(10));
  assert.equal(original[0].ocorrencias, undefined);
  assert.equal(original.length, 2);
});

test('lista inválida é rejeitada', () => {
  assert.throws(() => deduplicarAlertas('não é lista'), TypeError);
  assert.throws(() => deduplicarAlertas(null), TypeError);
  assert.throws(() => deduplicarAlertas(), TypeError);
});

test('timestamp inválido é rejeitado com o índice do alerta', () => {
  assert.throws(
    () =>
      deduplicarAlertas([
        { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) },
        { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: 'ontem de manhã' },
      ]),
    /alertas\[1\]\.timestamp inválido/,
  );
  assert.throws(
    () => deduplicarAlertas([{ ativoId: 'TR-101', tipo: 'sobrecarga' }]),
    TypeError,
  );
  assert.throws(
    () =>
      deduplicarAlertas([
        { ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: Number.NaN },
      ]),
    TypeError,
  );
});

test('janela inválida é rejeitada', () => {
  const alertas = [{ ativoId: 'TR-101', tipo: 'sobrecarga', timestamp: minutos(0) }];
  assert.throws(() => deduplicarAlertas(alertas, { janelaMinutos: 0 }), RangeError);
  assert.throws(() => deduplicarAlertas(alertas, { janelaMinutos: -5 }), RangeError);
  assert.throws(() => deduplicarAlertas(alertas, { janelaMinutos: '30' }), RangeError);
  assert.throws(() => deduplicarAlertas(alertas, 30), TypeError);
});

test('ativo ou tipo ausente/vazio é rejeitado', () => {
  assert.throws(
    () => deduplicarAlertas([{ tipo: 'sobrecarga', timestamp: minutos(0) }]),
    /ativoId/,
  );
  assert.throws(
    () => deduplicarAlertas([{ ativoId: '  ', tipo: 'sobrecarga', timestamp: minutos(0) }]),
    /ativoId/,
  );
  assert.throws(
    () => deduplicarAlertas([{ ativoId: 'TR-101', timestamp: minutos(0) }]),
    /tipo/,
  );
});

test('prioridade fora do vocabulário da priorização é rejeitada', () => {
  assert.throws(
    () =>
      deduplicarAlertas([
        {
          ativoId: 'TR-101',
          tipo: 'sobrecarga',
          timestamp: minutos(0),
          prioridade: 'urgentissima',
        },
      ]),
    RangeError,
  );
});
