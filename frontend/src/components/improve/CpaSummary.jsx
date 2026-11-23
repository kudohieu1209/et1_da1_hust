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
    const summary = summaryRef.current;
    if (!sentinel || !summary) return undefined;

    const scrollParent = getScrollParent(sentinel);
    const scrollTarget = scrollParent || window;
    let rafId = 0;

    const update = () => {
      rafId = 0;
      const sentinelTop = sentinel.getBoundingClientRect().top;
      const parentTop = scrollParent ? scrollParent.getBoundingClientRect().top : 0;
      const padTop = scrollParent
        ? (parseFloat(window.getComputedStyle(scrollParent).paddingTop) || 0)
        : 0;
      const stickyTop = parseFloat(window.getComputedStyle(summary).top) || 0;
      const threshold = parentTop + padTop + stickyTop;

      setIsStuck(prev => {
        const minRoom = prev ? 96 : 260;
        const hasScrollRoom = !scrollParent
          || scrollParent.scrollHeight - scrollParent.clientHeight > minRoom;
        if (sentinelTop < threshold - 2) return hasScrollRoom ? true : prev;
        if (sentinelTop > threshold + 16) return false;
        return prev;
      });
    };

    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };

    update();
    scrollTarget.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    let ro;
    if (scrollParent && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(scrollParent);
    }
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scrollTarget.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      ro?.disconnect();
    };
  }, []);

  const current = rankFor(baseCpa, ladder);
  const simulated = rankFor(simulation.cpa, ladder);
  const next = nextRank(simulation.cpa, ladder);

  const deltaClass = simulation.delta > 0
    ? 'improve-gain'
    : simulation.delta < 0
      ? 'improve-loss'
      : 'improve-neutral';
  const deltaText = simulation.delta > 0
    ? `+${simulation.delta.toFixed(2)}`
    : simulation.delta < 0
      ? simulation.delta.toFixed(2)
      : '0.00';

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
                  {index === 1 && simulation.count > 0 && (
                    <span className={deltaClass}>{deltaText}</span>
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
              <span className="improve-progress-compact" aria-hidden="true">
                {t(
                  `Thiếu ${(next.min_cpa - simulation.cpa).toFixed(2)} → ${rankLabel(next)}`,
                  `+${(next.min_cpa - simulation.cpa).toFixed(2)} → ${rankLabel(next)}`,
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
            {simulation.count > 0 && (
              <button
                type="button"
                className="improve-button improve-reset"
                onClick={onReset}
                aria-label={t('Bỏ chọn tất cả', 'Clear selection')}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span className="improve-reset-full">{t('Bỏ chọn tất cả', 'Clear selection')}</span>
                <span className="improve-reset-short" aria-hidden="true">{t('Đặt lại', 'Reset')}</span>
              </button>
            )}
          </div>
          {simulation.count > 0 && (
            <span className="improve-score-breakdown">
              {t(
                `Gồm ${simulation.retakeCredits || 0} TC học lại · ${simulation.newCredits || 0} TC môn mới`,
                `${simulation.retakeCredits || 0} retake cr · ${simulation.newCredits || 0} upcoming cr`,
              )}
            </span>
          )}
        </div>
      </section>
    </>
  );
}
