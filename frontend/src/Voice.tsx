import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { api, message } from './api'
import type { DraftLine, MenuItem } from './api'
import { Button } from './components/ui/button'

// Downmix and resample in the browser. Voice clips stay in memory for this draft.
async function toWav(clip: Blob): Promise<Blob> {
  const context = new OfflineAudioContext(1, 1, 16000)
  const buffer = await context.decodeAudioData(await clip.arrayBuffer())
  const length = Math.min(buffer.length, 16000 * 30)
  const wav = new ArrayBuffer(44 + length * 2)
  const view = new DataView(wav)
  const tag = (offset: number, value: string) => [...value].forEach((char,i)=>view.setUint8(offset+i,char.charCodeAt(0)))
  tag(0,'RIFF'); view.setUint32(4,wav.byteLength-8,true); tag(8,'WAVE'); tag(12,'fmt ')
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true)
  view.setUint32(24,16000,true); view.setUint32(28,32000,true); view.setUint16(32,2,true)
  view.setUint16(34,16,true); tag(36,'data'); view.setUint32(40,length*2,true)
  const channels = Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
  for (let i=0;i<length;i++){
    const sample=channels.reduce((sum,c)=>sum+c[i],0)/channels.length
    view.setInt16(44+2*i, Math.max(-1,Math.min(1,sample))*32767,true)
  }
  return new Blob([wav],{type:'audio/wav'})
}

type Proposal = {items: {menuItemId: string; quantity: number; modifications: string[]}[]; unmatched: string[]}
export function Voice({enabled,menu,onWorking,onProposal}: {enabled:boolean;menu:MenuItem[];onWorking:(working:boolean)=>void;onProposal:(lines:DraftLine[],missing:string[])=>void}) {
  const [text,setText] = useState('')
  const [extracted,setExtracted] = useState(false)
  const [clip,setClip] = useState<Blob | null>(null)
  const [recording,setRecording] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  useEffect(()=>{onWorking(busy || recording)},[busy,recording,onWorking])
  const mounted = useRef(true)
  const recorder = useRef<MediaRecorder | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(()=>{mounted.current=true;return ()=>{
    mounted.current=false
    clearTimeout(timer.current)
    const r=recorder.current
    if (r?.state==='recording') r.stop()
    r?.stream.getTracks().forEach(track=>track.stop())
  }},[])
  async function capture() {
    setError('');setBusy(true);setClip(null)
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({audio:true})
      if (!mounted.current) { stream.getTracks().forEach(t=>t.stop());return }
      const r = new MediaRecorder(stream)
      recorder.current=r
      const chunks: Blob[]=[]
      r.ondataavailable=e=>{if(e.data.size) chunks.push(e.data)}
      r.onstop=()=>{
        r.stream.getTracks().forEach(t=>t.stop());clearTimeout(timer.current)
        if(mounted.current){setRecording(false);setClip(new Blob(chunks,{type:r.mimeType}))}
      }
      r.onerror=()=>{ r.stream.getTracks().forEach(t=>t.stop()); if(mounted.current)setError('Microphone recording failed.') }
      r.start();setRecording(true)
      timer.current=setTimeout(()=>{if(r.state==='recording')r.stop()},30_000)
    } catch { stream?.getTracks().forEach(t=>t.stop());setError('Microphone unavailable. Use Wispr Flow or type your order.') }
    finally { if(mounted.current)setBusy(false) }
  }
  async function transcribe() {
    if(!clip)return
    setBusy(true);setError('')
    try {
      const result = await api<{transcript:string}>('/transcribe',await toWav(clip))
      if(mounted.current){setText(prev=>(prev+' '+result.transcript).trim());setClip(null)}
    } catch(err){if(mounted.current)setError(message(err))}
    finally {if(mounted.current)setBusy(false)}
  }
  async function interpret() {
    setBusy(true);setError('')
    try {
      const data=await api<Proposal>('/interpret',{transcript:text})
      const missing=[...data.unmatched]
      const lines:DraftLine[]=[]
      for (const item of data.items){
        const match=menu.find(m=>m.id===item.menuItemId)
        if (!match || !Number.isInteger(item.quantity) || item.quantity<1 || item.quantity>99 || item.modifications.length>1 || item.modifications.some(m=>!match.modifiers.includes(m))) {
          missing.push(match?.name || item.menuItemId)
        } else lines.push({menuItemId:item.menuItemId,quantity:item.quantity,modifier:item.modifications[0] || ''})
      }
      if(mounted.current){onProposal(lines,missing);setExtracted(true)}
    }catch(err){if(mounted.current)setError(message(err))}
    finally {if(mounted.current)setBusy(false)}
  }
  return <section className="voice"><h3><Mic size={17}/> Voice entry</h3><label>Order transcript<textarea dir="auto" readOnly={extracted || busy} maxLength={3000} rows={3} value={text} placeholder="Dictate or type in your preferred language…" onChange={e=>setText(e.target.value)}/></label>
    <p>Focus the transcript, then use your Wispr Flow shortcut on this device.</p>
    {enabled ? <><div className="wrap">{extracted ? <Button type="button" variant="outline" onClick={()=>{setText('');setExtracted(false)}}>New dictation</Button> : <Button type="button" disabled={busy || recording || !text.trim()} onClick={()=>void interpret()}>Extract items for review</Button>}
      {recording ? <Button variant="danger" onClick={()=>recorder.current?.stop()}><Square size={14}/>Stop recording</Button> :
        <Button variant="outline" disabled={extracted || busy || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==='undefined'} onClick={()=>void capture()}><Mic size={14}/>Record clip</Button>}
      {clip && <><Button variant="outline" disabled={extracted || busy} onClick={()=>void transcribe()}>Send clip to Gemini</Button><Button variant="ghost" disabled={busy} onClick={()=>setClip(null)}>Discard clip</Button></>}</div>
      <small>Gemini receives text when you extract items and audio when you send a clip. Recording stops after 30 seconds.</small></> :
      <small>AI is offline. Use the transcript to select matching menu items below.</small>}
    {busy && <p role="status">Working…</p>}{error && <p className="error" role="alert">{error}</p>}
  </section>
}
