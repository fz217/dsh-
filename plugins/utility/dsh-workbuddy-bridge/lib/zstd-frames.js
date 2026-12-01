import zlib from 'node:zlib'

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

function magicOffsets(buf) {
  const out = []
  for (let i = 0; i <= buf.length - 4; i++) {
    if (buf[i] === MAGIC[0] && buf[i + 1] === MAGIC[1] && buf[i + 2] === MAGIC[2] && buf[i + 3] === MAGIC[3]) {
      out.push(i)
    }
  }
  return out
}

function isJsonl(text) {
  if (!text || !text.includes('\n')) return false
  const lines = text.split('\n').filter((l) => l.trim())
  if (lines.length === 0) return false
  for (const line of lines) {
    try {
      const obj = JSON.parse(line)
      if (!obj || typeof obj !== 'object' || typeof obj.type !== 'string') return false
    } catch {
      return false
    }
  }
  return true
}

/**
 * dsh persists a session as concatenated independent zstd frames.
 * Node's zstdDecompressSync only decodes the first frame, so we split on
 * frame magic and validate each candidate by decoding to JSONL.
 */
export function decodeZstdFrames(buf) {
  if (!Buffer.isBuffer(buf)) throw new TypeError('decodeZstdFrames expects a Buffer')
  if (!buf.length) return ''
  const magics = magicOffsets(buf)
  if (magics.length === 0) throw new Error('no zstd frame magic found')

  const chunks = []
  let cursor = magics[0]
  let guard = 0

  while (cursor < buf.length && guard++ < magics.length + 2) {
    const candidates = magics.filter((m) => m > cursor)
    let decoded = null

    for (const end of candidates) {
      try {
        const text = zlib.zstdDecompressSync(buf.subarray(cursor, end)).toString('utf8')
        if (isJsonl(text)) {
          decoded = text
          cursor = end
          break
        }
      } catch {
        // candidate magic was data, not a real frame boundary
      }
    }

    if (decoded === null) {
      // final frame may be the only remaining candidate
      try {
        const text = zlib.zstdDecompressSync(buf.subarray(cursor)).toString('utf8')
        if (isJsonl(text)) {
          decoded = text
          cursor = buf.length
        }
      } catch {
        // incomplete trailing frame: keep the valid prefix
      }
    }

    if (decoded === null) break
    chunks.push(decoded)
    if (cursor >= buf.length) break
  }

  return chunks.join('\n')
}

export function decodeSessionFile(filePath, fs) {
  const buf = fs.readFileSync(filePath)
  if (filePath.endsWith('.zstd')) return decodeZstdFrames(buf)
  return buf.toString('utf8')
}
