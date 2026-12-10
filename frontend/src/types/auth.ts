export interface AuthenticatedUser {
  id: string
  fullName: string
  email: string
  role: 'user' | 'admin'
  createdAt: string
  profile: {
    age?: number
    gender?: string
    heightCm?: number
    weightKg?: number
    activityLevel?: 'LOW' | 'MODERATE' | 'HIGH' | 'SEDENTARY' | 'LIGHTLY_ACTIVE' | 'MODERATELY_ACTIVE' | 'VERY_ACTIVE' | 'EXTRA_ACTIVE'
  }
}

export interface RegisterCredentials {
  fullName: string
  email: string
  password: string
  confirmPassword: string
}

export interface FirstAdminSetupStatus {
  setupConfigured: boolean
  setupCompleted: boolean
  setupInProgress: boolean
  setupAvailable: boolean
  message: string
}

export interface LoginCredentials {
  email: string
  password: string
}
