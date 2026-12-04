import fs from 'node:fs'
import path from 'node:path'
import {
  encryptBytes,
  encryptManifest,
  importContentKey,
  KEY_BYTES,
  normalizePassword,
  randomBytes,
  randomHex,
  wrapKey,
} from '../src/lock/crypto.js'
import { loadMessagesFile, MessagesError } from './content-messages.mjs'
import { collectAndProcessPhotos } from './vite-plugin-photos.mjs'

// SITE_LOCK=1 일 때만 동작하는 잠금 빌드 플러그인.
// - 빌드할 때마다 새 무작위 콘텐츠 키(K)를 만들어 메시지·사진을 암호화하고, SITE_PASSWORD 로 감싼 K(RP1.)만 넣는다.
//   K 자체는 어디에도 저장하지 않으므로, 비밀번호를 바꾸려면 SITE_PASSWORD 를 바꾸고 다시 배포하면 된다(이전 비밀번호는 바로 무효).
// - SITE_LOCK 이 꺼져 있으면 virtual:site-lock 에 LOCKED=false 만 내보내고 아무것도 바꾸지 않는다.

const VIRTUAL_ID = 'virtual:site-lock'
const RESOLVED_VIRTUAL_ID = '\0' + VIRTUAL_ID
const LOCKED_DESC = '07 또래장 혜린이에게 보내는 롤링페이퍼예요. 비밀번호를 아는 사람만 볼 수 있어요 ✨'

const isLockEnabled = () => process.env.SITE_LOCK === '1'

function replaceMetaContent(html, attrName, attrValue, newContent) {
  const re = new RegExp(`(<meta\\s+[^>]*${attrName}="${attrValue}"[^>]*content=")[^"]*("[^>]*>)`, 'i')
  if (re.test(html)) {
    return html.replace(re, `$1${newContent}$2`)
  }
  const reRev = new RegExp(`(<meta\\s+[^>]*content=")[^"]*("[^>]*${attrName}="${attrValue}"[^>]*>)`, 'i')
  return html.replace(reRev, `$1${newContent}$2`)
}

