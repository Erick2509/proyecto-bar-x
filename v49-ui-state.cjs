/* Verify view-controller state changes without a browser or real Firebase. */
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/../pages.js','utf8');
function el(tag='div'){
 return {tagName:tag.toUpperCase(),value:'',textContent:'',className:'',checked:false,disabled:false,hidden:false,type:'password',children:[],focus(){},setAttribute(){},append(...c){this.children.push(...c);},replaceChildren(...c){this.children=c;this.textContent=c.map(x=>x.textContent).join('');},querySelector(sel){return this.selectors?.[sel]||null;},querySelectorAll(){return this.controls||[];}};
}
(async()=>{
 let markup='',nodes={},calls={verify:0,reset:0,close:0},failReset=true;
 const modal=el(),input=el('input');
 function render(html){
  markup=html;nodes={modal,'cash-real':input};
  for(const m of html.matchAll(/id="([^"]+)"/g))nodes[m[1]]=el();
  modal.selectors={h2:el('h2')};
  modal.controls=Object.values(nodes).filter(x=>x!==modal);
  if(nodes['operation-progress'])nodes['operation-progress'].selectors={progress:el('progress'),'.operation-progress-label':el('span')};
  if(nodes['reset-live-details'])nodes['reset-live-details'].selectors={strong:el('strong'),span:el('span')};
 }
 const Modal={busy:false,open:render,close(){if(!this.busy)markup='';}};
 const Store={cancelResetAuthorization(){},getOpenJourney:()=>({id:'j1',numero:'JOR-TEST'}),
   verifyResetPassword:async p=>{calls.verify++;return p==='correcta'?{ok:true}:{ok:false,error:'Contraseña incorrecta.'};},
   resetSystem:async cb=>{calls.reset++;cb({completed:2,total:15,deleted:5,current:'Ventas',message:'Eliminando ventas'});assert.equal(Modal.busy,true);assert.equal(nodes['operation-progress'].selectors.progress.value,2);return failReset?{ok:false,started:true,error:'Sin conexión'}:{ok:true,deleted:5,employeeProfilesDeleted:1};},
   closeCash:async(v,cb,id)=>{calls.close++;assert.equal(Modal.busy,true);assert.equal(v,0);assert.equal(id,'j1');cb({step:2,total:3,message:'Consultando Firebase'});return{ok:true,numero:'JOR-TEST',diferencia:0,esperado:0,real:0,totalVentasDia:20};}
 };
 const context=vm.createContext({console,document:{getElementById:id=>nodes[id],createElement:el},Modal,Store,
   Auth:{isAdmin:()=>true},SetupGuide:{reset(){}},App:{buildNav(){}},Router:{},Toast:{show(){}},Utils:{escapeHtml:x=>String(x),formatMoney:x=>'S/ '+Number(x).toFixed(2)},setTimeout:fn=>fn()});
 vm.runInContext(source+'\nthis.Pages=Pages;',context);const P=context.Pages;
 P.openResetSystemModal();nodes['reset-system-password'].value='mal';await P.validateResetPassword();
 assert.match(nodes['operation-status'].textContent,/Contraseña incorrecta/);assert.equal(calls.reset,0);assert.equal(nodes['reset-system-password'].value,'');
 nodes['reset-system-password'].value='correcta';await P.validateResetPassword();
 assert.match(markup,/Contraseña correcta/);assert.match(markup,/id="reset-execute" disabled/);assert.equal(calls.reset,0);
 await P.executeResetSystem();assert.equal(calls.reset,0);
 nodes['reset-confirm-check'].checked=true;await P.executeResetSystem();assert.match(nodes['operation-status'].textContent,/borrado puede ser parcial/);assert.equal(Modal.busy,false);
 P.openResetSystemModal();nodes['reset-system-password'].value='correcta';await P.validateResetPassword();nodes['reset-confirm-check'].checked=true;failReset=false;await P.executeResetSystem();
 assert.match(markup,/Limpieza completada y verificada/);assert.equal(calls.reset,2);
 input.value='';P.closeCash();assert.equal(calls.close,0);
 input.value='0';P.closeCash();await nodes['close-journey-confirm'].onclick();assert.match(markup,/Jornada finalizada/);assert.match(markup,/La caja cuadra correctamente/);assert.equal(Modal.busy,false);
 console.log('PASS controlador de interfaz: validación, confirmación explícita, progreso, error recuperable y comprobante de cierre');
})().catch(e=>{console.error(e);process.exitCode=1;});
