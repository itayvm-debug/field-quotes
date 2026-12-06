// Server-only: prepares the quote's project photo for the PDF.
//
// The crop screen used to save every project photo as 16:9. With "הצג הכל"
// (fit = contain) a portrait photo was stored centred between white side bars,
// so by its pixel size it looks landscape and became a narrow strip in the PDF.
// For such images we trim the white bars and treat the photo as portrait.

import { detectImageOrientation, readImageDims, type ImageOrientation } from '@/lib/imageOrientation'

export interface PreparedProjectImage {
  orientation: ImageOrientation
  /** Replacement image (data URL) when the stored file was trimmed; null → use the stored file as is. */
  dataUrl: string | null
}

/**
 * Trims white bars on the left and right of a letterboxed portrait photo.
 * Returns the trimmed JPEG only when the bars are side bars of similar width
 * (the photo is centred and keeps its full height) and what remains is portrait —
 * otherwise null, so a real photo is never cut.
 */
export async function trimWhiteSideBars(buf: Buffer): Promise<Buffer | null> {
  const orig = readImageDims(buf)
  if (!orig || orig.width <= orig.height) return null
  // Loaded lazily: if the native module ever fails to load, only this trim is
  // skipped (the caller falls back to the classic layout) — the PDF still renders.
  const { default: sharp } = await import('sharp')
  const { data, info } = await sharp(buf)
    .rotate() // apply EXIF orientation first, like the PDF does
    .trim({ background: '#ffffff', threshold: 24 })
    .jpeg({ quality: 90 })
    .toBuffer({ resolveWithObject: true })
  const left = -(info.trimOffsetLeft ?? 0)
  const top = -(info.trimOffsetTop ?? 0)
  const right = orig.width - info.width - left
  const minBar = orig.width * 0.05
  const fullHeight = top <= 2 && info.height >= orig.height - 4
  const sideBars = left >= minBar && right >= minBar && Math.abs(left - right) <= orig.width * 0.03
  const portrait = info.height / info.width >= 1.1
  return fullHeight && sideBars && portrait ? data : null
}

export async function prepareProjectImage(
  buf: Buffer | null,
  fit: 'cover' | 'contain',
): Promise<PreparedProjectImage> {
  if (!buf) return { orientation: 'landscape', dataUrl: null }
  const orientation = detectImageOrientation(buf)
  if (orientation === 'portrait' || fit !== 'contain') return { orientation, dataUrl: null }
  try {
    const trimmed = await trimWhiteSideBars(buf)
    if (trimmed) return { orientation: 'portrait', dataUrl: 'data:image/jpeg;base64,' + trimmed.toString('base64') }
  } catch {
    // unreadable → keep the classic layout
  }
  return { orientation, dataUrl: null }
}
