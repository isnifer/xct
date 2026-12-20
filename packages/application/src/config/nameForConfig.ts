/**
 * A name the configuration takes for a scheme or a model, lower case letters, digits and dashes, not one of `taken`:
 * `iPhone 18 Pro` is `iphone-18-pro`, and `iphone-18-pro-2` when that is taken.
 */
export default function nameForConfig(text: string, taken: ReadonlyArray<string>): string {
  const base = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(part => part.length > 0)
    .join('-')
  const free = (copy: number): string => {
    const name = copy === 1 ? base : `${base}-${copy}`
    return taken.includes(name) ? free(copy + 1) : name
  }

  return free(1)
}
