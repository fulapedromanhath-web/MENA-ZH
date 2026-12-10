import { useEffect, useMemo, useState } from 'react'
import * as tus from 'tus-js-client'
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowLeftRight, BarChart3, Bell, Boxes,
  Building2, CalendarDays, Check, CheckCircle2, ChevronDown, CircleDollarSign,
  ClipboardList, CreditCard, Download, FileText, Filter, LayoutDashboard, LogOut,
  Menu, Package, Plus, Search, Settings, ShoppingCart, Store, TrendingDown,
  TrendingUp, Users, Wallet, X, Trash2, Pencil, Receipt, PackagePlus, ShieldCheck
} from 'lucide-react'
import { money } from './lib/format'
import { supabase, isSupabaseConfigured } from './lib/supabase'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts'
import { ROLE_LABELS, canAccessPage, canPerform, canViewAllStores } from './config/accessControl'

const STORE_DEFAULTS = [{ id: 'store-1', name: 'Loja 1', manager: 'Gerente da Loja 1' }, { id: 'store-2', name: 'Loja 2', manager: 'Gerente da Loja 2' }]
const UNITS = ['Unidade','Pacote','Caixa','Quilograma','Litro','Grama','Metro','Fardo','Saco']
const PAYMENTS = ['Dinheiro','Transferência bancária','Multicaixa/TPA','Multicaixa Express']
const NAV = [
  { section: 'PRINCIPAL', items: [['Visão geral', LayoutDashboard], ['Vendas', ShoppingCart], ['Produtos', Package], ['Stock', Boxes], ['Compras', ArrowDownToLine], ['Perdas', TrendingDown]] },
  { section: 'OPERAÇÕES', items: [['Funcionários', Users], ['Folha salarial', Receipt], ['Créditos de funcionários', CreditCard], ['Despesas', Wallet], ['Caixa', CircleDollarSign], ['Transferências', ArrowLeftRight]] },
  { section: 'GESTÃO', items: [['Relatórios', BarChart3], ['Importar backups', ArrowDownToLine], ['Auditoria', ClipboardList], ['Definições', Settings]] },
]
const initialData = { stores: STORE_DEFAULTS.map((s,i)=>({...s,name:i===0?'Loja Grande':'Loja Pequena'})), products: [], employees: [], sales: [], purchases: [], expenses: [], credits: [], moneyCredits: [], payrolls: [], imports: [], losses: [], transfers: [], cash: [], movements: [], audit: [] }
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`
const dateLabel = value => value ? new Date(value).toLocaleString('pt-AO', { dateStyle: 'short', timeStyle: 'short' }) : '—'
const today = () => new Date().toISOString().slice(0,10)
const num = value => Number(value || 0)
const csvCell = value => `"${String(value ?? '').replaceAll('"','""')}"`
const hashPassword = async value => { const bytes = new TextEncoder().encode(value); const digest = await crypto.subtle.digest('SHA-256', bytes); return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('') }
const periodStart = period => { const d=new Date(); d.setHours(0,0,0,0); if(period==='Diário') return d; if(period==='Semanal'){ const day=(d.getDay()+6)%7; d.setDate(d.getDate()-day); return d } if(period==='Anual'){ d.setMonth(0,1); return d } d.setDate(1); return d }
const ROLE_BY_LABEL = {'Administrador':'admin','Gerente de vendas':'manager','Vendedor':'seller','Caixa':'cashier','Responsável de stock':'stockkeeper','Financeiro':'finance'}

