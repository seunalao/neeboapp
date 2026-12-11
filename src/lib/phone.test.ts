import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatPhone } from './phone.ts';

test('formats Nigerian numbers in groups', () => {
  assert.equal(formatPhone('2348031234567'), '+234 803 123 4567');
  assert.equal(formatPhone('+2348031234567'), '+234 803 123 4567');
});

test('leaves other countries as plain international numbers', () => {
  assert.equal(formatPhone('447700900123'), '+447700900123');
  assert.equal(formatPhone(null), null);
});
