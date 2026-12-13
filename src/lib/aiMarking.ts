import { readJson } from './storage'

/**
 * Optional AI marking with the user's own API keys (Claude, ChatGPT, Gemini).
 * Everything here is kept in this device's localStorage only: keys are never synced or sent anywhere
 * except to the company they belong to.
 */
export type Provider = 'claude' | 'openai' | 'gemini'
export type AiMode = 'off' | 'ask' | 'always'

export interface ProviderSettings {
  key: string
  model: string
  /** A free key (e.g. Gemini's free allowance): tried before paid ones when "free first" is on. */
  free: boolean
}

export interface AiSettings {
  mode: AiMode
  /** Pre-select the AI's mark (the user still taps Save). */
  autoFill: boolean
  freeFirst: boolean
  providers: Partial<Record<Provider, ProviderSettings>>
}

export const PROVIDERS: { id: Provider; name: string; defaultFree: boolean }[] = [
  { id: 'claude', name: 'Claude (Anthropic)', defaultFree: false },
  { id: 'openai', name: 'ChatGPT (OpenAI)', defaultFree: false },
  { id: 'gemini', name: 'Gemini (Google)', defaultFree: true },
]

const KEY = 'qb.ai'
const DEFAULTS: AiSettings = { mode: 'ask', autoFill: true, freeFirst: true, providers: {} }

export function loadAiSettings(): AiSettings {
  return { ...DEFAULTS, ...readJson<AiSettings>(KEY) }
}

export function saveAiSettings(settings: AiSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}

/** Providers with a key and model, in the order they'll be tried. */
export function readyProviders(settings: AiSettings): Provider[] {
  const ready = PROVIDERS.map((p) => p.id).filter((id) => settings.providers[id]?.key && settings.providers[id]?.model)
  if (!settings.freeFirst) return ready
  return [...ready.filter((id) => settings.providers[id]!.free), ...ready.filter((id) => !settings.providers[id]!.free)]
}

// ---------- Models ----------

