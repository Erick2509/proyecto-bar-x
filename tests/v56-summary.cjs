/* Real Store + Pages, simulated UI; deterministic financial formulas and exactly 8 rows. */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let markup='',notices=[],u={id:'e',role:'empleado',estado:'Activo',nombres:'Empleada'};
const ctx=vm.createContext({console,Date,Intl,Math,Auth:{currentUser:()=>u,isAdmin:()=>u.role==='admin',isEmployee:()=>u.role==='empleado'},Utils:{formatMoney:n=>'S/ '+Number(n).toFixed(2),escapeHtml:s=>String(s??''),formatDate:s=>s||'',formatTime:s=>s||''},Modal:{open:x=>{markup=x;}},Toast:{show:m=>notices.push(m)},document:{getElementById:()=>null},Router:{current:'jornadas'}});
for(const [f,v] of [['store','Store'],['pages','Pages']])vm.runInContext(fs.readFileSync(__dirname+'/../'+f+'.js','utf8')+'\nthis.'+v+'='+v+';',ctx);
const {Store:S,Pages:P}=ctx;
const j={id:'j1',numero:'JOR-test',usuarioId:'e',estado:'Abierta',montoInicial:30,fechaApertura:'2026-12-28',horaApertura:'12:00:00'};
S.state.currentUser=u;S.state.jornadas=[j];S.state.cashSessions=[{id:'j1',usuarioId:'e',estado:'Abierta',montoInicial:30}];
S.state.sales=[
 {id:'v1',jornadaId:'j1',estado:'Completada',total:90,descuentoMonto:10,pagos:[{metodo:'Efectivo',monto:20},{metodo:'Yape',monto:70}]},
 {id:'v2',cajaId:'j1',estado:'Completada',total:50,descuentoMonto:5,pagos:[{metodo:'Plin',monto:20},{metodo:'Tarjeta',monto:30}]},
 {id:'v3',jornadaId:'j1',estado:'Anulada',total:100,descuentoMonto:9,metodoPago:'Efectivo'},
 {id:'v4',jornadaId:'otra',estado:'Completada',total:300,descuentoMonto:50,metodoPago:'Efectivo'}
];
S.state.expenses=[{jornadaId:'j1',monto:12,metodoPago:'Efectivo'},{jornadaId:'j1',monto:8,metodoPago:'Yape'},{jornadaId:'j1',estado:'Anulado',monto:40},{jornadaId:'otra',monto:100}];
S.state.cashMovements=[{jornadaId:'j1',tipo:'Ingreso',monto:100},{jornadaId:'j1',tipo:'Retiro',monto:40}];
const validate=(st)=>{assert.equal(st.initial,30);assert.equal(st.totalDiscounts,15);assert.equal(st.pay.Efectivo,20);assert.equal(st.pay.Yape+st.pay.Plin,90);assert.equal(st.pay.Tarjeta,30);assert.equal(st.totalExpenses,20);assert.equal(st.totalCash,50);assert.equal(st.totalSales,140);};
const labels=['Efectivo inicial','Descuentos aplicados','Efectivo','Yape/Plin','Tarjeta','Gastos','Total efectivo','Total de ventas'];
function checkMarkup(html){const rows=[...html.matchAll(/<div class="journey-summary-row[^"]*"><span>([^<]+)/g)].map(m=>m[1]);assert.deepEqual(rows,labels);for(const x of ['cash-real','openCashMovementForm','saveCashMovement','Efectivo esperado','Efectivo contado','Diferencia de caja','Ingresos adicionales','Retiros de caja'])assert(!html.includes(x),x);}
(async()=>{
 const st=P._journeyStats(j);validate(st);checkMarkup(P._journeySummaryRows(st));
 checkMarkup(P.caja());checkMarkup(P.dashboardEmployee());
 S.loadJourneyDetail=undefined;await P.viewJornada('j1');checkMarkup(markup);assert.doesNotMatch(markup,/Responsable \/ empleados|Subtotal antes|Ir a la jornada actual/);
 const old={...j,estado:'Cerrada',efectivoVentas:20,yapeVentas:70,plinVentas:20,tarjetaVentas:30,totalVentas:999,totalGastos:20};
 validate(P._journeyStats(old)); // legacy discount reconstructed from sales, total calculated from methods.
 const closed={...old,totalDescuentos:15};S.state.jornadas=[closed];S.state.sales=[];S.state.expenses=[];
 validate(P._journeyStats(closed));await P.viewJornada('j1');checkMarkup(markup);
 u={id:'other',role:'empleado'};markup='';await P.viewJornada('j1');assert.equal(markup,'');assert.equal(notices.at(-1),'Jornada no encontrada');
 u={id:'admin',role:'admin'};await P.viewJornada('j1');checkMarkup(markup);
 const zero=S.journeyFinancialSummary({montoInicial:0,estado:'Abierta'},[],[]);assert.equal(zero.totalSales,0);assert.equal(zero.totalCash,0);
 const rules=fs.readFileSync(__dirname+'/../firestore.rules','utf8');assert.match(rules,/match \/cashMovements\/\{id\}[\s\S]*?allow create: if restorationWrite\(\)/);assert.match(rules,/get\('efectivoReal', null\) == null/);assert.match(rules,/'totalDescuentos'/);
 console.log('PASS V56: ocho conceptos, efectivo inicial + efectivo, métodos y descuentos, gastos separados, anulación, legado, cierre guardado, permisos y retiro de acciones.');
})().catch(e=>{console.error(e);process.exitCode=1;});
