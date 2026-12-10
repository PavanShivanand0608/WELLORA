export interface AdminUser {
  id: string
  fullName: string
  email: string
  role: 'user' | 'admin'
  status: 'active' | 'disabled' | 'deletion_pending'
  createdAt: string
  updatedAt: string
  profile: { age?: number; gender?: string; heightCm?: number; weightKg?: number; activityLevel?: string }
}

export interface AdminFoodItem {
  publicId: string
  catalogScope: 'shared' | 'user'
  name: string
  category: string
  servingLabel: string
  servingG: number
  calories: number
  proteinG: number
  carbsG: number
  fatG: number
  fiberG: number
  sugarG: number
  sodiumMg: number
}

export interface AdminActivity {
  id: string
  administrator: { id: string; fullName: string; email: string } | null
  action: string
  resourceType: string
  resourceId: string
  metadata: Record<string, string | number | boolean | null>
  createdAt: string
}
