import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ChevronDown, Info, Loader2, UploadCloud, X } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../api';
import { TranscriptEmptyState } from './StudentState';
import './TranscriptImportModal.css';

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

/** Nhập bảng điểm copy từ CTT cho tài khoản đang đăng nhập (thay toàn bộ bảng điểm cũ). */
export default function TranscriptImportModal({ isOpen, onClose, onImported, hasTranscript, auditData, language = 'vi' }) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const [text, setText] = useState('');
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState(null);
  const [unresolved, setUnresolved] = useState([]);
  const [creditOverrides, setCreditOverrides] = useState({});
  const [warningLevel, setWarningLevel] = useState('');
  const [requirementStatuses, setRequirementStatuses] = useState({});
  const wasOpen = useRef(false);

  useEffect(() => {
    if (isOpen && !wasOpen.current) {
      setMessage(null);
      setUnresolved([]);
      setCreditOverrides({});
      setWarningLevel(auditData?.warning_level == null ? '' : String(auditData.warning_level));
      setRequirementStatuses(Object.fromEntries((auditData?.non_credit_requirements || []).map(
        (item) => [item.requirement_id, item.status || 'unverified'],
      )));
    }
    wasOpen.current = isOpen;
  }, [isOpen, auditData]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !importing) {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, importing, onClose]);

  if (!isOpen) return null;

  const lineCount = text.split(/\r?\n/).filter((line) => line.trim()).length;
  const nonCreditItems = auditData?.non_credit_requirements || [];

  const handleTextChange = (nextText) => {
    setText(nextText);
    setUnresolved([]);
    setCreditOverrides({});
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!text.trim()) {
      setMessage({ type: 'error', text: t('Vui lòng dán nội dung bảng điểm từ CTT.', 'Please paste your CTT transcript.') });
      return;
    }
    setImporting(true);
    setMessage(null);
    try {
      const res = await apiFetch(apiUrl('/api/student/import'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raw_text: text,
          warning_level: warningLevel === '' ? null : Number(warningLevel),
          course_credit_overrides: Object.fromEntries(Object.entries(creditOverrides)
            .filter(([, value]) => value !== '').map(([code, value]) => [code, Number(value)])),
          non_credit_status: requirementStatuses,
        }),
      });
      if (!res.ok) {
        setMessage({ type: 'error', text: await readError(res, t('Không nạp được bảng điểm.', 'Import failed.')) });
        return;
      }
      const data = await res.json();
      if (data.status === 'needs_confirmation') {
        setUnresolved(data.unresolved_courses || []);
        setMessage({ type: 'error', text: data.message });
        return;
      }
      setMessage({ type: 'success', text: data.message || t('Nhập bảng điểm thành công!', 'Transcript imported!') });
      onImported?.(data);
      setText('');
      if (!data.skipped_lines?.length) setTimeout(onClose, 900);
    } catch {
      setMessage({ type: 'error', text: t('Không kết nối được máy chủ.', 'Cannot reach the server.') });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="apple-modal-backdrop tim-backdrop" onClick={() => { if (!importing) onClose?.(); }}>
      <div
        className="apple-modal-window tim-window"
        role="dialog"
        aria-modal="true"
        aria-labelledby="transcript-import-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="tim-header">
          <div className="tim-header__lead">
            <div className="tim-header__icon" aria-hidden="true">
              <UploadCloud size={18} />
            </div>
            <div>
              <h2 id="transcript-import-title" className="tim-header__title">
                {t('Nhập bảng điểm từ CTT', 'Import CTT transcript')}
              </h2>
              <p className="tim-header__sub">
                {t('Hệ thống tính lại tiến độ, CPA và gợi ý môn theo bảng điểm này', 'Progress, CPA and suggestions are recalculated')}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="tim-close"
            onClick={onClose}
            disabled={importing}
            aria-label={t('Đóng', 'Close')}
          >
            <X size={18} />
          </button>
        </header>

        <form className="tim-form" onSubmit={handleSubmit}>
          <div className="tim-body">
            {!hasTranscript && !text.trim() && <TranscriptEmptyState compact language={language} />}

            <section className="tim-card">
              <div className="tim-card__head">
                <div className="tim-card__title-group">
                  <label htmlFor="transcript-text" className="tim-card__title">
                    {t('Nội dung bảng điểm', 'Transcript text')}
                  </label>
                  {lineCount > 0 && (
                    <span className="tim-line-pill">{t(`${lineCount} dòng`, `${lineCount} lines`)}</span>
                  )}
                </div>
                <div className="tim-card__tools">
                  {text.trim() && (
                    <button
                      type="button"
                      className="tim-link-btn tim-link-btn--muted"
                      onClick={() => handleTextChange('')}
                    >
                      {t('Xóa', 'Clear')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tim-link-btn"
                    onClick={() => handleTextChange(SAMPLE_TRANSCRIPT)}
                  >
                    {t('Điền bảng điểm mẫu', 'Use sample')}
                  </button>
                </div>
              </div>

              <div className="tim-card__body">
                <p className="tim-guide">
                  {language === 'vi' ? (
                    <>
                      Vào <strong>ctt.hust.edu.vn</strong> → Bảng điểm cá nhân, quét chọn các dòng có mã học phần và điểm chữ (ví dụ <code>ET2040 … B+</code>) rồi dán vào bên dưới.
                    </>
                  ) : (
                    <>
                      Open <strong>ctt.hust.edu.vn</strong> → personal transcript, copy rows with course codes and letter grades (e.g. <code>ET2040 … B+</code>) and paste them below.
                    </>
                  )}
                </p>
                <textarea
                  id="transcript-text"
                  className="tim-textarea"
                  rows={5}
                  value={text}
                  onChange={(e) => handleTextChange(e.target.value)}
                  placeholder={t('Dán các dòng bảng điểm từ CTT vào đây… (ví dụ: ET2040 Cấu kiện điện tử 3 B+)', 'Paste transcript rows here…')}
                />
              </div>
            </section>

            {unresolved.length > 0 && (
              <section className="tim-card tim-unresolved">
                <div className="tim-card__head">
                  <h3 className="tim-card__title">
                    {t('Xác nhận học phần ngoài danh mục', 'Confirm courses outside the curriculum')}
                  </h3>
                </div>
                <div className="tim-card__body">
                  <p className="tim-unresolved__hint">
                    {t(
                      'Đối chiếu mã môn, điểm chữ và nhập số tín chỉ từ CTT. Bảng điểm cũ chưa bị thay đổi.',
                      'Check codes, grades and credits against CTT. Your previous transcript has not changed.',
                    )}
                  </p>
                  <div className="tim-unresolved__list">
                    {[...new Set(unresolved.map((item) => item.code))].map((code) => (
                      <label key={code} className="tim-unresolved__row">
                        <span className="tim-unresolved__code">
                          {code} · {unresolved.filter((item) => item.code === code).map((item) => item.letter_grade).join(', ')}
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          required
                          aria-label={`${code} ${t('số tín chỉ', 'credits')}`}
                          value={creditOverrides[code] ?? ''}
                          className="tim-input tim-unresolved__input"
                          onChange={(e) => setCreditOverrides((previous) => ({ ...previous, [code]: e.target.value }))}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </section>
            )}

            <section className="tim-card">
              <div className="tim-card__head">
                <h3 className="tim-card__title">{t('Thông tin bổ sung từ CTT', 'Additional CTT status')}</h3>
                <span className="tim-card__subtitle">{t('Theo hồ sơ CTT hiện tại', 'Per your current CTT record')}</span>
              </div>
              <div className="tim-meta-grid">
                <div className="tim-field">
                  <label htmlFor="tim-warning-level">{t('Mức cảnh báo học tập', 'Academic warning level')}</label>
                  <div className="tim-select-wrap">
                    <select
                      id="tim-warning-level"
                      className="tim-select"
                      value={warningLevel}
                      onChange={(e) => setWarningLevel(e.target.value)}
                    >
                      <option value="">{t('Chưa có thông tin', 'Unknown')}</option>
                      {[0, 1, 2, 3].map((level) => (
                        <option key={level} value={level}>{t('Mức', 'Level')} {level}</option>
                      ))}
                    </select>
                    <ChevronDown size={15} className="tim-select-chevron" aria-hidden="true" />
                  </div>
                </div>

                {nonCreditItems.map((item) => (
                  <div key={item.requirement_id} className="tim-field">
                    <label htmlFor={`tim-req-${item.requirement_id}`}>{item.name}</label>
                    <div className="tim-select-wrap">
                      <select
                        id={`tim-req-${item.requirement_id}`}
                        className="tim-select"
                        value={requirementStatuses[item.requirement_id] || 'unverified'}
                        onChange={(e) => setRequirementStatuses((previous) => ({ ...previous, [item.requirement_id]: e.target.value }))}
                      >
                        <option value="unverified">{t('Chưa xác minh', 'Unverified')}</option>
                        <option value="completed">{t('Đã hoàn thành', 'Completed')}</option>
                        <option value="incomplete">{t('Chưa hoàn thành', 'Incomplete')}</option>
                      </select>
                      <ChevronDown size={15} className="tim-select-chevron" aria-hidden="true" />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {message && (
              <div
                role={message.type === 'error' ? 'alert' : 'status'}
                className={`tim-message ${message.type === 'success' ? 'is-success' : 'is-error'}`}
              >
                {message.type === 'success' ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
                <span>{message.text}</span>
              </div>
            )}
          </div>

          <footer className="tim-footer">
            {hasTranscript ? (
              <span className="tim-footer__note">
                <Info size={14} aria-hidden="true" />
                <span>{t('Sẽ thay thế bảng điểm hiện tại', 'Replaces current transcript')}</span>
              </span>
            ) : <span />}

            <div className="tim-footer__actions">
              <button type="button" className="tim-btn" onClick={onClose} disabled={importing}>
                {t('Hủy', 'Cancel')}
              </button>
              <button type="submit" className="tim-btn tim-btn--primary" disabled={importing}>
                {importing ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <UploadCloud size={15} aria-hidden="true" />}
                <span>{importing ? t('Đang phân tích…', 'Analyzing…') : t('Phân tích & lưu', 'Analyze & save')}</span>
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
}