/** The models this key can use, for the model picker. */
export async function listModels(provider: Provider, key: string): Promise<string[]> {
  if (provider === 'claude') {
    const client = await claudeClient(key)
    const ids: string[] = []
    for await (const model of client.models.list()) ids.push(model.id)
    return ids
  }
  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } })
    if (!res.ok) throw new Error(await errorText(res))
    const body = (await res.json()) as { data: { id: string }[] }
    return body.data
      .map((m) => m.id)
      .filter((id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct)/.test(id))
      .sort()
      .reverse()
  }
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key } })
  if (!res.ok) throw new Error(await errorText(res))
  const body = (await res.json()) as { models: { name: string; supportedGenerationMethods?: string[] }[] }
  return body.models
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /gemini/.test(m.name) && !/(tts|image|embedding)/.test(m.name))
    .map((m) => m.name.replace(/^models\//, ''))
}

// ---------- Marking ----------

export interface MarkRequest {
  /** The question with the student's writing on it. */
  work: Blob
  /** Mark scheme / answer pictures. */
  scheme: Blob[]
  /** Exam question: marks out of `marks`. Non official: correct (1) or incorrect (0). */
  exam: boolean
  marks: number
}

/** One marking point from the scheme, and whether the student's work earns it. */
export interface MarkPoint {
  point: string
  awarded: boolean
}

export interface MarkResult {
  score: number
  reason: string
  /** The scheme's marking points, in order, each ticked or crossed. */
  points: MarkPoint[]
  provider: Provider
  model: string
}

const SCHEMA = {
  type: 'object',
  properties: {
    points: {
      type: 'array',
      description: 'Every marking point in the mark scheme, in order, and whether the student earned it',
      items: {
        type: 'object',
        properties: {
          point: { type: 'string', description: 'The marking point, copied briefly from the mark scheme, with its mark label (e.g. M1, A1, B1) if it has one' },
          awarded: { type: 'boolean' },
        },
        required: ['point', 'awarded'],
        additionalProperties: false,
      },
    },
    score: { type: 'integer', description: 'Marks awarded' },
    reason: { type: 'string', description: 'One or two short sentences explaining the mark' },
  },
  required: ['points', 'score', 'reason'],
  additionalProperties: false,
}

/** How to read a UK exam board mark scheme; applies to every question. */
const SCHEME_RULES = [
  'How to use the mark scheme:',
  '- Go through it point by point. Each marking point (M1, A1, B1, a bullet, a tick, or a point separated by ";" or "/") is earned only if the student\'s own writing actually contains it. Never give a mark because the final answer is right if the scheme gives that mark for working, a method step, a reason or a stated fact that the student did not write.',
  '- Only give full marks for a correct final answer alone when the scheme itself says so (e.g. "correct answer scores full marks" or "answer only").',
  '- Key words: words in bold or underlined in the mark scheme are required. The point is only earned if the student uses that word (or a spelling close enough to be clearly the same word); a vague description or a different scientific term does not count unless the scheme lists it under ALLOW.',
  '- Follow the scheme\'s guidance exactly: ALLOW / ACCEPT (also give the mark for these), IGNORE (neither gains nor loses marks), DO NOT ALLOW / REJECT / NOT (no mark, even if the rest is right), ORA (or reverse argument), AW / AWFW (answers within the range given), ECF / FT (error carried forward from the student\'s own earlier wrong value), "max N" limits, and dependent marks (dM1, or A marks that need their M mark).',
  '- Contradictions: if the student writes a right point and also a wrong point that contradicts it, do not give the mark.',
].join('\n')

function prompt(req: MarkRequest) {
  const task = req.exam
    ? `Award marks out of ${req.marks} strictly by the mark scheme. "score" is the total of the marks earned (0 to ${req.marks}), and must match the points you mark as awarded.`
    : 'This question is marked correct (1) or incorrect (0). "score" is 1 only if the student\'s answer meets the mark scheme / answer provided: the final answer must match (equivalent forms count, e.g. simplified or rearranged), and where the scheme asks for an explanation, reason or method, the student must have written its key points and key words too. Otherwise 0. For a "show that" / proof question, where the answer is given, score 1 only if their working reaches the given result the way the scheme requires.'
  return (
    "You are marking an A-level student's handwritten answer against the official mark scheme, as an exam board examiner would. Always mark against the mark scheme provided, never your own solution or the final answer alone.\n" +
    "Image 1 is the question with the student's handwritten working written on it and below it. " +
    `The remaining image${req.scheme.length > 1 ? 's are' : ' is'} the official mark scheme / worked answer.\n` +
    `${SCHEME_RULES}\n${task}\nIgnore printed text that is part of the question. If there is no real attempt, give 0.\n` +
    'Reply with JSON only: {"points": [{"point": "<marking point from the scheme>", "awarded": true|false}, ...], "score": <integer>, "reason": "<one or two short sentences for the student, naming the mark scheme points or key words they missed>"}.'
  )
}

/** Try each ready provider in order (free ones first if chosen); the first that answers wins. */
export async function markWithAi(settings: AiSettings, req: MarkRequest): Promise<MarkResult> {
  const order = readyProviders(settings)
  if (!order.length) throw new Error('Add an AI key and pick a model in Settings → AI marking first.')
  // The AI always marks against the mark scheme: without one there is nothing fair to mark against.
  if (!req.scheme.length) throw new Error('This question has no mark scheme, so it can’t be marked by AI.')
  const errors: string[] = []
  for (const provider of order) {
    const { key, model } = settings.providers[provider]!
    try {
      const raw = await callProvider(provider, key, model, req)
      const max = req.exam ? req.marks : 1
      const score = Math.max(0, Math.min(max, Math.round(Number(raw.score))))
      if (!Number.isFinite(score)) throw new Error('The AI gave an answer the app could not read.')
      return { score, reason: String(raw.reason ?? ''), points: readPoints(raw.points), provider, model }
    } catch (e) {
      errors.push(`${PROVIDERS.find((p) => p.id === provider)!.name}: ${(e as Error).message}`)
    }
  }
  throw new Error(errors.join('\n'))
}

async function callProvider(provider: Provider, key: string, model: string, req: MarkRequest) {
  const images = [req.work, ...req.scheme]
  const encoded = await Promise.all(images.map(async (b) => ({ type: b.type || 'image/jpeg', data: await base64(b) })))
  const text = prompt(req)
  if (provider === 'claude') return callClaude(key, model, text, encoded)
  if (provider === 'openai') return callOpenAi(key, model, text, encoded)
  return callGemini(key, model, text, encoded)
}

type Encoded = { type: string; data: string }
type Raw = { score: unknown; reason: unknown; points?: unknown }

function readPoints(raw: unknown): MarkPoint[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((p): p is { point: unknown; awarded: unknown } => !!p && typeof p === 'object')
    .map((p) => ({ point: String(p.point ?? '').trim(), awarded: p.awarded === true }))
    .filter((p) => p.point)
}

async function claudeClient(key: string) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // The key is the user's own, typed into this device's Settings: calling from the browser is intended.
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true })
}

