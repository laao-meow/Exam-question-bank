import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { db, saveBlob, uid, type Region, type SourceDoc } from '../db'

GlobalWorkerOptions.workerSrc = workerUrl

/** A loaded source document that can render any of its pages to a canvas. */
export interface LoadedSource {
  pageCount: number
  /** Page size in CSS pixels at scale 1. */
  pageSize(page: number): Promise<{ width: number; height: number }>
  render(page: number, scale: number): Promise<HTMLCanvasElement>
}

const cache = new Map<string, Promise<LoadedSource>>()

export function loadSource(src: SourceDoc): Promise<LoadedSource> {
  let p = cache.get(src.id)
  if (!p) {
    p = open(src)
    cache.set(src.id, p)
    p.catch(() => cache.delete(src.id))
  }
  return p
}

export function forgetSource(id: string) {
  cache.delete(id)
}

async function open(src: SourceDoc): Promise<LoadedSource> {
  const stored = await db.blobs.get(src.blobId)
  if (!stored) throw new Error('Source file is missing')
  if (src.kind === 'pdf') return openPdf(await stored.blob.arrayBuffer())
  return openImage(stored.blob)
}

async function openPdf(data: ArrayBuffer): Promise<LoadedSource> {
  const pdf: PDFDocumentProxy = await getDocument({ data }).promise
  return {
    pageCount: pdf.numPages,
    async pageSize(page) {
      const vp = (await pdf.getPage(page + 1)).getViewport({ scale: 1 })
      return { width: vp.width, height: vp.height }
    },
    async render(page, scale) {
      const p = await pdf.getPage(page + 1)
      const viewport = p.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      await p.render({ canvas, viewport, background: '#ffffff' }).promise
      return canvas
    },
  }
}

async function openImage(blob: Blob): Promise<LoadedSource> {
  const bmp = await createImageBitmap(blob)
  return {
    pageCount: 1,
    async pageSize() {
      return { width: bmp.width, height: bmp.height }
    },
    async render(_page, scale) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bmp.width * scale)
      canvas.height = Math.round(bmp.height * scale)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      return canvas
    },
  }
}

/** Store an uploaded file as a source document. */
export async function importFile(file: File): Promise<SourceDoc> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
  if (!isPdf && !file.type.startsWith('image/')) throw new Error(`${file.name} is not a PDF or image`)
  const blobId = await saveBlob(file)
  const src: SourceDoc = {
    id: uid(),
    name: file.name.replace(/\.[^.]+$/, ''),
    kind: isPdf ? 'pdf' : 'image',
    blobId,
    pageCount: 1,
    createdAt: Date.now(),
  }
  try {
    const loaded = await loadSource(src)
    src.pageCount = loaded.pageCount
  } catch (e) {
    await db.blobs.delete(blobId)
    forgetSource(src.id)
    throw new Error(`Could not open ${file.name}: ${(e as Error).message}`)
  }
  await db.sources.add(src)
  return src
}

/** PDF pages are rendered at this scale for crops (≈ 180 dpi), images at full size. */
const PDF_CROP_SCALE = 2.5
const MAX_CROP_SIDE = 2400

/** Cut each region out of its source and store it as an image; returns the new blob ids. */
export async function cropRegions(regions: Region[]): Promise<string[]> {
  const ids: string[] = []
  const pageCanvases = new Map<string, HTMLCanvasElement>()
  for (const r of regions) {
    const src = await db.sources.get(r.sourceId)
    if (!src) throw new Error('Source document was deleted')
    const key = `${r.sourceId}:${r.page}`
    let page = pageCanvases.get(key)
    if (!page) {
      page = await (await loadSource(src)).render(r.page, src.kind === 'pdf' ? PDF_CROP_SCALE : 1)
      pageCanvases.set(key, page)
    }
    const sx = Math.round(r.x * page.width)
    const sy = Math.round(r.y * page.height)
    const sw = Math.max(1, Math.round(r.w * page.width))
    const sh = Math.max(1, Math.round(r.h * page.height))
    const shrink = Math.min(1, MAX_CROP_SIDE / Math.max(sw, sh))
    const out = document.createElement('canvas')
    out.width = Math.round(sw * shrink)
    out.height = Math.round(sh * shrink)
    out.getContext('2d')!.drawImage(page, sx, sy, sw, sh, 0, 0, out.width, out.height)
    const blob = await canvasToBlob(out)
    ids.push(await saveBlob(blob, out.width, out.height))
  }
  return ids
}

async function canvasToBlob(c: HTMLCanvasElement): Promise<Blob> {
  const webp = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/webp', 0.9))
  if (webp && webp.type === 'image/webp') return webp
  const png = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/png'))
  if (!png) throw new Error('Could not encode image')
  return png
}
