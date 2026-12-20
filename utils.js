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
    const overlay = document.getElementById('modal-overlay');
    const modal = document.getElementById('modal');
    modal.innerHTML = html;
    overlay.classList.remove('hidden');
    // Los modales de confirmación pueden usar fondo estático.
    overlay.onclick = (e) => {
      if (e.target === overlay && !options.staticBackdrop) this.close();
    };
  },
  close() {
    if(this.busy)return;
    document.getElementById('modal-overlay').classList.add('hidden');
    document.getElementById('modal').innerHTML = '';
    // Si Firestore recibió cambios mientras el usuario estaba dentro de un modal,
    // refrescar recién al cerrarlo para no destruir formularios o confirmaciones.
    setTimeout(() => {
      try { App?.flushPendingRefresh?.(); } catch (_) {}
    }, 0);
  }
};

// Impide abandonar accidentalmente una operación activa (el navegador decide el mensaje).
window.addEventListener('beforeunload',event=>{if(Modal.busy){event.preventDefault();event.returnValue='';}});

const ActionGuard = {
  locks: new Set(),
  async run(key, fn) {
    if (this.locks.has(key)) return { skipped:true };
    this.locks.add(key);
    try { return await fn(); } finally { this.locks.delete(key); }
  }
};

function confirmAction(message, onConfirm, options = {}) {
  const confirmText = options.confirmText || 'Confirmar';
  const danger = options.danger !== false;
  const key = options.key || ('confirm:' + message);
  Modal.open(`
    <div class="modal-header">
      <h2>${Utils.escapeHtml(options.title || 'Confirmar acción')}</h2>
      <button class="btn-icon" onclick="Modal.close()">✕</button>
    </div>
    <div class="modal-body">
      <p style="color:var(--text-secondary);line-height:1.5">${Utils.escapeHtml(message)}</p>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" id="confirm-no" onclick="Modal.close()">Cancelar</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-yes">${Utils.escapeHtml(confirmText)}</button>
    </div>
  `, { staticBackdrop: true });
  const yes = document.getElementById('confirm-yes');
  yes.onclick = async () => {
    if (yes.disabled || ActionGuard.locks.has(key)) return;
    const no = document.getElementById('confirm-no');
    yes.disabled = true; if(no) no.disabled = true;
    const old = yes.textContent; yes.textContent = 'Procesando…';
    try {
      await ActionGuard.run(key, async () => await onConfirm());
      // Si el callback no cerró/reemplazó este modal, siempre devolver los controles
      // a un estado utilizable. Esto evita que un error controlado deje “Procesando…”
      // y los botones bloqueados por devolver undefined accidentalmente.
      if (document.getElementById('confirm-yes') === yes) {
        yes.disabled = false;
        if (no) no.disabled = false;
        yes.textContent = old;
      }
    } catch (e) {
      console.error(e); Toast.show(e?.message || 'No se pudo completar la acción', 'error');
      if (document.getElementById('confirm-yes') === yes) {
        yes.disabled = false;
        if (no) no.disabled = false;
        yes.textContent = old;
      }
    }
  };
}
