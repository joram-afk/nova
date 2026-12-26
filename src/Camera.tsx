import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// Webcam window for computers. Phones use their own camera app instead (see Dock).
export default function Camera({ onPhoto, onClose }: { onPhoto: (f: File) => void; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let stream: MediaStream | undefined
    let closed = false
    const stop = () => stream?.getTracks().forEach(t => t.stop())
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } } })
        if (closed) return stop()
        if (videoRef.current) videoRef.current.srcObject = stream
      } catch {
        setError('Could not open the camera. Allow camera access and check that no other app is using it.')
      }
    }
    void start()
    return () => { closed = true; stop() }
  }, [])

  function take() {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    c.toBlob(b => {
      if (!b) { setError('Could not take the photo. Please try again.'); return }
      onPhoto(new File([b], `Photo ${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.jpg`, { type: 'image/jpeg' }))
      onClose()
    }, 'image/jpeg', 0.92)
  }

  return createPortal(
    <div className="camera-back" role="dialog" aria-modal="true" aria-label="Take a photo" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      {error ? <p role="alert">{error}</p> : <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setReady(true)} />}
      <div className="camera-actions">
        <button className="mini" onClick={onClose} autoFocus>Cancel</button>
        {!error && <button className="mini" onClick={take} disabled={!ready}>Take photo</button>}
      </div>
    </div>,
    document.body
  )
}
