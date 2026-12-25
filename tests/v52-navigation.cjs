/* Navegación sin red: listener real de mantenimiento (mock Firestore) y solicitudes demoradas. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{resolve,promise};};
const wait=()=>new Promise(r=>setTimeout(r,0));
const main={innerHTML:''};const nodes={'main-content':main};let readCount=0,listenCount=0,listener=null,maintenance=null;const navigator={onLine:true};
const snapshot=(metadata={})=>({exists:maintenance!==null,data:()=>maintenance,metadata:{fromCache:false,hasPendingWrites:false,...metadata}});
const db={collection:()=>({doc:()=>({get:async()=>{readCount++;return snapshot()},onSnapshot:(opts,cb)=>{listenCount++;listener=cb;cb(snapshot());return()=>{listener=null;}}})})};
const prepared={};let current={id:'e',role:'empleado'};
const ctx=vm.createContext({console,db,fbAuth:{currentUser:{uid:'e'}},navigator,TextEncoder,Date,Intl,setTimeout,clearTimeout,window:{addEventListener(){},scrollY:0,scrollTo(){}},document:{addEventListener(){},getElementById:id=>nodes[id],querySelectorAll:()=>[]},Auth:{isLoggedIn:()=>!!current,isEmployee:()=>true,isAdmin:()=>false,currentUser:()=>current},Store:{preparePage:page=>prepared[page]?.promise||Promise.resolve({ok:true,cached:true})},Toast:{show(){}},Pages:{},OperationUI:{active:null}});
for(const [file,obj] of [['backup.js','BackupManager'],['app.js','Router']])vm.runInContext(fs.readFileSync(__dirname+'/../'+file,'utf8')+'\nthis.'+obj+'='+obj+';'+(obj==='Router'?'this.App=App;':''),ctx);
const R=ctx.Router,B=ctx.BackupManager;ctx.App.isInteracting=()=>false;ctx.App.buildNav=()=>{};ctx.App.updateCartBadge=()=>{};
R._render=(page)=>{main.innerHTML='Pantalla '+page;};R.setDataStatus=()=>{};
(async()=>{
 await R.go('ventas');assert.equal(main.innerHTML,'Pantalla ventas');assert.equal(listenCount,1);
 const before=readCount;await R.go('productosDisponibles');await R.go('ventas');assert.equal(readCount,before,'No repetir lecturas de mantenimiento');
 prepared.historial=defer();const p=R.go('historial');await wait();assert.match(main.innerHTML,/Cargando información/);
 await R.go('productosDisponibles');assert.equal(main.innerHTML,'Pantalla productosDisponibles');prepared.historial.resolve({ok:true});await p;assert.equal(main.innerHTML,'Pantalla productosDisponibles','La consulta anterior no debe sobrescribir la nueva pantalla');
 // Después de abrir un apartado histórico, volver muestra contenido de inmediato.
 await R.go('historial');await R.go('ventas');prepared.historial=defer();const warm=R.go('historial');await wait();assert.equal(main.innerHTML,'Pantalla historial');prepared.historial.resolve({ok:true});await warm;
 maintenance={active:true,backupId:'TEST'};listener(snapshot());assert.equal(R.current,'mantenimiento');assert.match(main.innerHTML,/Mantenimiento en curso/);
 maintenance={active:false,backupId:'TEST'};listener(snapshot());await wait();assert.equal(R.current,'historial');
 navigator.onLine=false;B.invalidateNavigationMaintenance();assert.equal(R.current,'mantenimiento');assert.match(main.innerHTML,/No se pudo verificar/);
 navigator.onLine=true;listener(snapshot());await wait();assert.equal(R.current,'historial');
 listener(snapshot({fromCache:true}));assert.equal(R.current,'mantenimiento');
 listener(snapshot());await wait();assert.equal(R.current,'historial');
 B.stopNavigationWatch();assert.equal(listener,null);
 current={id:'new',role:'empleado'};ctx.fbAuth.currentUser.uid='new';await R.go('ventas');assert.equal(listenCount,2);assert.equal(main.innerHTML,'Pantalla ventas');
 console.log('PASS V52 navegación: reutilización de listener, carrera de páginas, apertura inmediata al volver, mantenimiento, desconexión, cambio de sesión');
})().catch(e=>{console.error(e);process.exitCode=1;});
