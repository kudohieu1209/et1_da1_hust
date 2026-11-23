import './goal-slider.css';

const MAX_CPA = 4;

/** Mức thấp nhất kéo được: CPA hiện tại làm tròn lên 0.01 (mục tiêu không thể thấp hơn). */
function sliderMin(baseCpa) {
  return Math.min(MAX_CPA, Math.ceil((Number(baseCpa) || 0) * 100 - 1e-9) / 100);
}

function percent(value, min) {
  return MAX_CPA > min ? ((value - min) / (MAX_CPA - min)) * 100 : 0;
}

/**
 * Thanh kéo CPA mục tiêu, bước 0.01 từ CPA hiện tại tới 4.00. Các mốc xếp loại là
 * vạch bấm được; `value` rỗng nghĩa là chưa đặt mục tiêu.
 */
export default function CpaGoalSlider({ baseCpa, value, milestones, rankOf, onChange, t }) {
  const min = sliderMin(baseCpa);
  if (min >= MAX_CPA) {
    return (
      <div className="goal-slider is-maxed">
        <p className="goal-slider-maxed">
          {t('CPA hiện tại đã đạt mức tối đa 4.00.', 'Your CPA is already at the maximum 4.00.')}
        </p>
      </div>
    );
  }

  const isSet = value !== '' && value != null;
  const current = isSet ? Math.min(MAX_CPA, Math.max(min, Number(value))) : min;
  const fill = isSet ? percent(current, min) : 0;
  const marks = milestones.filter(mark => mark.value > min && mark.value <= MAX_CPA);
  const rankInfo = isSet ? rankOf?.(current) : null;
  const rankText = typeof rankInfo === 'string' ? rankInfo : (rankInfo?.label ?? '');
  const rankColor = typeof rankInfo === 'object' ? rankInfo?.color : undefined;

  return (
    <div className={`goal-slider${isSet ? ' is-set' : ''}`} style={{ '--goal-fill': `${fill}%` }}>
      <div className="goal-slider-readout" aria-live="polite">
        {isSet ? (
          <>
            <span className="goal-slider-value">{current.toFixed(2)}</span>
            {rankText && (
              <span
                className="goal-slider-rank"
                style={rankColor ? { '--improve-rank-color': rankColor } : undefined}
              >
                {rankText}
              </span>
            )}
            <button type="button" className="goal-slider-clear" onClick={() => onChange('')}>
              {t('Bỏ', 'Clear')}
            </button>
          </>
        ) : (
          <span className="goal-slider-hint">{t('Kéo để chọn CPA muốn đạt', 'Drag to pick your target CPA')}</span>
        )}
      </div>
      <input
        id="improve-target-cpa"
        type="range"
        className="goal-slider-input"
        min={min}
        max={MAX_CPA}
        step="0.01"
        value={current}
        aria-label={t('CPA mục tiêu', 'Target CPA')}
        aria-valuetext={isSet ? `${current.toFixed(2)}${rankText ? ` · ${rankText}` : ''}` : t('Chưa đặt', 'Not set')}
        onChange={event => onChange(Number(event.target.value).toFixed(2))}
      />
      <div className="goal-slider-axis" aria-hidden="true">
        <div className="goal-slider-ticks">
          {marks.map(mark => (
            <span
              key={mark.value}
              className={`goal-slider-tick${isSet && current >= mark.value - 1e-9 ? ' is-reached' : ''}`}
              style={{ '--mark-at': `${percent(mark.value, min)}%` }}
            />
          ))}
        </div>
        <div className="goal-slider-bounds">
          <span>{min.toFixed(2)}</span>
          <span>4.00</span>
        </div>
      </div>
      {marks.length > 0 && (
        <div className="goal-slider-presets" role="group" aria-label={t('Mốc xếp loại', 'Classification milestones')}>
          {marks.map(mark => {
            const active = isSet && Math.abs(current - mark.value) < 1e-9;
            const reached = isSet && current >= mark.value - 1e-9;
            return (
              <button
                key={mark.value}
                type="button"
                className={`goal-slider-mark${active ? ' is-active' : ''}${reached ? ' is-reached' : ''}`}
                style={mark.color ? { '--mark-color': mark.color } : undefined}
                aria-label={`${mark.value.toFixed(2)} · ${mark.label}`}
                aria-pressed={active}
                onClick={() => onChange(mark.value.toFixed(2))}
              >
                <span className="goal-slider-mark-value">{mark.value.toFixed(2)}</span>
                <span className="goal-slider-mark-label">{mark.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
