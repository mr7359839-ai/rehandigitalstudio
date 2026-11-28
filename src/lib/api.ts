// Customer and Admin tokens are completely isolated.
// Customer token is backed by sessionStorage so iframe reloads with 3P-cookie blocking preserve customer checkout sessions.
const CUSTOMER_TOKEN_STORAGE_KEY = 'rd_customer_session_token';

let inMemoryCustomerToken: string | null = (() => {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(CUSTOMER_TOKEN_STORAGE_KEY)
      : null;
  } catch {
    return null;
  }
})();
let inMemoryAdminToken: string | null = null;

export function setAuthToken(token: string | null): void {
  inMemoryCustomerToken = token;
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (token) {
        sessionStorage.setItem(CUSTOMER_TOKEN_STORAGE_KEY, token);
      } else {
        sessionStorage.removeItem(CUSTOMER_TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // Ignore storage restriction errors in sandboxed frames
  }
}

export function getAuthToken(): string | null {
  return inMemoryCustomerToken;
}

export function setAdminAuthToken(token: string | null): void {
  inMemoryAdminToken = token;
}

export function getAdminAuthToken(): string | null {
  return inMemoryAdminToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function sendViaXhr<T>(
  url: string,
  method: string,
  headers: Headers,
  body: BodyInit | null | undefined
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url, true);
    xhr.withCredentials = true;

    headers.forEach((value, key) => {
      if (key.toLowerCase() === 'content-type' && typeof FormData !== 'undefined' && body instanceof FormData) {
        return;
      }
      xhr.setRequestHeader(key, value);
    });

    xhr.onload = () => {
      const contentType = xhr.getResponseHeader('content-type') || '';
      let data: { error?: string } | null = null;
      if (contentType.includes('application/json') && xhr.responseText) {
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          data = null;
        }
      }

      if (xhr.status < 200 || xhr.status >= 300) {
        const msg =
          (data && typeof data.error === 'string' && data.error) ||
          `Request failed (${xhr.status || 500})`;
        reject(new ApiError(msg, xhr.status || 500));
        return;
      }

      resolve(data as T);
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          'Network error while communicating with the server. Please check your connection and try again.',
          0
        )
      );
    };

    xhr.ontimeout = () => {
      reject(new ApiError('Request timed out. Please try again.', 408));
    };

    try {
      xhr.send((body as XMLHttpRequestBodyInit) ?? null);
    } catch (err) {
      reject(
        new ApiError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to send request to the server.',
          0
        )
      );
    }
  });
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  const isAdminApi = url.startsWith('/api/admin');
  if (isAdminApi) {
    if (inMemoryAdminToken) {
      headers.set('X-Admin-Authorization', `Bearer ${inMemoryAdminToken}`);
      if (!headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${inMemoryAdminToken}`);
      }
    }
  } else if (inMemoryCustomerToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryCustomerToken}`);
  }

  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const method = (options.method || 'GET').toUpperCase();

  // Always use XMLHttpRequest for FormData uploads so third-party browser extensions
  // that hook window.fetch and crash on multipart FormData bodies cannot break uploads.
  if (isFormData) {
    return sendViaXhr<T>(url, method, headers, options.body);
  }

  try {
    const win =
      typeof window !== 'undefined'
        ? (window as unknown as { __nativeFetch?: typeof window.fetch })
        : undefined;
    const fetchFn = win?.__nativeFetch || fetch;

    const res = await fetchFn(url, {
      ...options,
      headers,
      credentials: 'include',
    });

    const contentType = res.headers.get('content-type') || '';
    let data: { error?: string } | null = null;
    if (contentType.includes('application/json')) {
      try {
        data = await res.json();
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const msg =
        (data && typeof data.error === 'string' && data.error) ||
        `Request failed (${res.status})`;
      throw new ApiError(msg, res.status);
    }

    return data as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    // Fallback to XMLHttpRequest if a browser extension or environment wrapper threw inside fetch()
    return sendViaXhr<T>(url, method, headers, options.body);
  }
}

export function apiFetchBlob(
  url: string,
  options: { isAdmin?: boolean } = {}
): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.withCredentials = true;
    xhr.responseType = 'blob';
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');

    const isAdminApi = options.isAdmin ?? url.startsWith('/api/admin');
    if (isAdminApi) {
      if (inMemoryAdminToken) {
        xhr.setRequestHeader('X-Admin-Authorization', `Bearer ${inMemoryAdminToken}`);
        xhr.setRequestHeader('Authorization', `Bearer ${inMemoryAdminToken}`);
      }
    } else if (inMemoryCustomerToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${inMemoryCustomerToken}`);
    }

    xhr.onload = () => {
      const responseBlob = xhr.response as Blob | null;
      if (xhr.status >= 200 && xhr.status < 300 && responseBlob) {
        resolve(responseBlob);
        return;
      }

      if (responseBlob && responseBlob.type.includes('application/json')) {
        responseBlob
          .text()
          .then((text) => {
            let msg = `Download failed (${xhr.status || 403})`;
            try {
              const parsed = JSON.parse(text) as { error?: string };
              if (parsed?.error) msg = parsed.error;
            } catch {
              // ignore JSON parse error
            }
            reject(new ApiError(msg, xhr.status || 403));
          })
          .catch(() => {
            reject(new ApiError(`Download failed (${xhr.status || 403})`, xhr.status || 403));
          });
        return;
      }

      reject(new ApiError(`Download failed (${xhr.status || 403})`, xhr.status || 403));
    };

    xhr.onerror = () => {
      reject(
        new ApiError(
          'Network error while downloading file. Please check your connection and try again.',
          0
        )
      );
    };

    xhr.send();
  });
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}
