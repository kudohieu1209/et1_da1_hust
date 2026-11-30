import React, { useState, useEffect, useCallback } from 'react';
import { Cpu, Wifi, Radio, HeartPulse, CheckCircle, Sparkles, Sliders } from 'lucide-react';
import { apiFetch, apiUrl, readError } from '../api';

const RECOMMEND_DEBOUNCE_MS = 300;

const TRACK_VISUALS = [
  { icon: Radio, color: 'var(--brand-accent)', bg: 'var(--brand-soft)' },
  { icon: Wifi, color: 'var(--gold-ink)', bg: 'var(--gold-soft)' },
  { icon: HeartPulse, color: 'var(--brand-accent)', bg: 'var(--brand-soft)' },
  { icon: Radio, color: 'var(--brand-accent)', bg: 'var(--brand-soft)' },
  { icon: Wifi, color: 'var(--gold-ink)', bg: 'var(--gold-soft)' },
  { icon: Cpu, color: 'var(--gold-ink)', bg: 'var(--gold-soft)' }
];

export default function RecommendTab() {
  const [selectedTrack, setSelectedTrack] = useState(null);
  const [tracks, setTracks] = useState(null);
  const [tracksRetry, setTracksRetry] = useState(0);
  const [maxCredits, setMaxCredits] = useState(20);
  const [isSummer, setIsSummer] = useState(false);
  const [recommendation, setRecommendation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    apiFetch(apiUrl('/api/student/tracks'), { signal: controller.signal })
      .then(res => res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`)))
      .then(data => {
        const loaded = (data.tracks || []).map((track, index) => ({
          ...track,
          title: track.name,
          sub: `${track.required_credits} TC bắt buộc trong ${track.catalog_credits} TC danh mục`,
          ...TRACK_VISUALS[index % TRACK_VISUALS.length]
        }));
        setTracks(loaded);
        setSelectedTrack(current => loaded.some(track => track.id === current) ? current : loaded[0]?.id ?? null);
      })
      .catch(err => {
        if (err.name === 'AbortError') return;
        setError('Không tải được thông tin chương trình đào tạo. Vui lòng thử lại.');
        setLoading(false);
      });
    return () => controller.abort();
  }, [tracksRetry]);

  const fetchRecommendation = useCallback(async (signal) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(apiUrl('/api/student/recommend'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target_track: selectedTrack,
          max_credits: maxCredits,
          is_summer_term: isSummer
        }),
        signal
      });
      if (!res.ok) {
        setRecommendation(null);
        setError(await readError(res, 'Không tải được gợi ý môn học.'));
        return;
      }
      setRecommendation(await res.json());
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('Lỗi gợi ý môn:', err);
      setRecommendation(null);
      setError('Không kết nối được máy chủ để lấy gợi ý môn học.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [selectedTrack, maxCredits, isSummer]);

  useEffect(() => {
    if (tracks === null) return undefined;
    const controller = new AbortController();
    // Chờ người dùng thả thanh trượt rồi mới gọi, và hủy yêu cầu cũ khi tham số đổi.
    const timer = setTimeout(() => fetchRecommendation(controller.signal), RECOMMEND_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [fetchRecommendation, tracks]);

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Step 1: Choose Specialization Track */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div>
            <h2 style={{ fontSize: '1.25rem', color: 'var(--text-primary)' }}>
              {tracks?.length ? 'Chọn định hướng chuyên môn' : 'Gợi ý theo chương trình đào tạo'}
            </h2>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              {tracks === null
                ? 'Đang tải thông tin chương trình đào tạo...'
                : tracks.length
                  ? 'Chọn Module để ưu tiên môn học; yêu cầu tín chỉ được ghi riêng ở từng Module.'
                  : 'Chương trình không chia Module tự chọn. Hệ thống gợi ý môn học theo tiến độ và điều kiện đăng ký của bạn.'}
            </p>
          </div>
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: '14px'
        }}>
          {(tracks || []).map(t => {
            const Icon = t.icon;
            const isSelected = selectedTrack === t.id;
            return (
              <div
                key={t.id}
                onClick={() => setSelectedTrack(t.id)}
                className="apple-press"
                style={{
                  background: isSelected ? 'linear-gradient(145deg, var(--bg-card), var(--brand-soft))' : 'var(--bg-card)',
                  border: isSelected ? '2px solid var(--hust-red)' : '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '18px',
                  cursor: 'pointer',
                  transition: 'all 0.2s var(--ease-apple)',
                  boxShadow: isSelected ? 'var(--shadow-hust)' : 'var(--shadow-sm)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    background: isSelected ? 'var(--brand-gradient)' : t.bg,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isSelected ? '#fff' : t.color
                  }}>
                    <Icon size={22} />
                  </div>
                  {isSelected && <CheckCircle size={20} color="var(--hust-red)" />}
                </div>

                <h3 style={{ fontSize: '1.05rem', color: 'var(--text-primary)', marginTop: '14px' }}>
                  {t.title}
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                  {t.sub}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step 2: Set Credit Limits */}
      <div className="glass-panel" style={{
        padding: '18px 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '20px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <Sliders size={20} color="var(--brand-accent)" />
          <div>
            <span style={{ fontWeight: '600', color: 'var(--text-primary)', fontSize: '0.95rem' }}>
              Số tín chỉ tối đa muốn đăng ký: <strong style={{ color: 'var(--brand-accent)', fontSize: '1.15rem' }}>{maxCredits} TC</strong>
            </span>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'block' }}>
              Quy chế HUST: Tối đa 24 TC (Kỳ chính) / 8 TC (Kỳ hè)
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <input
            type="range"
            min="12"
            max="24"
            step="1"
            value={maxCredits}
            onChange={(e) => setMaxCredits(parseInt(e.target.value))}
            style={{ width: '180px', cursor: 'pointer', accentColor: 'var(--hust-red)' }}
          />

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            <input
              type="checkbox"
              checked={isSummer}
              onChange={(e) => setIsSummer(e.target.checked)}
              style={{ accentColor: 'var(--hust-red)', width: '16px', height: '16px' }}
            />
            Đăng ký kỳ hè
          </label>
        </div>
      </div>

      {/* Step 3: Recommended Courses Output */}
      <div className="glass-panel" style={{ padding: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Sparkles size={20} color="var(--brand-accent)" />
              <h3 style={{ fontSize: '1.2rem', color: 'var(--text-primary)' }}>
                Danh sách môn học được đề xuất
              </h3>
            </div>
            {recommendation && (
              <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                {recommendation.advice_note}
              </p>
            )}
          </div>

          {recommendation && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span className="badge badge-success" style={{ fontSize: '0.9rem', padding: '6px 14px' }}>
                Tổng: {recommendation.total_credits_suggested} / {recommendation.max_allowed_credits} TC
              </span>
            </div>
          )}
        </div>

        {loading ? (
          <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            Đang tìm môn học phù hợp...
          </div>
        ) : error ? (
          <div role="alert" style={{ padding: '30px', textAlign: 'center', color: 'var(--danger)' }}>
            {error}
            {tracks === null && (
              <button type="button" className="settings-button" onClick={() => setTracksRetry(value => value + 1)}>
                Thử lại
              </button>
            )}
          </div>
        ) : recommendation?.recommended_courses?.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {recommendation.recommended_courses.map((c, idx) => (
              <div
                key={c.code}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '16px 20px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: 'var(--shadow-sm)',
                  flexWrap: 'wrap',
                  gap: '12px'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, var(--brand-soft), var(--gold-soft))',
                    border: '1px solid var(--gold-border)',
                    color: 'var(--brand-accent)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: '700',
                    fontSize: '0.9rem'
                  }}>
                    {idx + 1}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ color: 'var(--brand-accent)', fontSize: '1.02rem' }}>{c.code}</strong>
                      <span style={{ fontSize: '0.98rem', color: 'var(--text-primary)', fontWeight: '600' }}>{c.name}</span>
                      <span className={c.is_compulsory ? "badge badge-hust" : "badge badge-gold"}>
                        {c.is_compulsory ? "Bắt buộc" : "Tự chọn"}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: '4px' }}>
                      {c.priority_reason} • <span style={{ color: 'var(--brand-accent)' }}>{c.prerequisite_summary}</span>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <span style={{ fontSize: '1.06rem', fontWeight: '800', color: 'var(--success)', fontVariantNumeric: 'tabular-nums' }}>
                    {c.credits} TC
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)' }}>
            Không có môn học nào cần đề xuất hoặc bạn đã hoàn thành hết các môn!
          </div>
        )}
      </div>
    </div>
  );
}
