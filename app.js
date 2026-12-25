/* ===== APP ROUTER & INIT ===== */
/* ===== ASISTENTE DE PUESTA EN MARCHA ===== */
const SetupGuide = {
  KEY: 'px_setup_v30',

  _read() {
    try { return JSON.parse(localStorage.getItem(this.KEY) || '{}'); }
    catch (_) { return {}; }
  },
  _write(data) {
    try { localStorage.setItem(this.KEY, JSON.stringify(data)); } catch (_) {}
  },
  reset() {
    this._write({active:true,completed:false,cashOpened:false,saleDone:false,saleSkipped:false});
  },
  restart() {
    this._write({active:true,completed:false,cashOpened:false,saleDone:false,saleSkipped:false});
    try { App.buildNav(); } catch (_) {}
  },
  mark(flag) {
    const d = this._read();
    d.active = true;
    d.completed = false;
    d[flag] = true;
    this._write(d);
    try { App.buildNav(); } catch (_) {}
  },
  skipSale() { this.mark('saleSkipped'); },
  snapshot() {
    const d = this._read();
    const hasCategory = Store.state.categories.some(c => c.estado !== 'Inactivo');
    const hasProduct = Store.state.products.some(p => p.estado !== 'Inactivo');
    const hasStock = Store.state.products.some(p => p.estado === 'Activo' && Number(p.stock || 0) > 0);
    const hasEmployee = Store.state.users.some(u => u.role === 'empleado' && String(u.estado || '').toLowerCase() === 'activo');
    const cashOpened = !!d.cashOpened || Store.state.cashSessions.some(c => c.estado === 'Abierta');
    const saleDone = !!d.saleDone || Store.state.sales.some(v => v.estado !== 'Anulada');
    const saleReady = saleDone || !!d.saleSkipped;
    return {data:d,hasCategory,hasProduct,hasStock,hasEmployee,cashOpened,saleDone,saleSkipped:!!d.saleSkipped,saleReady,
      canFinish:hasCategory && hasProduct && hasStock && cashOpened && saleReady};
  },
  isActive() {
    if (!Auth.isAdmin()) return false;
    const d = this._read();
    if (d.completed) return false;
    if (d.active) return true;
    // No activar automáticamente en instalaciones antiguas que ya tienen catálogo.
    // Sí activarlo cuando la base está realmente vacía o acaba de reiniciarse.
    if (Store.state.categories.length === 0 && Store.state.products.length === 0) {
      this._write({...d,active:true,completed:false});
      return true;
    }
    return false;
  },
  finish() {
    const s = this.snapshot();
    if (!s.canFinish) return {ok:false,error:'Completa los pasos obligatorios antes de finalizar el tutorial'};
    this._write({...s.data,active:false,completed:true});
    try { App.buildNav(); } catch (_) {}
    return {ok:true};
  },
  isPageEnabled(page) {
    if (!Auth.isAdmin() || !this.isActive()) return true;
    const s = this.snapshot();
    if (['dashboard','configuracion','categorias'].includes(page)) return true;
    if (page === 'productos') return s.hasCategory;
    if (['movimientos','empleados'].includes(page)) return s.hasProduct;
    if (page === 'caja') return s.hasStock;
    if (page === 'jornadas') return true;
    if (page === 'ventas') return s.hasStock && s.cashOpened;
    if (['historial','gastos','reportes'].includes(page)) return s.saleReady;
    return true;
  },
  reason(page) {
    const s = this.snapshot();
    if (page === 'productos' && !s.hasCategory) return 'Primero crea al menos una categoría.';
    if (['movimientos','empleados'].includes(page) && !s.hasProduct) return 'Primero registra al menos un producto en Inventario.';
    if (page === 'caja' && !s.hasStock) return 'Primero agrega stock a por lo menos un producto.';
    if (page === 'ventas' && !s.cashOpened) return 'Primero abre una jornada desde Jornada y Caja.';
    if (['historial','gastos','reportes'].includes(page) && !s.saleReady) return 'Completa u omite la venta de prueba para habilitar este apartado.';
    return 'Este apartado todavía está bloqueado por el tutorial de inicio.';
  },
  explain(page) {
    Toast.show(this.reason(page), 'error');
    Router.go('configuracion');
  }
};

