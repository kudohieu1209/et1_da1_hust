import { useState } from 'react';
import { Search, X } from 'lucide-react';
import GradeSlider from './GradeSlider';
import { NEW_COURSE_GRADES, upcomingCourseGain } from './planner';
import { matchesCourseQuery, sortUpcomingCourses } from './upcomingList';
import './upcoming.css';

function categoryLabel(course, t) {
  if (course.source === 'current_term') return t('Kỳ này', 'Current term');
  const kind = course.is_compulsory ? t('Bắt buộc', 'Compulsory') : t('Tự chọn', 'Elective');
  return course.suggested_semester ? `${kind} · ${t('kỳ', 'term')} ${course.suggested_semester}` : kind;
}

function CourseImpact({ grade, effectiveCourse, base, t }) {
  if (!effectiveCourse.credits) {
    return grade
      ? <span className="improve-course-max improve-course-need-credit">{t('Nhập số TC', 'Enter credits')}</span>
      : <span className="improve-course-max">—</span>;
  }
  if (grade) {
    const delta = upcomingCourseGain(effectiveCourse, grade, base);
    return (
      <span className={delta >= 0 ? 'improve-gain' : 'improve-loss'}>
        {`${delta >= 0 ? '+' : ''}${delta.toFixed(3)} CPA`}
      </span>
    );
  }
  const maxGain = upcomingCourseGain(effectiveCourse, 'A', base);
  if (maxGain <= 0) return <span className="improve-course-max">—</span>;
  return (
    <span className="improve-course-max">
      {t(`tối đa +${maxGain.toFixed(3)}`, `up to +${maxGain.toFixed(3)}`)}
    </span>
  );
}

function CreditInput({ course, customCredit, onCreditChange, label, t }) {
  const handleChange = e => {
    const raw = e.target.value;
    if (!raw) {
      onCreditChange(course.code, '');
      return;
    }
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0 && num <= 15) {
      onCreditChange(course.code, num);
    }
  };
  return (
    <span className="improve-custom-credit-wrap">
      <span className="improve-custom-credit-control">
        <label htmlFor={`credit-${course.code}`}>{t('Số TC:', 'Credits:')}</label>
        <input
          id={`credit-${course.code}`}
          type="number"
          inputMode="numeric"
          min="1"
          max="15"
          step="1"
          className="improve-credit-input"
          placeholder="TC"
          value={customCredit ?? ''}
          onChange={handleChange}
        />
      </span>
      <span className="improve-custom-credit-info">
        <span>· {label}</span>
        <em className="improve-unknown-note">{t('(Chưa có trong CTĐT)', '(Not in curriculum)')}</em>
      </span>
    </span>
  );
}

function UpcomingRow({ course, base, grade, customCredit, onGradeChange, onCreditChange, t }) {
  const creditsKnown = course.credits_known && course.credits != null && course.credits > 0;
  const parsedCustomCredit = Number(customCredit);
  const effectiveCredits = creditsKnown
    ? course.credits
    : (Number.isFinite(parsedCustomCredit) && parsedCustomCredit > 0 ? parsedCustomCredit : null);
  const label = categoryLabel(course, t);

  let toneClass = '';
  if (grade) {
    toneClass = grade === 'D' || grade === 'D+'
      ? ' improve-course--upcoming-low is-selected'
      : ' improve-course--upcoming-selected is-selected';
  }

  return (
    <li className={`improve-course improve-course--upcoming${toneClass}`}>
      <div className="improve-course-info">
        <span
          className={`improve-grade${grade ? '' : ' improve-grade--credit'}`}
          aria-hidden={!grade && !effectiveCredits}
          aria-label={grade ? t(`Điểm dự kiến ${grade}`, `Expected grade ${grade}`) : undefined}
        >
          {grade || (effectiveCredits ? t(`${effectiveCredits} TC`, `${effectiveCredits} cr`) : '?')}
        </span>
        <div>
          <div className="improve-course-name">
            <strong>{course.code}</strong> · {course.name}
          </div>
          <div className="improve-course-meta">
            {creditsKnown ? (
              <span>{course.credits} {t('tín chỉ', 'credits')} · {label}</span>
            ) : (
              <CreditInput course={course} customCredit={customCredit} onCreditChange={onCreditChange} label={label} t={t} />
            )}
          </div>
        </div>
      </div>
      <div className="improve-course-targets">
        <GradeSlider
          grades={NEW_COURSE_GRADES}
          value={grade}
          onChange={next => onGradeChange(course.code, next)}
          label={t(`Điểm dự kiến cho ${course.code}`, `Expected grade for ${course.code}`)}
          t={t}
        />
      </div>
      <div className="improve-course-impact">
        <CourseImpact grade={grade} effectiveCourse={{ ...course, credits: effectiveCredits }} base={base} t={t} />
      </div>
    </li>
  );
}

