#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const platformPackage = `@isnifer/xct-${process.platform}-${process.arch}`
const binary = (() => {
  try {
    return createRequire(import.meta.url).resolve(`${platformPackage}/xct`)
  } catch {
    console.error(
      `xct: ${platformPackage} is not installed; xct runs on macOS, on Apple silicon (darwin-arm64) or Intel (darwin-x64).`,
    )
    return process.exit(1)
  }
})()

const xct = spawn(binary, process.argv.slice(2), { stdio: 'inherit' })
process.on('SIGINT', () => {})
process.on('SIGTERM', () => xct.kill('SIGTERM'))
xct.on('exit', (code, signal) => {
  if (signal === null) {
    process.exit(code ?? 1)
  }
  process.removeAllListeners(signal)
  process.kill(process.pid, signal)
})
