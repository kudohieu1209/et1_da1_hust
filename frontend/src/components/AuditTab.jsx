import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Clock,
  Upload,
} from 'lucide-react';
import { AcademicMilestone, TranscriptEmptyState } from './StudentState';
import StudentState from './StudentState';
import { languageRequirement } from '../languageRequirement';
import ProgressOverview from './ProgressOverview';
import { withGeneralEducation } from '../curriculumGroups';
import { decorateCourses, failedCourseCodes, transcriptIndex, unlearnedCourseIndex } from '../groupCourses';
import CourseList from './CourseList';
import CurriculumGroupDetails from './CurriculumGroupDetails';
import { formatCredits } from '../formatCredits';
import { formatUpdatedAt } from '../formatUpdatedAt';
import './AuditTab.css';

const EMPTY_COURSES = [];

const LANGUAGE_REQUIREMENT_ID = '240';

/** Một ô điều kiện không tính tín chỉ (GDTC/GDQP hoặc ngoại ngữ). */
function RequirementCheck({ title, note, items, labels, linkLabel, onOpenImport }) {
  const done = items.every((item) => item.status === 'completed');
  return (
    <div className={`audit-check ${done ? 'audit-check--ok' : 'audit-check--warn'}`}>
      <div className="audit-check__main">
        {done ? (
          <CheckCircle2 size={18} color="var(--success)" className="audit-check__icon" />
        ) : (
          <AlertTriangle size={18} color="var(--warning)" className="audit-check__icon" />
        )}
        <div>
          <div className="audit-check__title">{title}</div>
          <div className="audit-check__desc">
            {note && <div>{note}</div>}
            {items.map((item) => (
              <div key={item.requirement_id || item.group_id || item.name}>
                {item.name}: {labels[item.status] || labels.unverified}
              </div>
            ))}
            {!done && (
              <button type="button" className="audit-check__link" onClick={onOpenImport}>
                {linkLabel}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function AuditTab({
  auditData,
  onOpenImport,
  loadError = null,
  onRetry,
  retrying = false,
  hasTranscript,
  transcript = EMPTY_COURSES,
  transcriptUpdatedAt,
  language = 'vi',
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  // Mọi phần mở rộng (khối kiến thức, danh sách môn bắt buộc) mặc định thu gọn.
  const [openSections, setOpenSections] = useState(() => new Set());
  const toggleSection = (key) => setOpenSections((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const unlearnedCompulsory = auditData?.unlearned_compulsory_courses ?? EMPTY_COURSES;

  if (!auditData && loadError) {
    const isOffline = loadError === 'offline';
    return (
      <StudentState
        centered
        role="alert"
        variant={isOffline ? 'offline' : 'error'}
        eyebrow={isOffline ? t('Mất kết nối máy chủ', 'Server unreachable') : undefined}
        title={isOffline ? t('Chưa tải được tiến độ học tập', 'Could not load academic progress') : t('Lỗi tải báo cáo tiến độ', 'Failed to load progress report')}
        description={isOffline
          ? t('AHUST tạm thời chưa phản hồi khi đồng bộ dữ liệu CTĐT và bảng điểm. Hãy thử lại sau vài giây.', 'AHUST could not sync your curriculum and transcript right now. Please retry.')
          : t('Máy chủ gặp sự cố khi tổng hợp tiến độ học tập. Vui lòng thử lại.', 'The server encountered an error while building your progress report.')}
        actionLabel={t('Thử lại', 'Retry')}
        actionBusy={retrying}
        actionBusyLabel={t('Đang thử lại…', 'Retrying…')}
        onAction={onRetry}
      />
    );
  }

  if (!auditData) {
    return (
      <div className="audit-loading" role="status">
        <strong>{t('Đang tải báo cáo tiến độ học tập...', 'Loading degree audit...')}</strong>
        <span>{t('Vui lòng đợi giây lát trong khi hệ thống đồng bộ dữ liệu CTĐT.', 'Syncing curriculum data.')}</span>
      </div>
    );
  }

  const {
    student_info = {},
    cpa = 0,
    warning_level = null,
    warning_description = t('Chưa xác định mức cảnh báo', 'Warning level unknown'),
    total_credits_accumulated = 0,
    total_credits_required = 0,
    passed_count = 0,
    failed_count = 0,
    academic_classification = { rank: 'Trung bình', desc: '2.00 ≤ CPA < 2.50' },
    graduation_group_audit = [],
    non_credit_requirements = [],
  } = auditData;

  const hasAnyTranscript = hasTranscript ?? (passed_count + failed_count > 0);
  if (!hasAnyTranscript) {
    return (
      <div className="audit-page">
        <header className="audit-header">
          <div>
            <h2 className="audit-header__title">{t('Tiến độ học tập', 'Degree Audit')}</h2>
          </div>
        </header>
        <TranscriptEmptyState onImport={onOpenImport} language={language} />
      </div>
    );
  }

  const remainingCredits = Math.max(0, total_credits_required - total_credits_accumulated);
  const compulsoryCreditsMissing = unlearnedCompulsory.reduce((sum, c) => sum + (c.credits || 0), 0);


  // Chuẩn ngoại ngữ (nhóm 240) là điều kiện riêng, tách khỏi GDTC/GDQP.
  const languageRequirements = non_credit_requirements.filter((item) => item.requirement_id === LANGUAGE_REQUIREMENT_ID);
  const englishRule = languageRequirement(student_info, language);
  const physicalDefenseRequirements = non_credit_requirements.filter((item) => item.requirement_id !== LANGUAGE_REQUIREMENT_ID);
  const displayGroups = withGeneralEducation(graduation_group_audit, t('Đại cương', 'General education'));
  const courseIndex = unlearnedCourseIndex(auditData);
  const failedCodes = failedCourseCodes(transcript);
  const missingCompulsory = decorateCourses(unlearnedCompulsory, failedCodes);
  const compulsoryOpen = openSections.has('compulsory');
  const groupContext = { courseIndex, failedCodes, transcriptRows: transcriptIndex(transcript) };
  const requirementLabels = {
    completed: t('Đã hoàn thành', 'Completed'),
    incomplete: t('Chưa hoàn thành', 'Incomplete'),
    unverified: t('Chưa xác minh', 'Unverified'),
  };


  return (
    <div className="audit-page">
      <AcademicMilestone auditData={auditData} language={language} />

      {/* Header */}
      <header className="audit-header">
        <div>
          <h2 className="audit-header__title">{t('Tiến độ học tập', 'Degree Audit')}</h2>
        </div>
        <div className="audit-header__actions">
          <span className="audit-header__stamp">{formatUpdatedAt(transcriptUpdatedAt, language)}</span>
          <button type="button" className="btn-secondary" onClick={onOpenImport}>
            <Upload size={15} aria-hidden="true" />
            <span>{t('Cập nhật bảng điểm', 'Update transcript')}</span>
          </button>
        </div>
      </header>

      {/* Tier 1: overview (CPA, credits, grade distribution, standing) */}
      <ProgressOverview
        cpa={cpa}
        creditsEarned={total_credits_accumulated}
        creditsRequired={total_credits_required}
        rank={academic_classification.rank}
        warningText={warning_level == null ? warning_description : `${t('Mức', 'Level')} ${warning_level}`}
        transcript={transcript}
        language={language}
      />

      {/* Tier 2: Curriculum Groups & Graduation Checklist */}
      <section className="audit-two-col">
        {/* Left: Curriculum Groups */}
        <div className="audit-panel">
          <div className="audit-panel__head">
            <div>
              <h3>{t('Tiến độ theo khối kiến thức', 'Curriculum block progress')}</h3>
            </div>
          </div>

          <div className="audit-groups">
            {displayGroups.map((group, index) => {
              const req = Number(group.required_credits || 0);
              const earned = Number(group.earned_credits || 0);
              const pct = req > 0 ? Math.min(100, (earned / req) * 100) : (group.is_complete ? 100 : 0);
              const groupKey = group.group_id || `choice-${index}`;
              const modulesOpen = openSections.has(groupKey);
              const modulesId = `audit-modules-${index}`;
              return (
                <div key={groupKey} className="audit-group">
                  <div className="audit-group__head">
                    <button
                      type="button"
                      className="audit-group__toggle"
                      aria-expanded={modulesOpen}
                      aria-controls={modulesId}
                      onClick={() => toggleSection(groupKey)}
                    >
                      <span className="audit-group__name">{group.name}</span>
                      <ChevronDown
                        size={15}
                        aria-hidden="true"
                        className={`audit-group__chevron${modulesOpen ? ' is-open' : ''}`}
                      />
                    </button>
                    <span className={`audit-group__credits ${group.is_complete ? 'is-done' : 'is-pending'}`}>
                      {earned}/{req} TC
                    </span>
                  </div>
                  <div className="audit-bar">
                    <div
                      className="audit-bar__fill"
                      style={{ width: `${pct}%`, background: 'var(--hust-red)' }}
                    />
                  </div>
                  {modulesOpen && (
                    <CurriculumGroupDetails id={modulesId} group={group} context={groupContext} language={language} />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Graduation Checklist */}
        <div className="audit-panel">
          <div className="audit-panel__head">
            <div>
              <h3>{t('Điều kiện xét tốt nghiệp', 'Graduation checklist')}</h3>
            </div>
          </div>

          <div className="audit-checklist">
            {/* 1. Total credits */}
            <div className={`audit-check ${total_credits_accumulated >= total_credits_required ? 'audit-check--ok' : 'audit-check--warn'}`}>
              <div className="audit-check__main">
                {total_credits_accumulated >= total_credits_required ? (
                  <CheckCircle2 size={18} color="var(--success)" className="audit-check__icon" />
                ) : (
                  <Clock size={18} color="var(--warning)" className="audit-check__icon" />
                )}
                <div>
                  <div className="audit-check__title">
                    {t(`Tích lũy tối thiểu ${total_credits_required} TC`, `Earn at least ${total_credits_required} credits`)}
                  </div>
                  <div className="audit-check__desc">
                    {total_credits_accumulated >= total_credits_required
                      ? t('Đã đạt tổng tín chỉ yêu cầu.', 'Total credit requirement met.')
                      : t(`Còn thiếu ${formatCredits(remainingCredits)} TC.`, `${formatCredits(remainingCredits)} credits remaining.`)}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Compulsory courses */}
            <div className={`audit-check ${unlearnedCompulsory.length === 0 ? 'audit-check--ok' : 'audit-check--warn'}`}>
              <div className="audit-check__main">
                {unlearnedCompulsory.length === 0 ? (
                  <CheckCircle2 size={18} color="var(--success)" className="audit-check__icon" />
                ) : (
                  <AlertTriangle size={18} color="var(--warning)" className="audit-check__icon" />
                )}
                <div>
                  <div className="audit-check__title">{t('Hoàn thành học phần bắt buộc', 'Complete compulsory courses')}</div>
                  <div className="audit-check__desc">
                    {unlearnedCompulsory.length === 0
                      ? t('Đã hoàn thành 100% môn bắt buộc.', 'All compulsory courses completed.')
                      : t(`Còn ${unlearnedCompulsory.length} môn (${formatCredits(compulsoryCreditsMissing)} TC).`, `${unlearnedCompulsory.length} courses (${formatCredits(compulsoryCreditsMissing)} cr) remaining.`)}
                    {missingCompulsory.length > 0 && (
                    <button
                      type="button"
                      className="audit-check__link audit-check__toggle"
                      aria-expanded={compulsoryOpen}
                      aria-controls="audit-missing-compulsory"
                      onClick={() => toggleSection('compulsory')}
                    >
                      {compulsoryOpen
                        ? t('Thu gọn', 'Hide')
                        : t('Xem chi tiết', 'Show details')}
                      <ChevronDown
                        size={14}
                        aria-hidden="true"
                        className={`audit-group__chevron${compulsoryOpen ? ' is-open' : ''}`}
                      />
                    </button>
                    )}
                  </div>
                  {compulsoryOpen && (
                    <CourseList id="audit-missing-compulsory" courses={missingCompulsory} language={language} />
                  )}
                </div>
              </div>
            </div>

            {/* 3. CPA >= 2.00 */}
            <div className={`audit-check ${cpa >= 2.0 ? 'audit-check--ok' : 'audit-check--bad'}`}>
              <div className="audit-check__main">
                {cpa >= 2.0 ? (
                  <CheckCircle2 size={18} color="var(--success)" className="audit-check__icon" />
                ) : (
                  <AlertTriangle size={18} color="var(--danger)" className="audit-check__icon" />
                )}
                <div>
                  <div className="audit-check__title">CPA ≥ 2.00</div>
                  <div className="audit-check__desc">
                    {cpa >= 2.0
                      ? t(`Hiện tại ${cpa.toFixed(2)} — đạt chuẩn tối thiểu.`, `Current ${cpa.toFixed(2)} — meets minimum.`)
                      : t(`Hiện tại ${cpa.toFixed(2)} — chưa đạt mức tối thiểu 2.00.`, `Current ${cpa.toFixed(2)} — below 2.00 minimum.`)}
                  </div>
                </div>
              </div>
            </div>

            {/* 4. GDTC & GDQP */}
            {physicalDefenseRequirements.length > 0 && (
              <RequirementCheck
                title={t('Giáo dục thể chất & Quốc phòng - An ninh', 'Physical & Defense Education')}
                items={physicalDefenseRequirements}
                labels={requirementLabels}
                linkLabel={t('Cập nhật khi nhập bảng điểm', 'Update in transcript modal')}
                onOpenImport={onOpenImport}
              />
            )}

            {/* 5. Chuẩn ngoại ngữ */}
            {languageRequirements.length > 0 && (
              <RequirementCheck
                title={englishRule
                  ? `${t('Chuẩn ngoại ngữ', 'Language requirement')} (${englishRule.label})`
                  : t('Chuẩn ngoại ngữ', 'Language requirement')}
                note={englishRule && t(`Theo ${englishRule.source}, CTĐT chuẩn.`, `Per ${englishRule.source}, standard program.`)}
                items={languageRequirements}
                labels={requirementLabels}
                linkLabel={t('Cập nhật khi nhập bảng điểm', 'Update in transcript modal')}
                onOpenImport={onOpenImport}
              />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
