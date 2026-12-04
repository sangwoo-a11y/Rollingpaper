import { decryptBytes } from './crypto'

async function fetchAndDecryptAsset(aesKey, assetPath) {
  const res = await fetch(`./${assetPath}`)
  if (!res.ok) {
    throw new Error(`에셋을 불러오지 못했습니다(${res.status}).`)
  }
  const buf = new Uint8Array(await res.arrayBuffer())
  const plain = await decryptBytes(aesKey, buf, `RP1-asset:${assetPath}`)
  const blob = new Blob([plain], { type: 'image/webp' })
  return URL.createObjectURL(blob)
}

export async function decryptAllPhotos(aesKey, manifestPhotos, onProgress) {
  const total = manifestPhotos.length
  if (total === 0) return { photos: [], urls: [] }

  const results = new Array(total)
  const urls = []
  let done = 0
  let cursor = 0
  const CONCURRENCY = Math.min(4, total)

  async function worker() {
    while (cursor < total) {
      const idx = cursor++
      const p = manifestPhotos[idx]
      const [thumbUrl, srcUrl] = await Promise.all([
        fetchAndDecryptAsset(aesKey, p.thumb),
        fetchAndDecryptAsset(aesKey, p.src),
      ])
      urls.push(thumbUrl, srcUrl)
      results[idx] = {
        id: p.id ?? idx,
        src: srcUrl,
        thumb: thumbUrl,
        width: p.width,
        height: p.height,
        color: p.color,
      }
      done++
      onProgress?.(done, total)
    }
  }

  try {
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()))
    return { photos: results, urls }
  } catch (err) {
    for (const url of urls) URL.revokeObjectURL(url)
    throw err
  }
}
