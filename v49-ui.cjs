/* Local Chromium UI test. Firebase is mocked; never points to the real database.
   Run with Playwright installed, e.g. NODE_PATH=/path/to/node_modules node tests/v49-ui.cjs */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const pageErrors=[];page.on('pageerror',e=>pageErrors.push(e.message));
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="main"><input id="cash-real" type="number" value="0"></div><div id="modal-overlay" class="modal-overlay hidden"><div id="modal" class="modal"></div></div><div id="toast-container"></div></body></html>');
  await page.addStyleTag({content:fs.readFileSync(root+'/styles.css','utf8')});
  await page.addScriptTag({content:fs.readFileSync(root+'/utils.js','utf8')});
  await page.addScriptTag({content:fs.readFileSync(root+'/pages.js','utf8')});
  await page.addScriptTag({content:`
      window.calls={verify:0,reset:0,close:0,route:''};window.failReset=true;
      window.Auth={isAdmin:()=>true,currentUser:()=>({id:'a'})};
      window.App={buildNav(){},flushPendingRefresh(){}};
      window.Router={go(p){calls.route=p;}};
      window.SetupGuide={reset(){}};
      window.Store={
        cancelResetAuthorization(){},getOpenJourney:()=>({id:'j1',numero:'JOR-TEST'}),
        verifyResetPassword:async p=>{calls.verify++;await new Promise(r=>setTimeout(r,120));return p==='correcta'?{ok:true}:{ok:false,error:'Contraseña incorrecta.'}},
        resetSystem:async cb=>{calls.reset++;cb({completed:3,total:15,deleted:15,current:'Ventas',message:'Borrando ventas…'});await new Promise(r=>setTimeout(r,350));return failReset?{ok:false,started:true,error:'Sin conexión.'}:{ok:true,deleted:20,employeeProfilesDeleted:1}},
        closeCash:async (v,cb,id)=>{calls.close++;if(id!=='j1'||v!==0)throw Error('Dato de cierre incorrecto');cb({step:2,total:3,message:'Consultando Firebase…'});await new Promise(r=>setTimeout(r,250));return{ok:true,numero:'JOR-TEST',totalVentasDia:25,esperado:0,real:0,diferencia:0}}
      };
    `});
  const visible=async text=>{await page.getByText(text,{exact:false}).first().waitFor({state:'visible'});};
  await page.evaluate(()=>Pages.openResetSystemModal());
  await page.locator('#reset-system-password').fill('mal');
  await page.getByRole('button',{name:'Verificar contraseña'}).click();
  await visible('Contraseña incorrecta');
  assert.equal(await page.evaluate(()=>calls.reset),0);
  await page.locator('#reset-system-password').fill('correcta');
  await page.getByRole('button',{name:'Mostrar',exact:true}).click();
  assert.equal(await page.locator('#reset-system-password').getAttribute('type'),'text');
  await page.getByRole('button',{name:'Ocultar',exact:true}).click();
  await page.getByRole('button',{name:'Verificar contraseña'}).click();
  await visible('Contraseña correcta');
  assert(await page.locator('#reset-execute').isDisabled());
  assert.equal(await page.evaluate(()=>calls.reset),0);
  await page.locator('#reset-confirm-check').check();
  await page.locator('#reset-execute').click();
  await visible('Borrando ventas');
  assert.equal(await page.locator('progress').evaluate(e=>e.value),3);
  assert.equal(await page.evaluate(()=>Modal.busy),true);
  await page.evaluate(()=>Modal.close());
  assert(await page.locator('#modal-overlay').isVisible());
  await visible('Reinicio interrumpido');
  await visible('borrado puede ser parcial');
  await page.getByRole('button',{name:'Verificar y reintentar'}).click();
  await page.locator('#reset-system-password').fill('correcta');
  await page.evaluate(()=>window.failReset=false);
  await page.getByRole('button',{name:'Verificar contraseña'}).click();
  await visible('Contraseña correcta');
  await page.locator('#reset-confirm-check').check();
  await page.locator('#reset-execute').click();
  await visible('Sistema reiniciado');
  await visible('Limpieza completada y verificada');
  assert.equal(await page.evaluate(()=>calls.reset),2);
  // Verificar que los controles no desbordan el ancho disponible.
  assert(await page.locator('#modal').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.getByRole('button',{name:'Comenzar configuración'}).click();
  await page.setViewportSize({width:1100,height:800});
  await page.locator('#cash-real').fill('');
  await page.evaluate(()=>Pages.closeCash());
  assert.equal(await page.evaluate(()=>calls.close),0);
  await page.locator('#cash-real').fill('0');
  await page.evaluate(()=>Pages.closeCash());
  await visible('Confirmar cierre');
  await page.getByRole('button',{name:'Confirmar cierre'}).click();
  await visible('Consultando Firebase');
  await visible('Jornada finalizada');
  await visible('La caja cuadra correctamente');
  assert(await page.locator('#modal').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await page.getByRole('button',{name:'Ver jornadas'}).click();
  assert.equal(await page.evaluate(()=>calls.route),'jornadas');
  assert.deepEqual(pageErrors,[]);
  console.log('PASS Chromium móvil: contraseña incorrecta/correcta, mostrar clave, confirmación, progreso, pausa, reintento y éxito');
  console.log('PASS Chromium escritorio: efectivo vacío rechazado, cero válido, progreso y comprobante de cierre');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
