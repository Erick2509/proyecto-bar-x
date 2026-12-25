/* La preparación en segundo plano no bloquea la vista ni cruza sesiones. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{resolve,promise};};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
let user={id:'e',role:'empleado'},pending=defer(),calls=[];
const ctx=vm.createContext({console,setTimeout,clearTimeout,navigator:{onLine:true},window:{addEventListener(){},scrollTo(){}},document:{addEventListener(){},getElementById(){return null}},Auth:{isEmployee:()=>true,isLoggedIn:()=>!!user,currentUser:()=>user},Store:{preparePage:(page,options)=>{calls.push([page,options.warm]);return pending.promise;}}});
vm.runInContext(fs.readFileSync(__dirname+'/../app.js','utf8')+'\nthis.Router=Router;',ctx);
(async()=>{
 const r=ctx.Router;r.sessionUid='e';r.maintenanceKnown=true;r.warmEmployeePages();assert.equal(calls.length,0);await delay(300);
 assert.deepEqual(calls.map(c=>c[0]).sort(),['caja','historial','jornadas']);assert(calls.every(c=>c[1]));
 r.resetNavigation();user={id:'e2',role:'empleado'};r.sessionUid='e2';r.maintenanceKnown=true;pending.resolve({ok:true});await delay(1);assert.equal(r.visited.size,0);
 pending=defer();r.warmEmployeePages();await delay(300);pending.resolve({ok:true});await delay(1);assert.equal(r.visited.size,3);
 r.warmEmployeePages();await delay(300);assert.equal(calls.length,6);
 console.log('PASS V55: preparación diferida, tres apartados, sin repetir ni marcar datos de otra sesión como listos.');
})().catch(e=>{console.error(e);process.exitCode=1;});
