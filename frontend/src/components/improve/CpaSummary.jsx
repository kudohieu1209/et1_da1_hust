import { useEffect, useRef, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { nextRank, rankFor } from './planner';

function getScrollParent(element) {
  let node = element?.parentElement;
  while (node) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
}

export default function CpaSummary({ baseCpa, simulation, ladder, rankLabel, onReset, t }) {
  const sentinelRef = useRef(null);
  const summaryRef = useRef(null);
  const [isStuck, setIsStuck] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return undefined;

    const scrollParent = getScrollParent(sentinel);
    const stickyOffset = summaryRef.current
      ? (parseFloat(window.getComputedStyle(summaryRef.current).top) || 0)
      : 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsStuck(false);
          return;
        }
        const rootTop = entry.rootBounds ? entry.rootBounds.top : stickyOffset;
        const scrolledPastTop = entry.boundingClientRect.top < rootTop + 2;
        const hasScrollRoom = !scrollParent
          || scrollParent.scrollHeight - scrollParent.clientHeight > 180;
        if (scrolledPastTop && hasScrollRoom) {
          setIsStuck(true);
        }
      },
      {
        root: scrollParent,
        rootMargin: `-${Math.round(stickyOffset)}px 0px 0px 0px`,
        threshold: 0,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  const current = rankFor(baseCpa, ladder);
  const simulated = rankFor(simulation.cpa, ladder);
  const next = nextRank(simulation.cpa, ladder);

  const deltaText = simulation.delta >= 0
    ? `+${simulation.delta.toFixed(2)}`
    : simulation.delta.toFixed(2);

  const scores = [
    { label: t('CPA hiện tại', 'Current CPA'), value: baseCpa, rank: current, id: 'current-cpa', variant: 'current' },
    { label: t('CPA mô phỏng', 'Simulated CPA'), value: simulation.cpa, rank: simulated, id: 'simulated-cpa', variant: 'simulated' },
  ];

  return (
    <>
      <div ref={sentinelRef} className="improve-summary-sentinel" aria-hidden="true" />
      <section
        ref={summaryRef}
        className={`improve-summary${isStuck ? ' is-stuck' : ''}`}
        aria-label={t('Tổng quan CPA', 'CPA overview')}
      >
        <div className="improve-summary-scores" aria-live="polite" aria-atomic="true">
          {scores.flatMap(({ label, value, rank, id, variant }, index) => {
            const card = (
              <div key={id} className={`improve-score improve-score--${variant}`}>
                <span className="improve-score-label">{label}</span>
                <div className="improve-score-value">
                  <strong data-testid={id}>{value.toFixed(2)}</strong>
                  {index === 1 && (
                    <span className={simulation.delta >= 0 ? 'improve-gain' : 'improve-loss'}>
                      {deltaText}
                    </span>
                  )}
                </div>
                {rank && (
                  <span className="improve-rank" style={{ '--improve-rank-color': rank.color }}>
                    {rankLabel(rank)}
                  </span>
                )}
              </div>
            );
            return index === 1
              ? [<ArrowRight key="arrow" className="improve-score-arrow" size={18} aria-hidden="true" />, card]
              : [card];
          })}
        </div>

        <div className="improve-summary-details">
          {next && (
            <div className="improve-progress">
              <span id="improve-progress-label">
                {t(
                  `Còn thiếu ${(next.min_cpa - simulation.cpa).toFixed(2)} để lên ${rankLabel(next)}`,
                  `${(next.min_cpa - simulation.cpa).toFixed(2)} to reach ${rankLabel(next)}`,
                )}
              </span>
              <progress
                aria-labelledby="improve-progress-label"
                value={simulation.cpa - simulated.min_cpa}
                max={next.min_cpa - simulated.min_cpa}
              />
            </div>
          )}
          <div className="improve-selection">
            <span data-testid="improve-selection">{t(
              `Đã chọn ${simulation.count} môn · ${simulation.credits} tín chỉ`,
              `${simulation.count} selected · ${simulation.credits} credits`,
            )}</span>
            <button type="button" className="improve-button improve-reset" onClick={onReset} disabled={!simulation.count}>
              <RotateCcw size={14} aria-hidden="true" />
              {t('Bỏ chọn tất cả', 'Clear selection')}
            </button>
          </div>
          {simulation.count > 0 && (
            <span className="improve-score-breakdown">
              {t(
                `Gồm ${simulation.retakeCredits || 0} TC học lại · ${simulation.newCredits || 0} TC môn mới`,
                `${simulation.retakeCredits || 0} retake cr · ${simulation.newCredits || 0} upcoming cr`,
              )}
            </span>
          )}
          {simulation.newCredits > 0 && (
            <p className="improve-upcoming-note">
              {t(
                'CPA mô phỏng là dự báo sau khi hoàn thành các môn học mới và học lại đã chọn.',
                'Simulated CPA projects your score after completing all selected retakes and upcoming courses.',
              )}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