const Router = {
  current: null,

  routes: {
    dashboard: () => Auth.isAdmin() ? Pages.dashboardAdmin() : Pages.dashboardEmployee(),
    ventas: () => Pages.ventas(),
    historial: () => Pages.historial(),
    movimientos: () => Pages.movimientos(),
    categorias: () => Pages.categorias(),
    productos: () => Pages.productos(),
    empleados: () => Pages.empleados(),
    gastos: () => Pages.gastos(),
    caja: () => Pages.caja(),
    jornadas: () => Pages.jornadas(),
    reportes: () => Pages.reportes(),
    configuracion: () => Pages.configuracion(),
    productosDisponibles: () => Pages.productosDisponibles(),
    inicio: () => Pages.dashboardEmployee()
  },

  navVersion:0,
  loading:false,
  maintenanceInfo:null,
  maintenanceKnown:false,
  visited:new Set(),
  sessionUid:null,
  warmTimer:null,
  warmedUid:null,
  warmVersion:0,
  lastRequested:null,
  pageNames:{dashboard:'Inicio',inicio:'Inicio',ventas:'Nueva venta',historial:'Historial de ventas',movimientos:'Movimientos',categorias:'Categorías',productos:'Inventario',empleados:'Empleados',gastos:'Gastos',caja:'Jornada y Caja',jornadas:'Jornadas',reportes:'Reportes',configuracion:'Configuración',productosDisponibles:'Inventario disponible'},
  corePages:new Set(['ventas','productos','productosDisponibles','categorias','configuracion']),

  resetNavigation(){
    clearTimeout(this.warmTimer);this.warmTimer=null;this.warmedUid=null;this.warmVersion++;
    this.navVersion++;this.current=null;this.loading=false;this.maintenanceInfo=null;this.maintenanceKnown=false;this.visited.clear();this.lastRequested=null;this.sessionUid=null;
  },
  closeSidebar(){
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebar-backdrop')?.classList.remove('show');
  },
  renderMaintenance(){
    clearTimeout(this.warmTimer);this.warmTimer=null;this.warmedUid=null;this.warmVersion++;
    this.navVersion++;this.loading=false;this.current='mantenimiento';this.visited.clear();
    const main=document.getElementById('main-content');
    if(main)main.innerHTML='<section class="alert alert-warning m-3"><h2>'+ (this.maintenanceKnown?'Mantenimiento en curso':'No se pudo verificar la conexión')+'</h2><p>Las operaciones están temporalmente inhabilitadas hasta que se confirme el estado del sistema.</p><button class="btn btn-primary" onclick="Router.retryNavigation()">Reintentar conexión</button> '+(Auth.isAdmin()?'<button class="btn btn-secondary" onclick="Router.go(&quot;configuracion&quot;)">Ir a Configuración</button>':'')+'</section>';
    document.getElementById('fab-cart')?.classList.add('hidden');this.updateNav();
  },
  retryNavigation(){return this.go(this.lastRequested|| (Auth.isAdmin()?'dashboard':'inicio'));},
  onMaintenanceState(status){
    this.maintenanceKnown=status.known;this.maintenanceInfo=status.info;
    if(!Auth.isLoggedIn()||!this.current)return;
    if((!status.known||status.info?.active)&&!(Auth.isAdmin()&&this.current==='configuracion')){
      // Una confirmación remota de mantenimiento bloquea incluso una navegación pendiente.
      if(this.current!=='mantenimiento'&&(status.info?.active||!this.loading))this.renderMaintenance();
    }else if(status.known&&!status.info?.active&&this.current==='mantenimiento'&&!this.loading){
      if(!App.isInteracting())this.retryNavigation();
    }else if(this.current==='configuracion'){
      try{Pages.syncDiscountPolicy?.();}catch(_){}
    }
  },
  _filters(page){
    const cfg={
      productos:[['prod-search','prod-cat-filter','prod-stock-filter'],'filterProductos'],
      ventas:[['sale-search'],'filterSaleProducts'],
      productosDisponibles:[['pd-search'],'filterPD'],
      empleados:[['emp-search'],'filterEmpleados'],
      historial:[['hist-search','hist-method','hist-journey','hist-from','hist-to'],'filterHistorial'],
      gastos:[['gasto-search','gasto-cat-filter','gasto-origin-filter','gasto-journey','gasto-from','gasto-to'],'filterGastos'],
      movimientos:[['mov-search','mov-type','mov-journey','mov-from','mov-to'],'filterMovimientos'],
      jornadas:[['journey-search','journey-status','journey-from','journey-to'],'filterJornadas']
    }[page];
    return cfg?{fn:cfg[1],values:cfg[0].map(id=>[id,document.getElementById(id)?.value]).filter(([,v])=>v!==undefined)}:null;
  },
  _render(page,{preserve=false}={}){
    const main=document.getElementById('main-content'),scroll=window.scrollY||0,filters=preserve?this._filters(page):null,previousPage=preserve?Pages._pages?.[page]:null;
    const reportInputs=preserve&&page==='reportes'?['report-from','report-to'].map(id=>[id,document.getElementById(id)?.value]):null;
    main.innerHTML=(this.routes[page]||this.routes.dashboard)();
    this.makeTablesMobileFriendly(main);Pages.initPagination?.(page);
    if(filters){
      let changed=false;
      for(const [id,value] of filters.values){const el=document.getElementById(id);if(el&&el.value!==value){el.value=value;changed=true;}}
      if(changed)Pages[filters.fn]?.(false);
      // Conserva la página actual cuando se actualizan datos en segundo plano.
      const tbody={productos:'prod-tbody',historial:'hist-tbody',movimientos:'mov-tbody',gastos:'gasto-tbody',empleados:'emp-tbody',caja:'cash-tbody',jornadas:'journey-tbody'}[page];
      if(previousPage&&tbody)Pages._paginateRows?.(page,tbody,previousPage);
    }
    if(reportInputs){for(const [id,value] of reportInputs){const el=document.getElementById(id);if(el&&value!==undefined)el.value=value;}const btn=document.getElementById('report-export');if(btn)btn.disabled=!Pages._reportExportReady;}
    App.buildNav();this.updateNav();
    document.getElementById('fab-cart')?.classList.toggle('hidden',!(Auth.isEmployee()&&['ventas','inicio','productosDisponibles'].includes(page)));
    App.updateCartBadge();
    window.scrollTo(0,preserve?scroll:0);
  },
  setDataStatus(message,error=false){
    let status=document.getElementById('navigation-status');
    if(!message){status?.remove();return;}
    if(!status){status=document.createElement('div');status.id='navigation-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');document.getElementById('main-content')?.prepend(status);}
    status.className='navigation-status'+(error?' is-error':'');
    status.innerHTML=error?'<span></span><button class="btn btn-secondary btn-sm" onclick="Router.retryNavigation()">Reintentar</button>':'<span></span><span class="spinner-border spinner-border-sm" aria-hidden="true"></span>';
    status.querySelector('span').textContent=message;
  },
  // Prepara las pantallas que usa a diario un empleado, después de mostrar la inicial.
  // No se bloquea el primer acceso y no se consulta nada de otro usuario.
  warmEmployeePages(){
    const uid=this.sessionUid;
    if(!uid||!Auth.isEmployee()||!this.maintenanceKnown||this.maintenanceInfo?.active||this.warmedUid===uid||this.warmTimer)return;
    const version=this.warmVersion;
    this.warmTimer=setTimeout(async()=>{
      this.warmTimer=null;
      const valid=()=>this.warmVersion===version&&this.sessionUid===uid&&Auth.currentUser()?.id===uid&&this.maintenanceKnown&&!this.maintenanceInfo?.active;
      if(!valid()||typeof navigator!=='undefined'&&navigator.onLine===false)return;
      this.warmedUid=uid;
      const pages=['historial','jornadas','caja'];
      await Promise.allSettled(pages.map(async page=>{
        if(!valid()||this.visited.has(page))return;
        const result=await Store.preparePage(page,{warm:true});
        if(valid()&&result?.ok)this.visited.add(page);
      }));
    },250);
  },
  async go(page, options = {}) {
    if(typeof OperationUI!=='undefined'&&OperationUI.active&&!OperationUI.active.inModal){Toast.show('Espera a que termine la operación en curso.','error');return;}
    if(!Auth.isLoggedIn()){App.showLogin();return;}
    const uid=Auth.currentUser()?.id;
    if(uid!==this.sessionUid){this.resetNavigation();this.sessionUid=uid;}
    const adminOnly=['movimientos','categorias','productos','empleados','gastos','reportes','configuracion'];
    if(adminOnly.includes(page)&&!Auth.isAdmin()){Toast.show('Acceso denegado','error');page='dashboard';}
    if(!this.routes[page])page=Auth.isAdmin()?'dashboard':'inicio';
    if(Auth.isAdmin()&&!SetupGuide.isPageEnabled(page)){Toast.show(SetupGuide.reason(page),'error');page='configuracion';}
    const oldPage=this.current,version=++this.navVersion,main=document.getElementById('main-content');
    const same=oldPage===page&&options.preserveScroll;
    const isCurrent=()=>version===this.navVersion&&Auth.isLoggedIn()&&Auth.currentUser()?.id===uid;
    this.loading=true;this.lastRequested=page;this.current=page;App.refreshPending=false;this.closeSidebar();this.updateNav();
    let rendered=false,timer=null;
    const loadingScreen=()=>{main.innerHTML=`<div class="page-header"><h1 class="page-title">${this.pageNames[page]}</h1></div><div class="ux-data-loading" role="status"><div class="spinner-border spinner-border-sm" aria-hidden="true"></div><span>Cargando información…</span></div>`;document.getElementById('fab-cart')?.classList.add('hidden');};
    if(!same)loadingScreen();
    try{
      // Estado en vivo confirmado; la primera visita y la reconexión verifican el servidor.
      let status={known:true,info:null};
      if(typeof BackupManager!=='undefined'&&BackupManager.navigationMaintenance)status=await BackupManager.navigationMaintenance();
      else if(typeof BackupManager!=='undefined'&&BackupManager.maintenanceInfo){try{status={known:true,info:await BackupManager.maintenanceInfo()};}catch(_){status={known:false,info:null};}}
      if(!isCurrent())return;
      this.maintenanceKnown=status.known;this.maintenanceInfo=status.info;
      if((!status.known||status.info?.active)&&!(Auth.isAdmin()&&page==='configuracion')){this.renderMaintenance();return;}
      // Vistas operativas y apartados ya visitados aparecen inmediatamente; la
      // consulta pendiente solo actualiza los datos y no vuelve a bloquear el menú.
      if(this.corePages.has(page)||this.visited.has(page)){
        this._render(page,{preserve:!!same});rendered=true;
        timer=setTimeout(()=>{if(isCurrent())this.setDataStatus('Actualizando información…');},160);
      }
      const result=Store.preparePage?await Store.preparePage(page):{ok:true,cached:true};
      if(!isCurrent())return;
      clearTimeout(timer);
      // No mostrar cifras vacías como si fueran confirmadas cuando falló la primera carga.
      if(result?.ok===false&&!rendered){
        main.innerHTML=`<div class="page-header"><h1 class="page-title">${this.pageNames[page]}</h1></div>`;
        this.setDataStatus('No se pudieron cargar todos los datos. Reintenta cuando tengas conexión.',true);
      }else{
        if(!rendered||(!result?.cached&&!App.isInteracting()))this._render(page,{preserve:rendered||!!same});
        else if(!result?.cached)App.refreshPending=true;
        if(result?.ok===false)this.setDataStatus('Información no actualizada. Revisa la conexión o reintenta.',true);
        else{this.visited.add(page);this.setDataStatus('');}
      }
    }catch(e){
      if(isCurrent()){console.warn('Carga de apartado:',e);if(!rendered)main.innerHTML=`<div class="page-header"><h1 class="page-title">${this.pageNames[page]}</h1></div>`;this.setDataStatus('No se pudo abrir el apartado. Reintenta.',true);}
    }finally{
      clearTimeout(timer);
      if(isCurrent()){this.loading=false;if(this.visited.has(page))this.warmEmployeePages();if(App.refreshPending&&!App.isInteracting())App.flushPendingRefresh();}
    }
  },

  makeTablesMobileFriendly(root = document) {
    root.querySelectorAll('.table-wrap table, .table-responsive table, table.table').forEach(table => {
      table.classList.add('responsive-data-table');
      const headers = Array.from(table.querySelectorAll('thead th')).map((th, i) => {
        const txt = (th.textContent || '').trim();
        return txt || (i === 0 ? 'Imagen' : 'Detalle');
      });
      table.querySelectorAll('tbody tr').forEach(row => {
        const cells = Array.from(row.children).filter(el => el.tagName === 'TD');
        // Empty-state rows keep their normal centered message.
        if (cells.length === 1 && Number(cells[0].getAttribute('colspan') || 1) > 1) {
          row.classList.add('mobile-empty-row');
          return;
        }
        cells.forEach((td, i) => td.setAttribute('data-label', headers[i] || `Dato ${i + 1}`));
      });
    });
  },

  updateNav() {
    document.querySelectorAll('.nav-item').forEach(el => {
      el.classList.toggle('active', el.dataset.page === this.current);
    });
  }
};

