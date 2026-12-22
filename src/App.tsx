import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Bell, Building2, ClipboardCheck, GraduationCap, Home, LayoutGrid,
  LogOut, Menu, MessageSquareText, Settings, ShieldCheck, Users,
  CalendarDays, BookOpen, ClipboardList, Search, Plus, UserRound,
  ChevronRight, X,
} from 'lucide-react'
import './App.css'

type User = { id:number;login:string;fullName:string;role:string;schoolId:number }
type Page = 'Bosh sahifa'|'Foydalanuvchilar'|'Sinflar'|'Fanlar'|'Jurnal'|'Davomat'|'Vazifalar'|'Dars jadvali'|'Xabarlar'|'E’lonlar'|'Arizalar'|'Audit'|'Sozlamalar'

const nav: {label:Page;icon:any}[] = [
  {label:'Bosh sahifa',icon:Home},{label:'Foydalanuvchilar',icon:Users},
  {label:'Sinflar',icon:Building2},{label:'Fanlar',icon:BookOpen},
  {label:'Jurnal',icon:ClipboardCheck},{label:'Davomat',icon:CalendarDays},
  {label:'Vazifalar',icon:ClipboardList},{label:'Dars jadvali',icon:LayoutGrid},
  {label:'Xabarlar',icon:MessageSquareText},{label:'E’lonlar',icon:Bell},
  {label:'Arizalar',icon:UserRound},{label:'Audit',icon:ShieldCheck},
  {label:'Sozlamalar',icon:Settings},
]

function App() {
  const [token,setToken]=useState(()=>localStorage.getItem('emaktab_token')||'')
  const [user,setUser]=useState<User|null>(null)
  const [page,setPage]=useState<Page>('Bosh sahifa')
  const [mobile,setMobile]=useState(false)
  const [login,setLogin]=useState('')
  const [password,setPassword]=useState('')
  const [loginError,setLoginError]=useState('')
  const [loading,setLoading]=useState(false)

  async function api(path:string,options:RequestInit={}) {
    const response=await fetch(`/api${path}`,{
      ...options,
      headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{}),...(options.headers||{})},
    })
    if(response.status===401){localStorage.removeItem('emaktab_token');setToken('');throw new Error('Sessiya tugadi')}
    const data=await response.json().catch(()=>({}))
    if(!response.ok)throw new Error(data.error||'Amal bajarilmadi')
    return data
  }

  useEffect(()=>{
    if(!token){setUser(null);return}
    api('/auth/me').then((me:any)=>setUser({
      id:me.id,
      login:me.login,
      fullName:me.full_name||me.fullName||me.login,
      role:me.role,
      schoolId:me.school_id||me.schoolId,
    })).catch(()=>{localStorage.removeItem('emaktab_token');setToken('')})
  },[token])

  async function loginSubmit(e:FormEvent){
    e.preventDefault();setLoading(true);setLoginError('')
    try{
      const data=await fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({login,password})}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error);return d})
      localStorage.setItem('emaktab_token',data.token)
      setToken(data.token);setUser(data.user)
    }catch(error){setLoginError(error instanceof Error?error.message:'Kirish amalga oshmadi')}
    finally{setLoading(false)}
  }

  function logout(){localStorage.removeItem('emaktab_token');setToken('');setUser(null)}

  if(!token||!user){
    return <main className="login-page">
      <section className="login-brand"><div className="login-logo"><GraduationCap size={32}/></div><h1>eMaktab</h1><p>Rasmiy maktab boshqaruv platformasi</p></section>
      <form className="login-card" onSubmit={loginSubmit}>
        <p className="eyebrow">TIZIMGA XUSH KELIBSIZ</p><h2>Tizimga kirish</h2>
        <label>Login<input value={login} onChange={e=>setLogin(e.target.value)} autoComplete="username" required placeholder="Login"/></label>
        <label>Parol<input value={password} onChange={e=>setPassword(e.target.value)} type="password" autoComplete="current-password" required placeholder="Parol"/></label>
        {loginError&&<div className="login-error">{loginError}</div>}
        <button className="login-button" disabled={loading}>{loading?'Tekshirilmoqda...':'Kirish'}<ChevronRight size={18}/></button>
      </form>
    </main>
  }

  return <div className="app-shell">
    <aside className={mobile?'sidebar open':'sidebar'}>
      <div className="brand"><div className="brand-mark"><GraduationCap size={25}/></div><div><b>eMaktab</b><span>Ta’lim platformasi</span></div><button className="close-nav" onClick={()=>setMobile(false)}><X size={20}/></button></div>
      <nav>{nav.map(({label,icon:Icon})=>{
        if(label==='Foydalanuvchilar'&&user.role!=='admin'&&user.role!=='staff')return null
        if(label==='Audit'&&user.role!=='admin')return null
        if(label==='Sozlamalar'&&user.role!=='admin')return null
        return <button key={label} className={page===label?'active':''} onClick={()=>{setPage(label);setMobile(false)}}><Icon size={19}/><span>{label}</span></button>
      })}</nav>
      <div className="sidebar-bottom"><button onClick={logout}><LogOut size={19}/><span>Chiqish</span></button></div>
    </aside>
    <main className="main-area">
      <header><button className="menu-button" onClick={()=>setMobile(true)}><Menu size={22}/></button>
        <div className="header-title"><Search size={17}/><span>Platformani boshqarish</span></div>
        <div className="profile"><span className="profile-avatar">{user.fullName.slice(0,1)}</span><div><b>{user.fullName}</b><small>{user.role}</small></div></div>
      </header>
      <div className="content"><PageView page={page} api={api} user={user} /></div>
    </main>
  </div>
}

