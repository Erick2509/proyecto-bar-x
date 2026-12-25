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
 const a=client('a','admin'),e=client('e1','empleado'),e2=client('e2','empleado');
 const clients=[a,e,e2];await Promise.all(clients.map(s=>s.refreshDiscountPolicy()));
 a.state.categories=[{id:'cat',nombre:'Cervezas',estado:'Activo'}];
 const base={nombre:'Pilsen',categoriaId:'cat',precioCompra:'1',precioVenta:'2',stock:'0',stockMinimo:'2',estado:'Activo'};
 assert.equal((await a.addProduct({...base,descuentoPorcentaje:'100',descuentoMinimo:'6'})).ok,false);
 assert.equal((await a.addProduct({...base,descuentoPorcentaje:'',descuentoMinimo:'6'})).ok,false);
 assert.equal((await a.addProduct({...base,descuentoPorcentaje:'20',descuentoMinimo:'1.5'})).ok,false);
 let r=await a.addProduct({...base,descuentoPorcentaje:'20',descuentoMinimo:'6'});
 assert.equal(r.ok,true,r.error);const id=r.product.id,key='products/'+id;
 assert.equal(data.get(key).descuentoPorcentaje,20);assert.equal(data.get(key).descuentoMinimo,6);
 data.set(key,{...data.get(key),stock:100});
 const sync=()=>clients.forEach(s=>s.state.products=[{id,...copy(data.get(key))}]);
 sync();
 const cart=(s,qty)=>{s.state.cart=[{productoId:id,cantidad:qty}];};
 const quote=s=>s.getSaleQuote('amount',0);
 cart(e,5);assert.equal(quote(e).total,10);assert.equal(quote(e).autoDiscount,0);
 cart(e,6);assert.equal(quote(e).total,9.6);assert.equal(quote(e).subtotal,12);assert.equal(quote(e).autoDiscount,2.4);
 cart(e,7);assert.equal(quote(e).total,11.2);
 cart(e,6);cart(e2,6);cart(a,6);
 assert.equal(quote(e2).total,9.6);assert.equal(e.getSaleQuote('amount',0.01).valid,false);
 assert.equal(a.getSaleQuote('amount',0.01).valid,false);
 const old=quote(e);
 await a.setEmployeeDiscounts(false);
 assert.equal(quote(e).total,12);assert.equal(quote(e2).total,12);assert.equal(quote(a).total,9.6);
 const before=data.get(key).stock;
 r=await e.confirmSale('Efectivo',old);assert.equal(r.ok,false);assert.match(r.error,/desactivados/);assert.equal(data.get(key).stock,before);
 r=await e.confirmSale('Efectivo',quote(e));assert.equal(r.ok,true,r.error);assert.equal(r.sale.total,12);
 await a.setEmployeeDiscounts(true);cart(e,6);cart(e2,6);assert.equal(quote(e).total,9.6);
 const stale=quote(e);
 r=await a.updateProduct(id,{...base,descuentoPorcentaje:'10',descuentoMinimo:'6'});assert.equal(r.ok,true,r.error);
 r=await e.confirmSale('Efectivo',stale);assert.equal(r.ok,false);assert.match(r.error,/precio o descuento cambió/);
 sync();cart(e,6);assert.equal(quote(e).total,10.8);
 const rejected=e.getSaleQuote('percent',10);assert.equal(rejected.valid,false);assert.equal((await e.confirmSale('Efectivo',rejected)).ok,false);const q=quote(e);assert.equal(q.autoDiscount,1.2);assert.equal(q.manualDiscount,0);assert.equal(q.total,10.8);
 transactionReads=[];r=await e.confirmSale([{metodo:'Efectivo',monto:5.8},{metodo:'Yape',monto:5}],q);assert.equal(r.ok,true,r.error);
 assert(transactionReads.includes('system/discountPolicy'));
 const sales=[...data].filter(([k])=>k.startsWith('sales/')).map(([,v])=>v);
 const last=sales.at(-1);assert.equal(last.total,10.8);assert.equal(last.descuentoMonto,1.2);assert.equal(last.descuentoProductoMonto,1.2);assert.equal(last.descuentoManualMonto,0);assert.equal(last.items[0].subtotalNeto,10.8);assert.equal(last.items[0].descuentoMinimo,6);
 r=await a.updateProduct(id,{...base,descuentoPorcentaje:'15',descuentoMinimo:''});assert.equal(r.ok,true,r.error);sync();cart(e,1);assert.equal(quote(e).total,1.7);
 r=await a.updateProduct(id,{...base,descuentoPorcentaje:'',descuentoMinimo:''});assert.equal(r.ok,true,r.error);sync();assert.equal(quote(e).total,2);assert.equal(data.get(key).descuentoMinimo,1);
 assert.equal(last.items[0].descuentoPorcentaje,10,'El historial no cambia');
 assert.equal(e.priceProductLine({precioVenta:2},6,true).total,12);
 // Carrito de varios productos: no sumar las unidades de otros productos.
 e.state.products.push({id:'other',precioVenta:3,descuentoPorcentaje:20,descuentoMinimo:6});e.state.cart=[{productoId:id,cantidad:5},{productoId:'other',cantidad:1}];
 assert.equal(quote(e).autoDiscount,0);assert.equal(quote(e).total,13);
 assert.match(rules,/validPromotionData\(request.resource.data\)/);assert.match(rules,/validDiscountBreakdown\(request.resource.data\)/);
 console.log('PASS V51: creación, edición, campos opcionales, cantidades, 2 empleados, revocación, cambios concurrentes, solo promoción, pago dividido, historial y carritos mixtos');
})().catch(e=>{console.error(e);process.exitCode=1;});
