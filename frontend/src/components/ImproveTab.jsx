import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, TrendingUp } from 'lucide-react';
import { apiFetch, apiUrl } from '../api';
import { TranscriptEmptyState } from './StudentState';
import CourseRow from './improve/CourseRow';
import CpaSummary from './improve/CpaSummary';
import GoalPlanner from './improve/GoalPlanner';
import UpcomingCourses from './improve/UpcomingCourses';
import { pointGain, simulate } from './improve/planner';
import './improve/improve.css';

const DEFAULT_STATE = {
  targets: {},
  upcomingGrades: {},
  customCredits: {},
  activeTab: 'retake',
  filter: 'all',
  goal: { cpa: '', grade: 'B+', scope: undefined, newGrade: 'B' },
};

const ENGLISH_RANKS = {
  'Xuất sắc': 'Outstanding',
  'Giỏi': 'Excellent',
  'Khá': 'Good',
  'Trung bình': 'Average',
  'Yếu': 'Weak',
  'Kém': 'Poor',
};

export default function ImproveTab({
  language = 'vi',
  syncVersion,
  transcript,
  onOpenSchoolSync,
  savedState,
  onStateChange,
  onShowToast,
}) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('loading');
  const [retry, setRetry] = useState(0);
  const [localState, setLocalState] = useState(DEFAULT_STATE);
  const state = savedState ?? localState;
  const commitRef = useRef(onStateChange ?? setLocalState);
  commitRef.current = onStateChange ?? setLocalState;
  const { targets, upcomingGrades, customCredits, activeTab, filter, goal } = state;

  const setField = (key, updater) => {
    commitRef.current(previous => ({
      ...previous,
      [key]: typeof updater === 'function' ? updater(previous[key]) : updater,
    }));
  };

  const t = (vi, en) => (language === 'vi' ? vi : en);
  const rankLabel = rank => t(rank.rank, ENGLISH_RANKS[rank.rank] ?? rank.rank);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    async function load() {
      try {
        const response = await apiFetch(apiUrl('/api/student/improve-courses'));
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (cancelled) return;

        setData(result);
        commitRef.current(previous => ({
          ...previous,
          targets: Object.fromEntries(
            result.improve_candidates
              .filter(course => course.projections[previous.targets[course.code]])
              .map(course => [course.code, previous.targets[course.code]]),
          ),
        }));
        setStatus('ready');
      } catch {
        if (!cancelled) setStatus('error');
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [syncVersion, transcript, retry]);

  const title = t('Cải thiện điểm CPA', 'Improve your CPA');
  if (status === 'loading') {
    return (
      <section className="improve-page" role="status" aria-busy="true">
        <span className="improve-sr-only">
          {t('Đang phân tích bảng điểm…', 'Analyzing transcript…')}
        </span>
        <header className="improve-heading">
          <h2>
            <TrendingUp size={22} aria-hidden="true" /> {title}
          </h2>
        </header>
        <div className="improve-skeleton improve-skeleton--summary" aria-hidden="true" />
        <div className="improve-skeleton improve-skeleton--goal" aria-hidden="true" />
        <div className="improve-skeleton improve-skeleton--course" aria-hidden="true" />
        <div className="improve-skeleton improve-skeleton--course" aria-hidden="true" />
      </section>
    );
  }
  if (status !== 'ready') {
    return (
      <section className="improve-page">
        <header className="improve-heading">
          <h2>
            <TrendingUp size={22} aria-hidden="true" /> {title}
          </h2>
        </header>
        <div className="improve-state improve-panel">
          <p role="alert">{t('Không tải được dữ liệu cải thiện điểm.', 'Could not load CPA improvement data.')}</p>
          <button type="button" className="improve-button" onClick={() => setRetry(value => value + 1)}>
            {t('Thử lại', 'Retry')}
          </button>
        </div>
      </section>
    );
  }

  const {
    current_cpa: baseCpa,
    cpa_credits: cpaCredits,
    cpa_points: cpaPoints,
    improve_candidates: candidates,
    upcoming_courses: upcomingCourses = [],
    program_projection: programProjection,
    classification_ladder: ladder,
    honors_rule: honors,
  } = data;

  const resolvedUpcoming = upcomingCourses.map(course => (
    course.credits_known && course.credits != null && course.credits > 0
      ? course
      : { ...course, credits: customCredits[course.code] ?? course.credits ?? null }
  ));

  const baseData = { points: cpaPoints, credits: cpaCredits };
  const simulation = simulate(baseData, candidates, targets, resolvedUpcoming, upcomingGrades);
  const retakePoints = candidates.reduce((total, course) => {
    const grade = targets?.[course.code];
    return grade && course.projections?.[grade] ? total + pointGain(course, grade) : total;
  }, 0);
  const upcomingBaseData = { points: cpaPoints + retakePoints, credits: cpaCredits };

  const honorsRank = ladder.find(rank => rank.rank === 'Giỏi');
  const showHonorsWarning =
    honors.exceeds && honorsRank && Math.max(baseCpa, simulation.cpa) >= honorsRank.min_cpa;

  const groups = [
    { id: 'retake', label: t('Bắt buộc học lại', 'Required retakes'), chip: t('Bắt buộc học lại', 'Required retakes') },
    { id: 'improve_low', label: t('Điểm thấp', 'Low grades'), chip: 'D–D+' },
    { id: 'improve', label: t('Có thể cải thiện', 'Eligible for improvement'), chip: t('C trở lên', 'C or higher') },
  ].map(group => ({ ...group, courses: candidates.filter(course => course.category === group.id) }));

  const filters = [{ id: 'all', chip: t('Tất cả', 'All'), courses: candidates }, ...groups];
  const visibleGroups = groups.filter(group => (filter === 'all' || filter === group.id) && group.courses.length);

  function updateTarget(code, grade) {
    setField('targets', previous => {
      const next = { ...previous };
      if (grade) next[code] = grade;
      else delete next[code];
      return next;
    });
  }

  function updateUpcomingGrade(code, grade) {
    setField('upcomingGrades', previous => {
      const next = { ...previous };
      if (grade) next[code] = grade;
      else delete next[code];
      return next;
    });
  }

  function updateCustomCredit(code, credits) {
    setField('customCredits', previous => {
      const next = { ...previous };
      if (credits) next[code] = credits;
      else delete next[code];
      return next;
    });
  }

  function handleGoalApply(retakeMap, upcomingMap) {
    commitRef.current(previous => ({
      ...previous,
      targets: retakeMap,
      upcomingGrades: upcomingMap,
    }));
    const total = Object.keys(retakeMap).length + Object.keys(upcomingMap).length;
    onShowToast?.(
      total > 0
        ? t(`Đã áp dụng phương án (${total} môn)`, `Applied plan (${total} courses)`)
        : t('Đã áp dụng phương án', 'Plan applied'),
    );
  }

  const upcomingCount = upcomingCourses.length;
  const currentBaseDenominator = cpaCredits + simulation.newCredits;

  return (
    <section className="improve-page">
      <header className="improve-heading">
        <h2>
          <TrendingUp size={22} aria-hidden="true" /> {title}
        </h2>
        <p>
          {t(
            'Điểm F phải học lại. Bạn có thể học lại học phần đã đạt để cải thiện CPA. Điểm cao nhất được công nhận.',
            'Courses with an F require a retake. You can retake passed courses to raise your CPA. The highest grade counts.',
          )}
        </p>
      </header>
      {!data.has_transcript ? (
        <TranscriptEmptyState onOpenSchoolSync={onOpenSchoolSync} language={language} />
      ) : (
        <>
          <CpaSummary
            baseCpa={baseCpa}
            simulation={simulation}
            ladder={ladder}
            rankLabel={rankLabel}
            onReset={() => {
              commitRef.current(previous => ({
                ...previous,
                targets: {},
                upcomingGrades: {},
              }));
            }}
            t={t}
          />
          {showHonorsWarning && (
            <aside className="improve-honors">
              <AlertTriangle size={20} aria-hidden="true" />
              <div>
                <h3>{t('Hạng tốt nghiệp có thể giảm một mức', 'Graduation honors may be reduced one level')}</h3>
                <p>
                  {t(
                    `${honors.retake_credits} tín chỉ phải học lại vượt ngưỡng 5% (${honors.threshold_credits} tín chỉ). Theo Điều 15.2a, hạng tốt nghiệp từ Giỏi trở lên giảm một mức. Tín chỉ học cải thiện điểm không tính vào ngưỡng này.`,
                    `${honors.retake_credits} required retake credits exceed the 5% threshold (${honors.threshold_credits} credits). Under Article 15.2a, Excellent or higher graduation honors are reduced by one level. Optional grade improvement credits are excluded.`,
                  )}
                </p>
                {honors.basis_source === 'transcript' && (
                  <p>
                    {t(
                      'Ngưỡng đang tạm tính theo tín chỉ trong bảng điểm.',
                      'The threshold is provisionally based on transcript credits.',
                    )}
                  </p>
                )}
              </div>
            </aside>
          )}

          <GoalPlanner
            base={baseData}
            baseCpa={baseCpa}
            cpaCredits={cpaCredits}
            candidates={candidates}
            upcomingCourses={upcomingCourses}
            customCredits={customCredits}
            programProjection={programProjection}
            ladder={ladder}
            rankLabel={rankLabel}
            goal={goal}
            onGoalChange={nextGoal => setField('goal', nextGoal)}
            onApply={handleGoalApply}
            t={t}
          />

          {/* Sub-tab switcher chips */}
          <div className="improve-subnav" role="tablist" aria-label={t('Chuyển đổi danh sách', 'Switch list view')}>
            <button
              className="improve-button improve-tab-chip"
              role="tab"
              type="button"
              id="subtab-retake"
              aria-selected={activeTab === 'retake'}
              aria-controls="subtab-panel-retake"
              onClick={() => setField('activeTab', 'retake')}
            >
              {t('Học lại & cải thiện', 'Retake & improve')}{' '}
              <span className="improve-count">{candidates.length}</span>
            </button>
            <button
              className="improve-button improve-tab-chip"
              role="tab"
              type="button"
              id="subtab-upcoming"
              aria-selected={activeTab === 'upcoming'}
              aria-controls="subtab-panel-upcoming"
              onClick={() => setField('activeTab', 'upcoming')}
            >
              {t('Môn sắp học', 'Upcoming courses')}{' '}
              <span className="improve-count">{upcomingCount}</span>
            </button>
          </div>

          {activeTab === 'retake' && (
            <div id="subtab-panel-retake" role="tabpanel" aria-labelledby="subtab-retake">
              {candidates.length ? (
                <>
                  <div className="improve-controls improve-filter-bar" role="group" aria-label={t('Lọc học phần', 'Filter courses')}>
                    {filters.map(item => (
                      <button
                        className="improve-button improve-filter"
                        key={item.id}
                        type="button"
                        aria-pressed={filter === item.id}
                        onClick={() => setField('filter', item.id)}
                      >
                        {item.chip} <span className="improve-count">{item.courses.length}</span>
                      </button>
                    ))}
                  </div>
                  {visibleGroups.map(group => (
                    <section key={group.id} aria-labelledby={`improve-group-${group.id}`}>
                      <h3 className="improve-group-title" id={`improve-group-${group.id}`}>
                        {group.label} <span className="improve-count">{group.courses.length}</span>
                      </h3>
                      <ul className="improve-course-list">
                        {group.courses.map(course => (
                          <CourseRow
                            key={course.code}
                            course={course}
                            categoryLabel={group.label}
                            target={targets[course.code]}
                            onTargetChange={updateTarget}
                            base={{ credits: currentBaseDenominator }}
                            t={t}
                          />
                        ))}
                      </ul>
                    </section>
                  ))}
                  {!visibleGroups.length && (
                    <p className="improve-state">
                      {t('Nhóm này chưa có học phần.', 'There are no courses in this group.')}
                    </p>
                  )}
                </>
              ) : (
                <p className="improve-state improve-panel">
                  {cpaCredits
                    ? t('Tất cả học phần đã đạt A', 'All courses have reached grade A')
                    : t('Bảng điểm chưa có học phần tính CPA.', 'The transcript has no courses that count toward CPA.')}
                </p>
              )}
            </div>
          )}

          {activeTab === 'upcoming' && (
            <div id="subtab-panel-upcoming" role="tabpanel" aria-labelledby="subtab-upcoming">
              <UpcomingCourses
                upcomingCourses={upcomingCourses}
                upcomingGrades={upcomingGrades}
                customCredits={customCredits}
                base={upcomingBaseData}
                onGradeChange={updateUpcomingGrade}
                onCustomCreditChange={updateCustomCredit}
                onOpenSchoolSync={onOpenSchoolSync}
                t={t}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
