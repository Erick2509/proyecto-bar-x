/* Controladores de formulario y pago con Store real y DOM simulado. Sin red. */
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes={};
function node(value=''){
 const c=new Set(),attrs={};
 return {value,innerHTML:'',textContent:'',disabled:false,classList:{toggle(k,v){v?c.add(k):c.delete(k)},contains:k=>c.has(k),add:k=>c.add(k),remove:k=>c.delete(k)},setAttribute(k,v){attrs[k]=v},getAttribute:k=>attrs[k],removeAttribute:k=>delete attrs[k]};
}
let modal='';
const ctx=vm.createContext({console,document:{getElementById:k=>nodes[k]},Modal:{open(s){modal=s}},Router:{current:'ventas'},Utils:{escapeHtml:v=>String(v??''),formatMoney:v=>'S/ '+Number(v).toFixed(2),stockBadge:()=>''},Toast:{show(){}},Date,Intl,Math});
for(const name of ['store','components','pages'])vm.runInContext(fs.readFileSync(__dirname+'/../'+name+'.js','utf8')+'\nthis.'+({store:'Store',components:'Components',pages:'Pages'}[name])+'='+({store:'Store',components:'Components',pages:'Pages'}[name])+';',ctx);
const {Store:S,Pages:P,Components:C}=ctx;
ctx.Auth={isAdmin:()=>S.state.currentUser.role==='admin',currentUser:()=>S.state.currentUser};
S.state.currentUser={id:'a',role:'admin',estado:'Activo'};
S.state.categories=[{id:'cat',nombre:'Cerveza',estado:'Activo'}];S.state.products=[{id:'p',nombre:'Pilsen',categoriaId:'cat',precioVenta:2,precioCompra:1,stock:30,stockMinimo:1,estado:'Activo',descuentoPorcentaje:20,descuentoMinimo:6}];
P.openProductoForm();assert.match(modal,/name="descuentoPorcentaje"/);assert.match(modal,/name="descuentoMinimo"/);assert.match(modal,/id="product-promo-percent"[^>]*value=""/);
P.openProductoForm('p');assert.match(modal,/id="product-promo-percent"[^>]*value="20"/);assert.match(modal,/id="product-promo-min"[^>]*value="6"/);
for(const [id,value] of [['product-promo-percent','20'],['product-promo-min','6'],['product-promo-price','2'],['product-promo-preview','']])nodes[id]=node(value);
P.updateProductPromoPreview();assert.match(nodes['product-promo-preview'].textContent,/S\/ 12.00 → S\/ 9.60/);
nodes['product-promo-min'].value='1.5';P.updateProductPromoPreview();assert(nodes['product-promo-preview'].classList.contains('is-bad'));P.clearProductPromo();assert.match(nodes['product-promo-preview'].textContent,/Sin promoción/);
S.state.currentUser={id:'e',role:'empleado',estado:'Activo'};S.state.discountPolicy={known:true,enabled:true};
assert.match(C.promotionBadge(S.state.products[0]),/20% desde 6/);
S.state.cart=[{productoId:'p',cantidad:5}];assert.match(P._cartPanelContent(),/Faltan 1 und./);
S.state.cart[0].cantidad=6;assert.match(P._cartPanelContent(),/Cobrar · S\/ 9.60/);
for(const id of ['cart-panel','sale-products','sale-search','sale-discount-box','sale-discount-unavailable','sale-discount-type','sale-discount-value','sale-discount-summary','sale-discount-error','pay-auto-discount','pay-price-change','pay-final-total','split-amount-1','split-amount-2','split-method-1','split-method-2','split-check','btn-confirm-pay'])nodes[id]=node();
nodes['sale-search'].value='Pilsen';nodes['split-amount-1'].value='4';nodes['split-method-1'].value='Efectivo';nodes['split-method-2'].value='Yape';nodes['sale-discount-type'].value='amount';
P.syncDiscountPolicy();assert.equal(nodes['pay-final-total'].textContent,'S/ 9.60');assert.equal(nodes['split-amount-2'].value,'5.60');
S.state.discountPolicy.enabled=false;P.syncDiscountPolicy();assert.match(C.promotionBadge(S.state.products[0]),/Descuento desactivado/);assert.match(nodes['cart-panel'].innerHTML,/Cobrar · S\/ 12.00/);assert.equal(nodes['pay-final-total'].textContent,'S/ 12.00');assert.match(nodes['sale-discount-unavailable'].textContent,/desactivadas/);assert.equal(nodes['split-amount-2'].value,'8.00');
S.state.discountPolicy.enabled=true;P.syncDiscountPolicy();assert.equal(nodes['pay-final-total'].textContent,'S/ 9.60');assert.match(nodes['pay-price-change'].textContent,/Promociones actualizadas/);assert.equal(nodes['sale-search'].value,'Pilsen');
S.state.products[0].descuentoPorcentaje=10;P.syncProductPromotions();assert.equal(nodes['pay-final-total'].textContent,'S/ 10.80');assert.match(nodes['pay-price-change'].textContent,/actualizaron/);
console.log('PASS V51 formulario nuevo/editar, previsualización y eliminación, insignia, carrito, sincronización de promoción y permiso, búsqueda y pago dividido');
