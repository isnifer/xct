import { describe, expect, it } from 'vitest'
import formatScreenFrame from './formatScreenFrame'

const pngOf = (width: number, height: number, bytes = 24) => {
  const png = new Uint8Array(bytes)
  const view = new DataView(png.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return png
}
const CELL = { width: 10, height: 20 }
const placement = (frame: string) => frame.slice(0, frame.indexOf('\u001B_G'))
const keysOf = (frame: string) => [...frame.matchAll(/\u001B_G([^;]*);/g)].map(([, keys]) => keys)

describe(formatScreenFrame, () => {
  it('fits a landscape screen to the width and centers it between the header and the bottom', () => {
    const frame = formatScreenFrame(pngOf(1920, 1080), 'tv · Apple TV', 100, 40, CELL)

    expect([placement(frame), keysOf(frame)]).toStrictEqual([
      '\u001B[H\u001B[2Ktv · Apple TV\u001B[7;1H',
      ['a=T,f=100,i=1,q=2,C=1,c=100,m=0'],
    ])
  })

  it('fits a portrait screen to the rows and centers it between the sides', () => {
    const frame = formatScreenFrame(pngOf(1206, 2622), 'iphone · iPhone 18 Pro', 100, 40, CELL)

    expect([placement(frame), keysOf(frame)]).toStrictEqual([
      '\u001B[H\u001B[2Kiphone · iPhone 18 Pro\u001B[2;32H',
      ['a=T,f=100,i=1,q=2,C=1,r=40,m=0'],
    ])
  })

  it('fits to the rows at the left when the terminal does not give its cell size', () => {
    const frame = formatScreenFrame(pngOf(1920, 1080), 'tv', 100, 40, { width: 0, height: 0 })

    expect([placement(frame), keysOf(frame)]).toStrictEqual([
      '\u001B[H\u001B[2Ktv\u001B[2;1H',
      ['a=T,f=100,i=1,q=2,C=1,r=40,m=0'],
    ])
  })

  it('sends a large screen in chunks of 4096 base64 characters, each saying whether more follow', () => {
    const frame = formatScreenFrame(pngOf(1920, 1080, 6145), 'tv', 100, 40, CELL)

    expect(keysOf(frame)).toStrictEqual(['a=T,f=100,i=1,q=2,C=1,c=100,m=1', 'm=1', 'm=0'])
  })
})
