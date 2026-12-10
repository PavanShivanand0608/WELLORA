import type { HealthAssessmentResponse } from '../types/healthAssessment'

export type ExerciseAnimationKind = 'walking' | 'cycling' | 'yoga' | 'stretching' | 'strength'

export interface ExerciseRecommendation {
  id: string
  category:
    | 'Walking'
    | 'Brisk walking'
    | 'Cycling'
    | 'Yoga'
    | 'Stretching'
    | 'Light jogging'
    | 'Strength training'
    | 'Bodyweight exercises'
    | 'Low-impact exercises'
  name: string
  durationMin: number
  estimatedCalories: number
  frequency: string
  intensity: 'Light' | 'Light to moderate' | 'Moderate'
  benefit: string
  instructions: string[]
  safetyTip: string
  animation: ExerciseAnimationKind
  beginnerFriendly: boolean
}

const ALL_EXERCISES: ExerciseRecommendation[] = [
  {
    id: 'daily-walking',
    category: 'Walking',
    name: 'Daily Walking',
    durationMin: 30,
    estimatedCalories: 130,
    frequency: '5 days per week',
    intensity: 'Light to moderate',
    benefit: 'Supports cardiovascular fitness, gentle calorie expenditure, and daily mobility.',
    instructions: [
      'Start with 3 minutes at an easy pace to warm up joints.',
      'Walk at a steady, comfortable pace where you can still hold a conversation.',
      'Slow down for the final 2–3 minutes to cool down.',
    ],
    safetyTip: 'Wear supportive footwear and stop if you feel dizziness or joint pain.',
    animation: 'walking',
    beginnerFriendly: true,
  },
  {
    id: 'brisk-walking',
    category: 'Brisk walking',
    name: 'Brisk Walking',
    durationMin: 30,
    estimatedCalories: 165,
    frequency: '4–5 days per week',
    intensity: 'Moderate',
    benefit: 'Raises heart rate safely to improve aerobic endurance and energy balance.',
    instructions: [
      'Warm up with 3 minutes of easy walking.',
      'Increase your stride cadence and swing arms naturally for 24 minutes.',
      'Finish with 3 minutes of slower walking and gentle calf stretches.',
    ],
    safetyTip: 'Keep posture upright and adjust pace if breathing becomes too labored.',
    animation: 'walking',
    beginnerFriendly: false,
  },
  {
    id: 'stationary-cycling',
    category: 'Cycling',
    name: 'Low-Impact Cycling',
    durationMin: 25,
    estimatedCalories: 180,
    frequency: '3–4 days per week',
    intensity: 'Light to moderate',
    benefit: 'Builds lower-body stamina with minimal impact on knees and ankles.',
    instructions: [
      'Adjust seat height so your knee has a slight bend at the bottom of the pedal stroke.',
      'Pedal at light resistance for 5 minutes, then maintain a steady moderate cadence.',
      'Reduce resistance for the last 3 minutes to cool down.',
    ],
    safetyTip: 'Keep resistance comfortable and avoid hunching your lower back.',
    animation: 'cycling',
    beginnerFriendly: true,
  },
  {
    id: 'gentle-yoga',
    category: 'Yoga',
    name: 'Restorative Mobility Yoga',
    durationMin: 20,
    estimatedCalories: 70,
    frequency: '3–5 days per week',
    intensity: 'Light',
    benefit: 'Improves flexibility, posture, balance, and stress recovery.',
    instructions: [
      'Begin with 2 minutes of slow diaphragmatic breathing.',
      'Flow gently through cat-cow, child’s pose, downward dog, and seated twists.',
      'Hold each pose for 4–5 slow breaths without forcing range of motion.',
    ],
    safetyTip: 'Move within a pain-free range and use a mat or cushion for knee support.',
    animation: 'yoga',
    beginnerFriendly: true,
  },
  {
    id: 'full-body-stretching',
    category: 'Stretching',
    name: 'Full-Body Flexibility Stretching',
    durationMin: 15,
    estimatedCalories: 45,
    frequency: 'Daily or post-activity',
    intensity: 'Light',
    benefit: 'Relieves muscular stiffness and supports healthy joint range of motion.',
    instructions: [
      'Stretch neck, shoulders, chest, hamstrings, calves, and hips gently.',
      'Hold each static stretch for 20–30 seconds while breathing steadily.',
      'Repeat 2 rounds on both sides.',
    ],
    safetyTip: 'Never bounce into a stretch; ease off immediately if you feel sharp pain.',
    animation: 'stretching',
    beginnerFriendly: true,
  },
  {
    id: 'low-impact-circuit',
    category: 'Low-impact exercises',
    name: 'Low-Impact Joint-Friendly Circuit',
    durationMin: 20,
    estimatedCalories: 110,
    frequency: '3–4 days per week',
    intensity: 'Light to moderate',
    benefit: 'Combines gentle stepping, arm raises, and balance work without jumping.',
    instructions: [
      'Perform 45 seconds each of marching in place, step-touches, and wall push-ups.',
      'Rest 15 seconds between movements and repeat for 3–4 rounds.',
      'Finish with slow breathing and shoulder rolls.',
    ],
    safetyTip: 'Keep a sturdy chair nearby for balance if needed.',
    animation: 'walking',
    beginnerFriendly: true,
  },
  {
    id: 'bodyweight-strength',
    category: 'Bodyweight exercises',
    name: 'Foundational Bodyweight Routine',
    durationMin: 20,
    estimatedCalories: 120,
    frequency: '2–3 days per week',
    intensity: 'Moderate',
    benefit: 'Supports lean muscle maintenance and functional everyday strength.',
    instructions: [
      'Warm up for 3 minutes with arm circles and bodyweight squats to a chair.',
      'Complete 2–3 sets of 8–12 chair squats, incline push-ups, and glute bridges.',
      'Rest 45–60 seconds between sets.',
    ],
    safetyTip: 'Focus on controlled form over speed and keep core braced.',
    animation: 'strength',
    beginnerFriendly: true,
  },
  {
    id: 'strength-training',
    category: 'Strength training',
    name: 'Progressive Strength Training',
    durationMin: 35,
    estimatedCalories: 190,
    frequency: '2–3 non-consecutive days/week',
    intensity: 'Moderate',
    benefit: 'Builds muscular strength and supports healthy body composition.',
    instructions: [
      'Warm up joints and perform 1 light warm-up set per movement.',
      'Perform 3 sets of 8–12 reps of rows, presses, squats, and core stability work.',
      'Rest 60–90 seconds between sets and stretch briefly afterward.',
    ],
    safetyTip: 'Choose weights you can control with good form through the full range.',
    animation: 'strength',
    beginnerFriendly: false,
  },
  {
    id: 'light-jogging',
    category: 'Light jogging',
    name: 'Easy-Pace Light Jogging',
    durationMin: 20,
    estimatedCalories: 185,
    frequency: '2–3 days per week',
    intensity: 'Moderate',
    benefit: 'Improves cardiovascular capacity when joints tolerate higher-impact movement.',
    instructions: [
      'Walk briskly for 5 minutes to warm up calves, hips, and ankles.',
      'Alternate 2 minutes of easy jogging with 1 minute of brisk walking for 12 minutes.',
      'Walk slowly for 3 minutes to cool down.',
    ],
    safetyTip: 'Choose flat, forgiving surfaces and skip if you experience knee or shin discomfort.',
    animation: 'walking',
    beginnerFriendly: false,
  },
]

