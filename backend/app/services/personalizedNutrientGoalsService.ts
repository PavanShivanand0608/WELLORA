import mongoose from 'mongoose'
import { User, UserGoalSnapshot, UserSettings } from '../models/index.js'
import { calculateAgeFromDateOfBirth, calculateHealthEstimate, type ActivityLevel, type EquationSex, type GoalType } from './healthEstimate.js'

export const REFERENCE_STANDARD = 'ICMR-NIN 2020 / 2024 Dietary Guidelines for Indians'
export const REFERENCE_VERSION = 'icmr-nin-2020-v1'

export type NutrientKey =
  | 'calories'
  | 'proteinG'
  | 'carbsG'
  | 'fatG'
  | 'saturatedFatG'
  | 'addedSugarsG'
  | 'fiberG'
  | 'sodiumMg'
  | 'potassium_mg'
  | 'calcium_mg'
  | 'iron_mg'
  | 'magnesium_mg'
  | 'zinc_mg'
  | 'vitaminA_ug'
  | 'vitaminC_mg'
  | 'vitaminD_ug'
  | 'vitaminE_mg'
  | 'vitaminB12_ug'
  | 'vitaminB9_ug'
  | 'cholesterol_mg'

export interface PersonalizedNutrientGoal {
  key: NutrientKey
  name: string
  dailyTarget: number | null
  unit: string
  referenceType: 'RDA' | 'AI' | 'ENERGY_TARGET' | 'UPPER_LIMIT_ONLY'
  upperLimit: number | null
  source: string
  availability: 'AVAILABLE' | 'UNAVAILABLE' | 'SAFETY_REVIEW'
  note: string | null
}

export interface PersonalizedNutrientGoalsInput {
  age?: number | null
  sexForEquation?: EquationSex | null
  heightCm?: number | null
  weightKg?: number | null
  activityLevel?: ActivityLevel | null
  goalType?: GoalType | null
  pregnancyStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
  relevantConditionStatus?: 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | null
  foodStyle?: string | null
  dietaryPreferences?: string[]
  configuredGoals?: {
    calories?: number | null
    proteinG?: number | null
    carbsG?: number | null
    fatG?: number | null
    fiberG?: number | null
  } | null
}

export interface PersonalizedNutrientGoalsResult {
  referenceStandard: string
  referenceVersion: string
  calculationMethod: string
  medicalDisclaimer: string | null
  assessmentInputs: Record<string, unknown>
  goals: PersonalizedNutrientGoal[]
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function todayDateKeyInTimezone(timezone: string, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now)
    const y = parts.find((p) => p.type === 'year')?.value
    const m = parts.find((p) => p.type === 'month')?.value
    const d = parts.find((p) => p.type === 'day')?.value
    if (y && m && d) return `${y}-${m}-${d}`
  } catch { /* fallback to UTC */ }
  return now.toISOString().slice(0, 10)
}

/**
 * Computes personalized daily targets and upper tolerable limits across all 20
 * tracked nutrients using ICMR-NIN 2020/2024 standards and Mifflin-St Jeor energy.
 */
