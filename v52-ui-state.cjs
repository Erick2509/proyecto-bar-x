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

P.openProductoForm();assert.match(modal,/Monto fijo por unidad/);assert.match(modal,/Con gasto · registrar compra/);assert.match(modal,/Sin gasto · solo inventario/);
S.state.products[0].descuentoPorcentaje=0;S.state.products[0].descuentoMontoUnitario=.4;
P.openProductoForm('p');assert.match(modal,/id="product-promo-amount"[^>]*value="0.4"/);
for(const [id,value] of [['product-promo-type','amount'],['product-promo-percent','20'],['product-promo-amount','0.4'],['product-promo-min','6'],['product-promo-price','2'],['product-promo-preview',''],['product-promo-percent-group',''],['product-promo-amount-group','']])nodes[id]=node(value);
P.updateProductPromoPreview();assert.match(nodes['product-promo-preview'].textContent,/S\/ 12.00 → S\/ 9.60/);assert(nodes['product-promo-percent'].disabled);
nodes['product-promo-type'].value='percent';P.updateProductPromoPreview();assert.match(nodes['product-promo-preview'].textContent,/20%/);assert(nodes['product-promo-amount'].disabled);
nodes['product-promo-type'].value='amount';nodes['product-promo-amount'].value='2.00';P.updateProductPromoPreview();assert(nodes['product-promo-preview'].classList.contains('is-bad'));
P.clearProductPromo();assert.match(nodes['product-promo-preview'].textContent,/Sin promoción/);
P.openAddStockForm('p');assert.match(modal,/Con gasto · registrar compra/);assert.match(modal,/Sin gasto · solo inventario/);
for(const [id,value] of [['stock-add-qty','5'],['stock-add-cost','1.25'],['stock-add-mode','con'],['stock-add-cost-group',''],['stock-add-mode-help',''],['stock-add-new',''],['stock-add-preview',''],['stock-add-submit','']])nodes[id]=node(value);
nodes['stock-add-new'].setAttribute('data-stock','30');P.updateAddStockPreview();assert.equal(nodes['stock-add-preview'].textContent,'S/ 6.25');assert.equal(nodes['stock-add-new'].textContent,'35 und.');
nodes['stock-add-mode'].value='sin';P.updateAddStockPreview();assert.equal(nodes['stock-add-preview'].textContent,'Sin gasto');assert(nodes['stock-add-cost'].disabled);assert.equal(nodes['stock-add-submit'].textContent,'Agregar sin gasto');
ctx.confirmAction=(msg,fn,opts)=>{ctx.message=msg;return{msg,opts};};P.saveAddStock('p');assert.match(ctx.message,/Sin registrar ningún gasto/);
for(const id of ['mov-tipo','mov-stock-mode','mov-costo-group','mov-preview','mov-mode-group','mov-cantidad','mov-costo','mov-preview-amount'])nodes[id]=node(id==='mov-tipo'?'Entrada':'');P.openMovimientoForm('p');assert.match(modal,/Sin gasto · solo inventario/);
assert.match(C.promotionBadge(S.state.products[0]),/S\/ 0.40\/und./);
S.state.cart=[{productoId:'p',cantidad:6}];assert.match(P._cartPanelContent(),/Cobrar · S\/ 9.60/);
console.log('PASS V52 formulario descuento fijo/porcentaje, vista previa, exclusividad, stock inicial y entrada con/sin gasto, confirmación y carrito');
