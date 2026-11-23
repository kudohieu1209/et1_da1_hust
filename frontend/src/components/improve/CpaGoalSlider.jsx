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
  const isSet = value !== '' && value != null;
  const current = isSet ? Math.min(MAX_CPA, Math.max(min, Number(value))) : min;
  const fill = isSet ? percent(current, min) : 0;
  const marks = milestones.filter(mark => mark.value > min && mark.value <= MAX_CPA);
  const rank = isSet ? rankOf(current) : '';
  // Ẩn nhãn hai đầu khi một vạch mốc nằm quá sát, tránh chữ chồng nhau.
  const showStart = !marks.some(mark => percent(mark.value, min) < 16);
  const showEnd = !marks.some(mark => percent(mark.value, min) > 84);

  return (
    <div className={`goal-slider${isSet ? ' is-set' : ''}`} style={{ '--goal-fill': `${fill}%` }}>
      <div className="goal-slider-readout" aria-live="polite">
        {isSet ? (
          <>
            <span className="goal-slider-value">{current.toFixed(2)}</span>
            {rank && <span className="goal-slider-rank">{rank}</span>}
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
        aria-valuetext={isSet ? `${current.toFixed(2)}${rank ? ` · ${rank}` : ''}` : t('Chưa đặt', 'Not set')}
        onChange={event => onChange(Number(event.target.value).toFixed(2))}
      />
      <div className="goal-slider-marks">
        {showStart && <span className="goal-slider-edge">{min.toFixed(2)}</span>}
        {marks.map(mark => {
          const at = percent(mark.value, min);
          const edgeClass = at < 12 ? ' is-start' : at > 88 ? ' is-end' : '';
          return (
            <button
              key={mark.value}
              type="button"
              className={`goal-slider-mark${edgeClass}${isSet && current >= mark.value ? ' is-reached' : ''}`}
              style={{ '--mark-at': `${at}%` }}
              aria-label={`${mark.value.toFixed(2)} · ${mark.label}`}
              onClick={() => onChange(mark.value.toFixed(2))}
            >
              <span className="goal-slider-mark-value">{mark.value.toFixed(2)}</span>
              <span className="goal-slider-mark-label">{mark.label}</span>
            </button>
          );
        })}
        {showEnd && <span className="goal-slider-edge goal-slider-edge--end">4.00</span>}
      </div>
    </div>
  );
}