export interface PersonalizedExercisePlan {
  recommendations: ExerciseRecommendation[]
  safetyNote: string | null
  assessmentSummary: string
}

export function buildExerciseRecommendations(
  assessment: HealthAssessmentResponse | undefined,
): PersonalizedExercisePlan {
  if (!assessment || !assessment.completion.complete) {
    return {
      recommendations: ALL_EXERCISES.filter((e) => e.beginnerFriendly),
      safetyNote: 'Complete your wellness assessment to tailor activity intensity and safety guidance to your profile.',
      assessmentSummary: 'Showing general beginner-friendly, low-impact activities.',
    }
  }

  const age = assessment.profile.age ?? 30
  const activity = assessment.profile.activityLevel ?? 'MODERATE'
  const goal = assessment.assessment.goalType ?? 'MAINTAIN'
  const hasMedicalFlag =
    assessment.assessment.relevantConditionStatus !== 'NO' ||
    assessment.assessment.pregnancyStatus !== 'NO'

  const isLowActivity = activity === 'LOW' || activity === 'SEDENTARY' || activity === 'LIGHTLY_ACTIVE'
  const preferGentle = hasMedicalFlag || isLowActivity || age >= 60

  let filtered = preferGentle
    ? ALL_EXERCISES.filter((e) => e.beginnerFriendly)
    : [...ALL_EXERCISES]

  if (goal === 'GAIN') {
    // Prioritize strength & bodyweight first for weight-gain/muscle goals
    const priorityOrder = ['strength-training', 'bodyweight-strength', 'stationary-cycling', 'daily-walking', 'gentle-yoga', 'full-body-stretching']
    filtered = [...filtered].sort((a, b) => {
      const ia = priorityOrder.indexOf(a.id)
      const ib = priorityOrder.indexOf(b.id)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  } else if (goal === 'LOSE' && !preferGentle) {
    const priorityOrder = ['brisk-walking', 'stationary-cycling', 'bodyweight-strength', 'light-jogging', 'daily-walking', 'low-impact-circuit', 'gentle-yoga']
    filtered = [...filtered].sort((a, b) => {
      const ia = priorityOrder.indexOf(a.id)
      const ib = priorityOrder.indexOf(b.id)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  }

  const safetyNote = hasMedicalFlag
    ? 'Because you reported or chose not to disclose a relevant health condition or pregnancy/breastfeeding, consult a qualified healthcare or fitness professional before starting new exercise routines.'
    : isLowActivity || age >= 60
      ? 'Prioritizing low-impact, beginner-friendly movements tailored to your current activity profile. Progress duration gradually.'
      : null

  const goalText = goal === 'LOSE' ? 'weight loss' : goal === 'GAIN' ? 'weight gain & strength' : 'maintenance'
  return {
    recommendations: filtered,
    safetyNote,
    assessmentSummary: `Tailored for ${activity.toLowerCase().replaceAll('_', ' ')} activity level and ${goalText} goal.`,
  }
}
