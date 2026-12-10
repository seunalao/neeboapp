import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lagosClock, tripMessage } from './trip.ts';

test('lagos clock is UTC+1 in 12-hour time', () => {
  assert.equal(lagosClock(new Date('2026-12-10T18:30:00Z')), '7:30pm');
  assert.equal(lagosClock(new Date('2026-12-10T23:05:00Z')), '12:05am');
  assert.equal(lagosClock(new Date('2026-12-10T10:00:00Z')), '11:00am');
  assert.equal(lagosClock(new Date('2026-12-10T11:00:00Z')), '12:00pm');
});

test('trip message names the place, the person and the time', () => {
  const msg = tripMessage({ place: 'Yaba bus stop', meetingName: 'Bola', backBy: new Date('2026-12-10T18:30:00Z') });
  assert.match(msg, /Yaba bus stop to meet Bola from Neebo/);
  assert.match(msg, /back by 7:30pm/);
  assert.doesNotMatch(tripMessage({ place: 'Ikeja', meetingName: null, backBy: new Date() }), /to meet/);
});
