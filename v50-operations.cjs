/* Controller tests: minimal DOM and deferred server responses. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function element(tag='div'){
 let attrs={},classes=new Set();
 const e={tagName:tag.toUpperCase(),disabled:false,hidden:false,isConnected:true,value:'',textContent:'',children:[],style:{},className:'',classList:{
  add(...a){a.forEach(x=>classes.add(x));},remove(...a){a.forEach(x=>classes.delete(x));},contains(x){return classes.has(x);},toggle(x,force){if(force===undefined)force=!classes.has(x);force?classes.add(x):classes.delete(x);return force;}},
  setAttribute(k,v){attrs[k]=String(v);},getAttribute:k=>attrs[k]??null,removeAttribute:k=>delete attrs[k],
  replaceChildren(...ch){e.children=ch;e.textContent=ch.map(x=>x.textContent||'').join('');},append(...ch){e.children.push(...ch);},
  before(ch){e.parent?.append(ch);},after(ch){e.parent?.append(ch);},remove(){e.isConnected=false;},focus(){},
  querySelector(){return null;},querySelectorAll(){return [];}
 };
 return e;
}
const nodes={};const modal=element(),overlay=element(),toast=element(),footer=element();overlay.classList.add('hidden');footer.parent=modal;
nodes.modal=modal;nodes['modal-overlay']=overlay;nodes['toast-container']=toast;
let controls=[],panel=null,progress=null,html='';
function addNode(key,tag='div'){const n=element(tag);nodes[key]=n;return n;}
Object.defineProperty(modal,'innerHTML',{get:()=>html,set(v){
 html=v;controls.forEach(c=>c.isConnected=false);if(panel)panel.isConnected=false;panel=null;progress=null;controls=[];
 delete nodes['confirm-yes'];delete nodes['confirm-no'];
 if(v){for(const id of ['confirm-yes','confirm-no'])if(v.includes('id="'+id+'"'))controls.push(addNode(id,'button'));controls.push(element('button'));}
}});
modal.querySelector=sel=>sel==='[data-operation-feedback]'?panel:sel==='[data-operation-progress]'?progress:sel==='.modal-footer'?footer:null;
modal.querySelectorAll=()=>controls;
modal.append=ch=>{ch.parent=modal;if(ch.getAttribute('data-operation-feedback')!==null)panel=ch;if(ch.getAttribute('data-operation-progress')!==null)progress=ch;};
const navigator={onLine:true};const ctx=vm.createContext({console,document:{getElementById:id=>nodes[id],createElement:element},App:{flushPendingRefresh(){}},window:{addEventListener(){}},navigator,setTimeout,clearTimeout});
vm.runInContext(fs.readFileSync(__dirname+'/../utils.js','utf8')+'\nthis.Confirm=confirmAction;this.Modal=Modal;this.OperationUI=OperationUI;',ctx);
const {Confirm,Modal,OperationUI}=ctx;
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
(async()=>{
 let calls=0,next=defer();
 Confirm('Guardar datos',async()=>{calls++;return await next.promise;},{key:'test',processingText:'Guardando…'});
 const yes=nodes['confirm-yes'],no=nodes['confirm-no'];
 const pending=yes.onclick();
 assert.equal(calls,1);assert.equal(Modal.busy,true);assert.equal(yes.disabled,true);assert.equal(no.disabled,true);assert.match(panel.textContent,/Guardando/);assert(panel.children[0].className.includes('spinner'));
 await yes.onclick();assert.equal(calls,1);Modal.close();assert.equal(overlay.classList.contains('hidden'),false);
 next.resolve({ok:false,error:'Error del servidor'});await pending;assert.match(panel.textContent,/Error del servidor/);assert.equal(yes.disabled,false);assert.equal(no.disabled,false);assert.equal(Modal.busy,false);
 next=defer();const retry=yes.onclick();assert.equal(calls,2);next.resolve({ok:true,message:'Guardado'});await retry;assert.match(panel.textContent,/Guardado/);assert.equal(yes.hidden,true);assert.equal(yes.disabled,true);assert.equal(no.textContent,'Cerrar');
 Modal.close();assert.equal(overlay.classList.contains('hidden'),true);
 Confirm('Guardar y cerrar',async()=>{Modal.complete();return{ok:true}},{key:'close'});
 await nodes['confirm-yes'].onclick();assert.equal(overlay.classList.contains('hidden'),true);assert.equal(OperationUI.active,null);
 Confirm('Sin conexión',async()=>{calls++;return{ok:true}},{key:'offline'});navigator.onLine=false;
 await nodes['confirm-yes'].onclick();assert.equal(calls,2);assert.match(panel.textContent,/Sin conexión/);assert.equal(nodes['confirm-yes'].disabled,false);
 navigator.onLine=true;Modal.close();
 // UI de permiso y descuento: los empleados sin permiso no conservan un descuento pendiente.
 let permission=true,admin=false;
 ctx.Store={state:{discountPolicy:{known:true,enabled:true}},canApplyDiscount:()=>admin||permission,getCartTotal:()=>100,getSaleQuote:(type,value)=>({type,value,subtotal:100,autoDiscount:0,manualDiscount:value,discount:value,total:100-value,valid:value>=0&&value<100,adminRequired:value>20})};
 ctx.Auth={isAdmin:()=>admin};ctx.Router={};
 vm.runInContext(fs.readFileSync(__dirname+'/../pages.js','utf8')+'\nthis.Pages=Pages;',ctx);
 const P=ctx.Pages;
 for(const id of ['discount-policy-switch','discount-policy-badge','discount-policy-retry','sale-discount-box','sale-discount-unavailable','sale-discount-type','sale-discount-value','sale-discount-summary','sale-discount-error','pay-final-total','btn-confirm-pay','split-pay-area','split-amount-1','split-amount-2','split-check','split-method-1','split-method-2'])addNode(id);
 nodes['sale-discount-type'].value='percent';nodes['sale-discount-value'].value='15';nodes['split-amount-1'].value='40';nodes['split-method-1'].value='Efectivo';nodes['split-method-2'].value='Yape';
 P.syncDiscountPolicy();assert.equal(P.readSaleDiscount().total,85);assert.equal(nodes['split-amount-2'].value,'45.00');
 permission=false;ctx.Store.state.discountPolicy.enabled=false;P.syncDiscountPolicy();
 assert.equal(nodes['sale-discount-box'].classList.contains('hidden'),true);assert.equal(nodes['sale-discount-value'].value,'0');assert.equal(P.readSaleDiscount().total,100);assert.equal(nodes['split-amount-2'].value,'60.00');assert.match(nodes['sale-discount-unavailable'].textContent,/retiró/);
 admin=true;P.syncDiscountPolicy();assert.equal(nodes['sale-discount-box'].classList.contains('hidden'),false);nodes['sale-discount-value'].value='30';assert.equal(P.readSaleDiscount().total,70);
 console.log('PASS confirmación: indicador, bloqueo de doble clic/cierre, error persistente, reintento, éxito sin repetir y estado offline');
 console.log('PASS UI: revocación inmediata, ajuste de pago dividido y excepción del administrador');
})().catch(e=>{console.error(e);process.exitCode=1;});
