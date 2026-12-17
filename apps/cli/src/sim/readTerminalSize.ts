import { dlopen, FFIType, ptr } from 'bun:ffi'

/** `TIOCGWINSZ` of `sys/ttycom.h`: read a terminal's size in cells and in pixels. */
const TIOCGWINSZ = 0x40_08_74_68
const STDOUT = 1

/**
 * The size of the terminal on standard output, in cells and in pixels (0 when the terminal does not say). `ioctl` is
 * variadic: on Apple silicon its third argument goes on the stack, which bun:ffi reaches only past the eight register
 * arguments; on Intel it goes in a register like any other.
 */
export default function readTerminalSize() {
  const { i32, u64 } = FFIType
  const size = new Uint16Array(4)
  const status =
    process.arch === 'arm64'
      ? dlopen('/usr/lib/libSystem.B.dylib', {
          ioctl: { args: [i32, u64, u64, u64, u64, u64, u64, u64, FFIType.ptr], returns: i32 },
        }).symbols.ioctl(STDOUT, TIOCGWINSZ, 0, 0, 0, 0, 0, 0, ptr(size))
      : dlopen('/usr/lib/libSystem.B.dylib', {
          ioctl: { args: [i32, u64, FFIType.ptr], returns: i32 },
        }).symbols.ioctl(STDOUT, TIOCGWINSZ, ptr(size))
  const [rows = 0, columns = 0, width = 0, height = 0] = status === 0 ? size : []
  return { columns, rows, width, height }
}
