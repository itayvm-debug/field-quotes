import { describe, it, expect } from 'vitest'
import sharp from 'sharp'
import { trimWhiteSideBars, prepareProjectImage } from '@/lib/pdf/projectImage'
import { readImageDims } from '@/lib/imageOrientation'

const photo = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 90, g: 120, b: 80 } } }).png().toBuffer()

// What the crop screen saved for a portrait photo with "הצג הכל": centred on a white 16:9 canvas
async function letterboxed(contentW: number, left: number, W = 1280, H = 720): Promise<Buffer> {
  return sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } })
    .composite([{ input: await photo(contentW, H), left, top: 0 }])
    .jpeg({ quality: 92 })
    .toBuffer()
}

describe('trimWhiteSideBars', () => {
  it('trims the white side bars of a letterboxed portrait photo', async () => {
    const out = await trimWhiteSideBars(await letterboxed(405, 437))
    expect(out).not.toBeNull()
    const dims = readImageDims(out!)!
    expect(dims.height).toBe(720)
    expect(Math.abs(dims.width - 405)).toBeLessThanOrEqual(4)
  })

  it('leaves a normal landscape photo alone', async () => {
    const plain = await sharp(await photo(1280, 720)).jpeg().toBuffer()
    expect(await trimWhiteSideBars(plain)).toBeNull()
  })

  it('does not cut a photo whose white area is only on one side', async () => {
    expect(await trimWhiteSideBars(await letterboxed(405, 100))).toBeNull()
  })

  it('does not trim when what remains would not be portrait', async () => {
    expect(await trimWhiteSideBars(await letterboxed(900, 190))).toBeNull()
  })
})

describe('prepareProjectImage', () => {
  it('portrait letterboxed + contain → trimmed portrait image', async () => {
    const r = await prepareProjectImage(await letterboxed(405, 437), 'contain')
    expect(r.orientation).toBe('portrait')
    expect(r.dataUrl).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('cover images are used as stored (they were cropped on purpose)', async () => {
    const r = await prepareProjectImage(await letterboxed(405, 437), 'cover')
    expect(r).toEqual({ orientation: 'landscape', dataUrl: null })
  })

  it('a real portrait file needs no trimming', async () => {
    const r = await prepareProjectImage(await sharp(await photo(960, 1280)).jpeg().toBuffer(), 'cover')
    expect(r).toEqual({ orientation: 'portrait', dataUrl: null })
  })

  it('no image or garbage → classic layout', async () => {
    expect(await prepareProjectImage(null, 'contain')).toEqual({ orientation: 'landscape', dataUrl: null })
    expect(await prepareProjectImage(Buffer.from('garbage-garbage-garbage-garbage'), 'contain'))
      .toEqual({ orientation: 'landscape', dataUrl: null })
  })
})
