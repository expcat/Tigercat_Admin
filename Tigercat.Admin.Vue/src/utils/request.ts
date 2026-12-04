export interface ApiResponse<T = any> {
  code: number;
  message: string;
  success: boolean;
  data: T;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: number,
    public readonly data?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const apiRequest = async <T = any>(
  path: string,
  options: RequestInit & { json?: unknown } = {},
): Promise<ApiResponse<T>> => {
  const { headers: optionHeaders, json, ...restOptions } = options;
  const normalizedHeaders = new Headers(optionHeaders);
  const authorization = normalizedHeaders.get('Authorization');
  const requestToken =
    authorization?.replace(/^Bearer\s+/i, '') || normalizedHeaders.get('X-Token');
  if (json !== undefined) {
    restOptions.body = JSON.stringify(json);
    if (restOptions.body !== undefined && !normalizedHeaders.has('Content-Type')) {
      normalizedHeaders.set('Content-Type', 'application/json');
    }
  }
  const response = await fetch(path, { ...restOptions, headers: normalizedHeaders });

  const rawText = await response.text();
  let payload: any = null;
  if (rawText) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }
  }

  if (!response.ok || payload?.success === false) {
    const message =
      payload?.message ||
      payload?.detail ||
      payload?.title ||
      rawText ||
      response.statusText ||
      `请求失败 (${response.status})`;
    const isAuthFlow =
      path === '/api/auth/change-password' || path === '/api/auth/logout';
    if (
      response.status === 401 &&
      requestToken &&
      !isAuthFlow &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(
        new CustomEvent('tigercat:session-expired', {
          detail: { token: requestToken },
        }),
      );
    }
    throw new ApiError(message, response.status, payload?.code, payload?.data);
  }

  return payload as ApiResponse<T>;
};
