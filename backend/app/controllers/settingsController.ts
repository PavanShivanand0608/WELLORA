import type { RequestHandler } from 'express'
import type { AppConfig } from '../config/env.js'
import { getUserProfile, getUserSettings, updateUserProfile, updateUserSettings } from '../services/settingsService.js'
import { getHealthAssessment, updateHealthAssessment } from '../services/healthAssessmentService.js'
import { AppError } from '../utils/AppError.js'
import type { HealthAssessmentInput } from '../validators/settings.js'

function userId(request: { auth?: { userId: string } }) {
  if (!request.auth) throw new AppError(401, 'AUTHENTICATION_REQUIRED', 'A valid sign-in is required.')
  return request.auth.userId
}

export function createSettingsControllers(config: AppConfig) {
  return {
    getSettings: (async (request, response) => {
      response.status(200).json({ settings: await getUserSettings(userId(request), config) })
    }) as RequestHandler,
    updateSettings: (async (request, response) => {
      response.status(200).json({ settings: await updateUserSettings(userId(request), request.body, config) })
    }) as RequestHandler,
    getProfile: (async (request, response) => {
      response.status(200).json({ profile: await getUserProfile(userId(request)) })
    }) as RequestHandler,
    updateProfile: (async (request, response) => {
      const updated = await updateUserProfile(userId(request), request.body, config)
      response.status(200).json({ profile: await getUserProfile(userId(request)), settings: updated })
    }) as RequestHandler,
    getHealthAssessment: (async (request, response) => {
      response.status(200).json({ assessment: await getHealthAssessment(userId(request)) })
    }) as RequestHandler,
    updateHealthAssessment: (async (request, response) => {
      response.status(200).json({ assessment: await updateHealthAssessment(userId(request), request.body as HealthAssessmentInput) })
    }) as RequestHandler<unknown, unknown, HealthAssessmentInput>,
  }
}
