/* Integración opcional con las reglas REALES, exclusivamente en emulador local.
   No usar contra proyecto de producción. */
const fs=require('node:fs'),assert=require('node:assert/strict');
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,getDoc,writeBatch,serverTimestamp}=require('firebase/firestore');
(async()=>{
 if(!process.env.FIRESTORE_EMULATOR_HOST||!/^127\.0\.0\.1:|^localhost:/.test(process.env.FIRESTORE_EMULATOR_HOST))throw Error('Ejecutar únicamente con emulador local');
 const env=await initializeTestEnvironment({projectId:'demo-barx-v57',firestore:{rules:fs.readFileSync(__dirname+'/../../firestore.rules','utf8')}});
 const employee=env.authenticatedContext('employee').firestore();
 const admin=env.authenticatedContext('admin').firestore();
 const product={nombre:'Brama',categoriaId:'cat',precioCompra:5,precioVenta:10,stock:30,stockMinimo:2,descripcion:'',imagen:'🍺',estado:'Activo',descuentoPorcentaje:10,descuentoMontoUnitario:0,descuentoMinimo:6,descuentoActivo:true};
 async function seed(enabled=true,active=true){
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore();
   const docs={
    'users/employee':{role:'empleado',estado:'Activo',nombres:'Empleado'},
    'users/admin':{role:'admin',estado:'Activo'},
    'system/restoreState':{active:false},
    'system/discountPolicy':{enabled},
    'products/brama':{...product,descuentoActivo:active},
    'cashSessions/j1':{usuarioId:'employee',estado:'Abierta',jornadaId:'j1',montoInicial:0},
    'jornadas/j1':{usuarioId:'employee',estado:'Abierta',cajaId:'j1',montoInicial:0},
    'cashLocks/employee':{usuarioId:'employee',cajaId:'j1',jornadaId:'j1',estado:'Abierta'}
   };
   await Promise.all(Object.entries(docs).map(([path,data])=>setDoc(doc(db,path),data)));
  });
 }
 function sale(discount=6,qty=6,stock=30){
  const subtotal=qty*10,total=subtotal-discount;
  const item={productoId:'brama',nombre:'Brama',cantidad:qty,precioUnitario:10,costoUnitario:5,subtotal,descuentoPorcentaje:discount?10:0,descuentoMontoUnitario:0,descuentoMinimo:discount?6:1,descuentoMonto:discount,subtotalNeto:total};
  const date={fecha:'2026-12-28',hora:'19:00:00'};
  const batch=writeBatch(employee);
  batch.update(doc(employee,'products/brama'),{stock:stock-qty});
  batch.set(doc(employee,'movements/m1'),{...date,jornadaId:'j1',cajaId:'j1',productoId:'brama',productoNombre:'Brama',tipo:'Venta',cantidad:qty,stockAnterior:stock,stockNuevo:stock-qty,usuarioId:'employee',motivo:'Venta ABC123'});
  batch.set(doc(employee,'sales/ABC123'),{...date,numero:'V-ABC123',empleadoId:'employee',empleadoNombre:'Empleado',cajaId:'j1',jornadaId:'j1',items:[item],subtotal,descuentoTipo:'amount',descuentoValor:discount,descuentoMonto:discount,descuentoProductoMonto:discount,descuentoManualMonto:0,descuentoManualTipo:'amount',descuentoManualValor:0,...(discount?{promoAutorizacionIndice:0}:{}),total,costoTotal:qty*5,metodoPago:'Efectivo',pagos:[{metodo:'Efectivo',monto:total}],estado:'Completada',createdAt:serverTimestamp()});
  return batch.commit();
 }
 try{
  await seed();await assertSucceeds(sale());assert.equal((await getDoc(doc(employee,'sales/ABC123'))).data().total,54);assert.equal((await getDoc(doc(employee,'products/brama'))).data().stock,24);
  await seed(false);await assertFails(sale());assert.equal((await getDoc(doc(employee,'products/brama'))).data().stock,30);await assertSucceeds(sale(0));
  await seed(true,false);await assertFails(sale());
  await seed();await assertFails(sale(10));await assertFails(sale(5,5));await assertFails(setDoc(doc(employee,'products/brama'),{descuentoActivo:false},{merge:true}));
  await assertSucceeds(setDoc(doc(admin,'products/brama'),{descuentoActivo:false},{merge:true}));
  console.log('PASS reglas reales en emulador: S/54, stock, permiso global, interruptor, mínimo, importe adulterado y venta normal');
 }finally{await env.cleanup();}
})().catch(e=>{console.error(e);process.exitCode=1;});