function PageView({page,api,user}:{page:Page;api:(path:string,options?:RequestInit)=>Promise<any>;user:User}){
  if(page==='Bosh sahifa')return <Dashboard api={api}/>
  if(page==='Foydalanuvchilar')return <UsersPage api={api}/>
  if(page==='Sinflar')return <CollectionPage api={api} kind="classes" title="Sinflar" fields={[['name','Sinf nomi'],['grade','Sinf raqami'],['academicYear','O‘quv yili']]}/>
  if(page==='Fanlar')return <CollectionPage api={api} kind="subjects" title="Fanlar" fields={[['name','Fan nomi'],['code','Fan kodi']]}/>
  if(page==='Jurnal')return <CollectionPage api={api} kind="grades" title="Elektron jurnal" fields={[['studentId','Talaba ID'],['subjectId','Fan ID'],['grade','Baho'],['gradeDate','Sana']]}/>
  if(page==='Davomat')return <CollectionPage api={api} kind="attendance" title="Davomat" fields={[['classId','Sinf ID'],['studentId','Talaba ID'],['attendanceDate','Sana'],['status','Holat']]}/>
  if(page==='Vazifalar')return <CollectionPage api={api} kind="assignments" title="Uyga vazifalar" fields={[['title','Sarlavha'],['description','Izoh'],['classId','Sinf ID'],['subjectId','Fan ID'],['dueAt','Muddat']]}/>
  if(page==='Dars jadvali')return <CollectionPage api={api} kind="timetable" title="Dars jadvali" fields={[['classId','Sinf ID'],['subjectId','Fan ID'],['dayOfWeek','Hafta kuni'],['lessonNumber','Dars raqami'],['room','Xona']]}/>
  if(page==='Xabarlar')return <MessagesPage api={api}/>
  if(page==='E’lonlar')return <CollectionPage api={api} kind="announcements" title="E’lonlar" fields={[['title','Sarlavha'],['body','Matn']]}/>
  if(page==='Arizalar')return <ApplicationsPage api={api} user={user}/>
  if(page==='Audit')return <SimpleList api={api} kind="audit" title="Xavfsizlik va audit jurnali" columns={['action','entity','actor_name','created_at']}/>
  return <SchoolSettings api={api}/>
}

function Dashboard({api}:{api:(path:string,options?:RequestInit)=>Promise<any>}){
  const [data,setData]=useState<any>(null)
  useEffect(()=>{api('/dashboard').then(setData).catch(()=>setData(null))},[])
  const cards=[['Foydalanuvchilar','users','Users'],['O‘qituvchilar','teachers','GraduationCap'],['O‘quvchilar','students','UserRound'],['Sinflar','classes','Building2'],['Kutilayotgan arizalar','pendingApplications','ClipboardList'],['Bugungi qoldirilganlar','absentToday','CalendarDays']]
  return <>
    <div className="welcome"><div><p className="eyebrow">BOSHQARUV PANELI</p><h1>Umumiy ko‘rinish</h1></div></div>
    <div className="metric-grid">{cards.map(([title,key])=>(
      <article className="metric-card" key={key}><span>{title}</span><strong>{data?.[key]??'—'}</strong></article>
    ))}</div>
  </>
}

