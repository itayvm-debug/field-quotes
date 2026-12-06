import { describe, it, expect } from 'vitest'
import { readImageDims, detectImageOrientation } from '@/lib/imageOrientation'

// Minimal JPEG: SOI, optional APP1/EXIF with an orientation tag, SOF0, EOI.
function jpeg(width: number, height: number, orientation?: number, byteOrder: 'II' | 'MM' = 'MM'): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])]
  // APP0 (JFIF) first, like real cameras/phones often do
  const jfif = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0])
  parts.push(jfif)
  if (orientation !== undefined) {
    const le = byteOrder === 'II'
    const tiff = Buffer.alloc(8 + 2 + 12 + 4)
    tiff.write(byteOrder, 0, 'ascii')
    if (le) { tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4); tiff.writeUInt16LE(1, 8) }
    else { tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4); tiff.writeUInt16BE(1, 8) }
    const e = 10
    if (le) { tiff.writeUInt16LE(0x0112, e); tiff.writeUInt16LE(3, e + 2); tiff.writeUInt32LE(1, e + 4); tiff.writeUInt16LE(orientation, e + 8) }
    else { tiff.writeUInt16BE(0x0112, e); tiff.writeUInt16BE(3, e + 2); tiff.writeUInt32BE(1, e + 4); tiff.writeUInt16BE(orientation, e + 8) }
    const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff])
    const hdr = Buffer.alloc(4)
    hdr[0] = 0xff; hdr[1] = 0xe1; hdr.writeUInt16BE(payload.length + 2, 2)
    parts.push(hdr, payload)
  }
  const sof = Buffer.alloc(19)
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2); sof[4] = 8
  sof.writeUInt16BE(height, 5); sof.writeUInt16BE(width, 7)
  parts.push(sof, Buffer.from([0xff, 0xd9]))
  return Buffer.concat(parts)
}

function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20)
  return b
}

describe('readImageDims', () => {
  it('reads JPEG dimensions without EXIF', () => {
    expect(readImageDims(jpeg(1280, 720))).toEqual({ width: 1280, height: 720 })
  })

  it('swaps JPEG dimensions for EXIF orientation 5–8 (phone held upright)', () => {
    for (const o of [5, 6, 7, 8]) {
      expect(readImageDims(jpeg(1280, 720, o))).toEqual({ width: 720, height: 1280 })
      expect(readImageDims(jpeg(1280, 720, o, 'II'))).toEqual({ width: 720, height: 1280 })
    }
  })

  it('keeps JPEG dimensions for EXIF orientation 1–4', () => {
    for (const o of [1, 2, 3, 4]) expect(readImageDims(jpeg(1280, 720, o))).toEqual({ width: 1280, height: 720 })
  })

  it('reads PNG dimensions', () => {
    expect(readImageDims(png(600, 900))).toEqual({ width: 600, height: 900 })
  })

  it('returns null for unknown or truncated data', () => {
    expect(readImageDims(Buffer.from('not an image at all, just text'))).toBeNull()
    expect(readImageDims(jpeg(1280, 720, 6).subarray(0, 30))).toBeNull()
  })
})

describe('detectImageOrientation', () => {
  it('portrait photo taken on a phone (landscape pixels + EXIF 6)', () => {
    expect(detectImageOrientation(jpeg(1280, 720, 6))).toBe('portrait')
  })
  it('landscape photo', () => {
    expect(detectImageOrientation(jpeg(1280, 720))).toBe('landscape')
    expect(detectImageOrientation(jpeg(1280, 720, 1))).toBe('landscape')
  })
  it('plain portrait pixels', () => {
    expect(detectImageOrientation(png(720, 1280))).toBe('portrait')
  })
  it('square-ish and unknown images keep the classic (landscape) layout', () => {
    expect(detectImageOrientation(png(1000, 1050))).toBe('landscape')
    expect(detectImageOrientation(null)).toBe('landscape')
    expect(detectImageOrientation(Buffer.from('garbage-garbage-garbage-garbage'))).toBe('landscape')
  })
})
