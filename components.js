/* Reusable UI fragments */
const Components = {
  empty(icon, text, actionHtml = '') {
    return `
      <div class="empty-state">
        <div class="es-icon">${icon}</div>
        <p>${text}</p>
        ${actionHtml}
      </div>
    `;
  },

  stockStatusBadge(p) {
    return Utils.stockBadge(Store.stockStatus(p));
  },

  promotionLabel(promo) {
    return `${promo.type==='amount'?Utils.formatMoney(promo.amount)+'/und.':promo.percent+'%'} desde ${promo.minQty} ${promo.minQty===1?'und.':'unds.'}`;
  },
  promotionBadge(p) {
    const promo=Store.productPromotion(p),admin=Store.state.currentUser?.role==='admin',policy=Store.state.discountPolicy||{};
    if(!promo.configured)return '<span class="product-promo-badge is-off"><span aria-hidden="true">○</span> Sin descuento</span>';
    if(!promo.enabled)return `<span class="product-promo-badge is-off"><span aria-hidden="true">○</span> Desactivado${admin?' · '+this.promotionLabel(promo):''}</span>`;
    if(!Store.canApplyDiscount())return `<span class="product-promo-badge is-off"><span aria-hidden="true">○</span> ${policy.known?'Descuento desactivado':'Descuento no confirmado'}</span>`;
    return `<span class="product-promo-badge is-on"><span aria-hidden="true">●</span> ${this.promotionLabel(promo)}<span class="sr-only"> · Descuento activo</span></span>`;
  },
  promotionControl(p) {
    const promo=Store.productPromotion(p);
    if(Store.state.currentUser?.role!=='admin')return this.promotionBadge(p);
    const policy=Store.state.discountPolicy||{},globalNote=promo.enabled&&(!policy.known||!policy.enabled)?`<small class="promo-note">${policy.known?'Empleados: permiso global apagado':'Empleados: permiso por verificar'}</small>`:'';
    const blocked=!promo.configured||(typeof Router!=='undefined'&&(Router.maintenanceKnown===false||Router.maintenanceInfo?.active));
    return `<div class="promo-control">
      <div class="promo-control-row"><button type="button" class="discount-policy-switch product-promo-switch ${promo.enabled?'is-on':''}" role="switch" aria-label="Promoción de ${Utils.escapeHtml(p.nombre)}" aria-checked="${promo.enabled}" data-product-id="${Utils.escapeHtml(p.id)}" ${blocked?'disabled':''} onclick="Pages.toggleProductPromotion(this.dataset.productId)"><span class="discount-switch-knob"></span></button><span class="promo-control-label">${promo.enabled?'Activo':'Inactivo'}</span></div>
      ${promo.configured?`<small class="promo-note">${this.promotionLabel(promo)}</small>`:'<small class="promo-note">Configura en Editar</small>'}
      ${globalNote}
    </div>`;
  },
  productRow(p, actionsHtml) {
    const cat = Store.getCategory(p.categoriaId);
    return `
      <tr>
        <td data-label="Imagen"><span class="product-img-placeholder">${Utils.escapeHtml(p.imagen || '📦')}</span></td>
        <td data-label="Producto"><strong>${Utils.escapeHtml(p.nombre)}</strong></td>
        <td data-label="Categoría">${Utils.escapeHtml(cat?.nombre || '—')}</td>
        <td data-label="Precio" style="color:var(--amber)">${Utils.formatMoney(p.precioVenta)}</td>
        <td data-label="Promoción">${this.promotionControl(p)}</td>
        <td data-label="Stock">${p.stock}</td>
        <td data-label="Estado stock">${this.stockStatusBadge(p)}</td>
        <td data-label="Estado">${p.estado === 'Activo' ? '<span class="badge badge-success">Activo</span>' : '<span class="badge badge-neutral">Inactivo</span>'}</td>
        <td class="table-actions" data-label="Acciones">${actionsHtml}</td>
      </tr>
    `;
  },

  mobileProductCard(p, actionsHtml) {
    const cat = Store.getCategory(p.categoriaId);
    return `
      <div class="card" style="margin-bottom:0.75rem">
        <div style="display:flex;gap:0.75rem;align-items:flex-start">
          <span style="font-size:1.8rem">${Utils.escapeHtml(p.imagen || '📦')}</span>
          <div style="flex:1;min-width:0">
            <strong>${Utils.escapeHtml(p.nombre)}</strong>
            <div style="font-size:0.8rem;color:var(--text-muted)">${Utils.escapeHtml(cat?.nombre || '')}</div>
            <div style="margin-top:0.35rem;display:flex;flex-wrap:wrap;gap:0.4rem;align-items:center">
              <span style="color:var(--amber);font-weight:600">${Utils.formatMoney(p.precioVenta)}</span>
              <span>Stock: ${p.stock}</span>
              ${this.stockStatusBadge(p)}
            </div>
            ${this.promotionControl(p)}
            <div style="margin-top:0.6rem">${actionsHtml}</div>
          </div>
        </div>
      </div>
    `;
  }
};
