/**
 * Capability-probed image attachment helper.
 *
 * There is no visual producer in this plugin yet (no screenshot tool); this
 * module is the reusable landing point for a future screenshot path, following
 * the probe -> limits -> save -> degrade-with-note pattern:
 *
 * 1. no attachment store -> note only;
 * 2. current model does not accept `image` input -> note only;
 * 3. attachment store media types / byte / pixel / dimension limits -> note;
 * 4. `saveImage` failure -> note.
 *
 * Every stage degrades to a bounded note and never throws into the tool call.
 *
 * @module dsh-era-harness/domain/engine/imageAttach
 */

/** Structural subset of `ImageAttachmentRef`. */
export interface ImageAttachmentRefLike {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
  name?: string
}

/** Structural subset of `ImageAttachmentLimits`. */
export interface ImageAttachmentLimitsLike {
  maxImageBytes?: number
  maxImagesPerMessage?: number
  maxMessageImageBytes?: number
  maxImagePixels?: number
  maxImageDimension?: number
  mediaTypes?: readonly string[]
}

/** Structural subset of the host `attachments` service. */
export interface AttachmentStoreLike {
  imageLimits?: ImageAttachmentLimitsLike
  saveImage(input: { data: Uint8Array; mediaType: 'image/png'; name?: string }): Promise<ImageAttachmentRefLike>
}

/** Structural subset of resolved model info. */
export interface ModelInfoLike {
  inputModalities?: readonly string[] | undefined
}

/** Structural subset of the plugin context / agent needed for probing. */
export interface ImageAttachHost {
  get?(name: string): unknown
  attachments?: AttachmentStoreLike | undefined
  llm?: {
    resolveModelInfo?(provider: string, model: string): Promise<ModelInfoLike>
  } | undefined
  agent?: {
    session?: {
      requestHeader?(): { config?: { provider?: string | undefined; model?: string | undefined } | undefined } | undefined
    } | undefined
  } | undefined
}

/** A ready-to-return `image` content block. */
export interface AttachedImageBlock {
  type: 'image'
  attachment: ImageAttachmentRefLike
}

/** Degradation stage, useful in tests and logs. */
export type ImageAttachStage =
  | 'attached'
  | 'no-store'
  | 'no-model-info'
  | 'text-only-model'
  | 'unsupported-media'
  | 'too-large'
  | 'invalid-png'
  | 'save-failed'

/** Outcome of one attach attempt. */
export interface ImageAttachResult {
  stage: ImageAttachStage
  image?: AttachedImageBlock
  note: string
}

const MAX_NOTE_CHARS = 500
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const

function clipNote(text: string): string {
  return text.length > MAX_NOTE_CHARS ? `${text.slice(0, MAX_NOTE_CHARS)}…` : text
}

/** Read PNG width/height from the IHDR chunk, or undefined when the bytes are not a PNG. */
export function pngDimensions(data: Uint8Array): { width: number; height: number } | undefined {
  if (data.byteLength < 24) return undefined
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (data[index] !== PNG_SIGNATURE[index]) return undefined
  }
  // First chunk must be IHDR: bytes 12..15 spell "IHDR".
  if (data[12] !== 0x49 || data[13] !== 0x48 || data[14] !== 0x44 || data[15] !== 0x52) return undefined
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const width = view.getUint32(16, false)
  const height = view.getUint32(20, false)
  if (width === 0 || height === 0) return undefined
  return { width, height }
}

function service<T>(host: ImageAttachHost, name: string, direct: T | undefined): T | undefined {
  if (direct !== undefined) return direct
  const get = host.get
  if (typeof get !== 'function') return undefined
  try {
    return get.call(host, name) as T | undefined
  } catch {
    return undefined
  }
}

/**
 * Try to attach one PNG as a model-facing image block.
 *
 * @param host - plugin context (or a structural stand-in with `get`/services).
 * @param png - encoded PNG bytes.
 * @param options - optional display name and explicit provider/model override.
 */
