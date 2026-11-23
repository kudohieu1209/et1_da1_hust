import React, { useEffect, useId, useRef, useState } from 'react';
import { buildTermTrendGeometry, formatCredits, formatScore } from './gradeCharts';
import './grade-charts.css';

export default function TermTrendCard({
  terms = [],
  unassignedCredits = 0,
  language = 'vi',
}) {
  const headingId = useId();
  const wrapRef = useRef(null);
  const [svgWidth, setSvgWidth] = useState(320);
  const t = (vi, en) => (language === 'en' ? en : vi);

  const hasTerms = Array.isArray(terms) && terms.length > 0;
  const unassigned = Number(unassignedCredits) || 0;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const updateWidth = () => {
      const measured = Math.round(el.getBoundingClientRect().width);
      if (measured > 0) {
        setSvgWidth((prev) => (prev === measured ? prev : measured));
      }
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasTerms]);

  const geo = buildTermTrendGeometry(terms, { width: svgWidth });
  const showCpa = geo.hasCpa && unassigned <= 0;

  const summaryParts = geo.points
    .map((pt) =>
      showCpa && pt.cpa != null
        ? `${pt.semester} GPA ${formatScore(pt.gpa)} CPA ${formatScore(pt.cpa)}`
        : `${pt.semester} GPA ${formatScore(pt.gpa)}`,
    )
    .join('; ');
  const ariaLabel = hasTerms
    ? t(
        `Biểu đồ đường ${showCpa ? 'GPA và CPA' : 'GPA'} qua ${geo.points.length} học kỳ: ${summaryParts}.`,
        `Line chart of ${showCpa ? 'GPA and CPA' : 'GPA'} across ${geo.points.length} terms: ${summaryParts}.`,
      )
    : t('Chưa có dữ liệu học kỳ.', 'No term data available.');

  return (
    <section className="audit-panel grade-chart-panel" aria-labelledby={headingId}>
      <div className="audit-panel__head">
        <h3 id={headingId} className="audit-panel__title">
          {t('Điểm qua các kỳ', 'Grade trend by term')}
        </h3>
        {hasTerms && (
          <div className="grade-trend-legend" aria-hidden="true">
            <span className="grade-trend-legend__item grade-trend-legend__item--gpa">
              <span className="grade-trend-legend__line grade-trend-legend__line--gpa" />
              GPA
            </span>
            {showCpa && (
              <span className="grade-trend-legend__item grade-trend-legend__item--cpa">
                <span className="grade-trend-legend__line grade-trend-legend__line--cpa" />
                CPA
              </span>
            )}
          </div>
        )}
      </div>

      {!hasTerms ? (
        <p className="grade-trend-empty">
          {t(
            'Bảng điểm hiện chưa có mã học kỳ cho từng môn. Đồng bộ hoặc dán HTML từ CTT để xem xu hướng GPA và CPA theo kỳ.',
            'Your transcript does not include semester codes yet. Sync or paste HTML from CTT to view GPA and CPA trends by term.',
          )}
        </p>
      ) : (
        <>
          {unassigned > 0 && (
            <p className="grade-trend-note">
              {t(
                `Còn ${formatCredits(unassigned)} TC chưa rõ học kỳ nên chưa tính được CPA theo kỳ.`,
                `${formatCredits(unassigned)} credits have no assigned term, so cumulative CPA by term is unavailable.`,
              )}
            </p>
          )}
          <div className="grade-trend-wrap" ref={wrapRef}>
            <svg
              viewBox={`0 0 ${geo.width} ${geo.height}`}
              className="grade-trend-svg"
              role="img"
              aria-label={ariaLabel}
            >
              {geo.yTicks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={geo.padLeft}
                    x2={geo.width - geo.padRight}
                    y1={tick.y}
                    y2={tick.y}
                    className="grade-trend-grid"
                  />
                  <text
                    x={geo.padLeft - 6}
                    y={tick.y + 4}
                    textAnchor="end"
                    className="grade-trend-axis-label"
                  >
                    {tick.value}
                  </text>
                </g>
              ))}

              {geo.gpaPath && (
                <path d={geo.gpaPath} className="grade-trend-path grade-trend-path--gpa" />
              )}
              {showCpa && geo.cpaPath && (
                <path d={geo.cpaPath} className="grade-trend-path grade-trend-path--cpa" />
              )}

              {geo.points.map((pt) => (
                <g key={pt.semester}>
                  {pt.showXLabel && (
                    <text
                      x={pt.x}
                      y={geo.xTickY}
                      textAnchor="middle"
                      className="grade-trend-axis-label"
                    >
                      {pt.semester}
                    </text>
                  )}

                  <circle cx={pt.x} cy={pt.gpaY} r="3.8" className="grade-trend-dot--gpa" />
                  {showCpa && pt.cpaY != null && (
                    <circle cx={pt.x} cy={pt.cpaY} r="4.2" className="grade-trend-dot--cpa" />
                  )}

                  {pt.showGpaLabel && pt.gpaLabelY != null && (
                    <text
                      x={pt.x}
                      y={pt.gpaLabelY}
                      textAnchor="middle"
                      className="grade-trend-val grade-trend-val--gpa"
                    >
                      {formatScore(pt.gpa)}
                    </text>
                  )}
                  {showCpa && pt.showCpaLabel && pt.cpaLabelY != null && pt.cpa != null && (
                    <text
                      x={pt.x}
                      y={pt.cpaLabelY}
                      textAnchor="middle"
                      className="grade-trend-val grade-trend-val--cpa"
                    >
                      {formatScore(pt.cpa)}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          </div>

          <details className="audit-evidence-details grade-terms-details">
            <summary>{t('Xem từng kỳ', 'View by term')}</summary>
            <div className="grade-terms-table-wrap">
              <table className="grade-terms-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Học kỳ', 'Term')}</th>
                    <th scope="col">{t('TC', 'Cr')}</th>
                    <th scope="col">GPA</th>
                    {showCpa && <th scope="col">CPA</th>}
                  </tr>
                </thead>
                <tbody>
                  {geo.points.map((pt) => (
                    <tr key={pt.semester}>
                      <td>{pt.semester}</td>
                      <td>{formatCredits(pt.credits)}</td>
                      <td>{formatScore(pt.gpa)}</td>
                      {showCpa && <td>{pt.cpa != null ? formatScore(pt.cpa) : '—'}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
