import { createHash, randomBytes } from 'node:crypto'

const base64url = (buffer: Buffer) => buffer.toString('base64url')

export function pkcePair() {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  return { verifier, challenge, state: base64url(randomBytes(16)) }
}
