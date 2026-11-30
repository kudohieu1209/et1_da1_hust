import { useEffect, useState } from 'react';
import { apiFetch, apiUrl } from '../../api';

/**
 * Ngành có CTĐT đã kiểm chứng (/api/programs?supported_only=true), dạng
 * { code, name }. Luôn chứa ngành hiện tại để ô chọn không bị trống khi chưa tải.
 */
export function useSupportedPrograms(currentCode, currentName) {
  const fallback = currentCode ? [{ code: currentCode, name: currentName || currentCode }] : [];
  const [programs, setPrograms] = useState(fallback);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await apiFetch(apiUrl('/api/programs?supported_only=true'));
        if (!response.ok) return;
        const data = await response.json();
        const loaded = (data.programs || [])
          .map((program) => ({ code: program.admission_code, name: program.name }))
          .filter((program) => program.code)
          .sort((a, b) => a.code.localeCompare(b.code));
        if (cancelled || !loaded.length) return;
        if (currentCode && !loaded.some((program) => program.code === currentCode)) {
          loaded.unshift({ code: currentCode, name: currentName || currentCode });
        }
        setPrograms(loaded);
      } catch {
        // Giữ danh sách dự phòng; backend vẫn kiểm tra lại khi lưu.
      }
    })();
    return () => { cancelled = true; };
    // Chỉ tải một lần cho mỗi lần mở tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return programs;
}
