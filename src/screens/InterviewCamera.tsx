"use client"

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { saveRecordedSession } from '@/lib/recordedSessions'

export type InterviewCameraHandle = { stopAndSave: () => Promise<void> }
type Props = { sessionId: string; topicName: string; enabled: boolean }

const formatDuration = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`

const InterviewCamera = forwardRef<InterviewCameraHandle, Props>(function InterviewCamera({ sessionId, topicName, enabled }, ref) {
  const preview = useRef<HTMLVideoElement | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const recordingStartedAt = useRef(0)
  const finishPromise = useRef<Promise<void> | null>(null)
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null)
  const [recording, setRecording] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (preview.current && cameraStream) preview.current.srcObject = cameraStream
  }, [cameraStream])

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - recordingStartedAt.current) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  const stopAndSave = useCallback(async () => {
    if (finishPromise.current) return finishPromise.current
    const instance = recorder.current
    if (!instance || instance.state === 'inactive') {
      stream.current?.getTracks().forEach((track) => track.stop())
      stream.current = null
      setCameraStream(null)
      setRecording(false)
      return
    }
    finishPromise.current = new Promise<void>((resolve) => {
      instance.addEventListener('stop', () => {
        void (async () => {
          try {
            const mimeType = instance.mimeType || 'video/webm'
            const video = new Blob(chunks.current, { type: mimeType })
            if (video.size) {
              await saveRecordedSession({
                id: crypto.randomUUID(), sessionId, topicName,
                startedAt: new Date(recordingStartedAt.current).toISOString(),
                endedAt: new Date().toISOString(),
                durationSeconds: Math.floor((Date.now() - recordingStartedAt.current) / 1000),
                mimeType, video,
              })
              setNotice('Video saved on this device.')
            }
          } catch (saveError) {
            setError(saveError instanceof Error ? `Video could not be saved: ${saveError.message}` : 'Video could not be saved. Check available browser storage.')
          } finally {
            stream.current?.getTracks().forEach((track) => track.stop())
            stream.current = null
            setCameraStream(null)
            setRecording(false)
            recorder.current = null
            chunks.current = []
            finishPromise.current = null
            resolve()
          }
        })()
      }, { once: true })
      try { instance.stop() } catch (stopError) {
        setError(stopError instanceof Error ? stopError.message : 'Could not stop the recording cleanly.')
        stream.current?.getTracks().forEach((track) => track.stop())
        stream.current = null; setCameraStream(null); setRecording(false); recorder.current = null
        finishPromise.current = null
        resolve()
      }
    })
    return finishPromise.current
  }, [sessionId, topicName])

  useImperativeHandle(ref, () => ({ stopAndSave }), [stopAndSave])

  useEffect(() => () => { void stopAndSave() }, [stopAndSave])

  const startRecording = async () => {
    setError(''); setNotice('')
    try {
      if (!enabled) throw new Error('Camera recording is available after the interview begins.')
      if (!navigator.mediaDevices?.getUserMedia || !('MediaRecorder' in window)) throw new Error('This browser does not support camera recording. Try a recent version of Chrome or Edge.')
      const camera = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 20, max: 24 } }, audio: false })
      stream.current = camera
      setCameraStream(camera)
      const options = ['video/webm;codecs=vp8', 'video/webm'].find((mimeType) => MediaRecorder.isTypeSupported(mimeType))
      const instance = options ? new MediaRecorder(camera, { mimeType: options, videoBitsPerSecond: 700_000 }) : new MediaRecorder(camera)
      chunks.current = []
      instance.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data) }
      instance.onerror = () => setError('The browser stopped recording because of a camera error.')
      recorder.current = instance
      recordingStartedAt.current = Date.now()
      instance.start(1000)
      setElapsed(0); setRecording(true)
    } catch (cameraError) {
      stream.current?.getTracks().forEach((track) => track.stop())
      stream.current = null; setCameraStream(null)
      setError(cameraError instanceof Error ? cameraError.message : 'Camera permission was denied or the camera is unavailable.')
    }
  }

  return <section className="overflow-hidden rounded-2xl bg-white" style={{ border: '1px solid rgba(17,53,139,0.1)' }}>
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"><div><h2 className="font-bold" style={{ color: '#11358B' }}>Interview video</h2><p className="mt-1 text-xs" style={{ color: 'rgba(17,53,139,0.55)' }}>Optional · video only · saved on this device</p></div>{recording && <span className="flex items-center gap-2 text-xs font-bold" style={{ color: '#b42318' }}><i className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" /> Recording {formatDuration(elapsed)}</span>}</div>
    <div className="relative flex aspect-video items-center justify-center overflow-hidden" style={{ background: '#dfe5f0' }}>
      <video ref={preview} autoPlay muted playsInline className={`h-full w-full object-cover ${cameraStream ? '' : 'hidden'}`} />
      {!cameraStream && <div className="px-5 text-center"><div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-white text-sm font-bold" style={{ color: '#6192FC' }}>Video</div><p className="text-sm font-semibold" style={{ color: '#11358B' }}>Camera is off</p><p className="mt-1 text-xs" style={{ color: 'rgba(17,53,139,0.55)' }}>Your browser will ask for camera permission when you start recording.</p></div>}
    </div>
    <div className="p-4">
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => recording ? void stopAndSave() : void startRecording()} disabled={!enabled} className="rounded-xl px-4 py-2 text-sm font-bold disabled:opacity-50" style={{ background: recording ? '#fee4e2' : '#C7EF66', color: recording ? '#b42318' : '#11358B' }}>{recording ? 'Stop and save video' : 'Start camera recording'}</button>{!recording && cameraStream && <button type="button" onClick={() => void stopAndSave()} className="rounded-xl border px-4 py-2 text-sm font-bold" style={{ borderColor: 'rgba(17,53,139,0.16)', color: '#11358B' }}>Turn camera off</button>}</div>
      <p className="mt-3 text-xs" style={{ color: 'rgba(17,53,139,0.55)' }}>Videos stay on this device unless you choose to report one to an admin.</p>
      {notice && <p className="mt-2 text-xs" style={{ color: '#2f7d32' }}>{notice}</p>}
      {error && <p role="alert" className="mt-2 text-xs" style={{ color: '#b42318' }}>{error}</p>}
    </div>
  </section>
})

export default InterviewCamera
