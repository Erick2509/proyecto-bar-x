/* Controladores de formulario y pago con Store real y DOM simulado. Sin red. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes={};
function node(value=''){
 const c=new Set(),attrs={};
 return {value,innerHTML:'',textContent:'',disabled:false,classList:{toggle(k,v){v?c.add(k):c.delete(k)},contains:k=>c.has(k),add:k=>c.add(k),remove:k=>c.delete(k)},setAttribute(k,v){attrs[k]=v},getAttribute:k=>attrs[k],removeAttribute:k=>delete attrs[k]};
}
let modal='',layout='';
const ctx=vm.createContext({console,document:{getElementById:k=>nodes[k]},Modal:{open(s,options){modal=s;layout=options?.layout}},Router:{current:'ventas'},Utils:{escapeHtml:v=>String(v??''),formatMoney:v=>'S/ '+Number(v).toFixed(2),stockBadge:()=>''},Toast:{show(){}},Date,Intl,Math});
for(const name of ['store','components','pages'])vm.runInContext(fs.readFileSync(__dirname+'/../'+name+'.js','utf8')+'\nthis.'+({store:'Store',components:'Components',pages:'Pages'}[name])+'='+({store:'Store',components:'Components',pages:'Pages'}[name])+';',ctx);
const {Store:S,Pages:P,Components:C}=ctx;
ctx.Auth={isAdmin:()=>S.state.currentUser.role==='admin',currentUser:()=>S.state.currentUser};
S.state.currentUser={id:'a',role:'admin',estado:'Activo'};
S.state.categories=[{id:'cat',nombre:'Cerveza',estado:'Activo'}];S.state.products=[{id:'p',nombre:'Pilsen',categoriaId:'cat',precioVenta:2,precioCompra:1,stock:30,stockMinimo:1,estado:'Activo',descuentoPorcentaje:20,descuentoMinimo:6}];

const prod=S.state.products[0];
prod.precioVenta=3;prod.descuentoPorcentaje=50;prod.descuentoActivo=false;
S.state.discountPolicy={known:true,enabled:true};
P.openProductoForm();assert.equal(layout,'product');assert.match(modal,/product-form-grid/);assert.match(modal,/product-form-main/);assert.match(modal,/product-form-options/);assert.match(modal,/id="product-promo-active"/);assert.match(modal,/max="99.99"/);
P.openProductoForm('p');assert.equal(layout,'product');assert.match(modal,/id="product-promo-active"\s+onchange/);assert.match(modal,/value="50"/);
for(const [id,value] of [['product-promo-type','percent'],['product-promo-percent','50'],['product-promo-amount',''],['product-promo-min','6'],['product-promo-price','3'],['product-promo-preview',''],['product-promo-state',''],['product-promo-active','']])nodes[id]=node(value);
nodes['product-promo-active'].checked=false;P.updateProductPromoPreview();assert.match(nodes['product-promo-preview'].textContent,/Desactivada/);assert.match(nodes['product-promo-preview'].textContent,/S\/ 18.00 → S\/ 9.00/);
nodes['product-promo-active'].checked=true;P.updateProductPromoPreview();assert.match(nodes['product-promo-state'].textContent,/Activada al guardar/);
assert.match(C.promotionControl(prod),/role="switch"/);assert.match(C.promotionControl(prod),/aria-checked="false"/);assert.match(C.promotionControl(prod),/50% desde 6/);
ctx.confirmAction=(msg,fn,opts)=>{ctx.confirmation={msg,fn,opts};return ctx.confirmation;};P.toggleProductPromotion('p');assert.match(ctx.confirmation.msg,/Activar 50%/);
prod.descuentoActivo=true;assert.match(C.promotionControl(prod),/aria-checked="true"/);
P.openProductoForm('p');assert.match(modal,/id="product-promo-active" checked/);
P.toggleProductPromotion('p');assert.match(ctx.confirmation.msg,/Desactivar el descuento/);
S.state.currentUser={id:'e',role:'empleado',estado:'Activo'};S.state.cart=[{productoId:'p',cantidad:6}];
assert.match(C.promotionBadge(prod),/50% desde 6/);assert.doesNotMatch(C.promotionControl(prod),/role="switch"/);assert.match(P._cartPanelContent(),/Cobrar · S\/ 9.00/);
for(const id of ['cart-panel','sale-products','sale-search','sale-discount-box','sale-discount-unavailable','sale-discount-type','sale-discount-value','sale-discount-summary','sale-discount-error','pay-auto-discount','pay-price-change','pay-final-total','split-amount-1','split-amount-2','split-method-1','split-method-2','split-check','btn-confirm-pay','sale-manual-limit'])nodes[id]=node();
nodes['sale-discount-type'].value='amount';nodes['sale-discount-value'].value='0';nodes['split-amount-1'].value='4';nodes['split-method-1'].value='Efectivo';nodes['split-method-2'].value='Yape';
P.syncDiscountPolicy();assert.equal(nodes['pay-final-total'].textContent,'S/ 9.00');assert.equal(nodes['btn-confirm-pay'].disabled,false);assert.match(nodes['pay-auto-discount'].textContent,/Ahorras S\/ 9.00/);
prod.descuentoActivo=false;P.syncProductPromotions();assert.match(C.promotionBadge(prod),/Desactivado/);assert.doesNotMatch(C.promotionBadge(prod),/50%/);assert.equal(nodes['pay-final-total'].textContent,'S/ 18.00');assert.match(nodes['pay-price-change'].textContent,/actualizaron/);assert.match(nodes['cart-panel'].innerHTML,/Cobrar · S\/ 18.00/);
prod.descuentoActivo=true;P.syncProductPromotions();assert.match(C.promotionBadge(prod),/50% desde 6/);assert.equal(nodes['pay-final-total'].textContent,'S/ 9.00');
S.state.discountPolicy.enabled=false;P.syncDiscountPolicy();assert.match(C.promotionBadge(prod),/Descuento desactivado/);assert.doesNotMatch(C.promotionBadge(prod),/50%/);assert.equal(nodes['pay-final-total'].textContent,'S/ 18.00');
S.state.discountPolicy.enabled=true;P.syncDiscountPolicy();assert.equal(nodes['pay-final-total'].textContent,'S/ 9.00');assert.equal(nodes['btn-confirm-pay'].disabled,false);
S.state.cashSessions=[{id:'c',usuarioId:'e',estado:'Abierta'}];
P.openPago();
assert.match(modal,/id="pay-final-total"/);assert.match(modal,/data-method="Efectivo"/);
assert.doesNotMatch(modal,/Descuento adicional|sale-discount-type|sale-discount-value|sale-manual-limit/);
console.log('PASS V53 UI: formulario y switch, vista previa, administración exclusiva, indicador de empleado, control global/individual, cobro con 50% sin descuento adicional');

const css=fs.readFileSync(__dirname+'/../styles.css','utf8');assert.match(css,/grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/);assert.match(css,/@media\(max-width:760px\)[\s\S]*?product-form-grid\{grid-template-columns:minmax\(0,1fr\)/);console.log('PASS V57: formulario crear/editar y reglas CSS de dos columnas/una columna');