export default function siteLockPlugin(options = {}) {
  let rootDir = process.cwd()
  let isBuild = false
  let lockConfig = null
  const devAssets = new Map()

  async function resolveLockConfig() {
    if (lockConfig) return lockConfig
    const password = normalizePassword(process.env.SITE_PASSWORD || '')
    if (!password) {
      throw new Error('[site-lock] SITE_LOCK=1 에는 SITE_PASSWORD(사이트 비밀번호)가 반드시 필요해요.')
    }
    const rawK = randomBytes(KEY_BYTES)
    try {
      lockConfig = { lockWrap: await wrapKey(rawK, password), aesKey: await importContentKey(rawK) }
    } finally {
      rawK.fill(0)
    }
    return lockConfig
  }

  return {
    name: 'vite-plugin-site-lock',

    configResolved(config) {
      rootDir = config.root
      isBuild = config.command === 'build'
      lockConfig = null
    },

    async buildStart() {
      if (!isLockEnabled()) return
      // 환경변수 누락·형식 오류·키 불일치를 번들 시작 시점에 즉시 실패(fail-closed)
      await resolveLockConfig()
    },

    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID
      return null
    },

    async load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null

      if (!isLockEnabled()) {
        return [
          'export const LOCKED = false;',
          'export const LOCK_WRAP = null;',
          'export const ENCRYPTED_MANIFEST = null;',
          '',
        ].join('\n')
      }

      const { lockWrap, aesKey } = await resolveLockConfig()

      // 1) 메시지 읽기(잠금 빌드에서는 누락·비어 있음 모두 fail-closed)
      const msgLabel = options.messagesFile || 'content/messages.json'
      const msgPath = path.resolve(rootDir, msgLabel)
      let msgResult
      try {
        msgResult = loadMessagesFile(msgPath, msgLabel)
      } catch (err) {
        if (err instanceof MessagesError) {
          this.error({
            message: `[site-lock] ${err.message}`,
            id: msgPath,
            loc: err.line ? { file: msgPath, line: err.line, column: err.column - 1 } : undefined,
          })
        }
        throw err
      }
      if (!msgResult.exists) {
        this.error(
          `[site-lock] ${msgLabel} 파일이 없어요. 잠금 빌드는 실제 메시지가 필요하므로 빈 사이트로 덮어쓰지 않고 중단해요.`,
        )
      }
      if (msgResult.messages.length === 0) {
        this.error(
          `[site-lock] ${msgLabel} 에 메시지가 비어 있어요. 잠금 빌드는 실제 메시지가 필요하므로 중단해요.`,
        )
      }
      for (const w of msgResult.warnings) {
        if (!w.includes('더미 메시지')) console.warn(`[site-lock] ⚠️ ${w}`)
      }

      // 2) 사진 처리(WebP 변환·메타 제거) 후 파일별로 새 IV로 암호화해 불투명 .bin 으로 방출
      const photosLabel = options.photosDir || 'content/photos'
      const photosDir = path.resolve(rootDir, photosLabel)
      const legacyDir = path.resolve(rootDir, 'photos')
      const cacheDir = path.resolve(rootDir, 'node_modules/.cache/photos-pipeline')

      const processedList = await collectAndProcessPhotos({
        photosDir,
        legacyDir,
        cacheDir,
        label: photosLabel,
      })
      if (processedList.length === 0) {
        this.error(
          `[site-lock] ${photosLabel}/ 에 처리할 사진이 없어요. 잠금 빌드는 실제 사진이 필요하므로 중단해요.`,
        )
      }

      devAssets.clear()
      const usedNames = new Set()
      const allocAssetName = () => {
        let name
        do {
          name = `assets/c-${randomHex(8)}.bin`
        } while (usedNames.has(name))
        usedNames.add(name)
        return name
      }

      const encryptedPhotos = []
      for (let i = 0; i < processedList.length; i++) {
        const { meta, srcPath, thumbPath } = processedList[i]
        const srcAssetName = allocAssetName()
        const thumbAssetName = allocAssetName()

        const srcPlain = new Uint8Array(fs.readFileSync(srcPath))
        const thumbPlain = new Uint8Array(fs.readFileSync(thumbPath))

        const [srcEnc, thumbEnc] = await Promise.all([
          encryptBytes(aesKey, srcPlain, `RP1-asset:${srcAssetName}`),
          encryptBytes(aesKey, thumbPlain, `RP1-asset:${thumbAssetName}`),
        ])

        if (isBuild) {
          this.emitFile({ type: 'asset', fileName: srcAssetName, source: Buffer.from(srcEnc) })
          this.emitFile({ type: 'asset', fileName: thumbAssetName, source: Buffer.from(thumbEnc) })
        } else {
          devAssets.set(srcAssetName, Buffer.from(srcEnc))
          devAssets.set(thumbAssetName, Buffer.from(thumbEnc))
        }

        encryptedPhotos.push({
          id: i,
          src: srcAssetName,
          thumb: thumbAssetName,
          width: meta.width,
          height: meta.height,
          color: meta.color,
        })
      }

      const manifest = {
        v: 1,
        messages: msgResult.messages.map((m, i) => ({ id: i, from: m.from, text: m.text })),
        photos: encryptedPhotos,
      }
      const encryptedManifest = await encryptManifest(aesKey, manifest)

      if (isBuild) {
        console.log(
          `[site-lock] 잠금 빌드: 메시지 ${manifest.messages.length}개, 사진 ${encryptedPhotos.length}장(암호화 에셋 ${encryptedPhotos.length * 2}개)을 암호화해 넣었어요.`,
        )
      }

      return [
        'export const LOCKED = true;',
        `export const LOCK_WRAP = ${JSON.stringify(lockWrap)};`,
        `export const ENCRYPTED_MANIFEST = ${JSON.stringify(encryptedManifest)};`,
        '',
      ].join('\n')
    },

    transformIndexHtml(html) {
      if (!isLockEnabled()) return html
      let out = html
      out = replaceMetaContent(out, 'name', 'description', LOCKED_DESC)
      out = replaceMetaContent(out, 'property', 'og:description', LOCKED_DESC)
      out = replaceMetaContent(out, 'name', 'twitter:description', LOCKED_DESC)
      if (!/<meta\s+[^>]*name="robots"/i.test(out)) {
        out = out.replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>')
      }
      return out
    },

    configureServer(server) {
      if (!isLockEnabled()) return
      server.middlewares.use((req, res, next) => {
        if (!req.url) return next()
        const match = req.url.match(/\/(assets\/c-[a-f0-9]+\.bin)(?:\?.*)?$/)
        if (!match) return next()
        const buf = devAssets.get(match[1])
        if (!buf) return next()
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/octet-stream')
        res.setHeader('Content-Length', buf.length)
        res.setHeader('Cache-Control', 'no-cache')
        res.end(buf)
      })
    },
  }
}