function UsersPage({api}:{api:(path:string,options?:RequestInit)=>Promise<any>}){
  const [rows,setRows]=useState<any[]>([])
  const [open,setOpen]=useState(false)
  const [error,setError]=useState('')
  const [search,setSearch]=useState('')
  const load=()=>api(`/users${search?`?search=${encodeURIComponent(search)}`:''}`).then(setRows).catch((error:unknown)=>setError(error instanceof Error?error.message:'Xatolik'))
  useEffect(()=>{load()},[search])
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const f=new FormData(e.currentTarget)
    try{await api('/users',{method:'POST',body:JSON.stringify({login:f.get('login'),password:f.get('password'),fullName:f.get('fullName'),role:f.get('role'),phone:f.get('phone')||'',email:f.get('email')||''})});setOpen(false);load()}
    catch(e){setError(e instanceof Error?e.message:'Xatolik')}
  }
  async function toggle(row:any){await api(`/users/${row.id}`,{method:'PATCH',body:JSON.stringify({status:row.status==='active'?'blocked':'active'})});load()}
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">ADMINISTRATOR</p><h2>Foydalanuvchilar</h2></div><button className="primary" onClick={()=>setOpen(true)}><Plus size={17}/> Yangi foydalanuvchi</button></div>
    {error&&<div className="form-error">{error}</div>}
    <label className="table-search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Foydalanuvchini izlash"/></label>
    <div className="table-wrap"><table><thead><tr><th>F.I.Sh</th><th>Login</th><th>Rol</th><th>Holat</th><th>Amal</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{r.full_name}</td><td>{r.login}</td><td>{r.role}</td><td><span className={`status ${r.status==='active'?'green':''}`}>{r.status}</span></td><td><button className="outline compact" onClick={()=>toggle(r)}>{r.status==='active'?'Bloklash':'Faollashtirish'}</button></td></tr>)}</tbody></table></div>
    {open&&<div className="modal-backdrop" onClick={()=>setOpen(false)}><form className="modal" onSubmit={create} onClick={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={()=>setOpen(false)}><X size={20}/></button><p className="eyebrow">YANGI HISOB</p><h2>Foydalanuvchi qo‘shish</h2>
      <label>F.I.Sh<input name="fullName" required/></label><label>Login<input name="login" required/></label><label>Parol<input name="password" type="password" required/></label><label>Rol<select name="role"><option value="student">O‘quvchi</option><option value="teacher">O‘qituvchi</option><option value="parent">Ota-ona</option><option value="staff">Xodim</option><option value="admin">Administrator</option></select></label><label>Telefon<input name="phone"/></label><label>Email<input name="email" type="email"/></label><button className="primary">Saqlash</button>
    </form></div>}
  </section>
}

function CollectionPage({api,kind,title,fields}:{api:any;kind:string;title:string;fields:string[][]}){
  const [rows,setRows]=useState<any[]>([])
  const [open,setOpen]=useState(false)
  const [error,setError]=useState('')
  const load=()=>api(`/${kind}`).then(setRows).catch((error:unknown)=>setError(error instanceof Error?error.message:'Xatolik'))
  useEffect(()=>{load()},[kind])
  async function create(e:FormEvent<HTMLFormElement>){
    e.preventDefault();const f=new FormData(e.currentTarget),body:any={}
    fields.forEach(([key])=>{const v=f.get(key);if(v!==null&&String(v).trim())body[key]=['grade','classId','subjectId','studentId','grade','lessonNumber','dayOfWeek','maxScore'].includes(key)?Number(v):String(v)})
    try{await api(`/${kind}`,{method:'POST',body:JSON.stringify(body)});setOpen(false);load()}catch(error){setError(error instanceof Error?error.message:'Xatolik')}
  }
  const keys=rows[0]?Object.keys(rows[0]).slice(0,5):[]
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">MA’LUMOTLAR</p><h2>{title}</h2></div><button className="primary" onClick={()=>setOpen(true)}><Plus size={17}/> Yangi yozuv</button></div>
    {error&&<div className="form-error">{error}</div>}
    <div className="table-wrap"><table><thead><tr>{keys.map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.id||i}>{keys.map(k=><td key={k}>{typeof r[k]==='object'?r[k]?JSON.stringify(r[k]):'—':String(r[k]??'—')}</td>)}</tr>)}</tbody></table></div>
    {open&&<div className="modal-backdrop" onClick={()=>setOpen(false)}><form className="modal" onSubmit={create} onClick={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={()=>setOpen(false)}><X size={20}/></button><p className="eyebrow">YANGI YOZUV</p><h2>{title}</h2>{fields.map(([key,label])=><label key={key}>{label}<input name={key} required/></label>)}<button className="primary">Saqlash</button></form></div>}
  </section>
}

