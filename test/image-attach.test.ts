import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  attachPngImage,
  pngDimensions,
  type AttachmentStoreLike,
  type ImageAttachHost,
  type ImageAttachmentLimitsLike,
  type ModelInfoLike,
} from '../src/domain/engine/imageAttach.ts'

function png(width: number, height: number, byteLength = 64): Uint8Array {
  const data = new Uint8Array(Math.max(24, byteLength))
  data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  const view = new DataView(data.buffer)
  view.setUint32(8, 13, false)
  data.set([0x49, 0x48, 0x44, 0x52], 12)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return data
}

const DEFAULT_LIMITS: ImageAttachmentLimitsLike = {
  maxImageBytes: 1_024,
  maxImagesPerMessage: 4,
  maxMessageImageBytes: 4_096,
  maxImagePixels: 100_000,
  maxImageDimension: 1_000,
  mediaTypes: ['image/png'],
}

function makeHost(options: {
  limits?: ImageAttachmentLimitsLike
  modalities?: readonly string[] | undefined
  saveError?: string
  noStore?: boolean
  noLlm?: boolean
  noModelConfig?: boolean
  resolveError?: string
} = {}) {
  const saved: Array<{ mediaType: string; bytes: number; name?: string }> = []
  const store: AttachmentStoreLike = {
    imageLimits: options.limits ?? DEFAULT_LIMITS,
    async saveImage(input) {
      if (options.saveError !== undefined) throw new Error(options.saveError)
      saved.push({ mediaType: input.mediaType, bytes: input.data.byteLength, ...(input.name === undefined ? {} : { name: input.name }) })
      return { attachmentId: 'att-1', mediaType: input.mediaType, bytes: input.data.byteLength, width: 10, height: 10, ...(input.name === undefined ? {} : { name: input.name }) }
    },
  }
  const llm = {
    async resolveModelInfo(): Promise<ModelInfoLike> {
      if (options.resolveError !== undefined) throw new Error(options.resolveError)
      return options.modalities === undefined ? {} : { inputModalities: options.modalities }
    },
  }
  const host: ImageAttachHost = {
    get(name: string) {
      if (name === 'attachments') return options.noStore === true ? undefined : store
      if (name === 'llm') return options.noLlm === true ? undefined : llm
      return undefined
    },
    ...(options.noModelConfig === true
      ? {}
      : { agent: { session: { requestHeader: () => ({ config: { provider: 'p', model: 'm' } }) } } }),
  }
  return { host, saved }
}

describe('pngDimensions', () => {
  test('reads IHDR width and height and rejects non-PNG bytes', () => {
    assert.deepEqual(pngDimensions(png(320, 200)), { width: 320, height: 200 })
    assert.equal(pngDimensions(new Uint8Array([1, 2, 3])), undefined)
    assert.equal(pngDimensions(new Uint8Array(32)), undefined)
    const notIhdr = png(320, 200)
    notIhdr.set([0x41, 0x42, 0x43, 0x44], 12)
    assert.equal(pngDimensions(notIhdr), undefined)
  })
})

