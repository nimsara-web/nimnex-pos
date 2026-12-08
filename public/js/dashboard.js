// ============================================================
// NIMNEX POS v3.6 — Dashboard JS
// ============================================================
const token = localStorage.getItem('token');
if (!token) location.href = '/';
const API = '/api';
const H = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
const HA = { 'Authorization': 'Bearer ' + token };

let DATA = {
  stats: null, invoices: [], items: [], customers: [],
  suppliers: [], purchases: [], expenses: [], journal: []
};
let itemsCache = [];
let customersCache = [];
let suppliersCache = [];
let billItems = [];
let purchaseItems = [];
let currentPage = 'dash';
let currentJournalCache = [];  // cache for edit/delete

// ============================================================
// UTILS
// ============================================================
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
function confirmDelete(msg) {
  return confirm('⚠️ DELETE කරන්නද?\n\n' + msg + '\n\nමේක undo කරන්න බෑ!');
}

document.getElementById('whoami').textContent = '👤 ' + (localStorage.getItem('username') || 'admin');

// ============================================================
// SIDEBAR LOGO
// ============================================================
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
  } catch (e) { console.error('Sidebar logo:', e); }
}

// ============================================================
// GLOBAL REFRESH
// ============================================================
async function refreshAll(silent) {
  try {
    const r = await fetch(API + '/refresh-all', { headers: H });
    DATA = await r.json();
    itemsCache = DATA.items || [];
    customersCache = DATA.customers || [];
    suppliersCache = DATA.suppliers || [];
    currentJournalCache = DATA.journal || [];
    renderCurrentPage();
    if (!silent) toast('✅ System updated');
  } catch (e) {
    console.error('Refresh failed:', e);
    if (!silent) toast('❌ Refresh failed', 'error');
  }
}

function renderCurrentPage() {
  if (currentPage === 'dash') renderDashboard(DATA.stats, DATA.invoices || []);
  else if (currentPage === 'invoices') renderInvoices(DATA.invoices || []);
  else if (currentPage === 'items') renderItems(DATA.items || []);
  else if (currentPage === 'customers') renderCustomers(DATA.customers || []);
  else if (currentPage === 'suppliers') renderSuppliers(DATA.suppliers || []);
  else if (currentPage === 'purchases') renderPurchases(DATA.purchases || []);
  else if (currentPage === 'delivery') renderDelivery(DATA.invoices || []);
  else if (currentPage === 'journal') renderJournal(DATA.journal || []);
  else if (currentPage === 'expenses') renderExpenses(DATA.expenses || []);
}

// ============================================================
// PAGE SWITCH
// ============================================================
function showPage(page, el) {
  currentPage = page;
  document.querySelectorAll('[id^="page-"]').forEach(p => p.style.display = 'none');
  document.getElementById('page-' + page).style.display = 'block';
  document.querySelectorAll('.nav a').forEach(a => a.classList.remove('active'));
  if (el) el.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');

  if (page === 'newbill') { prepareNewBill(); return; }
  if (page === 'settings') { loadSettings(); return; }
  if (page === 'money') { loadMoney(); return; }
  refreshAll(true);
}

