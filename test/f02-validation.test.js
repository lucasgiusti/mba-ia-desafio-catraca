import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateEvent, parsePrice, parseStartsAt, parseCapacity, MESSAGES, capacityBelowOccupiedMessage } from '../src/events/validation.js';
import { formatCents, formatDateTime, toDateTimeLocal, toPriceInput, statusLabel } from '../src/events/format.js';

const NOW = new Date('2026-12-01T12:00:00-03:00');
const valid = { name: 'Jazz', venue: 'Porão', startsAt: '2027-01-15T21:00', capacity: '2', price: '100,00' };

test('F02 formato: formatCents e campo de preço', () => {
  assert.equal(formatCents(10000), 'R$ 100,00');
  assert.equal(formatCents(123456), 'R$ 1.234,56');
  assert.equal(formatCents(5), 'R$ 0,05');
  assert.equal(toPriceInput(15050), '150,50');
});

test('F02 formato: data em America/Sao_Paulo e rótulos de estado', () => {
  const d = new Date('2027-01-16T00:00:00Z');
  assert.equal(formatDateTime(d), '15/01/2027 21:00');
  assert.equal(toDateTimeLocal(d), '2027-01-15T21:00');
  assert.equal(statusLabel('draft'), 'Rascunho');
  assert.equal(statusLabel('published'), 'Publicado');
  assert.equal(statusLabel('cancelled'), 'Cancelado');
});

test('F02 validação: parsePrice', () => {
  assert.equal(parsePrice('100,00'), 10000);
  assert.equal(parsePrice('100.5'), 10050);
  assert.equal(parsePrice('100'), 10000);
  for (const bad of ['0', '0,00', '-10', '1,234', 'abc', '', '1.000,00']) assert.equal(parsePrice(bad), null, bad);
});

test('F02 validação: parseStartsAt interpreta -03:00 e rejeita formato inválido', () => {
  assert.equal(parseStartsAt('2027-01-15T21:00').toISOString(), '2027-01-16T00:00:00.000Z');
  for (const bad of ['', '15/01/2027 21:00', '2027-02-30T10:00', '2027-13-01T10:00', '2027-01-15']) {
    assert.equal(parseStartsAt(bad), null, bad);
  }
});

test('F02 validação: lotação', () => {
  assert.equal(parseCapacity('1'), 1);
  for (const bad of ['0', '1.5', 'abc', '-1', '']) assert.equal(parseCapacity(bad), null, bad);
});

test('F02 validação: mensagens de cada campo', () => {
  assert.deepEqual(validateEvent(valid, NOW).errors, {});
  const cases = [
    [{ name: '  ' }, 'name', MESSAGES.name],
    [{ venue: '' }, 'venue', MESSAGES.venue],
    [{ startsAt: '' }, 'startsAt', 'Informe a data e hora de início'],
    [{ startsAt: '2026-11-30T21:00' }, 'startsAt', 'A data de início precisa estar no futuro'],
    [{ capacity: '0' }, 'capacity', 'A lotação deve ser um número inteiro maior ou igual a 1'],
    [{ capacity: '1.5' }, 'capacity', MESSAGES.capacity],
    [{ price: '0' }, 'price', 'O preço deve ser maior que zero'],
    [{ price: '-10' }, 'price', MESSAGES.price],
  ];
  for (const [patch, field, msg] of cases) {
    const { errors } = validateEvent({ ...valid, ...patch }, NOW);
    assert.deepEqual(errors, { [field]: msg }, JSON.stringify(patch));
  }
  assert.equal(capacityBelowOccupiedMessage(2), 'A lotação não pode ser menor que as vagas ocupadas (2)');
});

test('F02 validação: campo repetido vale a última ocorrência', () => {
  const { errors, values } = validateEvent({ ...valid, name: ['Jazz', ''] }, NOW);
  assert.equal(values.name, '');
  assert.deepEqual(errors, { name: MESSAGES.name });
});
