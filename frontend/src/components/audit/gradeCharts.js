export const GRADE_ORDER = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'D+', 'D', 'F'];

export const GRADE_COLOR_VARS = {
  'A+': 'var(--grade-a-plus)',
  A: 'var(--grade-a)',
  'B+': 'var(--grade-b-plus)',
  B: 'var(--grade-b)',
  'C+': 'var(--grade-c-plus)',
  C: 'var(--grade-c)',
  'D+': 'var(--grade-d-plus)',
  D: 'var(--grade-d)',
  F: 'var(--grade-f)',
};

export function formatCredits(value) {
  const num = Number(value) || 0;
  return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(1)));
}

export function formatScore(value) {
  return (Number(value) || 0).toFixed(2);
}

function polarToCartesian(cx, cy, radius, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

export function describeDonutArc(cx, cy, radius, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, radius, startDeg);
  const end = polarToCartesian(cx, cy, radius, endDeg);
  const sweep = endDeg - startDeg;
  const largeArcFlag = sweep > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Tính các cung SVG cho biểu đồ donut phân bố điểm.
 * Tự động ẩn các mức điểm có credits <= 0.
 */
export function buildDonutSegments(distribution = [], options = {}) {
  const {
    cx = 84,
    cy = 84,
    radius = 60,
    startAngleDeg = -90,
    gapDeg = 2.2,
  } = options;

  const positive = (distribution || []).filter((item) => Number(item?.credits) > 0);
  const totalCredits = positive.reduce((sum, item) => sum + Number(item.credits), 0);
  if (positive.length === 0 || totalCredits <= 0) {
    return [];
  }

  let cursor = startAngleDeg;
  return positive.map((item) => {
    const credits = Number(item.credits);
    const fraction = credits / totalCredits;
    const sweepDeg = fraction * 360;
    const isFullCircle = positive.length === 1;
    const startDeg = cursor;
    const endDeg = cursor + sweepDeg;
    const midDeg = cursor + sweepDeg / 2;
    cursor = endDeg;

    if (isFullCircle) {
      return {
        letter: item.letter,
        credits,
        percent: Number(item.percent) || 100,
        fraction: 1,
        startDeg,
        endDeg: startDeg + 360,
        drawStartDeg: startDeg,
        drawEndDeg: startDeg + 360,
        sweepDeg: 360,
        midDeg: startDeg + 180,
        isFullCircle: true,
        path: null,
        color: GRADE_COLOR_VARS[item.letter] || 'var(--text-muted)',
      };
    }

    const effectiveGap = Math.min(gapDeg, sweepDeg * 0.35);
    const drawStartDeg = startDeg + effectiveGap / 2;
    const drawEndDeg = endDeg - effectiveGap / 2;

    return {
      letter: item.letter,
      credits,
      percent: Number(item.percent) || 0,
      fraction,
      startDeg,
      endDeg,
      drawStartDeg,
      drawEndDeg,
      sweepDeg,
      midDeg,
      isFullCircle: false,
      path: describeDonutArc(cx, cy, radius, drawStartDeg, drawEndDeg),
      color: GRADE_COLOR_VARS[item.letter] || 'var(--text-muted)',
    };
  });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function resolveEndLabels(gpaY, cpaY, plotBottom) {
  const minY = 13;
  const maxY = plotBottom - 5;
  const minGap = 15;

  if (cpaY == null) {
    const y = gpaY - 10 >= minY ? gpaY - 10 : Math.min(maxY, gpaY + 16);
    return { gpaLabelY: Math.round(y), cpaLabelY: null };
  }

  const cpaIsTop = cpaY <= gpaY;
  const upperDot = cpaIsTop ? cpaY : gpaY;
  const lowerDot = cpaIsTop ? gpaY : cpaY;

  let upperY = Math.max(minY, upperDot - 10);
  let lowerY = lowerDot + 16;

  if (lowerY > maxY) {
    lowerY = Math.min(maxY, lowerDot - 10);
    upperY = Math.min(upperY, lowerY - minGap);
    if (upperY < minY) {
      upperY = minY;
      lowerY = Math.min(maxY, upperY + minGap);
    }
  } else if (lowerY - upperY < minGap) {
    lowerY = Math.min(maxY, upperY + minGap);
    upperY = Math.max(minY, lowerY - minGap);
  }

  return cpaIsTop
    ? { cpaLabelY: Math.round(upperY), gpaLabelY: Math.round(lowerY) }
    : { gpaLabelY: Math.round(upperY), cpaLabelY: Math.round(lowerY) };
}

function computeVisibleXTicks(n, xSpan) {
  if (n <= 1) {
    return new Set([0]);
  }
  const step = xSpan / (n - 1);
  if (step >= 44) {
    return new Set(Array.from({ length: n }, (_, i) => i));
  }
  const stride = Math.max(2, Math.ceil(44 / step));
  const visible = new Set([0, n - 1]);
  for (let i = stride; i < n - 1; i += stride) {
    if ((n - 1 - i) * step >= 44) {
      visible.add(i);
    }
  }
  return visible;
}

/**
 * Tính tọa độ SVG cho biểu đồ đường GPA & CPA theo học kỳ (thang 0..4).
 * Chỉ gắn nhãn số tại điểm cuối; ẩn CPA khi cpa=null; lược nhãn trục X khi chật.
 */
export function buildTermTrendGeometry(terms = [], options = {}) {
  const {
    width = 480,
    height = 224,
    padLeft = 26,
    padRight = 22,
    padTop = 26,
    padBottom = 34,
    plotPadX = 20,
  } = options;

  const sortedTerms = [...(terms || [])].sort((a, b) =>
    String(a?.semester || '').localeCompare(String(b?.semester || '')),
  );
  const n = sortedTerms.length;
  const xStart = padLeft + plotPadX;
  const xEnd = Math.max(xStart + 20, width - padRight);
  const xSpan = xEnd - xStart;
  const plotHeight = Math.max(40, height - padTop - padBottom);
  const plotBottom = padTop + plotHeight;

  const yForValue = (value) => {
    const clamped = clamp(Number(value) || 0, 0, 4);
    return padTop + ((4 - clamped) / 4) * plotHeight;
  };

  const yTicks = [0, 1, 2, 3, 4].map((value) => ({
    value,
    y: Number(yForValue(value).toFixed(2)),
  }));

  const hasCpa = sortedTerms.some((term) => term?.cpa != null && Number.isFinite(Number(term.cpa)));

  if (n === 0) {
    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotBottom,
      xTickY: plotBottom + 18,
      hasCpa: false,
      yTicks,
      points: [],
      gpaPath: '',
      cpaPath: '',
    };
  }

  const visibleX = computeVisibleXTicks(n, xSpan);
  const points = sortedTerms.map((term, index) => {
    const x = n === 1 ? xStart + xSpan / 2 : xStart + (index / (n - 1)) * xSpan;
    const gpa = clamp(Number(term.gpa) || 0, 0, 4);
    const hasPointCpa = hasCpa && term?.cpa != null && Number.isFinite(Number(term.cpa));
    const cpa = hasPointCpa ? clamp(Number(term.cpa), 0, 4) : null;
    const gpaY = Number(yForValue(gpa).toFixed(2));
    const cpaY = hasPointCpa ? Number(yForValue(cpa).toFixed(2)) : null;

    const isLast = index === n - 1;
    let gpaLabelY = null;
    let cpaLabelY = null;
    if (isLast) {
      const resolved = resolveEndLabels(gpaY, cpaY, plotBottom);
      gpaLabelY = resolved.gpaLabelY;
      cpaLabelY = resolved.cpaLabelY;
    }

    return {
      semester: String(term.semester),
      credits: Number(term.credits) || 0,
      gpa,
      cpa,
      x: Number(x.toFixed(2)),
      gpaY,
      cpaY,
      gpaLabelY,
      cpaLabelY,
      showGpaLabel: isLast,
      showCpaLabel: isLast && cpaY != null,
      showXLabel: visibleX.has(index),
    };
  });

  const buildPolylinePath = (key) => {
    const valid = points.filter((pt) => pt[key] != null);
    if (valid.length < 2) return '';
    return valid.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt[key]}`).join(' ');
  };

  return {
    width,
    height,
    padLeft,
    padRight,
    padTop,
    padBottom,
    plotBottom,
    xTickY: plotBottom + 18,
    hasCpa,
    yTicks,
    points,
    gpaPath: buildPolylinePath('gpaY'),
    cpaPath: hasCpa ? buildPolylinePath('cpaY') : '',
  };
}
