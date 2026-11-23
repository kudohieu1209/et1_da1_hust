import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  GRADE_ORDER,
  buildDonutSegments,
  buildTermTrendGeometry,
  formatCredits,
} from './gradeCharts.js';

function boxesOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function makeTerms(count) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const year = 2021 + Math.floor(i / 2);
    const sem = `${year}${(i % 2) + 1}`;
    const gpa = Number((2.8 + Math.sin(i * 1.1) * 0.6).toFixed(2));
    const cpa = Number((2.85 + Math.cos(i * 0.7) * 0.35).toFixed(2));
    out.push({ semester: sem, gpa, cpa, credits: 15 });
  }
  return out;
}

test('buildDonutSegments filters out zero-credit grades and preserves all 9 grade colors', () => {
  const fullDist = GRADE_ORDER.map((letter, idx) => ({
    letter,
    credits: idx % 2 === 0 ? 3 : 0,
    percent: idx % 2 === 0 ? 20 : 0,
  }));
  const segments = buildDonutSegments(fullDist);

  assert.deepEqual(
    segments.map((item) => item.letter),
    ['A+', 'B+', 'C+', 'D+', 'F'],
  );
  assert.ok(segments.every((seg) => seg.path && seg.path.startsWith('M ') && seg.color.startsWith('var(')));

  const allNine = buildDonutSegments(GRADE_ORDER.map((letter) => ({ letter, credits: 3, percent: 11 })));
  assert.equal(allNine.length, 9);
});

test('buildDonutSegments handles single non-zero grade as full circle and empty input as []', () => {
  assert.deepEqual(buildDonutSegments([]), []);
  assert.deepEqual(buildDonutSegments([{ letter: 'A', credits: 0, percent: 0 }]), []);

  const single = buildDonutSegments([
    { letter: 'A+', credits: 0, percent: 0 },
    { letter: 'B+', credits: 12, percent: 100 },
  ]);
  assert.equal(single.length, 1);
  assert.equal(single[0].isFullCircle, true);
  assert.equal(single[0].sweepDeg, 360);
  assert.equal(single[0].fraction, 1);
});

test('buildTermTrendGeometry omits CPA path and labels when cpa is null', () => {
  const geo = buildTermTrendGeometry([
    { semester: '20221', gpa: 3.4, cpa: null, credits: 14 },
    { semester: '20222', gpa: 3.6, cpa: null, credits: 15 },
  ]);

  assert.equal(geo.hasCpa, false);
  assert.equal(geo.cpaPath, '');
  assert.ok(geo.gpaPath.startsWith('M '));
  assert.equal(geo.points[0].showGpaLabel, false);
  assert.equal(geo.points[1].showGpaLabel, true);
  for (const pt of geo.points) {
    assert.equal(pt.cpa, null);
    assert.equal(pt.cpaY, null);
    assert.equal(pt.cpaLabelY, null);
    assert.equal(pt.showCpaLabel, false);
  }
});

test('buildTermTrendGeometry labels only the last term, avoids collisions at 1/8/11 terms on 360px', () => {
  const boundaryCases = [
    [{ semester: '20221', gpa: 4.0, cpa: 4.0, credits: 14 }],
    [
      ...makeTerms(7),
      { semester: '20242', gpa: 0.0, cpa: 0.01, credits: 15 },
    ],
    [
      ...makeTerms(10),
      { semester: '20261', gpa: 3.45, cpa: 3.45, credits: 15 },
    ],
  ];

  for (const terms of boundaryCases) {
    const geo = buildTermTrendGeometry(terms, { width: 296 });
    const lastIdx = geo.points.length - 1;

    geo.points.forEach((pt, idx) => {
      if (idx < lastIdx) {
        assert.equal(pt.showGpaLabel, false);
        assert.equal(pt.showCpaLabel, false);
      } else {
        assert.equal(pt.showGpaLabel, true);
        assert.equal(pt.showCpaLabel, true);
        const gpaBox = { left: pt.x - 14, right: pt.x + 14, top: pt.gpaLabelY - 11, bottom: pt.gpaLabelY + 2 };
        const cpaBox = { left: pt.x - 14, right: pt.x + 14, top: pt.cpaLabelY - 11, bottom: pt.cpaLabelY + 2 };
        assert.equal(boxesOverlap(gpaBox, cpaBox), false, `Last labels overlap for ${terms.length} terms`);
        assert.ok(gpaBox.left >= geo.padLeft && cpaBox.left >= geo.padLeft);
        assert.ok(gpaBox.bottom <= geo.plotBottom - 1 && cpaBox.bottom <= geo.plotBottom - 1);
      }
    });

    const visibleX = geo.points.filter((pt) => pt.showXLabel);
    assert.ok(visibleX.length >= 1);
    assert.equal(visibleX[visibleX.length - 1].semester, geo.points[lastIdx].semester);
    if (visibleX.length > 1) {
      const minDx = Math.min(...visibleX.slice(1).map((pt, idx) => pt.x - visibleX[idx].x));
      assert.ok(minDx >= 44, `X labels too close (${minDx}) for ${terms.length} terms`);
    }
  }
});

test('formatCredits formats whole numbers cleanly and preserves decimals', () => {
  assert.equal(formatCredits(12.0), '12');
  assert.equal(formatCredits(12.5), '12.5');
});
