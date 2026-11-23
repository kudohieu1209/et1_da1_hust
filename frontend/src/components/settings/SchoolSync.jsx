import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Clock,
  GraduationCap,
  Loader2,
  School,
  UploadCloud,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../../api';
import { formatTimeAgo } from '../../schoolData';
import SchoolConnect from '../auth/SchoolConnect';
import '../auth/auth.css';

const SAMPLE_TRANSCRIPT = `MI1111  Giải tích I                 4   A
MI1121  Giải tích II                3   B+
MI1141  Đại số                      4   B
PH1111  Vật lý đại cương I          3   B+
IT1110  Tin học đại cương           4   A
SSH1111 Triết học Mác - Lênin       3   C+
ET2040  Cấu kiện điện tử            3   B
ET2050  Lý thuyết mạch              3   B+
ET2060  Tín hiệu và hệ thống        3   A
ET3220  Điện tử số                  3   B+
ET3230  Điện tử tương tự I          3   B
ET3300  Kỹ thuật vi xử lý           3   B+
ET3260  Kỹ thuật phần mềm ứng dụng 2   A`;

const STATUS_LABELS = {
  synced: { vi: 'Đã đồng bộ', en: 'Synced', cls: 'is-synced' },
  manual: { vi: 'Đã nhập thủ công', en: 'Manually imported', cls: 'is-manual' },
  empty: { vi: 'CTT không có bản ghi', en: 'No CTT records', cls: 'is-empty' },
  partial: { vi: 'Đã lấy được một phần', en: 'Partially synced', cls: 'is-warning' },
  stale: { vi: 'Dữ liệu lần trước', en: 'From previous sync', cls: 'is-warning' },
  error: { vi: 'Chưa cập nhật được', en: 'Could not sync', cls: 'is-error' },
  unavailable: { vi: 'Chưa nhận diện được dữ liệu', en: 'Data not recognized', cls: 'is-empty' },
  not_synced: { vi: 'Chưa đồng bộ', en: 'Not synced', cls: 'is-not-synced' },
};

const DATA_ITEMS = [
  {
    kind: 'transcript',
    icon: BookOpen,
    vi: 'Bảng điểm',
    en: 'Transcript',
    getStatus: (profile) =>
      profile?.school_services?.transcript?.status ||
      (profile?.school_sync ? 'synced' : profile?.transcript?.length ? 'manual' : 'not_synced'),
  },
  {
    kind: 'timetable',
    icon: Clock,
    vi: 'Lịch học',
    en: 'Class schedule',
    getStatus: (profile) => profile?.school_services?.timetable?.status || 'not_synced',
  },
  {
    kind: 'exams',
    icon: Calendar,
    vi: 'Lịch thi',
    en: 'Exam schedule',
    getStatus: (profile) => profile?.school_services?.exams?.status || 'not_synced',
  },
  {
    kind: 'tuition',
    icon: Wallet,
    vi: 'Học phí',
    en: 'Tuition fees',
    getStatus: (profile) => profile?.school_services?.tuition?.status || 'not_synced',
  },
  {
    kind: 'english',
    icon: GraduationCap,
    vi: 'Chuẩn ngoại ngữ',
    en: 'Foreign language standard',
    getStatus: (profile) =>
      profile?.school_services?.english?.status ||
      profile?.school_services?.certificates?.status ||
      'not_synced',
  },
  {
    kind: 'classmates',
    icon: Users,
    vi: 'Bạn cùng lớp',
    en: 'Classmates',
    getStatus: (profile) => profile?.school_services?.classmates?.status || 'not_synced',
  },
  {
    kind: 'warning',
    icon: AlertTriangle,
    vi: 'Cảnh báo học vụ',
    en: 'Academic warning',
    getStatus: (profile) => profile?.school_services?.warning?.status || 'not_synced',
  },
];

