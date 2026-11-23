import React from 'react';
import { ExternalLink } from 'lucide-react';
import { display, safeCttUrl, formatSyncedStamp } from '../schoolData';
import './SchoolDataPanel.css';

export function SchoolSectionState({ section, onOpenSchoolSync, title, language = 'vi' }) {
  const t = (vi, en) => (language === 'en' ? en : vi);
  const status = section?.status || 'not_synced';
  const labels = {
    synced: t('Đã đồng bộ', 'Synced'),
    empty: t('CTT không có bản ghi', 'No CTT records'),
    partial: t('Đã lấy được một phần', 'Partially synced'),
    stale: t('Dữ liệu lần trước', 'From previous sync'),
    error: t('Chưa cập nhật được', 'Could not sync'),
    unavailable: t('Chưa nhận diện được dữ liệu', 'Data not recognized'),
    not_synced: t('Chưa đồng bộ', 'Not synced'),
  };
  const formattedStamp = formatSyncedStamp(section?.synced_at);
  const source = safeCttUrl(section?.source_url);
  const statusText = section?.source_type === 'imported_pdf'
    ? t('Nhập PDF đã xác nhận', 'Confirmed PDF import')
    : section?.source_type === 'coursework'
      ? t('Đã đối chiếu học phần', 'Matched against coursework')
      : labels[status] || labels.not_synced;
  const isHealthy = status === 'synced' || section?.source_type === 'imported_pdf' || section?.source_type === 'coursework';
  const isCompact = isHealthy && !section?.message;
  const showLink = status === 'not_synced' || status === 'error';
  const detailText = section?.message || (status === 'not_synced' ? t('Hãy kết nối lại tài khoản trường để lấy mục này.', 'Reconnect your HUST account to sync this section.') : '');

  return (
    <div className={`school-data-status school-data-status--${status}${isCompact ? ' school-data-status--compact' : ''}`} role="status">
      <div>
        {title && <span>{title}</span>}
        <strong>{statusText}</strong>
        {formattedStamp && <span>{formattedStamp}</span>}
      </div>
      {detailText && <p>{detailText}</p>}
      {(source || showLink) && (
        <div className="school-data-status__actions">
          {source && <a href={source} target="_blank" rel="noreferrer">{t('Nguồn CTT', 'CTT source')} <ExternalLink size={12} /></a>}
          {showLink && (
            <a
              href="?settings=school"
              onClick={(e) => {
                e.preventDefault();
                onOpenSchoolSync?.();
              }}
            >
              {t('Mở Kết nối CTT', 'Open CTT sync')}
            </a>
          )}
        </div>
      )}
    </div>
  );
}

export function DataTable({ columns, rows, empty, language = 'vi' }) {
  const emptyText = empty ?? (language === 'en' ? 'No synced data to display.' : 'Chưa có dữ liệu đã đồng bộ để hiển thị.');
  if (!rows?.length) return <p className="school-data-empty">{emptyText}</p>;
  return (
    <div className="school-data-table-wrap">
      <table className="school-data-table">
        <thead><tr>{columns.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={i}>{columns.map(([key, , renderer]) => <td key={key}>{renderer ? renderer(row[key], row) : display(row[key])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function SchoolDataHeader({ title, subtitle }) {
  return (
    <header className="school-data-header">
      <div>
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
    </header>
  );
}
