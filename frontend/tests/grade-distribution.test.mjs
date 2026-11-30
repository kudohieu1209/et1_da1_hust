import assert from 'node:assert/strict';
import test from 'node:test';
import { gradeDistribution } from '../src/gradeDistribution.js';

const row = (letter_grade, credits) => ({ letter_grade, credits });

test('credits are summed per letter grade and A/A+ share one column', () => {
  const buckets = gradeDistribution([row('A+', 3), row('A', 2), row('B', 4), row('c+', 3)]);
  const byId = Object.fromEntries(buckets.map((bucket) => [bucket.id, bucket]));
  assert.equal(byId.A.credits, 5);
  assert.equal(byId.B.credits, 4);
  assert.equal(byId['C+'].credits, 3);
  assert.equal(byId.A.label, 'A/A+');
});

test('percentages are shares of graded credits', () => {
  const byId = Object.fromEntries(gradeDistribution([row('B', 3), row('C', 1)]).map((b) => [b.id, b.percent]));
  assert.equal(byId.B, 75);
  assert.equal(byId.C, 25);
});

test('zero-credit courses and unknown grades are ignored', () => {
  const buckets = gradeDistribution([row('A', 0), row('R', 3), row('', 2), row('B', 2)]);
  assert.equal(buckets.reduce((sum, b) => sum + b.credits, 0), 2);
});

test('the F column appears only when a course was failed', () => {
  assert.ok(!gradeDistribution([row('B', 3)]).some((b) => b.id === 'F'));
  assert.equal(gradeDistribution([row('B', 3), row('F', 3)]).find((b) => b.id === 'F').credits, 3);
});

test('an empty transcript gives zero-height columns without dividing by zero', () => {
  const buckets = gradeDistribution(undefined);
  assert.equal(buckets.length, 7);
  assert.ok(buckets.every((b) => b.credits === 0 && b.percent === 0));
});

test('grade columns share the brand tone, F uses the warning tone', () => {
  const buckets = gradeDistribution([row('F', 3)]);
  assert.ok(buckets.slice(0, 7).every((b) => b.tone === 'brand'));
  assert.equal(buckets.at(-1).tone, 'fail');
});
