/* Utilities */
const Utils = {
  formatMoney(n) {
    return 'S/ ' + Number(n).toFixed(2);
  },
  formatDate(iso) {
    const value = String(iso || '').trim();
    if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return '—';
    const [y, m, d] = value.split('-');
    return `${d}/${m}/${y}`;
  },
  formatTime(hora) {
    const value = String(hora || '').trim();
    const match = value.match(/^([0-9]{2}):([0-9]{2})(?::[0-9]{2})?$/);
    return match ? `${match[1]}:${match[2]}` : '—';
  },
  formatDateTime(fecha, hora) {
    return `${this.formatDate(fecha)} ${this.formatTime(hora)}`.trim();
  },
  todayISO() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  },
  stockBadge(status) {
    if (status === 'agotado') return '<span class="badge badge-danger">🔴 Agotado</span>';
    if (status === 'bajo') return '<span class="badge badge-warning">🟡 Bajo</span>';
    return '<span class="badge badge-success">🟢 Normal</span>';
  },
  escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },
  debounce(fn, ms = 250) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }
};

const Toast = {
  show(msg, type = 'success', duration = 3200) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = 'all 0.25s';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }
};

const Modal = {
  busy: false,
  open(html, options = {}) {
    if(this.busy||(typeof OperationUI!=='undefined'&&OperationUI.active&&!OperationUI.active.inModal))return false;
    const overlay = document.getElementById('modal-overlay');
    const modal = document.getElementById('modal');
    modal.classList?.toggle?.("modal-product-wide", options.layout === "product");
    modal.innerHTML = html;
    overlay.classList.remove('hidden');
    // Los modales de confirmación pueden usar fondo estático.
    overlay.onclick = (e) => {
      if (e.target === overlay && !options.staticBackdrop) this.close();
    };
  },
  // Solo para callbacks que ya recibieron una confirmación exitosa del servidor.
  complete() { this.busy=false;this.close(); },
  close() {
    if(this.busy)return;
    document.getElementById('modal-overlay').classList.add('hidden');
    document.getElementById('modal').classList?.remove?.('modal-product-wide');
    document.getElementById('modal').innerHTML = '';
    // Si Firestore recibió cambios mientras el usuario estaba dentro de un modal,
    // refrescar recién al cerrarlo para no destruir formularios o confirmaciones.
    setTimeout(() => {
      try { App?.flushPendingRefresh?.(); } catch (_) {}
    }, 0);
  }
};

// Impide abandonar accidentalmente una operación activa (el navegador decide el mensaje).
window.addEventListener('beforeunload',event=>{if(Modal.busy||OperationUI.active){event.preventDefault();event.returnValue='';}});

const ActionGuard = {
  locks: new Set(),
  async run(key, fn) {
    if (this.locks.has(key)) return { skipped:true };
    this.locks.add(key);
    try { return await fn(); } finally { this.locks.delete(key); }
  }
};

