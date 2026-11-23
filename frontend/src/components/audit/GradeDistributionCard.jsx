import React, { useId } from 'react';
import { buildDonutSegments, formatCredits, formatScore } from './gradeCharts';
import './grade-charts.css';

export default function GradeDistributionCard({
  distribution = [],
  totalCredits = 0,
  cpa = null,
  earnedCredits = 0,
  requiredCredits = 0,
  children,
  language = 'vi',
}) {
  const headingId = useId();
  const t = (vi, en) => (language === 'en' ? en : vi);

  const segments = buildDonutSegments(distribution, { cx: 84, cy: 84, radius: 60 });
  const totalLabel = formatCredits(totalCredits);
  const cpaLabel = cpa == null ? '—' : formatScore(cpa);
  const progressLabel = `${formatCredits(earnedCredits)}/${formatCredits(requiredCredits)} ${t('TC', 'cr')}`;
  const remaining = Math.max(0, requiredCredits - earnedCredits);
  const summaryParts = segments.map((seg) => `${seg.letter} ${seg.percent}%`).join(', ');
  const ariaLabel = segments.length === 0
    ? t(`CPA ${cpaLabel}, đã đạt ${progressLabel} của CTĐT.`, `CPA ${cpaLabel}, earned ${progressLabel} of the programme.`)
    : t(
      `CPA ${cpaLabel}, đã đạt ${progressLabel} của CTĐT. Phân bố điểm trên ${totalLabel} tín chỉ tính CPA: ${summaryParts}.`,
      `CPA ${cpaLabel}, earned ${progressLabel} of the programme. Grades across ${totalLabel} CPA credits: ${summaryParts}.`,
    );

  return (
    <section className="audit-panel grade-chart-panel" aria-labelledby={headingId}>
      <div className="audit-panel__head">
        <h3 id={headingId} className="audit-panel__title">
          {t('Tổng quan', 'Overview')}
        </h3>
        <span className={`audit-summary__remain${remaining === 0 ? ' is-done' : ''}`}>
          {remaining > 0
            ? t(`Còn thiếu ${formatCredits(remaining)} TC`, `${formatCredits(remaining)} cr remaining`)
            : t('Đủ tín chỉ', 'Credits met')}
        </span>
      </div>

      <div className={`grade-donut-layout${segments.length ? '' : ' grade-donut-layout--empty'}`}>
        <div className="grade-donut-wrap">
          <svg
            viewBox="0 0 168 168"
            className="grade-donut-svg"
            role="img"
            aria-label={ariaLabel}
          >
            <circle
              cx="84"
              cy="84"
              r="60"
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="11"
            />
            {segments.map((seg) =>
              seg.isFullCircle ? (
                <circle
                  key={seg.letter}
                  cx="84"
                  cy="84"
                  r="60"
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="11"
                />
              ) : (
                <path
                  key={seg.letter}
                  d={seg.path}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="11"
                  strokeLinecap="butt"
                />
              ),
            )}
          </svg>
          <div className="grade-donut-center" aria-hidden="true">
            <span className="grade-donut-center__label">CPA</span>
            <span className="grade-donut-center__value">{cpaLabel}</span>
            <span className="grade-donut-center__credits">{progressLabel}</span>
          </div>
        </div>

        {segments.length > 0 && (
          <ul className="grade-legend" aria-label={t('Chú thích mức điểm', 'Grade breakdown')}>
            {segments.map((seg) => (
              <li key={seg.letter} className="grade-legend__item">
                <span
                  className="grade-legend__swatch"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="grade-legend__letter">{seg.letter}</span>
                <span className="grade-legend__pct">{seg.percent}%</span>
                <span className="grade-legend__credits">
                  {formatCredits(seg.credits)} {t('TC', 'cr')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {segments.length > 0 && (
        <p className="grade-donut-caption">
          {t(`Vòng màu: phân bố điểm trên ${totalLabel} TC tính CPA`, `Ring: grades across ${totalLabel} CPA credits`)}
        </p>
      )}
      {children}
    </section>
  );
}
