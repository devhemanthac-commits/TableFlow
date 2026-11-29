import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ChefHat, CircleUserRound, ClipboardList, Layers3, LayoutGrid, LogOut, ReceiptText, RefreshCw, Store, Utensils, UsersRound } from 'lucide-react'
import { api, ApiError, message } from './api'
import type { Me, Role, State } from './api'
import { Button } from './components/ui/button'
import { Waiter } from './Waiter'
import { Billing, Kitchen, Manager } from './Service'

type View = 'Floor' | 'Kitchen' | 'Billing' | 'Overview'
const views: Record<Role, View[]> = { waiter: ['Floor'], kitchen: ['Kitchen'], cashier: ['Billing'], manager: ['Overview', 'Floor', 'Kitchen', 'Billing'] }
const icons = { Floor: LayoutGrid, Kitchen: ChefHat, Billing: ReceiptText, Overview: Layers3 }

function Brand() {
  return <div className="brand"><span className="brand-icon"><Utensils size={21} strokeWidth={2.1}/></span> TableFlow</div>
}
function Login({ development, signedIn }: { development: boolean; signedIn: () => Promise<void> }) {
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try { await api('/auth/sign-in/email', { email, password }); await signedIn() }
    catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  return <main className="login-wrap">
    <section className="login-top"><Brand/><span>Staff workspace</span></section>
    <section className="login-card">
      <div className="login-art"><div className="setting" aria-hidden="true"><div className="plate"><div/></div><span className="fork"/><span className="knife"/></div>
        <div className="login-caption"><Store size={22}/><h2>Restaurant service</h2><p>Orders, kitchen tickets and billing.</p></div>
      </div>
      <form onSubmit={submit} className="login-form"><div><CircleUserRound className="form-icon"/><h1>Staff sign in</h1><p>Use your restaurant staff account.</p></div>
        <label>Email address<input type="email" autoComplete="username" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
        {error && <p className="error" role="alert">{error}</p>}
        <Button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</Button>
        {import.meta.env.DEV && development && <fieldset className="demo"><legend>Fill a local demo account</legend><div className="wrap">{Object.keys(views).map(role=><Button key={role} size="sm" variant="outline" type="button" onClick={()=>{setEmail(role+'@tableflow.test');setPassword('TableFlow-Local1!')}}>{role}</Button>)}</div></fieldset>}
      </form>
    </section>
  </main>
}

export function App() {
  const [me,setMe] = useState<Me | null>(null)
  const [development,setDevelopment] = useState(false)
  const [checking,setChecking] = useState(true)
  const [error,setError] = useState('')
  const check = useCallback(async () => {
    try { setMe(await api<Me>('/me')); setError('') }
    catch (err) {
      if (err instanceof ApiError && err.status === 401) { setMe(null); setDevelopment(err.development); setError('') }
      else setError(message(err))
    } finally { setChecking(false) }
  }, [])
  useEffect(()=>{void check()},[check])
  if (checking) return <main className="loading" role="status"><Brand/>Opening workspace…</main>
  if (error) return <main className="loading"><Brand/><p role="alert">{error}</p><Button onClick={()=>void check()}>Retry connection</Button></main>
  if (!me) return <Login development={development} signedIn={check}/>
  return <Workspace key={me.user.id} me={me} reset={check}/>
}

function Workspace({me, reset}: {me: Me; reset: () => Promise<void>}) {
  const [state,setState] = useState<State | null>(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [view,setView] = useState<View>(views[me.user.role][0])
  const [revision,setRevision] = useState(0)
  useEffect(()=>{
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const data = await api<State>('/state')
        if (current) { setState(data); setError('') }
      } catch (err) {
        if (current && err instanceof ApiError && err.status === 401) { await reset(); return }
        if (current) setError(message(err))
      }
      if (current) timer = setTimeout(poll, 3500)
    }
    void poll()
    return () => { current=false; clearTimeout(timer) }
  },[revision,reset])
  const refresh = () => setRevision(v=>v+1)
  async function logout() {
    setBusy(true)
    try { await api('/auth/sign-out',{}); await reset() }
    catch (err) { setError(message(err)) } finally { setBusy(false) }
  }
  const opening = { Floor: 'Table service', Kitchen: 'Kitchen display', Billing: 'Billing desk', Overview: 'Service overview' }
  return <div className="shell">
    <aside className="sidebar"><Brand/><div className="side-location"><Store size={20}/><div><small>Restaurant</small><b>{state?.restaurant.name || 'Loading…'}</b></div></div>
      <nav aria-label="Workspace">{views[me.user.role].map(name=>{const Icon=icons[name];return <button key={name} aria-current={view===name?'page':undefined} onClick={()=>setView(name)}><Icon size={19}/>{opening[name]}</button>})}</nav>
      <div className="side-user"><CircleUserRound size={26}/><div><b>{me.user.name}</b><small>{me.user.role}</small></div><button aria-label="Sign out" title="Sign out" disabled={busy} onClick={()=>void logout()}><LogOut size={18}/></button></div>
    </aside>
    <main className="content"><header className="workspace-bar"><span><ClipboardList size={16}/> Staff workspace</span><span><UsersRound size={16}/>{me.user.role}</span></header>
      <header className="page-head"><div><p>{state?.restaurant.name}</p><h1>{opening[view]}</h1></div><Button variant="outline" size="icon" title="Refresh workspace" aria-label="Refresh workspace" onClick={refresh}><RefreshCw size={17}/></Button></header>
      {error && <p role="alert" className="error">Refresh failed. {error} Displayed records may be out of date.</p>}
      {!state ? <p role="status" className="panel">Loading restaurant…</p> :
        view==='Floor' ? <Waiter state={state} me={me} refresh={refresh}/> :
        view==='Kitchen' ? <Kitchen state={state} refresh={refresh}/> :
        view==='Billing' ? <Billing state={state} refresh={refresh}/> :
        <Manager state={state} refresh={refresh}/>}
    </main>
  </div>
}
