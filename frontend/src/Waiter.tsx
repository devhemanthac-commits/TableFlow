import { useRef, useState } from 'react'
import { Armchair, Check, ClipboardList, Minus, Plus, Search, Trash2 } from 'lucide-react'
import { api, ApiError, message, money } from './api'
import type { DraftLine, Me, State, Table } from './api'
import { Button } from './components/ui/button'
import { Voice } from './Voice'

export function Waiter({state,me,refresh}:{state:State;me:Me;refresh:()=>void}){
  const [selected,setSelected]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const opening=useRef<{id:string; key:string}|null>(null)
  const table=state.tables.find(t=>t.id===selected)
  async function open(table:Table) {
    if(busy)return
    setBusy(true);setError('')
    if(opening.current?.id!==table.id)opening.current={id:table.id,key:crypto.randomUUID()}
    try { await api('/tables/'+encodeURIComponent(table.id)+'/open',{requestId:opening.current.key});refresh();opening.current=null }
    catch(err){setError(message(err))}
    finally{setBusy(false)}
  }
  const active=state.tables.filter(t=>t.sessionId).length
  return <><div className="heading-row"><h2>Dining room</h2><span>{active} occupied · {state.tables.length-active} available</span></div>
    <div className="table-grid">{state.tables.map(t=><button key={t.id} disabled={busy} aria-pressed={selected===t.id} className={'table-card '+(selected===t.id?'selected':'')} onClick={()=>{setSelected(t.id);setError('')}}>
      <div className="table-graphic"><Armchair size={24}/>{selected===t.id&&<Check size={16}/>}</div><b>{t.name}</b><small>{t.seats} seats</small><span className={'pill '+(t.sessionId?'occupied':'')}>{t.sessionId?'Occupied':'Available'}</span>
    </button>)}</div>
    {error && <p className="error" role="alert">{error}</p>}
    {!table ? <div className="panel blank"><ClipboardList/><h2>Select a table</h2><p>Choose a table to open service or take an additional order.</p></div> :
      !table.sessionId ? <div className="panel heading-row"><div><h2>{table.name}</h2><p>Ready for a new party.</p></div><Button disabled={busy} onClick={()=>void open(table)}>Open table</Button></div> :
      <OrderEntry key={table.id+'#'+table.sessionId} table={table} state={state} me={me} refresh={refresh}/>}
  </>
}

