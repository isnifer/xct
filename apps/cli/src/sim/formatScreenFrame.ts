const ESCAPE = '\u001B'
const CHUNK = 4096

/**
 * One frame of a simulator's screen in the Kitty graphics protocol (https://sw.kovidgoyal.net/kitty/graphics-protocol/),
 * which Kitty, Ghostty and Rex draw: the header on the first line, the screen under it in a box of `columns` × `rows`
 * cells, as large as the box allows and centered in it. `cell` is a cell's size in pixels, 0 when the terminal does not
 * say: then the rows decide and the screen stays at the left. It replaces the last frame; `q=2` keeps the terminal
 * from answering on standard input.
 */
export default function formatScreenFrame(
  png: Uint8Array,
  header: string,
  columns: number,
  rows: number,
  cell: { readonly width: number; readonly height: number },
) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
  const [width, height] = [16, 20].map(at => (png.length >= at + 4 ? view.getUint32(at) : 0))
  const known = width > 0 && height > 0 && cell.width > 0 && cell.height > 0
  const heightAtWidth = known
    ? Math.ceil((columns * cell.width * height) / (width * cell.height))
    : Number.POSITIVE_INFINITY
  const byWidth = heightAtWidth <= rows
  const top = byWidth ? Math.floor((rows - heightAtWidth) / 2) : 0
  const left =
    known && !byWidth
      ? Math.max(
          Math.floor(
            (columns - Math.ceil((rows * cell.height * width) / (height * cell.width))) / 2,
          ),
          0,
        )
      : 0
  const data = Buffer.from(png).toString('base64')
  const chunks = Array.from({ length: Math.ceil(data.length / CHUNK) }, (_, index) =>
    data.slice(index * CHUNK, (index + 1) * CHUNK),
  )
  return [
    `${ESCAPE}[H${ESCAPE}[2K${header}${ESCAPE}[${2 + top};${1 + left}H`,
    ...chunks.map((chunk, index) => {
      const more = index < chunks.length - 1 ? 1 : 0
      const keys =
        index === 0
          ? `a=T,f=100,i=1,q=2,C=1,${byWidth ? `c=${columns}` : `r=${rows}`},m=${more}`
          : `m=${more}`
      return `${ESCAPE}_G${keys};${chunk}${ESCAPE}\\`
    }),
  ].join('')
}
