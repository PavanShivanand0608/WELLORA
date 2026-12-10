import apiClient from './client'
import type { AdminActivity, AdminFoodItem, AdminUser } from '../types/admin'

export interface Pagination { page: number; limit: number; total: number; totalPages: number }
export interface AdminList<T> { items: T[]; pagination: Pagination }
export interface AdminUserFilters {
  search?: string; role?: 'user' | 'admin'; status?: 'active' | 'disabled' | 'deletion_pending'
  sort?: 'createdAt' | 'fullName' | 'email'; direction?: 'asc' | 'desc'; page?: number; limit?: number
}
export interface AdminFoodFilters {
  search?: string; category?: string; scope?: 'all' | 'shared' | 'user'; sort?: 'asc' | 'desc'; page?: number; limit?: number
}
export type FoodItemInput = Omit<AdminFoodItem, 'publicId' | 'catalogScope'>
export interface AdminSystemHealth {
  backend: { status: string; uptimeSeconds: number }
  mongodb: { status: string }
  postgresql: { configured: boolean; status: string }
  aiService: { configured: boolean; status: string; model: string | null; numClasses: number | null }
  telemetry: { recognitionRequests: string; apiErrorMetrics: string }
  checkedAt: string
}
export interface AdminDashboardData {
  totals: { registeredUsers: number; activeAccounts: number; activeUsers: number | null; activeUsersReason: string }
  foodCatalog: { status: string; totalItems: number | null }
  foodRecognition: { requestsTracked: boolean; totalRequests: number | null }
  recentRegistrations: AdminUser[]
  recentAdministrativeActivity: AdminActivity[]
  services: AdminSystemHealth
}

export async function fetchAdminDashboard(): Promise<AdminDashboardData> {
  const { data } = await apiClient.get<{ dashboard: AdminDashboardData }>('/admin/dashboard')
  return data.dashboard
}
export async function fetchAdminUsers(filters: AdminUserFilters): Promise<AdminList<AdminUser>> {
  const { data } = await apiClient.get<{ users: AdminUser[]; pagination: Pagination }>('/admin/users', { params: filters })
  return { items: data.users, pagination: data.pagination }
}
export async function fetchAdminUser(id: string): Promise<AdminUser> {
  const { data } = await apiClient.get<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(id)}`)
  return data.user
}
export async function updateAdminUserRole(id: string, role: AdminUser['role']): Promise<AdminUser> {
  const { data } = await apiClient.patch<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(id)}/role`, { role })
  return data.user
}
export async function updateAdminUserStatus(id: string, status: 'active' | 'disabled'): Promise<AdminUser> {
  const { data } = await apiClient.patch<{ user: AdminUser }>(`/admin/users/${encodeURIComponent(id)}/status`, { status })
  return data.user
}
export async function deleteAdminUser(id: string, expectedEmail: string): Promise<void> {
  await apiClient.delete(`/admin/users/${encodeURIComponent(id)}`, { data: { expectedEmail, confirmation: 'DELETE' } })
}
export async function fetchAdminFoodItems(filters: AdminFoodFilters): Promise<AdminList<AdminFoodItem>> {
  const { data } = await apiClient.get<{ foodItems: AdminFoodItem[]; pagination: Pagination }>('/admin/food-items', { params: filters })
  return { items: data.foodItems, pagination: data.pagination }
}
export async function createAdminFoodItem(input: FoodItemInput): Promise<AdminFoodItem> {
  const { data } = await apiClient.post<{ foodItem: AdminFoodItem }>('/admin/food-items', input)
  return data.foodItem
}
export async function updateAdminFoodItem(id: string, input: Partial<FoodItemInput>): Promise<AdminFoodItem> {
  const { data } = await apiClient.patch<{ foodItem: AdminFoodItem }>(`/admin/food-items/${encodeURIComponent(id)}`, input)
  return data.foodItem
}
export async function deleteAdminFoodItem(id: string): Promise<void> {
  await apiClient.delete(`/admin/food-items/${encodeURIComponent(id)}`)
}
export async function fetchAdminSystemHealth(): Promise<AdminSystemHealth> {
  const { data } = await apiClient.get<{ health: AdminSystemHealth }>('/admin/system/health')
  return data.health
}
export async function fetchAdminActivity(page = 1, limit = 25): Promise<AdminList<AdminActivity>> {
  const { data } = await apiClient.get<{ activity: AdminActivity[]; pagination: Pagination }>('/admin/activity-logs', { params: { page, limit } })
  return { items: data.activity, pagination: data.pagination }
}
