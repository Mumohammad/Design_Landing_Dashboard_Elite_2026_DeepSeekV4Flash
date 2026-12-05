export async function readZatcaGatewayJson(response: Response, maxBytes: number): Promise<unknown> {
  if (Number(response.headers.get("content-length")) > maxBytes || !response.body) throw new Error()
  const reader = response.body.getReader()
  let bytes = Buffer.alloc(16 * 1024)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const nextLength = length + value.byteLength
      if (nextLength > maxBytes) throw new Error()
      if (nextLength > bytes.length) {
        const expanded = Buffer.alloc(Math.max(nextLength, bytes.length * 2))
        bytes.copy(expanded, 0, 0, length)
        bytes = expanded
      }
      bytes.set(value, length)
      length = nextLength
    }
  } finally {
    reader.releaseLock()
  }
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length))
  return JSON.parse(text)
}
