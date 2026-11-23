import React, { useEffect, useState } from 'react';
import { apiFetch, apiUrl } from '../../api';
import { buildStudentSummary } from './studentSummary';
import ProfileBanner from './profile/ProfileBanner';
import StudentInfoCard from './profile/StudentInfoCard';
import StudentCodes from './profile/StudentCodes';
import './profile/profile.css';

const DEFAULT_PROGRAMS = [
  { code: 'ET1', name: 'Kỹ thuật Điện tử - Viễn thông', faculty: 'Trường Điện - Điện tử' },
  { code: 'ET2', name: 'Kỹ thuật Y sinh', faculty: 'Trường Điện - Điện tử' },
  { code: 'EE1', name: 'Kỹ thuật điện', faculty: 'Trường Điện - Điện tử' },
  { code: 'EE2', name: 'Kỹ thuật Điều khiển - Tự động hóa', faculty: 'Trường Điện - Điện tử' },
  { code: 'ME1', name: 'Kỹ thuật Cơ điện tử', faculty: 'Trường Cơ khí' },
  { code: 'BF1', name: 'Kỹ thuật Sinh học', faculty: 'Trường Hóa và Khoa học sự sống' },
  { code: 'BF2', name: 'Kỹ thuật Thực phẩm', faculty: 'Trường Hóa và Khoa học sự sống' },
  { code: 'BF-E19', name: 'Kỹ thuật sinh học (Chương trình tiên tiến)', faculty: 'Trường Hóa và Khoa học sự sống' },
  { code: 'EV1', name: 'Kỹ thuật Môi trường', faculty: 'Trường Hóa và Khoa học sự sống' },
  { code: 'EV2', name: 'Quản lý Tài nguyên và Môi trường', faculty: 'Trường Hóa và Khoa học sự sống' },
  { code: 'ED2', name: 'Công nghệ giáo dục', faculty: 'Khoa Khoa học và Công nghệ Giáo dục' },
  { code: 'FL2', name: 'Tiếng Anh Chuyên nghiệp Quốc tế', faculty: 'Khoa Ngoại ngữ' },
  { code: 'FL3', name: 'Tiếng Trung Khoa học và Công nghệ', faculty: 'Khoa Ngoại ngữ' },
  { code: 'MS1', name: 'Kỹ thuật Vật liệu', faculty: 'Trường Vật liệu' },
  { code: 'TE-EP', name: 'Cơ khí hàng không (Chương trình Việt - Pháp PFIEV)', faculty: 'Trường Cơ khí' },
];

async function readErrorDetail(response, fallback) {
  try {
    const body = await response.json();
    if (typeof body.detail === 'string') return body.detail;
    if (Array.isArray(body.detail)) return body.detail.map((item) => item.msg).join('; ');
  } catch {
    // Phản hồi không phải JSON: dùng thông báo mặc định.
  }
  return fallback;
}

export default function ProfileSettings({
  studentProfile,
  auditData,
  language,
  onProfileUpdated,
  onShowToast,
}) {
  const t = (vi, en) => (language === 'vi' ? vi : en);
  const summary = buildStudentSummary(studentProfile, auditData);
  const [avatar, setAvatar] = useState(summary.avatar);
  const [availablePrograms, setAvailablePrograms] = useState([]);
  const [status, setStatus] = useState({ state: 'idle', message: '' });

  useEffect(() => {
    let cancelled = false;
    apiFetch(apiUrl('/api/programs?supported_only=true'))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.programs?.length) {
          setAvailablePrograms(data.programs);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const fresh = buildStudentSummary(studentProfile, auditData);
    setAvatar(fresh.avatar);
    setStatus({ state: 'idle', message: '' });
  }, [studentProfile, auditData]);

  const submitPatch = async (patch) => {
    setStatus({ state: 'saving', message: '' });
    try {
      const response = await apiFetch(apiUrl('/api/student/profile/update'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        const message = await readErrorDetail(response, t('Không lưu được hồ sơ.', 'Could not save the profile.'));
        setStatus({ state: 'error', message });
        return false;
      }
      onProfileUpdated?.(await response.json());
      setStatus({ state: 'idle', message: '' });
      onShowToast?.(t('Đã lưu hồ sơ', 'Profile saved'));
      return true;
    } catch {
      setStatus({ state: 'error', message: t('Không kết nối được máy chủ.', 'Could not reach the server.') });
      return false;
    }
  };

  const handleAvatarChange = async (nextAvatar) => {
    setAvatar(nextAvatar);
    const patch = {};
    if (nextAvatar.url !== summary.avatar.url) patch.avatar_url = nextAvatar.url;
    if (nextAvatar.emoji !== summary.avatar.emoji) patch.avatar_emoji = nextAvatar.emoji;
    if (nextAvatar.gradient !== summary.avatar.gradient) patch.avatar_gradient = nextAvatar.gradient;
    if (Object.keys(patch).length > 0) {
      await submitPatch(patch);
    }
  };

  const programList = availablePrograms.length > 0
    ? availablePrograms.map((p) => {
        const code = p.admission_code || p.code;
        const fallback = DEFAULT_PROGRAMS.find((d) => d.code === code);
        return { code, name: p.name, faculty: p.faculty || fallback?.faculty || '' };
      })
    : DEFAULT_PROGRAMS;

  const programCode = summary.programCode || 'ET1';
  const currentProgram =
    programList.find((p) => p.code === programCode) ||
    DEFAULT_PROGRAMS.find((p) => p.code === programCode);
  const resolvedFaculty = summary.faculty || currentProgram?.faculty || '';

  return (
    <div className="profile-ehust">
      <ProfileBanner
        summary={summary}
        name={summary.name}
        avatar={avatar}
        language={language}
        onAvatarChange={handleAvatarChange}
        onError={(message) => setStatus({ state: 'error', message })}
      />

      {status.state === 'error' && status.message && (
        <p className="settings-status is-error" role="alert">{status.message}</p>
      )}

      <StudentInfoCard
        summary={summary}
        faculty={resolvedFaculty}
        programName={currentProgram?.name || summary.programName}
        language={language}
      />

      <StudentCodes studentId={summary.studentId} language={language} />
    </div>
  );
}
