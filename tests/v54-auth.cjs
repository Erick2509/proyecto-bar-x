/* Sesiones independientes y errores de acceso. Firebase simulado; sin red. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../store.js','utf8');
const accounts={
 'admin@bar.test':{uid:'admin',password:'adminpass'},
 'empleado@bar.test':{uid:'employee',password:'employeepass'},
 'otro@bar.test':{uid:'employee2',password:'employeepass'},
 'inactivo@bar.test':{uid:'inactive',password:'password'},
 'sinperfil@bar.test':{uid:'missing',password:'password'},
 'denegado@bar.test':{uid:'denied',password:'password'},
 'sinrol@bar.test':{uid:'badrole',password:'password'},
 'sinlectura@bar.test':{uid:'blocked',password:'password'}
};
const profile=(role='empleado',estado='Activo')=>({role,estado,nombres:'Test',apellidos:'Cuenta'});
const profiles={admin:profile('admin'),employee:profile(),employee2:profile(),inactive:profile('empleado','Inactivo'),badrole:profile('invalid'),blocked:profile()};
const err=code=>Object.assign(new Error(code==='permission-denied'?'Missing or insufficient permissions.':code),{code});
function makeSession(restored=null){
 const observed=new Set(),account={currentUser:restored&&{uid:restored},persistence:null,signIns:0,signOuts:0,
  async setPersistence(mode){this.persistence=mode;},
  onAuthStateChanged(fn){observed.add(fn);queueMicrotask(()=>{if(observed.has(fn))fn(account.currentUser);});return()=>observed.delete(fn);},
  async signInWithEmailAndPassword(email,password){this.signIns++;const a=accounts[email];if(!a||a.password!==password)throw err('auth/invalid-credential');this.currentUser={uid:a.uid};for(const f of observed)queueMicrotask(()=>f(account.currentUser));return{user:this.currentUser};},
  async signOut(){this.signOuts++;this.currentUser=null;for(const f of observed)queueMicrotask(()=>f(null));}
 };
 const reads=[];
 const empty={docs:[],size:0,metadata:{fromCache:false,hasPendingWrites:false},docChanges:()=>[]};
 const missing={exists:false,metadata:{fromCache:false,hasPendingWrites:false},data:()=>undefined};
 function query(name,filters=[]){return{
  where(...args){return query(name,[...filters,args]);},
  async get(){if(name==='categories'&&account.currentUser?.uid==='blocked')throw err('permission-denied');return empty;},
  onSnapshot(...args){const cb=args.find(a=>typeof a==='function');queueMicrotask(()=>cb(empty));return()=>{};},
  doc(id){return{
    async get(opts){if(name!=='users')return missing;reads.push({id,opts});assert.equal(id,account.currentUser?.uid);assert.equal(opts.source,'server');if(id==='denied')throw err('permission-denied');return profiles[id]?{exists:true,id,data:()=>profiles[id]}:missing;},
    onSnapshot(...args){const cb=args.find(a=>typeof a==='function');queueMicrotask(()=>cb(missing));return()=>{};}
  };}
 };}
 const ctx=vm.createContext({console:{warn(){},error(){}},Date,Intl,Math,fbAuth:account,firebase:{auth:{Auth:{Persistence:{SESSION:'session'}}}},db:{collection:query},Auth:{isLoggedIn:()=>false},Router:{},App:{},Toast:{show(){}},queueMicrotask});
 vm.runInContext(source+'\nthis.Store=Store;',ctx);
 return{S:ctx.Store,account,reads,observed};
}
const within=p=>Promise.race([p,new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error('La operación no terminó')),1000);t.unref();})]);
(async()=>{
 const a=makeSession(),e=makeSession(),e2=makeSession();
 for(const s of [a,e,e2]){const r=await within(s.S.load());assert.equal(r.ok,true);assert.equal(s.observed.size,0);assert.equal(s.account.persistence,'session');}
 const r=await Promise.all([a.S.login('admin@bar.test','adminpass'),e.S.login('empleado@bar.test','employeepass'),e2.S.login('otro@bar.test','employeepass')]);
 assert.ok(r.every(x=>x.ok),JSON.stringify(r));assert.equal(a.S.state.currentUser.role,'admin');assert.equal(e.S.state.currentUser.id,'employee');assert.equal(e2.S.state.currentUser.id,'employee2');
 assert.equal(a.reads.length,1);assert.equal(e.reads.length,1);assert.equal(e2.reads.length,1);
 await e.S.logout();assert.equal(e.S.state.currentUser,null);assert.equal(a.S.state.currentUser.id,'admin');assert.equal(e2.S.state.currentUser.id,'employee2');
 for(const [uid,email,message] of [['denied','denegado@bar.test',/reglas de Firestore/],['missing','sinperfil@bar.test',/no tiene perfil/],['inactive','inactivo@bar.test',/inactiva/],['badrole','sinrol@bar.test',/rol válido/],['blocked','sinlectura@bar.test',/reglas de Firestore/]]){
  const session=makeSession(uid);const start=await within(session.S.load());assert.equal(start.ok,false,uid);assert.match(start.error,message);assert.equal(session.account.currentUser,null);assert.equal(session.S.state.currentUser,null);
  const fail=await within(session.S.login(email,'password'));assert.equal(fail.ok,false,uid);assert.match(fail.error,message);assert.equal(session.account.currentUser,null);
  const retry=await within(session.S.login('empleado@bar.test','employeepass'));assert.equal(retry.ok,true,JSON.stringify(retry));assert.equal(session.S.state.currentUser.id,'employee');
 }
 const wrong=makeSession();
 assert.match((await wrong.S.login('admin','pass')).error,/correo electrónico completo/);assert.equal(wrong.account.signIns,0);
 assert.match((await wrong.S.login('admin@bar.test','bad')).error,/Correo o contraseña incorrectos/);
 const restored=makeSession('admin');assert.equal((await within(restored.S.load())).ok,true);assert.equal(restored.S.state.currentUser.id,'admin');
 const rules=fs.readFileSync(__dirname+'/../firestore.rules','utf8');
 assert.match(rules,/match \/users\/\{uid\} \{[\s\S]*?allow get: if \(signedIn\(\) && uid == request.auth.uid\) \|\| admin\(\);\s*allow list: if admin\(\);/);
 assert.match(rules,/match \/products\/\{id\} \{\s*allow read: if active\(\)/);
 console.log('PASS V54: 3 sesiones independientes; restauración; perfil ausente, inactivo, rol inválido y permisos rechazados; reintento; correo y contraseña; reglas limitadas al propio perfil.');
})().catch(e=>{console.error(e);process.exitCode=1;});
