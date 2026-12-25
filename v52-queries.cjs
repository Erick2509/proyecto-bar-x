/* Simulación de consultas históricas: cuenta lecturas concurrentes y reutilización. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let active=0,peak=0,reads=0,fail=false,failIndex=false,callsByCollection={};const delay=ms=>new Promise(r=>setTimeout(r,ms));
const fixture=[{id:'one',empleadoId:'e',fecha:'2025-01-02',total:17},{id:'two',empleadoId:'other',fecha:'2025-01-02',total:200},{id:'out',empleadoId:'e',fecha:'2025-01-04',total:33}];
function query(name,filters=[]){
 return {where:(k,op,v)=>query(name,[...filters,[k,op,v]]),onSnapshot:cb=>{cb({docs:[],size:0,docChanges:()=>[]});return()=>{};},
  get:async()=>{reads++;callsByCollection[name]=(callsByCollection[name]||0)+1;active++;peak=Math.max(peak,active);await delay(5);active--;if(fail&&name==='sales')throw Error('Prueba red');if(failIndex&&filters.some(f=>f[1]==='in'))throw Object.assign(Error('Índice no disponible'),{code:'failed-precondition'});const selected=(name==='sales'?fixture:[]).filter(d=>filters.every(([field,operator,value])=>operator==='in'?value.includes(d[field]):d[field]===value));return{docs:selected.map(d=>({id:d.id,data:()=>d})),size:selected.length,metadata:{fromCache:false,hasPendingWrites:false}};}};
}
const ctx=vm.createContext({db:{collection:query},Date,Intl,Math,console:{warn(){},error(){}},Auth:{isLoggedIn:()=>false},Router:{},App:{}});
vm.runInContext(fs.readFileSync(__dirname+'/../store.js','utf8')+'\nthis.Store=Store;',ctx);const S=ctx.Store;
S.state.currentUser={id:'e',role:'empleado',estado:'Activo'};
(async()=>{
 let r=await S.preparePage('historial');assert.equal(r.ok,true);assert.equal(callsByCollection.sales,2);assert.equal(callsByCollection.jornadas,1);assert(peak>1&&peak<=12,'Paralelismo acotado');
 const prev=reads;r=await S.preparePage('historial');assert.equal(reads,prev);assert.equal(r.cached,true);
 fail=true;r=await S.loadSalesForRange('2025-01-01','2025-01-03');assert.equal(r.ok,false);
 const previous=reads;fail=false;r=await S.loadSalesForRange('2025-01-01','2025-01-03');assert.equal(r.ok,true);assert.equal(reads,previous+1,'No guardar éxito falso tras fallo');assert.ok(S.state.sales.some(s=>s.id==='one'));assert.ok(!S.state.sales.some(s=>s.id==='two'||s.id==='out'));
 const start=reads;failIndex=true;r=await S.loadSalesForRange('2025-03-01','2025-03-03');assert.equal(r.ok,true);assert.equal(reads,start+4,'Fallback: un intento agrupado y tres fechas exactas');
 const after=reads;r=await S.loadSalesForRange('2025-03-01','2025-03-03');assert.equal(r.cached,true);assert.equal(reads,after);
 console.log('PASS V55 carga paralela de fechas, deduplicación/caché por sesión y reintento tras error (máximo '+peak+' consultas concurrentes entre ambas colecciones)');
})().catch(e=>{console.error(e);process.exitCode=1;});
