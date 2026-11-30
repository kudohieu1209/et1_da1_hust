// Local Vite proxies /api on the frontend origin so HttpOnly SameSite cookies
// work with either localhost or 127.0.0.1. Deployments may set an explicit base.
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

/** Phát ra khi backend trả 401 (chưa đăng nhập / phiên hết hạn). App lắng nghe để về màn đăng nhập. */
export const UNAUTHORIZED_EVENT = 'hust:unauthorized';
export const BACKEND_OFFLINE_EVENT = 'hust:backend-offline';
export const BACKEND_ONLINE_EVENT = 'hust:backend-online';

export function isNetworkError(err) {
  if (!err || err.name === 'AbortError') return false;
  if (err instanceof TypeError || err.isNetworkError) return true;
  return /failed to fetch|networkerror|load failed|network request failed|fetch/i.test(String(err.message || ''));
}

export function isBackendUnreachableResponse(response) {
  if (!response) return true;
  if (response.status === 502 || response.status === 503 || response.status === 504) return true;
  if (response.status === 500) {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    // Proxy Vite trả 500 rỗng hoặc text/plain khi backend cổng 8000 không chạy; lỗi FastAPI thật trả JSON.
    return !contentType.includes('application/json');
  }
  return false;
}

export function apiUrl(path) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * fetch kèm cookie phiên đăng nhập (HttpOnly). Mọi lời gọi backend phải đi qua
 * hàm này, nếu không trình duyệt không gửi cookie và backend trả 401.
 */
export async function apiFetch(url, options = {}) {
  let response;
  try {
    response = await fetch(url, { ...options, credentials: 'include' });
  } catch (err) {
    if (err?.name !== 'AbortError') {
      window.dispatchEvent(new Event(BACKEND_OFFLINE_EVENT));
    }
    throw err;
  }
  if (isBackendUnreachableResponse(response)) {
    window.dispatchEvent(new Event(BACKEND_OFFLINE_EVENT));
  } else {
    window.dispatchEvent(new Event(BACKEND_ONLINE_EVENT));
  }
  // Sai mật khẩu ở /api/auth/login cũng là 401 nhưng không phải "hết phiên".
  if (response.status === 401 && !url.includes('/api/auth/')) {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  return response;
}

/** Lấy thông báo lỗi dễ đọc từ phản hồi FastAPI ({detail: string | [...]}). */
export async function readError(response, fallback) {
  try {
    const data = await response.json();
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail) && data.detail[0]?.msg) return data.detail[0].msg;
  } catch {
    // phản hồi không phải JSON
  }
  return fallback;
}
