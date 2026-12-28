/* Deterministic offline simulation of Firebase client calls, not a rules emulator. */
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../store.js','utf8');
const names=['cashLocks','cashSessions','jornadas','cashMovements','sales','expenses','movements','products','deletedProducts','categories','deletedCategories','audits','deletedExpenses','expenseRevisions','users','system'];
const clone=x=>JSON.parse(JSON.stringify(x));
function harness(role='empleado'){
  const uid=role==='admin'?'admin':'employee', data=Object.fromEntries(names.map(n=>[n,new Map()]));
  const profile={id:uid,role,estado:'Activo',nombres:'Prueba',email:uid+'@example.test'};
  data.users.set(uid,profile);
  const queries=[],events=[];let failCollection='',failReads='',authCode='',commits=0;
  const error=(message,code)=>Object.assign(new Error(message),{code});
  function snapshot(name,id){const value=data[name].get(id);return {id,exists:value!==undefined,data:()=>clone(value),ref:ref(name,id)};}
  function ref(name,id){return {name,id,get:async()=>snapshot(name,id),set:async d=>{data[name].set(id,clone(d));},delete:async()=>data[name].delete(id)};}
  function query(name,filters=[],limit=Infinity){
    return {
      doc:id=>ref(name,id||'audit-id'),where:(field,op,value)=>query(name,[...filters,[field,op,value]],limit),
      limit:n=>query(name,filters,n),orderBy:()=>query(name,filters,limit),
      get:async opt=>{
        queries.push({name,filters,server:opt?.source==='server'});
        if(failReads===name)throw error('Sin conexión','unavailable');
        if(role==='empleado'&&name==='cashMovements'&&!filters.some(f=>f[0]==='usuarioId'&&f[2]===uid))throw error('Missing permissions','permission-denied');
        if(role==='empleado'&&name==='expenses'&&!filters.some(f=>f[0]==='jornadaId'&&data.cashLocks.get(uid)?.jornadaId===f[2]))throw error('Missing permissions','permission-denied');
        const docs=[...data[name]].filter(([,d])=>filters.every(([k,op,v])=>op==='=='?d[k]===v:true)).slice(0,limit).map(([id])=>snapshot(name,id));
        return {docs,size:docs.length,empty:!docs.length};
      },
      onSnapshot(cb){const docs=[...data[name]].filter(([,d])=>filters.every(([k,op,v])=>op==='=='?d[k]===v:true)).map(([id])=>snapshot(name,id));cb({docs,size:docs.length,docChanges:()=>[]});return()=>{};},
      add:async d=>{data[name].set('audit-id',clone(d));}
    };
  }
  const db={collection:query,runTransaction:async fn=>{
    let ops=[];
    const tx={get:async r=>snapshot(r.name,r.id),set:(r,d)=>ops.push(['set',r,d]),update:(r,d)=>ops.push(['update',r,d]),delete:r=>ops.push(['delete',r])};
    await fn(tx);
    if(ops.some(([_,r])=>r.name===failCollection))throw error('Missing permissions','permission-denied');
    for(const [op,r,d] of ops){if(op==='delete')data[r.name].delete(r.id);else data[r.name].set(r.id,clone(op==='update'?{...data[r.name].get(r.id),...d}:d));}
    commits++;events.push(ops.map(([op,r])=>op+':'+r.name+'/'+r.id));
  }};
  const user={uid,email:profile.email,reauthenticateWithCredential:async cred=>{if(authCode)throw error('Auth error',authCode);if(cred.password!=='correcta')throw error('Bad password','auth/wrong-password');},getIdToken:async()=> 'mock'};
  const context=vm.createContext({db,fbAuth:{currentUser:user},firebase:{auth:{EmailAuthProvider:{credential:(email,password)=>({email,password})}},firestore:{FieldValue:{serverTimestamp:()=>new Date().toISOString()}}},console:{warn(){},error(){}},Auth:{isLoggedIn:()=>false},Router:{},App:{},Date,Intl,Math});
  vm.runInContext(source+'\nthis.Store=Store;',context);const store=context.Store;store.state.currentUser=profile;
  return {store,data,queries,events,profile,uid,get commits(){return commits;},failCollection:n=>failCollection=n,failReads:n=>failReads=n,authCode:n=>authCode=n};
}
function journey(h,withLock=true){
  const c={id:'j1',fecha:'2026-12-19',hora:'20:00:00',usuarioId:h.uid,estado:'Abierta',jornadaId:'j1',montoInicial:20};
  const j={id:'j1',numero:'JOR-J1',cajaId:'j1',usuarioId:h.uid,estado:'Abierta',fechaApertura:c.fecha,horaApertura:c.hora,montoInicial:20};
  h.data.cashSessions.set('j1',c);h.data.jornadas.set('j1',j);h.store.state.cashSessions.push(c);h.store.state.jornadas.push(j);
  if(withLock)h.data.cashLocks.set(h.uid,{usuarioId:h.uid,cajaId:'j1',jornadaId:'j1',estado:'Abierta'});
  h.data.sales.set('s1',{empleadoId:h.uid,cajaId:'j1',estado:'Confirmada',total:80,descuentoMonto:6,pagos:[{metodo:'Efectivo',monto:50},{metodo:'Yape',monto:30}]});
  h.data.sales.set('s2',{empleadoId:h.uid,cajaId:'j1',estado:'Anulada',total:10,descuentoMonto:3,metodoPago:'Efectivo'});
  h.data.cashMovements.set('m1',{usuarioId:h.uid,jornadaId:'j1',cajaId:'j1',tipo:'Ingreso',monto:10});
  h.data.cashMovements.set('m2',{usuarioId:h.uid,jornadaId:'j1',cajaId:'j1',tipo:'Retiro',monto:5});
  h.data.expenses.set('e1',{jornadaId:'j1',cajaId:'j1',metodoPago:'Efectivo',monto:8});
  h.data.expenses.set('e2',{jornadaId:'j1',cajaId:'j1',metodoPago:'Yape',monto:12});
}
async function preview(h){const p=await h.store.previewJourneyClose("j1");assert.equal(p.ok,true,p.error);return p;}
(async()=>{
 for(const lock of [true,false]){
  const h=harness();journey(h,lock);const progress=[];
  const p=await preview(h);assert.equal(p.summary.totalSales,80);assert.equal(p.summary.pay.Efectivo,50);assert.equal(p.summary.pay.Yape,30);assert.equal(h.commits,0);
  const r=await h.store.closeCash(p=>progress.push(p),'j1',p.signature);
  assert.equal(r.ok,true,r.error);assert.equal(r.summary.totalCash,70);assert.equal(r.summary.totalSales,80);assert.equal(r.summary.totalDiscounts,6);assert.equal(r.summary.totalExpenses,20);assert.equal(r.summary.initial,20);assert.equal(r.summary.pay.Efectivo,50);assert.equal(r.summary.pay.Yape,30);assert.equal(h.data.cashSessions.get('j1').esperado,67,'se conserva cálculo de auditoría de movimientos anteriores');assert.equal(h.data.cashSessions.get('j1').real,null);assert.equal(h.data.jornadas.get('j1').efectivoReal,null);assert.equal(h.data.jornadas.get('j1').diferencia,null);assert.equal(h.data.jornadas.get('j1').totalDescuentos,6);
  assert.equal(h.data.cashSessions.get('j1').estado,'Cerrada');assert.equal(h.data.jornadas.get('j1').estado,'Cerrada');assert.equal(h.data.cashLocks.has(h.uid),false);
  assert.equal(h.queries.filter(q=>['sales','expenses','cashMovements'].includes(q.name)).every(q=>q.server),true);
  assert.equal(progress.length,3);
  const reads=h.queries.length;
  h.store.state.sales=[];h.store.state.expenses=[];
  const detail=await h.store.loadJourneyDetail('j1');assert.equal(detail.ok,true,detail.error);assert.equal(h.queries.length,reads,'resumen cerrado guardado no consulta históricos');
  const saved=h.store.journeyFinancialSummary(h.store.state.jornadas.find(x=>x.id==='j1'),[],[]);
  assert.equal(saved.totalDiscounts,6);assert.equal(saved.totalCash,70);assert.equal(saved.totalSales,80);assert.equal(saved.totalExpenses,20);
  assert.equal(h.store.addCashMovement,undefined);console.log('PASS cierre empleado '+(lock?'con bloqueo':'sin bloqueo previo')+' con pagos divididos y gastos');
 }
 {const h=harness();journey(h);const p=await preview(h);h.failReads('cashMovements');const r=await h.store.closeCash(()=>{},'j1',p.signature);assert.equal(r.ok,false);assert.equal(h.data.cashSessions.get('j1').estado,'Abierta');console.log('PASS cierre se bloquea si no confirma los movimientos');}
 {const h=harness();journey(h);const p=await preview(h);h.failReads('expenses');const r=await h.store.closeCash(()=>{},'j1',p.signature);assert.equal(r.ok,false);assert.equal(h.data.jornadas.get('j1').estado,'Abierta');}
 {const h=harness();journey(h);const p=await preview(h);h.failReads('sales');const r=await h.store.closeCash(()=>{},'j1',p.signature);assert.equal(r.ok,false);assert.equal(h.data.jornadas.get('j1').estado,'Abierta');}
 {const h=harness();journey(h);const p=await preview(h);const r=await h.store.closeCash(()=>{},'otra',p.signature);assert.equal(r.ok,false);assert.equal(h.commits,0);console.log('PASS no cierra una jornada diferente');}
 {const h=harness('admin');journey(h);
  const sale=h.data.sales.get('s1');sale.estado='Completada';sale.items=[{productoId:'p1',nombre:'Producto',cantidad:2}];h.data.products.set('p1',{stock:5,nombre:'Producto'});
  const exp=h.data.expenses.get('e1');Object.assign(exp,{concepto:'Compra',categoria:'Otros'});
  const p=await preview(h);const closed=await h.store.closeCash(()=>{},'j1',p.signature);assert.equal(closed.ok,true,closed.error);
  const edited=await h.store.updateExpense('e1',{monto:4});assert.equal(edited.ok,true,edited.error);
  assert.equal(h.data.jornadas.get('j1').totalGastos,16);assert.equal(h.data.cashSessions.get('j1').totalGastos,16);
  assert.equal(h.data.jornadas.get('j1').diferencia,null);
  const deleted=await h.store.deleteExpense('e1');assert.equal(deleted.ok,true,deleted.error);assert.equal(h.data.jornadas.get('j1').totalGastos,12);assert.equal(h.data.cashSessions.get('j1').totalGastos,12);
  const cancel=await h.store.cancelSale('s1','Prueba anulación');assert.equal(cancel.ok,true,cancel.error);assert.equal(h.data.products.get('p1').stock,7);assert.equal(h.data.jornadas.get('j1').totalDescuentos,0);assert.equal(h.data.cashSessions.get('j1').totalDescuentos,0);assert.equal(h.data.cashSessions.get('j1').diferencia,null);
  await h.store.loadJourneyDetail('j1');const st=h.store.journeyFinancialSummary(h.store.state.jornadas.find(x=>x.id==='j1'),[],[]);
  assert.equal(st.totalCash,20);assert.equal(st.totalSales,0);assert.equal(st.totalExpenses,12);
  console.log('PASS ajustes posteriores al cierre: anulación, devolución de stock, edición/eliminación de gastos y ausencia de conteo ficticio');
 }
 {const h=harness();journey(h);const p=await preview(h);const noPreview=await h.store.closeCash();assert.equal(noPreview.requiresPreview,true);assert.equal(h.commits,0);
  h.data.sales.set('s3',{empleadoId:h.uid,cajaId:'j1',estado:'Completada',total:15,pagos:[{metodo:'Plin',monto:10},{metodo:'Tarjeta',monto:5}]});
  const changed=await h.store.closeCash(()=>{},'j1',p.signature);assert.equal(changed.requiresReview,true);assert.equal(changed.summary.totalSales,95);assert.equal(changed.summary.pay.Plin,10);assert.equal(changed.summary.pay.Tarjeta,5);assert.equal(h.events.flat().some(op=>op.startsWith('update:cashSessions')||op.startsWith('update:jornadas')||op.startsWith('delete:cashLocks')),false);assert.equal(h.data.jornadas.get('j1').estado,'Abierta');
  const closed=await h.store.closeCash(()=>{},'j1',changed.signature);assert.equal(closed.ok,true,closed.error);assert.equal(closed.summary.totalSales,95);console.log('PASS V57: nueva venta obliga a confirmar nuevamente; incluye todos los métodos, excluye anuladas');}
 {const h=harness();journey(h);h.failReads('sales');assert.equal((await h.store.previewJourneyClose('j1')).ok,false);assert.equal(h.commits,0);console.log('PASS V57: sin ventas verificadas no se habilita cierre');}
 {const h=harness();journey(h);h.data.sales.clear();const p=await preview(h);assert.equal(p.summary.totalSales,0);assert.equal((await h.store.closeCash(()=>{},'j1',p.signature)).ok,true);console.log('PASS V57: jornada sin ventas');}
 {const h=harness();assert.equal((await h.store.verifyResetPassword('correcta')).ok,false);assert.equal((await h.store.resetSystem()).ok,false);console.log('PASS empleado no puede reiniciar');}
 {const h=harness('admin');const wrong=await h.store.verifyResetPassword('incorrecta');assert.equal(wrong.ok,false);assert.match(wrong.error,/incorrecta/);assert.equal(h.commits,0);assert.equal((await h.store.resetSystem()).ok,false);h.authCode('auth/network-request-failed');const net=await h.store.verifyResetPassword('correcta');assert.match(net.error,/conexión/);assert.equal(h.commits,0);console.log('PASS contraseña incorrecta y fallo de conexión no borran datos');}
 {const h=harness('admin');h.data.sales.set('s1',{total:10});h.data.expenseRevisions.set('r1',{});h.data.deletedExpenses.set('e1',{});h.data.users.set('employee',{role:'empleado'});for(let i=0;i<205;i++)h.data.products.set('p'+i,{});
  assert.equal((await h.store.verifyResetPassword('correcta')).ok,true);assert.equal(h.commits,0);
  const progress=[];let r=await h.store.resetSystem(p=>progress.push(p));
  assert.equal(r.ok,true,r.error);assert.equal(r.deleted,209);assert.equal(h.data.users.size,1);assert.equal(h.data.users.has('admin'),true);assert.equal(h.data.system.get('restoreState').active,false);
  for(const n of names.filter(n=>!['users','system'].includes(n)))assert.equal(h.data[n].size,0,n);
  assert(progress.some(p=>p.completed===15));assert(progress.some(p=>p.deleted>=200));assert.equal((await h.store.resetSystem()).ok,false);
  console.log('PASS reinicio multipágina, autorización de un solo uso, conservación del admin y verificación final');
 }
 {const h=harness('admin');h.data.sales.set('a',{total:1});h.data.deletedExpenses.set('b',{});h.failCollection('deletedExpenses');await h.store.verifyResetPassword('correcta');const r=await h.store.resetSystem();assert.equal(r.ok,false);assert.equal(r.started,true);assert.equal(h.data.system.get('restoreState').active,true);assert.equal(h.data.deletedExpenses.has('b'),true);assert.equal(h.data.sales.size,0);h.failCollection('');await h.store.verifyResetPassword('correcta');const resumed=await h.store.resetSystem();assert.equal(resumed.ok,true,resumed.error);assert.equal(h.data.system.get('restoreState').active,false);console.log('PASS fallo parcial conserva mantenimiento y permite reanudar');}
 {const h=harness('admin');h.data.system.set('restoreState',{active:true,backupId:'BARX-123',ownerUid:'admin'});await h.store.verifyResetPassword('correcta');const r=await h.store.resetSystem();assert.equal(r.ok,false);assert.equal(h.commits,0);assert.equal(h.data.system.get('restoreState').backupId,'BARX-123');console.log('PASS no interrumpe una restauración activa');}
})().catch(e=>{console.error(e);process.exitCode=1;});