describe('attachPngImage', () => {
  test('attaches a PNG when store, model and limits all accept it', async () => {
    const { host, saved } = makeHost({ modalities: ['text', 'image'] })
    const result = await attachPngImage(host, png(320, 200), { name: 'screen.png' })

    assert.equal(result.stage, 'attached')
    assert.equal(result.image?.type, 'image')
    assert.equal(result.image?.attachment.attachmentId, 'att-1')
    assert.equal(saved.length, 1)
    assert.equal(saved[0]?.mediaType, 'image/png')
    assert.equal(saved[0]?.name, 'screen.png')
    assert.match(result.note, /已附件/)
  })

  test('degrades with a note when no attachment store exists', async () => {
    const { host } = makeHost({ noStore: true })
    const result = await attachPngImage(host, png(10, 10))

    assert.equal(result.stage, 'no-store')
    assert.equal(result.image, undefined)
    assert.match(result.note, /没有附件存储/)
  })

  test('degrades when the model is text-only or modalities are unknown', async () => {
    const textOnly = makeHost({ modalities: ['text'] })
    const a = await attachPngImage(textOnly.host, png(10, 10))
    assert.equal(a.stage, 'text-only-model')
    assert.match(a.note, /不支持图像/)

    const unknown = makeHost({ modalities: undefined })
    const b = await attachPngImage(unknown.host, png(10, 10))
    assert.equal(b.stage, 'no-model-info')
    assert.match(b.note, /未声明输入模态/)
  })

  test('degrades when llm, provider/model config or resolveModelInfo is missing', async () => {
    const noLlm = makeHost({ noLlm: true })
    assert.equal((await attachPngImage(noLlm.host, png(10, 10))).stage, 'no-model-info')

    const noConfig = makeHost({ noModelConfig: true })
    assert.equal((await attachPngImage(noConfig.host, png(10, 10))).stage, 'no-model-info')

    const resolveError = makeHost({ resolveError: 'boom' })
    const result = await attachPngImage(resolveError.host, png(10, 10))
    assert.equal(result.stage, 'no-model-info')
    assert.match(result.note, /boom/)
  })

  test('rejects unsupported media types and every size limit', async () => {
    const media = makeHost({ modalities: ['image'], limits: { ...DEFAULT_LIMITS, mediaTypes: ['image/jpeg'] } })
    assert.equal((await attachPngImage(media.host, png(10, 10))).stage, 'unsupported-media')

    const bytes = makeHost({ modalities: ['image'], limits: { ...DEFAULT_LIMITS, maxImageBytes: 32 } })
    assert.equal((await attachPngImage(bytes.host, png(10, 10, 64))).stage, 'too-large')

    const messageBytes = makeHost({ modalities: ['image'], limits: { ...DEFAULT_LIMITS, maxMessageImageBytes: 32 } })
    assert.equal((await attachPngImage(messageBytes.host, png(10, 10, 64))).stage, 'too-large')

    const pixels = makeHost({ modalities: ['image'], limits: { ...DEFAULT_LIMITS, maxImagePixels: 100 } })
    assert.equal((await attachPngImage(pixels.host, png(20, 20))).stage, 'too-large')

    const dimension = makeHost({ modalities: ['image'], limits: { ...DEFAULT_LIMITS, maxImageDimension: 100 } })
    assert.equal((await attachPngImage(dimension.host, png(200, 10))).stage, 'too-large')
  })

  test('degrades when saveImage fails and rejects invalid PNG bytes', async () => {
    const failing = makeHost({ modalities: ['image'], saveError: 'disk full' })
    const result = await attachPngImage(failing.host, png(10, 10))
    assert.equal(result.stage, 'save-failed')
    assert.match(result.note, /disk full/)

    const valid = makeHost({ modalities: ['image'] })
    const invalid = await attachPngImage(valid.host, new Uint8Array(32))
    assert.equal(invalid.stage, 'invalid-png')
  })

  test('degrades instead of throwing when the session header lookup throws', async () => {
    const host: ImageAttachHost = {
      get(name: string) {
        if (name === 'attachments') {
          return {
            imageLimits: DEFAULT_LIMITS,
            async saveImage(input: { data: Uint8Array; mediaType: 'image/png' }) {
              return { attachmentId: 'att-1', mediaType: input.mediaType, bytes: input.data.byteLength, width: 10, height: 10 }
            },
          }
        }
        if (name === 'llm') {
          return { async resolveModelInfo() { return { inputModalities: ['image'] } } }
        }
        return undefined
      },
      agent: {
        session: {
          requestHeader: () => {
            throw new Error('session closed')
          },
        },
      },
    }
    const result = await attachPngImage(host, png(10, 10))
    assert.equal(result.stage, 'no-model-info')
    assert.equal(result.image, undefined)
  })
})
