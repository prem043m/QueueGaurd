import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type { ApiResponse } from '@/types/api';

/**
 * In-memory JWT storage only (no localStorage or sessionStorage).
 * Page reloads clear the token and require re-authentication.
 */
let accessToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function clearAccessToken(): void {
  accessToken = null;
}

export function registerUnauthorizedHandler(handler: () => void): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly isForbidden: boolean;
  readonly isUnauthorized: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.isForbidden = status === 403;
    this.isUnauthorized = status === 401;
  }
}

export const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '',
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

const AUTH_CREDENTIALS_PATHS = ['/api/auth/login', '/api/auth/register'];

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiResponse<unknown>>) => {
    const status = error.response?.status ?? 0;
    const requestUrl = error.config?.url ?? '';
    const isCredentialsEndpoint = AUTH_CREDENTIALS_PATHS.some((p) =>
      requestUrl.endsWith(p),
    );

    if (status === 401 && !isCredentialsEndpoint) {
      clearAccessToken();
      unauthorizedHandler?.();
    }

    const backendMessage = error.response?.data?.message;
    const message =
      backendMessage ||
      (status === 0
        ? 'Network error: unable to reach API Gateway'
        : error.message || `Request failed with status ${status}`);

    return Promise.reject(new ApiError(message, status));
  },
);

export function unwrapApiResponse<T>(payload: ApiResponse<T>): T {
  if (!payload.success) {
    throw new ApiError(payload.message || 'Request failed', 400);
  }
  return payload.data;
}
