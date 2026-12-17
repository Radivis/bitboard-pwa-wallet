import { describe, expect, it } from 'vitest'
import { base64ToBytes, bytesToBase64 } from '@/lib/shared/base64-bytes'

describe('base64 bytes', () => {
  it('round-trips arbitrary bytes', () => {
    const bytes = new Uint8Array([0, 1, 127, 128, 254, 255])

    const encoded = bytesToBase64(bytes)

    expect(encoded).toBe('AAF/gP7/')
    expect([...base64ToBytes(encoded)]).toEqual([...bytes])
  })
})
