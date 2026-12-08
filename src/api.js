export const API_BASE = 'https://kamplio.com';

export function getToken() {
  try { return localStorage.getItem('kmp_token') || ''; } catch { return ''; }
}

export function setToken(t) {
  try {
    if (t) localStorage.setItem('kmp_token', t);
    else localStorage.removeItem('kmp_token');
  } catch {}
}

export function mediaUrl(u) {
  if (!u) return '';
  if (u.startsWith('http://') || u.startsWith('https://') || u.startsWith('data:') || u.startsWith('blob:')) return u;
  return API_BASE + (u.startsWith('/') ? u : '/' + u);
}

export function toRelativeMediaPath(u) {
  if (!u) return '';
  let s = u.trim();
  if (s.startsWith(API_BASE)) s = s.slice(API_BASE.length);
  s = s.replace(/^\/+/, '');
  return (s.startsWith('static/') || s.startsWith('uploads/')) ? s : '';
}

export async function fetchProtectedBlob(rawUrl) {
  const rel = toRelativeMediaPath(rawUrl);
  if (!rel) throw new Error('Önbelleğe alınamayan adres.');
  const token = getToken();
  const res = await fetch(`${API_BASE}/api/v1/media?path=${encodeURIComponent(rel)}`, {
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  if (!res.ok) throw new Error('Dosya indirilemedi.');
  const blob = await res.blob();
  return { blob, mime: res.headers.get('content-type') || blob.type || 'application/octet-stream' };
}

export function compressImageFile(file, maxW = 1080, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Görsel işlenemedi.'));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export async function apiReq(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) headers['Authorization'] = 'Bearer ' + token;

  const res = await fetch(API_BASE + '/api/v1' + path, {
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({ ok: false, error: 'Sunucu yanıtı okunamadı.' }));
  if (res.status === 401) {
    const err = new Error(data.error || 'Oturum süresi doldu.');
    err.status = 401;
    throw err;
  }
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || 'İşlem başarısız.');
  }
  return data;
}