function formatFullDateTime(isoDate, language = 'vi') {
  if (!isoDate) return '';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(language === 'vi' ? 'vi-VN' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(d);
}

export default function SchoolSync({
  studentProfile,
  auditData,
  language = 'vi',
  onProfileUpdated,
  onShowToast,
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);

  // Paste form states
  const [pasteText, setPasteText] = useState('');
  const [importing, setImporting] = useState(false);
  const [pasteMessage, setPasteMessage] = useState(null);
  const [unresolved, setUnresolved] = useState([]);
  const [creditOverrides, setCreditOverrides] = useState({});
  const [warningLevel, setWarningLevel] = useState(
    auditData?.warning_level == null ? '' : String(auditData.warning_level)
  );
  const [requirementStatuses, setRequirementStatuses] = useState(() =>
    Object.fromEntries(
      (auditData?.non_credit_requirements || []).map((item) => [
        item.requirement_id,
        item.status || 'unverified',
      ])
    )
  );

  useEffect(() => {
    setWarningLevel(
      auditData?.warning_level == null ? '' : String(auditData.warning_level)
    );
    setRequirementStatuses(
      Object.fromEntries(
        (auditData?.non_credit_requirements || []).map((item) => [
          item.requirement_id,
          item.status || 'unverified',
        ])
      )
    );
  }, [auditData]);

  const isConnected = Boolean(studentProfile?.school_sync);
  const syncedAt = studentProfile?.school_sync?.synced_at;
  const timeAgo = formatTimeAgo(syncedAt, language);
  const fullTime = formatFullDateTime(syncedAt, language);
  const courseCount =
    studentProfile?.school_sync?.course_count ??
    studentProfile?.transcript?.length ??
    0;

  const handleSchoolConnected = async () => {
    try {
      const [profileRes, auditRes] = await Promise.all([
        apiFetch(apiUrl('/api/student/profile')),
        apiFetch(apiUrl('/api/student/audit')),
      ]);
      if (!profileRes.ok || !auditRes.ok) throw new Error();
      const [freshProfile, freshAudit] = await Promise.all([
        profileRes.json(),
        auditRes.json(),
      ]);
      onProfileUpdated?.({ profile: freshProfile, audit: freshAudit });
      onShowToast?.(t('Đã đồng bộ lại từ CTT', 'Synced with CTT'));
    } catch {
      onShowToast?.(
        t(
          'Đã kết nối CTT. Hãy tải lại trang nếu dữ liệu chưa hiển thị.',
          'Connected to CTT. Please refresh if data does not appear.'
        )
      );
    }
  };

  const handlePasteSubmit = async (e) => {
    e.preventDefault();
    if (!pasteText.trim()) {
      setPasteMessage({
        type: 'error',
        text: t('Vui lòng dán nội dung bảng điểm từ CTT.', 'Please paste your CTT transcript.'),
      });
      return;
    }
    setImporting(true);
    setPasteMessage(null);
    try {
      const res = await apiFetch(apiUrl('/api/student/import'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_text: pasteText,
          warning_level: warningLevel === '' ? null : Number(warningLevel),
          course_credit_overrides: Object.fromEntries(
            Object.entries(creditOverrides)
              .filter(([, value]) => value !== '')
              .map(([code, value]) => [code, Number(value)])
          ),
          non_credit_status: requirementStatuses,
        }),
      });
      if (!res.ok) {
        setPasteMessage({
          type: 'error',
          text: await readError(res, t('Không nạp được bảng điểm.', 'Import failed.')),
        });
        return;
      }
      const data = await res.json();
      if (data.status === 'needs_confirmation') {
        setUnresolved(data.unresolved_courses || []);
        setPasteMessage({ type: 'error', text: data.message });
        return;
      }

      setPasteMessage({
        type: 'success',
        text: data.message || t('Nhập bảng điểm thành công!', 'Transcript imported!'),
      });
      setPasteText('');

      const [profileRes, auditRes] = await Promise.all([
        apiFetch(apiUrl('/api/student/profile')),
        apiFetch(apiUrl('/api/student/audit')),
      ]);
      if (profileRes.ok && auditRes.ok) {
        onProfileUpdated?.({
          profile: await profileRes.json(),
          audit: await auditRes.json(),
        });
      }
      onShowToast?.(t('Đã lưu bảng điểm', 'Transcript saved'));
    } catch {
      setPasteMessage({
        type: 'error',
        text: t('Không kết nối được máy chủ.', 'Cannot reach the server.'),
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="school-sync-page">
      {/* 1. Thẻ trạng thái kết nối */}
      <section className="settings-group school-sync-status-card" aria-label={t('Trạng thái kết nối CTT', 'CTT connection status')}>
        <div className="school-sync-hero">
          <div className="school-sync-hero__icon">
            <School size={24} aria-hidden="true" />
          </div>
          <div className="school-sync-hero__meta">
            <div className="school-sync-hero__title-row">
              <h3>{t('Cổng thông tin đào tạo (CTT HUST)', 'HUST Training Portal (CTT SIS)')}</h3>
              <span className={`school-sync-badge ${isConnected ? 'is-connected' : 'is-disconnected'}`}>
                {isConnected ? t('Đã kết nối', 'Connected') : t('Chưa kết nối', 'Not connected')}
              </span>
            </div>
            <p className="school-sync-hero__stamp">
              {isConnected && syncedAt ? (
                <>
                  {t('Lần đồng bộ cuối: ', 'Last synced: ')}
                  <strong>{timeAgo}</strong>
                  {fullTime && <span className="school-sync-hero__full-time"> ({fullTime})</span>}
                </>
              ) : (
                t('Chưa có dữ liệu đồng bộ lần nào.', 'No sync history available yet.')
              )}
            </p>
          </div>
        </div>

        <div className="school-sync-stats-grid">
          <div className="school-sync-stat">
            <span className="school-sync-stat__label">{t('Số học phần trong bảng điểm', 'Courses in transcript')}</span>
            <strong className="school-sync-stat__value">{courseCount}</strong>
          </div>
          <div className="school-sync-stat">
            <span className="school-sync-stat__label">{t('Nguồn dữ liệu', 'Data source')}</span>
            <strong className="school-sync-stat__value">ctt-sis.hust.edu.vn</strong>
          </div>
        </div>
      </section>

      {/* 2. Danh sách từng loại dữ liệu */}
      <section className="settings-group" aria-labelledby="school-sync-services-heading">
        <h3 id="school-sync-services-heading" className="school-sync-subheading">
          {t('Tình trạng các loại dữ liệu', 'Data category sync status')}
        </h3>
        <p className="settings-hint" style={{ marginBottom: 12 }}>
          {t(
            'Hệ thống lấy dữ liệu trực tiếp từ tài khoản CTT của bạn. Khi đồng bộ lại, tất cả các mục này được làm mới đồng thời.',
            'Data is fetched directly from your CTT account. Re-syncing refreshes all categories simultaneously.'
          )}
        </p>

        <ul className="school-sync-list">
          {DATA_ITEMS.map(({ kind, icon: Icon, vi, en, getStatus }) => {
            const rawStatus = getStatus(studentProfile);
            const statusConfig = STATUS_LABELS[rawStatus] || STATUS_LABELS.not_synced;
            return (
              <li key={kind} className="school-sync-item">
                <div className="school-sync-item__left">
                  <span className="school-sync-item__icon" aria-hidden="true">
                    <Icon size={17} />
                  </span>
                  <span className="school-sync-item__name">{t(vi, en)}</span>
                </div>
                <span className={`school-sync-item__status ${statusConfig.cls}`}>
                  {t(statusConfig.vi, statusConfig.en)}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* 3. Nút chính "Đồng bộ lại từ CTT" */}
      <section className="settings-group school-sync-connect-card" aria-labelledby="school-sync-reconnect-heading">
        <div className="settings-group-header">
          <h3 id="school-sync-reconnect-heading">
            {isConnected ? t('Đồng bộ lại từ CTT', 'Re-sync with CTT') : t('Kết nối tài khoản CTT', 'Connect CTT account')}
          </h3>
          <p className="settings-hint">
            {t(
              'Đăng nhập tài khoản trường để cập nhật bảng điểm, thời khóa biểu, lịch thi và học phí mới nhất.',
              'Sign in to your school account to refresh your transcript, timetable, exams, and tuition fees.'
            )}
          </p>
        </div>

        <div className="school-sync-connect-body">
          <SchoolConnect
            defaultProgram={auditData?.student_info?.program_code || 'ET1'}
            language={language}
            onConnected={handleSchoolConnected}
          />
        </div>
      </section>

      {/* 4. <details> "Cách khác: dán bảng điểm thủ công" */}
      <details className="settings-group school-sync-paste-details">
        <summary className="school-sync-paste-summary">
          <span>{t('Cách khác: dán bảng điểm thủ công', 'Alternative: Paste transcript manually')}</span>
        </summary>

        <form onSubmit={handlePasteSubmit} className="school-sync-paste-form">
          <div className="school-sync-paste-note">
            <strong>{t('Cách làm:', 'How to:')}</strong>{' '}
            {t(
              'Đăng nhập ctt.hust.edu.vn → Bảng điểm cá nhân, quét chọn các dòng có mã học phần và điểm chữ (ví dụ "ET2040 … B+"), copy rồi dán vào ô dưới.',
              'Open ctt.hust.edu.vn → personal transcript, copy the rows with course codes and letter grades, and paste them below.'
            )}
          </div>

          <div className="settings-field">
            <div className="school-sync-field-header">
              <label htmlFor="school-paste-textarea" className="settings-field-label">
                {t('Nội dung bảng điểm', 'Transcript text')}
              </label>
              <button
                type="button"
                className="school-sync-link-btn"
                onClick={() => {
                  setPasteText(SAMPLE_TRANSCRIPT);
                  setUnresolved([]);
                  setCreditOverrides({});
                }}
              >
                {t('Điền bảng điểm mẫu', 'Use sample')}
              </button>
            </div>
            <textarea
              id="school-paste-textarea"
              rows={8}
              className="settings-input school-sync-textarea"
              value={pasteText}
              onChange={(e) => {
                setPasteText(e.target.value);
                setUnresolved([]);
                setCreditOverrides({});
              }}
              placeholder={t(
                'Dán các dòng bảng điểm từ CTT vào đây… (ví dụ: ET2040 Cấu kiện điện tử 3 B+)',
                'Paste transcript rows here…'
              )}
            />
          </div>

          {unresolved.length > 0 && (
            <fieldset className="school-sync-unresolved">
              <legend>{t('Xác nhận học phần ngoài danh mục', 'Confirm courses outside the curriculum')}</legend>
              <p className="settings-hint">
                {t(
                  'Đối chiếu mã môn, điểm chữ và nhập số tín chỉ từ CTT. Bảng điểm cũ chưa bị thay đổi.',
                  'Check codes, grades and credits against CTT. Your previous transcript has not changed.'
                )}
              </p>
              {[...new Set(unresolved.map((item) => item.code))].map((code) => (
                <label key={code} className="school-sync-unresolved-row">
                  <span>
                    {code} · {unresolved.filter((item) => item.code === code).map((item) => item.letter_grade).join(', ')}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    required
                    aria-label={`${code} ${t('số tín chỉ', 'credits')}`}
                    value={creditOverrides[code] ?? ''}
                    className="settings-input school-sync-credit-input"
                    onChange={(e) =>
                      setCreditOverrides((prev) => ({ ...prev, [code]: e.target.value }))
                    }
                  />
                </label>
              ))}
            </fieldset>
          )}

          <div className="settings-field">
            <label htmlFor="school-warning-select" className="settings-field-label">
              {t('Mức cảnh báo học tập hiện tại trên CTT', 'Current academic warning level on CTT')}
            </label>
            <select
              id="school-warning-select"
              className="settings-input"
              value={warningLevel}
              onChange={(e) => setWarningLevel(e.target.value)}
            >
              <option value="">{t('Chưa có thông tin', 'Unknown')}</option>
              {[0, 1, 2, 3].map((level) => (
                <option key={level} value={level}>
                  {t('Mức', 'Level')} {level}
                </option>
              ))}
            </select>
          </div>

          {(auditData?.non_credit_requirements || []).map((item) => (
            <div key={item.requirement_id} className="settings-field">
              <label htmlFor={`school-req-${item.requirement_id}`} className="settings-field-label">
                {item.name} · {t('theo hồ sơ CTT của bạn', 'according to your CTT record')}
              </label>
              <select
                id={`school-req-${item.requirement_id}`}
                className="settings-input"
                value={requirementStatuses[item.requirement_id] || 'unverified'}
                onChange={(e) =>
                  setRequirementStatuses((prev) => ({
                    ...prev,
                    [item.requirement_id]: e.target.value,
                  }))
                }
              >
                <option value="unverified">{t('Chưa xác minh', 'Unverified')}</option>
                <option value="completed">{t('Đã hoàn thành', 'Completed')}</option>
                <option value="incomplete">{t('Chưa hoàn thành', 'Incomplete')}</option>
              </select>
            </div>
          ))}

          {pasteMessage && (
            <p
              role={pasteMessage.type === 'error' ? 'alert' : 'status'}
              className={`settings-status ${pasteMessage.type === 'error' ? 'is-error' : 'is-success'}`}
            >
              {pasteMessage.text}
            </p>
          )}

          <div className="settings-actions" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button
              type="submit"
              disabled={importing}
              className="settings-button settings-button--primary"
            >
              {importing ? (
                <>
                  <Loader2 size={15} className="spin" aria-hidden="true" />
                  <span>{t('Đang phân tích…', 'Analyzing…')}</span>
                </>
              ) : (
                <>
                  <UploadCloud size={15} aria-hidden="true" />
                  <span>{t('Phân tích & lưu', 'Analyze & save')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </details>
    </div>
  );
}
