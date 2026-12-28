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
let transactionReads=[],denySale=false;
const db={collection:query,batch:()=>{const ops=[];return {set:(r,v)=>ops.push([r.key,v]),commit:async()=>{for(const [k,v] of ops){data.set(k,copy(v));emit(k);}}};},runTransaction:async fn=>{
 const ops=[];let wrote=false;
 const tx={get:async r=>{assert(!wrote,'lecturas antes de escrituras');transactionReads.push(r.key);return snapshot(r.key);},set:(r,v)=>{wrote=true;ops.push(['set',r.key,v]);},update:(r,v)=>{wrote=true;ops.push(['update',r.key,v]);},delete:r=>{wrote=true;ops.push(['delete',r.key]);}};
 const ret=await fn(tx);
 if(denySale&&ops.some(([,key])=>key.startsWith("sales/")))throw Object.assign(Error("Missing or insufficient permissions."),{code:"permission-denied"});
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
 const base={nombre:'Pilsen',categoriaId:'cat',precioCompra:'1',precioVenta:'3',stock:'50',stockMinimo:'2',registrarGasto:'sin',estado:'Activo'};
 let r=await a.addProduct({...base,descuentoPorcentaje:50,descuentoMinimo:6,descuentoActivo:false});
 assert.equal(r.ok,true,r.error);const id=r.product.id,key='products/'+id;
 const allDocs=name=>[...data].filter(([k])=>k.startsWith(name+'/')).map(([k,v])=>({id:k.split('/').pop(),...v}));
 const sync=()=>clients.forEach(s=>s.state.products=allDocs('products'));
 const cart=(s,qty)=>{s.state.cart=[{productoId:id,cantidad:qty}]};const q=s=>s.getSaleQuote('amount',0);
 sync();cart(e,6);cart(e2,6);cart(a,6);
 assert.equal(q(e).total,18);assert.equal(q(a).total,18);assert.equal(a.productPromotion(a.getProduct(id)).configured,true);assert.equal(a.productPromotion(a.getProduct(id)).enabled,false);
 assert.equal((await e.setProductPromotionActive(id,true)).ok,false);assert.equal((await e.updateProduct(id,{descuentoActivo:true})).ok,false);
 r=await a.setProductPromotionActive(id,true);assert.equal(r.ok,true,r.error);sync();
 assert.equal(q(e).total,9);assert.equal(q(e2).total,9);assert.equal(q(a).total,9);assert.equal(q(e).adminRequired,false);
 cart(e,5);assert.equal(q(e).total,15);cart(e,6);
 assert.equal(e.getSaleQuote('amount',0.01).valid,false);
 const originalStock=data.get(key).stock,prior=q(e);
 r=await e.confirmSale('Efectivo',e.getSaleQuote('amount',0.01));assert.equal(r.ok,false);assert.equal(data.get(key).stock,originalStock);
 await a.setProductPromotionActive(id,false);sync();assert.equal(q(e).total,18);assert.equal(data.get(key).descuentoPorcentaje,50);assert.equal(data.get(key).descuentoMinimo,6);
 r=await e.confirmSale('Efectivo',prior);assert.equal(r.ok,false);assert.match(r.error,/precio o descuento cambió/);assert.equal(data.get(key).stock,originalStock);
 await a.setProductPromotionActive(id,true);sync();
 await a.setEmployeeDiscounts(false);assert.equal(q(e).total,18);assert.equal(q(a).total,9);assert.equal(data.get(key).descuentoActivo,true);
 r=await e.confirmSale('Efectivo',prior);assert.equal(r.ok,false);assert.match(r.error,/desactivados/);
 await a.setEmployeeDiscounts(true);assert.equal(q(e).total,9);
 r=await e.confirmSale([{metodo:'Efectivo',monto:4},{metodo:'Yape',monto:5}],q(e));assert.equal(r.ok,true,r.error);
 const first=allDocs('sales').at(-1);assert.equal(first.total,9);assert.equal(first.descuentoProductoMonto,9);assert.equal(first.descuentoManualMonto,0);assert.equal(first.promoAutorizacionIndice,0);assert.equal(first.items[0].descuentoPorcentaje,50);
 // Monto fijo libre (inferior al precio, no se limita por porcentaje).
 r=await a.updateProduct(id,{descuentoPorcentaje:0,descuentoMontoUnitario:2,descuentoMinimo:2,descuentoActivo:true});assert.equal(r.ok,true,r.error);sync();cart(e2,2);assert.equal(q(e2).total,2);assert.equal(q(e2).autoDiscount,4);
 r=await a.updateProduct(id,{descuentoMontoUnitario:3});assert.equal(r.ok,false);
 r=await a.updateProduct(id,{descuentoPorcentaje:100,descuentoMontoUnitario:0});assert.equal(r.ok,false);
 r=await a.updateProduct(id,{descuentoPorcentaje:99.99,descuentoMontoUnitario:0});assert.equal(r.ok,true,r.error);sync();cart(e2,2);assert.equal(q(e2).total,0.01);
 // Los porcentajes menores a 20 también excluyen todo adicional.
 r=await a.updateProduct(id,{descuentoPorcentaje:10,descuentoMinimo:1});assert.equal(r.ok,true,r.error);sync();cart(e2,2);assert.equal(q(e2).manualLimit,0);assert.equal(e2.getSaleQuote('amount',.60).valid,false);assert.equal(e2.getSaleQuote('amount',.61).valid,false);
 // V52 anterior: sin interruptor, sigue activa.
 assert.equal(e.productPromotion({descuentoPorcentaje:20,descuentoMinimo:1,precioVenta:3}).enabled,true);
 // Venta mixta de promociones mayores a 20: permanece autorizada sin un límite por número de productos.
 r=await a.updateProduct(id,{descuentoPorcentaje:60,descuentoMinimo:1});assert.equal(r.ok,true,r.error);
 r=await a.addProduct({...base,nombre:'Otra bebida',descuentoPorcentaje:40,descuentoMinimo:1,descuentoActivo:true});assert.equal(r.ok,true,r.error);const id2=r.product.id;
 sync();e2.state.cart=[{productoId:id,cantidad:2},{productoId:id2,cantidad:3}];assert.equal(q(e2).subtotal,15);assert.equal(q(e2).autoDiscount,7.2);assert.equal(q(e2).total,7.8);
 r=await e2.confirmSale('Efectivo',q(e2));assert.equal(r.ok,true,r.error);assert.equal(allDocs('sales').at(-1).items.length,2);assert.equal(allDocs('sales').at(-1).promoAutorizacionIndice,0);
 // Reproducción exacta del caso reportado: 6 bebidas a S/10, 10% desde 6.
 r=await a.addProduct({...base,nombre:'Brama',precioVenta:10,precioCompra:5,descuentoPorcentaje:10,descuentoMinimo:6,descuentoActivo:true});assert.equal(r.ok,true,r.error);const b=r.product.id;
 sync();e.state.cart=[{productoId:b,cantidad:6}];const quote=q(e);assert.equal(quote.subtotal,60);assert.equal(quote.discount,6);assert.equal(quote.total,54);
 const before=data.get('products/'+b).stock, n=allDocs('sales').length;
 denySale=true;r=await e.confirmSale('Efectivo',quote);assert.equal(r.ok,false);assert.match(r.error,/Firebase no autorizó esta promoción/);assert.match(r.error,/no se registró/);assert.equal(data.get('products/'+b).stock,before);assert.equal(allDocs('sales').length,n);assert.equal(e.state.cart[0].cantidad,6);
 denySale=false;r=await e.confirmSale('Efectivo',quote);assert.equal(r.ok,true,r.error);assert.equal(data.get('products/'+b).stock,before-6);assert.equal(allDocs('sales').length,n+1);const brama=allDocs('sales').at(-1);assert.equal(brama.total,54);assert.equal(brama.descuentoMonto,6);assert.equal(brama.pagos[0].monto,54);assert.equal(brama.items[0].subtotal,60);assert.equal(brama.items[0].descuentoMonto,6);assert.equal(brama.promoAutorizacionIndice,0);
 console.log('PASS V57: 6 × S/10 − 10% = S/54; rechazo conserva carrito y stock; reintento autorizado registra una venta.');
 assert.equal(first.items[0].descuentoPorcentaje,50,'Las ventas históricas no cambian');
 assert.match(rules,/descuentoActivo/);assert.match(rules,/approvedPromotionIndex/);assert.match(rules,/d.get\('descuentoManualMonto', -1\) == 0/);
 console.log('PASS V53: activación individual, autorización de administrador, 2 empleados, 50%/99.99%/monto fijo, mínimo, revocación, adicional bloqueado, venta mixta, pago dividido, historial');
})().catch(e=>{console.error(e);process.exitCode=1;});