function App() {
  const [data, setData] = useState(() => {
    try { return { ...initialData, ...JSON.parse(localStorage.getItem('mena-zh-data') || '{}') } }
    catch { return initialData }
  })
  const [active, setActive] = useState('Visão geral')
  const [storeScope, setStoreScope] = useState('all')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState(null)
  const [toast, setToast] = useState('')
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({})
  const [userRole, setUserRole] = useState('admin')
  const [userStore, setUserStore] = useState('store-1')
  const [authUser, setAuthUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [reportPeriod, setReportPeriod] = useState('Diário')
  const [payrollPeriod, setPayrollPeriod] = useState(new Date().toISOString().slice(0,7))
  const [backupFile, setBackupFile] = useState(null)
  const [backupStore, setBackupStore] = useState('store-1')
  const [backupUpload, setBackupUpload] = useState(null)

  useEffect(() => { localStorage.setItem('mena-zh-data', JSON.stringify(data)) }, [data])
  useEffect(() => {
    let alive = true
    const applySession = async session => {
      if (!session?.user) {
        if (alive) { setAuthUser(null); setAuthLoading(false) }
        return
      }
      const { data: profile, error } = await supabase
        .from('profiles')
        .select('user_id,full_name,role,store_id,active,avatar_url')
        .eq('user_id', session.user.id)
        .maybeSingle()
      if (!alive) return
      if (error || !profile || !profile.active) {
        setAuthUser(null)
        setLoginError(error?.message || 'A conta existe no Supabase Auth, mas não tem um perfil activo no MENA ZH. Verifique public.profiles.')
        setAuthLoading(false)
        return
      }
      setAuthUser({ id: profile.user_id, name: profile.full_name || session.user.email || 'Utilizador', role: profile.role, storeId: profile.store_id, photo: profile.avatar_url || '', email: session.user.email })
      setUserRole(profile.role)
      setUserStore(profile.store_id || 'store-1')
      setAuthLoading(false)
    }
    if (!supabase || !isSupabaseConfigured) {
      setLoginError('Supabase não configurado. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY na Vercel.')
      setAuthLoading(false)
      return () => { alive = false }
    }
    supabase.auth.getSession().then(({ data: { session } }) => applySession(session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      Promise.resolve().then(() => applySession(session))
    })
    return () => { alive = false; subscription.unsubscribe() }
  }, [])
  useEffect(() => { if(authUser){ setUserRole(authUser.role); setUserStore(authUser.storeId || 'store-1') } }, [authUser])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 3200); return () => clearTimeout(t) }, [toast])

  const visibleStore = canViewAllStores(userRole) ? storeScope : userStore
  const scoped = list => list.filter(x => visibleStore === 'all' || x.storeId === visibleStore)
  const products = data.products
  const productById = id => products.find(p => p.id === id)
  const storeName = id => data.stores.find(s => s.id === id)?.name || 'Loja não definida'
  const employeeName = id => data.employees.find(e => e.id === id)?.name || 'Funcionário não identificado'
  const stockFor = (product, storeId) => num(product?.stock?.[storeId])
  const setField = (key, value) => setForm(old => ({ ...old, [key]: value }))
  const audit = (action, detail, storeId = null) => ({ id: uid(), action, detail, storeId, date: new Date().toISOString(), actor: userRole === 'admin' ? 'Administração' : 'Gerente' })
  const updateData = (patch, log) => setData(old => ({ ...old, ...patch, audit: log ? [audit(log.action, log.detail, log.storeId), ...old.audit] : old.audit }))
  const openModal = (type, record = null) => { if (!canPerform(userRole, type === 'moneyCredit' ? 'credit' : type)) { setToast('O seu perfil não tem permissão para esta operação.'); return } setEditing(record); setForm(record ? { ...record } : {}); setModal(type) }
  const closeModal = () => { setModal(null); setEditing(null); setForm({}) }
  const activeStore = canViewAllStores(userRole) ? (storeScope === 'all' ? data.stores[0]?.id : storeScope) : userStore

  const totals = useMemo(() => {
    const sales = scoped(data.sales).filter(s => s.date?.slice(0,10) === today()).reduce((a,s) => a + num(s.total), 0)
    const expenses = scoped(data.expenses).filter(e => e.date?.slice(0,7) === today().slice(0,7)).reduce((a,e) => a + num(e.amount), 0)
    const credits = scoped(data.credits).reduce((a,c) => a + Math.max(0, num(c.total)-num(c.paid)), 0) + scoped(data.moneyCredits||[]).reduce((a,c) => a + Math.max(0, num(c.total)-num(c.paid)), 0)
    const stockCount = products.reduce((a,p) => a + (visibleStore === 'all' ? data.stores.reduce((n,s) => n + stockFor(p,s.id),0) : stockFor(p,visibleStore)), 0)
    return { sales, expenses, credits, stockCount }
  }, [data, storeScope, userRole, userStore])

  const filteredProducts = products.filter(p => `${p.name} ${p.sku} ${p.category} ${p.barcode || ''}`.toLowerCase().includes(search.toLowerCase()))
  const addProduct = () => {
    if (!form.name?.trim() || !form.sku?.trim()) return setToast('Preencha o nome e o código do produto.')
    const record = { id: editing?.id || uid(), name: form.name.trim(), sku: form.sku.trim(), barcode: form.barcode || '', category: form.category || 'Alimentos', brand: form.brand || '', unit: form.unit || 'Unidade', cost: num(form.cost), price: num(form.price), min: num(form.min), expiry: Boolean(form.expiry), stock: editing?.stock || { 'store-1': 0, 'store-2': 0 } }
    updateData({ products: editing ? products.map(p => p.id === editing.id ? record : p) : [...products, record] }, { action: editing ? 'Produto atualizado' : 'Produto criado', detail: record.name })
    setToast('Produto guardado com sucesso.'); closeModal()
  }
  const addEmployee = async () => {
    if (!form.name?.trim()) return setToast('Indique o nome do funcionário.')
    if(!editing && !form.password) return setToast('Defina a palavra-passe inicial do funcionário.')
    if(form.password && form.password.length < 6) return setToast('A palavra-passe deve ter pelo menos 6 caracteres.')
    const role = ROLE_BY_LABEL[form.role || 'Vendedor'] || 'seller'
    const record = { id: editing?.id || uid(), name: form.name.trim(), role: form.role || 'Vendedor', roleKey:role, storeId: form.storeId || activeStore, phone: form.phone || '', salaryBase: num(form.salaryBase ?? editing?.salaryBase), photo:form.photo || editing?.photo || '', active: form.active !== false, passwordHash: form.password ? await hashPassword(form.password) : editing?.passwordHash }
    updateData({ employees: editing ? data.employees.map(e => e.id === editing.id ? record : e) : [...data.employees, record] }, { action: editing ? 'Funcionário atualizado' : 'Funcionário cadastrado', detail: record.name, storeId: record.storeId })
    setToast('Funcionário e acesso guardados.'); closeModal()
  }
  const addSale = () => {
    const sid = form.storeId || activeStore, cart = form.cart || []
    if (!cart.length) return setToast('Adicione pelo menos um produto à venda.')
    for (const item of cart) {
      const p = productById(item.productId)
      if (!p || stockFor(p, sid) < num(item.quantity)) return setToast(`Stock insuficiente: ${p?.name || 'produto'}.`)
    }
    const total = cart.reduce((sum,item)=>sum + num(item.quantity)*num(item.unitPrice),0)
    const record = { id:uid(), number:`V-${Date.now().toString().slice(-7)}`, items:cart, productName:cart.map(i=>`${i.productName} (${i.quantity})`).join(', '), quantity:cart.reduce((n,i)=>n+num(i.quantity),0), total, payment:form.payment||'Dinheiro', reference:form.reference||'', storeId:sid, date:new Date().toISOString(), seller:form.seller||'Operador' }
    const nextProducts = products.map(p => {
      const sold = cart.filter(i=>i.productId===p.id).reduce((n,i)=>n+num(i.quantity),0)
      return sold ? {...p,stock:{...p.stock,[sid]:stockFor(p,sid)-sold}} : p
    })
    const movements = cart.map(item=>({id:uid(),storeId:sid,productId:item.productId,productName:item.productName,type:'Venda',quantity:-num(item.quantity),date:new Date().toISOString(),reference:record.number}))
    updateData({products:nextProducts,sales:[record,...data.sales],movements:[...movements,...data.movements]},{action:'Venda registada',detail:`${record.number} · ${cart.length} artigo(s) · ${money(total)}`,storeId:sid})
    setToast('Venda registada e stock atualizado.'); closeModal()
  }
  const addPurchase = () => {
    const p = productById(form.productId), qty = num(form.quantity), sid = form.storeId || activeStore
    if (!p || qty <= 0) return setToast('Selecione um produto e uma quantidade válida.')
    const cost = num(form.unitCost ?? p.cost), total = qty*cost
    const record = { id:uid(), number:`C-${Date.now().toString().slice(-7)}`, productId:p.id, productName:p.name, quantity:qty, unit:p.unit, unitCost:cost, total, supplier:form.supplier || 'Não indicado', lot:form.lot || '', expiryDate:form.expiryDate || '', storeId:sid, date:new Date().toISOString() }
    const nextProducts = products.map(x => x.id === p.id ? {...x,cost,stock:{...x.stock,[sid]:stockFor(x,sid)+qty}} : x)
    const movement={id:uid(),storeId:sid,productId:p.id,productName:p.name,type:'Compra / entrada',quantity:qty,date:new Date().toISOString(),reference:record.number}
    updateData({products:nextProducts,purchases:[record,...data.purchases],movements:[movement,...data.movements]},{action:'Compra registada',detail:`${record.number} · ${p.name}`,storeId:sid})
    setToast('Compra registada e stock atualizado.'); closeModal()
  }
  const addExpense = () => {
    if (!form.description?.trim() || num(form.amount)<=0) return setToast('Indique a descrição e um valor válido.')
    const record={id:uid(),description:form.description,category:form.category||'Outros',amount:num(form.amount),payment:form.payment||'Dinheiro',storeId:form.storeId||activeStore,date:new Date().toISOString(),status:'Registada'}
    updateData({expenses:[record,...data.expenses]},{action:'Despesa registada',detail:`${record.description} · ${money(record.amount)}`,storeId:record.storeId})
    setToast('Despesa registada.');closeModal()
  }
  const addCredit = () => {
    const p=productById(form.productId),qty=num(form.quantity),employee=data.employees.find(e=>e.id===form.employeeId),sid=form.storeId||activeStore
    if(!p||!employee||qty<=0)return setToast('Selecione funcionário, produto e quantidade.')
    if(stockFor(p,sid)<qty)return setToast('Stock insuficiente para esta retirada.')
    const unitPrice=num(form.unitPrice??p.price),total=qty*unitPrice
    const record={id:uid(),employeeId:employee.id,employeeName:employee.name,productId:p.id,productName:p.name,quantity:qty,unit:p.unit,unitPrice,total,paid:0,storeId:sid,date:new Date().toISOString(),note:form.note||''}
    const nextProducts=products.map(x=>x.id===p.id?{...x,stock:{...x.stock,[sid]:stockFor(x,sid)-qty}}:x)
    updateData({products:nextProducts,credits:[record,...data.credits],movements:[{id:uid(),storeId:sid,productId:p.id,productName:p.name,type:'Crédito funcionário',quantity:-qty,date:new Date().toISOString(),reference:employee.name},...data.movements]},{action:'Crédito de funcionário',detail:`${employee.name} · ${p.name} · ${money(total)}`,storeId:sid})
    setToast('Retirada registada como crédito.');closeModal()
  }
  const payCredit = credit => {
    const amount=num(prompt(`Saldo em dívida: ${money(credit.total-credit.paid)}\nValor recebido (Kz):`))
    if(!amount||amount<=0||amount>credit.total-credit.paid)return setToast('Valor de pagamento inválido.')
    updateData({credits:data.credits.map(c=>c.id===credit.id?{...c,paid:c.paid+amount,payments:[...(c.payments||[]),{amount,date:new Date().toISOString()}]}:c)},{action:'Pagamento de crédito',detail:`${credit.employeeName} · ${money(amount)}`,storeId:credit.storeId})
    setToast('Pagamento registado.')
  }
  const addLoss = () => {
    const p=productById(form.productId),qty=num(form.quantity),sid=form.storeId||activeStore
    if(!p||qty<=0||!form.note?.trim())return setToast('Selecione o produto, quantidade e motivo da perda.')
    if(stockFor(p,sid)<qty)return setToast('Stock insuficiente para registar esta perda.')
    const unitCost=num(p.cost),record={id:uid(),storeId:sid,productId:p.id,productName:p.name,quantity:qty,unit:p.unit,unitCost,total:qty*unitCost,reason:form.note.trim(),date:new Date().toISOString()}
    updateData({products:products.map(x=>x.id===p.id?{...x,stock:{...x.stock,[sid]:stockFor(x,sid)-qty}}:x),losses:[record,...(data.losses||[])],movements:[{id:uid(),storeId:sid,productId:p.id,productName:p.name,type:'Perda / quebra',quantity:-qty,date:new Date().toISOString(),reference:record.reason},...data.movements]},{action:'Perda de stock registada',detail:`${p.name} · ${qty} ${p.unit} · ${money(record.total)}`,storeId:sid})
    setToast('Perda registada e stock atualizado.');closeModal()
  }
  const addMoneyCredit = () => {
    const employee=data.employees.find(e=>e.id===form.employeeId), amount=num(form.amount), sid=form.storeId||activeStore
    if(!employee||amount<=0)return setToast('Selecione o funcionário e indique um valor válido.')
    const record={id:uid(),employeeId:employee.id,employeeName:employee.name,kind:'Dinheiro',total:amount,paid:0,storeId:sid,date:new Date().toISOString(),note:form.note||'',payments:[]}
    updateData({moneyCredits:[record,...(data.moneyCredits||[])]},{action:'Crédito monetário registado',detail:`${employee.name} · ${money(amount)}`,storeId:sid})
    setToast('Crédito em dinheiro registado.');closeModal()
  }
  const payMoneyCredit = credit => {
    const balance=num(credit.total)-num(credit.paid);const amount=num(prompt(`Saldo em dívida: ${money(balance)}\nValor recebido (Kz):`))
    if(!amount||amount<=0||amount>balance)return setToast('Valor de pagamento inválido.')
    updateData({moneyCredits:(data.moneyCredits||[]).map(c=>c.id===credit.id?{...c,paid:num(c.paid)+amount,payments:[...(c.payments||[]),{amount,date:new Date().toISOString()}]}:c)},{action:'Pagamento de crédito monetário',detail:`${credit.employeeName} · ${money(amount)}`,storeId:credit.storeId})
    setToast('Pagamento do crédito monetário registado.')
  }

  const processPayroll = () => {
    if(!payrollPeriod)return setToast('Selecione o mês da folha salarial.')
    const activeEmployees=data.employees.filter(e=>e.active && (visibleStore==='all'||e.storeId===visibleStore))
    if(!activeEmployees.length)return setToast('Não existem funcionários ativos neste âmbito.')
    const already=(data.payrolls||[]).filter(p=>p.period===payrollPeriod)
    const duplicates=activeEmployees.filter(e=>already.some(p=>p.employeeId===e.id))
    if(duplicates.length)return setToast(`A folha já foi processada para: ${duplicates.map(e=>e.name).join(', ')}. Não será duplicada.`)
    const newRows=[];const nextCredits=[...data.credits];const nextMoney=[...(data.moneyCredits||[])]
    for(const e of activeEmployees){
      const gross=num(e.salaryBase)
      if(gross<=0)continue
      let productDue=nextCredits.filter(c=>c.employeeId===e.id&&c.storeId===e.storeId).reduce((a,c)=>a+Math.max(0,num(c.total)-num(c.paid)),0)
      let moneyDue=nextMoney.filter(c=>c.employeeId===e.id&&c.storeId===e.storeId).reduce((a,c)=>a+Math.max(0,num(c.total)-num(c.paid)),0)
      let remaining=gross, productDeduction=Math.min(remaining,productDue);remaining-=productDeduction
      let moneyDeduction=Math.min(remaining,moneyDue);remaining-=moneyDeduction
      let pLeft=productDeduction
      for(const c of nextCredits.filter(c=>c.employeeId===e.id&&c.storeId===e.storeId&&num(c.total)>num(c.paid))){const take=Math.min(pLeft,num(c.total)-num(c.paid));c.paid=num(c.paid)+take;pLeft-=take;if(pLeft<=0)break}
      let mLeft=moneyDeduction
      for(const c of nextMoney.filter(c=>c.employeeId===e.id&&c.storeId===e.storeId&&num(c.total)>num(c.paid))){const take=Math.min(mLeft,num(c.total)-num(c.paid));c.paid=num(c.paid)+take;mLeft-=take;if(mLeft<=0)break}
      newRows.push({id:uid(),employeeId:e.id,employeeName:e.name,storeId:e.storeId,period:payrollPeriod,gross,productDeduction,moneyDeduction,totalDeduction:productDeduction+moneyDeduction,net:remaining,status:'Calculada',createdAt:new Date().toISOString()})
    }
    if(!newRows.length)return setToast('Defina o salário-base dos funcionários antes de processar a folha.')
    updateData({payrolls:[...newRows,...(data.payrolls||[])],credits:nextCredits,moneyCredits:nextMoney},{action:'Folha salarial processada',detail:`${payrollPeriod} · ${newRows.length} funcionário(s)`})
    setToast(`Folha de ${payrollPeriod} calculada para ${newRows.length} funcionário(s).`)
  }
  const registerBackup = async file => {
    if(!file || backupUpload?.active) return
    if(!isSupabaseConfigured || !supabase) return setToast('A ligação ao Supabase ainda não está configurada.')
    const isZip=file.name.toLowerCase().endsWith('.zip')
    const isSql=file.name.toLowerCase().endsWith('.sql')
    if(!isZip && !isSql)return setToast('Seleccione um ficheiro ZIP ou SQL.')
    if(file.size>2*1024*1024*1024)return setToast('O ficheiro excede o limite de 2 GB.')
    try {
      const {data:{user},error:userError}=await supabase.auth.getUser()
      if(userError || !user) return setToast('É necessário iniciar sessão com uma conta administrativa do Supabase.')
      const {data:profile,error:profileError}=await supabase.from('profiles').select('company_id,role,active').eq('user_id',user.id).single()
      if(profileError || !profile?.active || profile.role!=='admin') return setToast('A importação online exige uma conta de administrador activa.')
      const selected=data.stores.find(st=>st.id===backupStore)
      const storeCode=(selected?.name||'').toLowerCase().includes('grande')?'LG':'LP'
      const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_')
      const storagePath=`${profile.company_id}/${user.id}/${Date.now()}-${safeName}`
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if(sessionError || !sessionData?.session?.access_token) throw new Error('A sessão expirou. Entre novamente no MENA ZH.')
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
      const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
      if(!supabaseUrl || !anonKey) throw new Error('As variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY não estão configuradas na Vercel.')
      setToast('')
      setBackupUpload({active:true,percent:0,loaded:0,total:file.size,stage:'A iniciar envio seguro',fileName:file.name})
      await new Promise((resolve,reject)=>{
        const upload = new tus.Upload(file,{
          endpoint:`${supabaseUrl.replace(/\/$/,'')}/storage/v1/upload/resumable`,
          retryDelays:[0,3000,5000,10000,20000],
          chunkSize:6*1024*1024,
          headers:{
            authorization:`Bearer ${sessionData.session.access_token}`,
            apikey:anonKey,
            'x-upsert':'false'
          },
          metadata:{
            bucketName:'mena-private-backups',
            objectName:storagePath,
            contentType:file.type || 'application/octet-stream',
            cacheControl:'3600'
          },
          onError:error=>reject(error),
          onProgress:(bytesUploaded,bytesTotal)=>{
            const percent=bytesTotal ? Math.min(100,Math.round(bytesUploaded/bytesTotal*100)) : 0
            setBackupUpload({active:true,percent,loaded:bytesUploaded,total:bytesTotal,stage:'A enviar para armazenamento privado',fileName:file.name})
          },
          onSuccess:()=>resolve()
        })
        upload.findPreviousUploads().then(previousUploads=>{
          if(previousUploads.length) upload.resumeFromPreviousUpload(previousUploads[0])
          upload.start()
        }).catch(reject)
      })
      setBackupUpload({active:true,percent:100,loaded:file.size,total:file.size,stage:'Ficheiro recebido. A iniciar processamento cloud…',fileName:file.name})
      const {data:job,error:jobError}=await supabase.functions.invoke('start-legacy-import',{body:{storeCode,fileName:file.name,storagePath}})
      if(jobError) throw new Error(jobError.message || 'O ficheiro foi carregado, mas não foi possível iniciar o processador cloud.')
      const rec={id:job?.jobId||uid(),fileName:file.name,size:file.size,sha256:'Calculado na nuvem',storeId:backupStore,createdAt:new Date().toISOString(),status:'Importação online em fila',note:'O backup foi enviado para armazenamento privado e entregue ao processador na nuvem.'}
      updateData({imports:[rec,...(data.imports||[]) ]},{action:'Importação online iniciada',detail:file.name,storeId:backupStore})
      setBackupFile(null)
      setBackupUpload({active:false,percent:100,loaded:file.size,total:file.size,stage:'Upload concluído. Processamento aceite pela nuvem.',fileName:file.name})
      setToast('Backup enviado. A importação continuará na nuvem.')
    } catch(err) {
      setBackupUpload(current=>current ? {...current,active:false,stage:'Falha no envio ou no início do processamento.'} : null)
      setToast(`Não foi possível iniciar a importação online: ${err?.message||'verifique a configuração do serviço.'}`)
    }
  }

  const addTransfer = () => {
    const p=productById(form.productId),qty=num(form.quantity),from=form.fromStore||'store-1',to=form.toStore||'store-2'
    if(!p||qty<=0||from===to)return setToast('Verifique produto, quantidade e lojas de origem/destino.')
    if(stockFor(p,from)<qty)return setToast('Stock insuficiente na loja de origem.')
    const record={id:uid(),productId:p.id,productName:p.name,quantity:qty,unit:p.unit,from,to,date:new Date().toISOString(),status:'Concluída'}
    const nextProducts=products.map(x=>x.id===p.id?{...x,stock:{...x.stock,[from]:stockFor(x,from)-qty,[to]:stockFor(x,to)+qty}}:x)
    updateData({products:nextProducts,transfers:[record,...data.transfers],movements:[{id:uid(),storeId:from,productId:p.id,productName:p.name,type:'Transferência enviada',quantity:-qty,date:new Date().toISOString(),reference:storeName(to)},{id:uid(),storeId:to,productId:p.id,productName:p.name,type:'Transferência recebida',quantity:qty,date:new Date().toISOString(),reference:storeName(from)},...data.movements]},{action:'Transferência concluída',detail:`${p.name} · ${qty} ${p.unit} · ${storeName(from)} → ${storeName(to)}`})
    setToast('Transferência concluída nas duas lojas.');closeModal()
  }
  const addCash = () => {
    const amount=num(form.amount),sid=form.storeId||activeStore
    if(amount<0)return setToast('Valor inválido.')
    const record={id:uid(),storeId:sid,type:form.type||'Abertura de caixa',amount,date:new Date().toISOString(),note:form.note||''}
    updateData({cash:[record,...data.cash]},{action:record.type,detail:money(amount),storeId:sid});setToast('Movimento de caixa registado.');closeModal()
  }
  const addGeneric = () => {
    if(modal==='product')return addProduct()
    if(modal==='employee')return addEmployee()
    if(modal==='sale')return addSale()
    if(modal==='purchase')return addPurchase()
    if(modal==='expense')return addExpense()
    if(modal==='credit')return addCredit()
    if(modal==='moneyCredit')return addMoneyCredit()
    if(modal==='loss')return addLoss()
    if(modal==='transfer')return addTransfer()
    if(modal==='cash')return addCash()
    if(modal==='stock'){
      const p=productById(form.productId),qty=num(form.quantity),sid=form.storeId||activeStore
      if(!p||qty<=0)return setToast('Selecione produto e quantidade válida.')
      const delta=form.direction==='out'?-qty:qty;if(stockFor(p,sid)+delta<0)return setToast('A operação deixaria o stock negativo.')
      updateData({products:products.map(x=>x.id===p.id?{...x,stock:{...x.stock,[sid]:stockFor(x,sid)+delta}}:x),movements:[{id:uid(),storeId:sid,productId:p.id,productName:p.name,type:form.direction==='out'?'Saída manual':'Entrada manual',quantity:delta,date:new Date().toISOString(),reference:form.note||'Ajuste de stock'},...data.movements]},{action:'Ajuste de stock',detail:`${p.name} · ${delta}`,storeId:sid});setToast('Stock atualizado.');closeModal()
    }
  }
  const removeProduct = p => { if(!confirm(`Eliminar o produto “${p.name}”? Esta ação só é permitida se não tiver histórico associado.`))return; if(data.sales.some(s=>s.productId===p.id)||data.purchases.some(s=>s.productId===p.id)||data.credits.some(s=>s.productId===p.id))return setToast('Não é possível eliminar um produto com histórico de operações.');updateData({products:products.filter(x=>x.id!==p.id)},{action:'Produto eliminado',detail:p.name});setToast('Produto eliminado.') }
  const exportCSV = (filename, rows) => { const blob=new Blob(['\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();URL.revokeObjectURL(url) }
  const navTo = page => { if (!canAccessPage(userRole,page)) { setToast('O seu perfil não tem acesso a esta área.'); return } setActive(page);setMobileOpen(false);setSearch('') }
  const openNewForPage = () => ({'Produtos':'product','Funcionários':'employee','Vendas':'sale','Compras':'purchase','Perdas':'loss','Despesas':'expense','Créditos de funcionários':'credit','Transferências':'transfer','Caixa':'cash','Stock':'stock'}[active] || 'sale')

  const pageHeader = (title, subtitle, actionLabel, action) => <div className="page-heading"><div><div className="eyebrow">MENA ZH · GESTÃO COMERCIAL</div><h1>{title}</h1><p>{subtitle}</p></div><div className="heading-actions">{actionLabel && <button className="button button-primary" onClick={action}><Plus size={17}/>{actionLabel}</button>}</div></div>
  const storeFilter = <div className="store-toolbar"><div className="store-title"><Store size={17}/><strong>Âmbito de consulta</strong></div>{userRole==='admin'?<select className="select-control" value={storeScope} onChange={e=>setStoreScope(e.target.value)}><option value="all">Todas as lojas</option>{data.stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select>:<span className="store-fixed">{storeName(userStore)}</span>}<span className="store-hint">{userRole==='admin'?'Visão consolidada ou por unidade.':'Acesso limitado à loja atribuída.'}</span></div>
  const table = (headers, rows, empty='Ainda não existem registos nesta área.') => <div className="table-wrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows}</tbody></table>{!rows.length&&<div className="empty-state"><Package size={25}/><strong>Sem registos</strong><span>{empty}</span></div>}</div>
  const rowStore = id => <span className="table-muted">{storeName(id)}</span>
  const productRows = filteredProducts.filter(p=>visibleStore==='all'||stockFor(p,visibleStore)>=0).map(p=><tr key={p.id}><td><div className="product-name"><div className="product-thumb"><Package size={16}/></div><div><strong>{p.name}</strong><small>{p.brand||p.sku}</small></div></div></td><td>{p.category}</td><td className="sku">{p.sku}</td><td>{p.unit}</td><td><strong>{visibleStore==='all'?data.stores.reduce((n,s)=>n+stockFor(p,s.id),0):stockFor(p,visibleStore)}</strong></td><td>{money(p.price)}</td><td><span className={`stock-status ${((visibleStore==='all'?data.stores.reduce((n,s)=>n+stockFor(p,s.id),0):stockFor(p,visibleStore))<=p.min)?'low':'ok'}`}>{((visibleStore==='all'?data.stores.reduce((n,s)=>n+stockFor(p,s.id),0):stockFor(p,visibleStore))<=p.min)?'Stock baixo':'Disponível'}</span></td><td><div className="row-actions"><button title="Editar" onClick={()=>openModal('product',p)}><Pencil size={15}/></button><button title="Eliminar" onClick={()=>removeProduct(p)}><Trash2 size={15}/></button></div></td></tr>)

  const renderDashboard = () => <>
    {pageHeader('Visão geral da empresa','Acompanhe a atividade comercial e financeira das duas lojas.','Nova operação',()=>openModal(openNewForPage()))}
    {storeFilter}
    <section className="stats-grid">
      {[['Vendas de hoje',money(totals.sales),ShoppingCart,'green','Total registado no dia'],['Produtos cadastrados',products.length,Package,'gold','Catálogo da empresa'],['Despesas do mês',money(totals.expenses),Wallet,'orange','Despesas registadas'],['Créditos pendentes',money(totals.credits),CreditCard,'purple','Saldo por receber']].map(([label,value,Icon,tone,note])=><article className="stat-card" key={label}><div className={`stat-icon ${tone}`}><Icon size={19}/></div><div className="stat-label">{label}</div><div className="stat-value">{value}</div><div className="stat-note">{note}</div></article>)}
    </section>
    <section className="middle-grid"><article className="panel"><div className="panel-heading"><div><h2>Atividade recente</h2><p>Últimas operações registadas nesta instalação</p></div><Activity size={18}/></div><div className="activity-list">{data.audit.slice(0,6).map(a=><div className="activity-row" key={a.id}><span className="activity-dot"/><div><strong>{a.action}</strong><small>{a.detail}</small></div><time>{dateLabel(a.date)}</time></div>)}{!data.audit.length&&<div className="empty-state compact"><Activity size={23}/><strong>Ainda sem atividade</strong><span>As operações realizadas aparecerão aqui.</span></div>}</div></article><article className="panel"><div className="panel-heading"><div><h2>As suas lojas</h2><p>Estrutura operacional</p></div><Store size={18}/></div>{data.stores.map(s=><div className="store-row" key={s.id}><div className="store-symbol"><Store size={18}/></div><div className="store-info"><strong>{s.name}</strong><span>{s.manager||'Gerente por definir'}</span></div><span className="status-tag">Ativa</span></div>)}<div className="store-foot"><ShieldCheck size={15}/> Stock e operações independentes, gestão centralizada.</div></article></section>
    <section className="panel"><div className="panel-heading"><div><h2>Produtos com stock baixo</h2><p>Produtos no limite mínimo definido</p></div><button className="text-action" onClick={()=>navTo('Stock')}>Ver inventário →</button></div>{table(['PRODUTO','LOJA','QUANTIDADE','MÍNIMO'],products.flatMap(p=>data.stores.filter(s=>(visibleStore==='all'||visibleStore===s.id)&&stockFor(p,s.id)<=p.min).map(s=><tr key={`${p.id}-${s.id}`}><td><strong>{p.name}</strong></td><td>{s.name}</td><td>{stockFor(p,s.id)} {p.unit}</td><td>{p.min}</td></tr>)))}</section>
  </>

  const renderPage = () => {
    if (!canAccessPage(userRole, active)) return <section className="panel"><div className="panel-heading"><div><h2>Acesso não autorizado</h2><p>O perfil {ROLE_LABELS[userRole] || userRole} não tem permissão para consultar este módulo.</p></div><ShieldCheck size={22}/></div></section>
    if(active==='Visão geral')return renderDashboard()
    if(active==='Produtos')return <>{pageHeader('Produtos','Catálogo central de alimentos, detergentes, bebidas e outros artigos.','Novo produto',()=>openModal('product'))}{storeFilter}<div className="panel"><div className="panel-heading list-heading"><div><h2>Catálogo de produtos</h2><p>{products.length} produtos cadastrados</p></div><div className="list-tools"><div className="search-box"><Search size={16}/><input placeholder="Pesquisar nome, código ou categoria..." value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="button button-outline" onClick={()=>exportCSV('mena-zh-produtos.csv',[['Produto','Código','Categoria','Unidade','Preço','Loja','Stock'],...products.flatMap(p=>data.stores.map(s=>[p.name,p.sku,p.category,p.unit,p.price,s.name,stockFor(p,s.id)]))])}><Download size={15}/> Exportar</button></div></div>{table(['PRODUTO','CATEGORIA','CÓDIGO','UNIDADE','STOCK','PREÇO VENDA','ESTADO','AÇÕES'],productRows)}</div></>
    if(active==='Stock')return <>{pageHeader('Gestão de stock','Inventário separado por loja, com histórico de entradas e saídas.','Movimentar stock',()=>openModal('stock'))}{storeFilter}<div className="panel"><div className="panel-heading"><div><h2>Inventário por loja</h2><p>Quantidade disponível por produto</p></div><button className="button button-outline" onClick={()=>exportCSV('mena-zh-stock.csv',[['Produto','Loja','Quantidade','Unidade'],...products.flatMap(p=>data.stores.map(s=>[p.name,s.name,stockFor(p,s.id),p.unit]))])}><Download size={15}/> Exportar</button></div>{table(['PRODUTO','CÓDIGO','LOJA','QUANTIDADE','MÍNIMO','VALORIZAÇÃO'],products.flatMap(p=>data.stores.filter(s=>visibleStore==='all'||visibleStore===s.id).map(s=><tr key={`${p.id}-${s.id}`}><td><strong>{p.name}</strong></td><td>{p.sku}</td><td>{s.name}</td><td><strong>{stockFor(p,s.id)}</strong> {p.unit}</td><td>{p.min}</td><td>{money(stockFor(p,s.id)*p.cost)}</td></tr>)))}</div><div className="panel"><div className="panel-heading"><div><h2>Movimentos recentes</h2><p>Rastreabilidade de entradas e saídas</p></div></div>{table(['DATA','MOVIMENTO','PRODUTO','LOJA','QUANTIDADE','REFERÊNCIA'],scoped(data.movements).slice(0,100).map(m=><tr key={m.id}><td>{dateLabel(m.date)}</td><td>{m.type}</td><td>{m.productName}</td><td>{rowStore(m.storeId)}</td><td>{m.quantity>0?'+':''}{m.quantity}</td><td>{m.reference||'—'}</td></tr>))}</div></>
    if(active==='Vendas')return <>{pageHeader('Vendas','Registe vendas, meios de pagamento e acompanhe o histórico.','Registar venda',()=>openModal('sale'))}{storeFilter}<div className="stats-grid"><article className="stat-card"><div className="stat-label">Vendas registadas</div><div className="stat-value">{scoped(data.sales).length}</div></article><article className="stat-card"><div className="stat-label">Total vendido</div><div className="stat-value">{money(scoped(data.sales).reduce((a,s)=>a+s.total,0))}</div></article></div><div className="panel">{table(['Nº VENDA','DATA','PRODUTO','QUANTIDADE','TOTAL','PAGAMENTO','LOJA'],scoped(data.sales).map(s=><tr key={s.id}><td><strong>{s.number}</strong></td><td>{dateLabel(s.date)}</td><td>{s.productName}</td><td>{s.quantity} artigo(s)</td><td><strong>{money(s.total)}</strong></td><td>{s.payment}</td><td>{rowStore(s.storeId)}</td></tr>))}</div></>
    if(active==='Compras')return <>{pageHeader('Compras e fornecedores','Registe aquisições e entradas de mercadoria no inventário.','Registar compra',()=>openModal('purchase'))}{storeFilter}<div className="panel">{table(['REFERÊNCIA','DATA','FORNECEDOR','PRODUTO','QUANTIDADE','CUSTO TOTAL','LOJA'],scoped(data.purchases).map(p=><tr key={p.id}><td><strong>{p.number}</strong></td><td>{dateLabel(p.date)}</td><td>{p.supplier}</td><td>{p.productName}</td><td>{p.quantity} {p.unit}</td><td>{money(p.total)}</td><td>{rowStore(p.storeId)}</td></tr>))}</div></>
    if(active==='Funcionários')return <>{pageHeader('Funcionários','Gerencie colaboradores, funções e a loja de afetação.','Novo funcionário',()=>openModal('employee'))}{storeFilter}<div className="panel">{table(['NOME','FUNÇÃO','LOJA','CONTACTO','ESTADO','AÇÕES'],data.employees.filter(e=>visibleStore==='all'||e.storeId===visibleStore).map(e=><tr key={e.id}><td><div className="employee-cell">{e.photo?<img src={e.photo} alt=""/>:<span className="mini-avatar">{e.name.slice(0,1).toUpperCase()}</span>}<strong>{e.name}</strong></div></td><td>{e.role}</td><td>{rowStore(e.storeId)}</td><td>{e.phone||'—'}</td><td><span className="stock-status ok">{e.active?'Ativo':'Inativo'}</span></td><td><button className="row-action" onClick={()=>openModal('employee',e)}><Pencil size={15}/> Editar</button></td></tr>))}</div></>
    if(active==='Folha salarial'){
      const rows=(data.payrolls||[]).filter(p=>visibleStore==='all'||p.storeId===visibleStore)
      const monthRows=rows.filter(p=>p.period===payrollPeriod)
      const gross=monthRows.reduce((a,p)=>a+num(p.gross),0), deductions=monthRows.reduce((a,p)=>a+num(p.totalDeduction),0), net=monthRows.reduce((a,p)=>a+num(p.net),0)
      return <>{pageHeader('Folha salarial','Processamento mensal de salários e descontos automáticos de créditos.','Processar folha',processPayroll)}{storeFilter}<div className="filter-row"><label>Período salarial<input className="select-control" type="month" value={payrollPeriod} onChange={e=>setPayrollPeriod(e.target.value)}/></label><span className="store-hint">A folha é calculada uma única vez por funcionário e mês.</span></div><section className="stats-grid"><article className="stat-card"><div className="stat-label">Salários brutos</div><div className="stat-value">{money(gross)}</div></article><article className="stat-card"><div className="stat-label">Descontos de créditos</div><div className="stat-value">{money(deductions)}</div></article><article className="stat-card"><div className="stat-label">Total líquido</div><div className="stat-value">{money(net)}</div></article><article className="stat-card"><div className="stat-label">Folhas calculadas</div><div className="stat-value">{monthRows.length}</div></article></section><div className="panel"><div className="panel-heading"><div><h2>Funcionários e salários-base</h2><p>O salário-base é configurado no cadastro do funcionário.</p></div><Users size={18}/></div>{table(['FUNCIONÁRIO','LOJA','SALÁRIO-BASE'],data.employees.filter(e=>e.active&&(visibleStore==='all'||e.storeId===visibleStore)).map(e=><tr key={e.id}><td><strong>{e.name}</strong></td><td>{rowStore(e.storeId)}</td><td>{money(e.salaryBase||0)}</td></tr>))}</div><div className="panel">{table(['FUNCIONÁRIO','LOJA','BRUTO','CRÉDITO PRODUTOS','CRÉDITO DINHEIRO','DESCONTOS','LÍQUIDO','ESTADO'],monthRows.map(p=><tr key={p.id}><td><strong>{p.employeeName}</strong></td><td>{rowStore(p.storeId)}</td><td>{money(p.gross)}</td><td>{money(p.productDeduction)}</td><td>{money(p.moneyDeduction)}</td><td>{money(p.totalDeduction)}</td><td><strong className="text-success">{money(p.net)}</strong></td><td><span className="stock-status ok">{p.status}</span></td></tr>),'Ainda não foi processada uma folha para este mês.')}</div><p className="form-help">A demonstração aplica primeiro os créditos de produtos e depois os créditos monetários, até ao limite do salário bruto. A política de descontos e conformidade laboral deve ser validada pela empresa antes de produção. O cálculo não constitui ordem de pagamento.</p></>
    }
    if(active==='Importar backups')return <>{pageHeader('Importação de backups','Envie backups completos das duas lojas para processamento seguro na nuvem, sem instalações no computador.','',null)}{storeFilter}<div className="panel"><div className="panel-heading"><div><h2>Selecionar backup SQL</h2><p>Suporta ficheiros ZIP com dump SQL e ficheiros SQL. O processamento integral ocorre no serviço cloud.</p></div><ArrowDownToLine size={19}/></div><div className="form-grid"><label>Loja de destino<select value={backupStore} onChange={e=>setBackupStore(e.target.value)}>{data.stores.map(st=><option key={st.id} value={st.id}>{st.name}</option>)}</select></label><label>Backup ZIP ou SQL<input type="file" accept=".sql,.zip,application/zip,text/plain" onChange={e=>setBackupFile(e.target.files?.[0]||null)}/></label><div className="form-help">O ficheiro é enviado para um bucket privado do Supabase e processado por um serviço cloud. Não é necessário instalar Docker, MariaDB ou Python.</div></div><button className="button button-primary" disabled={!backupFile || Boolean(backupUpload?.active)} onClick={()=>registerBackup(backupFile)}>{backupUpload?.active?'A enviar…':'Enviar e iniciar importação online'}</button>
      {backupUpload&&<div className="backup-upload-status" role="status" aria-live="polite">
        <div className="backup-upload-top"><strong>{backupUpload.stage}</strong><span>{backupUpload.percent}%</span></div>
        <div className="backup-upload-track"><div className="backup-upload-fill" style={{width:`${backupUpload.percent}%`}}/></div>
        <small>{backupUpload.fileName} · {(backupUpload.loaded/1024/1024).toFixed(1)} MB de {(backupUpload.total/1024/1024).toFixed(1)} MB</small>
      </div>}</div><div className="panel"><div className="panel-heading"><div><h2>Histórico de ficheiros verificados</h2><p>O histórico local é apenas uma referência visual. Consulte o estado definitivo na tabela de trabalhos do Supabase.</p></div><ClipboardList size={18}/></div>{table(['FICHEIRO','LOJA','TAMANHO','SHA-256','ESTADO'],(data.imports||[]).map(x=><tr key={x.id}><td><strong>{x.fileName}</strong></td><td>{rowStore(x.storeId)}</td><td>{(x.size/1024/1024).toFixed(2)} MB</td><td className="sku">{x.sha256==='Calculado na nuvem'?'Calculado na nuvem':x.sha256.slice(0,16)+'…'}</td><td><span className="stock-status low">{x.status||"Em processamento"}</span></td></tr>))}</div><div className="panel"><h2>Processamento online</h2><p className="form-help">Os backups são enviados para armazenamento privado. O serviço cloud faz a restauração e o staging; os dados só entram nos relatórios após classificação e reconciliação.</p><p className="form-help">Os dados em staging preservam a origem e não são contabilizados automaticamente como vendas ou despesas até que os tipos de documento, estados e movimentos sejam validados.</p></div></>
    if(active==='Perdas')return <>{pageHeader('Perdas e quebras','Registe perdas físicas de mercadoria e acompanhe o respetivo custo de aquisição.','Registar perda',()=>openModal('loss'))}{storeFilter}<div className="stats-grid"><article className="stat-card"><div className="stat-label">Custo total das perdas</div><div className="stat-value">{money((data.losses||[]).filter(x=>visibleStore==='all'||x.storeId===visibleStore).reduce((a,x)=>a+num(x.total),0))}</div></article><article className="stat-card"><div className="stat-label">Ocorrências</div><div className="stat-value">{(data.losses||[]).filter(x=>visibleStore==='all'||x.storeId===visibleStore).length}</div></article></div><div className="panel">{table(['DATA','PRODUTO','QUANTIDADE','CUSTO UNITÁRIO','CUSTO DA PERDA','MOTIVO','LOJA'],(data.losses||[]).filter(x=>visibleStore==='all'||x.storeId===visibleStore).map(x=><tr key={x.id}><td>{dateLabel(x.date)}</td><td><strong>{x.productName}</strong></td><td>{x.quantity} {x.unit}</td><td>{money(x.unitCost)}</td><td><strong className="text-danger">{money(x.total)}</strong></td><td>{x.reason}</td><td>{rowStore(x.storeId)}</td></tr>))}</div></>
    if(active==='Créditos de funcionários')return <>{pageHeader('Créditos de funcionários','Controlo de créditos em produtos e dinheiro, com desconto na folha salarial.','Crédito em produtos',()=>openModal('credit'))}{storeFilter}<div className="panel-heading"><button className="button button-outline" onClick={()=>openModal('moneyCredit')}>+ Registar crédito em dinheiro</button></div><div className="panel">{table(['FUNCIONÁRIO','PRODUTO','DATA','VALOR','PAGO','SALDO','LOJA','AÇÃO'],scoped(data.credits).map(c=><tr key={c.id}><td><strong>{c.employeeName}</strong></td><td>{c.productName} · {c.quantity} {c.unit}</td><td>{dateLabel(c.date)}</td><td>{money(c.total)}</td><td>{money(c.paid)}</td><td><strong className={c.total-c.paid>0?'text-danger':'text-success'}>{money(c.total-c.paid)}</strong></td><td>{rowStore(c.storeId)}</td><td><button className="row-action" disabled={c.paid>=c.total} onClick={()=>payCredit(c)}> <Wallet size={14}/> Receber</button></td></tr>))}</div><div className="panel">{table(['FUNCIONÁRIO','TIPO','DATA','VALOR','PAGO','SALDO','LOJA','AÇÃO'],(data.moneyCredits||[]).filter(c=>visibleStore==='all'||c.storeId===visibleStore).map(c=><tr key={c.id}><td><strong>{c.employeeName}</strong></td><td>Dinheiro</td><td>{dateLabel(c.date)}</td><td>{money(c.total)}</td><td>{money(c.paid)}</td><td><strong className={c.total-c.paid>0?'text-danger':'text-success'}>{money(c.total-c.paid)}</strong></td><td>{rowStore(c.storeId)}</td><td><button className="row-action" disabled={c.paid>=c.total} onClick={()=>payMoneyCredit(c)}>Receber</button></td></tr>))}</div></>
    if(active==='Despesas')return <>{pageHeader('Despesas','Registe e classifique os custos operacionais da empresa.','Nova despesa',()=>openModal('expense'))}{storeFilter}<div className="panel">{table(['DATA','DESCRIÇÃO','CATEGORIA','PAGAMENTO','VALOR','LOJA'],scoped(data.expenses).map(e=><tr key={e.id}><td>{dateLabel(e.date)}</td><td><strong>{e.description}</strong></td><td>{e.category}</td><td>{e.payment}</td><td>{money(e.amount)}</td><td>{rowStore(e.storeId)}</td></tr>))}</div></>
    if(active==='Caixa')return <>{pageHeader('Gestão de caixa','Registe aberturas, reforços, saídas e fechos de caixa.','Novo movimento',()=>openModal('cash'))}{storeFilter}<div className="panel">{table(['DATA','TIPO','VALOR','LOJA','OBSERVAÇÃO'],scoped(data.cash).map(c=><tr key={c.id}><td>{dateLabel(c.date)}</td><td>{c.type}</td><td><strong>{money(c.amount)}</strong></td><td>{rowStore(c.storeId)}</td><td>{c.note||'—'}</td></tr>))}</div></>
    if(active==='Transferências') return <>{pageHeader('Transferências entre lojas','Movimente mercadorias entre unidades com atualização simultânea do stock.','Nova transferência',()=>openModal('transfer'))}<div className="panel">{table(['DATA','PRODUTO','QUANTIDADE','ORIGEM','DESTINO','ESTADO'], data.transfers.map(t => (<tr key={t.id}><td>{dateLabel(t.date)}</td><td>{t.productName}</td><td>{t.quantity} {t.unit}</td><td>{storeName(t.from)}</td><td>{storeName(t.to)}</td><td><span className="stock-status ok">{t.status}</span></td></tr>)))}</div></>
    if(active==='Relatórios'){ const start=periodStart(reportPeriod); const startMonth=`${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,'0')}`; const payrollPeriodMatches=p=>reportPeriod==='Anual'?p.period.startsWith(String(start.getFullYear())):reportPeriod==='Mensal'?p.period===startMonth:false; const inPeriod=x=>new Date(x.date||x.created_at||0)>=start; const reportSales=scoped(data.sales).filter(inPeriod); const reportExpenses=scoped(data.expenses).filter(inPeriod); const reportPayrolls=(data.payrolls||[]).filter(p=>(visibleStore==='all'||p.storeId===visibleStore)&&payrollPeriodMatches(p)); const totalPayroll=reportPayrolls.reduce((a,p)=>a+num(p.gross),0); const totalLosses=(data.losses||[]).filter(inPeriod).filter(x=>visibleStore==='all'||x.storeId===visibleStore).reduce((a,x)=>a+num(x.total),0); const totalSales=reportSales.reduce((a,x)=>a+num(x.total),0); const totalExpenses=reportExpenses.reduce((a,x)=>a+num(x.amount),0); const yearNow=new Date().getFullYear(); const monthlyTrend=Array.from({length:12},(_,i)=>{const key=`${yearNow}-${String(i+1).padStart(2,'0')}`;return {month:new Date(yearNow,i,1).toLocaleDateString('pt-AO',{month:'short'}),sales:scoped(data.sales).filter(x=>(x.date||'').slice(0,7)===key).reduce((a,x)=>a+num(x.total),0),expenses:scoped(data.expenses).filter(x=>(x.date||'').slice(0,7)===key).reduce((a,x)=>a+num(x.amount),0),purchases:scoped(data.purchases).filter(x=>(x.date||'').slice(0,7)===key).reduce((a,x)=>a+num(x.total),0),payroll:(data.payrolls||[]).filter(x=>(visibleStore==='all'||x.storeId===visibleStore)&&x.period===key).reduce((a,x)=>a+num(x.gross),0),losses:(data.losses||[]).filter(x=>(visibleStore==='all'||x.storeId===visibleStore)&&(x.date||'').slice(0,7)===key).reduce((a,x)=>a+num(x.total),0)}}); return <>{pageHeader('Relatórios e desempenho',`Indicadores do período ${reportPeriod.toLowerCase()} seleccionado.`,'Exportar vendas',()=>exportCSV(`mena-zh-vendas-${reportPeriod.toLowerCase()}.csv`,[['Número','Data','Produto','Quantidade','Total','Pagamento','Loja'],...reportSales.map(x=>[x.number,x.date,x.productName,x.quantity,x.total,x.payment,storeName(x.storeId)])]))}{storeFilter}<div className="filter-row"><label>Período do relatório<select className="select-control" value={reportPeriod} onChange={e=>setReportPeriod(e.target.value)}>{['Diário','Semanal','Mensal','Anual'].map(x=><option key={x}>{x}</option>)}</select></label><span className="store-hint">Desde {start.toLocaleDateString('pt-AO')}</span></div><div className="stats-grid"><article className="stat-card"><div className="stat-label">Vendas do período</div><div className="stat-value">{money(totalSales)}</div></article><article className="stat-card"><div className="stat-label">Despesas do período</div><div className="stat-value">{money(totalExpenses)}</div></article><article className="stat-card"><div className="stat-label">Folha salarial bruta</div><div className="stat-value">{money(totalPayroll)}</div></article><article className="stat-card"><div className="stat-label">Perdas registadas</div><div className="stat-value">{money(totalLosses)}</div></article><article className="stat-card"><div className="stat-label">Saldo parcial</div><div className="stat-value">{money(totalSales-totalExpenses-totalPayroll-totalLosses)}</div></article><article className="stat-card"><div className="stat-label">Operações de venda</div><div className="stat-value">{reportSales.length}</div></article></div><div className="panel"><div className="panel-heading"><div><h2>Evolução financeira mensal</h2><p>Comparação entre vendas, compras, despesas e folha salarial registadas no ano corrente.</p></div><TrendingUp size={18}/></div><div style={{width:'100%',height:290}}><ResponsiveContainer><BarChart data={monthlyTrend} margin={{top:12,right:12,left:8,bottom:4}}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="month"/><YAxis/><Tooltip formatter={v=>money(v)}/><Legend/><Bar dataKey="sales" name="Vendas" fill="#28743D" radius={[4,4,0,0]}/><Bar dataKey="purchases" name="Compras" fill="#F28C18" radius={[4,4,0,0]}/><Bar dataKey="expenses" name="Despesas" fill="#8A98A0" radius={[4,4,0,0]}/><Bar dataKey="payroll" name="Payroll bruto" fill="#6B7BD1" radius={[4,4,0,0]}/><Bar dataKey="losses" name="Perdas" fill="#C94B45" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></div></div><div className="panel">{table(['LOJA','VENDAS','DESPESAS','SALDO PARCIAL','VENDAS REGISTADAS'],data.stores.filter(st=>visibleStore==='all'||st.id===visibleStore).map(st=>{const sv=reportSales.filter(x=>x.storeId===st.id).reduce((a,x)=>a+num(x.total),0);const ex=reportExpenses.filter(x=>x.storeId===st.id).reduce((a,x)=>a+num(x.amount),0);return <tr key={st.id}><td><strong>{st.name}</strong></td><td>{money(sv)}</td><td>{money(ex)}</td><td>{money(sv-ex-(data.payrolls||[]).filter(p=>p.storeId===st.id&&payrollPeriodMatches(p)).reduce((a,p)=>a+num(p.gross),0)-(data.losses||[]).filter(x=>x.storeId===st.id&&inPeriod(x)).reduce((a,x)=>a+num(x.total),0))}</td><td>{reportSales.filter(x=>x.storeId===st.id).length}</td></tr>}))}</div><div className="panel">{table(['DATA','VENDA','PRODUTOS','TOTAL','PAGAMENTO','LOJA'],reportSales.map(x=><tr key={x.id}><td>{dateLabel(x.date)}</td><td>{x.number}</td><td>{x.productName}</td><td><strong>{money(x.total)}</strong></td><td>{x.payment}</td><td>{storeName(x.storeId)}</td></tr>))}</div></>}
    if(active==='Auditoria')return <>{pageHeader('Auditoria','Histórico das operações realizadas nesta instalação.')}<div className="panel">{table(['DATA','UTILIZADOR','AÇÃO','DETALHES','LOJA'],data.audit.map(a=><tr key={a.id}><td>{dateLabel(a.date)}</td><td>{a.actor}</td><td><strong>{a.action}</strong></td><td>{a.detail}</td><td>{a.storeId?storeName(a.storeId):'Empresa'}</td></tr>))}</div></>
    if(active==='Definições')return <>{pageHeader('Definições da empresa','Configure as lojas, perfil de demonstração e os dados desta instalação.')}<div className="panel settings-panel"><div className="panel-heading"><div><h2>Identificação das lojas</h2><p>Os nomes podem ser alterados quando forem confirmados pela empresa.</p></div><Building2 size={19}/></div>{data.stores.map((s,i)=><div className="settings-store" key={s.id}><div className="store-symbol"><Store size={18}/></div><label>Nome da loja<input value={s.name} onChange={e=>setData(old=>({...old,stores:old.stores.map(x=>x.id===s.id?{...x,name:e.target.value}:x)}))}/></label><label>Gerente<input value={s.manager} onChange={e=>setData(old=>({...old,stores:old.stores.map(x=>x.id===s.id?{...x,manager:e.target.value}:x)}))}/></label></div>)}<div className="settings-divider"/><h2>Conta autenticada</h2><p className="form-help">Acesso validado pelo Supabase Auth. Conta actual: {authUser?.email || '—'}. As contas e funções são administradas no Supabase, em Authentication e public.profiles. Ao abrir noutro navegador, entre com o mesmo e-mail e palavra-passe; não crie uma segunda conta.</p><div className="settings-divider"/><div className="settings-actions"><button className="button button-outline" onClick={()=>{if(confirm('Apagar todos os dados locais desta demonstração?')){localStorage.removeItem('mena-zh-data');location.reload()}}}><Trash2 size={15}/> Limpar dados locais</button><button className="button button-primary" onClick={()=>{const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='mena-zh-backup.json';a.click();URL.revokeObjectURL(url);setToast('Cópia de segurança exportada.')}}><Download size={15}/> Exportar cópia de segurança</button></div></div></>
    return <>{pageHeader(active,'Área de gestão da Mena ZH.')}<div className="panel empty-state"><Activity size={30}/><strong>Área preparada</strong><span>Selecione uma operação no menu para continuar.</span></div></>
  }

  const modalTitle = {product:editing?'Editar produto':'Cadastrar produto',employee:editing?'Editar funcionário':'Cadastrar funcionário',sale:'Registar venda',purchase:'Registar compra / entrada',expense:'Registar despesa',credit:'Retirada de produto por funcionário',transfer:'Transferir mercadoria entre lojas',cash:'Registar movimento de caixa',stock:'Ajustar stock',moneyCredit:'Registar crédito em dinheiro',loss:'Registar perda de mercadoria'}[modal]
  const storeField = <label>Loja<select value={form.storeId||activeStore} onChange={e=>setField('storeId',e.target.value)}>{data.stores.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>
  const productField = <label>Produto<select value={form.productId||''} onChange={e=>setField('productId',e.target.value)}><option value="">Selecione um produto</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
  const quantityField = <label>Quantidade<input type="number" min="0.001" step="0.001" value={form.quantity||''} onChange={e=>setField('quantity',e.target.value)} placeholder="0" required/></label>
  const moneyField = (key,label,placeholder='0') => <label>{label} (Kz)<input type="number" min="0" step="1" value={form[key]??''} onChange={e=>setField(key,e.target.value)} placeholder={placeholder}/></label>
  const renderModal = () => {
    if(!modal)return null
    let fields=null
    if(modal==='product')fields=<><label>Nome do produto<input autoFocus value={form.name||''} onChange={e=>setField('name',e.target.value)} placeholder="Ex.: Arroz agulha 25 kg"/></label><div className="form-grid"><label>Código / SKU<input value={form.sku||''} onChange={e=>setField('sku',e.target.value)} placeholder="ALM-0001"/></label><label>Código de barras<input value={form.barcode||''} onChange={e=>setField('barcode',e.target.value)} placeholder="Opcional"/></label><label>Categoria<select value={form.category||'Alimentos'} onChange={e=>setField('category',e.target.value)}>{['Alimentos','Bebidas','Detergentes','Higiene','Congelados','Outros'].map(x=><option key={x}>{x}</option>)}</select></label><label>Unidade base<select value={form.unit||'Unidade'} onChange={e=>setField('unit',e.target.value)}>{UNITS.map(x=><option key={x}>{x}</option>)}</select></label>{moneyField('cost','Custo de aquisição')}{moneyField('price','Preço de venda')}{moneyField('min','Stock mínimo')}</div><label className="check-line"><input type="checkbox" checked={!!form.expiry} onChange={e=>setField('expiry',e.target.checked)}/> Controlar validade e lotes</label></>
    if(modal==='employee')fields=<><label>Nome completo<input autoFocus value={form.name||''} onChange={e=>setField('name',e.target.value)} placeholder="Nome do funcionário"/></label><div className="form-grid"><label>Função<select value={form.role||'Vendedor'} onChange={e=>setField('role',e.target.value)}>{['Gerente de vendas','Vendedor','Caixa','Responsável de stock','Financeiro'].map(x=><option key={x}>{x}</option>)}</select></label>{storeField}<label>Telefone<input value={form.phone||''} onChange={e=>setField('phone',e.target.value)} placeholder="+244 ..."/></label>{moneyField('salaryBase','Salário-base mensal')}</div><label>Fotografia de perfil<input type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];if(!f)return;const r=new FileReader();r.onload=()=>setField('photo',r.result);r.readAsDataURL(f)}}/></label>{form.photo&&<img src={form.photo} alt="Pré-visualização do perfil" className="profile-preview"/>}<label>{editing?'Nova palavra-passe (opcional)':'Palavra-passe inicial'}<input type="password" value={form.password||''} onChange={e=>setField('password',e.target.value)} placeholder={editing?'Deixe vazio para manter a actual':'Mínimo de 6 caracteres'}/></label><p className="form-help">O administrador define a palavra-passe inicial. O funcionário poderá alterá-la numa etapa posterior.</p></>
    if(modal==='sale')fields=<>{storeField}<div className="form-grid">{productField}{quantityField}</div><button type="button" className="button button-outline" onClick={()=>{const p=productById(form.productId),q=num(form.quantity);if(!p||q<=0)return setToast('Selecione um produto e quantidade.');const cart=form.cart||[];const current=cart.filter(i=>i.productId===p.id).reduce((n,i)=>n+num(i.quantity),0);if(stockFor(p,form.storeId||activeStore)<current+q)return setToast('Stock insuficiente para esta quantidade.');setField('cart',[...cart,{productId:p.id,productName:p.name,quantity:q,unit:p.unit,unitPrice:p.price}]);setField('quantity','')}}><Plus size={15}/> Adicionar artigo à venda</button>{(form.cart||[]).length>0&&<div className="cart-list">{form.cart.map((item,index)=><div className="cart-line" key={`${item.productId}-${index}`}><span>{item.productName}<small>{item.quantity} {item.unit} × {money(item.unitPrice)}</small></span><strong>{money(item.quantity*item.unitPrice)}</strong><button type="button" onClick={()=>setField('cart',form.cart.filter((_,i)=>i!==index))}><X size={14}/></button></div>)}</div>}<label>Meio de pagamento<select value={form.payment||'Dinheiro'} onChange={e=>setField('payment',e.target.value)}>{PAYMENTS.map(x=><option key={x}>{x}</option>)}</select></label><label>Referência / observação<input value={form.reference||''} onChange={e=>setField('reference',e.target.value)} placeholder="Opcional"/></label><div className="form-total">Total da venda <strong>{money((form.cart||[]).reduce((n,i)=>n+i.quantity*i.unitPrice,0))}</strong></div></>
    if(modal==='purchase')fields=<>{storeField}{productField}<div className="form-grid">{quantityField}{moneyField('unitCost','Custo unitário',productById(form.productId)?.cost||'Custo')}</div><label>Fornecedor<input value={form.supplier||''} onChange={e=>setField('supplier',e.target.value)} placeholder="Nome do fornecedor"/></label><div className="form-grid"><label>Lote<input value={form.lot||''} onChange={e=>setField('lot',e.target.value)} placeholder="Código do lote"/></label><label>Validade<input type="date" value={form.expiryDate||''} onChange={e=>setField('expiryDate',e.target.value)}/></label></div>{form.productId&&<div className="form-total">Total da compra <strong>{money(num(form.quantity)*num(form.unitCost??productById(form.productId)?.cost))}</strong></div>}</>
    if(modal==='expense')fields=<>{storeField}<label>Descrição<input autoFocus value={form.description||''} onChange={e=>setField('description',e.target.value)} placeholder="Ex.: Energia, transporte, renda..."/></label><div className="form-grid"><label>Categoria<select value={form.category||'Outros'} onChange={e=>setField('category',e.target.value)}>{['Renda','Energia','Água','Transporte','Salários','Manutenção','Comunicação','Outros'].map(x=><option key={x}>{x}</option>)}</select></label>{moneyField('amount','Valor')}</div><label>Meio de pagamento<select value={form.payment||'Dinheiro'} onChange={e=>setField('payment',e.target.value)}>{PAYMENTS.map(x=><option key={x}>{x}</option>)}</select></label></>
    if(modal==='loss')fields=<>{storeField}{productField}{quantityField}<label>Motivo da perda<input value={form.note||''} onChange={e=>setField('note',e.target.value)} placeholder="Quebra, validade, deterioração, extravio..."/></label><p className="form-help">O custo da perda é calculado pelo custo de aquisição registado no produto e a quantidade reduz o stock da loja.</p></>
    if(modal==='moneyCredit')fields=<>{storeField}<label>Funcionário<select value={form.employeeId||''} onChange={e=>setField('employeeId',e.target.value)}><option value="">Selecione funcionário</option>{data.employees.filter(e=>e.active).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>{moneyField('amount','Valor entregue em dinheiro')}<label>Motivo / autorização<input value={form.note||''} onChange={e=>setField('note',e.target.value)} placeholder="Adiantamento, empréstimo..."/></label></>
    if(modal==='credit')fields=<>{storeField}<label>Funcionário<select value={form.employeeId||''} onChange={e=>setField('employeeId',e.target.value)}><option value="">Selecione funcionário</option>{data.employees.filter(e=>e.active).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label>{productField}<div className="form-grid">{quantityField}{moneyField('unitPrice','Preço unitário',productById(form.productId)?.price||'Preço do produto')}</div><label>Observação<input value={form.note||''} onChange={e=>setField('note',e.target.value)} placeholder="Autorização / motivo"/></label>{form.productId&&<div className="form-total">Total do crédito <strong>{money(num(form.quantity)*num(form.unitPrice??productById(form.productId)?.price))}</strong></div>}</>
    if(modal==='transfer')fields=<><label>Loja de origem<select value={form.fromStore||'store-1'} onChange={e=>setField('fromStore',e.target.value)}>{data.stores.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label><label>Loja de destino<select value={form.toStore||'store-2'} onChange={e=>setField('toStore',e.target.value)}>{data.stores.map(s=><option value={s.id} key={s.id}>{s.name}</option>)}</select></label>{productField}{quantityField}<p className="form-help">A transferência atualiza o stock de origem e destino de forma conjunta nesta demonstração.</p></>
    if(modal==='cash')fields=<>{storeField}<label>Tipo de movimento<select value={form.type||'Abertura de caixa'} onChange={e=>setField('type',e.target.value)}>{['Abertura de caixa','Reforço','Retirada','Fecho de caixa'].map(x=><option key={x}>{x}</option>)}</select></label>{moneyField('amount','Valor')}<label>Observação<input value={form.note||''} onChange={e=>setField('note',e.target.value)} placeholder="Opcional"/></label></>
    if(modal==='stock')fields=<>{storeField}{productField}<div className="form-grid"><label>Tipo<select value={form.direction||'in'} onChange={e=>setField('direction',e.target.value)}><option value="in">Entrada / correção positiva</option><option value="out">Saída / correção negativa</option></select></label>{quantityField}</div><label>Motivo<input value={form.note||''} onChange={e=>setField('note',e.target.value)} placeholder="Inventário, quebra, acerto..."/></label></>
    return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)closeModal()}}><div className="modal modal-large"><div className="modal-head"><div><div className="eyebrow">MENA ZH · OPERAÇÃO</div><h2>{modalTitle}</h2><p>Os dados serão guardados nesta instalação.</p></div><button className="icon-button" onClick={closeModal}><X size={19}/></button></div><div className="modal-body">{fields}</div><div className="modal-footer"><button className="button button-light" onClick={closeModal}>Cancelar</button><button className="button button-primary" onClick={addGeneric}><Check size={16}/> Guardar registo</button></div></div></div>
  }

  const sidebar = <><div className="brand"><img src="/mena-zh-logo.png" alt="Mena ZH"/><div><strong>MENA ZH</strong><span>GESTÃO COMERCIAL</span></div></div><div className="company-chip"><Building2 size={16}/><span>Administração central</span></div>{NAV.map(group=>{const allowed=group.items.filter(([label])=>canAccessPage(userRole,label));return allowed.length>0?<div className="nav-group" key={group.section}><div className="nav-label">{group.section}</div>{allowed.map(([label,Icon])=><button key={label} className={`nav-item ${active===label?'selected':''}`} onClick={()=>navTo(label)}><Icon size={18}/><span>{label}</span>{label==='Créditos de funcionários'&&data.credits.some(c=>c.total>c.paid)&&<i className="nav-dot"/>}</button>)}</div>:null})}<div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><Activity size={17}/></div><strong>Centro de controlo</strong><p>Uma visão integrada das operações das duas lojas.</p></div><div className="version">Mena ZH · Gestão Empresarial · v2.0</div></div></>

  const signIn = async e => {
    e?.preventDefault?.()
    setLoginError('')
    if (!supabase || !isSupabaseConfigured) {
      setLoginError('Supabase não está configurado. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY na Vercel.')
      return
    }
    if (!authEmail.trim() || !authPassword) {
      setLoginError('Introduza o e-mail e a palavra-passe da conta criada no Supabase.')
      return
    }
    setAuthLoading(true)
    const { error } = await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword })
    if (error) {
      setAuthLoading(false)
      setLoginError(error.message === 'Invalid login credentials' ? 'E-mail ou palavra-passe incorrectos. Utilize a conta já criada em Supabase → Authentication → Users.' : error.message)
    }
  }

  if (authLoading && !authUser) {
    return <div className="auth-shell"><div className="auth-card"><img src="/mena-zh-logo.png" alt="MENA ZH" className="auth-logo"/><h1>A verificar sessão…</h1><p>A confirmar o acesso seguro ao Supabase.</p></div></div>
  }
  if(!authUser) {
    return <div className="auth-shell"><div className="auth-card">
      <img src="/mena-zh-logo.png" alt="MENA ZH" className="auth-logo"/>
      <div className="eyebrow">GESTÃO COMERCIAL</div>
      <form onSubmit={signIn}>
        <h1>Entrar no MENA ZH</h1>
        <p>Utilize a conta que já criou em Supabase → Authentication → Users. Ao mudar de navegador, basta iniciar sessão com a mesma conta.</p>
        <label>E-mail da conta<input type="email" autoComplete="username" required value={authEmail} onChange={e=>setAuthEmail(e.target.value)} placeholder="admin@empresa.com"/></label>
        <label>Palavra-passe<input type="password" autoComplete="current-password" required value={authPassword} onChange={e=>setAuthPassword(e.target.value)}/></label>
        <button className="button button-primary auth-submit" type="submit" disabled={authLoading}>{authLoading?'A entrar…':'Entrar na plataforma'}</button>
      </form>
      {loginError&&<p className="auth-error">{loginError}</p>}
      <div className="auth-foot">MENA ZH · Autenticação segura Supabase</div>
    </div></div>
  }

  return <div className="app-shell"><div className={`mobile-backdrop ${mobileOpen?'visible':''}`} onClick={()=>setMobileOpen(false)}/><aside className={`sidebar ${mobileOpen?'sidebar-open':''}`}>{sidebar}</aside><main className="main-area"><header className="topbar"><div className="top-left"><button className="icon-button mobile-menu" onClick={()=>setMobileOpen(true)} aria-label="Abrir menu"><Menu size={20}/></button><div className="breadcrumb">Mena ZH <span>/</span> <b>{active}</b></div></div><div className="top-actions"><div className="mode-pill"><span/> Supabase · sessão segura</div><button className="icon-button" title="Notificações" onClick={()=>navTo('Stock')}><Bell size={18}/>{products.some(p=>data.stores.some(s=>stockFor(p,s.id)<=p.min))&&<i/>}</button><div className="user-chip">{authUser?.photo?<img className="header-avatar" src={authUser.photo} alt=""/>:<div className="avatar">{(authUser?.name||'U').split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase()}</div>}<div><strong>{authUser?.name || 'Utilizador'}</strong><span>{ROLE_LABELS[userRole] || 'Utilizador'} · {userRole==='admin'?'Todas as lojas':storeName(userStore)}</span></div><button className="icon-button" title="Terminar sessão" onClick={async()=>{await supabase?.auth.signOut();setAuthUser(null);setAuthPassword('');setActive('Visão geral')}}><LogOut size={17}/></button></div></div></header><div className="content">{active==='Definições'&&<div className="demo-banner"><AlertTriangle size={18}/><div><strong>Estado da integração</strong><span>A ligação ao Supabase e a sincronização multiutilizador devem ser verificadas antes da utilização operacional. A configuração das variáveis na Vercel, por si só, não activa a sincronização.</span></div></div>}{renderPage()}<footer className="footer"><span>© {new Date().getFullYear()} Mena ZH · Sistema Integrado de Gestão Comercial</span><span>AOA · Kwanza</span></footer></div></main>{renderModal()}{toast&&<div className="toast"><CheckCircle2 size={17}/>{toast}</div>}</div>
}
export default App
