import assert from 'node:assert/strict';
import test from 'node:test';
import { QUICK_PROMPTS, buildQuickPrompts } from '../src/quickPrompts.js';

test('there are four quick prompts with unique ids, icons and both languages', () => {
  assert.equal(QUICK_PROMPTS.length, 4);
  assert.equal(new Set(QUICK_PROMPTS.map((prompt) => prompt.id)).size, 4);
  for (const prompt of QUICK_PROMPTS) {
    assert.ok(prompt.icon, prompt.id);
    assert.ok(prompt.vi.trim() && prompt.en.trim(), prompt.id);
  }
});

test('prompts follow the interface language and keep their icon', () => {
  const [first] = buildQuickPrompts('vi');
  assert.equal(first.text, QUICK_PROMPTS[0].vi);
  assert.equal(first.icon, QUICK_PROMPTS[0].icon);
  assert.equal(buildQuickPrompts('en')[0].text, QUICK_PROMPTS[0].en);
});

test('the course-condition prompt names a concrete course the backend can check', () => {
  const prompt = buildQuickPrompts('vi').find((item) => item.id === 'prerequisites');
  assert.match(prompt.text, /ET\d{4}/);
});
