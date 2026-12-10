import { apiClient, unwrapApiResponse } from '@/api/client';
import type { ApiResponse } from '@/types/api';
import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UserResponse,
} from '@/types/auth';

export const authApi = {
  async register(req: RegisterRequest): Promise<AuthResponse> {
    const res = await apiClient.post<ApiResponse<AuthResponse>>(
      '/api/auth/register',
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async login(req: LoginRequest): Promise<AuthResponse> {
    const res = await apiClient.post<ApiResponse<AuthResponse>>(
      '/api/auth/login',
      req,
    );
    return unwrapApiResponse(res.data);
  },

  async me(): Promise<UserResponse> {
    const res = await apiClient.get<ApiResponse<UserResponse>>('/api/auth/me');
    return unwrapApiResponse(res.data);
  },
};
