const TOKEN_KEY = 'villa_brokerage_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const method = String(options.method || 'GET').toUpperCase();
  const doFetch = () => fetch(path, { ...options, headers });

  let res: Response;
  try {
    res = await doFetch();
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    if (method === 'GET') {
      try {
        await new Promise((r) => setTimeout(r, 300));
        res = await doFetch();
      } catch (retryErr: any) {
        if (retryErr?.name === 'AbortError') throw retryErr;
        throw new Error('تعذر الاتصال بالخادم — يرجى التحقق من تشغيل الخادم أو اتصال الإنترنت');
      }
    } else {
      throw new Error('تعذر الاتصال بالخادم — يرجى التحقق من تشغيل الخادم أو اتصال الإنترنت');
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.error || 'حدث خطأ في الاتصال بالخادم');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
