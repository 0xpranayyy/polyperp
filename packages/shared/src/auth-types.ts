import type { User, UserSettings, UserProfile } from './types';

export interface SignupRequest {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  user: UserProfile;
  token: string;
  apiKey?: string;
  apiSecret?: string;
}

export interface UpdateProfileRequest {
  displayName?: string;
  bio?: string;
  region?: string;
}

export interface UpdateSettingsRequest {
  settings: Partial<UserSettings>;
}

export interface AlgoBot {
  id: string;
  userId: string;
  name: string;
  type: 'grid' | 'dca' | 'twap';
  marketId: string;
  config: Record<string, unknown>;
  status: 'active' | 'paused' | 'stopped';
  pnl: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAlgoBotRequest {
  name: string;
  type: 'grid' | 'dca' | 'twap';
  marketId: string;
  config: Record<string, unknown>;
}
