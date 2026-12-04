import { useEffect, useRef, useState } from 'react'
import { ENCRYPTED_MANIFEST, LOCK_WRAP } from 'virtual:site-lock'
import { setUnlockedMessages } from '../data/messages'
import { setUnlockedPhotos } from '../data/photos'
import { RECIPIENT } from '../recipient'
import { decryptManifest, importContentKey, normalizePassword, unwrapKey } from './crypto'
import { decryptAllPhotos } from './storage'
import './LockGate.css'

const WRONG_PASSWORD_MSG = '비밀번호가 맞지 않아요'

const nextTick = () => new Promise((r) => setTimeout(r, 20))

async function tryUnlock(password) {
  let rawK = null
  try {
    rawK = await unwrapKey(LOCK_WRAP, password)
    const aesKey = await importContentKey(rawK)
    const manifest = await decryptManifest(aesKey, ENCRYPTED_MANIFEST)
    return { aesKey, manifest }
  } catch {
    return null
  } finally {
    if (rawK) rawK.fill(0)
  }
}

export default function LockGate({ children }) {
  const [unlocked, setUnlocked] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [statusText, setStatusText] = useState('')
  const [error, setError] = useState('')
  const blobUrlsRef = useRef([])

  useEffect(() => {
    const cleanup = () => {
      for (const u of blobUrlsRef.current) URL.revokeObjectURL(u)
      blobUrlsRef.current = []
    }
    const onPageHide = (e) => {
      // bfcache 복원 시 blob URL을 유지한다
      if (e.persisted) return
      cleanup()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      cleanup()
    }
  }, [])

  const handleUnlock = async (e) => {
    e.preventDefault()
    if (busy) return
    const attemptPw = normalizePassword(password)
    if (!attemptPw) {
      setError(WRONG_PASSWORD_MSG)
      return
    }

    setBusy(true)
    setError('')
    setStatusText('확인하고 있어요…')
    await nextTick()

    try {
      const opened = await tryUnlock(attemptPw)
      if (!opened) {
        setError(WRONG_PASSWORD_MSG)
        return
      }

      const { aesKey, manifest } = opened
      const manifestMessages = Array.isArray(manifest?.messages) ? manifest.messages : []
      const manifestPhotos = Array.isArray(manifest?.photos) ? manifest.photos : []
      setStatusText(manifestPhotos.length > 0 ? `사진을 여는 중… (0/${manifestPhotos.length})` : '편지를 여는 중…')

      const { photos: decryptedPhotos, urls } = await decryptAllPhotos(aesKey, manifestPhotos, (done, total) =>
        setStatusText(`사진을 여는 중… (${done}/${total})`),
      )
      for (const u of blobUrlsRef.current) URL.revokeObjectURL(u)
      blobUrlsRef.current = urls

      setUnlockedMessages(manifestMessages)
      setUnlockedPhotos(decryptedPhotos)
      setPassword('')
      setUnlocked(true)
    } catch {
      setError('편지를 여는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.')
    } finally {
      setBusy(false)
      setStatusText('')
    }
  }

  if (unlocked) return children

  return (
    <div className="Lock">
      <div className="Lock-stars" aria-hidden="true" />
      <main className="Lock-card">
        <div className="Lock-moon" aria-hidden="true">
          🌙
        </div>
        <h1 className="Lock-title">{RECIPIENT.lockTitle}</h1>
        <p className="Lock-desc">비밀번호를 아는 사람만 볼 수 있어요.</p>
        <form className="Lock-form" onSubmit={handleUnlock} noValidate>
          <label className="Lock-label" htmlFor="lock-pw">
            비밀번호
          </label>
          <input
            id="lock-pw"
            className="Lock-input"
            type="password"
            autoComplete="current-password"
            placeholder="비밀번호를 입력해 주세요"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              if (error) setError('')
            }}
            disabled={busy}
            autoFocus
          />
          {error && (
            <p className="Lock-error" role="alert">
              {error}
            </p>
          )}
          <button className="Lock-btn" type="submit" disabled={busy}>
            {busy ? (
              <span className="Lock-loading">
                <span className="Lock-spinner" aria-hidden="true" />
                <span>{statusText || '확인하고 있어요…'}</span>
              </span>
            ) : (
              '열기'
            )}
          </button>
        </form>
      </main>
    </div>
  )
}