const FILTERS = [
  { id: 'all', vi: 'Tất cả', en: 'All', test: () => true },
  { id: 'current_term', vi: 'Kỳ này', en: 'Current term', test: c => c.source === 'current_term' },
  { id: 'compulsory', vi: 'Bắt buộc', en: 'Compulsory', test: c => c.source === 'curriculum' && c.is_compulsory },
  { id: 'electives', vi: 'Tự chọn', en: 'Electives', test: c => c.source === 'curriculum' && !c.is_compulsory },
];

function UpcomingSearch({ open, query, onOpen, onClose, onQueryChange, t }) {
  if (!open) {
    return (
      <button
        type="button"
        className="improve-button improve-search-toggle"
        aria-label={t('Tìm môn', 'Search courses')}
        onClick={onOpen}
      >
        <Search size={17} aria-hidden="true" />
      </button>
    );
  }
  return (
    <div className="improve-search">
      <Search size={16} aria-hidden="true" className="improve-search-icon" />
      <input
        type="search"
        autoFocus
        className="improve-search-input"
        placeholder={t('Mã hoặc tên môn…', 'Course code or name…')}
        aria-label={t('Tìm môn sắp học', 'Search upcoming courses')}
        value={query}
        onChange={e => onQueryChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
      />
      <button
        type="button"
        className="improve-search-clear"
        data-back-dismiss="true"
        aria-label={t('Đóng tìm kiếm', 'Close search')}
        onClick={onClose}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function EmptyState({ filter, hasQuery, onOpenSchoolSync, t }) {
  if (hasQuery) {
    return <p className="improve-state improve-panel">{t('Không có môn nào khớp.', 'No matching courses.')}</p>;
  }
  if (filter === 'current_term') {
    return (
      <div className="improve-state improve-panel">
        <p>{t('Chưa có dữ liệu thời khóa biểu kỳ này.', 'No timetable synced for current term.')}</p>
        <a
          href="?settings=school"
          className="improve-button improve-primary"
          onClick={e => { e.preventDefault(); onOpenSchoolSync?.(); }}
        >
          {t('Mở Kết nối CTT', 'Open CTT sync')}
        </a>
      </div>
    );
  }
  return <p className="improve-state improve-panel">{t('Không còn môn nào trong mục này.', 'Nothing left in this list.')}</p>;
}

export default function UpcomingCourses({
  upcomingCourses = [],
  upcomingGrades = {},
  customCredits = {},
  base,
  onGradeChange,
  onCustomCreditChange,
  onOpenSchoolSync,
  t,
}) {
  const [filter, setFilter] = useState('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  const sorted = sortUpcomingCourses(upcomingCourses);
  const activeFilter = FILTERS.find(item => item.id === filter) ?? FILTERS[0];
  const hasQuery = Boolean(query.trim());
  // Chỉ ghi đè chip lọc khi người dùng thực sự nhập từ khóa tìm kiếm.
  const visible = (searchOpen && hasQuery)
    ? sorted.filter(course => matchesCourseQuery(course, query))
    : sorted.filter(activeFilter.test);

  function closeSearch() {
    setQuery('');
    setSearchOpen(false);
  }

  return (
    <div className="improve-upcoming-section">
      <div className="improve-upcoming-toolbar">
        {!searchOpen && (
          <div className="improve-controls improve-filter-bar" role="group" aria-label={t('Lọc môn sắp học', 'Filter upcoming courses')}>
            {FILTERS.map(item => (
              <button
                key={item.id}
                type="button"
                className="improve-button improve-filter"
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
              >
                {t(item.vi, item.en)} <span className="improve-count">{upcomingCourses.filter(item.test).length}</span>
              </button>
            ))}
          </div>
        )}
        <UpcomingSearch
          open={searchOpen}
          query={query}
          onOpen={() => setSearchOpen(true)}
          onClose={closeSearch}
          onQueryChange={setQuery}
          t={t}
        />
      </div>

      {visible.length > 0 ? (
        <ul className="improve-course-list">
          {visible.map(course => (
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
      ) : (
        <EmptyState filter={filter} hasQuery={Boolean(query.trim())} onOpenSchoolSync={onOpenSchoolSync} t={t} />
      )}
    </div>
  );
}
