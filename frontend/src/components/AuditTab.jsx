import React, { useState } from 'react';
import { TranscriptEmptyState } from './StudentState';
import EnglishStandardCard from './audit/EnglishStandardCard';
import GradeDistributionCard from './audit/GradeDistributionCard';
import NonCreditEvidence from './audit/NonCreditEvidence';
import TermTrendCard from './audit/TermTrendCard';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Sparkles,
} from 'lucide-react';
import './AuditTab.css';

const COMPULSORY_PREVIEW_COUNT = 8;

const STATUS_ICONS = {
  success: CheckCircle2,
  warning: Clock,
  danger: AlertTriangle,
};

const ENGLISH_RANKS = {
  'Xuất sắc': 'Outstanding',
  'Giỏi': 'Excellent',
  'Khá': 'Good',
  'Trung bình': 'Average',
  'Yếu': 'Weak',
  'Kém': 'Poor',
};

export default function AuditTab({
  auditData,
  onNavigateTab,
  onOpenSchoolSync,
  hasTranscript,
  language = 'vi',
}) {
  const [showAllCompulsory, setShowAllCompulsory] = useState(false);
  const t = (vi, en) => (language === 'en' ? en : vi);

  if (!auditData) {
    return (
      <div className="audit-page" role="status" aria-busy="true">
        <span className="audit-sr-only">{t('Đang tải tiến độ học tập…', 'Loading academic progress…')}</span>
        <div className="audit-skeleton audit-skeleton--hero" aria-hidden="true" />
        <div className="audit-overview-grid" aria-hidden="true">
          <div className="audit-skeleton audit-skeleton--panel" />
          <div className="audit-skeleton audit-skeleton--panel" />
        </div>
      </div>
    );
  }

  const {
    cpa = 0,
    warning_level = null,
    warning_description = 'Chưa xác định',
    credit_limit = {},
    total_credits_accumulated = 0,
    total_credits_required = 0,
    passed_count = 0,
    failed_count = 0,
    academic_classification = { rank: 'Trung bình' },
    grade_stats = null,
    target_kha_advice = null,
    unlearned_compulsory_courses = [],
    unlearned_elective_courses = [],
    graduation_group_audit = [],
    non_credit_requirements = [],
    graduation_ready = false,
    graduation_status = 'unverified',
  } = auditData;

  const hasAnyTranscriptData = hasTranscript ?? (passed_count + failed_count > 0);
  const classificationTone = !hasAnyTranscriptData
    ? 'muted'
    : ['Xuất sắc', 'Giỏi', 'Khá'].includes(academic_classification.rank)
      ? 'success'
      : ['Yếu', 'Kém'].includes(academic_classification.rank)
        ? 'danger'
        : 'warning';

  const warningTone = warning_level == null || warning_level > 0 ? 'warning' : 'success';
  const requirementLabels = {
    completed: t('Đã hoàn thành', 'Completed'),
    incomplete: t('Chưa hoàn thành', 'Incomplete'),
    unverified: t('Chưa xác minh', 'Unverified'),
  };

  const remainingCredits = Math.max(0, total_credits_required - total_credits_accumulated);
  const compulsoryCreditsMissing = unlearned_compulsory_courses.reduce(
    (sum, course) => sum + (course.credits || 0),
    0,
  );
  const electiveCreditsMissing = Math.max(0, remainingCredits - compulsoryCreditsMissing);
  const moduleRequirement = graduation_group_audit.find((item) => item.type === 'ONE_OF_GROUPS');
  const moduleCount = moduleRequirement?.options?.length || 0;
  const maxCreditsPerSemester = Number(credit_limit.max || 24);
  const theoreticalMinSemesters = remainingCredits > 0
    ? Math.ceil(remainingCredits / Math.max(1, maxCreditsPerSemester))
    : 0;

  const completedGroupCount = graduation_group_audit.filter((group) => group.is_complete).length;
  const displayedCompulsory = showAllCompulsory
    ? unlearned_compulsory_courses
    : unlearned_compulsory_courses.slice(0, COMPULSORY_PREVIEW_COUNT);
  const hiddenCompulsoryCount = Math.max(0, unlearned_compulsory_courses.length - COMPULSORY_PREVIEW_COUNT);

  const creditsDone = total_credits_accumulated >= total_credits_required;
  const compulsoryDone = unlearned_compulsory_courses.length === 0;
  const cpaDone = cpa >= 2.0;
  const nonCreditDone =
    non_credit_requirements.length > 0 &&
    non_credit_requirements.every((item) => item.status === 'completed');

  const checkItems = [
    {
      id: 'credits',
      tone: creditsDone ? 'success' : 'warning',
      title: t(`Tích lũy tối thiểu ${total_credits_required} TC`, `At least ${total_credits_required} credits earned`),
      status: creditsDone ? t('Đạt', 'Met') : t(`Thiếu ${remainingCredits.toFixed(1)} TC`, `${remainingCredits.toFixed(1)} cr short`),
    },
    {
      id: 'compulsory',
      tone: compulsoryDone ? 'success' : 'warning',
      title: t('Học phần bắt buộc', 'Compulsory courses'),
      status: compulsoryDone ? t('Đạt', 'Met') : t('Chưa đạt', 'Incomplete'),
    },
    {
      id: 'cpa',
      tone: cpaDone ? 'success' : 'danger',
      title: t('CPA tối thiểu ≥ 2.00', 'Minimum CPA ≥ 2.00'),
      status: cpaDone ? t('Đạt', 'Met') : t('Chưa đạt', 'Unmet'),
    },
  ];

  const rankText = language === 'en'
    ? (ENGLISH_RANKS[academic_classification.rank] ?? academic_classification.rank)
    : academic_classification.rank;

  const warningMetaText = language === 'en' && warning_description === 'Chưa xác định'
    ? 'Unverified'
    : language === 'en' && warning_level === 0
      ? 'No academic warning'
      : warning_description;

  const summaryStats = [
    {
      label: t('Xếp loại', 'Standing'),
      value: hasAnyTranscriptData ? rankText : '—',
      meta: hasAnyTranscriptData ? null : t('Chưa có điểm', 'No grades'),
      tone: classificationTone,
    },
    {
      label: t('Cảnh báo', 'Warning'),
      value: warning_level == null ? '—' : t(`Mức ${warning_level}`, `Level ${warning_level}`),
      meta: warningMetaText,
      tone: warningTone,
    },
  ];

  const gradStatusLabel = graduation_ready
    ? t('Đạt hồ sơ', 'Requirements met')
    : graduation_status === 'unverified'
      ? t('Chưa xác minh', 'Unverified')
      : t('Đang hoàn thiện', 'In progress');

  const formatNonCreditItem = (item) => {
    if (item.source === 'coursework') {
      const state = item.status === 'completed'
        ? t('Đạt', 'Passed')
        : item.status === 'incomplete'
          ? t('Chưa đủ', 'Incomplete')
          : t('Chưa có điểm', 'No grade');
      return `${state} (${item.coursework?.passed_count || 0}/${item.coursework?.required_count || 0})`;
    }
    if (item.status === 'completed' && item.source === 'ctt') return t('Đã hoàn thành (CTT)', 'Completed (CTT)');
    return requirementLabels[item.status] || t('Chưa xác minh', 'Unverified');
  };

  let adviceSummary = null;
  if (hasAnyTranscriptData && cpa < 2.5 && target_kha_advice) {
    if (target_kha_advice.remaining_credits === 0) {
      adviceSummary = language === 'en' ? (
        <>Credits met, but current CPA is <strong>{cpa.toFixed(2)}</strong> — retake courses to reach ≥ 2.50.</>
      ) : (
        <>Đã đủ tín chỉ nhưng CPA hiện tại là <strong>{cpa.toFixed(2)}</strong> — cần học cải thiện để đạt ≥ 2.50.</>
      );
    } else if (target_kha_advice.is_achievable) {
      adviceSummary = language === 'en' ? (
        <>Target CPA 2.50: need an average GPA of <strong>{target_kha_advice.gpa_needed_remaining}</strong> over the remaining {target_kha_advice.remaining_credits} credits.</>
      ) : (
        <>Mục tiêu CPA 2.50: cần GPA trung bình <strong>{target_kha_advice.gpa_needed_remaining}</strong> cho {target_kha_advice.remaining_credits} TC còn lại.</>
      );
    } else {
      adviceSummary = language === 'en' ? (
        <>Target CPA 2.50 exceeds 4.00 for the remaining {target_kha_advice.remaining_credits} credits — combine with grade improvement retakes.</>
      ) : (
        <>Mục tiêu CPA 2.50 vượt mức 4.00 cho {target_kha_advice.remaining_credits} TC còn lại — nên kết hợp học cải thiện.</>
      );
    }
  }

  const NonCreditIcon = nonCreditDone ? CheckCircle2 : AlertTriangle;

  const hasGrades = hasAnyTranscriptData && Number(grade_stats?.total_credits) > 0;

  return (
    <div className="audit-page">
      {hasAnyTranscriptData === false && (
        <TranscriptEmptyState onOpenSchoolSync={onOpenSchoolSync} language={language} />
      )}

      {/* 1. Header */}
      <header className="audit-header">
        <h2>{t('Tiến độ học tập', 'Academic progress')}</h2>
      </header>

      {/* 2. One donut + term trend */}
      <div className={`audit-charts-grid${hasGrades ? '' : ' audit-charts-grid--single'}`}>
        <GradeDistributionCard
          distribution={hasGrades ? grade_stats.distribution : []}
          totalCredits={hasGrades ? grade_stats.total_credits : 0}
          cpa={hasAnyTranscriptData ? cpa : null}
          earnedCredits={total_credits_accumulated}
          requiredCredits={total_credits_required}
          language={language}
        >
          <p className="audit-summary__sub">
            {language === 'en' ? (
              <>
                Passed <strong>{passed_count}</strong> · Failed <strong>{failed_count}</strong>
                {remainingCredits > 0 && (
                  <> · {credit_limit.is_provisional ? 'Est.' : 'Min.'} {theoreticalMinSemesters} term(s) (max {maxCreditsPerSemester} cr/term)</>
                )}
              </>
            ) : (
              <>
                Đã qua <strong>{passed_count}</strong> môn · Nợ <strong>{failed_count}</strong> môn
                {remainingCredits > 0 && (
                  <> · {credit_limit.is_provisional ? 'Dự kiến' : 'Tối thiểu'} {theoreticalMinSemesters} kỳ (tối đa {maxCreditsPerSemester} TC/kỳ)</>
                )}
              </>
            )}
          </p>
          <dl className="audit-summary__stats">
            {summaryStats.map((stat) => (
              <div key={stat.label} className="audit-stat">
                <dt>{stat.label}</dt>
                <dd className={`audit-stat__val${stat.meta ? '' : ` is-${stat.tone}`}`}>{stat.value}</dd>
                {stat.meta && <dd className={`audit-stat__meta is-${stat.tone}`}>{stat.meta}</dd>}
              </div>
            ))}
          </dl>
        </GradeDistributionCard>
        {hasGrades && (
          <TermTrendCard
            terms={grade_stats.terms}
            unassignedCredits={grade_stats.unassigned_credits}
            language={language}
          />
        )}
      </div>

      {/* Inline CPA Advice note */}
      {adviceSummary && (
        <div className="audit-advice">
          <Sparkles size={15} className="audit-advice__icon" aria-hidden="true" />
          <p className="audit-advice__text">{adviceSummary}</p>
        </div>
      )}

      {/* 3. Overview Panels */}
      <div className="audit-overview-grid">
        {/* Left: Curriculum Knowledge Groups */}
        <section className="audit-panel" aria-labelledby="audit-groups-heading">
          <div className="audit-panel__head">
            <h3 id="audit-groups-heading" className="audit-panel__title">{t('Khối kiến thức CTĐT', 'Curriculum blocks')}</h3>
            <span className="audit-panel__meta">
              {completedGroupCount}/{graduation_group_audit.length} {t('đạt', 'met')}
            </span>
          </div>

          <ul className="audit-group-list">
            {graduation_group_audit.map((group, index) => {
              const required = Number(group.required_credits || 0);
              const earned = Number(group.earned_credits || 0);
              const pct = required > 0
                ? Math.min(100, Math.round((earned / required) * 100))
                : (group.is_complete ? 100 : 0);
              const hasOptions = Boolean(group.options && group.options.length > 0);
              return (
                <li key={group.group_id || `choice-${index}`} className="audit-group-item">
                  <div className="audit-group-item__row">
                    <span className="audit-group-item__name">{group.name}</span>
                    <span className={`audit-group-item__credits is-${group.is_complete ? 'success' : 'warning'}`}>
                      {earned}/{required} {t('TC', 'cr')}
                    </span>
                  </div>
                  <div className="audit-progress-track">
                    <div
                      className={`audit-progress-fill is-${group.is_complete ? 'success' : 'warning'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {hasOptions && (
                    <div className="audit-modules">
                      {group.options.map((option, optionIndex) => (
                        <span
                          key={option.group_id}
                          className={`audit-module-chip${option.is_complete ? ' is-complete' : ''}`}
                        >
                          {t(`Mô-đun ${optionIndex + 1}`, `Module ${optionIndex + 1}`)} · {option.earned_credits}/{option.required_credits}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {/* Right: Graduation Checklist */}
        <section className="audit-panel" aria-labelledby="audit-checklist-heading">
          <div className="audit-panel__head">
            <h3 id="audit-checklist-heading" className="audit-panel__title">{t('Điều kiện tốt nghiệp', 'Graduation checklist')}</h3>
            <span className={`audit-panel__meta is-${graduation_ready ? 'success' : 'warning'}`}>
              {gradStatusLabel}
            </span>
          </div>

          <div className="audit-check-list">
            {checkItems.map((item) => {
              const Icon = STATUS_ICONS[item.tone];
              return (
                <div key={item.id} className="audit-check-row">
                  <Icon size={16} className={`audit-check-icon is-${item.tone}`} aria-hidden="true" />
                  <span className="audit-check-title">{item.title}</span>
                  <span className={`audit-check-status is-${item.tone}`}>{item.status}</span>
                </div>
              );
            })}

            <div className="audit-check-row audit-check-row--full">
              <NonCreditIcon
                size={16}
                className={`audit-check-icon is-${nonCreditDone ? 'success' : 'warning'}`}
                aria-hidden="true"
              />
              <div className="audit-check-body">
                <div className="audit-check-head">
                  <span className="audit-check-title">{t('GDTC, GDQP & Tiếng Anh', 'PE, Defense & English')}</span>
                  <span className={`audit-check-status is-${nonCreditDone ? 'success' : 'warning'}`}>
                    {nonCreditDone ? t('Đã ghi nhận', 'Recorded') : t('Cần đối chiếu', 'Needs check')}
                  </span>
                </div>
                {non_credit_requirements.length > 0 && (
                  <div className="audit-check-sublist">
                    {non_credit_requirements.map((item) => (
                      <div key={item.group_id} className="audit-check-subitem">
                        <span>{item.name}</span>
                        <span className="audit-check-subval">{formatNonCreditItem(item)}</span>
                      </div>
                    ))}
                  </div>
                )}
                <details className="audit-evidence-details">
                  <summary>{t('Xem căn cứ', 'View evidence')}</summary>
                  <div className="audit-evidence-content">
                    <EnglishStandardCard
                      language={language}
                      onOpenSchoolSync={onOpenSchoolSync}
                      refreshKey={auditData}
                    />
                    <NonCreditEvidence
                      language={language}
                      refreshKey={auditData}
                    />
                  </div>
                </details>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* 4. Unified Remaining Compulsory + Electives Panel */}
      <section className="audit-panel" aria-labelledby="audit-next-heading">
        <div className="audit-panel__head">
          <h3 id="audit-next-heading" className="audit-panel__title">{t('Cần học tiếp', 'Remaining courses')}</h3>
          <span className="audit-panel__meta">
            {unlearned_compulsory_courses.length} {t('bắt buộc', 'compulsory')} · {compulsoryCreditsMissing.toFixed(0)} {t('TC', 'cr')}
          </span>
        </div>

        {compulsoryDone ? (
          <div className="audit-all-done">
            {t('Đã hoàn thành 100% các học phần bắt buộc trong CTĐT.', 'All compulsory curriculum courses completed.')}
          </div>
        ) : (
          <>
            <ul className="audit-course-list">
              {displayedCompulsory.map((course) => {
                const subParts = [
                  course.suggested_semester ? t(`Kỳ ${course.suggested_semester}`, `Term ${course.suggested_semester}`) : null,
                  course.category || t('Bắt buộc CTĐT', 'Compulsory'),
                ].filter(Boolean);
                return (
                  <li key={course.code} className="audit-course-row">
                    <div className="audit-course-row__main">
                      <div className="audit-course-row__title">
                        <strong>{course.code}</strong> · {course.name || t('Chưa có tên học phần', 'Untitled course')}
                      </div>
                      <div className="audit-course-row__meta">{subParts.join(' · ')}</div>
                    </div>
                    <span className="audit-course-row__cr">{course.credits || 0} {t('TC', 'cr')}</span>
                  </li>
                );
              })}
            </ul>

            {hiddenCompulsoryCount > 0 && (
              <button
                type="button"
                className="audit-course-toggle"
                onClick={() => setShowAllCompulsory((prev) => !prev)}
              >
                {showAllCompulsory ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                <span>
                  {showAllCompulsory
                    ? t('Thu gọn danh sách', 'Collapse list')
                    : t(`Xem tất cả ${unlearned_compulsory_courses.length} môn (+${hiddenCompulsoryCount} môn)`, `Show all ${unlearned_compulsory_courses.length} courses (+${hiddenCompulsoryCount})`)}
                </span>
              </button>
            )}
          </>
        )}

        {(electiveCreditsMissing > 0 || unlearned_elective_courses.length > 0) && (
          <div className="audit-elective-strip">
            <span className="audit-elective-strip__text">
              {language === 'en' ? (
                <>
                  <strong>{electiveCreditsMissing.toFixed(0)} elective cr</strong> remaining
                  {moduleCount ? ` (choose 1 of ${moduleCount} modules)` : ''} · {unlearned_elective_courses.length} available
                </>
              ) : (
                <>
                  <strong>{electiveCreditsMissing.toFixed(0)} TC tự chọn</strong> còn thiếu
                  {moduleCount ? ` (chọn 1 trong ${moduleCount} mô-đun)` : ''} · {unlearned_elective_courses.length} môn khả dụng
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('chat')}
              className="audit-link"
            >
              {t('Hỏi AHUST chọn môn →', 'Ask AHUST for course advice →')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
