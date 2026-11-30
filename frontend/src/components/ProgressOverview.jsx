import React from 'react';
import { gradeDistribution } from '../gradeDistribution';
import { formatCredits } from '../formatCredits';
import './ProgressOverview.css';

/**
 * Thẻ "Tổng quan" ở tab Tiến độ: CPA, tín chỉ, phân bố tín chỉ theo điểm chữ,
 * xếp loại và mức cảnh báo.
 */
export default function ProgressOverview({
  cpa,
  creditsEarned,
  creditsRequired,
  rank,
  warningText,
  transcript,
  language = 'vi',
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const buckets = gradeDistribution(transcript);
  const maxCredits = Math.max(1, ...buckets.map((bucket) => bucket.credits));
  const hasGrades = buckets.some((bucket) => bucket.credits > 0);
  const chartLabel = buckets
    .map((bucket) => `${bucket.label}: ${formatCredits(bucket.credits)} TC (${bucket.percent}%)`)
    .join(', ');
  // Bốn chỉ số trên một hàng, cùng một kiểu nhãn và cỡ số.
  const kpis = [
    { id: 'cpa', label: 'CPA', value: cpa.toFixed(2) },
    { id: 'credits', label: t('Tín chỉ', 'Credits'), value: `${formatCredits(creditsEarned)}/${formatCredits(creditsRequired)}` },
    { id: 'rank', label: t('Xếp loại', 'Classification'), value: rank },
    { id: 'warning', label: t('Cảnh báo', 'Warning'), value: warningText },
  ];

  return (
    <section className="audit-card progress-overview" aria-label={t('Tổng quan', 'Overview')}>
      <dl className="progress-overview__kpis">
        {kpis.map((kpi) => (
          <div key={kpi.id} className="progress-overview__kpi">
            <dt>{kpi.label}</dt>
            <dd title={kpi.value}>{kpi.value}</dd>
          </div>
        ))}
      </dl>

      {hasGrades && (
        <div
          className="progress-overview__chart"
          role="img"
          aria-label={t(`Tín chỉ theo điểm chữ: ${chartLabel}`, `Credits by letter grade: ${chartLabel}`)}
        >
          {buckets.map((bucket) => (
            <div key={bucket.id} className="progress-overview__column" aria-hidden="true">
              <span className="progress-overview__track">
                <span className="progress-overview__value">{formatCredits(bucket.credits)} TC</span>
                <span
                  className={`progress-overview__bar progress-overview__bar--${bucket.tone}`}
                  // Leave room above the tallest bar for its label.
                  style={{ height: `calc((100% - 22px) * ${bucket.credits / maxCredits})` }}
                />
              </span>
              <span className={`progress-overview__grade${bucket.tone === 'fail' ? ' is-fail' : ''}`}>{bucket.label}</span>
              <span className="progress-overview__percent">{bucket.percent}%</span>
            </div>
          ))}
        </div>
      )}

    </section>
  );
}