type Submission={requestId:string;sessionId:string;confirmed:true;items:DraftLine[]}
function getPending(key:string):Submission|null {
  try {return JSON.parse(sessionStorage.getItem(key)||'null') as Submission|null} catch {return null}
}
function OrderEntry({table,state,me,refresh}:{table:Table;state:State;me:Me;refresh:()=>void}){
  const key=['tableflow',me.user.id,me.user.restaurantId,table.id,table.sessionId].join('/')
  const [pending,setPending]=useState<Submission|null>(()=>getPending(key))
  const [lines,setLines]=useState<DraftLine[]>(()=>pending?.items || [])
  const [search,setSearch]=useState('')
  const [category,setCategory]=useState('')
  const [missing,setMissing]=useState<string[]>([])
  const [review,setReview]=useState(!!pending)
  const [voiceWorking,setVoiceWorking]=useState(false)
  const [voiceVersion,setVoiceVersion]=useState(0)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [error,setError]=useState('')
  const lock=useRef(false)
  function add(id:string){
    setNotice('');setError('')
    setLines(existing=>{
      const index=existing.findIndex(l=>l.menuItemId===id&&!l.modifier)
      if(index<0)return [...existing,{menuItemId:id,quantity:1,modifier:''}]
      return existing.map((l,i)=>i===index?{...l,quantity:Math.min(99,l.quantity+1)}:l)
    })
  }
  function change(index:number,patch:Partial<DraftLine>){
    setLines(prev=>prev.map((line,i)=>i===index?{...line,...patch}:line).filter(l=>l.quantity>0))
  }
  async function confirm() {
    if(lock.current || !table.sessionId || !lines.length || missing.length || !review)return
    lock.current=true;setBusy(true);setNotice('');setError('')
    const submission:Submission=pending||{requestId:crypto.randomUUID(),sessionId:table.sessionId,confirmed:true,items:lines}
    try {
      // Keep the same key and payload across a dropped acknowledgement or a reload.
      sessionStorage.setItem(key,JSON.stringify(submission));setPending(submission)
      const result = await api<{orderId:string}>('/tables/'+encodeURIComponent(table.id)+'/orders',submission)
      if(result.orderId!==submission.requestId)throw Error('The server acknowledgement did not identify this order.')
      setVoiceVersion(version=>version+1)
      sessionStorage.removeItem(key);setPending(null);setLines([]);setReview(false);setNotice('Order confirmed and sent to the kitchen.');refresh()
    } catch(err) {
      if(err instanceof ApiError && err.status>=400 && err.status<500){
        sessionStorage.removeItem(key);setPending(null);setReview(false);setError(message(err))
      } else setError('Order acknowledgement unavailable. Retry confirmation to check this ticket. '+message(err))
    } finally {lock.current=false;setBusy(false)}
  }
  const menu=state.menu.filter(m=>(!category||m.category===category)&&m.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  const tickets=state.orders.filter(o=>o.sessionId===table.sessionId)
  const estimate=lines.reduce((sum,l)=>sum+l.quantity*(state.menu.find(m=>m.id===l.menuItemId)?.pricePaise||0),0)
  return <section className="session"><div className="heading-row"><div><p className="overline">Taking orders</p><h2>{table.name}</h2></div><span>{tickets.length} confirmed tickets</span></div>
    {notice&&<p role="status" className="success">{notice}</p>}{error&&<p role="alert" className="error">{error}</p>}
    <div className="order-layout"><section className="panel"><fieldset disabled={review || busy} className="entry-controls">
      <Voice key={voiceVersion} enabled={me.aiEnabled} menu={state.menu} onWorking={setVoiceWorking} onProposal={(items,unmatched)=>{setLines(prev=>[...prev,...items]);setMissing(prev=>[...prev,...unmatched]);setNotice('Extracted items added to the draft. Check quantities and compare with the transcript.')}}/>
      <div className="menu-head"><h3>Menu</h3><label className="search"><Search size={16}/><input type="search" aria-label="Search menu" placeholder="Search menu" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
      <div className="categories">{['',...new Set(state.menu.map(m=>m.category))].map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c||'All'}</button>)}</div>
      <div className="menu-list">{menu.map(m=><div key={m.id}><div><b>{m.name}</b><small>{m.category}</small></div><span>{money(m.pricePaise)}</span><Button variant="outline" size="icon" aria-label={'Add '+m.name} onClick={()=>add(m.id)}><Plus size={16}/></Button></div>)}
      {!menu.length&&<p>No matching items.</p>}</div>
    </fieldset></section>
    <section className="panel draft"><div className="heading-row"><h3>{review?'Review order':'Order draft'}</h3><ClipboardList size={18}/></div>
      {!lines.length&&<p>Add menu items or extract a dictated order.</p>}
      {lines.map((l,index)=>{const item=state.menu.find(m=>m.id===l.menuItemId)
        return <div className="draft-line" key={index}><div className="heading-row"><b>{item?.name || l.menuItemId}</b><span>{money((item?.pricePaise||0)*l.quantity)}</span></div>
          {review?<p>{l.quantity} × {money(item?.pricePaise||0)} {l.modifier&&'· '+l.modifier}</p>:<><div className="quantity"><button aria-label={'Decrease '+item?.name} onClick={()=>change(index,{quantity:l.quantity-1})}><Minus size={14}/></button><span>{l.quantity}</span><button disabled={l.quantity>=99} aria-label={'Increase '+item?.name} onClick={()=>change(index,{quantity:l.quantity+1})}><Plus size={14}/></button><button className="remove" aria-label={'Remove '+item?.name} onClick={()=>change(index,{quantity:0})}><Trash2 size={15}/></button></div>
          {!!item?.modifiers.length&&<label>Modification<select value={l.modifier || ''} onChange={e=>change(index,{modifier:e.target.value})}><option value="">Standard</option>{item.modifiers.map(m=><option key={m}>{m}</option>)}</select></label>}</>}
        </div>
      })}
      {missing.length>0&&<div className="warning"><b>Items to check</b><ul>{missing.map((m,i)=><li key={i}>{m}</li>)}</ul><p>Correct the draft or clarify with the guest.</p><Button variant="outline" onClick={()=>setMissing([])}>Mark items checked</Button></div>}
      <div className="total"><b>Draft total</b><strong>{money(estimate)}</strong></div>
      {review?<><p>Confirm the items, quantities and modifications for {table.name}.</p><Button disabled={busy} onClick={()=>void confirm()}>{busy?'Confirming…':pending?'Retry confirmation':'Confirm and send to kitchen'}</Button><Button variant="ghost" disabled={busy||!!pending} onClick={()=>setReview(false)}>Edit draft</Button></>:<Button disabled={voiceWorking || !lines.length || !!missing.length} onClick={()=>{setReview(true);setNotice('')}}>Review order</Button>}
    </section></div>
    {!!tickets.length&&<section className="panel"><h3>Table tickets</h3>{tickets.map(o=><div className="ticket-summary" key={o.id}><b>{o.items.map(l=>l.quantity+' × '+l.name).join(', ')}</b><span className={'pill '+o.status}>{o.status}</span></div>)}</section>}
  </section>
}
