/**
 * Why the system refused, as it said it: the message of the error it raised (`ENOSPC: no space left on device, write`)
 * when the `PlatformError` of Effect kept it as its cause, else the error's own message.
 */
export default function explainPlatformError(error: Error): string {
  return error.cause instanceof Error ? error.cause.message : error.message
}
