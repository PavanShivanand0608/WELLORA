import { Router } from 'express'
import { createDatabaseHealthController, createHealthController } from '../controllers/healthController.js'
import type { AppConfig } from '../config/env.js'

export function createHealthRouter(config: Pick<AppConfig, 'appEnv' | 'postgres'>): Router {
  const router = Router()
  router.get('/', createHealthController(config))
  router.get('/db', createDatabaseHealthController(config))
  return router
}
