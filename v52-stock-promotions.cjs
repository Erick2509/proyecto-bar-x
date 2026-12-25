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
function ref(key){return {key,id:key.split('/').pop(),get:async()=>snapshot(key),update:async v=>{data.set(key,{...data.get(key),...copy(v)});emit(key);},onSnapshot:(opts,cb)=>{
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
const db={collection:query,batch:()=>{const ops=[];return {set:(r,v)=>ops.push([r.key,v]),commit:async()=>{for(const [k,v] of ops){data.set(k,copy(v));emit(k);}}};},runTransaction:async fn=>{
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
 const a=client('a','admin'),e=client('e','empleado'),e2=client('e2','empleado');const cs=[a,e,e2];
 await Promise.all(cs.map(s=>s.refreshDiscountPolicy()));
 a.state.categories=[{id:'cat',nombre:'Cervezas',estado:'Activo'}];
 const base={nombre:'Pilsen',categoriaId:'cat',precioCompra:'1.25',precioVenta:'2.50',stock:'10',stockMinimo:'2',estado:'Activo'};
 const docs=name=>[...data].filter(([k])=>k.startsWith(name+'/')).map(([k,v])=>({id:k.split('/')[1],...v}));
 let r=await a.addProduct({...base,descuentoMontoUnitario:'0.50',descuentoPorcentaje:'0',descuentoMinimo:'6',registrarGasto:'sin'});
 assert.equal(r.ok,true,r.error);assert.equal(r.gastoGenerado,false);assert.equal(docs('expenses').length,0);
 const id=r.product.id,key='products/'+id;assert.equal(data.get(key).stock,10);assert.equal(docs('movements').at(-1).gastoGenerado,false);
 const sync=()=>cs.forEach(s=>s.state.products=docs('products'));sync();
 const cart=(s,n)=>{s.state.cart=[{productoId:id,cantidad:n}]};const q=s=>s.getSaleQuote('amount',0);
 cart(e,5);assert.equal(q(e).total,12.5);cart(e,6);assert.equal(q(e).total,12);assert.equal(q(e).autoDiscount,3);
 cart(e2,6);assert.equal(q(e2).total,12);
 // Explicit fixed amount cap; exclusive modes; fractional currency and invalid thresholds.
 for(const patch of [{descuentoMontoUnitario:'2.50'},{descuentoMontoUnitario:'0.333'},{descuentoMontoUnitario:'0.50',descuentoPorcentaje:'10'},{descuentoMontoUnitario:'0.50',descuentoMinimo:'1.2'}]){
   const bad=await a.updateProduct(id,patch);assert.equal(bad.ok,false);
 }
 const old=q(e);await a.setEmployeeDiscounts(false);assert.equal(q(e).total,15);assert.equal(q(e2).total,15);
 r=await e.confirmSale('Efectivo',old);assert.equal(r.ok,false);assert.equal(data.get(key).stock,10);
 await a.setEmployeeDiscounts(true);r=await e.confirmSale('Efectivo',q(e));assert.equal(r.ok,true,r.error);assert.equal(docs('sales').at(-1).items[0].descuentoMontoUnitario,0.5);assert.equal(docs('sales').at(-1).total,12);assert.equal(data.get(key).stock,4);
 // Both modes for additions: no expense for a free/restored entry, expense for a purchased entry.
 r=await a.addMovement({productoId:id,tipo:'Entrada',cantidad:10,costoUnitario:90,registrarGasto:false});assert.equal(r.ok,true,r.error);assert.equal(data.get(key).stock,14);assert.equal(docs('expenses').length,0);assert.equal(docs('movements').at(-1).gastoGenerado,false);
 r=await a.addMovement({productoId:id,tipo:'Entrada',cantidad:6,costoUnitario:1.4,registrarGasto:true});assert.equal(r.ok,true,r.error);assert.equal(data.get(key).stock,20);assert.equal(docs('expenses').length,1);assert.equal(docs('expenses')[0].monto,8.4);
 assert.equal(docs('movements').at(-1).gastoId,docs('expenses')[0].id);assert.equal(data.get(key).precioCompra,1.25);
 r=await a.addMovement({productoId:id,tipo:'Entrada',cantidad:2,costoUnitario:0,registrarGasto:true});assert.equal(r.ok,false);assert.equal(data.get(key).stock,20);assert.equal(docs('expenses').length,1);
 r=await e.addMovement({productoId:id,tipo:'Entrada',cantidad:2,registrarGasto:false});assert.equal(r.ok,false);
 r=await a.addProduct({...base,nombre:'Otro',stock:'4',registrarGasto:'con'});assert.equal(r.ok,true,r.error);assert.equal(r.gastoMonto,5);assert.equal(docs('expenses').length,2);
 r=await a.addProduct({...base,nombre:'Costo cero',precioCompra:'0',registrarGasto:'con'});assert.equal(r.ok,false);
 r=await a.addProduct({...base,nombre:'Consignado',precioCompra:'0',registrarGasto:'sin'});assert.equal(r.ok,true,r.error);assert.equal(docs('expenses').length,2);
 sync();cart(e2,6);const prior=q(e2);
 r=await a.updateProduct(id,{descuentoMontoUnitario:0,descuentoPorcentaje:20});assert.equal(r.ok,true,r.error);sync();assert.equal(q(e2).total,12);
 // Mismo precio neto, pero promoción distinta: pide nueva confirmación.
 r=await e2.confirmSale('Yape',prior);assert.equal(r.ok,false);assert.match(r.error,/precio o descuento cambió/);
 assert.equal(docs('sales')[0].items[0].descuentoMontoUnitario,0.5);
 r=await a.updateProduct(id,{descuentoMontoUnitario:0,descuentoPorcentaje:0,descuentoMinimo:''});assert.equal(r.ok,true,r.error);sync();assert.equal(q(e2).total,15);
 assert.match(rules,/descuentoMontoUnitario/);
 console.log('PASS V52 monto por unidad, porcentaje, cantidad mínima, permiso global, venta y trazabilidad, stock inicial/entrada con y sin gasto, costo maestro y permisos');
})().catch(e=>{console.error(e);process.exitCode=1;});
