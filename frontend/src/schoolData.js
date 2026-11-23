import { useEffect, useState } from 'react';
import { apiFetch, apiUrl, readError } from './api';

export function useSchoolServices(version) {
  const [sections, setSections] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    (async () => {
      try {
        const res = await apiFetch(apiUrl('/api/student/school-services'), { signal: controller.signal });
        if (!res.ok) throw new Error(await readError(res, 'Chưa tải được dữ liệu đã đồng bộ.'));
        const data = await res.json();
        if (active) setSections(data.sections || {});
      } catch (err) { if (active) setError(err.message); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [version, revision]);
  return { sections, loading, error, reload: () => setRevision((v) => v + 1) };
}

export const display = (value) => value == null || value === '' ? '—' : String(value);
export const money = (value) => typeof value === 'number' && Number.isFinite(value) ? `${new Intl.NumberFormat('vi-VN').format(value)} đ` : 'Chưa có dữ liệu';
export const certificateLabel = (value) => ({ completed: 'Đã hoàn thành', incomplete: 'Chưa hoàn thành', unverified: 'Chưa xác minh' }[value] || 'Chưa xác minh');

export function safeCttUrl(url) {
  return url?.startsWith('https://ctt-sis.hust.edu.vn/') ? url : null;
}

export function formatSyncedStamp(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(date);
}

export function formatTimeAgo(isoDate, language = 'vi') {
  if (!isoDate) return null;
  const d = new Date(isoDate);
  const time = d.getTime();
  if (Number.isNaN(time)) return null;
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - time) / 1000));
  const vi = language === 'vi';
  if (diffSec < 60) return vi ? 'vừa xong' : 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return vi ? `${diffMin} phút trước` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return vi ? `${diffHr} giờ trước` : `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return vi ? `${diffDays} ngày trước` : `${diffDays}d ago`;
  return new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-US', { dateStyle: 'short' }).format(d);
}

