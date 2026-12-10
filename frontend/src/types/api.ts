/** Mirrors com.queueguard.common.dto.ApiResponse */
export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  timestamp: number;
}
