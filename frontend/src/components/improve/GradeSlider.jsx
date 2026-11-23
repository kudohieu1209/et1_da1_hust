import './grade-slider.css';

const NONE_MARK = '—';

/**
 * Thanh kéo chọn điểm chữ. Nấc 0 là "chưa chọn", các nấc sau theo thứ tự `grades`.
 * Nhãn dưới thanh bấm được để nhảy thẳng tới nấc đó.
 */
export default function GradeSlider({ grades, value, onChange, label, t }) {
  const selectedIndex = value ? grades.indexOf(value) + 1 : 0;
  const lastIndex = grades.length;
  const fill = lastIndex > 0 ? (selectedIndex / lastIndex) * 100 : 0;
  const stops = [null, ...grades];

  function select(index) {
    onChange(index === 0 ? null : grades[index - 1]);
  }

  return (
    <div className={`grade-slider${value ? ' is-set' : ''}`} style={{ '--grade-fill': `${fill}%` }}>
      <input
        type="range"
        className="grade-slider-input"
        min="0"
        max={lastIndex}
        step="1"
        value={selectedIndex}
        aria-label={label}
        aria-valuetext={value || t('Chưa chọn', 'Not set')}
        onChange={event => select(Number(event.target.value))}
      />
      <div className="grade-slider-ticks" aria-hidden="true">
        {stops.map((grade, index) => (
          <span
            key={grade ?? 'none'}
            className={`grade-slider-tick${index === selectedIndex ? ' is-active' : ''}`}
            onClick={() => select(index === selectedIndex ? 0 : index)}
          >
            {grade ?? NONE_MARK}
          </span>
        ))}
      </div>
    </div>
  );
}
