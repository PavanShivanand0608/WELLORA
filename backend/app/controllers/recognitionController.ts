import type { RequestHandler } from 'express'
import { z } from 'zod'
import type { AppConfig } from '../config/env.js'
import { AppError } from '../utils/AppError.js'

const predictionSchema = z.object({
  class_index: z.number().int().min(0).max(196),
  food_name: z.string().trim().min(1).max(120),
  confidence_percent: z.number().finite().min(0).max(100),
})

const classifierResponseSchema = z.object({
  success: z.literal(true),
  prediction: predictionSchema,
  top_predictions: z.array(predictionSchema).length(3),
  notice: z.string().max(300),
})

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff]
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function isSignature(buffer: Buffer, signature: number[]) {
  return buffer.length >= signature.length && signature.every((byte, index) => buffer[index] === byte)
}

function validatedImage(request: Parameters<RequestHandler>[0]): { bytes: Buffer; contentType: 'image/jpeg' | 'image/png' } {
  const contentType = request.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  const bytes = request.body
  if (contentType !== 'image/jpeg' && contentType !== 'image/png') {
    throw new AppError(415, 'UNSUPPORTED_IMAGE_TYPE', 'Upload a JPEG or PNG image.')
  }
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new AppError(400, 'IMAGE_REQUIRED', 'Choose a JPEG or PNG image to analyze.')
  }
  if (contentType === 'image/jpeg' && isSignature(bytes, JPEG_SIGNATURE)) return { bytes, contentType }
  if (contentType === 'image/png' && isSignature(bytes, PNG_SIGNATURE)) return { bytes, contentType }
  throw new AppError(400, 'INVALID_IMAGE', 'The uploaded image content does not match its declared file type.')
}

export function createRecognitionController(config: AppConfig): RequestHandler {
  return async (request, response, next) => {
    if (!config.aiServiceUrl) {
      next(new AppError(503, 'AI_SERVICE_NOT_CONFIGURED', 'Food recognition is not configured on this server.'))
      return
    }

    try {
      const { bytes, contentType } = validatedImage(request)
      const form = new FormData()
      form.set('file', new Blob([new Uint8Array(bytes)], { type: contentType }), contentType === 'image/png' ? 'meal-image.png' : 'meal-image.jpg')
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), config.aiServiceTimeoutMs)
      let upstream: Response
      try {
        upstream = await fetch(`${config.aiServiceUrl.replace(/\/$/, '')}/predict`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        })
      } catch (error) {
        if (controller.signal.aborted) {
          next(new AppError(504, 'AI_SERVICE_TIMEOUT', 'Food recognition took too long. Please try again.'))
          return
        }
        next(new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'Food recognition is temporarily unavailable.'))
        return
      } finally {
        clearTimeout(timeout)
      }

      if (!upstream.ok) {
        if (upstream.status === 413) {
          next(new AppError(413, 'IMAGE_TOO_LARGE', 'Image exceeds the configured upload limit.'))
          return
        }
        if (upstream.status === 415) {
          next(new AppError(415, 'UNSUPPORTED_IMAGE_TYPE', 'Upload a JPEG or PNG image.'))
          return
        }
        if (upstream.status === 400) {
          next(new AppError(400, 'INVALID_IMAGE', 'The uploaded image could not be decoded. Try another JPEG or PNG image.'))
          return
        }
        next(new AppError(503, 'AI_SERVICE_UNAVAILABLE', 'Food recognition is temporarily unavailable.'))
        return
      }

      let payload: unknown
      try {
        payload = await upstream.json()
      } catch {
        next(new AppError(502, 'AI_SERVICE_INVALID_RESPONSE', 'The food classifier returned an invalid response.'))
        return
      }
      const parsed = classifierResponseSchema.safeParse(payload)
      const topPredictions = parsed.success ? parsed.data.top_predictions : []
      const uniqueIndices = parsed.success ? new Set(topPredictions.map((item) => item.class_index)) : null
      const ordered = topPredictions.length === 3 && topPredictions.every((item, index, rows) => {
        const previous = rows[index - 1]
        return index === 0 || (previous !== undefined && previous.confidence_percent >= item.confidence_percent)
      })
      const primaryMatches = parsed.success && topPredictions[0] !== undefined && parsed.data.prediction.class_index === topPredictions[0].class_index
      if (!parsed.success || uniqueIndices?.size !== 3 || !ordered || !primaryMatches) {
        next(new AppError(502, 'AI_SERVICE_INVALID_RESPONSE', 'The food classifier returned an invalid response.'))
        return
      }
      response.status(200).json({
        success: true,
        prediction: parsed.data.prediction,
        topPredictions: parsed.data.top_predictions,
        notice: 'These are provisional food-class predictions, not nutrition or portion estimates. Confirm each food, serving, and verified catalog or estimated nutrition before saving.',
      })
    } catch (error) {
      next(error)
    }
  }
}
