import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { api, message } from './api'
import type { DraftLine, MenuItem } from './api'
import { Button } from './components/ui/button'

async function toWav(recording: Blob): Promise<Blob> {
  const audioContext = new AudioContext()
  let decoded: AudioBuffer
  try { decoded = await audioContext.decodeAudioData(await recording.arrayBuffer()) }
  finally { await audioContext.close() }
  const duration = Math.min(decoded.duration, 30)
  const length = Math.floor(duration * 16000)
  const context = new OfflineAudioContext(1, length, 16000)
  const source = context.createBufferSource()
  source.buffer = decoded
  source.connect(context.destination)
  source.start(0, 0, duration)
  const audio = await context.startRendering()
  const samples = audio.getChannelData(0)
  const bytes = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(bytes)
  const write = (offset: number, text: string) => [...text].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)))
  write(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); write(8, 'WAVE')
  write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
  view.setUint16(22, 1, true); view.setUint32(24, 16000, true); view.setUint32(28, 32000, true)
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 32767, true))
  return new Blob([bytes], { type: 'audio/wav' })
}

type Proposal = { items: { menuItemId: string; quantity: number; modifications: string[] }[]; unmatched: string[] }

export function Voice({ enabled, menu, onWorking, onProposal }: {
  enabled: boolean
  menu: MenuItem[]
  onWorking: (working: boolean) => void
  onProposal: (lines: DraftLine[], missing: string[]) => void
}) {
  const [text, setText] = useState('')
  const [extracted, setExtracted] = useState(false)
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => { onWorking(busy || recording) }, [busy, recording, onWorking])
  useEffect(() => () => {
    if (stopTimer.current) clearTimeout(stopTimer.current)
    const active = recorder.current
    if (active?.state === 'recording') active.stop()
    active?.stream.getTracks().forEach(track => track.stop())
  }, [])

  async function toggleRecording() {
    setError('')
    if (recorder.current?.state === 'recording') {
      recorder.current.stop()
      setRecording(false)
      setBusy(true)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const active = new MediaRecorder(stream)
      recorder.current = active
      chunks.current = []
      active.ondataavailable = event => { if (event.data.size) chunks.current.push(event.data) }
      active.onerror = () => {
        stream.getTracks().forEach(track => track.stop())
        setRecording(false); setBusy(false); setError('Microphone recording failed.')
      }
      active.onstop = async () => {
        if (stopTimer.current) clearTimeout(stopTimer.current)
        stopTimer.current = null
        stream.getTracks().forEach(track => track.stop())
        try {
          const wav = await toWav(new Blob(chunks.current, { type: active.mimeType }))
          const result = await api<{ transcript: string }>('/transcribe', wav)
          setText(previous => (previous + ' ' + result.transcript).trim())
          setExtracted(false)
        } catch (cause) { setError(message(cause)) }
        finally { setBusy(false) }
      }
      active.start()
      setRecording(true)
      stopTimer.current = setTimeout(() => {
        if (active.state === 'recording') {
          active.stop()
          setRecording(false)
          setBusy(true)
        }
      }, 30_000)
    } catch { setError('Microphone unavailable. Allow microphone access or type the order.') }
  }

  async function interpret() {
    setBusy(true); setError('')
    try {
      const data = await api<Proposal>('/interpret', { transcript: text })
      const missing = [...data.unmatched]
      const lines: DraftLine[] = []
      for (const item of data.items) {
        const match = menu.find(candidate => candidate.id === item.menuItemId)
        if (!match || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99 ||
          item.modifications.length > 1 || item.modifications.some(value => !match.modifiers.includes(value))) {
          missing.push(match?.name || item.menuItemId)
        } else lines.push({ menuItemId: item.menuItemId, quantity: item.quantity, modifier: item.modifications[0] || '' })
      }
      onProposal(lines, missing)
      setExtracted(true)
    } catch (cause) { setError(message(cause)) }
    finally { setBusy(false) }
  }

  return <section className="voice">
    <h3><Mic size={17} /> Voice entry</h3>
    <label>Order transcript<textarea dir="auto" readOnly={extracted || busy || recording} maxLength={3000} rows={3}
      value={text} placeholder="Speak or type the guest’s order…" onChange={event => setText(event.target.value)} /></label>
    <div className="wrap">
      <Button type="button" variant={recording ? 'danger' : 'outline'} disabled={!enabled || busy}
        aria-label={recording ? 'Stop recording' : 'Start recording'} onClick={() => void toggleRecording()}>
        {recording ? <><Square size={14} /> Stop recording</> : <><Mic size={14} /> Record order</>}
      </Button>
      {enabled && (extracted
        ? <Button type="button" variant="outline" onClick={() => { setText(''); setExtracted(false) }}>New order</Button>
        : <Button type="button" disabled={busy || recording || !text.trim()} onClick={() => void interpret()}>Match menu for review</Button>)}
    </div>
    <p>{enabled ? 'Recording is sent to Wispr Flow for transcription. Review the transcript and menu matches before confirming.' :
      'Use your host device’s Wispr Flow shortcut to dictate into this field, or type the order.'}</p>
    {busy && <p role="status">Transcribing…</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>
}
