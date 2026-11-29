import { useState } from 'react'
import { ChefHat, ClipboardList, Clock, Printer, ReceiptText, UsersRound } from 'lucide-react'
import { api, ApiError, dateTime, lineTotal, message, money } from './api'
import type { Line, Order, Receipt, State, Table } from './api'
import { Button } from './components/ui/button'

function Lines({lines,prices=false}:{lines:Line[];prices?:boolean}){
  return <ul className="ticket-lines">{lines.map((l,i)=><li key={i}><b className="count">{l.quantity}×</b><div>{l.name}{l.modifier && <small>{l.modifier}</small>}{prices&&<small>{money(l.unitPricePaise)} each</small>}</div>{prices&&<b>{money(l.quantity*l.unitPricePaise)}</b>}</li>)}</ul>
}
function Ticket({order,table,refresh,manager=false}:{order:Order;table?:Table;refresh:()=>void;manager?:boolean}){
  const [busy,setBusy]=useState(false)
  const [reason,setReason]=useState('')
  const [cancel,setCancel]=useState(false)
  const [error,setError]=useState('')
  async function update(){
    setBusy(true);setError('')
    const path='/orders/'+encodeURIComponent(order.id)
    try {
      if(manager)await api(path+'/cancel',{reason})
      else await api(path+'/status',{status:order.status==='queued'?'preparing':'ready'})
      setCancel(false);setReason('');refresh()
    } catch(err){setError(message(err))} finally {setBusy(false)}
  }
  return <article className="panel ticket"><div className="heading-row"><h3>{table?.name}</h3><span className={'pill '+order.status}>{order.status}</span></div><small className="ticket-time"><Clock size={14}/>{dateTime(order.createdAt)} · {order.id.slice(0,8)}</small><Lines lines={order.items}/>
    {manager ? order.status!=='cancelled' && (cancel ? <form onSubmit={e=>{e.preventDefault();void update()}}><label>Reason for cancellation<input required maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label><div className="wrap"><Button variant="danger" disabled={busy||!reason.trim()}>Confirm cancellation</Button><Button type="button" variant="ghost" disabled={busy} onClick={()=>setCancel(false)}>Keep ticket</Button></div></form> : <Button size="sm" variant="danger" onClick={()=>setCancel(true)}>Cancel ticket</Button>) :
      (order.status==='queued'||order.status==='preparing') && <Button disabled={busy} onClick={()=>void update()}>{order.status==='queued'?'Start preparing':'Mark ready'}</Button>}
    {error&&<p role="alert" className="error">{error}</p>}
  </article>
}
export function Kitchen({state,refresh}:{state:State;refresh:()=>void}){
  const active=state.orders.filter(o=>o.status!=='cancelled')
  return <div className="board">{(['queued','preparing','ready'] as const).map(status=>{
    const tickets=active.filter(o=>o.status===status)
    return <section key={status} className={'lane '+status}><div className="heading-row"><h2>{status==='queued'?'In queue':status==='preparing'?'Preparing':'Ready'}</h2><span className="lane-count">{tickets.length}</span></div>
      {tickets.map(o=><Ticket key={o.id} order={o} table={state.tables.find(t=>t.id===o.tableId)} refresh={refresh}/>)}
      {!tickets.length&&<div className="empty-lane"><ChefHat size={20}/><p>No tickets</p></div>}
    </section>
  })}</div>
}
function PrintReceipt({receipt,name}:{receipt:Receipt;name:string}){
  return <article className="receipt panel"><div className="heading-row"><div><p className="overline">Receipt</p><h2>{name}</h2></div><Button className="print-hide" size="sm" variant="outline" onClick={()=>window.print()}><Printer size={16}/>Print receipt</Button></div>
    <p>{receipt.tableName} · {dateTime(receipt.createdAt)}</p><small className="break">Receipt {receipt.id}</small><Lines lines={receipt.items} prices/><div className="total"><b>Total</b><strong>{money(receipt.totalPaise)}</strong></div></article>
}
function Bill({state,table,refresh,onReceipt}:{state:State;table:Table;refresh:()=>void;onReceipt:(id:string)=>void}){
  const tickets=state.orders.filter(o=>o.sessionId===table.sessionId && o.status!=='cancelled')
  const lines=tickets.flatMap(o=>o.items)
  const total=lineTotal(lines)
  const waiting=tickets.some(o=>o.status!=='ready')
  const [review,setReview]=useState<{requestId:string;expectedTotalPaise:number}|null>(null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function confirm(){
    if(!review || busy)return
    setBusy(true);setError('')
    try {
      const data=await api<{receiptId:string}>('/tables/'+encodeURIComponent(table.id)+'/checkout',{...review,sessionId:table.sessionId})
      if(data.receiptId!==review.requestId)throw Error('Receipt acknowledgement unavailable. Check recent receipts before retrying.')
      onReceipt(data.receiptId);refresh()
    } catch(err){setError(message(err));if(err instanceof ApiError && err.status===409)setReview(null);refresh()}
    finally{setBusy(false)}
  }
  return <article className="panel bill"><div className="heading-row"><h2>{table.name}</h2><ReceiptText/></div><p>{tickets.length} billable tickets</p>
    <Lines lines={lines} prices/>
    {!lines.length&&<p>No billable items.</p>}<div className="total"><b>Bill total</b><strong>{money(total)}</strong></div>
    {waiting&&<p className="warning">Kitchen tickets must be ready before checkout.</p>}
    {review ? <><p>Close this table and issue a receipt for {money(review.expectedTotalPaise)}?</p><div className="wrap"><Button disabled={busy || waiting || total!==review.expectedTotalPaise} onClick={()=>void confirm()}>Confirm checkout</Button><Button disabled={busy} variant="ghost" onClick={()=>setReview(null)}>Return to bill</Button></div></> :
      <Button disabled={waiting||busy} onClick={()=>setReview({requestId:crypto.randomUUID(),expectedTotalPaise:total})}>Review checkout</Button>}
    {error&&<p className="error" role="alert">{error}</p>}
  </article>
}
export function Billing({state,refresh}:{state:State;refresh:()=>void}){
  const tables=state.tables.filter(t=>t.sessionId)
  const [selected,setSelected]=useState('')
  const [receiptId,setReceiptId]=useState('')
  const table=tables.find(t=>t.id===selected)
  const receipt=state.receipts.find(r=>r.id===receiptId)
  return <><div className="order-layout"><section className="panel"><h2>Open tables</h2>
    {!tables.length&&<p>No open bills.</p>}{tables.map(t=>{
      const lines=state.orders.filter(o=>o.sessionId===t.sessionId&&o.status!=='cancelled').flatMap(o=>o.items)
      return <button className="row-btn" aria-pressed={selected===t.id} key={t.id} onClick={()=>{setSelected(t.id);setReceiptId('')}}><b>{t.name}</b><span>{money(lineTotal(lines))}</span></button>
    })}
    <div className="receipt-list"><h3>Recent receipts</h3>{!state.receipts.length&&<p>Issued receipts appear here.</p>}{state.receipts.map(r=><button key={r.id} className="row-btn" aria-pressed={r.id===receiptId} onClick={()=>{setReceiptId(r.id);setSelected('')}}><div><b>{r.tableName}</b><small>{dateTime(r.createdAt)}</small></div><span>{money(r.totalPaise)}</span></button>)}</div></section>
    <div>{receipt?<PrintReceipt receipt={receipt} name={state.restaurant.name}/> : table?<Bill key={table.sessionId} state={state} table={table} refresh={refresh} onReceipt={id=>{setReceiptId(id);setSelected('')}}/>:
      <div className="panel blank"><ReceiptText/><h2>{receiptId?'Loading receipt…':'Select a bill'}</h2><p>Choose an open table or a recent receipt.</p></div>}</div>
    </div></>
}
export function Manager({state,refresh}:{state:State;refresh:()=>void}){
  const active=state.tables.filter(t=>t.sessionId)
  const tickets=state.orders.filter(o=>o.status!=='cancelled')
  return <><div className="metrics"><article><UsersRound/><small>Occupied tables</small><strong>{active.length} / {state.tables.length}</strong></article><article><ClipboardList/><small>Active session tickets</small><strong>{tickets.length}</strong></article><article><ReceiptText/><small>Open bill total</small><strong>{money(lineTotal(tickets.flatMap(o=>o.items)))}</strong></article></div>
    <div className="heading-row"><h2>Confirmed tickets</h2></div><p>For a confirmed correction, cancel the ticket with a reason and enter the replacement through table service.</p>
    <div className="ticket-grid">{state.orders.map(o=><Ticket key={o.id} manager order={o} table={state.tables.find(t=>t.id===o.tableId)} refresh={refresh}/>)}</div>{!state.orders.length&&<div className="panel blank"><ClipboardList/><h3>No active tickets</h3><p>Confirmed orders appear here during service.</p></div>}
  </>
}
