const { test } = require('node:test');
const assert = require('node:assert/strict');
const { avaliarEnvelhecimento, aplicarEscalacao } = require('../src/escalacao');

const BASE = Date.parse('2026-12-30T10:00:00.000Z');
const minutos = (n) => BASE + n * 60_000;
const horas = (n) => minutos(n * 60);
const iso = (ms) => new Date(ms).toISOString();

test('alerta dentro do prazo do nível não escala', () => {
  const resultado = avaliarEnvelhecimento(
    { ativoId: 'TR-101', prioridade: 'media', timestamp: minutos(0) },
    minutos(120),
  );
  assert.equal(resultado.prioridadeOriginal, 'media');
  assert.equal(resultado.prioridade, 'media');
  assert.equal(resultado.escalado, false);
  assert.equal(resultado.niveisEscalados, 0);
  assert.equal(resultado.tempoEsperaMinutos, 120);
  assert.equal(resultado.prazoExcedido, false);
});

test('exatamente no fim do prazo já escala (limite inclusivo)', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'media', timestamp: minutos(0) },
    minutos(240),
  );
  assert.equal(resultado.prioridade, 'maxima');
  assert.equal(resultado.escalado, true);
  assert.equal(resultado.niveisEscalados, 1);
  assert.equal(resultado.tempoNoNivelAtualMinutos, 0);
});

test('um minuto antes do prazo ainda não escala', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'baixa', timestamp: minutos(0) },
    minutos(1439),
  );
  assert.equal(resultado.prioridade, 'baixa');
  assert.equal(resultado.escalado, false);
});

test('tempo parado não é perdoado: baixa há 30 h sobe dois níveis até máxima', () => {
  // 24 h vencem o nível baixo e restam 6 h no médio, cujo prazo é 4 h.
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'baixa', timestamp: minutos(0) },
    horas(30),
  );
  assert.equal(resultado.prioridade, 'maxima');
  assert.equal(resultado.niveisEscalados, 2);
  assert.equal(resultado.tempoNoNivelAtualMinutos, 120);
  assert.equal(resultado.proximaEscalacaoEm, null);
});

test('máxima parada além do prazo não sobe, mas é sinalizada como vencida', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'maxima', timestamp: minutos(0) },
    minutos(90),
  );
  assert.equal(resultado.prioridade, 'maxima');
  assert.equal(resultado.escalado, false);
  assert.equal(resultado.prazoExcedido, true);
  assert.equal(resultado.proximaEscalacaoEm, null);
});

test('máxima dentro do prazo não é sinalizada como vencida', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'maxima', timestamp: minutos(0) },
    minutos(59),
  );
  assert.equal(resultado.prazoExcedido, false);
});

test('proximaEscalacaoEm aponta o instante em que o nível vence', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'baixa', timestamp: minutos(0) },
    horas(10),
  );
  assert.equal(resultado.prioridade, 'baixa');
  assert.equal(resultado.proximaEscalacaoEm, iso(horas(24)));
});

test('prazos são configuráveis, inclusive parcialmente', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'baixa', timestamp: minutos(0) },
    minutos(45),
    { prazosMinutos: { baixa: 30 } },
  );
  assert.equal(resultado.prioridade, 'media');
  assert.equal(resultado.tempoNoNivelAtualMinutos, 15);
  // O prazo do nível médio continua o padrão (4 h a partir da subida).
  assert.equal(resultado.proximaEscalacaoEm, iso(minutos(30 + 240)));
});

test('sem prioridade explícita, classifica pela matriz de priorização', () => {
  const resultado = avaliarEnvelhecimento(
    { probabilidade: 0.9, clientesAfetados: 10, timestamp: minutos(0) },
    horas(5),
  );
  assert.equal(resultado.prioridadeOriginal, 'media');
  assert.equal(resultado.prioridade, 'maxima');
});

test('prioridade explícita tem precedência sobre probabilidade/clientes', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'baixa', probabilidade: 0.99, clientesAfetados: 5000, timestamp: minutos(0) },
    minutos(10),
  );
  assert.equal(resultado.prioridadeOriginal, 'baixa');
  assert.equal(resultado.prioridade, 'baixa');
});

test('espera conta da primeira ocorrência, não da última repetição (saída da deduplicação)', () => {
  const resultado = avaliarEnvelhecimento(
    {
      ativoId: 'TR-101',
      tipo: 'sobrecarga',
      prioridade: 'media',
      ocorrencias: 12,
      primeiraOcorrencia: iso(minutos(0)),
      ultimaOcorrencia: iso(horas(5)),
      timestamp: iso(horas(5)),
    },
    horas(5),
  );
  assert.equal(resultado.tempoEsperaMinutos, 300);
  assert.equal(resultado.prioridade, 'maxima');
});

test('aceita agora e timestamp como Date e string ISO 8601', () => {
  const resultado = avaliarEnvelhecimento(
    { prioridade: 'media', criadoEm: iso(minutos(0)) },
    new Date(horas(4)),
  );
  assert.equal(resultado.prioridade, 'maxima');
});

test('aplicarEscalacao preserva a ordem e não altera os originais', () => {
  const fila = [
    { ativoId: 'A', prioridade: 'baixa', timestamp: minutos(0) },
    { ativoId: 'B', prioridade: 'maxima', timestamp: minutos(0) },
  ];
  const resultado = aplicarEscalacao(fila, horas(30));
  assert.deepEqual(
    resultado.map((a) => a.ativoId),
    ['A', 'B'],
  );
  assert.equal(resultado[0].prioridade, 'maxima');
  assert.equal(fila[0].prioridade, 'baixa');
  assert.equal('escalado' in fila[0], false);
});

test('alerta criado no futuro em relação a "agora" é rejeitado', () => {
  assert.throws(
    () => avaliarEnvelhecimento({ prioridade: 'media', timestamp: minutos(10) }, minutos(0)),
    RangeError,
  );
});

test('sem prioridade nem probabilidade/clientes é rejeitado', () => {
  assert.throws(
    () => avaliarEnvelhecimento({ timestamp: minutos(0) }, minutos(10)),
    TypeError,
  );
});

test('sem instante de criação é rejeitado', () => {
  assert.throws(() => avaliarEnvelhecimento({ prioridade: 'media' }, minutos(10)), TypeError);
});

test('prioridade fora do vocabulário da priorização é rejeitada', () => {
  assert.throws(
    () => avaliarEnvelhecimento({ prioridade: 'urgente', timestamp: minutos(0) }, minutos(10)),
    RangeError,
  );
});

test('prazo inválido ou nível desconhecido é rejeitado', () => {
  const alerta = { prioridade: 'baixa', timestamp: minutos(0) };
  assert.throws(
    () => avaliarEnvelhecimento(alerta, minutos(10), { prazosMinutos: { baixa: 0 } }),
    RangeError,
  );
  assert.throws(
    () => avaliarEnvelhecimento(alerta, minutos(10), { prazosMinutos: { urgente: 10 } }),
    RangeError,
  );
});

test('"agora" inválido e fila que não é array são rejeitados', () => {
  assert.throws(
    () => avaliarEnvelhecimento({ prioridade: 'media', timestamp: minutos(0) }, 'amanhã'),
    TypeError,
  );
  assert.throws(() => aplicarEscalacao('não é array', minutos(0)), TypeError);
});
