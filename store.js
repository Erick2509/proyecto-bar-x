/* ===== FIREBASE STORE ===== */
const Store = (() => {
  const state = { users:[], categories:[], products:[], sales:[], movements:[], expenses:[], cashSessions:[], jornadas:[], cashMovements:[], audits:[], currentUser:null, cart:[], discountPolicy:{known:false,enabled:false} };
  const refs = {};
  const mutationLocks = new Set();
  async function guarded(key, fn){ if(resetRunning&&key!=='resetSystem')return{ok:false,error:'El reinicio está en curso'}; if(mutationLocks.has(key)) return {ok:false,error:'Esta operación ya se está procesando'}; mutationLocks.add(key); try{return await fn();}finally{mutationLocks.delete(key);} }
  const limaClock=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  const limaDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'});
  const limaParts = () => {
    const parts = limaClock.formatToParts(new Date());
    const x=Object.fromEntries(parts.map(p=>[p.type,p.value])); return {fecha:`${x.year}-${x.month}-${x.day}`,hora:`${x.hour}:${x.minute}:${x.second}`};
  };
  const clean = o => JSON.parse(JSON.stringify(o));
  const docId = () => db.collection('_ids').doc().id;
  const isActive = u => String(u?.estado || '').toLowerCase() === 'activo';
  const normalizeUser = u => ({
    ...u,
    nombres: String(u?.nombres || u?.nombre || '').trim(),
    apellidos: String(u?.apellidos || u?.apellido || '').trim(),
    estado: isActive(u) ? 'Activo' : (u?.estado || 'Inactivo')
  });
  function getCategory(id){return state.categories.find(x=>x.id===id)}
  function getProduct(id){return state.products.find(x=>x.id===id)}
  function getUser(id){return state.users.find(x=>x.id===id)}
  function stockStatus(p){return p.stock<=0?'agotado':p.stock<=p.stockMinimo?'bajo':'normal'}
  function lowStockProducts(){return state.products.filter(p=>p.estado==='Activo'&&p.stock<=p.stockMinimo)}
  // ===== OPTIMIZACIÓN FIRESTORE v30 =====
  // Solo mantenemos listeners en datos que realmente necesitan tiempo real. Los historiales
  // se consultan bajo demanda y con límites para evitar descargar toda la base en cada inicio.
  const loadedAt = {};
  // Evita consultas duplicadas cuando dos pantallas requieren el mismo rango.
  const pendingFetches = new Map();
  let fetchGeneration=0, resetRunning=false;
  let coreLoadedFor = null;
  let liveBusinessDate = null;
  // v30: se retiró el monitor local anterior. trackUsage queda como no-op por compatibilidad interna.
  function usageDate(){ return limaParts().fecha; }
  function trackUsage(){ /* intencionalmente vacío */ }
  function normalizeDocs(name,snap){ return snap.docs.map(d=>name==='users'?normalizeUser({id:d.id,...d.data()}):({id:d.id,...d.data()})); }
  function replaceState(name,docs){ state[name]=docs; }
  function mergeState(name,docs){ const m=new Map(state[name].map(x=>[x.id,x])); docs.forEach(x=>m.set(x.id,x)); state[name]=[...m.values()]; }
  function listenScoped(key,name,source,{replace=false,predicate=null}={}){
    refs[key]?.();
    const generation=fetchGeneration;
    return new Promise(resolve=>{
      let first=true;
      refs[key]=source.onSnapshot(snap=>{
        if(generation!==fetchGeneration){resolve({ok:false,error:'La sesión cambió'});return;}
        const docs=normalizeDocs(name,snap);
        // En el primer snapshot se cobra por cada documento devuelto; después, por cada cambio.
        const readCount=first?Math.max(1,snap.size):snap.docChanges().length; trackUsage('reads',readCount, first?docs:snap.docChanges().map(c=>({id:c.doc.id,...c.doc.data()})));
        if(replace)replaceState(name,docs);
        else if(predicate){ state[name]=state[name].filter(x=>!predicate(x)); mergeState(name,docs); }
        else mergeState(name,docs);
        first=false; resolve({ok:true});
        if(name==='products'){try{if(typeof Pages!=='undefined')Pages.syncProductPromotions?.();}catch(e){console.warn('Promociones:',e);}}
        if(Auth?.isLoggedIn?.() && Router?.current) App?.requestRefresh?.(name);
      },err=>{ console.error('Firestore '+name+':',err); try{Toast.show('Error cargando '+name+': '+(err.message||err),'error')}catch(_){} if(generation===fetchGeneration)delete refs[key];resolve({ok:false,code:err.code,error:err.message||'No se pudo cargar '+name}); });
    });
  }
  async function fetchInto(name,source,{replace=false,cacheKey=null,ttl=300000,predicate=null,serverOnly=false}={}){
    const key=cacheKey||name,now=Date.now();
    if(!serverOnly && loadedAt[key] && now-loadedAt[key]<ttl) return {ok:true,cached:true};
    const pendingKey=key+(serverOnly?':server':'');
    if(pendingFetches.has(pendingKey))return pendingFetches.get(pendingKey);
    const generation=fetchGeneration;
    const request=(async()=>{
      try{
        // El cierre exige datos confirmados por Firestore, no resultados de caché offline.
        const snap=await (serverOnly?source.get({source:'server'}):source.get());
        if(generation!==fetchGeneration)return{ok:false,error:'La sesión cambió durante la consulta'};
        if(serverOnly&&(snap.metadata?.hasPendingWrites||snap.metadata?.fromCache))throw Error('Hay cambios sin confirmar. Espera que Firebase sincronice y vuelve a intentar.');
        const docs=normalizeDocs(name,snap);trackUsage('reads',Math.max(1,snap.size),docs);
        if(replace)replaceState(name,docs);
        else if(predicate){state[name]=state[name].filter(x=>!predicate(x));mergeState(name,docs);}
        else mergeState(name,docs);
        if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)return{ok:false,error:'Datos locales sin confirmar; revisa la conexión.'};
        loadedAt[key]=Date.now();return{ok:true,count:docs.length};
      }catch(e){console.error('Carga '+name,e);return{ok:false,code:e.code,error:e.message};}
    })();
    pendingFetches.set(pendingKey,request);
    try{return await request;}finally{if(pendingFetches.get(pendingKey)===request)pendingFetches.delete(pendingKey);}
  }
  function daysAgo(n){ const d=new Date(); d.setDate(d.getDate()-n); return limaDate.format(d); }
  function monthStart(){ return usageDate().slice(0,7)+'-01'; }
  function validDateRange(desde,hasta){
    desde=String(desde||''); hasta=String(hasta||'');
    return /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && desde<=hasta;
  }
  function datesInRange(desde,hasta,maxDays=366){
    if(!validDateRange(desde,hasta))return[];
    const out=[], start=new Date(desde+'T12:00:00Z'), end=new Date(hasta+'T12:00:00Z'), d=new Date(start);
    for(;d<=end && out.length<maxDays;d.setUTCDate(d.getUTCDate()+1))out.push(d.toISOString().slice(0,10));
    return d<=end?[]:out;
  }
  function getSalePayments(sale){
    const allowed=['Efectivo','Yape','Plin','Tarjeta'];
    const pagos=Array.isArray(sale?.pagos)?sale.pagos
      .map(p=>({metodo:String(p?.metodo||''),monto:+Number(p?.monto||0).toFixed(2)}))
      .filter(p=>allowed.includes(p.metodo)&&Number.isFinite(p.monto)&&p.monto>0):[];
    if(pagos.length)return pagos;
    const metodo=String(sale?.metodoPago||'');
    const total=+Number(sale?.total||0).toFixed(2);
    return allowed.includes(metodo)&&total>0?[{metodo,monto:total}]:[];
  }
  function paymentTotals(sales){
    const out={Efectivo:0,Yape:0,Plin:0,Tarjeta:0};
    (sales||[]).forEach(s=>getSalePayments(s).forEach(p=>{out[p.metodo]=+(out[p.metodo]+Number(p.monto||0)).toFixed(2)}));
    return out;
  }
  // V56: resumen único. Fondo inicial y gastos no forman parte de las ventas.
  const money=n=>Number.isFinite(Number(n))?Math.round(Number(n)*100)/100:0;
  function journeyFinancialSummary(j,sales=[],expenses=[]){
    const valid=sales.filter(v=>v.estado!=='Anulada');
    const calc=paymentTotals(valid),closed=j?.estado==='Cerrada';
    const saved=(field,fallback)=>closed&&j[field]!=null&&Number.isFinite(Number(j[field]))?money(j[field]):money(fallback);
    const pay={Efectivo:saved('efectivoVentas',calc.Efectivo),Yape:saved('yapeVentas',calc.Yape),Plin:saved('plinVentas',calc.Plin),Tarjeta:saved('tarjetaVentas',calc.Tarjeta)};
    const initial=money(j?.montoInicial||0);
    const totalDiscounts=saved('totalDescuentos',valid.reduce((a,v)=>a+Math.max(0,money(v.descuentoMonto||0)),0));
    const totalExpenses=saved('totalGastos',expenses.filter(e=>e.estado!=='Anulado'&&e.estado!=='Anulada').reduce((a,e)=>a+money(e.monto||0),0));
    return {initial,pay,totalDiscounts,totalExpenses,totalCash:money(initial+pay.Efectivo),totalSales:money(Object.values(pay).reduce((a,b)=>a+b,0))};
  }
  function hasSavedJourneySummary(j){
    return j?.estado==='Cerrada'&&['montoInicial','efectivoVentas','yapeVentas','plinVentas','tarjetaVentas','totalDescuentos','totalGastos'].every(k=>j[k]!=null&&Number.isFinite(Number(j[k])));
  }
  function salePaymentLabel(sale){
    const pagos=getSalePayments(sale);
    if(!pagos.length)return String(sale?.metodoPago||'—');
    if(pagos.length===1)return pagos[0].metodo;
    return pagos.map(p=>`${p.metodo} S/${Number(p.monto||0).toFixed(2)}`).join(' + ');
  }

  // ===== JORNADAS v35 =====
  // Una jornada representa el turno operativo del bar. Puede iniciar un día y terminar
  // al siguiente sin cortar ventas a medianoche. Por compatibilidad, usamos el mismo
  // id para la jornada y su caja principal (jornadaId === cajaId).
  function getOpenJourney(userId=state.currentUser?.id){
    return state.jornadas.find(j=>j.usuarioId===userId&&j.estado==='Abierta')||null;
  }
  function getOpenCash(userId=state.currentUser?.id){
    return state.cashSessions.find(c=>c.usuarioId===userId&&c.estado==='Abierta')||null;
  }
  function journeyIdForCurrent(){
    const j=getOpenJourney();
    if(j?.id)return j.id;
    const c=getOpenCash();
    return c?.id||null;
  }
  function journeyDurationMinutes(j, endParts=null){
    if(!j)return 0;
    const fd=String(j.fechaApertura||j.fecha||'').trim();
    const ht=String(j.horaApertura||j.hora||'00:00:00').trim();
    const ed=String(endParts?.fecha||j.fechaCierre||limaParts().fecha).trim();
    const et=String(endParts?.hora||j.horaCierre||limaParts().hora).trim();
    if(!/^\d{4}-\d{2}-\d{2}$/.test(fd)||!/^\d{2}:\d{2}/.test(ht)||!/^\d{4}-\d{2}-\d{2}$/.test(ed)||!/^\d{2}:\d{2}/.test(et))return 0;
    const start=Date.parse(`${fd}T${ht.slice(0,8)}-05:00`);
    const end=Date.parse(`${ed}T${et.slice(0,8)}-05:00`);
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<start)return 0;
    return Math.floor((end-start)/60000);
  }
  function journeyNumber(id){ return `JOR-${String(id||'').slice(0,6).toUpperCase()}`; }

  async function ensureJourneyForOpenCash(cash){
    if(!cash?.id||cash.estado!=='Abierta')return null;
    const existing=state.jornadas.find(j=>j.id===cash.id);
    if(existing&&!existing.legacy)return existing;
    try{
      const ref=db.collection('jornadas').doc(cash.id);
      const snap=await ref.get({source:'server'}); trackUsage('reads',1);
      if(snap.exists){
        const j={id:snap.id,...snap.data()}; mergeState('jornadas',[j]); return j;
      }
      const payload={
        numero:journeyNumber(cash.id),
        fechaApertura:cash.fecha,
        horaApertura:cash.hora,
        usuarioId:cash.usuarioId,
        usuarioNombre:cash.usuarioNombre||'',
        cajaId:cash.id,
        montoInicial:Number(cash.montoInicial||0),
        estado:'Abierta',
        migradaDesdeCaja:true,
        createdAt:firebase.firestore.FieldValue.serverTimestamp()
      };
      await ref.set(payload); trackUsage('writes',1);
      const local={id:cash.id,...payload}; mergeState('jornadas',[local]);
      return local;
    }catch(e){
      console.warn('No se pudo vincular la caja antigua a una jornada:',e);
      return null;
    }
  }
  async function bindDailyListeners(force=false){
    const u=state.currentUser, d=usageDate(); if(!u)return{ok:false,error:'Sesión no válida'};
    if(!force && liveBusinessDate===d && refs.todaySales)return{ok:true,changed:false,date:d};
    const previous=liveBusinessDate;
    liveBusinessDate=d;
    const saleQuery=u.role==='admin'?db.collection('sales').where('fecha','==',d):db.collection('sales').where('empleadoId','==',u.id).where('fecha','==',d);
    const tasks=[listenScoped('todaySales','sales',saleQuery,{predicate:x=>x.fecha===d&&(u.role==='admin'||x.empleadoId===u.id)})];
    if(u.role==='admin') tasks.push(listenScoped('todayExpenses','expenses',db.collection('expenses').where('fecha','==',d),{predicate:x=>x.fecha===d}));
    const results=await Promise.all(tasks);const bad=results.find(r=>r?.ok===false);
    if(bad){liveBusinessDate=null;return bad;}
    return{ok:true,changed:!!previous&&previous!==d,date:d};
  }
  async function refreshDailyContext(){ return resetRunning?{ok:true,changed:false}:bindDailyListeners(false); }
  // V50: una sola política para todos los empleados, sincronizada por Firestore.
  const discountPolicyRef=()=>db.collection('system').doc('discountPolicy');
  function policyEnabled(snap){return !snap.exists || snap.data()?.enabled===true;}
  function publishDiscountPolicy(known,enabled=false){
    state.discountPolicy={known:!!known,enabled:!!known&&!!enabled};
    try{if(typeof Pages!=='undefined')Pages.syncDiscountPolicy?.();}catch(e){console.warn('Interfaz descuentos:',e);}
  }
  function canApplyDiscount(){
    const u=state.currentUser;
    return !!u&&isActive(u)&&(u.role==='admin'||(u.role==='empleado'&&state.discountPolicy.known&&state.discountPolicy.enabled));
  }
  function watchDiscountPolicy(){
    if(refs.discountPolicy)return;
    const uid=state.currentUser?.id,generation=fetchGeneration;
    if(!uid)return;
    const valid=()=>generation===fetchGeneration&&state.currentUser?.id===uid;
    publishDiscountPolicy(false);
    try{
      refs.discountPolicy=discountPolicyRef().onSnapshot({includeMetadataChanges:true},snap=>{
        if(!valid())return;
        if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites){publishDiscountPolicy(false);return;}
        publishDiscountPolicy(true,policyEnabled(snap));
      },err=>{if(!valid())return;console.warn('Política de descuentos:',err);delete refs.discountPolicy;publishDiscountPolicy(false);});
    }catch(e){console.warn('Política de descuentos:',e);if(valid())publishDiscountPolicy(false);}
  }
  async function refreshDiscountPolicy(){
    if(!state.currentUser)return{ok:false,error:'Sesión no válida'};
    const uid=state.currentUser.id,generation=fetchGeneration;
    try{
      const snap=await discountPolicyRef().get({source:'server'});
      if(generation!==fetchGeneration||state.currentUser?.id!==uid)return{ok:false,error:'La sesión cambió'};
      if(snap.metadata?.fromCache||snap.metadata?.hasPendingWrites)throw Error('La configuración aún no está confirmada por Firebase');
      if(!refs.discountPolicy)watchDiscountPolicy();
      publishDiscountPolicy(true,policyEnabled(snap));
      return{ok:true,enabled:state.discountPolicy.enabled};
    }catch(e){if(generation===fetchGeneration&&state.currentUser?.id===uid)publishDiscountPolicy(false);return{ok:false,error:'No se pudo verificar el permiso global. Revisa la conexión y las reglas V57.'};}
  }
  async function setEmployeeDiscounts(enabled){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede cambiar este permiso'};
    if(typeof enabled!=='boolean')return{ok:false,error:'Configuración inválida'};
    const u=state.currentUser,generation=fetchGeneration;
    try{
      // Transacción: no encola un cambio de seguridad para un momento posterior sin conexión.
      await db.runTransaction(async tx=>{
        const ref=discountPolicyRef();
        await tx.get(ref);
        tx.set(ref,{enabled,updatedBy:u.id,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      });
      if(generation===fetchGeneration&&state.currentUser?.id===u.id)publishDiscountPolicy(true,enabled);
      return{ok:true,enabled};
    }catch(e){return{ok:false,error:e?.code==='permission-denied'?'Firebase rechazó el cambio. Revisa las reglas V57 y el modo mantenimiento.':'No se pudo confirmar el cambio: '+(e?.message||'verifica la conexión')};}
  }

  let coreLoadPromise=null,coreLoadUid=null;
  function loadData(){
    const uid=state.currentUser?.id;if(!uid)return Promise.resolve();
    if(coreLoadPromise&&coreLoadUid===uid)return coreLoadPromise;
    coreLoadUid=uid;
    const pending=loadDataOnce();coreLoadPromise=pending;
    return pending.finally(()=>{if(coreLoadPromise===pending){coreLoadPromise=null;coreLoadUid=null;}});
  }
  async function loadDataOnce(){
    const u=state.currentUser,gen=fetchGeneration;if(!u)return;
    watchDiscountPolicy();
    const alreadyCore=coreLoadedFor===u.id && refs.productsLive && refs.openCash;
    if(!alreadyCore){
      coreLoadedFor=u.id;
      // Categorías cambian poco: una sola lectura por sesión, sin listener permanente.
      const cats=fetchInto('categories',db.collection('categories'),{replace:true,cacheKey:'categories',ttl:1800000});
      // Stock sí necesita tiempo real para evitar vender con una pantalla desactualizada.
      const products=listenScoped('productsLive','products',db.collection('products'),{replace:true});
      // Una caja abierta no depende de la fecha: puede continuar durante la madrugada o varios días.
      const cashQuery=db.collection('cashSessions').where('usuarioId','==',u.id).where('estado','==','Abierta');
      const cash=listenScoped('openCash','cashSessions',cashQuery,{predicate:x=>x.usuarioId===u.id&&x.estado==='Abierta'});
      const journeyQuery=db.collection('jornadas').where('usuarioId','==',u.id).where('estado','==','Abierta');
      const journey=listenScoped('openJourney','jornadas',journeyQuery,{predicate:x=>x.usuarioId===u.id&&x.estado==='Abierta'});
      const results=await Promise.all([cats,products,cash,journey]);
      if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
      const bad=results.find(r=>r?.ok===false);if(bad)return bad;
      const legacyOpen=getOpenCash(u.id);
      if(legacyOpen&&!getOpenJourney(u.id))await ensureJourneyForOpenCash(legacyOpen);
    }
    return bindDailyListeners(!refs.todaySales);
  }
  async function loadUsers(){ return fetchInto('users',db.collection('users'),{replace:true,cacheKey:'users',ttl:900000}); }
  // Hasta seis consultas simultáneas, sin requerir nuevos índices de Firestore.
  async function fetchDates(dates,load){
    const gen=fetchGeneration;let error=null,allCached=true;
    for(let i=0;i<dates.length;i+=6){
      if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió durante la consulta'};
      const results=await Promise.all(dates.slice(i,i+6).map(load));
      const bad=results.find(r=>!r?.ok);if(bad&&!error)error=bad;
      if(results.some(r=>!r?.cached))allCached=false;
    }
    if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió durante la consulta'};
    return error||{ok:true,cached:allCached};
  }
  // V55: las consultas IN agrupan hasta 30 fechas de un mismo empleado.
  // Si el proyecto requiere un índice u otra restricción, conserva el método exacto anterior.
  async function fetchOwnedDates(name,ownerField,dateField,dates,prefix,{ttl=300000}={}){
    const u=state.currentUser,gen=fetchGeneration;if(!u)return{ok:false,error:'Sesión no válida'};
    const now=Date.now(),unique=[...new Set(dates)].sort();
    const needed=unique.filter(date=>!(loadedAt[prefix+date]&&now-loadedAt[prefix+date]<ttl));
    if(!needed.length)return{ok:true,cached:true};
    const query=()=>db.collection(name).where(ownerField,'==',u.id);
    const exact=date=>fetchInto(name,query().where(dateField,'==',date),{cacheKey:prefix+date,ttl,predicate:x=>x[ownerField]===u.id&&x[dateField]===date});
    const groups=[];
    for(let i=0;i<needed.length;i+=30)groups.push(needed.slice(i,i+30));
    let allCached=true;
    // Acota también el paralelismo en filtros largos (hasta 366 días).
    for(let i=0;i<groups.length;i+=3){
      if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió durante la consulta'};
      const rs=await Promise.all(groups.slice(i,i+3).map(async batch=>{
        if(batch.length===1)return exact(batch[0]);
        const key=prefix+'grupo:'+batch.join(',');
        const datesSet=new Set(batch);
        const r=await fetchInto(name,query().where(dateField,'in',batch),{
          cacheKey:key,ttl,predicate:x=>x[ownerField]===u.id&&datesSet.has(x[dateField])
        });
        if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
        if(r.ok){for(const date of batch)loadedAt[prefix+date]=Date.now();return r;}
        if(['failed-precondition','invalid-argument','firestore/failed-precondition','firestore/invalid-argument'].includes(r.code)){
          return fetchDates(batch,exact);
        }
        return r;
      }));
      if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
      const bad=rs.find(r=>!r?.ok);if(bad)return bad;
      if(rs.some(r=>!r.cached))allCached=false;
    }
    return{ok:true,cached:allCached};
  }
  async function loadSalesHistory(){
    const u=state.currentUser; if(!u)return; const start=daysAgo(30);
    if(u.role==='admin') return fetchInto('sales',db.collection('sales').where('fecha','>=',start).orderBy('fecha','desc'),{cacheKey:'salesHistory',ttl:300000});
    return fetchOwnedDates('sales','empleadoId','fecha',Array.from({length:31},(_,i)=>daysAgo(i)),'empSales:');
  }
  async function loadSalesForDate(date){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(date||'')))return{ok:false,error:'Fecha inválida'};
    const u=state.currentUser; let q=db.collection('sales').where('fecha','==',date); if(u?.role!=='admin')q=q.where('empleadoId','==',u.id);
    return fetchInto('sales',q,{cacheKey:'salesDate:'+date,ttl:600000});
  }
  async function loadSalesForRange(desde,hasta){
    if(!validDateRange(desde,hasta))return{ok:false,error:'Rango de fechas inválido'};
    const u=state.currentUser;if(!u)return{ok:false,error:'Sesión no válida'};
    if(u.role==='admin'){
      return fetchInto('sales',db.collection('sales').where('fecha','>=',desde).where('fecha','<=',hasta).orderBy('fecha','desc'),{cacheKey:`salesRange:${desde}:${hasta}`,ttl:300000});
    }
    const dates=datesInRange(desde,hasta,366);
    if(!dates.length)return{ok:false,error:'El rango solicitado es demasiado amplio'};
    return fetchOwnedDates('sales','empleadoId','fecha',dates,'empSales:');
  }
  async function loadSalesForCash(cashId,{force=false}={}){
    cashId=String(cashId||'').trim();
    const u=state.currentUser;if(!u||!cashId)return{ok:false,error:'Caja inválida'};
    let q=db.collection('sales').where('empleadoId','==',u.id).where('cajaId','==',cashId);
    return fetchInto('sales',q,{cacheKey:`cashSales:${cashId}`,ttl:force?0:120000,serverOnly:force,predicate:x=>x.empleadoId===u.id&&x.cajaId===cashId});
  }
  async function loadExpensesHistory(){ return fetchInto('expenses',db.collection('expenses').where('fecha','>=',daysAgo(30)).orderBy('fecha','desc'),{cacheKey:'expensesHistory',ttl:300000}); }
  async function loadExpensesForRange(desde,hasta){
    if(!validDateRange(desde,hasta))return{ok:false,error:'Rango de fechas inválido'};
    return fetchInto('expenses',db.collection('expenses').where('fecha','>=',desde).where('fecha','<=',hasta).orderBy('fecha','desc'),{cacheKey:`expensesRange:${desde}:${hasta}`,ttl:300000});
  }
  async function loadMovements(){ return fetchInto('movements',db.collection('movements').where('fecha','>=',daysAgo(30)).orderBy('fecha','desc'),{cacheKey:'movements',ttl:300000}); }
  async function loadMovementsForRange(desde,hasta){
    if(!validDateRange(desde,hasta))return{ok:false,error:'Rango de fechas inválido'};
    return fetchInto('movements',db.collection('movements').where('fecha','>=',desde).where('fecha','<=',hasta).orderBy('fecha','desc'),{cacheKey:`movementsRange:${desde}:${hasta}`,ttl:300000});
  }
  async function loadCashHistory(){
    const u=state.currentUser; if(!u)return;
    if(u.role==='admin') return fetchInto('cashSessions',db.collection('cashSessions').where('fecha','>=',daysAgo(45)).orderBy('fecha','desc').limit(80),{cacheKey:'cashHistory',ttl:300000});
    return fetchOwnedDates('cashSessions','usuarioId','fecha',Array.from({length:14},(_,i)=>daysAgo(i)),'cash:');
  }
  function mergeLegacyCashAsJourneys(){
    const existing=new Set(state.jornadas.map(j=>j.id));
    const legacy=state.cashSessions.filter(c=>!existing.has(c.id)).map(c=>({
      id:c.id,
      numero:journeyNumber(c.id),
      fechaApertura:c.fecha,
      horaApertura:c.hora,
      fechaCierre:c.fechaCierre||null,
      horaCierre:c.horaCierre||null,
      usuarioId:c.usuarioId,
      usuarioNombre:c.usuarioNombre||'',
      cajaId:c.id,
      montoInicial:Number(c.montoInicial||0),
      estado:c.estado||'Cerrada',
      totalVentas:c.totalVentasDia==null?null:Number(c.totalVentasDia||0),
      cantidadVentas:c.cantidadVentasDia==null?null:Number(c.cantidadVentasDia||0),
      efectivoVentas:c.efectivoVentas==null?null:Number(c.efectivoVentas||0),
      yapeVentas:c.yapeVentas==null?null:Number(c.yapeVentas||0),
      plinVentas:c.plinVentas==null?null:Number(c.plinVentas||0),
      tarjetaVentas:c.tarjetaVentas==null?null:Number(c.tarjetaVentas||0),
      efectivoEsperado:c.esperado==null?null:Number(c.esperado||0),
      efectivoReal:c.real==null?null:Number(c.real||0),
      diferencia:c.diferencia==null?null:Number(c.diferencia||0),
      totalGastos:c.totalGastos==null?null:Number(c.totalGastos),totalDescuentos:c.totalDescuentos==null?null:Number(c.totalDescuentos),ingresosEfectivo:Number(c.ingresosEfectivo||0),retirosEfectivo:Number(c.retirosEfectivo||0),gastosEfectivo:Number(c.gastosEfectivo||0),
      duracionMinutos:null,
      legacy:true
    }));
    mergeState('jornadas',legacy);
    return legacy.length;
  }
  async function loadJourneyHistory(){
    const u=state.currentUser;if(!u)return{ok:false,error:'Sesión no válida'};
    if(u.role==='admin'){
      return fetchInto('jornadas',db.collection('jornadas').where('fechaApertura','>=',daysAgo(60)).orderBy('fechaApertura','desc').limit(120),{cacheKey:'journeyHistory',ttl:180000});
    }
    return fetchOwnedDates('jornadas','usuarioId','fechaApertura',Array.from({length:30},(_,i)=>daysAgo(i)),'journey:');
  }
  async function loadExpensesForJourney(jornadaId,{force=false}={}){
    jornadaId=String(jornadaId||'').trim();if(!jornadaId)return{ok:false,error:'Jornada inválida'};
    const key='expensesJourney:'+jornadaId;
    if(force)delete loadedAt[key];
    return fetchInto('expenses',db.collection('expenses').where('jornadaId','==',jornadaId),{cacheKey:key,ttl:force?0:300000,serverOnly:force,predicate:x=>x.jornadaId===jornadaId||x.cajaId===jornadaId});
  }
  async function loadMovementsForJourney(jornadaId,{force=false}={}){
    jornadaId=String(jornadaId||'').trim();if(!jornadaId)return{ok:false,error:'Jornada inválida'};
    const key='movementsJourney:'+jornadaId;
    if(force)delete loadedAt[key];
    return fetchInto('movements',db.collection('movements').where('jornadaId','==',jornadaId),{cacheKey:key,ttl:force?0:300000});
  }
  async function loadCashMovementsForJourney(jornadaId,{force=false}={}){
    jornadaId=String(jornadaId||'').trim();if(!jornadaId)return{ok:false,error:'Jornada inválida'};
    const key='cashMovementsJourney:'+jornadaId;
    if(force)delete loadedAt[key];
    const u=state.currentUser;if(!u)return{ok:false,error:'Sesión no válida'};
    let q=db.collection('cashMovements').where('jornadaId','==',jornadaId);
    // Las reglas de Firestore exigen demostrar la propiedad de cada resultado.
    if(u.role!=='admin')q=q.where('usuarioId','==',u.id);
    return fetchInto('cashMovements',q,{cacheKey:key,ttl:force?0:300000,serverOnly:force,predicate:x=>(x.jornadaId===jornadaId||x.cajaId===jornadaId)&&(u.role==='admin'||x.usuarioId===u.id)});
  }
  async function loadJourneyDetail(jornadaId,{force=true}={}){
    jornadaId=String(jornadaId||'').trim();const u=state.currentUser,gen=fetchGeneration;
    if(!u||!jornadaId)return{ok:false,error:'Jornada inválida'};
    let j=state.jornadas.find(x=>x.id===jornadaId),verified=true;
    if(!j||u.role!=='admin'&&j.usuarioId!==u.id)return{ok:false,error:'Jornada no disponible'};
    // Una jornada nueva cerrada necesita solo una lectura de su resumen guardado.
    try{
      const snap=await db.collection('jornadas').doc(jornadaId).get({source:'server'});
      if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
      if(snap.exists&&!snap.metadata?.fromCache&&!snap.metadata?.hasPendingWrites){
        j={...snap.data(),id:jornadaId};mergeState('jornadas',[j]);
        if(hasSavedJourneySummary(j))return{ok:true};
      }else if(!j.legacy)verified=false;
    }catch(e){verified=false;}
    if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
    // Consultar el detalle real de ventas y gastos de jornadas abiertas o antiguas.
    const tasks=[];
    if(u.role==='admin'){
      const key='journeySalesAdmin:'+jornadaId;if(force)delete loadedAt[key];
      tasks.push(fetchInto('sales',db.collection('sales').where('cajaId','==',jornadaId),{cacheKey:key,ttl:force?0:180000,serverOnly:force,predicate:x=>x.cajaId===jornadaId||x.jornadaId===jornadaId}));
    }else tasks.push(loadSalesForCash(jornadaId,{force}));
    tasks.push(loadExpensesForJourney(jornadaId,{force}));
    const results=await Promise.all(tasks);
    if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
    const bad=results.find(r=>r&&!r.ok);
    return bad||{ok:verified,error:verified?undefined:'No se confirmó el resumen guardado'};
  }
  async function preparePage(page,{warm=false}={}){
    const u=state.currentUser,gen=fetchGeneration;if(!u)return{ok:false,error:'Sesión no válida'};
    if(warm&&page==='caja'&&getOpenCash(u.id)&&!getOpenJourney(u.id))return{ok:false,error:'La jornada se validará al abrir el apartado'};
    const tasks=[refreshDailyContext()];
    if(['empleados','movimientos','gastos'].includes(page))tasks.push(loadUsers());
    if(page==='movimientos')tasks.push(loadMovements(),loadJourneyHistory());
    if(page==='gastos')tasks.push(loadExpensesHistory(),loadJourneyHistory());
    if(page==='historial')tasks.push(loadSalesHistory(),loadJourneyHistory(),...(u.role==='admin'?[loadUsers()]:[]));
    if(page==='reportes')tasks.push(loadSalesHistory(),loadExpensesHistory(),loadJourneyHistory());
    if(page==='caja'||page==='jornadas'){
      tasks.push(loadCashHistory(),loadJourneyHistory());
      if(page==='jornadas'&&u.role==='admin')tasks.push(loadUsers());
    }
    const open=getOpenCash(u.id);
    if(open&&['dashboard','inicio','caja','jornadas'].includes(page)){
      if(page==='caja'&&!getOpenJourney(u.id)){
        tasks.push(ensureJourneyForOpenCash(open).then(j=>j?{ok:true}:{ok:false,error:'No se pudo validar la jornada'}));
      }
      tasks.push(loadSalesForCash(open.id),loadExpensesForJourney(open.id));
      if(page==='jornadas'&&u.role==='admin')tasks.push(loadMovementsForJourney(open.id));
    }
    const results=await Promise.all(tasks);
    if(gen!==fetchGeneration)return{ok:false,error:'La sesión cambió'};
    if(page==='caja'||page==='jornadas')mergeLegacyCashAsJourneys();
    const bad=results.find(r=>r?.ok===false);return bad||{ok:true,cached:results.slice(1).every(r=>r?.cached===true)&&!results[0]?.changed};
  }
  function stop(){fetchGeneration++;coreLoadPromise=null;coreLoadUid=null;try{if(typeof BackupManager!=='undefined')BackupManager.stopNavigationWatch?.();}catch(_){}state.discountPolicy={known:false,enabled:false};pendingFetches.clear();Object.values(refs).forEach(f=>f&&f()); Object.keys(refs).forEach(k=>delete refs[k]); Object.keys(loadedAt).forEach(k=>delete loadedAt[k]); coreLoadedFor=null; liveBusinessDate=null; validatedCashId=null;}
  // V54: la sesión de Auth pertenece a esta pestaña. El stock sigue sincronizado
  // por Firestore entre navegadores y dispositivos; no se comparte el perfil.
  function clearSession(){
    cancelResetAuthorization();stop();
    for(const k of ['users','categories','products','sales','movements','expenses','cashSessions','jornadas','cashMovements','audits','cart'])state[k]=[];
    state.currentUser=null;
  }
  function accessError(e){
    const code=String(e?.code||'');
    if(code==='profile/missing')return 'Tus credenciales son válidas, pero tu cuenta no tiene perfil en el sistema. Pide al administrador que verifique tu UID en Firestore.';
    if(code==='profile/inactive')return 'Tu cuenta está inactiva. Solicita al administrador que la reactive.';
    if(code==='profile/role')return 'Tu perfil no tiene un rol válido. Contacta al administrador.';
    if(code==='permission-denied'||code==='firestore/permission-denied'||/missing or insufficient permissions/i.test(String(e?.message||e?.error||'')))return 'Firebase rechazó el acceso. El administrador debe verificar tu perfil y las reglas de Firestore.';
    if(code==='auth/network-request-failed'||code==='unavailable'||code==='deadline-exceeded'||code==='firestore/unavailable')return 'No se pudo comprobar tu acceso. Revisa tu conexión e inténtalo nuevamente.';
    if(code==='auth/too-many-requests')return 'Demasiados intentos. Espera unos minutos y vuelve a intentar.';
    if(code==='auth/user-disabled')return 'Tu cuenta está deshabilitada. Contacta al administrador.';
    if(code==='auth/invalid-email')return 'Escribe tu correo electrónico completo, por ejemplo usuario@correo.com.';
    if(['auth/wrong-password','auth/invalid-credential','auth/user-not-found','auth/invalid-login-credentials'].includes(code))return 'Correo o contraseña incorrectos.';
    if(code==='auth/unsupported-persistence-type'||code==='auth/web-storage-unsupported'||code==='auth/operation-not-supported-in-this-environment')return 'El navegador no permite guardar una sesión independiente. Habilita el almacenamiento del sitio o prueba otro navegador.';
    return 'No se pudo iniciar sesión. Revisa la conexión y solicita al administrador que verifique tu cuenta.';
  }
  function profileError(code){const e=new Error(code);e.code=code;return e;}
  async function openSession(user){
    // No confiar en perfiles previamente almacenados: comprobar el UID y estado en el servidor.
    const d=await db.collection('users').doc(user.uid).get({source:'server'});
    if(!d.exists)throw profileError('profile/missing');
    const profile=normalizeUser({...d.data(),id:user.uid});
    if(!isActive(profile))throw profileError('profile/inactive');
    if(!['admin','empleado'].includes(profile.role))throw profileError('profile/role');
    if(fbAuth.currentUser?.uid!==user.uid)throw profileError('profile/session-changed');
    state.currentUser=profile;
    const data=await loadData();
    if(!data?.ok)throw Object.assign(new Error(data?.error||'No se pudieron cargar los datos de la sesión'),{code:data?.code});
    if(fbAuth.currentUser?.uid!==user.uid||state.currentUser?.id!==user.uid)throw profileError('profile/session-changed');
    return{ok:true,user:profile};
  }
  async function localSessionPersistence(){
    await fbAuth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
  }
  // Solo la restauración inicial utiliza el observador. Login y logout esperan su propia
  // operación, sin duplicar lecturas ni dejar una promesa pendiente si Firestore deniega.
  async function restoredFirebaseUser(){
    return new Promise((resolve,reject)=>{
      let unsubscribe;
      const finish=(fn,value)=>{fn(value);if(unsubscribe)unsubscribe();else Promise.resolve().then(()=>unsubscribe?.());};
      unsubscribe=fbAuth.onAuthStateChanged(u=>finish(resolve,u),e=>finish(reject,e));
    });
  }
  async function failedSession(e){
    clearSession();
    try{if(fbAuth.currentUser)await fbAuth.signOut();}catch(signOutError){console.warn('No se pudo cerrar la sesión local:',signOutError);}
    console.warn('Acceso no completado:',e?.code||e?.message||'Error de acceso');
    return{ok:false,error:accessError(e)};
  }
  async function load(){
    try{
      await localSessionPersistence();
      const user=await restoredFirebaseUser();
      if(!user){clearSession();return{ok:true,user:null};}
      return await openSession(user);
    }catch(e){return failedSession(e);}
  }
  async function login(email,password){
    email=String(email||'').trim();
    if(!validEmail(email))return{ok:false,error:'Escribe tu correo electrónico completo, por ejemplo usuario@correo.com.'};
    if(!password)return{ok:false,error:'Ingresa tu contraseña.'};
    try{
      clearSession();
      await localSessionPersistence();
      const cred=await fbAuth.signInWithEmailAndPassword(email,password);
      return await openSession(cred.user);
    }catch(e){return failedSession(e);}
  }
  async function logout(){await fbAuth.signOut();clearSession();}
  async function audit(accion,detalle){if(!state.currentUser)return;const t=limaParts();await db.collection('audits').add({...t,accion,detalle,usuarioId:state.currentUser.id,usuarioNombre:`${state.currentUser.nombres||''} ${state.currentUser.apellidos||''}`.trim(),createdAt:firebase.firestore.FieldValue.serverTimestamp()});trackUsage('writes',1)}
  async function safeAudit(accion,detalle){
    try{await audit(accion,detalle);}
    catch(e){console.warn('Auditoría no registrada:',accion,e);}
  }
  function requireAdminStore(){
    return !!state.currentUser && state.currentUser.role === 'admin' && isActive(state.currentUser);
  }
  function validEmail(email){ return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email||'')); }
  async function addUser(data){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede crear empleados'};
    const email=String(data?.email||'').trim().toLowerCase(), password=String(data?.password||'');
    const nombres=String(data?.nombres||'').trim(), apellidos=String(data?.apellidos||'').trim();
    if(!validEmail(email))return{ok:false,error:'Ingresa un correo válido'};
    if(!nombres||!apellidos)return{ok:false,error:'Nombre y apellido son obligatorios'};
    if(password.length<6)return{ok:false,error:'La contraseña debe tener al menos 6 caracteres'};
    let secondary=null, createdUser=null;
    try{
      secondary=firebase.initializeApp(firebaseConfig,'userCreator-'+Date.now());
      const cred=await secondary.auth().createUserWithEmailAndPassword(email,password);
      createdUser=cred.user;
      const estado=data?.estado==='Inactivo'?'Inactivo':'Activo';
      const user={email,role:'empleado',nombres,apellidos,dni:String(data?.dni||'').trim(),telefono:String(data?.telefono||'').trim(),estado};
      await db.collection('users').doc(createdUser.uid).set(user);
      trackUsage('writes',1);
      state.users.push({id:createdUser.uid,...user});
      await safeAudit('CREAR_EMPLEADO',user.email);
      return{ok:true,user:{id:createdUser.uid,...user}};
    }catch(e){
      // Si Auth creó la cuenta pero Firestore falló, eliminar la cuenta recién creada
      // evita dejar usuarios huérfanos que luego bloqueen el mismo correo.
      if(createdUser){ try{await createdUser.delete();}catch(_){} }
      return{ok:false,error:e.message||'No se pudo crear el empleado'};
    }finally{
      if(secondary){try{await secondary.auth().signOut()}catch(_){} try{await secondary.delete()}catch(_){}}
    }
  }
  async function updateUser(id,data){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede editar empleados'};
    try{
      const u=getUser(id);if(!u)return{ok:false,error:'Usuario no encontrado'};
      const nombres=String(data?.nombres??u.nombres??'').trim(), apellidos=String(data?.apellidos??u.apellidos??'').trim();
      if(!nombres||!apellidos)return{ok:false,error:'Nombre y apellido son obligatorios'};
      const patch={nombres,apellidos,dni:String(data?.dni??u.dni??'').trim(),telefono:String(data?.telefono??u.telefono??'').trim(),estado:data?.estado==='Inactivo'?'Inactivo':'Activo'};
      await db.collection('users').doc(id).update(patch);trackUsage('writes',1);Object.assign(u,patch);await safeAudit('EDITAR_EMPLEADO',id);return{ok:true};
    }catch(e){return{ok:false,error:e.message||'No se pudo editar el empleado'}}
  }
  async function sendPasswordReset(id){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede restablecer contraseñas'};
    try{
      const u=getUser(id); if(!u?.email)return{ok:false,error:'El empleado no tiene un correo válido'};
      await fbAuth.sendPasswordResetEmail(u.email);
      await safeAudit('RESTABLECER_CLAVE_EMPLEADO',id);
      return{ok:true};
    }catch(e){return{ok:false,error:e.message||'No se pudo enviar el enlace de restablecimiento'}}
  }
  async function deleteUser(id){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede desactivar empleados'};
    try{
      if(id===state.currentUser?.id)return{ok:false,error:'No puedes desactivar tu propia cuenta'};
      await db.collection('users').doc(id).update({estado:'Inactivo'});trackUsage('writes',1);
      const u=getUser(id);if(u)u.estado='Inactivo';await safeAudit('DESACTIVAR_EMPLEADO',id);return{ok:true};
    }catch(e){return{ok:false,error:e.message||'No se pudo desactivar el empleado'}}
  }
  async function addCategory(nombre){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede crear categorías'};
    const n=String(nombre||'').trim();
    if(!n)return{ok:false,error:'Ingresa el nombre de la categoría'};
    if(state.categories.some(c=>String(c.nombre||'').trim().toLowerCase()===n.toLowerCase()))return{ok:false,error:'Ya existe una categoría con ese nombre'};
    try{
      const id=docId(),c={nombre:n,estado:'Activo'};
      await db.collection('categories').doc(id).set(c);trackUsage('writes',1);
      state.categories.push({id,...c});await safeAudit('CREAR_CATEGORIA',c.nombre);
      return{ok:true,category:{id,...c}};
    }catch(e){return{ok:false,error:e.message||'No se pudo crear la categoría'}}
  }
  async function updateCategory(id,data){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede editar categorías'};
    const c=getCategory(id); if(!c)return{ok:false,error:'Categoría no encontrada'};
    const nombre=String(data?.nombre??c.nombre??'').trim();
    if(!nombre)return{ok:false,error:'Ingresa el nombre de la categoría'};
    if(state.categories.some(x=>x.id!==id&&String(x.nombre||'').trim().toLowerCase()===nombre.toLowerCase()))return{ok:false,error:'Ya existe una categoría con ese nombre'};
    try{
      const patch={nombre,estado:data?.estado==='Inactivo'?'Inactivo':'Activo'};
      await db.collection('categories').doc(id).update(patch);trackUsage('writes',1);
      Object.assign(c,patch);await safeAudit('EDITAR_CATEGORIA',id);return{ok:true};
    }catch(e){return{ok:false,error:e.message||'No se pudo actualizar la categoría'}}
  }
  async function deleteCategory(id){
    try{
      if(state.currentUser?.role!=='admin')return{ok:false,error:'Solo el administrador puede eliminar categorías'};
      const c=getCategory(id); if(!c)return{ok:false,error:'Categoría no encontrada'};
      // Verificación local inmediata y confirmación contra Firestore para no dejar productos huérfanos.
      const localCount=state.products.filter(p=>p.categoriaId===id).length;
      if(localCount>0)return{ok:false,error:`No se puede eliminar: la categoría tiene ${localCount} producto(s). Elimínalos o muévelos primero.`};
      const linked=await db.collection('products').where('categoriaId','==',id).limit(1).get();
      if(!linked.empty)return{ok:false,error:'No se puede eliminar: todavía existen productos asociados a esta categoría'};
      const ref=db.collection('categories').doc(id), archive=db.collection('deletedCategories').doc(id), t=limaParts();
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref); if(!snap.exists)throw Error('Categoría no encontrada');
        tx.set(archive,{...snap.data(),originalId:id,eliminadoFecha:t.fecha,eliminadoHora:t.hora,eliminadoPor:state.currentUser.id,deletedAt:firebase.firestore.FieldValue.serverTimestamp()});
        tx.delete(ref);
      });
      trackUsage('writes',1);trackUsage('deletes',1);state.categories=state.categories.filter(x=>x.id!==id);
      try{await safeAudit('ELIMINAR_CATEGORIA',`${id}: ${c.nombre||''}`)}catch(err){console.warn('Auditoría categoría eliminada:',err)}
      return{ok:true};
    }catch(e){return{ok:false,error:e?.code==='permission-denied'?'Firestore no permitió eliminar la categoría. Publica las reglas incluidas en esta versión.':(e.message||'No se pudo eliminar la categoría')}}
  }
  // V51: promoción opcional configurada por el administrador, sin alterar el precio base.
  // V53: promoción definida por el administrador, activación individual y permiso global de empleados.
  function normalizePromotion(percentValue,minValue,amountValue=0,unitPrice=undefined){
    const blank=v=>v===undefined||v===null||String(v).trim()==='';
    const percent=blank(percentValue)?0:Number(percentValue),amount=blank(amountValue)?0:Number(amountValue),minQty=blank(minValue)?1:Number(minValue);
    if(!Number.isFinite(percent)||percent<0||percent>=100||Math.abs(percent*100-Math.round(percent*100))>1e-6)
      return {ok:false,error:'Ingresa un porcentaje desde 0 hasta 99.99%, con hasta dos decimales.'};
    if(!Number.isFinite(amount)||amount<0||Math.abs(amount*100-Math.round(amount*100))>1e-6)
      return {ok:false,error:'Ingresa un descuento en soles válido, con hasta dos decimales.'};
    if(percent>0&&amount>0)return {ok:false,error:'Elige descuento por monto o porcentaje, no ambos.'};
    if((percent>0||amount>0)&&unitPrice!==undefined&&(!Number.isFinite(Number(unitPrice))||Math.round(Number(unitPrice)*100)<1))
      return {ok:false,error:'Configura un precio de venta positivo para ofrecer un descuento.'};
    if(amount>0&&unitPrice!==undefined&&Math.round(amount*100)>=Math.round(Number(unitPrice)*100))
      return {ok:false,error:'El monto de descuento por unidad debe ser menor al precio de venta.'};
    if(!Number.isSafeInteger(minQty)||minQty<1||minQty>1000000)
      return {ok:false,error:'La cantidad mínima debe ser un número entero entre 1 y 1,000,000.'};
    if(!percent&&!amount&&minQty>1)return {ok:false,error:'Ingresa un descuento para usar una cantidad mínima, o deja ambos campos vacíos.'};
    return {ok:true,percent,amount,type:amount>0?'amount':'percent',value:amount||percent,minQty:percent||amount?minQty:1};
  }
  function productPromotion(p){
    const v=normalizePromotion(p?.descuentoPorcentaje,p?.descuentoMinimo,p?.descuentoMontoUnitario,p?.precioVenta);
    if(!v.ok)return {percent:0,amount:0,type:'percent',value:0,minQty:1,enabled:false,configured:false};
    const configured=v.value>0;
    // Compatibilidad: las promociones antiguas válidas siguen activas si no tienen interruptor.
    const enabled=configured&&(p?.descuentoActivo===undefined||p.descuentoActivo===true);
    return {percent:v.percent,amount:v.amount,type:v.type,value:v.value,minQty:v.minQty,configured,enabled};
  }
  function stockExpenseChoice(value,legacy){
    if(value===undefined)return {ok:true,withExpense:!!legacy};
    if(value===true||value==='con')return {ok:true,withExpense:true};
    if(value===false||value==='sin')return {ok:true,withExpense:false};
    return {ok:false,error:'Elige si el ingreso de stock se registra con gasto o sin gasto.'};
  }
  function validateProductData(data, current=null){
    const nombre=String(data?.nombre??current?.nombre??'').trim();
    const categoriaId=String(data?.categoriaId??current?.categoriaId??'').trim();
    const precioCompra=Number(data?.precioCompra??current?.precioCompra);
    const precioVenta=Number(data?.precioVenta??current?.precioVenta);
    const stock=Number(data?.stock??current?.stock??0);
    const stockMinimo=Number(data?.stockMinimo??current?.stockMinimo??0);
    if(!nombre)return{ok:false,error:'Ingresa el nombre del producto'};
    if(!categoriaId||!getCategory(categoriaId))return{ok:false,error:'Selecciona una categoría válida'};
    if(!Number.isFinite(precioCompra)||precioCompra<0)return{ok:false,error:'Precio de compra inválido'};
    if(!Number.isFinite(precioVenta)||precioVenta<0)return{ok:false,error:'Precio de venta inválido'};
    if(!Number.isFinite(stock)||stock<0||!Number.isInteger(stock))return{ok:false,error:'El stock debe ser un número entero mayor o igual a 0'};
    if(!Number.isFinite(stockMinimo)||stockMinimo<0||!Number.isInteger(stockMinimo))return{ok:false,error:'El stock mínimo debe ser un número entero mayor o igual a 0'};
    const promo=normalizePromotion(data?.descuentoPorcentaje??current?.descuentoPorcentaje,data?.descuentoMinimo??current?.descuentoMinimo,data?.descuentoMontoUnitario??current?.descuentoMontoUnitario,precioVenta);
    if(!promo.ok)return promo;
    const requested=data?.descuentoActivo??current?.descuentoActivo;
    if(requested!==undefined&&typeof requested!=='boolean')return {ok:false,error:'Estado de promoción inválido.'};
    const promotionEnabled=promo.value>0&&(requested===undefined||requested===true);
    return{ok:true,value:{nombre,categoriaId,precioCompra,precioVenta,stock,stockMinimo,descuentoPorcentaje:promo.percent,descuentoMontoUnitario:promo.amount,descuentoMinimo:promo.minQty,descuentoActivo:promotionEnabled,descripcion:String(data?.descripcion??current?.descripcion??'').trim(),imagen:String(data?.imagen??current?.imagen??'📦').trim()||'📦',estado:(data?.estado??current?.estado)==='Inactivo'?'Inactivo':'Activo'}};
  }
  async function addProduct(data){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede crear productos'};
    const v=validateProductData(data); if(!v.ok)return v;
    const p=v.value,stock=p.stock,choice=stockExpenseChoice(data?.registrarGasto,p.precioCompra>0);
    if(!choice.ok)return choice;
    const withExpense=stock>0&&choice.withExpense,expenseTotal=withExpense?+(stock*p.precioCompra).toFixed(2):0;
    if(withExpense&&(!Number.isFinite(expenseTotal)||expenseTotal<=0))return {ok:false,error:'Ingresa un costo de compra mayor a cero o elige Sin gasto.'};
    try{
      const id=docId(),t=limaParts(),jornadaId=journeyIdForCurrent(),links=jornadaId?{jornadaId,cajaId:jornadaId}:{};
      const b=db.batch();b.set(db.collection('products').doc(id),p);
      let movement=null,expense=null;
      if(stock>0){
        const mid=docId(),expenseRef=withExpense?db.collection('expenses').doc():null;
        movement={...t,...links,productoId:id,productoNombre:p.nombre,tipo:'Entrada',cantidad:stock,stockAnterior:0,stockNuevo:stock,usuarioId:state.currentUser.id,motivo:'Stock inicial',gastoGenerado:withExpense,gastoMonto:expenseTotal,...(expenseRef?{gastoId:expenseRef.id}:{})};
        b.set(db.collection('movements').doc(mid),movement);movement={id:mid,...movement};
        if(expenseRef){const payload={...t,...links,concepto:`Stock inicial: ${p.nombre}`,categoria:'Stock',monto:expenseTotal,origen:'Stock inicial',metodoPago:'Otro',usuarioId:state.currentUser.id};b.set(expenseRef,payload);expense={id:expenseRef.id,...payload};}
      }
      await b.commit();trackUsage('writes',1+(stock>0?1:0)+(withExpense?1:0));
      if(!state.products.some(x=>x.id===id))state.products.push({id,...p});
      if(movement)mergeState('movements',[movement]);
      if(expense){mergeState('expenses',[expense]);if(jornadaId)delete loadedAt['expensesJourney:'+jornadaId];}
      await safeAudit('CREAR_PRODUCTO',p.nombre);return{ok:true,product:{id,...p},gastoGenerado:withExpense,gastoMonto:expenseTotal};
    }catch(e){return{ok:false,error:e.message||'No se pudo crear el producto'}}
  }
  async function updateProduct(id,data){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede editar productos'};
    const p=getProduct(id);if(!p)return{ok:false,error:'Producto no encontrado'};
    const v=validateProductData({...data,stock:p.stock},p); if(!v.ok)return v;
    try{
      const {stock,...patch}=v.value;
      await db.collection('products').doc(id).update(patch);trackUsage('writes',1);Object.assign(p,patch);await safeAudit('EDITAR_PRODUCTO',p.nombre);return{ok:true};
    }catch(e){return{ok:false,error:e.message||'No se pudo actualizar el producto'}}
  }
  async function setProductPromotionActive(id,enabled){
    if(!requireAdminStore())return {ok:false,error:'Solo el administrador puede activar o desactivar promociones'};
    if(typeof enabled!=='boolean')return {ok:false,error:'Estado de promoción inválido'};
    if(!id)return {ok:false,error:'Producto inválido'};
    try{
      const ref=db.collection('products').doc(id);
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref);if(!snap.exists)throw Error('Producto no encontrado');
        if(enabled&&!productPromotion(snap.data()).configured)throw Error('Primero configura un descuento válido en Editar producto.');
        tx.update(ref,{descuentoActivo:enabled});
      });
      const p=getProduct(id);if(p)p.descuentoActivo=enabled;
      await safeAudit('PROMOCION_PRODUCTO',`${id} · ${enabled?'Activada':'Desactivada'}`);
      return{ok:true,enabled};
    }catch(e){return{ok:false,error:e.message||'No se pudo cambiar la promoción'}}
  }
  async function deleteProduct(id){
    try{
      if(state.currentUser?.role!=='admin')return{ok:false,error:'Solo el administrador puede eliminar productos'};
      const p=getProduct(id); if(!p)return{ok:false,error:'Producto no encontrado'};
      const ref=db.collection('products').doc(id), archive=db.collection('deletedProducts').doc(id), t=limaParts();
      await db.runTransaction(async tx=>{
        const snap=await tx.get(ref); if(!snap.exists)throw Error('Producto no encontrado');
        const data=snap.data(), stockAlEliminar=Number(data.stock||0);
        tx.set(archive,{...data,originalId:id,categoriaNombre:getCategory(data.categoriaId)?.nombre||'',stockAlEliminar,stockDevueltoPorAnulaciones:0,eliminadoFecha:t.fecha,eliminadoHora:t.hora,eliminadoPor:state.currentUser.id,deletedAt:firebase.firestore.FieldValue.serverTimestamp()});
        if(stockAlEliminar>0)tx.set(db.collection('movements').doc(),{...t,...(journeyIdForCurrent()?{jornadaId:journeyIdForCurrent(),cajaId:journeyIdForCurrent()}:{}),productoId:id,productoNombre:data.nombre||'',tipo:'Eliminación',cantidad:stockAlEliminar,stockAnterior:stockAlEliminar,stockNuevo:0,usuarioId:state.currentUser.id,motivo:'Producto eliminado del catálogo'});
        tx.delete(ref);
      });
      trackUsage('writes',1+(Number(p.stock||0)>0?1:0));trackUsage('deletes',1);
      state.products=state.products.filter(x=>x.id!==id);
      state.cart=state.cart.filter(x=>x.productoId!==id);
      try{await safeAudit('ELIMINAR_PRODUCTO',`${id}: ${p.nombre||''}`)}catch(err){console.warn('Auditoría producto eliminado:',err)}
      return{ok:true};
    }catch(e){return{ok:false,error:e?.code==='permission-denied'?'Firestore no permitió eliminar el producto. Publica las reglas incluidas en esta versión.':(e.message||'No se pudo eliminar el producto')}}
  }
  async function addMovement({productoId,tipo,cantidad,costoUnitario,motivo,registrarGasto}){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede registrar movimientos manuales'};
    const allowed=['Entrada','Salida','Merma','Ajuste +','Ajuste -'];
    cantidad=Number(cantidad); costoUnitario=Number(costoUnitario||0);
    if(!allowed.includes(tipo))return{ok:false,error:'Tipo de movimiento inválido'};
    if(!Number.isSafeInteger(cantidad)||cantidad<=0)return{ok:false,error:'La cantidad debe ser un entero mayor a 0'};
    const choice=stockExpenseChoice(registrarGasto,tipo==='Entrada'&&costoUnitario>0);if(!choice.ok)return choice;
    if(tipo!=='Entrada'&&choice.withExpense)return {ok:false,error:'Solo las entradas de stock pueden generar un gasto de compra.'};
    const withExpense=tipo==='Entrada'&&choice.withExpense,expenseTotal=withExpense?+(cantidad*costoUnitario).toFixed(2):0;
    if(withExpense&&(!Number.isFinite(costoUnitario)||costoUnitario<=0||!Number.isFinite(expenseTotal)||expenseTotal<=0))return{ok:false,error:'Ingresa un costo de compra mayor a cero o elige Sin gasto.'};
    const pr=db.collection('products').doc(productoId);
    const jornadaId=journeyIdForCurrent(),links=jornadaId?{jornadaId,cajaId:jornadaId}:{};
    let savedMovement=null,savedExpense=null;
    try{
      await db.runTransaction(async tx=>{
        const snap=await tx.get(pr);if(!snap.exists)throw Error('Producto no encontrado');
        const p=snap.data(),old=Number(p.stock)||0;const negative=['Salida','Merma','Ajuste -'].includes(tipo);const neu=negative?old-cantidad:old+cantidad;
        if(!Number.isSafeInteger(neu)||neu<0)throw Error('Stock insuficiente o cantidad fuera de rango');
        const t=limaParts(),movementRef=db.collection('movements').doc(),expenseRef=withExpense?db.collection('expenses').doc():null;
        const m={...t,...links,productoId,productoNombre:p.nombre,tipo,cantidad,stockAnterior:old,stockNuevo:neu,usuarioId:state.currentUser.id,motivo:String(motivo||'').trim(),...(tipo==='Entrada'?{gastoGenerado:withExpense,gastoMonto:expenseTotal,...(expenseRef?{gastoId:expenseRef.id}:{})}:{})};
        // La entrada no altera el costo maestro. Si se eligió Sin gasto, no se crea ningún documento de gasto.
        tx.update(pr,{stock:neu});tx.set(movementRef,m);savedMovement={id:movementRef.id,...m};
        if(expenseRef){const payload={...t,...links,concepto:`Compra de stock: ${p.nombre}`,categoria:'Stock',monto:expenseTotal,origen:'Compra de stock',metodoPago:'Otro',usuarioId:state.currentUser.id};tx.set(expenseRef,payload);savedExpense={id:expenseRef.id,...payload};}
      });
      if(savedMovement){mergeState('movements',[savedMovement]);const p=getProduct(productoId);if(p&&p.stock===savedMovement.stockAnterior)p.stock=savedMovement.stockNuevo;}
      if(savedExpense){mergeState('expenses',[savedExpense]);if(jornadaId)delete loadedAt['expensesJourney:'+jornadaId];}
      await safeAudit('MOVIMIENTO_STOCK',`${tipo} ${productoId} x${cantidad}${tipo==='Entrada'?(withExpense?' · con gasto':' · sin gasto'):''}`);return{ok:true,gastoGenerado:withExpense,gastoMonto:expenseTotal};
    }catch(e){return{ok:false,error:e.message||'No se pudo registrar el movimiento'}}
  }
  function addToCart(productoId,qty=1){
    qty=Number(qty);
    if(!Number.isInteger(qty)||qty<=0)return{ok:false,error:'Cantidad inválida'};
    const p=getProduct(productoId);if(!p||p.estado!=='Activo'||p.stock<=0)return{ok:false,error:'Producto no disponible'};
    const i=state.cart.find(x=>x.productoId===productoId),n=(i?.cantidad||0)+qty;
    if(n>p.stock)return{ok:false,error:`Stock insuficiente (disponible: ${p.stock})`};
    i?i.cantidad=n:state.cart.push({productoId,cantidad:qty});return{ok:true};
  }
  function updateCartQty(id,c){
    c=Number(c);
    const p=getProduct(id);if(!p)return{ok:false,error:'Producto no encontrado'};
    if(!Number.isInteger(c))return{ok:false,error:'Cantidad inválida'};
    if(c<=0){state.cart=state.cart.filter(x=>x.productoId!==id);return{ok:true};}
    if(c>p.stock)return{ok:false,error:`Máximo ${p.stock} unidades`};
    const i=state.cart.find(x=>x.productoId===id);if(i)i.cantidad=c;return{ok:true};
  }
  function removeFromCart(id){state.cart=state.cart.filter(x=>x.productoId!==id)} function clearCart(){state.cart=[]}
  const toCents=n=>Math.round((Number(n)+Number.EPSILON)*100);
  function priceProductLine(p,qty,enabled=canApplyDiscount()){
    const cantidad=Number(qty),price=Number(p?.precioVenta||0);
    const subtotalCents=toCents(price*cantidad);
    const promo=productPromotion(p);
    const eligible=promo.enabled&&cantidad>=promo.minQty;
    const configuredCents=promo.type==='amount'?toCents(promo.amount)*cantidad:Math.round(subtotalCents*promo.percent/100);
    // Mantén el comportamiento anterior hasta 20% y un saldo positivo por línea.
    const previousCap=promo.type==='percent'&&promo.percent<=20?Math.floor(subtotalCents/5):subtotalCents;
    const discountCents=enabled&&eligible?Math.max(0,Math.min(configuredCents,previousCap,subtotalCents-1)):0;
    return {subtotal:subtotalCents/100,discount:discountCents/100,total:(subtotalCents-discountCents)/100,percent:promo.percent,amount:promo.amount,type:promo.type,value:promo.value,minQty:promo.minQty,enabled:promo.enabled,eligible,applied:enabled&&discountCents>0};
  }
  function priceCartLines(lines,enabled){
    let gross=0,automatic=0;
    const priced=lines.map(({p,qty,id})=>{
      const line=priceProductLine(p,qty,enabled);
      gross+=toCents(line.subtotal);automatic+=toCents(line.discount);
      return {id,qty,...line,unitPrice:Number(p?.precioVenta||0)};
    });
    const signature=JSON.stringify(priced.map(l=>[l.id,l.qty,l.unitPrice,l.discount,l.applied?l.percent:0,l.applied?l.amount:0,l.applied?l.minQty:1]));
    return {subtotal:gross/100,autoDiscount:automatic/100,net:(gross-automatic)/100,lines:priced,signature};
  }
  // V55: el único descuento de una venta proviene de las promociones del catálogo.
  // Se mantienen los campos históricos del comprobante, siempre en cero en nuevas ventas.
  function quotePricing(pricing,type='amount',value=0){
    const raw=Number(value),gross=toCents(pricing.subtotal),auto=toCents(pricing.autoDiscount),total=gross-auto;
    return {...pricing,type:'amount',value:raw,manualDiscount:0,discount:auto/100,total:total/100,
      valid:Number.isFinite(raw)&&raw===0&&total>0,manualLimit:0,adminRequired:false,pricingSignature:pricing.signature};
  }
  function getCartPricing(){
    return priceCartLines(state.cart.map(i=>({id:i.productoId,qty:i.cantidad,p:getProduct(i.productoId)})),canApplyDiscount());
  }
  function getCartTotal(){return getCartPricing().subtotal;}
  function getSaleQuote(type,value){return quotePricing(getCartPricing(),type,value);}
  let validatedCashId=null;
  async function ensureCashLock(caja,{force=false}={}){
    const u=state.currentUser;
    if(!u||!caja?.id)return{ok:false,error:'Caja inválida'};
    if(!force&&validatedCashId===caja.id)return{ok:true};
    const lockRef=db.collection('cashLocks').doc(u.id);
    try{
      await db.runTransaction(async tx=>{
        const lockSnap=await tx.get(lockRef);
        if(lockSnap.exists && lockSnap.data().cajaId===caja.id){
          if(lockSnap.data().estado!=='Abierta'||lockSnap.data().usuarioId!==u.id||lockSnap.data().jornadaId!==(caja.jornadaId||caja.id))throw Error('El bloqueo de caja está inconsistente. Solicita revisión al administrador.');
          return;
        }
        let otherCashSnap=null;
        if(lockSnap.exists && lockSnap.data().cajaId){
          otherCashSnap=await tx.get(db.collection('cashSessions').doc(lockSnap.data().cajaId));
        }
        if(otherCashSnap?.exists && otherCashSnap.data().estado==='Abierta')throw Error('Existe otra caja abierta vinculada a tu usuario');
        tx.set(lockRef,{usuarioId:u.id,cajaId:caja.id,jornadaId:caja.jornadaId||caja.id,estado:'Abierta',fecha:caja.fecha||today(),hora:caja.hora||limaParts().hora,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      });
      trackUsage('reads',1);trackUsage('writes',1);validatedCashId=caja.id;return{ok:true};
    }catch(e){return{ok:false,error:e.message||'No se pudo validar la caja activa'}}
  }
  async function confirmSale(paymentInput,discountInput={}){
    const u=state.currentUser;
    if(!u||!isActive(u))return{ok:false,error:'Sesión no válida'};
    if(!state.cart.length)return{ok:false,error:'Carrito vacío'};
    const requestedDiscount=Number(discountInput?.value??0);
    if(requestedDiscount!==0||Number(discountInput?.manualDiscount??0)!==0)return{ok:false,error:'El descuento adicional no está disponible. Solo se aplican promociones configuradas por el administrador.'};
    if(state.cart.length>100)return{ok:false,error:'La venta excede el máximo de 100 productos distintos'};
    const allowed=['Efectivo','Yape','Plin','Tarjeta'];
    const split=Array.isArray(paymentInput);
    let requestedPayments=[];
    if(split){
      requestedPayments=paymentInput.map(p=>({metodo:String(p?.metodo||''),monto:+Number(p?.monto||0).toFixed(2)}));
      if(requestedPayments.length!==2)return{ok:false,error:'El pago por separado debe tener exactamente 2 partes'};
      if(requestedPayments.some(p=>!allowed.includes(p.metodo)))return{ok:false,error:'Uno de los métodos de pago no es válido'};
      if(requestedPayments[0].metodo===requestedPayments[1].metodo)return{ok:false,error:'Selecciona dos métodos de pago diferentes'};
      if(requestedPayments.some(p=>!Number.isFinite(p.monto)||p.monto<=0))return{ok:false,error:'Cada parte del pago debe ser mayor a S/ 0.00'};
    }else{
      const metodo=String(paymentInput||'');
      if(!allowed.includes(metodo))return{ok:false,error:'Método de pago inválido'};
      requestedPayments=[{metodo,monto:null}];
    }
    for(const i of state.cart){
      if(!i?.productoId||!Number.isInteger(Number(i.cantidad))||Number(i.cantidad)<=0)return{ok:false,error:'El carrito contiene una cantidad inválida'};
    }
    const cartSnapshot=state.cart.map(i=>({...i}));
    if(new Set(cartSnapshot.map(i=>i.productoId)).size!==cartSnapshot.length)return{ok:false,error:'El carrito contiene productos duplicados'};
    await refreshDailyContext();
    const caja=getOpenCash(u.id);
    if(!caja)return{ok:false,error:'Debes abrir una jornada antes de registrar una venta'};
    const jornada=getOpenJourney(u.id)||await ensureJourneyForOpenCash(caja);
    if(!jornada)return{ok:false,error:'No se pudo validar la jornada activa'};
    const lock=await ensureCashLock(caja);if(!lock.ok)return lock;
    const saleRef=db.collection('sales').doc();
    let savedPayments=[],savedMethod='',savedQuote=null;
    try{
      await db.runTransaction(async tx=>{
        // La configuración y el precio se vuelven a leer dentro de la misma transacción.
        const snaps=[];
        for(const i of cartSnapshot)snaps.push([i,await tx.get(db.collection('products').doc(i.productoId))]);
        const lines=[];
        for(const [i,s] of snaps){
          if(!s.exists)throw Error('Uno de los productos ya no existe');
          const p=s.data(),qty=Number(i.cantidad),stock=Number(p.stock),precioVenta=Number(p.precioVenta),precioCompra=Number(p.precioCompra||0);
          if(p.estado!=='Activo')throw Error(`${p.nombre||'Producto'} no está activo`);
          if(!Number.isInteger(stock)||stock<qty)throw Error(`Stock insuficiente para ${p.nombre||'producto'}`);
          if(!Number.isFinite(precioVenta)||precioVenta<0||!Number.isFinite(precioCompra)||precioCompra<0)throw Error(`Precio inválido en ${p.nombre||'producto'}`);
          lines.push({id:s.id,qty,p,s,stock,precioCompra});
        }
        let promoAllowed=u.role==='admin';
        if(u.role!=='admin'&&(requestedDiscount>0||lines.some(l=>{const p=productPromotion(l.p);return p.enabled&&l.qty>=p.minQty;})||Number(discountInput.autoDiscount||0)>0)){
          const policy=await tx.get(discountPolicyRef());
          promoAllowed=policyEnabled(policy);
          if(!promoAllowed&&(requestedDiscount>0||Number(discountInput.autoDiscount||0)>0))
            throw Error('Los descuentos para empleados están desactivados. Vuelve a Confirmar pago y revisa el importe sin descuento.');
        }
        const pricing=priceCartLines(lines,promoAllowed);
        const q=quotePricing(pricing,discountInput?.type,requestedDiscount);
        if(discountInput.pricingSignature!==undefined&&(
           q.pricingSignature!==discountInput.pricingSignature||toCents(q.subtotal)!==toCents(discountInput.subtotal)||
           toCents(q.autoDiscount)!==toCents(discountInput.autoDiscount)||toCents(q.manualDiscount)!==toCents(discountInput.manualDiscount)||toCents(q.total)!==toCents(discountInput.total))){
          throw Error('El precio o descuento cambió. Vuelve a Confirmar pago y revisa el nuevo importe antes de cobrar.');
        }
        if(!q.valid)throw Error('El descuento debe ser válido y el total debe ser mayor a S/ 0.00');
        const subtotal=q.subtotal,descuentoMonto=q.discount,total=q.total;
        const descuentoTipo='amount',descuentoValor=descuentoMonto;
        const descuentoProductoMonto=q.autoDiscount,descuentoManualMonto=0,descuentoManualTipo='amount',descuentoManualValor=0;
        const items=[];let costo=0;
        for(let idx=0;idx<lines.length;idx++){
          const {p,qty,s,stock,precioCompra}=lines[idx],l=pricing.lines[idx];
          items.push({productoId:s.id,nombre:String(p.nombre||''),cantidad:qty,precioUnitario:l.unitPrice,costoUnitario:precioCompra,subtotal:l.subtotal,
            descuentoPorcentaje:l.applied?l.percent:0,descuentoMontoUnitario:l.applied?l.amount:0,descuentoMinimo:l.applied?l.minQty:1,descuentoMonto:l.discount,subtotalNeto:l.total});
          costo+=precioCompra*qty;
        }
        // Las reglas contrastan al menos una línea autorizada con el catálogo en toda venta con descuento.
        const promoAutorizacionIndice=pricing.lines.findIndex(l=>l.applied&&l.discount>0);
        costo=+costo.toFixed(2);
        // Solo después de verificar precios y descuentos se preparan las escrituras.
        for(const {p,qty,s,stock} of lines){
          tx.update(s.ref,{stock:stock-qty});
          const t=limaParts();
          tx.set(db.collection('movements').doc(),{...t,jornadaId:jornada.id,cajaId:caja.id,productoId:s.id,productoNombre:String(p.nombre||''),tipo:'Venta',cantidad:qty,stockAnterior:stock,stockNuevo:stock-qty,usuarioId:u.id,motivo:`Venta ${saleRef.id}`});
        }
        if(split){
          const paymentTotal=+requestedPayments.reduce((a,p)=>a+Number(p.monto||0),0).toFixed(2);
          if(Math.abs(paymentTotal-total)>0.009)throw Error(`Las dos partes deben sumar exactamente ${total.toFixed(2)}`);
          savedPayments=requestedPayments.map(p=>({metodo:p.metodo,monto:+p.monto.toFixed(2)}));
          savedMethod='Pago separado';
        }else{
          savedPayments=[{metodo:requestedPayments[0].metodo,monto:total}];
          savedMethod=requestedPayments[0].metodo;
        }
        savedQuote=q;const t=limaParts();
        tx.set(saleRef,{...t,numero:`V-${saleRef.id.slice(0,6).toUpperCase()}`,empleadoId:u.id,empleadoNombre:`${u.nombres} ${u.apellidos}`.trim(),cajaId:caja.id,jornadaId:jornada.id,items,subtotal,descuentoTipo,descuentoValor,descuentoMonto,descuentoProductoMonto,descuentoManualMonto,descuentoManualTipo,descuentoManualValor,...(descuentoMonto>0?{promoAutorizacionIndice}:{}),total,costoTotal:costo,metodoPago:savedMethod,pagos:savedPayments,estado:'Completada',createdAt:firebase.firestore.FieldValue.serverTimestamp()});
      });
      trackUsage('reads',state.cart.length);trackUsage('writes',1+state.cart.length*2);
      delete loadedAt[`cashSales:${caja.id}`];delete loadedAt[`journeySalesAdmin:${jornada.id}`];
      state.cart=[];await safeAudit('VENTA',`${saleRef.id} · ${savedPayments.map(p=>`${p.metodo} S/${p.monto.toFixed(2)}`).join(' + ')}`);
      return{ok:true,sale:{id:saleRef.id,numero:`V-${saleRef.id.slice(0,6).toUpperCase()}`,metodoPago:savedMethod,pagos:savedPayments,subtotal:savedQuote?.subtotal,descuentoMonto:savedQuote?.discount,descuentoProductoMonto:savedQuote?.autoDiscount,total:savedQuote?.total}};
    }catch(e){
      console.warn('Venta no registrada:',e?.code||e?.message);
      if(e?.code==='permission-denied'||e?.code==='firestore/permission-denied'||/missing or insufficient permissions/i.test(String(e?.message||''))){
        return{ok:false,error:Number(discountInput.autoDiscount||savedQuote?.autoDiscount||0)>0?'Firebase no autorizó esta promoción. Verifica con el administrador que el descuento esté activo y las reglas V57 estén publicadas. La venta no se registró.':'Firebase no autorizó la venta. Revisa que tu jornada esté abierta y que las reglas V57 estén publicadas. No se registró el cobro.'};
      }
      return{ok:false,error:e.message||'No se pudo registrar la venta'};
    }
  }
  async function cancelSale(id,motivo='Sin motivo'){
    motivo=String(motivo||'').trim(); if(!motivo)return{ok:false,error:'Debes indicar el motivo de anulación'};
    if(state.currentUser?.role!=='admin')return{ok:false,error:'Solo el administrador puede anular ventas'};
    try{
      const sr=db.collection('sales').doc(id);
      await db.runTransaction(async tx=>{
        // 1) TODAS las lecturas primero.
        const ss=await tx.get(sr); if(!ss.exists)throw Error('Venta no encontrada');
        const sale=ss.data(); if(sale.estado==='Anulada')throw Error('La venta ya está anulada');
        if(sale.estado!=='Completada')throw Error('La venta no se encuentra en un estado que pueda anularse');

        let cashRef=null,cashSnap=null,journeyRef=null,journeySnap=null;
        if(sale.cajaId){ cashRef=db.collection('cashSessions').doc(sale.cajaId); cashSnap=await tx.get(cashRef); }
        const journeyId=sale.jornadaId||sale.cajaId||'';
        if(journeyId){ journeyRef=db.collection('jornadas').doc(journeyId); journeySnap=await tx.get(journeyRef); }

        const items=Array.isArray(sale.items)?sale.items:[];
        if(!items.length)throw Error('La venta no contiene productos para devolver');
        const productReads=[];
        for(const i of items){
          if(!i.productoId)throw Error('La venta contiene un producto inválido');
          const ref=db.collection('products').doc(i.productoId), snap=await tx.get(ref);
          let archiveRef=null,archiveSnap=null;
          if(!snap.exists){
            archiveRef=db.collection('deletedProducts').doc(i.productoId);
            archiveSnap=await tx.get(archiveRef);
          }
          if(!snap.exists&&!archiveSnap?.exists)throw Error(`Producto no encontrado ni archivado: ${i.nombre||i.productoId}`);
          const qty=Number(i.cantidad||0); if(!Number.isFinite(qty)||qty<=0)throw Error(`Cantidad inválida en ${i.nombre||'producto'}`);
          productReads.push({item:i,ref,snap,archiveRef,archiveSnap,qty});
        }

        // 2) Escrituras después de terminar las lecturas.
        const t=limaParts();
        for(const x of productReads){
          if(x.snap.exists){
            const old=Number(x.snap.data().stock||0),neu=old+x.qty;
            tx.update(x.ref,{stock:neu});
            tx.set(db.collection('movements').doc(),{...t,jornadaId:sale.jornadaId||sale.cajaId||null,cajaId:sale.cajaId||null,productoId:x.item.productoId,productoNombre:x.item.nombre||x.snap.data().nombre||'',tipo:'Devolución',cantidad:x.qty,stockAnterior:old,stockNuevo:neu,usuarioId:state.currentUser.id,motivo:`Anulación ${id}: ${motivo}`});
          }else{
            // El producto fue eliminado del catálogo. La devolución se conserva en su archivo
            // para no revivirlo ni perder trazabilidad del stock histórico.
            const archived=x.archiveSnap.data(),old=Number(archived.stockDevueltoPorAnulaciones||0),neu=old+x.qty;
            tx.update(x.archiveRef,{stockDevueltoPorAnulaciones:neu,ultimaDevolucionFecha:t.fecha,ultimaDevolucionHora:t.hora,ultimaVentaAnuladaId:id});
            tx.set(db.collection('movements').doc(),{...t,jornadaId:sale.jornadaId||sale.cajaId||null,cajaId:sale.cajaId||null,productoId:x.item.productoId,productoNombre:x.item.nombre||archived.nombre||'',tipo:'Devolución',cantidad:x.qty,stockAnterior:old,stockNuevo:neu,productoEliminado:true,usuarioId:state.currentUser.id,motivo:`Anulación ${id}: ${motivo} · producto eliminado del catálogo`});
          }
        }

        // Si la caja ya fue cerrada, mantener su resumen contable consistente, incluso en pagos separados.
        if(cashSnap?.exists && cashSnap.data().estado==='Cerrada'){
          const c=cashSnap.data(), total=Number(sale.total||0), pagos=getSalePayments(sale);
          const pagoPorMetodo={Efectivo:0,Yape:0,Plin:0,Tarjeta:0};
          pagos.forEach(p=>{pagoPorMetodo[p.metodo]+=Number(p.monto||0)});
          const patch={
            totalVentasDia:+Math.max(0,Number(c.totalVentasDia||0)-total).toFixed(2),
            cantidadVentasDia:Math.max(0,Number(c.cantidadVentasDia||0)-1),
            ajustePorAnulacion:true,
            ultimaAnulacionId:id,
            ultimaAnulacionFecha:t.fecha,
            ultimaAnulacionHora:t.hora
          };
          if(c.totalDescuentos!=null)patch.totalDescuentos=money(Math.max(0,Number(c.totalDescuentos)-money(sale.descuentoMonto||0)));
          const fields={Efectivo:'efectivoVentas',Yape:'yapeVentas',Plin:'plinVentas',Tarjeta:'tarjetaVentas'};
          Object.entries(fields).forEach(([metodo,field])=>{
            const amount=Number(pagoPorMetodo[metodo]||0);
            if(amount>0)patch[field]=+Math.max(0,Number(c[field]||0)-amount).toFixed(2);
          });
          if(pagoPorMetodo.Efectivo>0){
            patch.esperado=+Math.max(0,Number(c.esperado||0)-pagoPorMetodo.Efectivo).toFixed(2);
            patch.diferencia=c.real==null?null:money(Number(c.real)-patch.esperado);
          }
          tx.update(cashRef,patch);
        }
        // Mantener también el resumen de la jornada cerrada consistente.
        if(journeySnap?.exists && journeySnap.data().estado==='Cerrada'){
          const j=journeySnap.data(), total=Number(sale.total||0), pagos=getSalePayments(sale);
          const pagoPorMetodo={Efectivo:0,Yape:0,Plin:0,Tarjeta:0};
          pagos.forEach(p=>{pagoPorMetodo[p.metodo]+=Number(p.monto||0)});
          const jpatch={
            totalVentas:+Math.max(0,Number(j.totalVentas||0)-total).toFixed(2),
            cantidadVentas:Math.max(0,Number(j.cantidadVentas||0)-1),
            ajustePorAnulacion:true,
            ultimaAnulacionId:id,
            ultimaAnulacionFecha:t.fecha,
            ultimaAnulacionHora:t.hora
          };
          if(j.totalDescuentos!=null)jpatch.totalDescuentos=money(Math.max(0,Number(j.totalDescuentos)-money(sale.descuentoMonto||0)));
          const fields={Efectivo:'efectivoVentas',Yape:'yapeVentas',Plin:'plinVentas',Tarjeta:'tarjetaVentas'};
          Object.entries(fields).forEach(([metodo,field])=>{
            const amount=Number(pagoPorMetodo[metodo]||0);
            if(amount>0)jpatch[field]=+Math.max(0,Number(j[field]||0)-amount).toFixed(2);
          });
          if(pagoPorMetodo.Efectivo>0){
            jpatch.efectivoEsperado=+Math.max(0,Number(j.efectivoEsperado||0)-pagoPorMetodo.Efectivo).toFixed(2);
            jpatch.diferencia=j.efectivoReal==null?null:money(Number(j.efectivoReal)-jpatch.efectivoEsperado);
          }
          tx.update(journeyRef,jpatch);
        }
        tx.update(sr,{estado:'Anulada',motivoAnulacion:motivo,anuladaPor:state.currentUser.id,fechaAnulacion:t.fecha,horaAnulacion:t.hora});
      });
      // Reflejar de inmediato la anulación en memoria, incluso si la venta pertenece
      // a un día anterior y ya no está cubierta por el listener de "hoy".
      const localSale=state.sales.find(x=>x.id===id);
      if(localSale){const t=limaParts();Object.assign(localSale,{estado:'Anulada',motivoAnulacion:motivo,anuladaPor:state.currentUser.id,fechaAnulacion:t.fecha,horaAnulacion:t.hora});}
      await safeAudit('ANULAR_VENTA',`${id}: ${motivo}`);
      return{ok:true};
    }catch(e){
      console.error('Error anulando venta:',e);
      return{ok:false,error:e?.code==='permission-denied'?'Firestore rechazó la anulación. Publica las reglas incluidas en esta versión.':(e.message||'No se pudo anular la venta')};
    }
  }

  async function addExpense(data){
    const concepto=String(data?.concepto||'').trim();
    const categoria=String(data?.categoria||'Otros').trim();
    const monto=Number(data?.monto);
    const u=state.currentUser;
    if(!u)return{ok:false,error:'Sesión no válida'};
    if(u.role!=='admin')return{ok:false,error:'Solo el administrador puede registrar gastos manuales'};
    if(!concepto)return{ok:false,error:'Ingresa el concepto del gasto'};
    if(!Number.isFinite(monto)||monto<=0)return{ok:false,error:'Ingresa un monto válido mayor a S/ 0.00'};
    const permitidas=['Alquiler','Servicios','Personal','Mantenimiento','Otros'];
    if(!permitidas.includes(categoria))return{ok:false,error:'Selecciona una categoría válida'};
    const metodoPago=String(data?.metodoPago||'Otro').trim();
    const metodos=['Efectivo','Yape','Plin','Tarjeta','Otro'];
    if(!metodos.includes(metodoPago))return{ok:false,error:'Selecciona una forma de pago válida'};
    const t=limaParts();
    const jornadaId=journeyIdForCurrent();
    const payload={...t,...(jornadaId?{jornadaId,cajaId:jornadaId}:{}),concepto,categoria,monto:+monto.toFixed(2),metodoPago,origen:'Manual',usuarioId:u.id,usuarioNombre:`${u.nombres||''} ${u.apellidos||''}`.trim(),createdAt:firebase.firestore.FieldValue.serverTimestamp()};
    try{
      const ref=await db.collection('expenses').add(payload);trackUsage('writes',1);
      if(!state.expenses.some(e=>e.id===ref.id))state.expenses.push({id:ref.id,...payload});if(jornadaId)delete loadedAt['expensesJourney:'+jornadaId];
      try{await safeAudit('REGISTRAR_GASTO',`${concepto} · S/${monto.toFixed(2)}`)}catch(err){console.warn('Auditoría gasto:',err)}
      return{ok:true,id:ref.id};
    }catch(e){
      console.error('Error registrando gasto:',e);
      return{ok:false,error:e?.code==='permission-denied'?'Firestore no permitió registrar el gasto. Verifica que ingresaste como administrador y que las reglas estén publicadas.':(e.message||'No se pudo registrar el gasto')};
    }
  }

  async function updateExpense(id,data){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede editar gastos'};
    const e=state.expenses.find(x=>x.id===id);if(!e)return{ok:false,error:'Gasto no encontrado'};

    const concepto=String(data?.concepto??e.concepto??'').trim();
    const categoria=String(data?.categoria??e.categoria??'Otros').trim();
    const monto=Number(data?.monto??e.monto);
    const metodoPago=String(data?.metodoPago??e.metodoPago??'Otro').trim();
    const permitidas=['Stock','Alquiler','Servicios','Personal','Mantenimiento','Otros'];
    const metodos=['Efectivo','Yape','Plin','Tarjeta','Otro'];
    if(!concepto)return{ok:false,error:'Ingresa el concepto del gasto'};
    if(!permitidas.includes(categoria))return{ok:false,error:'Selecciona una categoría válida'};
    if(!Number.isFinite(monto)||monto<=0)return{ok:false,error:'Ingresa un monto válido mayor a S/ 0.00'};
    if(!metodos.includes(metodoPago))return{ok:false,error:'Selecciona una forma de pago válida'};
    const patch={concepto,categoria,monto:+monto.toFixed(2),metodoPago};
    try{
      const expRef=db.collection('expenses').doc(id);
      const jornadaId=e.jornadaId||e.cajaId||'';
      if(jornadaId){
        const journeyRef=db.collection('jornadas').doc(jornadaId),cashRef=db.collection('cashSessions').doc(e.cajaId||jornadaId);
        await db.runTransaction(async tx=>{
          const [expSnap,jSnap,cSnap]=await Promise.all([tx.get(expRef),tx.get(journeyRef),tx.get(cashRef)]);
          if(!expSnap.exists)throw Error('Gasto no encontrado');
          const old=expSnap.data();
          tx.set(db.collection('expenseRevisions').doc(),{gastoId:id,accion:'EDITAR',anterior:old,nuevo:patch,usuarioId:state.currentUser.id,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
          tx.update(expRef,patch);
          if(jSnap.exists&&jSnap.data().estado==='Cerrada'){
            const j=jSnap.data(),oldCash=String(old.metodoPago||'Otro')==='Efectivo'?Number(old.monto||0):0,newCash=metodoPago==='Efectivo'?Number(patch.monto||0):0;
            const delta=Number(patch.monto||0)-Number(old.monto||0),deltaCash=newCash-oldCash;
            const expected=+(Number(j.efectivoEsperado||0)-deltaCash).toFixed(2);
            tx.update(journeyRef,{totalGastos:+Math.max(0,Number(j.totalGastos||0)+delta).toFixed(2),gastosEfectivo:+Math.max(0,Number(j.gastosEfectivo||0)+deltaCash).toFixed(2),efectivoEsperado:expected,diferencia:j.efectivoReal==null?null:money(Number(j.efectivoReal)-expected),ajustePorGasto:true,ultimoGastoAjustadoId:id});
            if(cSnap.exists&&cSnap.data().estado==='Cerrada'){
              const c=cSnap.data(),cExpected=+(Number(c.esperado||0)-deltaCash).toFixed(2);
              tx.update(cashRef,{...(c.totalGastos!=null?{totalGastos:money(Math.max(0,Number(c.totalGastos)+delta))}:{}),gastosEfectivo:+Math.max(0,Number(c.gastosEfectivo||0)+deltaCash).toFixed(2),esperado:cExpected,diferencia:c.real==null?null:money(Number(c.real)-cExpected),ajustePorGasto:true,ultimoGastoAjustadoId:id});
            }
          }
        });
      }else await db.runTransaction(async tx=>{
        const snap=await tx.get(expRef);if(!snap.exists)throw Error('Gasto no encontrado');
        tx.set(db.collection('expenseRevisions').doc(),{gastoId:id,accion:'EDITAR',anterior:snap.data(),nuevo:patch,usuarioId:state.currentUser.id,createdAt:firebase.firestore.FieldValue.serverTimestamp()});
        tx.update(expRef,patch);
      });
      Object.assign(e,patch);
      if(jornadaId){delete loadedAt.journeyHistory;delete loadedAt['expensesJourney:'+jornadaId];}
      await safeAudit('EDITAR_GASTO',`${id}: ${concepto} · S/${monto.toFixed(2)}`);
      return{ok:true};
    }catch(err){return{ok:false,error:err.message||'No se pudo editar el gasto'}}
  }
  async function deleteExpense(id){
    if(!requireAdminStore())return{ok:false,error:'Solo el administrador puede eliminar gastos'};
    const e=state.expenses.find(x=>x.id===id);if(!e)return{ok:false,error:'Gasto no encontrado'};

    try{
      const expRef=db.collection('expenses').doc(id),jornadaId=e.jornadaId||e.cajaId||'';
      if(jornadaId){
        const journeyRef=db.collection('jornadas').doc(jornadaId),cashRef=db.collection('cashSessions').doc(e.cajaId||jornadaId);
        await db.runTransaction(async tx=>{
          const [expSnap,jSnap,cSnap]=await Promise.all([tx.get(expRef),tx.get(journeyRef),tx.get(cashRef)]);
          if(!expSnap.exists)throw Error('Gasto no encontrado');
          const old=expSnap.data();
          tx.set(db.collection('deletedExpenses').doc(id),{...old,originalId:id,eliminadoPor:state.currentUser.id,deletedAt:firebase.firestore.FieldValue.serverTimestamp()});
          tx.delete(expRef);
          if(jSnap.exists&&jSnap.data().estado==='Cerrada'){
            const j=jSnap.data(),cashAmount=String(old.metodoPago||'Otro')==='Efectivo'?Number(old.monto||0):0;
            const expected=+(Number(j.efectivoEsperado||0)+cashAmount).toFixed(2);
            tx.update(journeyRef,{totalGastos:+Math.max(0,Number(j.totalGastos||0)-Number(old.monto||0)).toFixed(2),gastosEfectivo:+Math.max(0,Number(j.gastosEfectivo||0)-cashAmount).toFixed(2),efectivoEsperado:expected,diferencia:j.efectivoReal==null?null:money(Number(j.efectivoReal)-expected),ajustePorGasto:true,ultimoGastoAjustadoId:id});
            if(cSnap.exists&&cSnap.data().estado==='Cerrada'){
              const c=cSnap.data(),cExpected=+(Number(c.esperado||0)+cashAmount).toFixed(2);
              tx.update(cashRef,{...(c.totalGastos!=null?{totalGastos:money(Math.max(0,Number(c.totalGastos)-Number(old.monto||0)))}:{}),gastosEfectivo:+Math.max(0,Number(c.gastosEfectivo||0)-cashAmount).toFixed(2),esperado:cExpected,diferencia:c.real==null?null:money(Number(c.real)-cExpected),ajustePorGasto:true,ultimoGastoAjustadoId:id});
            }
          }
        });
      }else await db.runTransaction(async tx=>{
        const snap=await tx.get(expRef);if(!snap.exists)throw Error('Gasto no encontrado');
        tx.set(db.collection('deletedExpenses').doc(id),{...snap.data(),originalId:id,eliminadoPor:state.currentUser.id,deletedAt:firebase.firestore.FieldValue.serverTimestamp()});
        tx.delete(expRef);
      });
      state.expenses=state.expenses.filter(x=>x.id!==id);
      if(jornadaId){delete loadedAt.journeyHistory;delete loadedAt['expensesJourney:'+jornadaId];}
      await safeAudit('ELIMINAR_GASTO',`${id}: ${e.concepto||''} · S/${Number(e.monto||0).toFixed(2)}`);
      return{ok:true};
    }catch(err){return{ok:false,error:err.message||'No se pudo eliminar el gasto'}}
  }

  function today(){return limaParts().fecha} function salesToday(){return state.sales.filter(s=>s.fecha===today()&&s.estado!=='Anulada')} function expensesToday(){return state.expenses.filter(e=>e.fecha===today())} function totalSales(fn){return (fn?state.sales.filter(fn):state.sales).filter(s=>s.estado!=='Anulada').reduce((a,b)=>a+Number(b.total||0),0)} function totalExpenses(fn){return(fn?state.expenses.filter(fn):state.expenses).reduce((a,b)=>a+Number(b.monto||0),0)}
  async function openCash(initial){
    initial=Number(initial);
    if(!Number.isFinite(initial)||initial<0)return{ok:false,error:'Monto inicial inválido'};
    const u=state.currentUser,t=limaParts();
    if(!u)return{ok:false,error:'Sesión no válida'};
    if(getOpenCash(u.id)||getOpenJourney(u.id))return{ok:false,error:'Ya tienes una jornada abierta'};

    const ref=db.collection('cashSessions').doc(), cashId=ref.id;
    const journeyRef=db.collection('jornadas').doc(cashId);
    const lockRef=db.collection('cashLocks').doc(u.id);
    const usuarioNombre=`${u.nombres||''} ${u.apellidos||''}`.trim();
    const cashPayload={...t,usuarioId:u.id,usuarioNombre,montoInicial:+initial.toFixed(2),jornadaId:cashId,estado:'Abierta',createdAt:firebase.firestore.FieldValue.serverTimestamp()};
    const journeyPayload={numero:journeyNumber(cashId),fechaApertura:t.fecha,horaApertura:t.hora,usuarioId:u.id,usuarioNombre,cajaId:cashId,montoInicial:+initial.toFixed(2),estado:'Abierta',createdAt:firebase.firestore.FieldValue.serverTimestamp()};
    try{
      await db.runTransaction(async tx=>{
        const lockSnap=await tx.get(lockRef);
        let previousCashSnap=null;
        if(lockSnap.exists && lockSnap.data().cajaId)previousCashSnap=await tx.get(db.collection('cashSessions').doc(lockSnap.data().cajaId));
        if(previousCashSnap?.exists && previousCashSnap.data().estado==='Abierta')throw Error('Ya tienes una jornada abierta en otro dispositivo o pestaña');
        tx.set(ref,cashPayload);
        tx.set(journeyRef,journeyPayload);
        tx.set(lockRef,{usuarioId:u.id,cajaId:cashId,jornadaId:cashId,estado:'Abierta',fecha:t.fecha,hora:t.hora,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      });
      trackUsage('reads',1);trackUsage('writes',3);
      if(!state.cashSessions.some(x=>x.id===cashId))state.cashSessions.push({id:cashId,...cashPayload});
      if(!state.jornadas.some(x=>x.id===cashId))state.jornadas.push({id:cashId,...journeyPayload});
      validatedCashId=cashId;
      try{await safeAudit('ABRIR_JORNADA',`${journeyPayload.numero} · Monto inicial S/${initial.toFixed(2)}`);}catch(err){console.warn('Auditoría de apertura:',err);}
      return{ok:true,id:cashId,jornadaId:cashId,numero:journeyPayload.numero};
    }catch(e){
      return{ok:false,error:e?.code==='permission-denied'?'No se pudo abrir la jornada. Publica las reglas Firestore v35 incluidas en esta versión.':(e.message||'No se pudo abrir la jornada')}
    }
  }

  // V57: mostrar solo ventas verificadas antes de permitir el cierre.
  function closePreviewSignature(summary, count){
    return JSON.stringify([summary.pay.Efectivo,summary.pay.Yape,summary.pay.Plin,summary.pay.Tarjeta,summary.totalSales,count].map(Number));
  }
  async function previewJourneyClose(expectedJourneyId){
    const u=state.currentUser,gen=fetchGeneration;
    const c=getOpenCash(u?.id),j=getOpenJourney(u?.id);
    if(!u||!isActive(u)||!c||!j||j.id!==expectedJourneyId||c.id!==j.id)return{ok:false,error:'La jornada activa cambió. Vuelve a Jornada y Caja.'};
    try{
      const [cashSnap,journeySnap,salesResult]=await Promise.all([
        db.collection('cashSessions').doc(c.id).get({source:'server'}),
        db.collection('jornadas').doc(j.id).get({source:'server'}),
        loadSalesForCash(c.id,{force:true})
      ]);
      if(gen!==fetchGeneration||state.currentUser?.id!==u.id)return{ok:false,error:'La sesión cambió'};
      if(!cashSnap.exists||!journeySnap.exists||cashSnap.metadata?.fromCache||journeySnap.metadata?.fromCache||cashSnap.metadata?.hasPendingWrites||journeySnap.metadata?.hasPendingWrites)return{ok:false,error:'No se ha confirmado la jornada activa en Firebase.'};
      const remoteCash=cashSnap.data(),remoteJourney=journeySnap.data();
      if(remoteCash.estado!=='Abierta'||remoteJourney.estado!=='Abierta'||remoteCash.usuarioId!==u.id||remoteJourney.usuarioId!==u.id||remoteJourney.cajaId!==c.id)return{ok:false,error:'La jornada ya no está abierta o no pertenece a tu sesión.'};
      if(!salesResult.ok)return{ok:false,error:'No se pudieron confirmar las ventas. Revisa tu conexión y reintenta.'};
      const sales=state.sales.filter(s=>s.empleadoId===u.id&&s.cajaId===c.id&&s.estado!=='Anulada');
      const summary=journeyFinancialSummary({...remoteJourney,montoInicial:remoteCash.montoInicial,estado:'Abierta'},sales,[]);
      return{ok:true,summary,signature:closePreviewSignature(summary,sales.length)};
    }catch(e){return{ok:false,error:'No se pudo comprobar el resumen de ventas en Firebase. Revisa la conexión y vuelve a intentar.'};}
  }

  async function closeCash(onProgress=()=>{},expectedJourneyId=null,expectedPreview=null){
    if(typeof onProgress!=='function')return{ok:false,error:'Actualiza el sistema para finalizar la jornada'};
    if(typeof expectedPreview!=='string'||!expectedPreview)return{ok:false,error:'Primero revisa el resumen de ventas antes de cerrar.',requiresPreview:true};
    const u=state.currentUser,c=getOpenCash(u?.id);
    if(!c)return{ok:false,error:'No hay una jornada abierta'};
    if(expectedJourneyId&&(c.jornadaId||c.id)!==expectedJourneyId)return{ok:false,error:'La jornada activa cambió. Vuelve a la pantalla de caja y verifica el cierre.'};
    try{
      onProgress({step:1,total:3,message:'Verificando la jornada y su caja activa…'});
      const jornada=await ensureJourneyForOpenCash(c);
      if(!jornada||jornada.estado!=='Abierta'||jornada.usuarioId!==u.id||jornada.cajaId!==c.id)throw Error('No se pudo verificar la jornada activa');
      const lock=await ensureCashLock(c,{force:true});
      if(!lock.ok)throw Error(lock.error);
      onProgress({step:2,total:3,message:'Consultando ventas, gastos e ingresos/retiros en Firebase…'});
      const [loadedSales,loadedExpenses,loadedCashMovements]=await Promise.all([
        loadSalesForCash(c.id,{force:true}),
        loadExpensesForJourney(jornada.id,{force:true}),
        loadCashMovementsForJourney(jornada.id,{force:true})
      ]);
      if(!loadedSales.ok)throw Error(loadedSales.error||'No se pudieron cargar las ventas de esta jornada');
      if(!loadedExpenses.ok)throw Error('Cierre bloqueado: no se pudieron verificar todos los gastos: '+(loadedExpenses.error||''));
      if(!loadedCashMovements.ok)throw Error('Cierre bloqueado: no se pudieron verificar todos los movimientos de caja: '+(loadedCashMovements.error||''));
      const ventas=state.sales.filter(s=>s.empleadoId===u.id&&s.cajaId===c.id&&s.estado!=='Anulada');
      const gastos=state.expenses.filter(e=>(e.jornadaId===jornada.id||e.cajaId===c.id)&&e.estado!=='Anulado'&&e.estado!=='Anulada');
      const movCaja=state.cashMovements.filter(m=>m.jornadaId===jornada.id||m.cajaId===c.id);
      const summary=journeyFinancialSummary({...jornada,montoInicial:c.montoInicial,estado:'Abierta'},ventas,gastos);
      const signature=closePreviewSignature(summary,ventas.length);
      if(signature!==expectedPreview)return{ok:false,requiresReview:true,summary,signature,error:'Las ventas cambiaron desde la revisión. Comprueba los importes actualizados y confirma nuevamente.'};
      const {pay,totalSales:totalVentas,totalExpenses:totalGastos,totalDiscounts:totalDescuentos}=summary;
      const efectivo=pay.Efectivo,yape=pay.Yape,plin=pay.Plin,tarjeta=pay.Tarjeta;
      const gastosEfectivo=+gastos.filter(e=>String(e.metodoPago||'Otro')==='Efectivo').reduce((a,e)=>a+Number(e.monto||0),0).toFixed(2);
      const ingresosEfectivo=+movCaja.filter(m=>m.tipo==='Ingreso').reduce((a,m)=>a+Number(m.monto||0),0).toFixed(2);
      const retirosEfectivo=+movCaja.filter(m=>m.tipo==='Retiro').reduce((a,m)=>a+Number(m.monto||0),0).toFixed(2);
      const esperado=+(Number(c.montoInicial||0)+efectivo+ingresosEfectivo-retirosEfectivo-gastosEfectivo).toFixed(2);
      const t=limaParts();
      const duracionMinutos=journeyDurationMinutes(jornada,t);
      const ref=db.collection('cashSessions').doc(c.id), journeyRef=db.collection('jornadas').doc(jornada.id), lockRef=db.collection('cashLocks').doc(u.id);
      const closeSummary={
        estado:'Cerrada',fechaCierre:t.fecha,horaCierre:t.hora,totalVentasDia:totalVentas,cantidadVentasDia:ventas.length,totalDescuentos,totalGastos,
        efectivoVentas:+efectivo.toFixed(2),yapeVentas:+yape.toFixed(2),plinVentas:+plin.toFixed(2),tarjetaVentas:+tarjeta.toFixed(2),
        ingresosEfectivo,retirosEfectivo,gastosEfectivo,esperado:+esperado.toFixed(2),real:null,diferencia:null,closedAt:firebase.firestore.FieldValue.serverTimestamp()
      };
      const employeeMap=new Map();
      ventas.forEach(v=>{if(v.empleadoId)employeeMap.set(v.empleadoId,v.empleadoNombre||`${u.nombres||''} ${u.apellidos||''}`.trim())});
      if(!employeeMap.size)employeeMap.set(u.id,`${u.nombres||''} ${u.apellidos||''}`.trim());
      const journeySummary={
        estado:'Cerrada',fechaCierre:t.fecha,horaCierre:t.hora,duracionMinutos,
        totalVentas,cantidadVentas:ventas.length,totalGastos,totalDescuentos,
        efectivoVentas:+efectivo.toFixed(2),yapeVentas:+yape.toFixed(2),plinVentas:+plin.toFixed(2),tarjetaVentas:+tarjeta.toFixed(2),
        ingresosEfectivo,retirosEfectivo,gastosEfectivo,efectivoEsperado:+esperado.toFixed(2),efectivoReal:null,diferencia:null,
        empleadoIds:[...employeeMap.keys()],empleadoNombres:[...employeeMap.values()],
        closedAt:firebase.firestore.FieldValue.serverTimestamp()
      };
      onProgress({step:3,total:3,message:'Guardando el cierre y comprobando el resultado…'});
      await db.runTransaction(async tx=>{
        const [snap,jSnap,lockSnap]=await Promise.all([tx.get(ref),tx.get(journeyRef),tx.get(lockRef)]);
        if(!snap.exists||snap.data().estado!=='Abierta')throw Error('La caja de esta jornada ya no está abierta');
        if(!jSnap.exists||jSnap.data().estado!=='Abierta')throw Error('La jornada ya no está abierta');
        if(!lockSnap.exists||lockSnap.data().cajaId!==c.id||lockSnap.data().estado!=='Abierta')throw Error('El bloqueo de caja no coincide; se canceló el cierre por seguridad');
        tx.update(ref,closeSummary);
        tx.update(journeyRef,journeySummary);
        tx.delete(lockRef);
      });
      const local=state.cashSessions.find(x=>x.id===c.id);if(local)Object.assign(local,closeSummary,{closedAt:new Date()});
      const localJ=state.jornadas.find(x=>x.id===jornada.id);if(localJ)Object.assign(localJ,journeySummary,{closedAt:new Date()});
      validatedCashId=null;
      void safeAudit('CERRAR_JORNADA',`${jornada.numero||journeyNumber(jornada.id)} · Ventas S/${totalVentas.toFixed(2)} · Gastos S/${totalGastos.toFixed(2)} · Descuentos S/${totalDescuentos.toFixed(2)}`);
      return{ok:true,summary,totalVentasDia:totalVentas,totalGastos,duracionMinutos,jornadaId:jornada.id,numero:jornada.numero||journeyNumber(jornada.id)};
    }catch(e){return{ok:false,error:e?.code==='permission-denied'?'Firebase no autorizó el cierre. Pide al administrador publicar las reglas V57.':(e.message||'No se pudo cerrar la jornada')}}
  }


  // ===== V49: REINICIO VERIFICADO Y REANUDABLE =====
  let resetAuthorization=null;
  const RESET_COLLECTIONS=[
    ['cashLocks','Bloqueos de caja'],['cashSessions','Sesiones de caja'],['jornadas','Jornadas'],
    ['cashMovements','Ingresos y retiros'],['sales','Ventas'],['expenses','Gastos'],['movements','Movimientos de inventario'],
    ['products','Productos'],['deletedProducts','Productos eliminados'],['categories','Categorías'],
    ['deletedCategories','Categorías eliminadas'],['audits','Auditoría'],['deletedExpenses','Gastos eliminados'],
    ['expenseRevisions','Revisiones de gastos'],['users','Perfiles de usuarios']
  ];
  function cancelResetAuthorization(){resetAuthorization=null;}
  async function verifyResetPassword(password){
    cancelResetAuthorization();
    const u=state.currentUser, authUser=fbAuth.currentUser;
    if(!requireAdminStore()||!authUser||authUser.uid!==u.id||!authUser.email)return{ok:false,error:'Inicia sesión con una cuenta de administrador activa.'};
    if(!password)return{ok:false,error:'Ingresa tu contraseña actual.'};
    try{
      await authUser.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(authUser.email,password));
      await authUser.getIdToken(true);
      resetAuthorization={uid:u.id,expiresAt:Date.now()+5*60*1000};
      return{ok:true};
    }catch(e){
      const code=String(e?.code||'');
      if(['auth/wrong-password','auth/invalid-credential','auth/invalid-login-credentials','auth/user-mismatch'].includes(code))return{ok:false,error:'Contraseña incorrecta. Inténtalo nuevamente.'};
      if(code==='auth/network-request-failed')return{ok:false,error:'No hay conexión con Firebase. No se verificó la contraseña. Comprueba Internet y vuelve a intentar.'};
      if(code==='auth/too-many-requests')return{ok:false,error:'Demasiados intentos. Espera unos minutos y vuelve a intentar.'};
      return{ok:false,error:'No fue posible verificar la contraseña ('+(code||'error de conexión')+'). Vuelve a iniciar sesión si persiste.'};
    }
  }
  const resetMarkerRef=()=>db.collection('system').doc('restoreState');
  function isResetMarker(d){return d?.active===true&&String(d.backupId||'').startsWith('RESET-');}
  async function beginReset(adminId){
    const ref=resetMarkerRef();
    // Identificador nuevo al reanudar: las transacciones anteriores dejan de poder borrar.
    const id='RESET-'+Date.now()+'-'+Math.random().toString(36).slice(2,10);
    await db.runTransaction(async tx=>{
      const snap=await tx.get(ref), d=snap.exists?snap.data():null;
      if(d?.active&&(!isResetMarker(d)||d.ownerUid!==adminId))throw Error('Hay otro mantenimiento activo. Finalízalo antes de iniciar el reinicio.');
      tx.set(ref,{active:true,backupId:id,ownerUid:adminId,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
    });
    return id;
  }
  async function purgeCollection(name,preserveId,id,adminId,onBatch){
    let deleted=0;
    while(true){
      const snap=await db.collection(name).limit(200).get({source:'server'});
      if(snap.metadata?.hasPendingWrites||snap.metadata?.fromCache)throw Error('Existen cambios pendientes de sincronización en '+name+'.');
      const targets=snap.docs.filter(d=>d.id!==preserveId);
      if(!targets.length)return deleted;
      // Las transacciones fallan sin conexión; no se anuncia una escritura pendiente como exitosa.
      await db.runTransaction(async tx=>{
        const marker=await tx.get(resetMarkerRef());
        if(!marker.exists||!isResetMarker(marker.data())||marker.data().backupId!==id||marker.data().ownerUid!==adminId)throw Error('Este proceso de reinicio fue sustituido o cancelado.');
        targets.forEach(d=>tx.delete(d.ref));
      });
      deleted+=targets.length;
      onBatch(deleted);
      // Siempre volver a leer el servidor hasta comprobar que no queda ningún objetivo.
    }
  }
  async function resetSystem(onProgress=()=>{}){
    const u=state.currentUser, authUser=fbAuth.currentUser;
    if(!requireAdminStore()||authUser?.uid!==u.id)return{ok:false,error:'Solo el administrador conectado puede reiniciar el sistema.'};
    if(!resetAuthorization||resetAuthorization.uid!==u.id||Date.now()>resetAuthorization.expiresAt){cancelResetAuthorization();return{ok:false,error:'La autorización venció. Verifica nuevamente tu contraseña.'};}
    cancelResetAuthorization();
    const counts={},adminId=u.id,total=RESET_COLLECTIONS.length;
    let id=null,started=false,verified=false,completed=0,deleted=0,current='Activar mantenimiento';
    const notify=(message)=>onProgress({completed,total,deleted,current,message,counts:{...counts}});
    try{
      notify('Bloqueando operaciones de los demás usuarios…');
      id=await beginReset(adminId);
      started=true;resetRunning=true;stop();
      for(const [name,label] of RESET_COLLECTIONS){
        current=label;
        notify('Consultando '+label.toLowerCase()+' en el servidor…');
        counts[name]=await purgeCollection(name,name==='users'?adminId:null,id,adminId,n=>{
          counts[name]=n;
          deleted=Object.values(counts).reduce((a,b)=>a+b,0);
          notify('Borrado confirmado: '+n+' documento(s) en '+label.toLowerCase()+'.');
        });
        deleted=Object.values(counts).reduce((a,b)=>a+b,0);
        completed++;
        notify(label+': limpieza completada.');
      }
      current='Verificación final';
      notify('Verificando todas las colecciones y conservando al administrador…');
      for(const [name,label] of RESET_COLLECTIONS){
        const snap=await db.collection(name).limit(2).get({source:'server'});
        if(snap.metadata?.hasPendingWrites||snap.metadata?.fromCache)throw Error('No se pudo comprobar el estado final de '+label+'.');
        if(name==='users'?snap.size!==1||snap.docs[0].id!==adminId:!snap.empty)throw Error('Quedaron datos en '+label+'. Reanuda la limpieza.');
      }
      verified=true;
      await db.runTransaction(async tx=>{
        const ref=resetMarkerRef(),marker=await tx.get(ref);
        if(!marker.exists||!isResetMarker(marker.data())||marker.data().backupId!==id||marker.data().ownerUid!==adminId)throw Error('El mantenimiento cambió en otra sesión.');
        tx.set(ref,{active:false,backupId:id,ownerUid:adminId,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      });
    }catch(e){
      console.error('Reinicio del sistema:',e);
      resetRunning=false;
      return {ok:false,started,verified,counts,completed,total,deleted,current,error:(e?.code==='permission-denied'?'Firebase rechazó la operación. Publica las reglas V57 y verifica que tu usuario sea administrador.':e.message||'No se pudo completar la operación.')};
    }
    for(const key of ['categories','products','sales','movements','expenses','cashSessions','jornadas','cashMovements','audits','cart'])state[key]=[];
    state.users=[u];
    resetRunning=false;stop();
    current='Listo';
    notify('La base de datos operativa está limpia. Mantenimiento desactivado.');
    // El borrado y la salida de mantenimiento ya fueron comprobados en el servidor.
    // Fallar al recargar la interfaz no debe presentar el borrado como fallido.
    loadData().catch(e=>console.warn('Recarga posterior al reinicio:',e));
    return {ok:true,counts,deleted,employeeProfilesDeleted:counts.users||0};
  }

  return {state,load,login,logout,journeyFinancialSummary,previewJourneyClose,canApplyDiscount,refreshDiscountPolicy,setEmployeeDiscounts:(...a)=>guarded('discount-policy',()=>setEmployeeDiscounts(...a)),setProductPromotionActive:(id,enabled)=>guarded('product-promo:'+id,()=>setProductPromotionActive(id,enabled)),getCategory,getProduct,getUser,stockStatus,lowStockProducts,addUser:(...a)=>guarded('addUser',()=>addUser(...a)),updateUser:(...a)=>guarded('updateUser:'+a[0],()=>updateUser(...a)),sendPasswordReset:(...a)=>guarded('resetPassword:'+a[0],()=>sendPasswordReset(...a)),deleteUser:(...a)=>guarded('deleteUser:'+a[0],()=>deleteUser(...a)),addCategory:(...a)=>guarded('addCategory',()=>addCategory(...a)),updateCategory:(...a)=>guarded('updateCategory:'+a[0],()=>updateCategory(...a)),deleteCategory:(...a)=>guarded('deleteCategory:'+a[0],()=>deleteCategory(...a)),addProduct:(...a)=>guarded('addProduct',()=>addProduct(...a)),updateProduct:(...a)=>guarded('updateProduct:'+a[0],()=>updateProduct(...a)),deleteProduct:(...a)=>guarded('deleteProduct:'+a[0],()=>deleteProduct(...a)),addMovement:(...a)=>guarded('movement:'+a[0]?.productoId,()=>addMovement(...a)),addToCart,updateCartQty,removeFromCart,clearCart,getCartTotal,getCartPricing,getSaleQuote,priceProductLine,productPromotion,normalizePromotion,confirmSale:(...a)=>guarded('sale',()=>confirmSale(...a)),cancelSale:(...a)=>guarded('cancelSale:'+a[0],()=>cancelSale(...a)),addExpense:(...a)=>guarded('expense',()=>addExpense(...a)),today,salesToday,expensesToday,totalSales,totalExpenses,openCash:(...a)=>guarded('openCash',()=>openCash(...a)),closeCash:(...a)=>guarded('closeCash',()=>closeCash(...a)),preparePage,refreshDailyContext,loadSalesForDate,loadSalesForRange,loadSalesForCash,loadExpensesForRange,loadMovementsForRange,loadJourneyHistory,loadExpensesForJourney,loadMovementsForJourney,loadCashMovementsForJourney,loadJourneyDetail,daysAgo,getSalePayments,paymentTotals,salePaymentLabel,getOpenJourney,getOpenCash,journeyDurationMinutes,journeyNumber,updateExpense:(...a)=>guarded('updateExpense:'+a[0],()=>updateExpense(...a)),deleteExpense:(...a)=>guarded('deleteExpense:'+a[0],()=>deleteExpense(...a)),verifyResetPassword:(...a)=>guarded('verifyResetPassword',()=>verifyResetPassword(...a)),cancelResetAuthorization,resetSystem:(...a)=>guarded('resetSystem',()=>resetSystem(...a)),audit};
})();
