import express, { Router } from 'express'
import rateLimit from 'express-rate-limit'
import type { AppConfig } from '../config/env.js'
import { createRecognitionController } from '../controllers/recognitionController.js'
import { requireActiveUser } from '../middleware/requireActiveUser.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { requireCsrf } from '../middleware/requireCsrf.js'
import { requireUser } from '../middleware/requireUser.js'

export function createRecognitionRouter(config: AppConfig): Router {
  const router = Router()
  const limit = rateLimit({
    windowMs: config.aiRecognitionRateLimitWindowMs,
    limit: config.aiRecognitionRateLimitMax,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (request, response) => response.status(429).json({
      error: { code: 'RATE_LIMITED', message: 'Too many food recognition requests. Please try again later.', requestId: request.id },
    }),
  })
  router.post(
    '/predict',
    requireAuth(config),
    requireActiveUser,
    requireUser,
    limit,
    requireCsrf(config),
    express.raw({ type: ['image/jpeg', 'image/png'], limit: config.aiUploadMaxBytes }),
    createRecognitionController(config),
  )
  return router
}
