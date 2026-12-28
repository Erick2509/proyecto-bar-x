/* Simulated multi-client Firebase transactions and listeners; not a rules emulator. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../store.js','utf8'),rules=fs.readFileSync(__dirname+'/../firestore.rules','utf8');
const data=new Map(),watchers=new Map();let serial=0;
const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const path=(name,id)=>name+'/'+id;
function snapshot(key,metadata={}){
 const id=key.split('/').pop(),d=data.get(key);
 return {id,exists:d!==undefined,data:()=>copy(d),ref:ref(key),metadata:{fromCache:false,hasPendingWrites:false,...metadata}};
}
function emit(key,metadata){for(const listener of watchers.get(key)||[])listener(snapshot(key,metadata));}
function ref(key){return {key,id:key.split('/').pop(),get:async()=>snapshot(key),onSnapshot:(opts,cb)=>{
  if(typeof opts==='function')cb=opts;
  const set=watchers.get(key)||new Set();watchers.set(key,set);set.add(cb);cb(snapshot(key));return()=>set.delete(cb);
 }};}
function query(name,filters=[]){
 return {
  doc:id=>ref(path(name,id||'abc'+String(++serial).padStart(5,'0'))),
  where:(k,op,v)=>query(name,[...filters,[k,op,v]]),
  onSnapshot:cb=>{const docs=[...data].filter(([k,d])=>k.startsWith(name+'/')&&filters.every(([prop,op,val])=>op==='=='&&d[prop]===val)).map(([k])=>snapshot(k));cb({docs,size:docs.length,docChanges:()=>[]});return()=>{};},
  add:async v=>{data.set(path(name,'audit'+String(++serial)),copy(v));}
 };
}
let transactionReads=[];
const db={collection:query,runTransaction:async fn=>{
 const ops=[];let wrote=false;
 const tx={get:async r=>{assert(!wrote,'lecturas antes de escrituras');transactionReads.push(r.key);return snapshot(r.key);},set:(r,v)=>{wrote=true;ops.push(['set',r.key,v]);},update:(r,v)=>{wrote=true;ops.push(['update',r.key,v]);},delete:r=>{wrote=true;ops.push(['delete',r.key]);}};
 const ret=await fn(tx);
 for(const [op,key,v] of ops){if(op==='delete')data.delete(key);else data.set(key,copy(op==='update'?{...data.get(key),...v}:v));emit(key);}
 return ret;
}};
function client(uid,role){
 const u={id:uid,role,estado:'Activo',nombres:uid,apellidos:'Prueba'},jid='j'+uid;
 const cash={id:jid,usuarioId:uid,jornadaId:jid,estado:'Abierta',montoInicial:0,fecha:'2026-12-20',hora:'10:00:00'};
 const j={id:jid,usuarioId:uid,cajaId:jid,estado:'Abierta',fechaApertura:cash.fecha,horaApertura:cash.hora};
 for(const [n,id,d] of [['users',uid,u],['cashSessions',jid,cash],['jornadas',jid,j],['cashLocks',uid,{usuarioId:uid,cajaId:jid,jornadaId:jid,estado:'Abierta'}]])data.set(path(n,id),copy(d));
 const ctx=vm.createContext({db,fbAuth:{currentUser:{uid}},firebase:{firestore:{FieldValue:{serverTimestamp:()=>new Date().toISOString()}}},console:{warn(){},error(){}},Auth:{isLoggedIn:()=>false},Router:{},App:{},Date,Intl,Math});
 vm.runInContext(source+'\nthis.Store=Store;',ctx);const store=ctx.Store;
 store.state.currentUser=u;store.state.cashSessions.push(cash);store.state.jornadas.push(j);
 return store;
}
(async()=>{
 data.set('products/p1',{nombre:'Producto uno',estado:'Activo',stock:20,precioVenta:100,precioCompra:30,descuentoPorcentaje:10,descuentoMinimo:1,descuentoActivo:true});
 const a=client('a','admin'),e=client('e1','empleado'),e2=client('e2','empleado');
 assert.equal(e.canApplyDiscount(),false,'desconocido debe bloquear descuento');
 assert.equal(a.canApplyDiscount(),true,'administrador independiente');
 await Promise.all([a.refreshDiscountPolicy(),e.refreshDiscountPolicy(),e2.refreshDiscountPolicy()]);
 assert.equal(e.canApplyDiscount(),true,'documento ausente conserva V49');
 assert.equal(e2.canApplyDiscount(),true);
 const cart=s=>{s.state.cart=[{productoId:'p1',cantidad:1}];};
 const stock=()=>data.get('products/p1').stock;
 const sales=()=>[...data].filter(([k])=>k.startsWith('sales/')).map(([,v])=>v);
 cart(e);let r=await e.confirmSale('Efectivo',{type:'percent',value:10});assert.equal(r.ok,false);assert.match(r.error,/adicional/);
 transactionReads=[];r=await e.confirmSale('Efectivo',{type:'amount',value:0});
 assert.equal(r.ok,true,r.error);assert.equal(sales()[0].total,90);assert.equal(sales()[0].descuentoMonto,10);
 assert(transactionReads.includes('system/discountPolicy'),'Lee permiso dentro de transacción');
 assert.equal((await e.setEmployeeDiscounts(false)).ok,false,'empleado no cambia permiso');
 const initialStock=stock(),initialSales=sales().length;
 r=await a.setEmployeeDiscounts(false);assert.equal(r.ok,true,r.error);assert.equal(e.canApplyDiscount(),false);assert.equal(e2.canApplyDiscount(),false);assert.equal(a.canApplyDiscount(),true);
 cart(e);r=await e.confirmSale('Yape',{type:'amount',value:10});assert.equal(r.ok,false);assert.match(r.error,/adicional/);
 assert.equal(stock(),initialStock);assert.equal(sales().length,initialSales);assert.equal(e.state.cart.length,1);
 transactionReads=[];r=await e.confirmSale('Yape',{type:'amount',value:0});assert.equal(r.ok,true,r.error);assert.equal(sales().at(-1).total,100);assert(transactionReads.includes('system/discountPolicy'),'Se verifica la promoción vigente aunque esté desactivada para empleados');
 cart(a);r=await a.confirmSale('Plin',{type:'percent',value:30});assert.equal(r.ok,false);assert.match(r.error,/adicional/);r=await a.confirmSale('Plin',{type:'amount',value:0});assert.equal(r.ok,true,r.error);assert.equal(sales().at(-1).total,90);
 r=await a.setEmployeeDiscounts(true);assert.equal(r.ok,true);assert.equal(e2.canApplyDiscount(),true);cart(e2);r=await e2.confirmSale([{metodo:'Efectivo',monto:40},{metodo:'Yape',monto:50}],{type:'amount',value:0});assert.equal(r.ok,true,r.error);assert.equal(sales().at(-1).total,90);
 cart(e2);r=await e2.confirmSale('Efectivo',{type:'percent',value:21});assert.equal(r.ok,false);assert.match(r.error,/adicional/);
 emit('system/discountPolicy',{fromCache:true});assert.equal(e.canApplyDiscount(),false);assert.equal(e2.canApplyDiscount(),false);emit('system/discountPolicy');assert.equal(e2.canApplyDiscount(),true);
 assert.equal(sales()[0].descuentoMonto,10,'historial no cambia al modificar permiso');
 assert.match(rules,/match \/system\/discountPolicy/);assert.match(rules,/allow create, update: if admin\(\) && !maintenance\(\)/);assert.match(rules,/\(profile.role == 'admin' \|\| employeeDiscountsEnabled\(\)\) && approvedPromotionIndex/);assert.match(rules,/d.get\('descuentoManualMonto', -1\) == 0/);
 console.log('PASS permiso por defecto, caché no confirmada, sincronización global a 2 empleados y restricción administrador');
 console.log('PASS venta con descuento permitido, bloqueo transaccional sin modificar stock/cart, venta sin descuento, admin exento, pago dividido y rechazo del descuento adicional');
})().catch(e=>{console.error(e);process.exitCode=1;});