async function callClaude(key: string, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = await claudeClient(key)
  try {
    return await claudeRequest(client, model, text, images)
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Error('the key was not accepted')
    if (e instanceof Anthropic.RateLimitError) throw new Error('out of allowance or too many requests right now')
    if (e instanceof Anthropic.NotFoundError) throw new Error('that model is not available for this key')
    if (e instanceof Anthropic.APIError) throw new Error(`error ${e.status ?? ''} (${e.message})`)
    throw e
  }
}

async function claudeRequest(client: Awaited<ReturnType<typeof claudeClient>>, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const response = await client.messages.create({
    model,
    max_tokens: 16000,
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((img) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: img.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: img.data },
          })),
          { type: 'text' as const, text },
        ],
      },
    ],
  })
  if (response.stop_reason === 'refusal') throw new Error('Claude declined to mark this one.')
  const block = response.content.find((b) => b.type === 'text')
  return parse(block && block.type === 'text' ? block.text : '')
}

async function callOpenAi(key: string, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text },
            ...images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.type};base64,${img.data}` } })),
          ],
        },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'mark', strict: true, schema: SCHEMA } },
    }),
  })
  if (!res.ok) throw new Error(await errorText(res))
  const body = (await res.json()) as { choices: { message: { content: string | null; refusal?: string | null } }[] }
  const message = body.choices[0]?.message
  if (message?.refusal) throw new Error('ChatGPT declined to mark this one.')
  return parse(message?.content ?? '')
}

async function callGemini(key: string, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text }, ...images.map((img) => ({ inline_data: { mime_type: img.type, data: img.data } }))] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            points: {
              type: 'ARRAY',
              items: { type: 'OBJECT', properties: { point: { type: 'STRING' }, awarded: { type: 'BOOLEAN' } }, required: ['point', 'awarded'] },
            },
            score: { type: 'INTEGER' },
            reason: { type: 'STRING' },
          },
          required: ['points', 'score', 'reason'],
          propertyOrdering: ['points', 'score', 'reason'],
        },
      },
    }),
  })
  if (!res.ok) throw new Error(await errorText(res))
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  return parse(body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '')
}

function parse(text: string): Raw {
  const json = /\{[\s\S]*\}/.exec(text)?.[0]
  if (!json) throw new Error('The AI gave an answer the app could not read.')
  return JSON.parse(json) as Raw
}

async function errorText(res: Response) {
  let detail = ''
  try {
    const body = await res.json()
    detail = body?.error?.message ?? ''
  } catch {
    // not JSON
  }
  const why =
    res.status === 401 || res.status === 403 ? 'the key was not accepted'
      : res.status === 429 ? 'out of free allowance or too many requests right now'
        : res.status === 404 ? 'that model is not available for this key'
          : `error ${res.status}`
  return detail ? `${why} (${detail})` : why
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
