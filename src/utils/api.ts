const rawApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
const isUnsafeProdBase =
  import.meta.env.PROD &&
  /^https?:\/\/(localhost|127\.0\.0\.1|.*-.*\.run\.app)(:\d+)?$/i.test(rawApiBase);

export const API_BASE_URL = isUnsafeProdBase ? '' : rawApiBase;

export function buildApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers || {});
  if (!(rest.body instanceof FormData) && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(buildApiUrl(url), {
    ...rest,
    headers: mergedHeaders,
  });

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await response.json();
    if (!response.ok) {
      throw new ApiError(data?.error || `Request failed (${response.status})`, response.status);
    }
    return data as T;
  }

  if (!response.ok) {
    const text = await response.text();
    throw new ApiError(text || `Request failed (${response.status})`, response.status);
  }

  return undefined as T;
}

export function formatINR(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function formatPaymentStatusLabel(status: string): string {
  switch (status) {
    case 'awaiting_payment':
      return 'Awaiting Payment';
    case 'payment_submitted':
      return 'Payment Submitted';
    case 'under_verification':
      return 'Under Verification';
    case 'payment_verified':
      return 'Payment Verified';
    case 'payment_rejected':
      return 'Payment Rejected';
    default:
      return status;
  }
}

export function formatRegistrationStatusLabel(status: string): string {
  switch (status) {
    case 'pending_approval':
      return 'Pending Approval';
    case 'approved':
      return 'Approved';
    case 'rejected':
      return 'Rejected';
    case 'disqualified':
      return 'Disqualified';
    default:
      return status;
  }
}
