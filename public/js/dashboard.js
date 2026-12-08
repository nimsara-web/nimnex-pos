const token = localStorage.getItem('token');
if (!token) location.href = '/';
const API = '/api';
const H = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
const HA = { 'Authorization': 'Bearer ' + token };

let DATA = {
  stats: null, invoices: [], items: [], customers: [],
  suppliers: [], areas: [], customOrders: [], purchases: [],
  expenses: [], journal: []
};
let itemsCache = [];
let customersCache = [];
let suppliersCache = [];
let areasCache = [];
let billItems = [];
let purchaseItems = [];
let currentPage = 'dash';
let currentJournalCache = [];

function logout() { localStorage.removeItem('token'); location.href = '/'; }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }
function openModal(id) { document.getElementById(id).classList.add('show'); }
function fmt(n) { return 'Rs ' + Number(n || 0).toLocaleString(); }
function esc(s) { return String(s || '').replace(/'/g, "\\'").replace(/"/g, '&quot;'); }
function escapeAttr(s) { return String(s || '').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
function toast(msg, type) {
  const t = document.createElement('div');
  t.className = 'toast ' + (type || 'success');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}
function confirmDelete(msg) { return confirm('⚠️ DELETE?\n\n' + msg + '\n\nUndo කරන්න බෑ!'); }

document.getElementById('whoami').textContent = '👤 ' + (localStorage.getItem('username') || 'admin');

async function loadSidebarLogo() {
  try {
    const s = await fetch(API + '/settings').then(r => r.json());
    const img = document.getElementById('logo');
    const ph = document.getElementById('logoPlaceholder');
    if (s.logo_url && (s.logo_url.startsWith('data:') || s.logo_url.startsWith('http'))) {
      img.src = s.logo_url;
      img.style.display = 'block';
      if (ph) ph.style.display = 'none';
      img.onerror = () => { img.style.display = 'none'; if (ph) ph.style.display = 'flex'; };
    } else {
      img.style.display = 'none';
      if (ph) ph.style.display = 'flex';
    }
  } catch (e) { console.error(e); }
}

async function refreshAll(silent) {
  try {
    const r = await fetch(API + '/refresh-all', { headers: H });
    DATA = await r.json();
    itemsCache = DATA.items || [];
    customersCache = DATA.customers || [];
    suppliersCache = DATA.suppliers || [];
    areasCache = DATA.areas || [];
    currentJournalCache = DATA.journal || [];
    renderCurrentPage();
    if (!silent) toast('✅ Updated');
  } catch (e) {
    console.error('Refresh:', e);
    if (!silent) toast('❌ Failed', 'error');
  }
}

function renderCurrentPage() {
  const map = {
    dash: () => renderDashboard(DATA.stats, DATA.invoices || []),
    invoices: () => renderInvoices(DATA.invoices || []),
    items: () => renderItems(DATA.items || []),
    customers: () => renderCustomers(DATA.customers || []),
    suppliers: () => renderSuppliers(DATA.suppliers || []),
    purchases: () => renderPurchases(DATA.purchases || []),
    customorders: () => renderCustomOrders(DATA.customOrders || []),
    delivery: () => renderDelivery(DATA.invoices || []),
    journal: () => renderJournal(DATA.journal || []),
    expenses: () => renderExpenses(DATA.expenses || []),
    areas: () => renderAreas(DATA.areas || [])
  };
  if (map[currentPage]) map[currentPage]();
}

function showPage(page, el) {
  currentPage = page;
  document.querySelectorAll('[id^="page-"]').forEach(p => p.style.display = 'none');
  const target = document.getElementById('page-' + page);
  if (target) target.style.display = 'block';
  document.querySelectorAll('.nav a').forEach(a => a.classList.remove('active'));
  if (el) el.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');

  if (page === 'newbill') { prepareNewBill(); return; }
  if (page === 'settings') { loadSettings(); return; }
  if (page === 'money') { loadMoney(); return; }
  if (page === 'reports') { setDefaultReportDates(); return; }
  if (page === 'backup') { return; }
  refreshAll(true);
}

// ============ DASHBOARD ============
function renderDashboard(s, inv) {
  if (!s) return;
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><h4>Invoices</h4><div class="val">${s.total_invoices || 0}</div></div>
    <div class="stat-card red"><h4>Sales</h4><div class="val red">${fmt(s.total_sales)}</div></div>
    <div class="stat-card"><h4>Gross Profit</h4><div class="val gold">${fmt(s.gross_profit)}</div></div>
    <div class="stat-card red"><h4>Expenses</h4><div class="val red">${fmt(s.total_expenses)}</div></div>
    <div class="stat-card green"><h4>Net Profit</h4><div class="val green" style="font-size:22px">${fmt(s.net_profit)}</div></div>
    <div class="stat-card"><h4>Balance</h4><div class="val gold">${fmt(s.total_balance)}</div></div>
    <div class="stat-card red"><h4>Low Stock</h4><div class="val red">${s.low_stock || 0}</div></div>
    <div class="stat-card"><h4>Delivery</h4><div class="val gold">${s.pending_delivery || 0}</div></div>
    <div class="stat-card"><h4>Suppliers</h4><div class="val">${s.supplier_count || 0}</div></div>
    <div class="stat-card"><h4>Customers</h4><div class="val">${s.customer_count || 0}</div></div>
  `;
  document.getElementById('recentInv').innerHTML = (inv || []).slice(0, 5).map(i => `
    <tr><td>${i.invoice_no}</td><td>${i.customer_name || '-'}</td>
    <td>${fmt(i.total)}</td><td style="color:var(--gold)">${fmt(i.profit)}</td>
    <td>${fmt(i.balance)}</td>
    <td>${i.needsDelivery === true ? '🚚' : '📍'}</td>
    <td><span class="badge badge-${i.status}">${i.status}</span></td></tr>`).join('');
  loadProfitChart();
}

async function loadProfitChart() {
  try {
    const data = await fetch(API + '/reports/daily-profit', { headers: H }).then(r => r.json());
    const el = document.getElementById('profitChart');
    if (!el) return;
    if (!Array.isArray(data) || !data.length) {
      el.innerHTML = '<div class="empty"><div class="icon">📊</div>No data</div>';
      return;
    }
    const max = Math.max(...data.map(d => d.profit), 1);
    el.innerHTML = `
      <div style="display:flex;align-items:flex-end;gap:4px;height:230px;padding:10px;min-width:${data.length * 30}px">
        ${data.map(d => `
          <div style="flex:1;min-width:24px;display:flex;flex-direction:column;align-items:center">
            <div style="background:linear-gradient(180deg,var(--gold),var(--red));height:${(d.profit / max * 180) || 2}px;width:100%;border-radius:4px 4px 0 0;min-height:2px" title="${d._id}: Rs ${d.profit.toLocaleString()}"></div>
            <div style="font-size:9px;color:#888;margin-top:4px;writing-mode:vertical-rl;height:50px">${d._id.slice(5)}</div>
          </div>`).join('')}
      </div>`;
  } catch (e) { console.error(e); }
}

// ============ ITEMS ============
function renderItems(list) {
  if (!list.length) {
    document.getElementById('itemsTable').innerHTML = '<tr><td colspan="9"><div class="empty"><div class="icon">📦</div>No items</div></td></tr>';
    return;
  }
  document.getElementById('itemsTable').innerHTML = list.map(i => `
    <tr>
      <td>${i.code || '-'}</td>
      <td>${i.name} ${i.isCustomOrder ? '🎨' : ''}</td>
      <td>${i.category || '-'}${i.subCategory ? ' / ' + i.subCategory : ''}</td>
      <td>${i.hasVariants ? i.variants.length + ' var' : '-'}</td>
      <td>${fmt(i.cost)}</td>
      <td>${fmt(i.price)}</td>
      <td style="color:${i.stock <= (i.lowStockThreshold || 5) ? 'var(--red)' : '#fff'}">${i.stock}</td>
      <td>${i.supplierName || '-'}</td>
      <td style="text-align:right;white-space:nowrap">
        <a href="/label.html?item=${i._id}" target="_blank" class="btn btn-sm btn-outline" title="Print Label">🏷️</a>
        <button class="btn btn-sm btn-gold" onclick='editItem(${JSON.stringify(i).replace(/'/g, "\\'")})'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteItem('${i._id}', '${esc(i.name)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

function toggleVariants() {
  document.getElementById('variantSection').style.display =
    document.getElementById('i_hasvar').checked ? 'block' : 'none';
}

function addVariantRow(size = '', color = '', stock = 0, barcode = '') {
  const row = document.createElement('div');
  row.innerHTML = `
    <input placeholder="Size" value="${size}" class="v-size">
    <input placeholder="Colour" value="${color}" class="v-color">
    <input placeholder="Stock" type="number" value="${stock}" class="v-stock">
    <input placeholder="Barcode" value="${barcode}" class="v-barcode">
    <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>
  `;
  document.getElementById('variantRows').appendChild(row);
}

function openItemModal() {
  ['itemId','i_code','i_barcode','i_name','i_cat','i_subcat','i_cost','i_price','i_low'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('i_low').value = 5;
  document.getElementById('i_hasvar').checked = false;
  document.getElementById('i_custom').checked = false;
  document.getElementById('variantRows').innerHTML = '';
  document.getElementById('variantSection').style.display = 'none';
  const sel = document.getElementById('i_supplier');
  sel.innerHTML = '<option value="">-- None --</option>' +
    suppliersCache.map(s => `<option value="${s._id}">${s.name}</option>`).join('');
  openModal('itemModal');
}

function editItem(it) {
  openItemModal();
  document.getElementById('itemId').value = it._id;
  document.getElementById('i_code').value = it.code || '';
  document.getElementById('i_barcode').value = it.barcode || '';
  document.getElementById('i_name').value = it.name;
  document.getElementById('i_cat').value = it.category || '';
  document.getElementById('i_subcat').value = it.subCategory || '';
  document.getElementById('i_cost').value = it.cost || 0;
  document.getElementById('i_price').value = it.price || 0;
  document.getElementById('i_low').value = it.lowStockThreshold || 5;
  document.getElementById('i_hasvar').checked = !!it.hasVariants;
  document.getElementById('i_custom').checked = !!it.isCustomOrder;
  toggleVariants();
  const supId = it.supplier?._id || it.supplier;
  if (supId) document.getElementById('i_supplier').value = supId;
  if (it.hasVariants && it.variants) {
    document.getElementById('variantRows').innerHTML = '';
    it.variants.forEach(v => addVariantRow(v.size, v.color, v.stock, v.barcode));
  }
}

async function saveItem() {
  const id = document.getElementById('itemId').value;
  const hasVar = document.getElementById('i_hasvar').checked;
  const variants = [];
  if (hasVar) {
    document.querySelectorAll('#variantRows > div').forEach(row => {
      const size = row.querySelector('.v-size').value;
      const color = row.querySelector('.v-color').value;
      const stock = parseInt(row.querySelector('.v-stock').value) || 0;
      const barcode = row.querySelector('.v-barcode').value;
      if (size || color) variants.push({ size, color, stock, barcode });
    });
  }
  const supplierId = document.getElementById('i_supplier').value;
  const supplierName = suppliersCache.find(s => s._id === supplierId)?.name || '';
  const data = {
    code: document.getElementById('i_code').value,
    barcode: document.getElementById('i_barcode').value,
    name: document.getElementById('i_name').value,
    category: document.getElementById('i_cat').value,
    subCategory: document.getElementById('i_subcat').value,
    cost: parseFloat(document.getElementById('i_cost').value) || 0,
    price: parseFloat(document.getElementById('i_price').value) || 0,
    lowStockThreshold: parseInt(document.getElementById('i_low').value) || 5,
    hasVariants: hasVar, variants,
    supplier: supplierId || null, supplierName,
    isCustomOrder: document.getElementById('i_custom').checked
  };
  const url = id ? API + '/items/' + id : API + '/items';
  const method = id ? 'PUT' : 'POST';
  const r = await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);
  closeModal('itemModal');
  toast('✅ Saved');
  refreshAll(true);
}

async function deleteItem(id, name) {
  if (!confirmDelete('Item: ' + name)) return;
  const r = await fetch(API + '/items/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

// ============ CUSTOMERS ============
function renderCustomers(list) {
  if (!list.length) {
    document.getElementById('custTable').innerHTML = '<tr><td colspan="6"><div class="empty"><div class="icon">👥</div>No customers</div></td></tr>';
    return;
  }
  document.getElementById('custTable').innerHTML = list.map(c => `
    <tr>
      <td>${c.name}</td>
      <td>${c.phone || '-'}</td>
      <td>${c.address || '-'}</td>
      <td>${c.totalOrders || 0}</td>
      <td>${fmt(c.totalSpent)}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-green" onclick="viewCustomerHistory('${c._id}')" title="History">📖</button>
        <button class="btn btn-sm btn-gold" onclick='editCustomer(${JSON.stringify(c).replace(/'/g, "\\'")})'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteCustomer('${c._id}', '${esc(c.name)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

async function viewCustomerHistory(id) {
  const box = document.getElementById('customerHistoryBox');
  box.style.display = 'block';
  box.innerHTML = '⏳ Loading...';
  try {
    const h = await fetch(API + '/customers/' + id + '/history', { headers: H }).then(r => r.json());
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px">
        <h3 style="margin:0">📖 Customer History</h3>
        <button class="btn btn-sm btn-danger" onclick="document.getElementById('customerHistoryBox').style.display='none'">✕ Close</button>
      </div>
      <div class="stats-grid" style="margin-bottom:15px">
        <div class="stat-card"><h4>Orders</h4><div class="val">${h.stats.totalOrders}</div></div>
        <div class="stat-card green"><h4>Total Spent</h4><div class="val green">${fmt(h.stats.totalSpent)}</div></div>
        <div class="stat-card red"><h4>Total Due</h4><div class="val red">${fmt(h.stats.totalDue)}</div></div>
      </div>
      <h4 style="color:var(--gold);margin:15px 0 10px">Invoices (${h.invoices.length})</h4>
      <div class="table-wrap"><table><thead><tr><th>No</th><th>Date</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th></th></tr></thead><tbody>
        ${h.invoices.map(i => `
          <tr><td>${i.invoice_no}</td><td>${new Date(i.createdAt).toLocaleDateString()}</td>
          <td>${fmt(i.total)}</td><td>${fmt(i.paid)}</td><td style="color:var(--red)">${fmt(i.balance)}</td>
          <td><span class="badge badge-${i.status}">${i.status}</span></td>
          <td><a href="/invoice.html?id=${i._id}" target="_blank" class="btn btn-sm btn-gold">View</a></td></tr>
        `).join('') || '<tr><td colspan="7" style="text-align:center;color:#888">No invoices</td></tr>'}
      </tbody></table></div>
      ${h.customOrders.length ? `
        <h4 style="color:var(--gold);margin:15px 0 10px">Custom Orders (${h.customOrders.length})</h4>
        <div class="table-wrap"><table><thead><tr><th>No</th><th>Product</th><th>Status</th><th>Total</th><th>Balance</th></tr></thead><tbody>
          ${h.customOrders.map(c => `
            <tr><td>${c.order_no}</td><td>${c.product_type} ${c.size || ''}</td>
            <td><span class="badge badge-${c.status === 'delivered' ? 'paid' : 'pending'}">${c.status}</span></td>
            <td>${fmt(c.total)}</td><td>${fmt(c.balance)}</td></tr>
          `).join('')}
        </tbody></table></div>
      ` : ''}
    `;
    box.scrollIntoView({ behavior: 'smooth' });
  } catch (e) { box.innerHTML = '❌ ' + e.message; }
}

function openCustModal() {
  ['custId','c_name','c_phone','c_addr','c_email'].forEach(id => document.getElementById(id).value = '');
  const sel = document.getElementById('c_area');
  sel.innerHTML = '<option value="">--</option>' +
    areasCache.map(a => `<option value="${a.name}">${a.name}</option>`).join('');
  openModal('custModal');
}

function editCustomer(c) {
  openCustModal();
  document.getElementById('custId').value = c._id;
  document.getElementById('c_name').value = c.name;
  document.getElementById('c_phone').value = c.phone || '';
  document.getElementById('c_addr').value = c.address || '';
  document.getElementById('c_email').value = c.email || '';
  if (c.area) document.getElementById('c_area').value = c.area;
}

async function saveCustomer() {
  const id = document.getElementById('custId').value;
  const data = {
    name: document.getElementById('c_name').value,
    phone: document.getElementById('c_phone').value,
    address: document.getElementById('c_addr').value,
    email: document.getElementById('c_email').value,
    area: document.getElementById('c_area').value
  };
  const url = id ? API + '/customers/' + id : API + '/customers';
  const method = id ? 'PUT' : 'POST';
  await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  closeModal('custModal');
  toast('✅ Saved');
  refreshAll(true);
}

async function deleteCustomer(id, name) {
  if (!confirmDelete('Customer: ' + name)) return;
  const r = await fetch(API + '/customers/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

// ============ SUPPLIERS ============
function renderSuppliers(list) {
  if (!list.length) {
    document.getElementById('supTable').innerHTML = '<tr><td colspan="6"><div class="empty"><div class="icon">🏭</div>No suppliers</div></td></tr>';
    return;
  }
  document.getElementById('supTable').innerHTML = list.map(s => `
    <tr><td>${s.name}</td><td>${s.company || '-'}</td><td>${s.phone || '-'}</td>
    <td>${fmt(s.totalPaid)}</td><td style="color:var(--red)">${fmt(s.totalOwed)}</td>
    <td style="text-align:right;white-space:nowrap">
      <button class="btn btn-sm btn-gold" onclick='editSupplier(${JSON.stringify(s).replace(/'/g, "\\'")})'>✏️</button>
      <button class="btn btn-sm btn-danger" onclick="deleteSupplier('${s._id}', '${esc(s.name)}')">🗑️</button>
    </td></tr>`).join('');
}

function openSupModal() {
  ['supId','s_name','s_company','s_phone','s_addr'].forEach(id => document.getElementById(id).value = '');
  openModal('supModal');
}

function editSupplier(s) {
  openSupModal();
  document.getElementById('supId').value = s._id;
  document.getElementById('s_name').value = s.name;
  document.getElementById('s_company').value = s.company || '';
  document.getElementById('s_phone').value = s.phone || '';
  document.getElementById('s_addr').value = s.address || '';
}

async function saveSupplier() {
  const id = document.getElementById('supId').value;
  const data = {
    name: document.getElementById('s_name').value,
    company: document.getElementById('s_company').value,
    phone: document.getElementById('s_phone').value,
    address: document.getElementById('s_addr').value
  };
  const url = id ? API + '/suppliers/' + id : API + '/suppliers';
  const method = id ? 'PUT' : 'POST';
  await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  closeModal('supModal');
  toast('✅ Saved');
  refreshAll(true);
}

async function deleteSupplier(id, name) {
  if (!confirmDelete('Supplier: ' + name)) return;
  const r = await fetch(API + '/suppliers/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

// ============ PURCHASES ============
function renderPurchases(list) {
  if (!list.length) {
    document.getElementById('purTable').innerHTML = '<tr><td colspan="7"><div class="empty"><div class="icon">📥</div>No purchases</div></td></tr>';
    return;
  }
  document.getElementById('purTable').innerHTML = list.map(p => `
    <tr><td>${p.purchase_no}</td><td>${p.supplier_name || '-'}</td>
    <td>${fmt(p.total)}</td><td>${fmt(p.paid)}</td>
    <td style="color:var(--red)">${fmt(p.balance)}</td>
    <td>${new Date(p.createdAt).toLocaleDateString()}</td>
    <td><button class="btn btn-sm btn-danger" onclick="deletePurchase('${p._id}', '${esc(p.purchase_no)}')">🗑️</button></td></tr>`).join('');
}

async function openPurchaseModal() {
  purchaseItems = [];
  document.getElementById('p_supplier').innerHTML =
    '<option value="">-- Select --</option>' +
    suppliersCache.map(s => `<option value="${s._id}">${s.name}</option>`).join('');
  document.getElementById('p_item').innerHTML =
    itemsCache.map(i => `<option value="${i._id}">${i.name}</option>`).join('');
  document.getElementById('p_paid').value = 0;
  document.getElementById('p_ref').value = '';
  renderPurchaseItems();
  openModal('purchaseModal');
}

function addPurchaseItem() {
  const id = document.getElementById('p_item').value;
  const cost = parseFloat(document.getElementById('p_cost').value) || 0;
  const qty = parseInt(document.getElementById('p_qty').value) || 1;
  const item = itemsCache.find(i => i._id === id);
  if (!item || !cost) return alert('Select item + cost');
  purchaseItems.push({ item_id: id, item_name: item.name, qty, cost, total: qty * cost });
  renderPurchaseItems();
  document.getElementById('p_cost').value = '';
  document.getElementById('p_qty').value = 1;
}

function renderPurchaseItems() {
  document.getElementById('purItems').innerHTML = purchaseItems.map((p, i) => `
    <tr><td>${p.item_name}</td><td>${p.qty}</td><td>${p.cost}</td><td>${p.total}</td>
    <td><button class="btn btn-sm btn-danger" onclick="purchaseItems.splice(${i},1);renderPurchaseItems()">✕</button></td></tr>`).join('');
}

async function savePurchase() {
  const supplierId = document.getElementById('p_supplier').value;
  if (!supplierId) return alert('Select supplier');
  if (!purchaseItems.length) return alert('Add items');
  const sup = suppliersCache.find(s => s._id === supplierId);
  const data = {
    supplier_id: supplierId, supplier_name: sup.name,
    items: purchaseItems,
    paid: parseFloat(document.getElementById('p_paid').value) || 0,
    payment_method: document.getElementById('p_pmethod').value,
    invoice_ref: document.getElementById('p_ref').value
  };
  const r = await fetch(API + '/purchases', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);
  toast('✅ Saved');
  closeModal('purchaseModal');
  refreshAll(true);
}

async function deletePurchase(id, no) {
  if (!confirmDelete('Purchase: ' + no)) return;
  const r = await fetch(API + '/purchases/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

// ============ CUSTOM ORDERS ============
function renderCustomOrders(list) {
  if (!list.length) {
    document.getElementById('customOrdersTable').innerHTML = '<tr><td colspan="8"><div class="empty"><div class="icon">🎨</div>No custom orders</div></td></tr>';
    return;
  }
  const statusColors = {
    pending: 'pending', design: 'delivered', approved: 'paid',
    printing: 'delivered', ready: 'paid', delivered: 'paid'
  };
  document.getElementById('customOrdersTable').innerHTML = list.map(c => `
    <tr>
      <td>${c.order_no}</td>
      <td>${c.customer_name || '-'}</td>
      <td>${c.product_type} ${c.size ? '('+c.size+')' : ''}</td>
      <td>${c.qty}</td>
      <td>${fmt(c.total)}</td>
      <td><span class="badge badge-${statusColors[c.status] || 'pending'}">${c.status}</span></td>
      <td>${c.deadline ? new Date(c.deadline).toLocaleDateString() : '-'}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-green" onclick="viewCustomOrder('${c._id}')">👁️</button>
        <button class="btn btn-sm btn-gold" onclick="editCustomOrder('${c._id}')">✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteCustomOrder('${c._id}', '${esc(c.order_no)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

function openCustomOrderModal() {
  window.__editingCustomOrderId = null;
  ['co_id','co_phone','co_addr','co_size','co_color','co_chest','co_length','co_shoulder','co_notes','co_unit','co_advance'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('co_qty').value = 1;
  document.getElementById('co_advance').value = 0;
  document.getElementById('co_status').value = 'pending';
  document.getElementById('co_deadline').value = '';
  document.getElementById('co_design').value = '';
  document.getElementById('co_customer').innerHTML = '<option value="">-- Select --</option>' +
    customersCache.map(c => `<option value="${c._id}">${c.name} (${c.phone || '-'})</option>`).join('');
  document.querySelector('#customOrderModal h3').textContent = '🎨 Custom Order';
  openModal('customOrderModal');
}

function onCustomCustomerSelect() {
  const id = document.getElementById('co_customer').value;
  const c = customersCache.find(x => x._id === id);
  if (!c) return;
  document.getElementById('co_phone').value = c.phone || '';
  document.getElementById('co_addr').value = c.address || '';
}

async function editCustomOrder(id) {
  const c = DATA.customOrders.find(x => x._id === id);
  if (!c) return;
  openCustomOrderModal();
  window.__editingCustomOrderId = id;
  document.querySelector('#customOrderModal h3').textContent = 'Edit ' + c.order_no;
  document.getElementById('co_customer').value = c.customer_id || '';
  document.getElementById('co_phone').value = c.customer_phone || '';
  document.getElementById('co_addr').value = c.customer_address || '';
  document.getElementById('co_product').value = c.product_type || 'T-Shirt';
  document.getElementById('co_printtype').value = c.print_type || 'DTF';
  document.getElementById('co_size').value = c.size || '';
  document.getElementById('co_color').value = c.color || '';
  document.getElementById('co_qty').value = c.qty || 1;
  document.getElementById('co_chest').value = c.chest || '';
  document.getElementById('co_length').value = c.length || '';
  document.getElementById('co_shoulder').value = c.shoulder || '';
  document.getElementById('co_position').value = c.print_position || 'Front';
  document.getElementById('co_deadline').value = c.deadline ? new Date(c.deadline).toISOString().split('T')[0] : '';
  document.getElementById('co_notes').value = c.design_notes || '';
  document.getElementById('co_unit').value = c.unit_price || 0;
  document.getElementById('co_advance').value = c.advance || 0;
  document.getElementById('co_status').value = c.status || 'pending';
}

async function saveCustomOrder() {
  const customerId = document.getElementById('co_customer').value;
  if (!customerId) return alert('Select customer');
  const c = customersCache.find(x => x._id === customerId);

  const data = {
    customer_id: customerId,
    customer_name: c?.name || '',
    customer_phone: document.getElementById('co_phone').value,
    customer_address: document.getElementById('co_addr').value,
    product_type: document.getElementById('co_product').value,
    print_type: document.getElementById('co_printtype').value,
    size: document.getElementById('co_size').value,
    color: document.getElementById('co_color').value,
    qty: parseInt(document.getElementById('co_qty').value) || 1,
    chest: document.getElementById('co_chest').value,
    length: document.getElementById('co_length').value,
    shoulder: document.getElementById('co_shoulder').value,
    print_position: document.getElementById('co_position').value,
    deadline: document.getElementById('co_deadline').value || null,
    design_notes: document.getElementById('co_notes').value,
    unit_price: parseFloat(document.getElementById('co_unit').value) || 0,
    advance: parseFloat(document.getElementById('co_advance').value) || 0,
    status: document.getElementById('co_status').value
  };

  const editId = window.__editingCustomOrderId;
  const url = editId ? API + '/custom-orders/' + editId : API + '/custom-orders';
  const method = editId ? 'PUT' : 'POST';

  const r = await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);

  const designFile = document.getElementById('co_design').files[0];
  const orderId = editId || res.id;
  if (designFile && orderId) {
    const fd = new FormData();
    fd.append('design', designFile);
    try {
      await fetch(API + '/custom-orders/' + orderId + '/design', { method: 'POST', headers: HA, body: fd });
    } catch (e) { console.warn('Design upload:', e); }
  }

  toast(editId ? '✅ Updated' : '✅ Created');
  window.__editingCustomOrderId = null;
  closeModal('customOrderModal');
  refreshAll(true);
}

async function viewCustomOrder(id) {
  const c = DATA.customOrders.find(x => x._id === id);
  if (!c) return;
  const box = document.getElementById('customOrderViewBox');
  box.style.display = 'block';
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px">
      <h3 style="margin:0">🎨 ${c.order_no}</h3>
      <button class="btn btn-sm btn-danger" onclick="document.getElementById('customOrderViewBox').style.display='none'">✕ Close</button>
    </div>
    <div class="form-row">
      <div><b>Customer:</b> ${c.customer_name || '-'}<br><b>Phone:</b> ${c.customer_phone || '-'}<br><b>Address:</b> ${c.customer_address || '-'}</div>
      <div><b>Product:</b> ${c.product_type}<br><b>Size:</b> ${c.size || '-'}<br><b>Color:</b> ${c.color || '-'}<br><b>Qty:</b> ${c.qty}</div>
    </div>
    <div class="form-row" style="margin-top:15px">
      <div><b>Print:</b> ${c.print_type} (${c.print_position || '-'})<br><b>Chest:</b> ${c.chest || '-'}<br><b>Length:</b> ${c.length || '-'}<br><b>Shoulder:</b> ${c.shoulder || '-'}</div>
      <div><b>Total:</b> ${fmt(c.total)}<br><b>Advance:</b> ${fmt(c.advance)}<br><b>Balance:</b> ${fmt(c.balance)}<br><b>Status:</b> ${c.status}</div>
    </div>
    ${c.deadline ? `<p style="margin-top:15px"><b>Deadline:</b> ${new Date(c.deadline).toLocaleDateString()}</p>` : ''}
    ${c.design_notes ? `<p style="margin-top:10px"><b>Notes:</b> ${c.design_notes}</p>` : ''}
    ${c.design_url ? `<div style="margin-top:15px"><b>Design:</b><br><img src="${c.design_url}" style="max-width:100%;max-height:400px;border-radius:8px;margin-top:8px"></div>` : ''}
  `;
  box.scrollIntoView({ behavior: 'smooth' });
}

async function deleteCustomOrder(id, no) {
  if (!confirmDelete('Custom order: ' + no)) return;
  const r = await fetch(API + '/custom-orders/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

// ============ NEW BILL ============
async function prepareNewBill() {
  await refreshAll(true);

  try {
    const areasRes = await fetch(API + '/areas', { headers: H });
    if (areasRes.ok) {
      areasCache = await areasRes.json();
      DATA.areas = areasCache;
      console.log('✅ Areas loaded:', areasCache.length, 'areas');
    }
  } catch (e) {
    console.warn('Areas fetch failed:', e);
  }

  document.getElementById('customerSelect').innerHTML =
    '<option value="">-- Walk-in Customer --</option>' +
    customersCache.map(c => `<option value="${c._id}">${c.name} (${c.phone || 'no phone'})</option>`).join('');
  document.getElementById('itemSelect').innerHTML =
    itemsCache.map(i => `<option value="${i._id}">${i.name} - ${fmt(i.price)}</option>`).join('');

  const activeAreas = areasCache.filter(a => a.active !== false);
  const areaSelect = document.getElementById('b_delivery_area');
  areaSelect.innerHTML = '<option value="">-- Select Area --</option>' +
    activeAreas.map(a => `<option value="${a.name}" data-fee="${a.deliveryFee || 0}">${a.name} (Rs ${(a.deliveryFee || 0).toLocaleString()})</option>`).join('');
  console.log('🎯 Area dropdown populated:', activeAreas.length, 'active areas');

  if (!window.__editingInvoiceId) {
    billItems = [];
    document.getElementById('billTitle').textContent = 'Create New Invoice';
    document.getElementById('cancelEditBtn').style.display = 'none';
    document.getElementById('deliveryToggle').checked = false;
    document.getElementById('b_delivery_area').value = '';
    document.getElementById('b_delivery_fee').value = 0;
    document.getElementById('b_daddr').value = '';
    document.getElementById('b_recipient_name').value = '';
    document.getElementById('b_recipient_phone').value = '';
    document.getElementById('b_recipient_address').value = '';
    document.getElementById('b_recipient_notes').value = '';
    document.getElementById('b_pickup_location').value = '';
    document.getElementById('b_pickup_notes').value = '';
  } else {
    document.getElementById('billTitle').textContent = 'Edit Invoice';
    document.getElementById('cancelEditBtn').style.display = 'block';
  }
  onDeliveryToggle();
  renderBillItems();
  onItemSelect();
}

function onDeliveryToggle() {
  const checked = document.getElementById('deliveryToggle').checked;
  const deliverySec = document.getElementById('deliverySection');
  const pickupSec = document.getElementById('pickupSection');
  const feeRow = document.getElementById('sDelFeeRow');

  if (checked) {
    deliverySec.style.display = 'block';
    pickupSec.style.display = 'none';
    feeRow.style.display = 'flex';
  } else {
    deliverySec.style.display = 'none';
    pickupSec.style.display = 'block';
    feeRow.style.display = 'none';
    document.getElementById('b_delivery_fee').value = 0;
    document.getElementById('b_delivery_area').value = '';
    document.getElementById('b_daddr').value = '';
    document.getElementById('b_recipient_name').value = '';
    document.getElementById('b_recipient_phone').value = '';
    document.getElementById('b_recipient_address').value = '';
    document.getElementById('b_recipient_notes').value = '';
  }
  updateTotals();
}

function onAreaChange() {
  const select = document.getElementById('b_delivery_area');
  const areaName = select.value;
  const selectedOption = select.options[select.selectedIndex];
  const dataFee = selectedOption?.dataset?.fee;
  const area = areasCache.find(a => a.name === areaName);

  let fee = 0;
  if (area) {
    fee = area.deliveryFee || 0;
  } else if (dataFee !== undefined) {
    fee = parseFloat(dataFee) || 0;
  }

  document.getElementById('b_delivery_fee').value = fee;

  if (areaName && !document.getElementById('b_daddr').value) {
    document.getElementById('b_daddr').value = document.getElementById('b_caddr').value || '';
  }
  if (areaName) {
    if (!document.getElementById('b_recipient_name').value) document.getElementById('b_recipient_name').value = document.getElementById('b_cname').value || '';
    if (!document.getElementById('b_recipient_phone').value) document.getElementById('b_recipient_phone').value = document.getElementById('b_cphone').value || '';
    if (!document.getElementById('b_recipient_address').value) document.getElementById('b_recipient_address').value = document.getElementById('b_daddr').value || '';
  }

  updateTotals();
}

function onCustomerSelect() {
  const id = document.getElementById('customerSelect').value;
  if (!id) return;
  const c = customersCache.find(x => x._id === id);
  if (!c) return;
  document.getElementById('b_cname').value = c.name || '';
  document.getElementById('b_cphone').value = c.phone || '';
  document.getElementById('b_caddr').value = c.address || '';

  if (document.getElementById('deliveryToggle').checked) {
    document.getElementById('b_daddr').value = c.address || '';
    document.getElementById('b_recipient_name').value = c.name || '';
    document.getElementById('b_recipient_phone').value = c.phone || '';
    document.getElementById('b_recipient_address').value = c.address || '';
    if (c.area) {
      document.getElementById('b_delivery_area').value = c.area;
      onAreaChange();
    }
  }
}

function onItemSelect() {
  const id = document.getElementById('itemSelect').value;
  const item = itemsCache.find(i => i._id === id);
  const vsel = document.getElementById('variantSelect');
  if (item && item.hasVariants && item.variants.length) {
    vsel.style.display = 'block';
    vsel.innerHTML = '<option value="">-- Select --</option>' +
      item.variants.map(v => `<option value="${v._id}">${v.size || '-'} / ${v.color || '-'} (${v.stock})</option>`).join('');
  } else {
    vsel.style.display = 'none';
  }
}

function addItem() {
  const id = document.getElementById('itemSelect').value;
  const item = itemsCache.find(i => i._id === id);
  if (!item) return;
  const qty = parseInt(document.getElementById('itemQty').value) || 1;

  let variantId, size = '', color = '';
  if (item.hasVariants) {
    variantId = document.getElementById('variantSelect').value;
    if (!variantId) return alert('Select size/colour');
    const v = item.variants.find(v => v._id === variantId);
    if (v.stock < qty) return alert('Not enough stock');
    size = v.size; color = v.color;
  } else {
    if (item.stock < qty) return alert('Not enough stock');
  }

  const existing = billItems.find(b => b.id === id && b.variantId === variantId);
  if (existing) existing.qty += qty;
  else billItems.push({
    id: item._id, name: item.name, price: item.price,
    cost: item.cost || 0, qty,
    variantId, size, color
  });
  renderBillItems();
}

function removeBillItem(i) { billItems.splice(i, 1); renderBillItems(); }

function renderBillItems() {
  document.getElementById('billItems').innerHTML = billItems.map((b, i) => `
    <tr>
      <td>${b.name}</td><td>${b.size || '-'}</td><td>${b.color || '-'}</td>
      <td>${b.qty}</td><td>${fmt(b.price)}</td>
      <td>${fmt(b.price * b.qty)}</td>
      <td><button class="btn btn-sm btn-danger" onclick="removeBillItem(${i})">✕</button></td>
    </tr>`).join('');
  updateTotals();
}

function updateTotals() {
  const sub = billItems.reduce((s, b) => s + b.price * b.qty, 0);
  const disc = parseFloat(document.getElementById('b_discount').value) || 0;
  const needsDelivery = document.getElementById('deliveryToggle')?.checked || false;
  const delFee = needsDelivery ? (parseFloat(document.getElementById('b_delivery_fee').value) || 0) : 0;
  const paid = parseFloat(document.getElementById('b_paid').value) || 0;
  const total = sub - disc + delFee;

  document.getElementById('sSub').textContent = sub.toFixed(2);
  document.getElementById('sDisc').textContent = disc.toFixed(2);
  document.getElementById('sDelFee').textContent = delFee.toFixed(2);
  document.getElementById('sTotal').textContent = total.toFixed(2);
  document.getElementById('sBal').textContent = (total - paid).toFixed(2);
}

document.addEventListener('input', e => {
  if (['b_discount', 'b_paid', 'b_delivery_fee'].includes(e.target.id)) updateTotals();
});

function onPayTypeChange() {
  const t = document.getElementById('b_ptype').value;
  const paidEl = document.getElementById('b_paid');
  if (t === 'pay_now') {
    const sub = billItems.reduce((s, b) => s + b.price * b.qty, 0);
    const disc = parseFloat(document.getElementById('b_discount').value) || 0;
    const needsDelivery = document.getElementById('deliveryToggle')?.checked || false;
    const delFee = needsDelivery ? (parseFloat(document.getElementById('b_delivery_fee').value) || 0) : 0;
    paidEl.value = (sub - disc + delFee).toFixed(2);
  } else {
    paidEl.value = 0;
  }
  updateTotals();
}

async function saveInvoice(printAfter) {
  if (!billItems.length) return alert('Add items first');
  const ptype = document.getElementById('b_ptype').value;
  const needsDelivery = document.getElementById('deliveryToggle').checked;

  let paid = parseFloat(document.getElementById('b_paid').value) || 0;
  if (ptype === 'pay_now' && printAfter && paid === 0) {
    const sub = billItems.reduce((s, b) => s + b.price * b.qty, 0);
    const disc = parseFloat(document.getElementById('b_discount').value) || 0;
    const delFee = needsDelivery ? (parseFloat(document.getElementById('b_delivery_fee').value) || 0) : 0;
    paid = sub - disc + delFee;
  }

  const data = {
    customer_id: document.getElementById('customerSelect').value || null,
    customer_name: document.getElementById('b_cname').value || 'Walk-in Customer',
    customer_phone: document.getElementById('b_cphone').value,
    customer_address: document.getElementById('b_caddr').value,
    needsDelivery,
    delivery_address: needsDelivery ? document.getElementById('b_daddr').value : '',
    delivery_area: needsDelivery ? document.getElementById('b_delivery_area').value : '',
    delivery_fee: needsDelivery ? (parseFloat(document.getElementById('b_delivery_fee').value) || 0) : 0,
    recipient_name: needsDelivery ? document.getElementById('b_recipient_name').value : '',
    recipient_phone: needsDelivery ? document.getElementById('b_recipient_phone').value : '',
    recipient_address: needsDelivery ? document.getElementById('b_recipient_address').value : '',
    recipient_notes: needsDelivery ? document.getElementById('b_recipient_notes').value : '',
    pickup_location: !needsDelivery ? document.getElementById('b_pickup_location').value : '',
    pickup_notes: !needsDelivery ? document.getElementById('b_pickup_notes').value : '',
    items: billItems,
    discount: parseFloat(document.getElementById('b_discount').value) || 0,
    paid,
    payment_method: document.getElementById('b_pmethod').value,
    payment_type: ptype,
    notes: document.getElementById('b_notes').value
  };

  const editId = window.__editingInvoiceId;
  const url = editId ? API + '/invoices/' + editId : API + '/invoices';
  const method = editId ? 'PUT' : 'POST';
  const r = await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);

  if (editId) {
    toast('✅ Updated');
    window.__editingInvoiceId = null;
    document.getElementById('cancelEditBtn').style.display = 'none';
    document.getElementById('billTitle').textContent = 'Create New Invoice';
  } else {
    const deliveryMsg = res.needsDelivery ? '\n🚚 Delivery + recipient saved' : '\n📍 Pickup — no delivery';
    alert('✅ Invoice ' + res.invoice_no + '\nProfit: ' + fmt(res.profit) + deliveryMsg);
    if (printAfter || confirm('Open A4 invoice?')) {
      window.open('/invoice.html?id=' + res.id, '_blank');
    }
    if (confirm('Print thermal receipt?')) {
      window.open('/receipt.html?id=' + res.id, '_blank');
    }
  }

  prepareNewBill();
  document.getElementById('b_paid').value = 0;
  document.getElementById('b_discount').value = 0;
  document.getElementById('b_notes').value = '';
  document.getElementById('deliveryToggle').checked = false;
  onDeliveryToggle();
}

function cancelEdit() {
  window.__editingInvoiceId = null;
  prepareNewBill();
  toast('Cancelled');
}

async function refreshAreasInBill() {
  try {
    const r = await fetch(API + '/areas', { headers: H });
    if (!r.ok) throw new Error('API failed');
    areasCache = await r.json();
    DATA.areas = areasCache;

    const activeAreas = areasCache.filter(a => a.active !== false);
    const select = document.getElementById('b_delivery_area');
    const current = select.value;
    select.innerHTML = '<option value="">-- Select Area --</option>' +
      activeAreas.map(a => `<option value="${a.name}" data-fee="${a.deliveryFee || 0}">${a.name} (Rs ${(a.deliveryFee || 0).toLocaleString()})</option>`).join('');
    if (current) select.value = current;

    toast('🔄 Areas refreshed — ' + activeAreas.length + ' active');
  } catch (e) {
    toast('❌ ' + e.message, 'error');
  }
}

function openQuickAddArea() {
  document.getElementById('qa_name').value = '';
  document.getElementById('qa_fee').value = 0;
  document.getElementById('qa_active').checked = true;
  openModal('quickAreaModal');
  setTimeout(() => document.getElementById('qa_name').focus(), 300);
}

async function saveQuickArea() {
  const name = document.getElementById('qa_name').value.trim();
  const fee = parseFloat(document.getElementById('qa_fee').value) || 0;
  const active = document.getElementById('qa_active').checked;

  if (!name) return alert('Enter area name');

  try {
    const r = await fetch(API + '/areas', {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ name, deliveryFee: fee, active })
    });
    const d = await r.json();
    if (d.error) return alert('❌ ' + d.error);

    closeModal('quickAreaModal');
    toast('✅ Area added: ' + name);

    await refreshAreasInBill();
    const select = document.getElementById('b_delivery_area');
    select.value = name;
    onAreaChange();
  } catch (e) {
    alert('❌ ' + e.message);
  }
}

// ============ INVOICES ============
function renderInvoices(inv) {
  if (!inv.length) {
    document.getElementById('invTable').innerHTML = '<tr><td colspan="10"><div class="empty"><div class="icon">📄</div>No invoices</div></td></tr>';
    return;
  }
  document.getElementById('invTable').innerHTML = inv.map(i => `
    <tr>
      <td>${i.invoice_no}</td>
      <td>${i.customer_name || '-'}</td>
      <td>${i.payment_type || '-'}</td>
      <td>${i.needsDelivery === true ? '<span class="badge badge-delivered">🚚 Delivery</span>' : '<span class="badge badge-paid">📍 Pickup</span>'}</td>
      <td>${fmt(i.total)}</td>
      <td>${fmt(i.paid)}</td>
      <td>${fmt(i.balance)}</td>
      <td style="color:var(--gold)">${fmt(i.profit)}</td>
      <td><span class="badge badge-${i.status}">${i.status}</span></td>
      <td style="text-align:right;white-space:nowrap">
        <a href="/invoice.html?id=${i._id}" target="_blank" class="btn btn-sm btn-gold">View</a>
        <a href="/receipt.html?id=${i._id}" target="_blank" class="btn btn-sm btn-outline">🖨️</a>
        ${i.balance > 0 ? `<button class="btn btn-sm btn-green" onclick="settlePayment('${i._id}', ${i.balance})">Pay</button>` : ''}
        <button class="btn btn-sm btn-danger" onclick="deleteInvoice('${i._id}', '${esc(i.invoice_no)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

async function deleteInvoice(id, no) {
  if (!confirmDelete('Invoice: ' + no)) return;
  const r = await fetch(API + '/invoices/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

async function settlePayment(id, balance) {
  const amt = prompt('Amount received? (Balance: ' + fmt(balance) + ')', balance);
  if (!amt) return;
  const r = await fetch(API + '/invoices/' + id + '/payment', {
    method: 'PUT', headers: H, body: JSON.stringify({ paid: parseFloat(amt) })
  });
  if ((await r.json()).ok) { toast('✅ Payment recorded'); refreshAll(true); }
}

async function editInvoice(id) {
  try {
    const inv = await fetch(API + '/invoices/' + id, { headers: H }).then(r => r.json());
    if (inv.error) return toast('❌ ' + inv.error, 'error');
    window.__editingInvoiceId = id;
    await prepareNewBill();

    document.getElementById('customerSelect').value = inv.customer_id || '';
    document.getElementById('b_cname').value = inv.customer_name || '';
    document.getElementById('b_cphone').value = inv.customer_phone || '';
    document.getElementById('b_caddr').value = inv.customer_address || '';
    document.getElementById('b_discount').value = inv.discount || 0;
    document.getElementById('b_paid').value = inv.paid || 0;
    document.getElementById('b_pmethod').value = inv.payment_method || 'cash';
    document.getElementById('b_ptype').value = inv.payment_type || 'pay_now';
    document.getElementById('b_notes').value = inv.notes || '';

    document.getElementById('deliveryToggle').checked = inv.needsDelivery === true;
    onDeliveryToggle();

    if (inv.needsDelivery) {
      document.getElementById('b_delivery_area').value = inv.delivery_area || '';
      document.getElementById('b_delivery_fee').value = inv.delivery_fee || 0;
      document.getElementById('b_daddr').value = inv.delivery_address || '';
      document.getElementById('b_recipient_name').value = inv.recipient_name || '';
      document.getElementById('b_recipient_phone').value = inv.recipient_phone || '';
      document.getElementById('b_recipient_address').value = inv.recipient_address || '';
      document.getElementById('b_recipient_notes').value = inv.recipient_notes || '';
    } else {
      document.getElementById('b_pickup_location').value = inv.pickup_location || '';
      document.getElementById('b_pickup_notes').value = inv.pickup_notes || '';
    }

    billItems = (inv.items || []).map(it => ({
      id: it.item_id, name: it.item_name,
      price: it.price, cost: it.cost || 0, qty: it.qty,
      variantId: it.variantId, size: it.size || '', color: it.color || ''
    }));
    renderBillItems();

    document.getElementById('billTitle').textContent = 'Edit Invoice ' + inv.invoice_no;
    document.getElementById('cancelEditBtn').style.display = 'block';

    currentPage = 'newbill';
    document.querySelectorAll('[id^="page-"]').forEach(p => p.style.display = 'none');
    document.getElementById('page-newbill').style.display = 'block';
    document.querySelectorAll('.nav a').forEach(a => a.classList.remove('active'));
    document.querySelectorAll('.nav a')[1].classList.add('active');
    document.getElementById('sidebar').classList.remove('open');
    toast('✏️ Editing ' + inv.invoice_no);
  } catch (e) {
    toast('❌ ' + e.message, 'error');
  }
}

// ============ DELIVERY ============
function renderDelivery(inv) {
  const deliveries = inv.filter(i => i.needsDelivery === true);

  if (!deliveries.length) {
    document.getElementById('delTable').innerHTML =
      '<tr><td colspan="8"><div class="empty"><div class="icon">🚚</div>No delivery invoices.<br><small>Delivery checkbox ✅ දාලා invoice හදන ඒවා විතරයි මෙතන.</small></div></td></tr>';
    return;
  }

  const sc = { pending: 'pending', out_for_delivery: 'delivered', delivered: 'paid' };

  document.getElementById('delTable').innerHTML = deliveries.map(i => `
    <tr>
      <td>${i.invoice_no}</td>
      <td>${i.customer_name || '-'}</td>
      <td>${i.recipient_name || i.customer_name || '-'}<br><small style="color:var(--gray)">${i.recipient_phone || i.customer_phone || '-'}</small></td>
      <td>${i.delivery_area || '-'}<br><small>${i.recipient_address || i.delivery_address || i.customer_address || '-'}</small></td>
      <td>${fmt(i.delivery_fee)}</td>
      <td>${fmt(i.balance)} due</td>
      <td><span class="badge badge-${sc[i.delivery_status] || 'pending'}">${(i.delivery_status || 'pending').replace(/_/g, ' ')}</span></td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick="editDeliveryInline('${i._id}')" title="Edit delivery">✏️</button>
        <a href="/invoice.html?id=${i._id}" target="_blank" class="btn btn-sm btn-outline" title="View invoice">👁️</a>
      </td>
    </tr>`).join('');
}

async function updateDelivery(id, val) {
  const r = await fetch(API + '/invoices/' + id + '/delivery', {
    method: 'PUT', headers: H, body: JSON.stringify({ delivery_status: val })
  });
  if ((await r.json()).ok) { toast('✅ Updated'); refreshAll(true); }
}

function editDeliveryInline(invoiceId) {
  const inv = DATA.invoices.find(i => i._id === invoiceId);
  if (!inv) return toast('❌ Invoice not found', 'error');
  if (!inv.needsDelivery) return toast('❌ No delivery', 'error');

  document.getElementById('deliveryEditBox').style.display = 'block';
  document.getElementById('delEditInvoiceId').value = invoiceId;
  document.getElementById('delEditInvoiceNo').textContent = inv.invoice_no;

  const sel = document.getElementById('delEditArea');
  sel.innerHTML = '<option value="">-- Select Area --</option>' +
    areasCache.filter(a => a.active !== false).map(a => `<option value="${a.name}" data-fee="${a.deliveryFee || 0}">${a.name} (Rs ${(a.deliveryFee || 0).toLocaleString()})</option>`).join('');

  document.getElementById('delEditArea').value = inv.delivery_area || '';
  document.getElementById('delEditFee').value = inv.delivery_fee || 0;
  document.getElementById('delEditStatus').value = inv.delivery_status || 'pending';
  document.getElementById('delEditRecName').value = inv.recipient_name || '';
  document.getElementById('delEditRecPhone').value = inv.recipient_phone || '';
  document.getElementById('delEditRecAddr').value = inv.recipient_address || '';
  document.getElementById('delEditAddr').value = inv.delivery_address || '';
  document.getElementById('delEditNotes').value = inv.recipient_notes || '';

  updateDeliveryFeeNote();
  document.getElementById('deliveryEditBox').scrollIntoView({ behavior: 'smooth' });
}

function onDelEditAreaChange() {
  const select = document.getElementById('delEditArea');
  const areaName = select.value;
  const selectedOption = select.options[select.selectedIndex];
  const dataFee = selectedOption?.dataset?.fee;
  const area = areasCache.find(a => a.name === areaName);

  if (area) {
    document.getElementById('delEditFee').value = area.deliveryFee || 0;
  } else if (dataFee !== undefined) {
    document.getElementById('delEditFee').value = parseFloat(dataFee) || 0;
  }
  updateDeliveryFeeNote();
}

function updateDeliveryFeeNote() {
  const invId = document.getElementById('delEditInvoiceId').value;
  const inv = DATA.invoices.find(i => i._id === invId);
  const newFee = parseFloat(document.getElementById('delEditFee').value) || 0;
  const oldFee = inv ? (inv.delivery_fee || 0) : 0;
  const diff = newFee - oldFee;

  let note = '';
  if (diff === 0) note = '💡 Fee same as before.';
  else if (diff > 0) note = `⚠️ Fee +Rs ${diff.toLocaleString()} → New total: Rs ${((inv?.total || 0) + diff).toLocaleString()}`;
  else note = `⚠️ Fee -Rs ${Math.abs(diff).toLocaleString()} → New total: Rs ${((inv?.total || 0) + diff).toLocaleString()}`;
  document.getElementById('delFeeNote').textContent = note;
}

async function saveDeliveryEdit() {
  const invoiceId = document.getElementById('delEditInvoiceId').value;
  if (!invoiceId) return toast('❌ No invoice', 'error');

  const data = {
    delivery_status: document.getElementById('delEditStatus').value,
    delivery_area: document.getElementById('delEditArea').value,
    delivery_fee: parseFloat(document.getElementById('delEditFee').value) || 0,
    delivery_address: document.getElementById('delEditAddr').value,
    recipient_name: document.getElementById('delEditRecName').value,
    recipient_phone: document.getElementById('delEditRecPhone').value,
    recipient_address: document.getElementById('delEditRecAddr').value,
    recipient_notes: document.getElementById('delEditNotes').value
  };

  try {
    const r = await fetch(API + '/invoices/' + invoiceId + '/delivery-full', {
      method: 'PUT', headers: H, body: JSON.stringify(data)
    });
    const res = await r.json();
    if (!res.ok) return toast('❌ ' + (res.error || 'Failed'), 'error');
    toast('✅ Delivery updated');
    document.getElementById('deliveryEditBox').style.display = 'none';
    await refreshAll(true);
    if (currentPage === 'delivery') renderDelivery(DATA.invoices || []);
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

// ============ MONEY ============
async function loadMoney() {
  const el = document.getElementById('moneyBalances');
  if (el) el.innerHTML = '<div class="stat-card"><h4>Loading...</h4><div class="val">⏳</div></div>';
  try { await loadMoneyBalances(); } catch (e) { console.error(e); }
  try { await loadMoneySummary(); } catch (e) { console.error(e); }
  try { await loadDailyFlow(); } catch (e) { console.error(e); }
}

async function loadMoneyBalances() {
  const r = await fetch(API + '/money/balances', { headers: H });
  if (!r.ok) throw new Error('Failed');
  const b = await r.json();
  document.getElementById('moneyBalances').innerHTML = `
    <div class="stat-card green"><h4>💵 Cash</h4><div class="val green">${fmt(b.cash?.total)}</div></div>
    <div class="stat-card"><h4>🏦 Bank</h4><div class="val gold">${fmt(b.bank?.total)}</div></div>
    <div class="stat-card"><h4>📥 Receivable</h4><div class="val">${fmt(b.receivable?.total)}</div></div>
    <div class="stat-card red"><h4>📤 Payable</h4><div class="val red">${fmt(b.payable?.total)}</div></div>
    <div class="stat-card"><h4>📦 Inventory</h4><div class="val">${fmt(b.inventory?.total)}</div></div>
    <div class="stat-card"><h4>💼 Capital</h4><div class="val gold">${fmt(b.capital?.total)}</div></div>
  `;
}

async function loadMoneySummary() {
  const s = await fetch(API + '/money/summary?days=30', { headers: H }).then(r => r.json());
  document.getElementById('moneySummary').innerHTML = `
    <div class="stat-card green"><h4>💰 In</h4><div class="val green">${fmt(s.totalIn)}</div></div>
    <div class="stat-card red"><h4>💸 Out</h4><div class="val red">${fmt(s.totalOut)}</div></div>
    <div class="stat-card ${s.netFlow >= 0 ? 'green' : 'red'}"><h4>Net</h4><div class="val ${s.netFlow >= 0 ? 'green' : 'red'}">${fmt(s.netFlow)}</div></div>
  `;
  const tx = s.transactions || [];
  if (!tx.length) {
    document.getElementById('cashTxTable').innerHTML = '<tr><td colspan="7"><div class="empty">No transactions</div></td></tr>';
    return;
  }
  document.getElementById('cashTxTable').innerHTML = tx.slice(0, 30).map(t => `
    <tr>
      <td>${new Date(t.date).toLocaleDateString()}</td>
      <td>${t.description || '-'}</td>
      <td><span class="badge badge-${t.refType === 'invoice' ? 'paid' : 'pending'}">${t.refType || '-'}</span></td>
      <td>${t.account || '-'}</td>
      <td style="color:var(--green)">${t.in > 0 ? fmt(t.in) : '-'}</td>
      <td style="color:var(--red)">${t.out > 0 ? fmt(t.out) : '-'}</td>
      <td>${t.journalId ? `<button class="btn btn-sm btn-danger" onclick="deleteJournalEntry('${t.journalId}', '${esc(t.description || '')}')">🗑️</button>` : '—'}</td>
    </tr>`).join('');
}

async function loadDailyFlow() {
  const data = await fetch(API + '/money/daily-flow?days=30', { headers: H }).then(r => r.json());
  const el = document.getElementById('dailyFlowChart');
  if (!data.length) { el.innerHTML = '<div class="empty">No flow data</div>'; return; }
  const maxIn = Math.max(...data.map(d => d.in), 1);
  const maxOut = Math.max(...data.map(d => d.out), 1);
  const max = Math.max(maxIn, maxOut);
  el.innerHTML = `
    <div style="display:flex;align-items:flex-end;gap:6px;height:200px;padding:10px;min-width:${data.length * 40}px">
      ${data.map(d => `
        <div style="flex:1;min-width:32px;display:flex;flex-direction:column;align-items:center">
          <div style="display:flex;gap:2px;align-items:flex-end;height:170px">
            <div style="background:var(--green);height:${(d.in / max * 160) || 2}px;width:14px;border-radius:2px 2px 0 0" title="${d.in}"></div>
            <div style="background:var(--red);height:${(d.out / max * 160) || 2}px;width:14px;border-radius:2px 2px 0 0" title="${d.out}"></div>
          </div>
          <div style="font-size:9px;color:#888;writing-mode:vertical-rl;height:40px">${d.date.slice(5)}</div>
        </div>`).join('')}
    </div>`;
}

async function migrateJournalAccounts() {
  if (!confirm('Migrate old entries?')) return;
  const r = await fetch(API + '/money/migrate-accounts', { method: 'POST', headers: H });
  const d = await r.json();
  toast('✅ Migrated ' + d.updated);
  setTimeout(loadMoney, 1000);
}

function openTransferModal() {
  document.getElementById('tf_from').value = 'Cash';
  document.getElementById('tf_to').value = 'Bank';
  document.getElementById('tf_amount').value = '';
  document.getElementById('tf_desc').value = '';
  openModal('transferModal');
}

async function saveTransfer() {
  const data = {
    fromAccount: document.getElementById('tf_from').value,
    toAccount: document.getElementById('tf_to').value,
    amount: parseFloat(document.getElementById('tf_amount').value) || 0,
    description: document.getElementById('tf_desc').value
  };
  if (!data.amount) return alert('Enter amount');
  if (data.fromAccount === data.toAccount) return alert('Same account');
  const r = await fetch(API + '/money/transfer', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const d = await r.json();
  if (d.ok) { toast('✅ Done'); closeModal('transferModal'); loadMoney(); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

function openCapitalModal(type) {
  document.getElementById('cap_type').value = type;
  document.getElementById('capitalTitle').textContent = type === 'capital' ? '💰 Capital' : '➖ Drawing';
  document.getElementById('cap_amount').value = '';
  document.getElementById('cap_desc').value = '';
  openModal('capitalModal');
}

async function saveCapital() {
  const data = {
    type: document.getElementById('cap_type').value,
    amount: parseFloat(document.getElementById('cap_amount').value) || 0,
    description: document.getElementById('cap_desc').value
  };
  if (!data.amount) return alert('Enter amount');
  const r = await fetch(API + '/money/capital', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const d = await r.json();
  if (d.ok) { toast('✅ Done'); closeModal('capitalModal'); loadMoney(); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

async function loadTrialBalance() {
  const tb = await fetch(API + '/money/trial-balance', { headers: H }).then(r => r.json());
  const box = document.getElementById('reportBox');
  box.style.display = 'block';
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;margin-bottom:15px">
      <h3 style="margin:0">📋 Trial Balance</h3>
      <button class="btn btn-sm btn-danger" onclick="document.getElementById('reportBox').style.display='none'">✕</button>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Account</th><th>Type</th><th>Debit</th><th>Credit</th></tr></thead>
      <tbody>
        ${tb.accounts.map(a => `<tr><td>${a.account}</td><td>${a.type}</td>
          <td>${a.debit > 0 ? 'Rs ' + a.debit.toLocaleString() : '-'}</td>
          <td>${a.credit > 0 ? 'Rs ' + a.credit.toLocaleString() : '-'}</td></tr>`).join('')}
        <tr style="background:var(--dark2);font-weight:bold">
          <td colspan="2">TOTAL</td>
          <td style="color:var(--gold)">Rs ${tb.totalDebit.toLocaleString()}</td>
          <td style="color:var(--gold)">Rs ${tb.totalCredit.toLocaleString()}</td>
        </tr>
      </tbody>
    </table></div>
    <p style="margin-top:10px;text-align:center;color:${tb.balanced ? 'var(--green)' : 'var(--red)'}">${tb.balanced ? '✅ Balanced' : '⚠️ Not balanced'}</p>
  `;
}

async function loadPnL() {
  const p = await fetch(API + '/money/pnl', { headers: H }).then(r => r.json());
  const box = document.getElementById('reportBox');
  box.style.display = 'block';
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;margin-bottom:15px">
      <h3 style="margin:0">📈 P&L</h3>
      <button class="btn btn-sm btn-danger" onclick="document.getElementById('reportBox').style.display='none'">✕</button>
    </div>
    <div style="font-size:16px;line-height:2.5">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #333"><span>Sales</span><b style="color:var(--green)">${fmt(p.sales)}</b></div>
      <div style="display:flex;justify-content:space-between"><span>COGS</span><b style="color:var(--red)">-${fmt(p.cogs)}</b></div>
      <div style="display:flex;justify-content:space-between;border-bottom:2px solid var(--gold);font-size:18px"><b>Gross</b><b style="color:var(--gold)">${fmt(p.grossProfit)}</b></div>
      <div style="display:flex;justify-content:space-between"><span>Expenses</span><b style="color:var(--red)">-${fmt(p.expenses)}</b></div>
      <div style="display:flex;justify-content:space-between;border-top:2px solid var(--green);padding-top:10px;font-size:22px;margin-top:10px"><b>NET</b><b style="color:${p.netProfit >= 0 ? 'var(--green)' : 'var(--red)'}">${fmt(p.netProfit)}</b></div>
    </div>
  `;
}

// ============ JOURNAL ============
function renderJournal(list) {
  const filter = document.getElementById('journalFilter')?.value || 'all';
  const search = (document.getElementById('journalSearch')?.value || '').toLowerCase();
  let filtered = list;
  if (filter !== 'all') filtered = filtered.filter(j => j.refType === filter);
  if (search) filtered = filtered.filter(j => (j.description || '').toLowerCase().includes(search));
  if (!filtered.length) {
    document.getElementById('journalTable').innerHTML = '<tr><td colspan="6"><div class="empty">No entries</div></td></tr>';
    return;
  }
  document.getElementById('journalTable').innerHTML = filtered.map(j => {
    const d = j.lines.reduce((s, l) => s + (l.debit || 0), 0);
    const c = j.lines.reduce((s, l) => s + (l.credit || 0), 0);
    return `<tr>
      <td>${new Date(j.date).toLocaleDateString()}</td>
      <td>${j.description || '-'}</td>
      <td><span class="badge badge-${j.refType === 'invoice' ? 'paid' : 'pending'}">${j.refType || '-'}</span></td>
      <td>${fmt(d)}</td><td>${fmt(c)}</td>
      <td style="text-align:right">
        <button class="btn btn-sm" onclick="editJournalEntry('${j._id}')">✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteJournalEntry('${j._id}', '${esc(j.description || '')}')">🗑️</button>
      </td></tr>`;
  }).join('');
}

function openJournalModal() {
  window.__editingJournalId = null;
  document.getElementById('j_desc').value = '';
  document.getElementById('journalRows').innerHTML = '';
  addJournalRow(); addJournalRow();
  document.querySelector('#journalModal h3').textContent = 'Journal Entry';
  document.querySelector('#journalModal .modal-actions .btn:last-child').textContent = 'Save';
  openModal('journalModal');
}

function closeJournalModal() {
  window.__editingJournalId = null;
  closeModal('journalModal');
}

function addJournalRow(acc = '', deb = '', cred = '') {
  const row = document.createElement('div');
  row.innerHTML = `
    <input placeholder="Account" class="j-acc" value="${escapeAttr(acc)}">
    <input placeholder="Debit" type="number" class="j-debit" value="${deb}">
    <input placeholder="Credit" type="number" class="j-credit" value="${cred}">
    <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>
  `;
  document.getElementById('journalRows').appendChild(row);
}

async function editJournalEntry(id) {
  const j = currentJournalCache.find(x => x._id === id);
  if (!j) return toast('❌ Not found', 'error');
  window.__editingJournalId = id;
  document.getElementById('j_desc').value = j.description || '';
  document.getElementById('journalRows').innerHTML = '';
  j.lines.forEach(l => addJournalRow(l.account, l.debit, l.credit));
  document.querySelector('#journalModal h3').textContent = '✏️ Edit Entry';
  document.querySelector('#journalModal .modal-actions .btn:last-child').textContent = 'Update';
  openModal('journalModal');
}

async function saveJournal() {
  const lines = [];
  document.querySelectorAll('#journalRows > div').forEach(row => {
    const account = row.querySelector('.j-acc').value.trim();
    const debit = parseFloat(row.querySelector('.j-debit').value) || 0;
    const credit = parseFloat(row.querySelector('.j-credit').value) || 0;
    if (account && (debit > 0 || credit > 0)) lines.push({ account, debit, credit });
  });
  if (!lines.length) return alert('Add lines');
  const td = lines.reduce((s, l) => s + l.debit, 0);
  const tc = lines.reduce((s, l) => s + l.credit, 0);
  if (Math.abs(td - tc) > 0.01) return alert(`Not balanced: ${td} vs ${tc}`);

  const editId = window.__editingJournalId;
  const url = editId ? API + '/journal/' + editId : API + '/journal';
  const method = editId ? 'PUT' : 'POST';
  const r = await fetch(url, {
    method, headers: H,
    body: JSON.stringify({ description: document.getElementById('j_desc').value, lines })
  });
  const d = await r.json();
  if (d.error) return toast('❌ ' + d.error, 'error');
  toast(editId ? '✅ Updated' : '✅ Created');
  window.__editingJournalId = null;
  closeModal('journalModal');
  refreshAll(true);
}

async function deleteJournalEntry(id, desc) {
  if (!confirmDelete('Entry: ' + desc)) return;
  const r = await fetch(API + '/journal/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); if (currentPage === 'money') loadMoney(); }
}

// ============ EXPENSES ============
function renderExpenses(list) {
  if (!list.length) {
    document.getElementById('expTable').innerHTML = '<tr><td colspan="5"><div class="empty">No expenses</div></td></tr>';
    return;
  }
  document.getElementById('expTable').innerHTML = list.map(e => `
    <tr><td>${e.title}</td><td>${fmt(e.amount)}</td><td>${e.category || '-'}</td>
    <td>${new Date(e.createdAt).toLocaleDateString()}</td>
    <td style="text-align:right">
      <button class="btn btn-sm btn-danger" onclick="deleteExpense('${e._id}', '${esc(e.title)}')">🗑️</button>
    </td></tr>`).join('');
}

async function saveExpense() {
  const data = {
    title: document.getElementById('ex_title').value,
    amount: parseFloat(document.getElementById('ex_amount').value) || 0,
    category: document.getElementById('ex_cat').value
  };
  if (!data.title || !data.amount) return alert('Fill fields');
  await fetch(API + '/expenses', { method: 'POST', headers: H, body: JSON.stringify(data) });
  document.getElementById('ex_title').value = '';
  document.getElementById('ex_amount').value = '';
  document.getElementById('ex_cat').value = '';
  toast('✅ Added');
  refreshAll(true);
}

async function deleteExpense(id, title) {
  if (!confirmDelete('Expense: ' + title)) return;
  const r = await fetch(API + '/expenses/' + id, { method: 'DELETE', headers: H });
  if ((await r.json()).ok) { toast('✅ Deleted'); refreshAll(true); }
}

// ============ REPORTS ============
function setDefaultReportDates() {
  const today = new Date();
  const first = new Date(today.getFullYear(), today.getMonth(), 1);
  const from = document.getElementById('rep_from');
  const to = document.getElementById('rep_to');
  if (!from.value) from.value = first.toISOString().split('T')[0];
  if (!to.value) to.value = today.toISOString().split('T')[0];
}

async function runReport(type) {
  const from = document.getElementById('rep_from').value;
  const to = document.getElementById('rep_to').value;
  const content = document.getElementById('reportContent');
  content.innerHTML = '⏳ Loading...';

  try {
    if (type === 'sales') {
      const r = await fetch(`${API}/reports/sales?from=${from}&to=${to}&groupBy=day`, { headers: H }).then(x => x.json());
      content.innerHTML = `
        <div class="stats-grid" style="margin-bottom:15px">
          <div class="stat-card"><h4>Orders</h4><div class="val">${r.totals.count}</div></div>
          <div class="stat-card green"><h4>Sales</h4><div class="val green">${fmt(r.totals.sales)}</div></div>
          <div class="stat-card"><h4>Profit</h4><div class="val gold">${fmt(r.totals.profit)}</div></div>
          <div class="stat-card red"><h4>Balance</h4><div class="val red">${fmt(r.totals.balance)}</div></div>
        </div>
        <table><thead><tr><th>Date</th><th>Orders</th><th>Sales</th><th>Profit</th><th>Paid</th><th>Balance</th></tr></thead>
        <tbody>${r.data.map(d => `<tr><td>${d._id}</td><td>${d.count}</td>
          <td>${fmt(d.sales)}</td><td style="color:var(--gold)">${fmt(d.profit)}</td>
          <td>${fmt(d.paid)}</td><td style="color:var(--red)">${fmt(d.balance)}</td></tr>`).join('')}</tbody></table>
        <div style="margin-top:15px;text-align:right">
          <button class="btn btn-sm btn-outline" onclick='downloadCSV(${JSON.stringify(r.data).replace(/</g, '\\u003c')}, ["_id","count","sales","profit","paid","balance"], "sales-report")'>📥 CSV</button>
        </div>
      `;
    } else if (type === 'items') {
      const r = await fetch(`${API}/reports/items?from=${from}&to=${to}`, { headers: H }).then(x => x.json());
      content.innerHTML = `
        <table><thead><tr><th>Item</th><th>Qty Sold</th><th>Revenue</th><th>Cost</th><th>Profit</th></tr></thead>
        <tbody>${r.map(d => `<tr><td>${d._id}</td><td>${d.qty}</td>
          <td>${fmt(d.revenue)}</td><td>${fmt(d.cost)}</td>
          <td style="color:var(--green)">${fmt(d.profit)}</td></tr>`).join('') || '<tr><td colspan="5">No data</td></tr>'}</tbody></table>
        <div style="margin-top:15px;text-align:right">
          <button class="btn btn-sm btn-outline" onclick='downloadCSV(${JSON.stringify(r).replace(/</g, '\\u003c')}, ["_id","qty","revenue","cost","profit"], "items-report")'>📥 CSV</button>
        </div>
      `;
    } else if (type === 'customers') {
      const r = await fetch(`${API}/reports/customers`, { headers: H }).then(x => x.json());
      content.innerHTML = `
        <table><thead><tr><th>Customer</th><th>Orders</th><th>Total</th><th>Paid</th><th>Balance</th></tr></thead>
        <tbody>${r.map(d => `<tr><td>${d.customer_name || '-'}</td><td>${d.orders}</td>
          <td>${fmt(d.total)}</td><td>${fmt(d.paid)}</td>
          <td style="color:var(--red)">${fmt(d.balance)}</td></tr>`).join('') || '<tr><td colspan="5">No data</td></tr>'}</tbody></table>
        <div style="margin-top:15px;text-align:right">
          <button class="btn btn-sm btn-outline" onclick='downloadCSV(${JSON.stringify(r).replace(/</g, '\\u003c')}, ["customer_name","orders","total","paid","balance"], "customers-report")'>📥 CSV</button>
        </div>
      `;
    } else if (type === 'categories') {
      const r = await fetch(`${API}/reports/categories`, { headers: H }).then(x => x.json());
      content.innerHTML = `
        <table><thead><tr><th>Category</th><th>Qty</th><th>Revenue</th></tr></thead>
        <tbody>${r.map(d => `<tr><td>${d.category}</td><td>${d.qty}</td><td>${fmt(d.revenue)}</td></tr>`).join('') || '<tr><td colspan="3">No data</td></tr>'}</tbody></table>
        <div style="margin-top:15px;text-align:right">
          <button class="btn btn-sm btn-outline" onclick='downloadCSV(${JSON.stringify(r).replace(/</g, '\\u003c')}, ["category","qty","revenue"], "categories-report")'>📥 CSV</button>
        </div>
      `;
    } else if (type === 'stock') {
      const r = await fetch(`${API}/reports/stock`, { headers: H }).then(x => x.json());
      content.innerHTML = `
        <div class="stats-grid" style="margin-bottom:15px">
          <div class="stat-card"><h4>Total Items</h4><div class="val">${r.totalItems}</div></div>
          <div class="stat-card green"><h4>Stock Value</h4><div class="val green">${fmt(r.totalValue)}</div></div>
          <div class="stat-card red"><h4>Low Stock</h4><div class="val red">${r.lowStockCount}</div></div>
        </div>
        <table><thead><tr><th>Code</th><th>Name</th><th>Stock</th><th>Cost</th><th>Value</th></tr></thead>
        <tbody>${r.items.map(i => `<tr><td>${i.code || '-'}</td><td>${i.name}</td>
          <td style="color:${i.stock <= (i.lowStockThreshold || 5) ? 'var(--red)' : '#fff'}">${i.stock}</td>
          <td>${fmt(i.cost)}</td><td>${fmt(i.stock * (i.cost || 0))}</td></tr>`).join('')}</tbody></table>
        <div style="margin-top:15px;text-align:right">
          <button class="btn btn-sm btn-outline" onclick='downloadCSV(${JSON.stringify(r.items).replace(/</g, '\\u003c')}, ["code","name","stock","cost"], "stock-report")'>📥 CSV</button>
        </div>
      `;
    }
  } catch (e) {
    content.innerHTML = '❌ ' + e.message;
  }
}

function downloadCSV(data, fields, name) {
  const headers = fields.join(',');
  const rows = data.map(d => fields.map(f => `"${(d[f] || '').toString().replace(/"/g, '""')}"`).join(','));
  const csv = headers + '\n' + rows.join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name + '-' + new Date().toISOString().split('T')[0] + '.csv';
  a.click();
}

// ============ AREAS ============
function renderAreas(list) {
  const search = (document.getElementById('areaSearch')?.value || '').toLowerCase();
  let filtered = list;
  if (search) filtered = filtered.filter(a => (a.name || '').toLowerCase().includes(search));

  if (!filtered.length) {
    document.getElementById('areasTable').innerHTML = '<tr><td colspan="4"><div class="empty"><div class="icon">📍</div>No areas found.<br><small>+ Add Area click කරන්න.</small></div></td></tr>';
    return;
  }

  document.getElementById('areasTable').innerHTML = filtered.map(a => `
    <tr>
      <td><b>${a.name}</b></td>
      <td>
        <div style="display:flex;align-items:center;gap:8px">
          <input type="number" step="0.01" value="${a.deliveryFee || 0}"
            id="fee-${a._id}"
            style="width:100px;padding:6px 8px;background:var(--black);border:1px solid #333;color:var(--gold);border-radius:6px;font-size:14px;font-weight:bold"
            onkeydown="if(event.key==='Enter') quickSaveFee('${a._id}')">
          <button class="btn btn-sm btn-green" onclick="quickSaveFee('${a._id}')" title="Save fee">💾</button>
        </div>
      </td>
      <td>
        <button class="btn btn-sm ${a.active !== false ? 'btn-green' : 'btn-danger'}" onclick="toggleAreaActive('${a._id}', ${a.active !== false})" title="Toggle">
          ${a.active !== false ? '✅ Active' : '❌ Inactive'}
        </button>
      </td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick='editArea(${JSON.stringify(a).replace(/'/g, "\\'")})' title="Edit full">✏️ Edit</button>
        <button class="btn btn-sm btn-danger" onclick="deleteArea('${a._id}', '${esc(a.name)}')" title="Delete">🗑️</button>
      </td>
    </tr>`).join('');
}

function openAreaModal() {
  ['areaId','a_name'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('a_fee').value = 0;
  document.getElementById('a_active').checked = true;
  document.querySelector('#areaModal h3').textContent = '📍 Add / Edit Area';
  openModal('areaModal');
}

function editArea(a) {
  openAreaModal();
  document.getElementById('areaId').value = a._id;
  document.getElementById('a_name').value = a.name;
  document.getElementById('a_fee').value = a.deliveryFee || 0;
  document.getElementById('a_active').checked = a.active !== false;
  document.querySelector('#areaModal h3').textContent = '✏️ Edit: ' + a.name;
  setTimeout(() => {
    document.getElementById('a_fee').focus();
    document.getElementById('a_fee').select();
  }, 300);
}

async function saveArea() {
  const id = document.getElementById('areaId').value;
  const name = document.getElementById('a_name').value.trim();
  const fee = parseFloat(document.getElementById('a_fee').value) || 0;
  const active = document.getElementById('a_active').checked;

  if (!name) return alert('Enter area name');

  const data = { name, deliveryFee: fee, active };

  try {
    const url = id ? API + '/areas/' + id : API + '/areas';
    const method = id ? 'PUT' : 'POST';
    const r = await fetch(url, { method, headers: H, body: JSON.stringify(data) });
    const res = await r.json();
    if (res.error) return alert('Error: ' + res.error);

    closeModal('areaModal');
    toast(id ? '✅ Area updated' : '✅ Area added');
    refreshAll(true);
  } catch (e) { alert('Error: ' + e.message); }
}

async function deleteArea(id, name) {
  if (!confirm(`⚠️ DELETE?\n\nArea: "${name}"\n\nUndo කරන්න බෑ!`)) return;
  try {
    const r = await fetch(API + '/areas/' + id, { method: 'DELETE', headers: H });
    const d = await r.json();
    if (d.ok) { toast('✅ Area deleted'); refreshAll(true); }
    else toast('❌ ' + (d.error || 'Failed'), 'error');
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function quickSaveFee(id) {
  const feeInput = document.getElementById('fee-' + id);
  if (!feeInput) return;
  const fee = parseFloat(feeInput.value) || 0;
  try {
    const r = await fetch(API + '/areas/' + id, {
      method: 'PUT',
      headers: H,
      body: JSON.stringify({ deliveryFee: fee })
    });
    const d = await r.json();
    if (d.ok) {
      toast('✅ Fee updated to Rs ' + fee.toLocaleString());
      const area = areasCache.find(a => a._id === id);
      if (area) area.deliveryFee = fee;
    } else {
      toast('❌ ' + (d.error || 'Failed'), 'error');
    }
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function toggleAreaActive(id, currentActive) {
  const newActive = !currentActive;
  try {
    const r = await fetch(API + '/areas/' + id, {
      method: 'PUT',
      headers: H,
      body: JSON.stringify({ active: newActive })
    });
    const d = await r.json();
    if (d.ok) {
      toast(newActive ? '✅ Area activated' : '⚠️ Area disabled');
      const area = areasCache.find(a => a._id === id);
      if (area) area.active = newActive;
      renderAreas(DATA.areas || []);
    } else {
      toast('❌ ' + (d.error || 'Failed'), 'error');
    }
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

// ============ BACKUP ============
async function exportBackup() {
  try {
    const r = await fetch(API + '/backup/export', { headers: H });
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'nimnex-backup-' + new Date().toISOString().split('T')[0] + '.json';
    a.click();
    toast('✅ Downloaded');
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function restoreBackup() {
  const file = document.getElementById('restoreFile').files[0];
  if (!file) return alert('Select file');
  if (!confirm('⚠️ Restore from "' + file.name + '"?\n\nExisting data merge වෙයි.')) return;

  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const data = JSON.parse(e.target.result);
      const r = await fetch(API + '/backup/restore', {
        method: 'POST', headers: H,
        body: JSON.stringify({ data: data.data, mode: 'merge' })
      });
      const res = await r.json();
      if (res.ok) {
        const counts = Object.entries(res.counts).map(([k, v]) => `${k}: ${v}`).join('\n');
        alert('✅ Restored!\n\n' + counts);
        refreshAll(true);
      } else alert('❌ ' + res.error);
    } catch (err) { alert('❌ Invalid file: ' + err.message); }
  };
  reader.readAsText(file);
}

// ============ SETTINGS ============
async function loadSettings() {
  const s = await fetch(API + '/settings').then(r => r.json());
  document.getElementById('st_brand').value = s.brand_name || '';
  document.getElementById('st_wa').value = s.whatsapp || '';
  document.getElementById('st_fb').value = s.facebook || '';
  document.getElementById('st_tiktok').value = s.tiktok || '';
  document.getElementById('st_ig').value = s.instagram || '';
  document.getElementById('st_web').value = s.website || '';
  document.getElementById('st_addr').value = s.address || '';
  document.getElementById('st_footer').value = s.receipt_footer || '';
  document.getElementById('st_pickup').value = s.pickup_location || '';

  const logoUrl = s.logo_url || '';
  const preview = document.getElementById('logoPreview');
  const fallback = document.getElementById('logoPreviewFallback');
  if (logoUrl && (logoUrl.startsWith('data:') || logoUrl.startsWith('http'))) {
    preview.src = logoUrl;
    preview.style.display = 'block';
    fallback.style.display = 'none';
    preview.onerror = () => { preview.style.display = 'none'; fallback.style.display = 'block'; };
    document.getElementById('logoUrlText').textContent = logoUrl.startsWith('data:') ? 'Base64 (safe)' : logoUrl;
  } else {
    preview.style.display = 'none';
    fallback.style.display = 'block';
    document.getElementById('logoUrlText').textContent = 'No logo';
  }
}

async function uploadLogo() {
  const f = document.getElementById('logoFile').files[0];
  if (!f) return alert('Choose file');
  const fd = new FormData();
  fd.append('logo', f);
  try {
    const r = await fetch(API + '/upload-logo', { method: 'POST', headers: HA, body: fd });
    const d = await r.json();
    if (d.error) throw new Error(d.error);
    toast('✅ Uploaded');
    setTimeout(() => location.reload(), 1000);
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function setLogoUrl() {
  const url = document.getElementById('logoUrlInput').value.trim();
  if (!url.startsWith('http')) return alert('URL must start with http');
  await fetch(API + '/logo-url', { method: 'PUT', headers: H, body: JSON.stringify({ url }) });
  toast('✅ Set');
  setTimeout(() => location.reload(), 1000);
}

async function clearLogo() {
  if (!confirm('Remove logo?')) return;
  await fetch(API + '/logo', { method: 'DELETE', headers: H });
  toast('✅ Removed');
  setTimeout(() => location.reload(), 1000);
}

async function saveSettings() {
  await fetch(API + '/settings', {
    method: 'PUT', headers: H,
    body: JSON.stringify({
      brand_name: document.getElementById('st_brand').value,
      whatsapp: document.getElementById('st_wa').value,
      facebook: document.getElementById('st_fb').value,
      tiktok: document.getElementById('st_tiktok').value,
      instagram: document.getElementById('st_ig').value,
      website: document.getElementById('st_web').value,
      address: document.getElementById('st_addr').value,
      receipt_footer: document.getElementById('st_footer').value,
      pickup_location: document.getElementById('st_pickup').value
    })
  });
  toast('✅ Saved');
  loadSidebarLogo();
}

async function changePassword() {
  const r = await fetch(API + '/change-password', {
    method: 'POST', headers: H,
    body: JSON.stringify({
      oldPassword: document.getElementById('pw_old').value,
      newPassword: document.getElementById('pw_new').value
    })
  });
  const d = await r.json();
  if (d.ok) { toast('✅ Changed'); document.getElementById('pw_old').value = ''; document.getElementById('pw_new').value = ''; }
  else toast('❌ ' + (d.error || 'Failed'), 'error');
}

// ============ BOOT ============
loadSidebarLogo();
refreshAll(true);
