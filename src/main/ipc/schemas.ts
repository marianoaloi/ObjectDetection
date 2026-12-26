/** zod schemas for every IPC request (the boundary check). */
import { z } from 'zod'
import { SPLITS } from '../../shared/domain'
import { imageNameSchema } from '../services/names'
import { sessionSchema } from '../services/session'

const path = z.string().min(1).max(1024)
const unit = z.number().finite().min(0).max(1)

export const pickFolderSchema = z.tuple([z.string().max(200)])
export const pickFileSchema = z.tuple([
  z.string().max(200),
  z.array(z.object({ name: z.string().max(100), extensions: z.array(z.string().max(20)).max(20) })).max(20)
])
export const openDatasetSchema = z.tuple([
  z.object({
    root: path,
    maloiPath: path.nullish(),
    configPath: path.nullish(),
    runId: z.number().int().nullish()
  })
])
export const moveSchema = z.tuple([z.object({ name: imageNameSchema, to: z.enum(SPLITS as [string, ...string[]]) })])
export const saveLabelSchema = z.tuple([
  z.object({
    name: imageNameSchema,
    gt: z
      .array(z.object({ id: z.string().max(100), classId: z.number().int().min(0), x: unit, y: unit, w: unit, h: unit }))
      .max(500)
  })
])
const pixel = z.number().int().min(0).max(1_000_000)
const strokeSchema = z.object({
  size: z.number().finite().min(1).max(100_000),
  points: z
    .array(z.number().finite().min(-1_000_000).max(1_000_000))
    .min(2)
    .max(100_000)
    .refine((p) => p.length % 2 === 0, { message: 'must be x, y pairs' })
})
export const editImageSchema = z.tuple([
  z.object({
    name: imageNameSchema,
    edit: z.object({
      crop: z.object({ x: pixel, y: pixel, w: pixel.min(1), h: pixel.min(1) }).nullable(),
      bright: z.number().finite().min(-1).max(1).nullable(),
      contrast: z.number().finite().min(-4).max(4).nullable(),
      transpose: z
        .number()
        .int()
        .min(-180)
        .max(180)
        .refine((n) => n % 45 === 0, { message: 'must be a multiple of 45' })
        .nullable(),
      paint: z.array(strokeSchema).max(5000).optional()
    })
  })
])
export const readModelConfigSchema = z.tuple([path])
export const createDatabaseSchema = z.tuple([
  z.object({ root: path, configPath: path, conf: unit.min(0.01), iouThr: unit.min(0.01) })
])
export const noArgsSchema = z.tuple([])
export const saveSessionSchema = z.tuple([sessionSchema])
