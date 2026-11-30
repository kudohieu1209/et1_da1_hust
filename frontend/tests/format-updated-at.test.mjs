import assert from 'node:assert/strict';
import test from 'node:test';
import { formatUpdatedAt } from '../src/formatUpdatedAt.js';

test('formats the transcript timestamp in Vietnamese', () => {
  assert.equal(formatUpdatedAt('2026-11-30T07:05:00+00:00', 'vi', 'Asia/Ho_Chi_Minh'), 'Bảng điểm cập nhật lúc 14:05, 30/11/2026');
});

test('formats the transcript timestamp in English', () => {
  assert.equal(formatUpdatedAt('2026-11-30T07:05:00Z', 'en', 'Asia/Ho_Chi_Minh'), 'Transcript updated 14:05, 30/11/2026');
});

test('missing or invalid timestamps say the time is unknown', () => {
  assert.equal(formatUpdatedAt(undefined), 'Chưa rõ thời điểm cập nhật bảng điểm');
  assert.equal(formatUpdatedAt('not a date', 'en'), 'Transcript update time unknown');
});