const App = {
  refreshPending: false,
  dayWatchTimer: null,
  journeyReminderShown: false,

  // Utilidad pública usada por las vistas cuando una tabla se vuelve a renderizar.
  // En v33 quedó definida solo en Router; eso provocaba el error
  // `App.makeTablesMobileFriendly is not a function` y detenía los filtros antes
  // de actualizar sus totales. Mantenerla aquí evita ese fallo en todas las páginas.
  makeTablesMobileFriendly(root = document) {
    return Router.makeTablesMobileFriendly(root);
  },

  isInteracting() {
    if(typeof OperationUI!=='undefined'&&OperationUI.active)return true;
    const overlay = document.getElementById('modal-overlay');
    if (overlay && !overlay.classList.contains('hidden')) return true;
    const el = document.activeElement;
    if (!el) return false;
    return ['INPUT','TEXTAREA','SELECT'].includes(el.tagName) || el.isContentEditable;
  },

  refreshTimer:null,
  requestRefresh(collection=null) {
    if(!Auth.isLoggedIn()||!Router.current||Router.current==='mantenimiento')return;
    // No repintar una pantalla por cambios en una colección que no usa.
    const relevant={
      ventas:['products','categories','cashSessions','jornadas','discount-policy'],
      productosDisponibles:['products','categories','discount-policy'],
      historial:['sales','jornadas','cashSessions','products','users'],
      caja:['sales','cashSessions','jornadas','cashMovements','expenses'],
      jornadas:['sales','cashSessions','jornadas','cashMovements','expenses','users'],
      productos:['products','categories','discount-policy'],categorias:['categories'],
      empleados:['users'],gastos:['expenses','jornadas','cashSessions','users'],
      movimientos:['movements','products','users','jornadas','cashSessions']
    }[Router.current];
    if(collection&&relevant&&!relevant.includes(collection))return;
    // El listener de productos actualiza este catálogo y carrito directamente.
    if(collection==='products'&&!Router.loading&&['ventas','productosDisponibles'].includes(Router.current))return;
    this.refreshPending=true;
    if(this.isInteracting()||Router.loading)return;
    if(this.refreshTimer)return;
    this.refreshTimer=setTimeout(()=>{this.refreshTimer=null;this.flushPendingRefresh();},100);
  },

  flushPendingRefresh() {
    if(!this.refreshPending||this.isInteracting()||Router.loading)return;
    this.refreshPending=false;
    if(Auth.isLoggedIn()&&Router.current&&Router.current!=='mantenimiento')Router.go(Router.current,{preserveScroll:true});
  },

  maybeShowJourneyReminder() {
    if(this.journeyReminderShown||!Auth.isLoggedIn())return;
    const u=Auth.currentUser(),j=Store.getOpenJourney?.(u?.id);
    if(!j)return;
    const mins=Store.journeyDurationMinutes?.(j)||0;
    const crossed=(j.fechaApertura||j.fecha)!==Store.today();
    if(!crossed&&mins<14*60)return;
    this.journeyReminderShown=true;
    const label=j.numero||Store.journeyNumber?.(j.id)||'Jornada';
    Modal.open(`
      <div class="modal-header"><h2>🌙 Jornada todavía abierta</h2><button class="btn-icon" onclick="Modal.close()">✕</button></div>
      <div class="modal-body">
        <p style="line-height:1.55">La <strong>${Utils.escapeHtml(label)}</strong> sigue abierta desde <strong>${Utils.formatDate(j.fechaApertura||j.fecha)} ${Utils.formatTime(j.horaApertura||j.hora)}</strong>.</p>
        <p class="ux-help">Si el bar continúa atendiendo, no necesitas hacer nada. La jornada no se cerrará automáticamente. Si la atención ya terminó, revisa el efectivo y finalízala.</p>
      </div>
      <div class="modal-footer"><button class="btn btn-secondary" onclick="Modal.close()">Continuar jornada</button><button class="btn btn-primary" onclick="Modal.close();Router.go('caja')">Revisar / finalizar</button></div>
    `);
  },

  startDayWatch() {
    if (this.dayWatchTimer) clearInterval(this.dayWatchTimer);
    this.dayWatchTimer = setInterval(async () => {
      if (!Auth.isLoggedIn() || !Store.refreshDailyContext) return;
      try {
        const r = await Store.refreshDailyContext();
        if (r?.changed) {
          const u=Auth.currentUser();
          const open=Store.state.cashSessions.some(c=>c.usuarioId===u?.id&&c.estado==='Abierta');
          Toast.show(open?'🌙 Cambió el día. Tu jornada sigue abierta y puedes continuar vendiendo normalmente.':'📅 Nuevo día detectado. Los indicadores del día ya se actualizaron.');
          this.requestRefresh();
        }
      } catch (e) { console.warn('Cambio de día:', e); }
    }, 60000);
  },

  stopDayWatch() {
    if (this.dayWatchTimer) clearInterval(this.dayWatchTimer);
    this.dayWatchTimer = null;
  },

  async init() {
    this.bindLogin();
    this.bindGlobal();
    // Los controles se conectan aun cuando Firebase rechace el perfil restaurado.
    const form=document.getElementById('login-form');
    await OperationUI.run('restore-session',()=>Store.load(),{container:form,message:'Comprobando tu sesión…',success:'Listo para ingresar.',requiresNetwork:false});

    if (Auth.isLoggedIn()) {
      this.showApp();
      this.startDayWatch();
      await Router.go(Auth.isAdmin() ? 'dashboard' : 'inicio');
      this.maybeShowJourneyReminder();
    } else {
      this.showLogin();
    }
  },

  showLogin() {
    Router.resetNavigation();this.refreshPending=false;clearTimeout(this.refreshTimer);this.refreshTimer=null;
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('app').classList.add('hidden');
  },

  showApp() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
    this.buildNav();
    this.updateUserInfo();
  },

  bindLogin() {
    document.getElementById('login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('login-email').value.trim();
      const pass = document.getElementById('login-password').value;
      const err = document.getElementById('login-error');
      err.classList.add('hidden');
      const res = await OperationUI.run('login',()=>Store.login(email,pass),{container:document.getElementById('login-form'),message:'Verificando tus credenciales…',success:'Identidad verificada.'});
      if(res.skipped)return;
      if (!res.ok) {
        // OperationUI muestra el resultado junto al botón, sin duplicar el aviso.
        return;
      }
      err.classList.add('hidden');
      document.getElementById('login-password').value='';
      this.showApp();
      this.startDayWatch();
      this.journeyReminderShown=false;
      await Router.go(Auth.isAdmin() ? 'dashboard' : 'inicio');
      this.maybeShowJourneyReminder();
      Toast.show(`Bienvenido, ${res.user.nombres || res.user.nombre || 'Usuario'}`);
    });

    document.getElementById('toggle-password').addEventListener('click', () => {
      const input = document.getElementById('login-password');
      input.type = input.type === 'password' ? 'text' : 'password';
    });
  },

  bindGlobal() {
    document.addEventListener('focusout', () => setTimeout(() => this.flushPendingRefresh(), 0));
    window.addEventListener('offline',()=>{if(Auth.isLoggedIn()){if(typeof BackupManager!=='undefined')BackupManager.invalidateNavigationMaintenance?.();if(Router.current)Router.onMaintenanceState({known:false,info:null});}});
    window.addEventListener('online',()=>{if(Auth.isLoggedIn()&&Router.current==='mantenimiento')Router.retryNavigation();});

    document.getElementById('btn-logout')?.addEventListener('click', async () => {
      if(OperationUI.active||Modal.busy)return Toast.show('Espera que termine la operación actual.','error');
      this.stopDayWatch();
      const result=await OperationUI.run('logout',async()=>{await Store.logout();return{ok:true};},{container:document.getElementById('btn-logout')?.parentElement,message:'Cerrando sesión…',requiresNetwork:false});
      if(!result.ok){if(Auth.isLoggedIn())this.startDayWatch();return Toast.show(result.error,'error');}
      this.journeyReminderShown=false;
      this.showLogin();
      Toast.show('Sesión cerrada');
    });

    document.getElementById('btn-menu-toggle')?.addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('open');
      let backdrop = document.getElementById('sidebar-backdrop');
      if (!backdrop) {
        backdrop = document.createElement('div');
        backdrop.id = 'sidebar-backdrop';
        backdrop.className = 'sidebar-backdrop';
        backdrop.onclick = () => {
          document.getElementById('sidebar').classList.remove('open');
          backdrop.classList.remove('show');
        };
        document.body.appendChild(backdrop);
      }
      backdrop.classList.toggle('show');
    });

    document.getElementById('fab-cart')?.addEventListener('click', () => {
      Router.go('ventas');
      // scroll to cart on mobile
      setTimeout(() => {
        document.getElementById('cart-panel')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    });
  },

  openMobileMenu() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    sidebar.classList.add('open');
    let backdrop = document.getElementById('sidebar-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'sidebar-backdrop';
      backdrop.className = 'sidebar-backdrop';
      backdrop.addEventListener('click', () => {
        sidebar.classList.remove('open');
        backdrop.classList.remove('show');
      });
      document.body.appendChild(backdrop);
    }
    backdrop.classList.add('show');
  },

  buildNav() {
    const isAdmin = Auth.isAdmin();
    const menu = isAdmin ? [
      { page: 'dashboard', icon: '📊', label: 'Dashboard' },
      { page: 'ventas', icon: '🛒', label: 'Nueva venta' },
      { page: 'caja', icon: '🌙', label: 'Jornada y Caja' },
      { page: 'jornadas', icon: '📚', label: 'Jornadas' },
      { page: 'productos', icon: '📦', label: 'Inventario' },
      { page: 'categorias', icon: '📂', label: 'Categorías' },
      { page: 'movimientos', icon: '🔄', label: 'Movimientos' },
      { page: 'gastos', icon: '💸', label: 'Gastos' },
      { page: 'historial', icon: '🧾', label: 'Ventas' },
      { page: 'empleados', icon: '👥', label: 'Empleados' },
      { page: 'reportes', icon: '📈', label: 'Reportes' },
      { page: 'configuracion', icon: '⚙️', label: 'Configuración' }
    ] : [
      { page: 'inicio', icon: '🏠', label: 'Inicio' },
      { page: 'ventas', icon: '🛒', label: 'Nueva venta' },
      { page: 'historial', icon: '🧾', label: 'Mis ventas' },
      { page: 'productosDisponibles', icon: '📦', label: 'Inventario disponible' },
      { page: 'caja', icon: '🌙', label: 'Mi jornada y caja' },
      { page: 'jornadas', icon: '📚', label: 'Mis jornadas' }
    ];

    const navHtml = menu.map(m => {
      const enabled = !isAdmin || SetupGuide.isPageEnabled(m.page);
      return `
      <button class="nav-item ${enabled ? '' : 'nav-locked'}" data-page="${m.page}" onclick="${enabled ? `Router.go('${m.page}')` : `SetupGuide.explain('${m.page}')`}">
        <span class="nav-icon">${m.icon}</span>
        <span>${m.label}</span>${enabled ? '' : '<span class="nav-lock" aria-label="Bloqueado">🔒</span>'}
      </button>`;
    }).join('');

    document.getElementById('nav-menu').innerHTML = navHtml;

    // Navegación inferior móvil: accesos rápidos + botón para abrir el menú completo.
    const bottomItems = isAdmin
      ? [
          { page: 'dashboard', icon: '📊', label: 'Inicio' },
          { page: 'ventas', icon: '🛒', label: 'Vender' },
          { page: 'caja', icon: '🌙', label: 'Jornada' },
          { page: 'productos', icon: '📦', label: 'Inventario' }
        ]
      : [
          { page: 'inicio', icon: '🏠', label: 'Inicio' },
          { page: 'ventas', icon: '🛒', label: 'Vender' },
          { page: 'historial', icon: '🧾', label: 'Ventas' },
          { page: 'caja', icon: '🌙', label: 'Jornada' }
        ];

    const openMobileMenu = `
      <button class="nav-item mobile-more" type="button" onclick="App.openMobileMenu()">
        <span class="nav-icon">☰</span><span>Más</span>
      </button>`;
    document.getElementById('bottom-nav').innerHTML = bottomItems.map(m => {
      const enabled = !isAdmin || SetupGuide.isPageEnabled(m.page);
      return `
      <button class="nav-item ${enabled ? '' : 'nav-locked'}" data-page="${m.page}" onclick="${enabled ? `Router.go('${m.page}')` : `SetupGuide.explain('${m.page}')`}">
        <span class="nav-icon">${m.icon}</span>
        <span>${m.label}</span>${enabled ? '' : '<span class="nav-lock" aria-label="Bloqueado">🔒</span>'}
      </button>`;
    }).join('') + openMobileMenu;
  },

  updateUserInfo() {
    const u = Auth.currentUser();
    if (!u) return;
    // Compatible con perfiles antiguos (nombre/apellido) y nuevos (nombres/apellidos).
    const nombres = String(u.nombres || u.nombre || u.email || 'Usuario').trim();
    const apellidos = String(u.apellidos || u.apellido || '').trim();
    const nombreCompleto = `${nombres} ${apellidos}`.trim();
    const info = document.getElementById('user-info');
    if (info) {
      info.innerHTML = `
        <div class="name">${Utils.escapeHtml(nombreCompleto)}</div>
        <div class="role">${u.role === 'admin' ? 'Administrador' : 'Empleado'}</div>
      `;
    }
    const mobile = document.getElementById('mobile-user');
    if (mobile) {
      mobile.textContent = (nombres.charAt(0) || 'U').toUpperCase();
      mobile.title = nombreCompleto;
    }
  },

  updateCartBadge() {
    const badge = document.getElementById('cart-badge');
    if (!badge) return;
    const count = Store.state.cart.reduce((s, c) => s + c.cantidad, 0);
    badge.textContent = count;
    badge.style.display = count > 0 ? 'flex' : 'none';
  }
};

// Errores no controlados: mostrarlos de forma legible en vez de dejar la app silenciosa.
window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  const msg = e.reason?.message || 'Ocurrió un error inesperado';
  try { Toast.show(msg, 'error'); } catch (_) {}
});
window.addEventListener('error', (e) => {
  console.error(e.error || e.message);
});

// Boot
document.addEventListener('DOMContentLoaded', () => App.init());

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      reg.update().catch(() => {});
    } catch (e) { console.warn(e); }
  });
}