export function calculatePersonalizedNutrientGoals(input: PersonalizedNutrientGoalsInput): PersonalizedNutrientGoalsResult {
  const estimate = calculateHealthEstimate({
    age: input.age,
    sexForEquation: input.sexForEquation,
    heightCm: input.heightCm,
    weightKg: input.weightKg,
    activityLevel: input.activityLevel,
    pregnancyStatus: input.pregnancyStatus,
    relevantConditionStatus: input.relevantConditionStatus,
    goalType: input.goalType,
  })

  const sex = input.sexForEquation === 'FEMALE' || input.sexForEquation === 'MALE' ? input.sexForEquation : null
  const isPregnant = sex === 'FEMALE' && input.pregnancyStatus === 'YES'
  const hasMedicalCondition = input.relevantConditionStatus === 'YES'
  const hasSafetyReview = input.pregnancyStatus === 'YES' || input.relevantConditionStatus === 'YES'

  const medicalDisclaimer = hasMedicalCondition
    ? 'Standard reference targets may not apply when a medical condition requires therapeutic nutrition. Consult a qualified clinician or registered dietitian.'
    : isPregnant
      ? 'Pregnancy increases several micronutrient requirements; confirm individualized targets with your prenatal healthcare provider.'
      : null

  const energyTarget = input.configuredGoals?.calories ?? estimate.dailyCalorieTargetKcal ?? null
  const availForDemographics: PersonalizedNutrientGoal['availability'] = hasMedicalCondition
    ? 'SAFETY_REVIEW'
    : sex && typeof input.age === 'number' && input.age >= 19
      ? 'AVAILABLE'
      : 'UNAVAILABLE'

  const unavailableNote = hasMedicalCondition
    ? 'Standard population target is shown for reference only; medical review is advised.'
    : 'Complete age (19+ years) and sex in your health assessment to personalize this target.'

  // ICMR-NIN 2020 Protein RDA: 0.83 g/kg/day (plus +9.5g/+22g pregnancy), or higher if energy split demands it
  const weightKg = typeof input.weightKg === 'number' && input.weightKg > 0 ? input.weightKg : null
  const rdaProtein = weightKg !== null
    ? Math.round(weightKg * 0.83 + (isPregnant ? 15 : 0))
    : null
  const energyProtein = energyTarget !== null ? Math.round((energyTarget * 0.2) / 4) : null
  const proteinTarget = input.configuredGoals?.proteinG
    ?? (rdaProtein !== null && energyProtein !== null ? Math.max(rdaProtein, energyProtein) : energyProtein ?? rdaProtein)

  const carbsTarget = input.configuredGoals?.carbsG
    ?? (energyTarget !== null ? Math.max(130, Math.round((energyTarget * 0.5) / 4)) : (availForDemographics === 'AVAILABLE' ? 130 : null))

  const fatTarget = input.configuredGoals?.fatG
    ?? (energyTarget !== null ? Math.round((energyTarget * 0.3) / 9) : null)

  const fiberTarget = input.configuredGoals?.fiberG
    ?? (energyTarget !== null ? Math.max(25, Math.round((energyTarget / 1000) * 14)) : (sex ? (sex === 'MALE' ? 38 : 25) : null))

  const satFatUl = energyTarget !== null ? round1((energyTarget * 0.1) / 9) : 22
  const addedSugarUl = energyTarget !== null ? Math.min(30, round1((energyTarget * 0.05) / 4)) : 25

  const goals: PersonalizedNutrientGoal[] = [
    {
      key: 'calories',
      name: 'Calories',
      dailyTarget: energyTarget,
      unit: 'kcal',
      referenceType: 'ENERGY_TARGET',
      upperLimit: null,
      source: input.configuredGoals?.calories ? 'User configured goal' : 'Mifflin–St Jeor + Activity & Goal',
      availability: energyTarget !== null ? (hasSafetyReview ? 'SAFETY_REVIEW' : 'AVAILABLE') : (hasSafetyReview ? 'SAFETY_REVIEW' : 'UNAVAILABLE'),
      note: energyTarget !== null ? estimate.explanation : unavailableNote,
    },
    {
      key: 'proteinG',
      name: 'Protein',
      dailyTarget: proteinTarget,
      unit: 'g',
      referenceType: 'RDA',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (0.83 g/kg/d RDA / 20% energy)`,
      availability: proteinTarget !== null ? (hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE') : 'UNAVAILABLE',
      note: proteinTarget !== null ? null : 'Complete weight or energy target to calculate protein goal.',
    },
    {
      key: 'carbsG',
      name: 'Carbohydrates',
      dailyTarget: carbsTarget,
      unit: 'g',
      referenceType: 'RDA',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (min 130 g RDA / 50% energy)`,
      availability: carbsTarget !== null ? (hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE') : 'UNAVAILABLE',
      note: carbsTarget !== null ? null : unavailableNote,
    },
    {
      key: 'fatG',
      name: 'Total fat',
      dailyTarget: fatTarget,
      unit: 'g',
      referenceType: 'AI',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (25–30% daily energy)`,
      availability: fatTarget !== null ? (hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE') : 'UNAVAILABLE',
      note: fatTarget !== null ? null : 'Complete health assessment to calculate fat target.',
    },
    {
      key: 'saturatedFatG',
      name: 'Saturated fat',
      dailyTarget: null,
      unit: 'g',
      referenceType: 'UPPER_LIMIT_ONLY',
      upperLimit: satFatUl,
      source: `${REFERENCE_STANDARD} (<10% of daily energy)`,
      availability: hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE',
      note: `Keep below ${satFatUl} g/day.`,
    },
    {
      key: 'addedSugarsG',
      name: 'Added sugars',
      dailyTarget: null,
      unit: 'g',
      referenceType: 'UPPER_LIMIT_ONLY',
      upperLimit: addedSugarUl,
      source: 'ICMR-NIN 2024 / WHO (<5% energy, max 25–30 g/day)',
      availability: hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE',
      note: `Keep below ${addedSugarUl} g/day.`,
    },
    {
      key: 'fiberG',
      name: 'Dietary fibre',
      dailyTarget: fiberTarget,
      unit: 'g',
      referenceType: 'AI',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (14 g / 1000 kcal, min 25 g)`,
      availability: fiberTarget !== null ? (hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE') : 'UNAVAILABLE',
      note: fiberTarget !== null ? null : unavailableNote,
    },
    {
      key: 'sodiumMg',
      name: 'Sodium',
      dailyTarget: 2000,
      unit: 'mg',
      referenceType: 'AI',
      upperLimit: 2000,
      source: `${REFERENCE_STANDARD} (2000 mg/day safe limit)`,
      availability: hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE',
      note: 'Do not exceed 2,000 mg/day (~5 g salt).',
    },
    {
      key: 'potassium_mg',
      name: 'Potassium',
      dailyTarget: 3500,
      unit: 'mg',
      referenceType: 'AI',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (3500 mg/day AI)`,
      availability: hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE',
      note: null,
    },
    {
      key: 'calcium_mg',
      name: 'Calcium',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 1000 : 1000),
      unit: 'mg',
      referenceType: 'RDA',
      upperLimit: 2500,
      source: `${REFERENCE_STANDARD} (1000 mg/day adult RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'iron_mg',
      name: 'Iron',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 27 : sex === 'FEMALE' ? 29 : 19),
      unit: 'mg',
      referenceType: 'RDA',
      upperLimit: 45,
      source: `${REFERENCE_STANDARD} (${isPregnant ? '27 mg pregnancy' : sex === 'FEMALE' ? '29 mg adult female' : '19 mg adult male'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'magnesium_mg',
      name: 'Magnesium',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 440 : sex === 'FEMALE' ? 370 : 440),
      unit: 'mg',
      referenceType: 'RDA',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (${sex === 'FEMALE' && !isPregnant ? '370 mg female' : '440 mg'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'zinc_mg',
      name: 'Zinc',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 14.5 : sex === 'FEMALE' ? 13.2 : 17),
      unit: 'mg',
      referenceType: 'RDA',
      upperLimit: 40,
      source: `${REFERENCE_STANDARD} (${isPregnant ? '14.5 mg pregnancy' : sex === 'FEMALE' ? '13.2 mg female' : '17 mg male'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'vitaminA_ug',
      name: 'Vitamin A',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 900 : sex === 'FEMALE' ? 840 : 1000),
      unit: 'µg',
      referenceType: 'RDA',
      upperLimit: 3000,
      source: `${REFERENCE_STANDARD} (${isPregnant ? '900 µg pregnancy' : sex === 'FEMALE' ? '840 µg female' : '1000 µg male'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'vitaminC_mg',
      name: 'Vitamin C',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 80 : sex === 'FEMALE' ? 65 : 80),
      unit: 'mg',
      referenceType: 'RDA',
      upperLimit: 2000,
      source: `${REFERENCE_STANDARD} (${sex === 'FEMALE' && !isPregnant ? '65 mg female' : '80 mg'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'vitaminD_ug',
      name: 'Vitamin D',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : 15,
      unit: 'µg',
      referenceType: 'RDA',
      upperLimit: 100,
      source: `${REFERENCE_STANDARD} (15 µg / 600 IU adult RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'vitaminE_mg',
      name: 'Vitamin E',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (sex === 'FEMALE' ? 8 : 10),
      unit: 'mg',
      referenceType: 'AI',
      upperLimit: 1000,
      source: `${REFERENCE_STANDARD} (${sex === 'FEMALE' ? '8 mg female' : '10 mg male'} AI)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'vitaminB12_ug',
      name: 'Vitamin B12',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 2.45 : 2.2),
      unit: 'µg',
      referenceType: 'RDA',
      upperLimit: null,
      source: `${REFERENCE_STANDARD} (${isPregnant ? '2.45 µg pregnancy' : '2.2 µg adult'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'vitaminB9_ug',
      name: 'Folate',
      dailyTarget: availForDemographics === 'UNAVAILABLE' ? null : (isPregnant ? 570 : sex === 'FEMALE' ? 220 : 300),
      unit: 'µg',
      referenceType: 'RDA',
      upperLimit: 1000,
      source: `${REFERENCE_STANDARD} (${isPregnant ? '570 µg pregnancy' : sex === 'FEMALE' ? '220 µg female' : '300 µg male'} RDA)`,
      availability: availForDemographics,
      note: availForDemographics === 'AVAILABLE' ? null : unavailableNote,
    },
    {
      key: 'cholesterol_mg',
      name: 'Cholesterol',
      dailyTarget: null,
      unit: 'mg',
      referenceType: 'UPPER_LIMIT_ONLY',
      upperLimit: 300,
      source: `${REFERENCE_STANDARD} (<300 mg/day upper limit)`,
      availability: hasMedicalCondition ? 'SAFETY_REVIEW' : 'AVAILABLE',
      note: 'Keep dietary cholesterol below 300 mg/day.',
    },
  ]

  return {
    referenceStandard: REFERENCE_STANDARD,
    referenceVersion: REFERENCE_VERSION,
    calculationMethod: 'ICMR-NIN 2020/2024 + Mifflin-St Jeor REE',
    medicalDisclaimer,
    assessmentInputs: {
      age: input.age ?? null,
      sexForEquation: input.sexForEquation ?? null,
      heightCm: input.heightCm ?? null,
      weightKg: input.weightKg ?? null,
      activityLevel: input.activityLevel ?? null,
      goalType: input.goalType ?? null,
      pregnancyStatus: input.pregnancyStatus ?? null,
      relevantConditionStatus: input.relevantConditionStatus ?? null,
      foodStyle: input.foodStyle ?? null,
    },
    goals,
  }
}

async function computeForUser(userId: string) {
  const [user, settings] = await Promise.all([
    User.findById(userId).lean(),
    UserSettings.findOne({ userId: new mongoose.Types.ObjectId(userId) }).lean(),
  ])
  if (!user) return null
  const timezone = settings?.applicationPreferences?.timezone || 'UTC'
  const age = user.dateOfBirth ? calculateAgeFromDateOfBirth(user.dateOfBirth, timezone) : user.age ?? null
  const assessment = (settings?.healthAssessment ?? {}) as Record<string, unknown>
  const bodyGoal = assessment.bodyGoal as string | undefined
  const goalType = (assessment.goalType as GoalType | undefined)
    ?? (bodyGoal === 'LEAN' ? 'LOSE' : bodyGoal === 'BULK' ? 'GAIN' : bodyGoal ? 'MAINTAIN' : undefined)
  const configured = (settings?.goals ?? {}) as PersonalizedNutrientGoalsInput['configuredGoals']

  const result = calculatePersonalizedNutrientGoals({
    age,
    sexForEquation: (user.sexForEquation as EquationSex | undefined) ?? null,
    heightCm: user.heightCm ?? null,
    weightKg: user.weightKg ?? null,
    activityLevel: (user.activityLevel as ActivityLevel | undefined) ?? null,
    goalType: goalType ?? null,
    pregnancyStatus: (assessment.pregnancyStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined) ?? null,
    relevantConditionStatus: (assessment.relevantConditionStatus as 'NO' | 'YES' | 'PREFER_NOT_TO_SAY' | undefined) ?? null,
    foodStyle: settings?.foodPreferences?.foodStyle ?? null,
    dietaryPreferences: settings?.foodPreferences?.dietaryPreferences ?? [],
    configuredGoals: configured ?? null,
  })
  return { result, timezone, todayKey: todayDateKeyInTimezone(timezone) }
}

/**
 * Updates today's goal snapshot when assessment or settings change, leaving
 * past dates' snapshots untouched so historical reports stay accurate.
 */
export async function refreshTodayGoalSnapshot(userId: string): Promise<PersonalizedNutrientGoalsResult | null> {
  if (!mongoose.isValidObjectId(userId)) return null
  const computed = await computeForUser(userId)
  if (!computed) return null
  await UserGoalSnapshot.findOneAndUpdate(
    { userId: new mongoose.Types.ObjectId(userId), dateKey: computed.todayKey },
    {
      $set: {
        timezone: computed.timezone,
        referenceStandard: computed.result.referenceStandard,
        referenceVersion: computed.result.referenceVersion,
        calculationMethod: computed.result.calculationMethod,
        medicalDisclaimer: computed.result.medicalDisclaimer,
        assessmentInputs: computed.result.assessmentInputs,
        goals: computed.result.goals,
      },
    },
    { upsert: true, returnDocument: 'after' },
  )
  return computed.result
}

/**
 * Returns the saved goal snapshot for `dateKey` if one exists (preserving
 * historical targets), or computes and saves today's snapshot.
 */
export async function getOrCreateDailyGoalSnapshot(userId: string, dateKey?: string): Promise<{
  dateKey: string
  timezone: string
  isHistoricalSnapshot: boolean
  result: PersonalizedNutrientGoalsResult
} | null> {
  if (!mongoose.isValidObjectId(userId)) return null
  const computed = await computeForUser(userId)
  if (!computed) return null
  const targetDateKey = dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : computed.todayKey

  const existing = await UserGoalSnapshot.findOne({
    userId: new mongoose.Types.ObjectId(userId),
    dateKey: targetDateKey,
  }).lean()

  if (existing && Array.isArray(existing.goals) && existing.goals.length === 20) {
    return {
      dateKey: targetDateKey,
      timezone: existing.timezone || computed.timezone,
      isHistoricalSnapshot: targetDateKey < computed.todayKey,
      result: {
        referenceStandard: existing.referenceStandard,
        referenceVersion: existing.referenceVersion,
        calculationMethod: existing.calculationMethod,
        medicalDisclaimer: existing.medicalDisclaimer ?? null,
        assessmentInputs: (existing.assessmentInputs ?? {}) as Record<string, unknown>,
        goals: existing.goals.map((g) => ({
          key: g.key as NutrientKey,
          name: g.name,
          dailyTarget: g.dailyTarget ?? null,
          unit: g.unit,
          referenceType: g.referenceType,
          upperLimit: g.upperLimit ?? null,
          source: g.source,
          availability: g.availability,
          note: g.note ?? null,
        })),
      },
    }
  }

  if (targetDateKey === computed.todayKey) {
    await refreshTodayGoalSnapshot(userId)
  }

  return {
    dateKey: targetDateKey,
    timezone: computed.timezone,
    isHistoricalSnapshot: false,
    result: computed.result,
  }
}
