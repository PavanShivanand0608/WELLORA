export const nullableNutrientColumns = [
  ['vitaminA_ug', 'vitamin_a_ug'], ['vitaminB1_mg', 'vitamin_b1_mg'],
  ['vitaminB2_mg', 'vitamin_b2_mg'], ['vitaminB3_mg', 'vitamin_b3_mg'],
  ['vitaminB5_mg', 'vitamin_b5_mg'], ['vitaminB6_mg', 'vitamin_b6_mg'],
  ['vitaminB7_ug', 'vitamin_b7_ug'], ['vitaminB9_ug', 'vitamin_b9_ug'],
  ['vitaminB12_ug', 'vitamin_b12_ug'], ['vitaminC_mg', 'vitamin_c_mg'],
  ['vitaminD_ug', 'vitamin_d_ug'], ['vitaminE_mg', 'vitamin_e_mg'],
  ['vitaminK_ug', 'vitamin_k_ug'], ['calcium_mg', 'calcium_mg'],
  ['iron_mg', 'iron_mg'], ['magnesium_mg', 'magnesium_mg'],
  ['potassium_mg', 'potassium_mg'], ['zinc_mg', 'zinc_mg'],
  ['phosphorus_mg', 'phosphorus_mg'], ['selenium_ug', 'selenium_ug'],
  ['copper_mg', 'copper_mg'], ['manganese_mg', 'manganese_mg'],
  ['cholesterol_mg', 'cholesterol_mg'], ['water_g', 'water_g'],
] as const

export type NullableNutrientKey = typeof nullableNutrientColumns[number][0]
export type NullableNutrients = Partial<Record<NullableNutrientKey, number | null>>

export interface NutritionSource {
  status: 'UNKNOWN' | 'USER_ENTERED' | 'VERIFIED_SOURCE' | 'LLM_ESTIMATED'
  name: string | null
  url: string | null
  license: string | null
  checkedAt: string | null
  provider?: string | null
  model?: string | null
  assumptions?: string[] | null
  uncertaintyNote?: string | null
  estimatedAt?: string | null
}

export function mapNullableNutrients(row: Record<string, unknown>): Record<NullableNutrientKey, number | null> {
  return Object.fromEntries(nullableNutrientColumns.map(([field, column]) => {
    const value = row[column]
    return [field, value === null || value === undefined ? null : Number(value)]
  })) as Record<NullableNutrientKey, number | null>
}

export function mapNutritionSource(row: Record<string, unknown>): NutritionSource {
  const checkedAt = row.nutrition_source_checked_at
  return {
    status: row.nutrition_data_status === 'VERIFIED_SOURCE' || row.nutrition_data_status === 'USER_ENTERED' || row.nutrition_data_status === 'LLM_ESTIMATED'
      ? row.nutrition_data_status
      : 'UNKNOWN',
    name: typeof row.nutrition_source_name === 'string' ? row.nutrition_source_name : null,
    url: typeof row.nutrition_source_url === 'string' ? row.nutrition_source_url : null,
    license: typeof row.nutrition_source_license === 'string' ? row.nutrition_source_license : null,
    checkedAt: checkedAt == null ? null : new Date(checkedAt as string | Date).toISOString(),
    ...(row.nutrition_estimate_provider == null ? {} : { provider: String(row.nutrition_estimate_provider) }),
    ...(row.nutrition_estimate_model == null ? {} : { model: String(row.nutrition_estimate_model) }),
    ...(row.nutrition_estimate_assumptions == null ? {} : { assumptions: row.nutrition_estimate_assumptions as string[] }),
    ...(row.nutrition_estimate_uncertainty_note == null ? {} : { uncertaintyNote: String(row.nutrition_estimate_uncertainty_note) }),
    ...(row.nutrition_estimated_at == null ? {} : { estimatedAt: new Date(row.nutrition_estimated_at as string | Date).toISOString() }),
  }
}