// V50: un solo controlador para acciones asíncronas. No se simula un porcentaje
// ni se permite repetir una escritura mientras su respuesta siga pendiente.
const OperationUI={
  active:null,
  paint(panel,message,kind='info',working=false){
    if(!panel)return;
    panel.className='operation-status is-'+kind;
    const icon=document.createElement('span');icon.className=working?'operation-spinner':'operation-symbol';
    icon.setAttribute('aria-hidden','true');if(!working)icon.textContent=kind==='success'?'✓':kind==='error'?'!':'•';
    const label=document.createElement('span');label.textContent=message;panel.replaceChildren(icon,label);
  },
  update(key,message){
    const op=this.active;if(!op||op.key!==key)return;
    op.message=message;this.paint(op.panel,message,'info',true);
  },
  progress(key,done,total,label){
    const op=this.active;if(!op||op.key!==key||!op.panel)return;
    if(!op.progress){
      op.progress=document.createElement('div');op.progress.className='operation-progress';op.progress.setAttribute('data-operation-progress','');
      op.bar=document.createElement('progress');op.bar.setAttribute('aria-label','Avance de operación');
      op.detail=document.createElement('span');op.detail.className='operation-progress-label';
      op.progress.append(op.bar,op.detail);op.panel.after(op.progress);
    }
    op.bar.max=Math.max(1,total);op.bar.value=done;op.detail.textContent=label;
  },
  async run(key,action,options={}){
    if(this.active||Modal.busy)return{ok:false,skipped:true,error:'Hay una operación en curso. Espera su resultado.'};
    const modal=document.getElementById('modal');
    const overlay=document.getElementById('modal-overlay');
    const inModal=!!modal&&!!overlay&&!overlay.classList.contains('hidden');
    const container=options.container||(inModal?modal:null);
    let panel=container?.querySelector('[data-operation-feedback]');
    const oldProgress=container?.querySelector('[data-operation-progress]');oldProgress?.remove();
    if(!panel&&container){
      panel=document.createElement('div');panel.setAttribute('data-operation-feedback','');panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
      const footer=container.querySelector('.modal-footer');
      if(footer)footer.before(panel);else container.append(panel);
    }
    const controls=[...(container?.querySelectorAll('button,input,select,textarea')||[])].map(e=>[e,e.disabled]);
    const priorBusy=container?.getAttribute('aria-busy');
    controls.forEach(([e])=>{e.disabled=true;});
    if(container)container.setAttribute('aria-busy','true');
    if(inModal&&container===modal)Modal.busy=true;
    const op={key,container,panel,message:options.message||'Confirmando operación con Firebase…',inModal:inModal&&container===modal};
    this.active=op;
    this.paint(panel,op.message,'info',true);
    const timer=setTimeout(()=>{
      if(this.active!==op)return;
      this.paint(panel,op.message+' · Seguimos esperando respuesta. No repitas la operación ni cierres la página.','info',true);
    },8000);
    let result;
    try{
      // No añadir una espera artificial a las acciones rápidas.
      if(options.requiresNetwork!==false&&typeof navigator!=='undefined'&&navigator.onLine===false)result={ok:false,error:'Sin conexión a Internet. No se inició la operación. Conéctate y vuelve a intentar.'};
      else result=await ActionGuard.run(key,action);
      if(result===undefined)result={ok:true};
      if(result?.skipped)result={ok:false,skipped:true,error:'La operación ya se está procesando'};
      if(result?.ok===false)this.paint(panel,result.error||'No se pudo completar la operación.','error');
      else this.paint(panel,result?.message||options.success||'Operación completada correctamente.','success');
      return result;
    }catch(e){
      console.error('Operación '+key,e);
      result={ok:false,error:e?.message||'No se pudo completar la operación.'};
      this.paint(panel,result.error,'error');return result;
    }finally{
      clearTimeout(timer);
      controls.forEach(([e,disabled])=>{if(e.isConnected)e.disabled=disabled;});
      if(container){if(priorBusy===null)container.removeAttribute('aria-busy');else container.setAttribute('aria-busy',priorBusy);}
      if(op.inModal)Modal.busy=false;
      this.active=null;
    }
  }
};

window.addEventListener('offline',()=>{const op=OperationUI.active;if(op)OperationUI.paint(op.panel,'Se interrumpió la conexión. Esperando el resultado de la operación; no la repitas.','info',true);});
window.addEventListener('online',()=>{const op=OperationUI.active;if(op)OperationUI.paint(op.panel,'Conexión recuperada. '+op.message,'info',true);});

function confirmAction(message,onConfirm,options={}){
  if(Modal.busy||OperationUI.active)return;
  const confirmText=options.confirmText||'Confirmar',danger=options.danger!==false,key=options.key||('confirm:'+message);
  Modal.open(`
    <div class="modal-header"><h2>${Utils.escapeHtml(options.title||'Confirmar acción')}</h2><button class="btn-icon" onclick="Modal.close()" aria-label="Cerrar">✕</button></div>
    <div class="modal-body"><p style="color:var(--text-secondary);line-height:1.5">${Utils.escapeHtml(message)}</p></div>
    <div class="modal-footer operation-footer">
      <button class="btn btn-secondary" id="confirm-no" onclick="Modal.close()">Cancelar</button>
      <button class="btn ${danger?'btn-danger':'btn-primary'}" id="confirm-yes">${Utils.escapeHtml(confirmText)}</button>
    </div>`,{staticBackdrop:true});
  const yes=document.getElementById('confirm-yes');
  yes.onclick=async()=>{
    if(yes.disabled||OperationUI.active||Modal.busy)return;
    yes.textContent='Procesando…';
    const r=await OperationUI.run(key,onConfirm,{message:options.processingText||'Procesando y esperando confirmación…',success:options.successText,requiresNetwork:options.requiresNetwork});
    // Si el callback abrió un comprobante o cerró el modal, no tocar la nueva pantalla.
    if(document.getElementById('confirm-yes')!==yes)return;
    yes.textContent=confirmText;
    if(r?.ok){
      yes.hidden=true;yes.classList.add('hidden');yes.disabled=true;
      const no=document.getElementById('confirm-no');if(no)no.textContent='Cerrar';
    }else if(r?.retryable===false){
      yes.hidden=true;yes.classList.add('hidden');yes.disabled=true;
      const no=document.getElementById('confirm-no');if(no)no.textContent='Cerrar';
    }
  };
}
