import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { NEW_COURSE_GRADES, upcomingCourseGain } from './planner';

function UpcomingGroupHeader({ title, count, codes, onBatchGrade, onClearBatch, hideTitle = false, t }) {
  const [selectedGrade, setSelectedGrade] = useState('B');
  const showBatch = codes.length > 1;
  if (hideTitle && !showBatch) return null;

  return (
    <div className="improve-group-header">
      {!hideTitle && (
        <h3 className="improve-group-title">
          {title} <span className="improve-count">{count}</span>
        </h3>
      )}
      {showBatch && (
        <div className="improve-group-actions" role="group" aria-label={t(`Thao tác nhóm ${title}`, `Batch actions for ${title}`)}>
          <div className="improve-batch-select-wrap">
            <span className="improve-batch-label">{t('Đặt nhóm:', 'Set all:')}</span>
            <select
              className="improve-select"
              aria-label={t(`Chọn điểm cho cả nhóm ${title}`, `Select grade for ${title}`)}
              value={selectedGrade}
              onChange={e => setSelectedGrade(e.target.value)}
            >
              {NEW_COURSE_GRADES.map(g => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
            <button
              type="button"
              className="improve-button improve-button--sm"
              onClick={() => onBatchGrade(codes, selectedGrade)}
            >
              {t('Áp dụng', 'Apply')}
            </button>
          </div>
          <button
            type="button"
            className="improve-button improve-button--sm"
            onClick={() => onClearBatch(codes)}
          >
            {t('Bỏ chọn nhóm', 'Clear group')}
          </button>
        </div>
      )}
    </div>
  );
}

function UpcomingRow({ course, base, grade, customCredit, onGradeChange, onCreditChange, t }) {
  const creditsKnown = course.credits_known && course.credits != null && course.credits > 0;
  const parsedCustomCredit = Number(customCredit);
  const currentCredit = creditsKnown ? course.credits : (customCredit ?? '');
  const effectiveCredits = creditsKnown
    ? course.credits
    : (Number.isFinite(parsedCustomCredit) && parsedCustomCredit > 0 ? parsedCustomCredit : null);
  const effectiveCourse = { ...course, credits: effectiveCredits };

  const categoryLabel = course.source === 'current_term'
    ? t('Kỳ này', 'Current term')
    : (course.is_compulsory ? t('Bắt buộc', 'Compulsory') : t('Tự chọn', 'Elective'));

  const delta = grade && effectiveCredits ? upcomingCourseGain(effectiveCourse, grade, base) : 0;
  const maxGain = effectiveCredits ? upcomingCourseGain(effectiveCourse, 'A', base) : 0;

  let toneClass = '';
  if (grade) {
    toneClass = grade === 'D' || grade === 'D+'
      ? ' improve-course--upcoming-low is-selected'
      : ' improve-course--upcoming-selected is-selected';
  }

  let impactContent;
  if (grade && effectiveCredits) {
    impactContent = (
      <span className={delta >= 0 ? 'improve-gain' : 'improve-loss'}>
        {`${delta >= 0 ? '+' : ''}${delta.toFixed(3)} CPA`}
      </span>
    );
  } else if (!grade && effectiveCredits && maxGain > 0) {
    impactContent = (
      <span className="improve-course-max">
        {t(`tối đa +${maxGain.toFixed(3)}`, `up to +${maxGain.toFixed(3)}`)}
      </span>
    );
  } else {
    impactContent = <span className="improve-course-max">—</span>;
  }

  return (
    <li className={`improve-course improve-course--upcoming${toneClass}`}>
      <div className="improve-course-info">
        <span
          className="improve-grade"
          aria-hidden={!grade}
          aria-label={grade ? t(`Điểm dự kiến ${grade}`, `Expected grade ${grade}`) : undefined}
        >
          {grade || '—'}
        </span>
        <div>
          <div className="improve-course-name">
            <strong>{course.code}</strong> · {course.name}
          </div>
          <div className="improve-course-meta">
            {creditsKnown ? (
              <span>{course.credits} {t('tín chỉ', 'credits')} · {categoryLabel}</span>
            ) : (
              <span className="improve-custom-credit-wrap">
                <label htmlFor={`credit-${course.code}`}>
                  {t('Số TC:', 'Credits:')}
                </label>
                <input
                  id={`credit-${course.code}`}
                  type="number"
                  min="1"
                  max="10"
                  step="1"
                  className="improve-credit-input"
                  placeholder="TC"
                  value={currentCredit}
                  onChange={e => onCreditChange(course.code, e.target.value ? Number(e.target.value) : '')}
                />
                <span>· {categoryLabel}</span>
                <em className="improve-unknown-note">{t('(Chưa có trong CTĐT)', '(Not in curriculum)')}</em>
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="improve-course-targets">
        <div
          className="improve-controls"
          role="group"
          aria-label={t(`Điểm dự kiến cho ${course.code}`, `Expected grade for ${course.code}`)}
        >
          {NEW_COURSE_GRADES.map(g => (
            <button
              key={g}
              type="button"
              className="improve-button improve-grade-button"
              aria-pressed={grade === g}
              onClick={() => onGradeChange(course.code, grade === g ? null : g)}
            >
              {g}
            </button>
          ))}
        </div>
      </div>
      <div className="improve-course-impact">
        {impactContent}
      </div>
    </li>
  );
}

export default function UpcomingCourses({
  upcomingCourses = [],
  upcomingGrades = {},
  customCredits = {},
  base,
  onGradeChange,
  onCustomCreditChange,
  onBatchGrade,
  onClearBatch,
  onOpenSchoolSync,
  t,
}) {
  const [filter, setFilter] = useState('all');
  const currentTermCourses = upcomingCourses.filter(c => c.source === 'current_term');
  const curriculumCourses = upcomingCourses.filter(c => c.source === 'curriculum');
  const compulsory = curriculumCourses.filter(c => c.is_compulsory);
  const electives = curriculumCourses.filter(c => !c.is_compulsory);

  // Group compulsory by suggested_semester
  const semesterMap = new Map();
  for (const course of compulsory) {
    const sem = course.suggested_semester ?? 99;
    if (!semesterMap.has(sem)) semesterMap.set(sem, []);
    semesterMap.get(sem).push(course);
  }
  const sortedSemesters = Array.from(semesterMap.keys()).sort((a, b) => a - b);

  const filters = [
    { id: 'all', chip: t('Tất cả', 'All'), count: upcomingCourses.length },
    { id: 'current_term', chip: t('Kỳ này', 'Current term'), count: currentTermCourses.length },
    { id: 'compulsory', chip: t('Bắt buộc', 'Compulsory'), count: compulsory.length },
    { id: 'electives', chip: t('Tự chọn', 'Electives'), count: electives.length },
  ];

  const renderCourseList = courses => (
    <ul className="improve-course-list">
      {courses.map(course => (
        <UpcomingRow
          key={course.code}
          course={course}
          base={base}
          grade={upcomingGrades[course.code]}
          customCredit={customCredits[course.code]}
          onGradeChange={onGradeChange}
          onCreditChange={onCustomCreditChange}
          t={t}
        />
      ))}
    </ul>
  );

  const renderElectivesContent = (hideTitle = true) => (
    <>
      <p className="improve-note">
        {t('Chỉ chọn số môn bạn định học.', 'Only select the courses you plan to take.')}
      </p>
      <UpcomingGroupHeader
        title={t('Học phần tự chọn', 'Electives')}
        count={electives.length}
        codes={electives.map(c => c.code)}
        onBatchGrade={onBatchGrade}
        onClearBatch={onClearBatch}
        hideTitle={hideTitle}
        t={t}
      />
      {renderCourseList(electives)}
    </>
  );

  const showCurrentTerm = filter === 'all' || filter === 'current_term';
  const showCompulsory = filter === 'all' || filter === 'compulsory';
  const showElectives = filter === 'all' || filter === 'electives';

  return (
    <div className="improve-upcoming-section">
      <div
        className="improve-controls improve-filter-bar"
        role="group"
        aria-label={t('Lọc môn sắp học', 'Filter upcoming courses')}
      >
        {filters.map(item => (
          <button
            key={item.id}
            type="button"
            className="improve-button improve-filter"
            aria-pressed={filter === item.id}
            onClick={() => setFilter(item.id)}
          >
            {item.chip} <span className="improve-count">{item.count}</span>
          </button>
        ))}
      </div>

      {/* 1. Nhóm Kỳ này theo TKB */}
      {showCurrentTerm && (
        <section className="improve-upcoming-group" aria-labelledby="upcoming-term-title">
          <UpcomingGroupHeader
            title={t('Kỳ này (theo thời khóa biểu)', 'Current term (from timetable)')}
            count={currentTermCourses.length}
            codes={currentTermCourses.map(c => c.code)}
            onBatchGrade={onBatchGrade}
            onClearBatch={onClearBatch}
            t={t}
          />
          {currentTermCourses.length > 0 ? (
            renderCourseList(currentTermCourses)
          ) : (
            <div className="improve-state improve-panel">
              <p>{t('Chưa có dữ liệu thời khóa biểu kỳ này.', 'No timetable synced for current term.')}</p>
              <a
                href="?settings=school"
                className="improve-button improve-primary"
                onClick={(e) => {
                  e.preventDefault();
                  onOpenSchoolSync?.();
                }}
              >
                {t('Mở Kết nối CTT', 'Open CTT sync')}
              </a>
            </div>
          )}
        </section>
      )}

      {/* 2. Nhóm Theo CTĐT */}
      {(showCompulsory || showElectives) && (
        <section className="improve-upcoming-group" aria-labelledby="upcoming-curriculum-title">
          {filter === 'all' && curriculumCourses.length > 0 && (
            <p id="upcoming-curriculum-title" className="improve-section-eyebrow">
              {t('Theo CTĐT', 'From curriculum')}
            </p>
          )}

          {showCompulsory && sortedSemesters.map(sem => {
            const courses = semesterMap.get(sem) || [];
            const title = sem === 99
              ? t('Chưa xếp kỳ gợi ý', 'Other / unassigned')
              : t(`Kỳ gợi ý ${sem}`, `Suggested semester ${sem}`);
            return (
              <div key={sem} className="improve-subgroup">
                <UpcomingGroupHeader
                  title={title}
                  count={courses.length}
                  codes={courses.map(c => c.code)}
                  onBatchGrade={onBatchGrade}
                  onClearBatch={onClearBatch}
                  t={t}
                />
                {renderCourseList(courses)}
              </div>
            );
          })}

          {filter === 'compulsory' && !compulsory.length && (
            <p className="improve-state improve-panel">
              {t('Không còn học phần bắt buộc nào chưa học.', 'No remaining compulsory courses.')}
            </p>
          )}

          {showElectives && electives.length > 0 && (
            filter === 'all' ? (
              <details className="improve-electives-details">
                <summary className="improve-electives-summary">
                  <span>
                    <strong>{t('Học phần tự chọn', 'Elective courses')}</strong>
                    <span className="improve-count">{electives.length}</span>
                  </span>
                  <ChevronDown className="improve-chevron" size={18} aria-hidden="true" />
                </summary>
                {renderElectivesContent(true)}
              </details>
            ) : (
              renderElectivesContent(false)
            )
          )}

          {filter === 'electives' && !electives.length && (
            <p className="improve-state improve-panel">
              {t('Không có học phần tự chọn nào.', 'No elective courses.')}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