function MessagesPage({api}:{api:any}){
  const [rows,setRows]=useState<any[]>([])
  useEffect(()=>{api('/messages').then(setRows)},[])
  async function send(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);await api('/messages',{method:'POST',body:JSON.stringify({receiverId:Number(f.get('receiverId')),body:f.get('body'),subject:f.get('subject')})});api('/messages').then(setRows);e.currentTarget.reset()}
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">ALOQA</p><h2>Xabarlar</h2></div></div><form className="message-form" onSubmit={send}><input name="receiverId" type="number" placeholder="Qabul qiluvchi ID" required/><input name="subject" placeholder="Mavzu"/><textarea name="body" placeholder="Xabar matni" required/><button className="primary">Yuborish</button></form><div className="message-list">{rows.map(r=><article key={r.id}><b>{r.sender_name||r.sender_id}</b><p>{r.body}</p><small>{r.created_at}</small></article>)}</div></section>
}

function ApplicationsPage({api,user}:{api:any;user:User}){
  const [rows,setRows]=useState<any[]>([])
  const load=()=>api('/applications').then(setRows)
  useEffect(()=>{load()},[])
  async function add(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);await api('/applications',{method:'POST',body:JSON.stringify({type:f.get('type'),title:f.get('title'),body:f.get('body')})});e.currentTarget.reset();load()}
  async function review(r:any,status:string){await api(`/applications/${r.id}`,{method:'PATCH',body:JSON.stringify({status,response:'Ko‘rib chiqildi'})});load()}
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">HUJJATLAR</p><h2>Arizalar</h2></div></div><form className="message-form" onSubmit={add}><input name="type" placeholder="Ariza turi" required/><input name="title" placeholder="Sarlavha" required/><textarea name="body" placeholder="Matn" required/><button className="primary">Yuborish</button></form><div className="request-list">{rows.map(r=><article key={r.id}><div><b>{r.title}</b><p>{r.body}</p><small>{r.status} · {r.applicant_name||r.applicant_id}</small></div>{(user.role==='admin'||user.role==='staff')&&r.status==='pending'&&<button className="outline compact" onClick={()=>review(r,'reviewed')}>Ko‘rib chiqish</button>}</article>)}</div></section>
}

function SimpleList({api,kind,title,columns}:{api:any;kind:string;title:string;columns:string[]}){
  const [rows,setRows]=useState<any[]>([])
  useEffect(()=>{api(`/${kind}`).then(setRows)},[kind])
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">JURNAL</p><h2>{title}</h2></div></div><div className="table-wrap"><table><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.id}>{columns.map(c=><td key={c}>{String(r[c]??'—')}</td>)}</tr>)}</tbody></table></div></section>
}

function SchoolSettings({api}:{api:any}){
  const [school,setSchool]=useState<any>(null)
  useEffect(()=>{api('/school').then(setSchool)},[])
  async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);const r=await api('/school',{method:'PATCH',body:JSON.stringify({name:f.get('name'),address:f.get('address'),phone:f.get('phone')})});setSchool(r)}
  if(!school)return <section className="panel">Yuklanmoqda...</section>
  return <section className="panel"><div className="panel-head"><div><p className="eyebrow">SOZLAMALAR</p><h2>Maktab ma’lumotlari</h2></div></div><form className="settings-form" onSubmit={save}><label>Maktab nomi<input name="name" defaultValue={school.name||''}/></label><label>Manzil<input name="address" defaultValue={school.address||''}/></label><label>Telefon<input name="phone" defaultValue={school.phone||''}/></label><button className="primary">Saqlash</button></form></section>
}

export default App