export async function attachPngImage(
  host: ImageAttachHost,
  png: Uint8Array,
  options: { name?: string; provider?: string; model?: string } = {},
): Promise<ImageAttachResult> {
  const store = service(host, 'attachments', host.attachments)
  if (store === undefined || typeof store.saveImage !== 'function') {
    return { stage: 'no-store', note: clipNote('没有附件存储（attachments 服务不可用）：图片只保留在本地，无法附给模型') }
  }

  const dimensions = pngDimensions(png)
  if (dimensions === undefined) {
    return { stage: 'invalid-png', note: clipNote('图片不是有效的 PNG 字节（缺少签名或 IHDR），未附件') }
  }

  let config: { provider?: string | undefined; model?: string | undefined } | undefined
  try {
    config = host.agent?.session?.requestHeader?.()?.config
  } catch {
    config = undefined
  }
  const provider = options.provider ?? config?.provider
  const model = options.model ?? config?.model
  const llm = service(host, 'llm', host.llm)
  if (llm === undefined || typeof llm.resolveModelInfo !== 'function' || provider === undefined || model === undefined) {
    return { stage: 'no-model-info', note: clipNote('无法确认当前模型是否支持图像输入（缺少 llm 或 provider/model 配置）：未附件，避免请求失败') }
  }

  let info: ModelInfoLike
  try {
    info = await llm.resolveModelInfo(provider, model)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { stage: 'no-model-info', note: clipNote(`模型信息解析失败（${provider}/${model}）：${reason}；未附件`) }
  }
  if (!Array.isArray(info.inputModalities)) {
    return { stage: 'no-model-info', note: clipNote(`模型 ${provider}/${model} 未声明输入模态：无法确认图像支持，未附件`) }
  }
  if (!info.inputModalities.includes('image')) {
    const modalities = info.inputModalities.length === 0 ? '无' : info.inputModalities.join('/')
    return { stage: 'text-only-model', note: clipNote(`当前模型 ${provider}/${model} 的输入模态为 ${modalities}，不支持图像：请换视觉模型或改用文本/文件方式`) }
  }

  const limits = store.imageLimits
  if (limits?.mediaTypes !== undefined && !limits.mediaTypes.includes('image/png')) {
    return { stage: 'unsupported-media', note: clipNote(`附件存储不接受 image/png（允许：${limits.mediaTypes.join('、')}）`) }
  }
  if (limits?.maxImageBytes !== undefined && png.byteLength > limits.maxImageBytes) {
    return { stage: 'too-large', note: clipNote(`PNG ${png.byteLength} 字节超过附件上限 ${limits.maxImageBytes} 字节`) }
  }
  if (limits?.maxMessageImageBytes !== undefined && png.byteLength > limits.maxMessageImageBytes) {
    return { stage: 'too-large', note: clipNote(`PNG ${png.byteLength} 字节超过单条消息图像上限 ${limits.maxMessageImageBytes} 字节`) }
  }
  const pixels = dimensions.width * dimensions.height
  if (limits?.maxImagePixels !== undefined && pixels > limits.maxImagePixels) {
    return { stage: 'too-large', note: clipNote(`PNG ${dimensions.width}×${dimensions.height}（${pixels} 像素）超过上限 ${limits.maxImagePixels} 像素`) }
  }
  if (
    limits?.maxImageDimension !== undefined
    && (dimensions.width > limits.maxImageDimension || dimensions.height > limits.maxImageDimension)
  ) {
    return { stage: 'too-large', note: clipNote(`PNG ${dimensions.width}×${dimensions.height} 超过最大边长 ${limits.maxImageDimension} 像素`) }
  }

  try {
    const ref = await store.saveImage({
      data: png,
      mediaType: 'image/png',
      ...(options.name === undefined ? {} : { name: options.name }),
    })
    if (typeof ref?.attachmentId !== 'string' || ref.attachmentId === '') {
      return { stage: 'save-failed', note: clipNote('附件存储没有返回有效的 attachmentId') }
    }
    const bytes = typeof ref.bytes === 'number' ? ref.bytes : png.byteLength
    return {
      stage: 'attached',
      image: { type: 'image', attachment: ref },
      note: clipNote(`已附件 PNG：${dimensions.width}×${dimensions.height}，${bytes} 字节`),
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { stage: 'save-failed', note: clipNote(`保存图片附件失败：${reason}`) }
  }
}
