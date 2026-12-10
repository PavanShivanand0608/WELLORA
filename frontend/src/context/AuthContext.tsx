import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import apiClient, { ApiRequestError, clearApiCsrfToken, initializeCsrf } from '../api/client'
import type { AuthenticatedUser, FirstAdminSetupStatus, LoginCredentials, RegisterCredentials } from '../types/auth'

interface AuthContextValue {
  user: AuthenticatedUser | null
  isLoading: boolean
  login: (credentials: LoginCredentials) => Promise<AuthenticatedUser>
  adminLogin: (credentials: LoginCredentials) => Promise<AuthenticatedUser>
  register: (credentials: RegisterCredentials) => Promise<void>
  setupFirstAdmin: (credentials: RegisterCredentials, setupSecret: string) => Promise<void>
  getFirstAdminSetupStatus: () => Promise<FirstAdminSetupStatus>
  logout: () => Promise<void>
  requestPasswordReset: (email: string) => Promise<string>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<AuthenticatedUser | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true
    async function restoreSession() {
      try {
        await initializeCsrf()
        const response = await apiClient.get<{ user: AuthenticatedUser }>('/auth/me')
        if (active) setUser(response.data.user)
      } catch {
        if (active) setUser(null)
      } finally {
        if (active) setIsLoading(false)
      }
    }
    void restoreSession()
    return () => { active = false }
  }, [])

  const login = useCallback(async (credentials: LoginCredentials) => {
    await initializeCsrf()
    const response = await apiClient.post<{ user: AuthenticatedUser }>('/auth/login', credentials)
    if (response.data.user.role !== 'user') {
      try {
        await apiClient.post('/auth/logout')
      } finally {
        setUser(null)
        clearApiCsrfToken()
        queryClient.clear()
      }
      throw new ApiRequestError('Administrator accounts must sign in through the administrator login page.', {
        status: 403,
        code: 'USER_ACCESS_REQUIRED',
      })
    }
    queryClient.clear()
    setUser(response.data.user)
    return response.data.user
  }, [queryClient])

  const adminLogin = useCallback(async (credentials: LoginCredentials) => {
    await initializeCsrf()
    const response = await apiClient.post<{ user: AuthenticatedUser }>('/auth/admin-login', credentials)
    if (response.data.user.role !== 'admin') {
      try {
        await apiClient.post('/auth/logout')
      } finally {
        setUser(null)
        clearApiCsrfToken()
        queryClient.clear()
      }
      throw new ApiRequestError('This account is not authorized to access the administrator portal.', {
        status: 403,
        code: 'ADMIN_ACCESS_REQUIRED',
      })
    }
    queryClient.clear()
    setUser(response.data.user)
    return response.data.user
  }, [queryClient])

  const register = useCallback(async (credentials: RegisterCredentials) => {
    await initializeCsrf()
    await apiClient.post<{ message: string }>('/auth/register', credentials)
  }, [])

  const setupFirstAdmin = useCallback(async (credentials: RegisterCredentials, setupSecret: string) => {
    await initializeCsrf()
    await apiClient.post<{ message: string }>('/auth/first-admin', credentials, {
      headers: { 'X-Admin-Setup-Secret': setupSecret },
    })
  }, [])

  const getFirstAdminSetupStatus = useCallback(async () => {
    const response = await apiClient.get<FirstAdminSetupStatus>('/auth/first-admin')
    return response.data
  }, [])

  const logout = useCallback(async () => {
    try {
      await initializeCsrf()
      await apiClient.post('/auth/logout')
    } finally {
      setUser(null)
      clearApiCsrfToken()
      queryClient.clear()
    }
  }, [queryClient])

  const requestPasswordReset = useCallback(async (email: string) => {
    await initializeCsrf()
    const response = await apiClient.post<{ message: string }>('/auth/password/forgot', { email })
    return response.data.message
  }, [])

  const value = useMemo(() => ({ user, isLoading, login, adminLogin, register, setupFirstAdmin, getFirstAdminSetupStatus, logout, requestPasswordReset }), [
    user, isLoading, login, adminLogin, register, setupFirstAdmin, getFirstAdminSetupStatus, logout, requestPasswordReset,
  ])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used within an AuthProvider')
  return value
}