// ============================================================
// DASHBOARD
// ============================================================
function renderDashboard(s, inv) {
  if (!s) {
    document.getElementById('statsGrid').innerHTML = '<div class="stat-card"><h4>Loading...</h4></div>';
    return;
  }
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><h4>Total Invoices</h4><div class="val">${s.total_invoices || 0}</div></div>
    <div class="stat-card red"><h4>Total Sales</h4><div class="val red">${fmt(s.total_sales)}</div></div>
    <div class="stat-card"><h4>Gross Profit</h4><div class="val gold">${fmt(s.gross_profit)}</div></div>
    <div class="stat-card red"><h4>Expenses</h4><div class="val red">${fmt(s.total_expenses)}</div></div>
    <div class="stat-card green"><h4>Net Profit</h4><div class="val green" style="font-size:22px">${fmt(s.net_profit)}</div></div>
    <div class="stat-card"><h4>Pending Balance</h4><div class="val gold">${fmt(s.total_balance)}</div></div>
    <div class="stat-card red"><h4>Low Stock</h4><div class="val red">${s.low_stock || 0}</div></div>
    <div class="stat-card"><h4>Pending Delivery</h4><div class="val gold">${s.pending_delivery || 0}</div></div>
    <div class="stat-card"><h4>Suppliers</h4><div class="val">${s.supplier_count || 0}</div></div>
    <div class="stat-card"><h4>Customers</h4><div class="val">${s.customer_count || 0}</div></div>
  `;
  document.getElementById('recentInv').innerHTML = (inv || []).slice(0, 5).map(i => `
    <tr><td>${i.invoice_no}</td><td>${i.customer_name || '-'}</td>
    <td>${fmt(i.total)}</td><td style="color:var(--gold)">${fmt(i.profit)}</td>
    <td>${fmt(i.balance)}</td>
    <td>${i.needsDelivery ? '<span class="badge badge-delivered">🚚</span>' : '<span style="color:#666">—</span>'}</td>
    <td><span class="badge badge-${i.status}">${i.status}</span></td></tr>`).join('');
  loadProfitChart();
}

async function loadProfitChart() {
  try {
    const data = await fetch(API + '/reports/daily-profit', { headers: H }).then(r => r.json());
    const el = document.getElementById('profitChart');
    if (!el) return;
    if (!Array.isArray(data) || !data.length) {
      el.innerHTML = '<div class="empty"><div class="icon">📊</div>No sales data yet</div>';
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

// ============================================================
// ITEMS
// ============================================================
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
      <td>${i.hasVariants ? i.variants.length + ' variants' : '-'}</td>
      <td>${fmt(i.cost)}</td>
      <td>${fmt(i.price)}</td>
      <td style="color:${i.stock <= (i.lowStockThreshold || 5) ? 'var(--red)' : '#fff'}">${i.stock}</td>
      <td>${i.supplierName || '-'}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick='editItem(${JSON.stringify(i).replace(/'/g, "\\'")})'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteItem('${i._id}', '${esc(i.name)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

function toggleVariants() {
  document.getElementById('variantSection').style.display =
    document.getElementById('i_hasvar').checked ? 'block' : 'none';
}

function addVariantRow(size = '', color = '', stock = 0) {
  const row = document.createElement('div');
  row.innerHTML = `
    <input placeholder="Size (S/M/L)" value="${size}" class="v-size">
    <input placeholder="Colour" value="${color}" class="v-color">
    <input placeholder="Stock" type="number" value="${stock}" class="v-stock">
    <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>
  `;
  document.getElementById('variantRows').appendChild(row);
}

function openItemModal() {
  ['itemId','i_code','i_name','i_cat','i_subcat','i_cost','i_price','i_low'].forEach(id => document.getElementById(id).value = '');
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
    it.variants.forEach(v => addVariantRow(v.size, v.color, v.stock));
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
      if (size || color) variants.push({ size, color, stock });
    });
  }
  const supplierId = document.getElementById('i_supplier').value;
  const supplierName = suppliersCache.find(s => s._id === supplierId)?.name || '';
  const data = {
    code: document.getElementById('i_code').value,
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
  if ((await r.json()).ok) { toast('✅ Item deleted'); refreshAll(true); }
}

// ============================================================
// CUSTOMERS
// ============================================================
function renderCustomers(list) {
  if (!list.length) {
    document.getElementById('custTable').innerHTML = '<tr><td colspan="4"><div class="empty"><div class="icon">👥</div>No customers</div></td></tr>';
    return;
  }
  document.getElementById('custTable').innerHTML = list.map(c => `
    <tr>
      <td>${c.name}</td>
      <td>${c.phone || '-'}</td>
      <td>${c.address || '-'}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick='editCustomer(${JSON.stringify(c).replace(/'/g, "\\'")})'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteCustomer('${c._id}', '${esc(c.name)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

function openCustModal() {
  ['custId','c_name','c_phone','c_addr','c_email'].forEach(id => document.getElementById(id).value = '');
  openModal('custModal');
}

function editCustomer(c) {
  openCustModal();
  document.getElementById('custId').value = c._id;
  document.getElementById('c_name').value = c.name;
  document.getElementById('c_phone').value = c.phone || '';
  document.getElementById('c_addr').value = c.address || '';
  document.getElementById('c_email').value = c.email || '';
}

async function saveCustomer() {
  const id = document.getElementById('custId').value;
  const data = {
    name: document.getElementById('c_name').value,
    phone: document.getElementById('c_phone').value,
    address: document.getElementById('c_addr').value,
    email: document.getElementById('c_email').value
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
  if ((await r.json()).ok) { toast('✅ Customer deleted'); refreshAll(true); }
}

// ============================================================
// SUPPLIERS
// ============================================================
function renderSuppliers(list) {
  if (!list.length) {
    document.getElementById('supTable').innerHTML = '<tr><td colspan="6"><div class="empty"><div class="icon">🏭</div>No suppliers</div></td></tr>';
    return;
  }
  document.getElementById('supTable').innerHTML = list.map(s => `
    <tr>
      <td>${s.name}</td>
      <td>${s.company || '-'}</td>
      <td>${s.phone || '-'}</td>
      <td>${fmt(s.totalPaid)}</td>
      <td style="color:var(--red)">${fmt(s.totalOwed)}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick='editSupplier(${JSON.stringify(s).replace(/'/g, "\\'")})'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteSupplier('${s._id}', '${esc(s.name)}')">🗑️</button>
      </td>
    </tr>`).join('');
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

// ============================================================
// PURCHASES
// ============================================================
function renderPurchases(list) {
  if (!list.length) {
    document.getElementById('purTable').innerHTML = '<tr><td colspan="7"><div class="empty"><div class="icon">📥</div>No purchases</div></td></tr>';
    return;
  }
  document.getElementById('purTable').innerHTML = list.map(p => `
    <tr>
      <td>${p.purchase_no}</td>
      <td>${p.supplier_name || '-'}</td>
      <td>${fmt(p.total)}</td>
      <td>${fmt(p.paid)}</td>
      <td style="color:var(--red)">${fmt(p.balance)}</td>
      <td>${new Date(p.createdAt).toLocaleDateString()}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick='editPurchaseById("${p._id}")'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deletePurchase('${p._id}', '${esc(p.purchase_no)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

async function openPurchaseModal() {
  purchaseItems = [];
  window.__editingPurchaseId = null;
  document.getElementById('purTitle').textContent = 'New Purchase (Stock In)';
  document.getElementById('p_supplier').innerHTML =
    '<option value="">-- Select Supplier --</option>' +
    suppliersCache.map(s => `<option value="${s._id}">${s.name}</option>`).join('');
  document.getElementById('p_item').innerHTML =
    itemsCache.map(i => `<option value="${i._id}">${i.name}</option>`).join('');
  document.getElementById('p_paid').value = 0;
  document.getElementById('p_ref').value = '';
  document.getElementById('p_pmethod').value = 'cash';
  renderPurchaseItems();
  openModal('purchaseModal');
}

function closePurchaseModal() {
  window.__editingPurchaseId = null;
  closeModal('purchaseModal');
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
    <td><button class="btn btn-sm btn-danger" onclick="purchaseItems.splice(${i},1);renderPurchaseItems()">✕</button></td>
    </tr>`).join('');
}

async function editPurchaseById(id) {
  const p = DATA.purchases.find(x => x._id === id);
  if (!p) return;
  await openPurchaseModal();
  document.getElementById('purTitle').textContent = 'Edit Purchase ' + p.purchase_no;
  document.getElementById('p_supplier').value = p.supplier_id || '';
  document.getElementById('p_paid').value = p.paid || 0;
  document.getElementById('p_pmethod').value = p.payment_method || 'cash';
  document.getElementById('p_ref').value = p.invoice_ref || '';
  purchaseItems = p.items.map(it => ({
    item_id: it.item_id, item_name: it.item_name,
    qty: it.qty, cost: it.cost, total: it.qty * it.cost
  }));
  renderPurchaseItems();
  window.__editingPurchaseId = id;
}

async function savePurchase() {
  const supplierId = document.getElementById('p_supplier').value;
  if (!supplierId) return alert('Select supplier');
  if (!purchaseItems.length) return alert('Add items');
  const sup = suppliersCache.find(s => s._id === supplierId);
  const data = {
    supplier_id: supplierId,
    supplier_name: sup.name,
    items: purchaseItems,
    paid: parseFloat(document.getElementById('p_paid').value) || 0,
    payment_method: document.getElementById('p_pmethod').value,
    invoice_ref: document.getElementById('p_ref').value
  };
  const editId = window.__editingPurchaseId;
  const url = editId ? API + '/purchases/' + editId : API + '/purchases';
  const method = editId ? 'PUT' : 'POST';
  const r = await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);
  toast(editId ? '✅ Purchase updated' : '✅ Purchase saved');
  window.__editingPurchaseId = null;
  closeModal('purchaseModal');
  refreshAll(true);
}

async function deletePurchase(id, no) {
  if (!confirmDelete('Purchase: ' + no)) return;
  const r = await fetch(API + '/purchases/' + id, { method: 'DELETE', headers: H });
  const d = await r.json();
  if (d.ok) { toast('✅ ' + d.message); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

// ============================================================
// NEW BILL
// ============================================================
async function prepareNewBill() {
  await refreshAll(true);
  document.getElementById('customerSelect').innerHTML =
    '<option value="">-- Walk-in Customer --</option>' +
    customersCache.map(c => `<option value="${c._id}">${c.name} (${c.phone || 'no phone'})</option>`).join('');
  document.getElementById('itemSelect').innerHTML =
    itemsCache.map(i => `<option value="${i._id}">${i.name} - ${fmt(i.price)}</option>`).join('');
  if (!window.__editingInvoiceId) {
    billItems = [];
    document.getElementById('billTitle').textContent = 'Create New Invoice';
    document.getElementById('cancelEditBtn').style.display = 'none';
    document.getElementById('b_needs_delivery').value = 'no';
    document.getElementById('itemNeedsDelivery').checked = false;
  } else {
    document.getElementById('billTitle').textContent = 'Edit Invoice';
    document.getElementById('cancelEditBtn').style.display = 'block';
  }
  onDeliveryToggle();
  renderBillItems();
  onItemSelect();
}

function onDeliveryToggle() {
  const yes = document.getElementById('b_needs_delivery').value === 'yes';
  const addr = document.getElementById('b_daddr');
  addr.style.opacity = yes ? '1' : '0.5';
  addr.placeholder = yes ? 'Delivery address' : 'Not required';
}

function onCustomerSelect() {
  const id = document.getElementById('customerSelect').value;
  if (!id) return;
  const c = customersCache.find(x => x._id === id);
  if (!c) return;
  document.getElementById('b_cname').value = c.name || '';
  document.getElementById('b_cphone').value = c.phone || '';
  document.getElementById('b_caddr').value = c.address || '';
  document.getElementById('b_daddr').value = c.address || '';
}

function onItemSelect() {
  const id = document.getElementById('itemSelect').value;
  const item = itemsCache.find(i => i._id === id);
  const vsel = document.getElementById('variantSelect');
  if (item && item.hasVariants && item.variants.length) {
    vsel.style.display = 'block';
    vsel.innerHTML = '<option value="">-- Select size/colour --</option>' +
      item.variants.map(v => `<option value="${v._id}">${v.size || '-'} / ${v.color || '-'} (stock ${v.stock})</option>`).join('');
  } else {
    vsel.style.display = 'none';
  }
}

function addItem() {
  const id = document.getElementById('itemSelect').value;
  const item = itemsCache.find(i => i._id === id);
  if (!item) return;
  const qty = parseInt(document.getElementById('itemQty').value) || 1;
  const needsDelivery = document.getElementById('itemNeedsDelivery').checked;
  let variantId, size = '', color = '';
  if (item.hasVariants) {
    variantId = document.getElementById('variantSelect').value;
    if (!variantId) return alert('Select size/colour');
    const v = item.variants.find(v => v._id === variantId);
    if (v.stock < qty) return alert('Not enough stock in this variant');
    size = v.size; color = v.color;
  } else {
    if (item.stock < qty) return alert('Not enough stock');
  }
  const existing = billItems.find(b => b.id === id && b.variantId === variantId && b.needsDelivery === needsDelivery);
  if (existing) existing.qty += qty;
  else billItems.push({
    id: item._id, name: item.name, price: item.price,
    cost: item.cost || 0, qty,
    variantId, size, color, needsDelivery
  });
  if (needsDelivery) document.getElementById('b_needs_delivery').value = 'yes';
  onDeliveryToggle();
  document.getElementById('itemNeedsDelivery').checked = false;
  renderBillItems();
}

function removeBillItem(i) { billItems.splice(i, 1); renderBillItems(); }

function renderBillItems() {
  document.getElementById('billItems').innerHTML = billItems.map((b, i) => `
    <tr>
      <td>${b.name}</td>
      <td>${b.size || '-'}</td>
      <td>${b.color || '-'}</td>
      <td>${b.qty}</td>
      <td>${fmt(b.price)}</td>
      <td>${b.needsDelivery ? '<span class="badge badge-delivered">🚚 Yes</span>' : '<span class="badge badge-pending">Pickup</span>'}</td>
      <td>${fmt(b.price * b.qty)}</td>
      <td><button class="btn btn-sm btn-danger" onclick="removeBillItem(${i})">✕</button></td>
    </tr>`).join('');
  updateTotals();
}

function updateTotals() {
  const sub = billItems.reduce((s, b) => s + b.price * b.qty, 0);
  const disc = parseFloat(document.getElementById('b_discount').value) || 0;
  const paid = parseFloat(document.getElementById('b_paid').value) || 0;
  const total = sub - disc;
  document.getElementById('sSub').textContent = sub.toFixed(2);
  document.getElementById('sDisc').textContent = disc.toFixed(2);
  document.getElementById('sTotal').textContent = total.toFixed(2);
  document.getElementById('sBal').textContent = (total - paid).toFixed(2);
}

document.addEventListener('input', e => {
  if (['b_discount', 'b_paid'].includes(e.target.id)) updateTotals();
});

function onPayTypeChange() {
  const t = document.getElementById('b_ptype').value;
  const paidEl = document.getElementById('b_paid');
  if (t === 'pay_now') {
    const sub = billItems.reduce((s, b) => s + b.price * b.qty, 0);
    const disc = parseFloat(document.getElementById('b_discount').value) || 0;
    paidEl.value = (sub - disc).toFixed(2);
  } else {
    paidEl.value = 0;
  }
  updateTotals();
}

async function saveInvoice(printAfter) {
  if (!billItems.length) return alert('Add items first');
  const ptype = document.getElementById('b_ptype').value;
  let paid = parseFloat(document.getElementById('b_paid').value) || 0;
  if (ptype === 'pay_now' && printAfter && paid === 0) {
    paid = billItems.reduce((s, b) => s + b.price * b.qty, 0) -
           (parseFloat(document.getElementById('b_discount').value) || 0);
  }
  const needsDelivery = document.getElementById('b_needs_delivery').value === 'yes' ||
                        billItems.some(b => b.needsDelivery);
  const data = {
    customer_id: document.getElementById('customerSelect').value || null,
    customer_name: document.getElementById('b_cname').value || 'Walk-in Customer',
    customer_phone: document.getElementById('b_cphone').value,
    customer_address: document.getElementById('b_caddr').value,
    delivery_address: document.getElementById('b_daddr').value,
    needsDelivery, items: billItems,
    discount: parseFloat(document.getElementById('b_discount').value) || 0,
    paid, payment_method: document.getElementById('b_pmethod').value,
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
    toast('✅ Invoice updated');
    window.__editingInvoiceId = null;
    document.getElementById('cancelEditBtn').style.display = 'none';
    document.getElementById('billTitle').textContent = 'Create New Invoice';
  } else {
    alert('✅ Invoice ' + res.invoice_no + '\nProfit: ' + fmt(res.profit));
    if (printAfter || confirm('Open invoice for printing?')) {
      window.open('/invoice.html?id=' + res.id, '_blank');
    }
  }
  prepareNewBill();
  document.getElementById('b_paid').value = 0;
  document.getElementById('b_discount').value = 0;
  document.getElementById('b_notes').value = '';
  document.getElementById('b_needs_delivery').value = 'no';
  document.getElementById('itemNeedsDelivery').checked = false;
}

function cancelEdit() {
  window.__editingInvoiceId = null;
  prepareNewBill();
  toast('Edit cancelled');
}

// ============================================================
// INVOICES
// ============================================================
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
      <td>${i.needsDelivery ? '<span class="badge badge-delivered">🚚</span>' : '<span style="color:#666">—</span>'}</td>
      <td>${fmt(i.total)}</td>
      <td>${fmt(i.paid)}</td>
      <td>${fmt(i.balance)}</td>
      <td style="color:var(--gold)">${fmt(i.profit)}</td>
      <td><span class="badge badge-${i.status}">${i.status}</span></td>
      <td style="text-align:right;white-space:nowrap">
        <a href="/invoice.html?id=${i._id}" target="_blank" class="btn btn-sm btn-gold">View</a>
        <button class="btn btn-sm" onclick="editInvoice('${i._id}')">✏️</button>
        ${i.balance > 0 ? `<button class="btn btn-sm btn-green" onclick="settlePayment('${i._id}', ${i.balance})">Pay</button>` : ''}
        <button class="btn btn-sm btn-danger" onclick="deleteInvoice('${i._id}', '${esc(i.invoice_no)}')">🗑️</button>
      </td>
    </tr>`).join('');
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
    document.getElementById('b_daddr').value = inv.delivery_address || '';
    document.getElementById('b_discount').value = inv.discount || 0;
    document.getElementById('b_paid').value = inv.paid || 0;
    document.getElementById('b_pmethod').value = inv.payment_method || 'cash';
    document.getElementById('b_ptype').value = inv.payment_type || 'pay_now';
    document.getElementById('b_notes').value = inv.notes || '';
    document.getElementById('b_needs_delivery').value = inv.needsDelivery ? 'yes' : 'no';
    onDeliveryToggle();
    billItems = (inv.items || []).map(it => ({
      id: it.item_id, name: it.item_name,
      price: it.price, cost: it.cost || 0, qty: it.qty,
      variantId: it.variantId, size: it.size || '', color: it.color || '',
      needsDelivery: it.needsDelivery === true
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

async function deleteInvoice(id, no) {
  if (!confirmDelete('Invoice: ' + no)) return;
  const r = await fetch(API + '/invoices/' + id, { method: 'DELETE', headers: H });
  const d = await r.json();
  if (d.ok) { toast('✅ ' + d.message); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

async function settlePayment(id, balance) {
  const amt = prompt('Amount received? (Balance: ' + fmt(balance) + ')', balance);
  if (!amt) return;
  const r = await fetch(API + '/invoices/' + id + '/payment', {
    method: 'PUT', headers: H, body: JSON.stringify({ paid: parseFloat(amt) })
  });
  if ((await r.json()).ok) { toast('✅ Payment recorded'); refreshAll(true); }
}

// ============================================================
// DELIVERY
// ============================================================
function renderDelivery(inv) {
  const deliveries = inv.filter(i => i.needsDelivery);
  if (!deliveries.length) {
    document.getElementById('delTable').innerHTML =
      '<tr><td colspan="6"><div class="empty"><div class="icon">🚚</div>No delivery-required invoices</div></td></tr>';
    return;
  }
  const statusColors = { pending: 'pending', out_for_delivery: 'delivered', delivered: 'paid' };
  document.getElementById('delTable').innerHTML = deliveries.map(i => `
    <tr>
      <td>${i.invoice_no}</td>
      <td>${i.customer_name || '-'}</td>
      <td>${i.delivery_address || '-'}</td>
      <td>${i.payment_type || '-'} (${fmt(i.balance)} due)</td>
      <td><span class="badge badge-${statusColors[i.delivery_status] || 'pending'}">${(i.delivery_status || 'pending').replace(/_/g, ' ')}</span></td>
      <td><select onchange="updateDelivery('${i._id}', this.value)">
        <option value="pending" ${i.delivery_status === 'pending' ? 'selected' : ''}>⏳ Pending</option>
        <option value="out_for_delivery" ${i.delivery_status === 'out_for_delivery' ? 'selected' : ''}>🚚 Out for Delivery</option>
        <option value="delivered" ${i.delivery_status === 'delivered' ? 'selected' : ''}>✅ Delivered</option>
      </select></td>
    </tr>`).join('');
}

async function updateDelivery(id, val) {
  const r = await fetch(API + '/invoices/' + id + '/delivery', {
    method: 'PUT', headers: H, body: JSON.stringify({ delivery_status: val })
  });
  const d = await r.json();
  if (d.ok) { toast('✅ Updated'); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

// ============================================================
// MONEY MANAGEMENT
// ============================================================
async function loadMoney() {
  const balanceEl = document.getElementById('moneyBalances');
  if (balanceEl) balanceEl.innerHTML = '<div class="stat-card"><h4>Loading balances...</h4><div class="val">⏳</div></div>';
  try { await loadMoneyBalances(); } catch (e) { console.error('Balances:', e); }
  try { await loadMoneySummary(); } catch (e) { console.error('Summary:', e); }
  try { await loadDailyFlow(); } catch (e) { console.error('Daily flow:', e); }
}

async function loadMoneyBalances() {
  const res = await fetch(API + '/money/balances', { headers: H });
  if (!res.ok) throw new Error(`Balances API ${res.status}`);
  const b = await res.json();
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
  const res = await fetch(API + '/money/summary?days=30', { headers: H });
  if (!res.ok) throw new Error(`Summary API ${res.status}`);
  const s = await res.json();
  document.getElementById('moneySummary').innerHTML = `
    <div class="stat-card green"><h4>💰 Money In (30d)</h4><div class="val green">${fmt(s.totalIn)}</div></div>
    <div class="stat-card red"><h4>💸 Money Out (30d)</h4><div class="val red">${fmt(s.totalOut)}</div></div>
    <div class="stat-card ${s.netFlow >= 0 ? 'green' : 'red'}"><h4>${s.netFlow >= 0 ? '✅' : '⚠️'} Net Flow</h4><div class="val ${s.netFlow >= 0 ? 'green' : 'red'}">${fmt(s.netFlow)}</div></div>
  `;
  const tx = s.transactions || [];
  if (!tx.length) {
    document.getElementById('cashTxTable').innerHTML =
      '<tr><td colspan="7"><div class="empty"><div class="icon">💵</div>No transactions yet.</div></td></tr>';
    return;
  }
  document.getElementById('cashTxTable').innerHTML = tx.slice(0, 30).map(t => {
    const typeBadge = t.refType === 'invoice' ? 'paid'
      : t.refType === 'transfer' ? 'delivered'
      : t.refType === 'capital' ? 'delivered'
      : 'pending';
    return `
      <tr>
        <td>${new Date(t.date).toLocaleDateString()}</td>
        <td>${t.description || '-'}</td>
        <td><span class="badge badge-${typeBadge}">${t.refType || '-'}</span></td>
        <td>${t.account || '-'}</td>
        <td style="color:var(--green)">${t.in > 0 ? fmt(t.in) : '-'}</td>
        <td style="color:var(--red)">${t.out > 0 ? fmt(t.out) : '-'}</td>
        <td style="text-align:right;white-space:nowrap">
          ${t.journalId
            ? `<button class="btn btn-sm btn-gold" onclick="viewJournalEntry('${t.journalId}')" title="View">👁️</button>
               <button class="btn btn-sm btn-danger" onclick="deleteJournalEntry('${t.journalId}', '${esc(t.description || 'Transaction')}')" title="Delete">🗑️</button>`
            : '<span style="color:#666">—</span>'}
        </td>
      </tr>`;
  }).join('');
}

async function loadDailyFlow() {
  const res = await fetch(API + '/money/daily-flow?days=30', { headers: H });
  if (!res.ok) throw new Error(`Daily flow API ${res.status}`);
  const data = await res.json();
  const el = document.getElementById('dailyFlowChart');
  if (!el) return;
  if (!data.length) {
    el.innerHTML = '<div class="empty"><div class="icon">📊</div>No flow data</div>';
    return;
  }
  const maxIn = Math.max(...data.map(d => d.in), 1);
  const maxOut = Math.max(...data.map(d => d.out), 1);
  const max = Math.max(maxIn, maxOut);
  el.innerHTML = `
    <div style="display:flex;align-items:flex-end;gap:6px;height:200px;padding:10px;min-width:${data.length * 40}px">
      ${data.map(d => `
        <div style="flex:1;min-width:32px;display:flex;flex-direction:column;align-items:center;gap:2px">
          <div style="display:flex;gap:2px;align-items:flex-end;height:170px">
            <div style="background:var(--green);height:${(d.in / max * 160) || 2}px;width:14px;border-radius:2px 2px 0 0;min-height:2px" title="In: ${d.in}"></div>
            <div style="background:var(--red);height:${(d.out / max * 160) || 2}px;width:14px;border-radius:2px 2px 0 0;min-height:2px" title="Out: ${d.out}"></div>
          </div>
          <div style="font-size:9px;color:#888;writing-mode:vertical-rl;height:40px">${d.date.slice(5)}</div>
        </div>`).join('')}
    </div>`;
}

async function migrateJournalAccounts() {
  if (!confirm('Migrate old journal entries to add account types?')) return;
  const r = await fetch(API + '/money/migrate-accounts', { method: 'POST', headers: H });
  const d = await r.json();
  if (d.ok) {
    toast(`✅ Migrated ${d.updated} entries`);
    setTimeout(() => loadMoney(), 1000);
  } else {
    toast('❌ ' + d.error, 'error');
  }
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
  if (!data.amount || data.amount <= 0) return alert('Enter valid amount');
  if (data.fromAccount === data.toAccount) return alert('From and To must be different');
  const r = await fetch(API + '/money/transfer', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const d = await r.json();
  if (d.ok) { toast('✅ Transfer recorded'); closeModal('transferModal'); loadMoney(); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

function openCapitalModal(type) {
  document.getElementById('cap_type').value = type;
  document.getElementById('capitalTitle').textContent = type === 'capital' ? '💰 Add Capital' : '➖ Owner Drawing';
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
  if (!data.amount || data.amount <= 0) return alert('Enter valid amount');
  const r = await fetch(API + '/money/capital', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const d = await r.json();
  if (d.ok) { toast('✅ Recorded'); closeModal('capitalModal'); loadMoney(); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

async function loadTrialBalance() {
  try {
    const tb = await fetch(API + '/money/trial-balance', { headers: H }).then(r => r.json());
    const box = document.getElementById('reportBox');
    box.style.display = 'block';
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px">
        <h3 style="margin:0">📋 Trial Balance</h3>
        <button class="btn btn-sm btn-danger" onclick="document.getElementById('reportBox').style.display='none'">✕ Close</button>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Account</th><th>Type</th><th>Debit</th><th>Credit</th></tr></thead>
        <tbody>
          ${tb.accounts.map(a => `
            <tr>
              <td>${a.account}</td><td>${a.type}</td>
              <td>${a.debit > 0 ? 'Rs ' + a.debit.toLocaleString() : '-'}</td>
              <td>${a.credit > 0 ? 'Rs ' + a.credit.toLocaleString() : '-'}</td>
            </tr>`).join('')}
          <tr style="background:var(--dark2);font-weight:bold">
            <td colspan="2">TOTAL</td>
            <td style="color:var(--gold)">Rs ${tb.totalDebit.toLocaleString()}</td>
            <td style="color:var(--gold)">Rs ${tb.totalCredit.toLocaleString()}</td>
          </tr>
        </tbody>
      </table></div>
      <p style="margin-top:10px;color:${tb.balanced ? 'var(--green)' : 'var(--red)'};text-align:center">
        ${tb.balanced ? '✅ Balanced' : '⚠️ Not balanced'}
      </p>
    `;
    box.scrollIntoView({ behavior: 'smooth' });
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function loadPnL() {
  try {
    const p = await fetch(API + '/money/pnl', { headers: H }).then(r => r.json());
    const box = document.getElementById('reportBox');
    box.style.display = 'block';
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px">
        <h3 style="margin:0">📈 Profit & Loss</h3>
        <button class="btn btn-sm btn-danger" onclick="document.getElementById('reportBox').style.display='none'">✕ Close</button>
      </div>
      <div style="padding:20px;font-size:16px;line-height:2.5">
        <div style="display:flex;justify-content:space-between;border-bottom:1px solid #333;padding:10px 0">
          <span>Sales Revenue</span><b style="color:var(--green)">${fmt(p.sales)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;padding:10px 0">
          <span>Less: COGS</span><b style="color:var(--red)">-${fmt(p.cogs)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;border-bottom:2px solid var(--gold);padding:10px 0;font-size:18px">
          <b>Gross Profit</b><b style="color:var(--gold)">${fmt(p.grossProfit)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;padding:10px 0">
          <span>Less: Operating Expenses</span><b style="color:var(--red)">-${fmt(p.expenses)}</b>
        </div>
        <div style="display:flex;justify-content:space-between;border-top:2px solid ${p.netProfit >= 0 ? 'var(--green)' : 'var(--red)'};padding:15px 0;font-size:22px;margin-top:10px">
          <b>NET PROFIT</b><b style="color:${p.netProfit >= 0 ? 'var(--green)' : 'var(--red)'}">${fmt(p.netProfit)}</b>
        </div>
        <div style="margin-top:20px;padding:15px;background:var(--dark2);border-radius:8px;font-size:14px">
          📦 Current Inventory: <b>${fmt(p.inventory)}</b>
        </div>
      </div>
    `;
    box.scrollIntoView({ behavior: 'smooth' });
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

// ============================================================
// JOURNAL — Edit & Delete
// ============================================================
function renderJournal(list) {
  const filterEl = document.getElementById('journalFilter');
  const searchEl = document.getElementById('journalSearch');
  const filter = filterEl ? filterEl.value : 'all';
  const search = searchEl ? (searchEl.value || '').toLowerCase() : '';

  let filtered = list;
  if (filter !== 'all') filtered = filtered.filter(j => j.refType === filter);
  if (search) filtered = filtered.filter(j => (j.description || '').toLowerCase().includes(search));

  if (!filtered.length) {
    document.getElementById('journalTable').innerHTML =
      '<tr><td colspan="6"><div class="empty"><div class="icon">📒</div>No matching entries</div></td></tr>';
    return;
  }

  document.getElementById('journalTable').innerHTML = filtered.map(j => {
    const debit = j.lines.reduce((s, l) => s + (l.debit || 0), 0);
    const credit = j.lines.reduce((s, l) => s + (l.credit || 0), 0);
    const typeBadge = j.refType === 'invoice' ? 'paid'
      : j.refType === 'expense' ? 'pending'
      : j.refType === 'purchase' ? 'delivered'
      : j.refType === 'transfer' ? 'delivered'
      : 'pending';
    return `<tr>
      <td>${new Date(j.date).toLocaleDateString()}</td>
      <td>${j.description || '-'}</td>
      <td><span class="badge badge-${typeBadge}">${j.refType || '-'}</span></td>
      <td>${fmt(debit)}</td>
      <td>${fmt(credit)}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick="viewJournalEntry('${j._id}')" title="View">👁️</button>
        <button class="btn btn-sm" onclick="editJournalEntry('${j._id}')" title="Edit">✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteJournalEntry('${j._id}', '${esc(j.description || 'Entry')}')" title="Delete">🗑️</button>
      </td></tr>`;
  }).join('');
}

async function viewJournalEntry(id) {
  try {
    const j = currentJournalCache.find(x => x._id === id) ||
              DATA.journal.find(x => x._id === id);
    if (!j) {
      // Fetch fresh
      const r = await fetch(API + '/journal', { headers: H });
      const list = await r.json();
      j = list.find(x => x._id === id);
    }
    if (!j) return toast('❌ Entry not found', 'error');

    const lines = j.lines.map(l => `
      <tr>
        <td>${l.account || '-'}</td>
        <td>${l.accountType || '-'}</td>
        <td>${l.debit > 0 ? fmt(l.debit) : '-'}</td>
        <td>${l.credit > 0 ? fmt(l.credit) : '-'}</td>
      </tr>`).join('');

    let box = document.getElementById('journalDetailBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'journalDetailBox';
      box.className = 'panel';
      box.style.display = 'none';
      document.getElementById('page-journal').appendChild(box);
    }
    box.style.display = 'block';
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:15px">
        <h3 style="margin:0">📒 ${j.description || 'Journal Entry'}</h3>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-gold" onclick="editJournalEntry('${j._id}')">✏️ Edit</button>
          <button class="btn btn-sm btn-danger" onclick="deleteJournalEntry('${j._id}', '${esc(j.description || 'Entry')}')">🗑️ Delete</button>
          <button class="btn btn-sm" onclick="document.getElementById('journalDetailBox').style.display='none'">✕ Close</button>
        </div>
      </div>
      <p style="color:var(--gray);margin-bottom:15px">
        Date: ${new Date(j.date).toLocaleString()} | Type: ${j.refType || 'manual'}
      </p>
      <div class="table-wrap"><table>
        <thead><tr><th>Account</th><th>Type</th><th>Debit</th><th>Credit</th></tr></thead>
        <tbody>${lines}</tbody>
      </table></div>
    `;
    box.scrollIntoView({ behavior: 'smooth' });
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function editJournalEntry(id) {
  try {
    let j = currentJournalCache.find(x => x._id === id) ||
            DATA.journal.find(x => x._id === id);
    if (!j) {
      const r = await fetch(API + '/journal', { headers: H });
      const list = await r.json();
      j = list.find(x => x._id === id);
    }
    if (!j) return toast('❌ Entry not found', 'error');

    window.__editingJournalId = id;
    document.getElementById('j_desc').value = j.description || '';
    const rows = document.getElementById('journalRows');
    rows.innerHTML = '';
    (j.lines || []).forEach(l => {
      const row = document.createElement('div');
      row.innerHTML = `
        <input placeholder="Account" class="j-acc" value="${escapeAttr(l.account || '')}">
        <input placeholder="Debit" type="number" class="j-debit" value="${l.debit || ''}">
        <input placeholder="Credit" type="number" class="j-credit" value="${l.credit || ''}">
        <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>
      `;
      rows.appendChild(row);
    });

    document.querySelector('#journalModal h3').textContent = '✏️ Edit Journal Entry';
    document.querySelector('#journalModal .modal-actions .btn:last-child').textContent = 'Update Entry';
    openModal('journalModal');
  } catch (e) { toast('❌ ' + e.message, 'error'); }
}

async function deleteJournalEntry(id, description) {
  if (!confirm(`⚠️ DELETE කරන්නද?\n\n${description}\n\nමේක undo කරන්න බෑ.`)) return;
  try {
    const r = await fetch(API + '/journal/' + id, { method: 'DELETE', headers: H });
    const d = await r.json();
    if (!d.ok) return toast('❌ ' + (d.error || 'Failed'), 'error');
    toast('✅ ' + d.message);
    await refreshAll(true);
    if (currentPage === 'money') loadMoney();
    if (currentPage === 'dash') loadProfitChart();
    // Hide detail box if open
    const box = document.getElementById('journalDetailBox');
    if (box) box.style.display = 'none';
  } catch (e) {
    toast('❌ ' + e.message, 'error');
  }
}

function openJournalModal() {
  window.__editingJournalId = null;
  document.getElementById('j_desc').value = '';
  document.getElementById('journalRows').innerHTML = '';
  addJournalRow();
  addJournalRow();
  document.querySelector('#journalModal h3').textContent = 'Manual Journal Entry';
  document.querySelector('#journalModal .modal-actions .btn:last-child').textContent = 'Save Entry';
  openModal('journalModal');
}

function closeJournalModal() {
  window.__editingJournalId = null;
  document.querySelector('#journalModal h3').textContent = 'Manual Journal Entry';
  document.querySelector('#journalModal .modal-actions .btn:last-child').textContent = 'Save Entry';
  closeModal('journalModal');
}

function addJournalRow() {
  const row = document.createElement('div');
  row.innerHTML = `
    <input placeholder="Account" class="j-acc">
    <input placeholder="Debit" type="number" class="j-debit">
    <input placeholder="Credit" type="number" class="j-credit">
    <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>
  `;
  document.getElementById('journalRows').appendChild(row);
}

async function saveJournal() {
  const lines = [];
  document.querySelectorAll('#journalRows > div').forEach(row => {
    const account = row.querySelector('.j-acc').value.trim();
    const debit = parseFloat(row.querySelector('.j-debit').value) || 0;
    const credit = parseFloat(row.querySelector('.j-credit').value) || 0;
    if (account && (debit > 0 || credit > 0)) lines.push({ account, debit, credit });
  });

  if (!lines.length) return alert('Add at least one line with account + amount');

  const td = lines.reduce((s, l) => s + l.debit, 0);
  const tc = lines.reduce((s, l) => s + l.credit, 0);
  if (Math.abs(td - tc) > 0.01) {
    return alert(`⚠️ Not balanced!\nDebit: ${td}\nCredit: ${tc}\n\nBoth sides must be equal.`);
  }

  const description = document.getElementById('j_desc').value || 'Manual entry';
  const editId = window.__editingJournalId;

  try {
    let r, d;
    if (editId) {
      r = await fetch(API + '/journal/' + editId, {
        method: 'PUT', headers: H,
        body: JSON.stringify({ description, lines })
      });
      d = await r.json();
      if (!d.ok) return toast('❌ ' + (d.error || 'Failed'), 'error');
      toast('✅ Entry updated');
    } else {
      r = await fetch(API + '/journal', {
        method: 'POST', headers: H,
        body: JSON.stringify({ description, lines })
      });
      d = await r.json();
      if (!d.id) return toast('❌ ' + (d.error || 'Failed'), 'error');
      toast('✅ Entry created');
    }

    window.__editingJournalId = null;
    closeJournalModal();
    await refreshAll(true);
    if (currentPage === 'money') loadMoney();
  } catch (e) {
    toast('❌ ' + e.message, 'error');
  }
}

// ============================================================
// EXPENSES
// ============================================================
function renderExpenses(list) {
  if (!list.length) {
    document.getElementById('expTable').innerHTML = '<tr><td colspan="5"><div class="empty"><div class="icon">💰</div>No expenses</div></td></tr>';
    return;
  }
  document.getElementById('expTable').innerHTML = list.map(e => `
    <tr>
      <td>${e.title}</td>
      <td>${fmt(e.amount)}</td>
      <td>${e.category || '-'}</td>
      <td>${new Date(e.createdAt).toLocaleDateString()}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="btn btn-sm btn-gold" onclick='editExpense(${JSON.stringify(e).replace(/'/g, "\\'")})'>✏️</button>
        <button class="btn btn-sm btn-danger" onclick="deleteExpense('${e._id}', '${esc(e.title)}')">🗑️</button>
      </td>
    </tr>`).join('');
}

async function editExpense(e) {
  const title = prompt('Title:', e.title);
  if (title === null) return;
  const amount = prompt('Amount:', e.amount);
  if (amount === null) return;
  const category = prompt('Category:', e.category || '');
  if (category === null) return;
  const r = await fetch(API + '/expenses/' + e._id, {
    method: 'PUT', headers: H,
    body: JSON.stringify({ title, amount: parseFloat(amount) || 0, category })
  });
  const d = await r.json();
  if (d.ok) { toast('✅ Expense updated'); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

async function deleteExpense(id, title) {
  if (!confirmDelete('Expense: ' + title)) return;
  const r = await fetch(API + '/expenses/' + id, { method: 'DELETE', headers: H });
  const d = await r.json();
  if (d.ok) { toast('✅ ' + d.message); refreshAll(true); }
  else toast('❌ ' + d.error, 'error');
}

async function saveExpense() {
  const data = {
    title: document.getElementById('ex_title').value,
    amount: parseFloat(document.getElementById('ex_amount').value) || 0,
    category: document.getElementById('ex_cat').value
  };
  if (!data.title || !data.amount) return alert('Title + amount required');
  await fetch(API + '/expenses', { method: 'POST', headers: H, body: JSON.stringify(data) });
  document.getElementById('ex_title').value = '';
  document.getElementById('ex_amount').value = '';
  document.getElementById('ex_cat').value = '';
  toast('✅ Added');
  refreshAll(true);
}

// ============================================================
// SETTINGS + LOGO
// ============================================================
async function loadSettings() {
  const s = await fetch(API + '/settings').then(r => r.json());
  document.getElementById('st_brand').value = s.brand_name || '';
  document.getElementById('st_wa').value = s.whatsapp || '';
  const logoUrl = s.logo_url || '';
  const preview = document.getElementById('logoPreview');
  const fallback = document.getElementById('logoPreviewFallback');
  if (logoUrl && (logoUrl.startsWith('data:') || logoUrl.startsWith('http'))) {
    preview.src = logoUrl;
    preview.style.display = 'block';
    fallback.style.display = 'none';
    preview.onerror = () => { preview.style.display = 'none'; fallback.style.display = 'block'; };
    document.getElementById('logoUrlText').textContent =
      logoUrl.startsWith('data:')
        ? '✅ Base64 (' + (logoUrl.length / 1024).toFixed(1) + 'KB)'
        : '✅ ' + logoUrl;
  } else {
    preview.style.display = 'none';
    fallback.style.display = 'block';
    document.getElementById('logoUrlText').textContent = logoUrl ? '⚠️ Old path: ' + logoUrl : '❌ No logo';
  }
}

async function uploadLogo() {
  const f = document.getElementById('logoFile').files[0];
  if (!f) return alert('Choose a file first');
  if (f.size > 5 * 1024 * 1024) return alert('File too large (max 5MB)');
  const fd = new FormData();
  fd.append('logo', f);
  const btn = event.target;
  btn.disabled = true;
  btn.textContent = '⏳ Uploading...';
  try {
    const r = await fetch(API + '/upload-logo', { method: 'POST', headers: HA, body: fd });
    const d = await r.json();
    if (d.error) throw new Error(d.error);
    toast('✅ Logo uploaded (' + (d.size / 1024).toFixed(1) + 'KB)');
    setTimeout(() => location.reload(), 1000);
  } catch (e) {
    toast('❌ ' + e.message, 'error');
    btn.disabled = false;
    btn.textContent = '📤 Upload Logo';
  }
}

async function setLogoUrl() {
  const url = document.getElementById('logoUrlInput').value.trim();
  if (!url) return alert('Enter a URL');
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return alert('URL must start with http:// or https://');
  }
  const r = await fetch(API + '/logo-url', { method: 'PUT', headers: H, body: JSON.stringify({ url }) });
  const d = await r.json();
  if (d.ok) { toast('✅ Logo URL set'); setTimeout(() => location.reload(), 1000); }
  else toast('❌ ' + d.error, 'error');
}

async function clearLogo() {
  if (!confirm('Remove logo?')) return;
  const r = await fetch(API + '/logo', { method: 'DELETE', headers: H });
  const d = await r.json();
  if (d.ok) { toast('✅ Logo removed'); setTimeout(() => location.reload(), 1000); }
  else toast('❌ ' + d.error, 'error');
}

async function saveSettings() {
  await fetch(API + '/settings', {
    method: 'PUT', headers: H,
    body: JSON.stringify({
      brand_name: document.getElementById('st_brand').value,
      whatsapp: document.getElementById('st_wa').value
    })
  });
  toast('✅ Settings saved');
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
  const res = await r.json();
  if (res.ok) {
    toast('✅ Password changed');
    document.getElementById('pw_old').value = '';
    document.getElementById('pw_new').value = '';
  } else toast('❌ ' + (res.error || 'Failed'), 'error');
}

// ============================================================
// BOOT
// ============================================================
loadSidebarLogo();
refreshAll(true);
