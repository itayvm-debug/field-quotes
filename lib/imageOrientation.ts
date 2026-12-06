// Detects whether an image is displayed portrait or landscape, from its bytes.
// Handles PNG, GIF, WebP and JPEG — for JPEG, the EXIF orientation tag is
// applied the same way @react-pdf/image does (orientation 5–8 swaps width
// and height), so the result matches what the PDF actually shows.

export type ImageOrientation = 'portrait' | 'landscape'

export interface ImageDims {
  width: number
  height: number
}

function jpegExifOrientation(buf: Buffer, start: number, len: number): number | null {
  // APP1 payload: "Exif\0\0" + TIFF header
  if (len < 14 || buf.toString('ascii', start, start + 4) !== 'Exif') return null
  const tiff = start + 6
  const end = start + len
  const order = buf.toString('ascii', tiff, tiff + 2)
  if (order !== 'II' && order !== 'MM') return null
  const le = order === 'II'
  const u16 = (o: number) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o))
  const u32 = (o: number) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o))
  if (tiff + 8 > end) return null
  const ifd = tiff + u32(tiff + 4)
  if (ifd + 2 > end) return null
  const count = u16(ifd)
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12
    if (entry + 12 > end) break
    if (u16(entry) === 0x0112) return u16(entry + 8)
  }
  return null
}

function jpegDims(buf: Buffer): ImageDims | null {
  let i = 2
  let orientation: number | null = null
  let dims: ImageDims | null = null
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return dims
    const marker = buf[i + 1]
    if (marker === 0xff) { i += 1; continue } // fill byte
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
    if (marker === 0xd9 || marker === 0xda) break // EOI / start of scan
    const segLen = buf.readUInt16BE(i + 2)
    if (segLen < 2) break
    if (marker === 0xe1 && orientation === null) {
      orientation = jpegExifOrientation(buf, i + 4, segLen - 2)
    }
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof && !dims && i + 9 <= buf.length) {
      dims = { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) }
    }
    i += 2 + segLen
  }
  if (!dims) return null
  return orientation !== null && orientation > 4 ? { width: dims.height, height: dims.width } : dims
}

/** Displayed dimensions of an image, or null when the format is not recognised. */
export function readImageDims(buf: Buffer): ImageDims | null {
  try {
    if (buf.length < 24) return null
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
    }
    if (buf.toString('ascii', 0, 4) === 'GIF8') {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) }
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) return jpegDims(buf)
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16)
      if (chunk === 'VP8 ' && buf.length >= 30) {
        return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff }
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const bits = buf.readUInt32LE(21)
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
      }
      if (chunk === 'VP8X' && buf.length >= 30) {
        return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 }
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * 'portrait' when the displayed image is clearly taller than wide (ratio ≥ 1.1),
 * otherwise 'landscape' (square-ish and unknown images keep the classic layout).
 */
export function detectImageOrientation(buf: Buffer | null | undefined): ImageOrientation {
  if (!buf) return 'landscape'
  const dims = readImageDims(buf)
  if (!dims || !dims.width || !dims.height) return 'landscape'
  return dims.height / dims.width >= 1.1 ? 'portrait' : 'landscape'
}
