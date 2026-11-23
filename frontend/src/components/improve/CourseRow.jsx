import GradeSlider from './GradeSlider';
import { TARGET_GRADES, courseGain } from './planner';

export default function CourseRow({ course, target, onTargetChange, base, t }) {
  const gain = target ? courseGain(course, target, base) : 0;
  const maxGain = course.projections?.A ? courseGain(course, 'A', base) : (course.max_delta_cpa || 0);
  const availableGrades = TARGET_GRADES.filter(grade => course.projections[grade]);
  const onlyGrade = availableGrades.length === 1 ? availableGrades[0] : null;

  return (
    <li className={`improve-course improve-course--${course.category}${target ? ' is-selected' : ''}`}>
      <div className="improve-course-info">
        <span className="improve-grade" aria-label={t(
          `Điểm hiện tại ${course.current_letter_grade}`,
          `Current grade ${course.current_letter_grade}`,
        )}>{course.current_letter_grade}</span>
        <div>
          <div className="improve-course-name">
            <strong>{course.code}</strong> · {course.name}
          </div>
          <div className="improve-course-meta">
            <span>{course.credits} {t('tín chỉ', 'credits')}</span>
            {course.in_current_term && (
              <span className="improve-tag improve-tag--term">
                {t('Đang học lại kỳ này', 'Retaking this term')}
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="improve-course-targets">
        {onlyGrade ? (
          <button
            type="button"
            className="improve-button improve-single-target"
            aria-pressed={target === onlyGrade}
            aria-label={t(`Điểm mục tiêu cho ${course.code}`, `Target grade for ${course.code}`)}
            onClick={() => onTargetChange(course.code, target === onlyGrade ? null : onlyGrade)}
          >
            {target === onlyGrade
              ? t(`Đã chọn ${onlyGrade}`, `Selected ${onlyGrade}`)
              : t(`Thử lên ${onlyGrade}`, `Simulate ${onlyGrade}`)}
          </button>
        ) : (
          <GradeSlider
            grades={availableGrades}
            value={target}
            onChange={grade => onTargetChange(course.code, grade)}
            label={t(`Điểm mục tiêu cho ${course.code}`, `Target grade for ${course.code}`)}
            t={t}
          />
        )}
      </div>
      <div className="improve-course-impact">
        <span className={target ? 'improve-gain' : 'improve-course-max'}>
          {target
            ? t(`+${gain.toFixed(3)} CPA`, `+${gain.toFixed(3)} CPA`)
            : t(`tối đa +${maxGain.toFixed(3)}`, `up to +${maxGain.toFixed(3)}`)}
        </span>
      </div>
    </li>
  );
}
