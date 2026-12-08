const token = localStorage.getItem('token');
if (!token) location.href = '/';
const API = '/api';
const H = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token };
const HA = { 'Authorization': 'Bearer ' + token };

function logout() { localStorage.removeItem('token'); location.href = '/'; }
function closeModal(id) { document.getElementById(id).classList.remove('show'); }
function openModal(id) { document.getElementById(id).classList.add('show'); }
document.getElementById('whoami').textContent = '👤 ' + (localStorage.getItem('username') || 'admin');

function showPage(page, el) {
  document.querySelectorAll('[id^="page-"]').forEach(p => p.style.display = 'none');
  document.getElementById('page-' + page).style.display = 'block';
  document.querySelectorAll('.nav a').forEach(a => a.classList.remove('active'));
  if (el) el.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');

  const loaders = {
    dash: loadDashboard, invoices: loadInvoices, items: loadItems,
    customers: loadCustomers, suppliers: loadSuppliers, purchases: loadPurchases,
    delivery: loadDelivery, journal: loadJournal, expenses: loadExpenses,
    settings: loadSettings, newbill: prepareNewBill
  };
  if (loaders[page]) loaders[page]();
}

// ============ DASHBOARD ============
async function loadDashboard() {
  const s = await fetch(API + '/stats', { headers: H }).then(r => r.json());
  const fmt = n => 'Rs ' + Number(n || 0).toLocaleString();
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><h4>Total Invoices</h4><div class="val">${s.total_invoices}</div></div>
    <div class="stat-card red"><h4>Total Sales</h4><div class="val red">${fmt(s.total_sales)}</div></div>
    <div class="stat-card"><h4>Gross Profit</h4><div class="val gold">${fmt(s.gross_profit)}</div></div>
    <div class="stat-card"><h4>Total Expenses</h4><div class="val red">${fmt(s.total_expenses)}</div></div>
    <div class="stat-card"><h4>Net Profit</h4><div class="val gold" style="font-size:22px">${fmt(s.net_profit)}</div></div>
    <div class="stat-card"><h4>Pending Balance</h4><div class="val gold">${fmt(s.total_balance)}</div></div>
    <div class="stat-card"><h4>Low Stock</h4><div class="val red">${s.low_stock}</div></div>
    <div class="stat-card"><h4>Pending Delivery</h4><div class="val gold">${s.pending_delivery}</div></div>
    <div class="stat-card"><h4>Suppliers</h4><div class="val">${s.supplier_count}</div></div>
    <div class="stat-card"><h4>Customers</h4><div class="val">${s.customer_count}</div></div>
  `;

  // Daily profit chart (simple bar chart with divs)
  try {
    const data = await fetch(API + '/reports/daily-profit', { headers: H }).then(r => r.json());
    if (!data.length) { document.getElementById('profitChart').innerHTML = '<p style="color:#888;padding:20px">No data yet</p>'; }
    else {
      const max = Math.max(...data.map(d => d.profit), 1);
      document.getElementById('profitChart').innerHTML = `
        <div style="display:flex;align-items:flex-end;gap:4px;height:100%;padding:10px;overflow-x:auto">
          ${data.map(d => `
            <div style="flex:1;min-width:20px;display:flex;flex-direction:column;align-items:center">
              <div style="background:linear-gradient(180deg,var(--gold),var(--red));height:${(d.profit / max * 200) || 2}px;width:100%;border-radius:4px 4px 0 0;min-height:2px" title="${d._id}: Rs ${d.profit.toLocaleString()}"></div>
              <div style="font-size:9px;color:#888;margin-top:4px;transform:rotate(-45deg);white-space:nowrap">${d._id.slice(5)}</div>
            </div>`).join('')}
        </div>`;
    }
  } catch (e) {}

  const inv = await fetch(API + '/invoices', { headers: H }).then(r => r.json());
  document.getElementById('recentInv').innerHTML = inv.slice(0, 5).map(i => `
    <tr><td>${i.invoice_no}</td><td>${i.customer_name || '-'}</td>
    <td>${fmt(i.total)}</td><td style="color:var(--gold)">${fmt(i.profit)}</td>
    <td>${fmt(i.balance)}</td>
    <td><span class="badge badge-${i.status}">${i.status}</span></td></tr>`).join('');
}

// ============ ITEMS ============
let itemsCache = [], suppliersCache = [];
async function loadItems() {
  itemsCache = await fetch(API + '/items', { headers: H }).then(r => r.json());
  suppliersCache = await fetch(API + '/suppliers', { headers: H }).then(r => r.json());
  document.getElementById('itemsTable').innerHTML = itemsCache.map(i => `
    <tr>
      <td>${i.code || '-'}</td>
      <td>${i.name} ${i.isCustomOrder ? '🎨' : ''}</td>
      <td>${i.category || '-'} ${i.subCategory ? '/ ' + i.subCategory : ''}</td>
      <td>${i.hasVariants ? i.variants.length + ' variants' : '-'}</td>
      <td>Rs ${(i.cost || 0).toLocaleString()}</td>
      <td>Rs ${(i.price || 0).toLocaleString()}</td>
      <td style="color:${i.stock <= (i.lowStockThreshold || 5) ? 'var(--red)' : '#fff'}">${i.stock}</td>
      <td>${i.supplierName || '-'}</td>
      <td>
        <button class="btn btn-sm btn-gold" onclick='editItem(${JSON.stringify(i).replace(/'/g, "\\'")})'>Edit</button>
        <button class="btn btn-sm btn-danger" onclick="delItem('${i._id}')">Del</button>
      </td>
    </tr>`).join('');
}

function toggleVariants() {
  document.getElementById('variantSection').style.display =
    document.getElementById('i_hasvar').checked ? 'block' : 'none';
}

function addVariantRow(size = '', color = '', stock = 0) {
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;margin-bottom:6px';
  row.innerHTML = `
    <input placeholder="Size (S/M/L)" value="${size}" class="v-size" style="flex:1;padding:8px;background:var(--black);border:1px solid #333;color:#fff;border-radius:6px">
    <input placeholder="Colour" value="${color}" class="v-color" style="flex:1;padding:8px;background:var(--black);border:1px solid #333;color:#fff;border-radius:6px">
    <input placeholder="Stock" type="number" value="${stock}" class="v-stock" style="width:80px;padding:8px;background:var(--black);border:1px solid #333;color:#fff;border-radius:6px">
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

  // fill suppliers dropdown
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

  if (it.supplier?._id || it.supplier) {
    document.getElementById('i_supplier').value = it.supplier?._id || it.supplier;
  }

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
    hasVariants: hasVar,
    variants,
    supplier: supplierId || null,
    supplierName,
    isCustomOrder: document.getElementById('i_custom').checked
  };

  const url = id ? API + '/items/' + id : API + '/items';
  const method = id ? 'PUT' : 'POST';
  const r = await fetch(url, { method, headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);
  closeModal('itemModal');
  loadItems();
}

async function delItem(id) {
  if (!confirm('Delete?')) return;
  await fetch(API + '/items/' + id, { method: 'DELETE', headers: H });
  loadItems();
}

// ============ CUSTOMERS ============
let customersCache = [];
async function loadCustomers() {
  customersCache = await fetch(API + '/customers', { headers: H }).then(r => r.json());
  document.getElementById('custTable').innerHTML = customersCache.map(c => `
    <tr><td>${c.name}</td><td>${c.phone || '-'}</td><td>${c.address || '-'}</td>
    <td><button class="btn btn-sm btn-gold" onclick='editCustomer(${JSON.stringify(c).replace(/'/g, "\\'")})'>Edit</button></td>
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
  loadCustomers();
}

// ============ SUPPLIERS ============
async function loadSuppliers() {
  suppliersCache = await fetch(API + '/suppliers', { headers: H }).then(r => r.json());
  document.getElementById('supTable').innerHTML = suppliersCache.map(s => `
    <tr><td>${s.name}</td><td>${s.company || '-'}</td><td>${s.phone || '-'}</td>
    <td>Rs ${(s.totalPaid || 0).toLocaleString()}</td>
    <td style="color:var(--red)">Rs ${(s.totalOwed || 0).toLocaleString()}</td>
    <td>
      <button class="btn btn-sm btn-gold" onclick='editSupplier(${JSON.stringify(s).replace(/'/g, "\\'")})'>Edit</button>
      <button class="btn btn-sm btn-danger" onclick="delSupplier('${s._id}')">Del</button>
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
  loadSuppliers();
}

async function delSupplier(id) {
  if (!confirm('Delete?')) return;
  await fetch(API + '/suppliers/' + id, { method: 'DELETE', headers: H });
  loadSuppliers();
}

// ============ PURCHASES ============
let purchaseItems = [];
async function loadPurchases() {
  const list = await fetch(API + '/purchases', { headers: H }).then(r => r.json());
  document.getElementById('purTable').innerHTML = list.map(p => `
    <tr><td>${p.purchase_no}</td><td>${p.supplier_name || '-'}</td>
    <td>Rs ${(p.total || 0).toLocaleString()}</td>
    <td>Rs ${(p.paid || 0).toLocaleString()}</td>
    <td style="color:var(--red)">Rs ${(p.balance || 0).toLocaleString()}</td>
    <td>${new Date(p.createdAt).toLocaleDateString()}</td></tr>`).join('');
}

async function openPurchaseModal() {
  purchaseItems = [];
  itemsCache = await fetch(API + '/items', { headers: H }).then(r => r.json());
  suppliersCache = await fetch(API + '/suppliers', { headers: H }).then(r => r.json());

  document.getElementById('p_supplier').innerHTML =
    '<option value="">-- Select Supplier --</option>' +
    suppliersCache.map(s => `<option value="${s._id}">${s.name}</option>`).join('');

  document.getElementById('p_item').innerHTML =
    itemsCache.map(i => `<option value="${i._id}">${i.name}</option>`).join('');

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
    <td><button class="btn btn-sm btn-danger" onclick="purchaseItems.splice(${i},1);renderPurchaseItems()">✕</button></td>
    </tr>`).join('');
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
  const r = await fetch(API + '/purchases', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);
  alert('✅ Purchase ' + res.purchase_no);
  closeModal('purchaseModal');
  loadPurchases();
}

// ============ NEW BILL ============
let billItems = [];
async function prepareNewBill() {
  itemsCache = await fetch(API + '/items', { headers: H }).then(r => r.json());
  customersCache = await fetch(API + '/customers', { headers: H }).then(r => r.json());

  // customer dropdown
  document.getElementById('customerSelect').innerHTML =
    '<option value="">-- Walk-in Customer --</option>' +
    customersCache.map(c => `<option value="${c._id}">${c.name} (${c.phone || 'no phone'})</option>`).join('');

  // item dropdown
  document.getElementById('itemSelect').innerHTML =
    itemsCache.map(i => `<option value="${i._id}">${i.name} - Rs ${i.price}</option>`).join('');

  billItems = [];
  renderBillItems();
  onItemSelect();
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
    <tr><td>${b.name}</td><td>${b.size || '-'}</td><td>${b.color || '-'}</td>
    <td>${b.qty}</td><td>Rs ${b.price}</td><td>Rs ${b.price * b.qty}</td>
    <td><button class="btn btn-sm btn-danger" onclick="removeBillItem(${i})">✕</button></td></tr>`).join('');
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
  if (t === 'pay_now') { paidEl.value = document.getElementById('sTotal').textContent; }
  else if (t === 'cod') { paidEl.value = 0; }
  else if (t === 'credit') { paidEl.value = 0; }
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

  const data = {
    customer_id: document.getElementById('customerSelect').value || null,
    customer_name: document.getElementById('b_cname').value || 'Walk-in Customer',
    customer_phone: document.getElementById('b_cphone').value,
    customer_address: document.getElementById('b_caddr').value,
    delivery_address: document.getElementById('b_daddr').value,
    items: billItems,
    discount: parseFloat(document.getElementById('b_discount').value) || 0,
    paid, payment_method: document.getElementById('b_pmethod').value,
    payment_type: ptype,
    notes: document.getElementById('b_notes').value
  };

  const r = await fetch(API + '/invoices', { method: 'POST', headers: H, body: JSON.stringify(data) });
  const res = await r.json();
  if (res.error) return alert('Error: ' + res.error);

  alert('✅ Invoice ' + res.invoice_no + '\nProfit: Rs ' + res.profit.toLocaleString());
  if (printAfter || confirm('Open invoice for printing?')) {
    window.open('/invoice.html?id=' + res.id, '_blank');
  }
  prepareNewBill();
  document.getElementById('b_paid').value = 0;
  document.getElementById('b_discount').value = 0;
}

// ============ INVOICES ============
async function loadInvoices() {
  const inv = await fetch(API + '/invoices', { headers: H }).then(r => r.json());
  document.getElementById('invTable').innerHTML = inv.map(i => `
    <tr><td>${i.invoice_no}</td><td>${i.customer_name || '-'}</td>
    <td>${i.payment_type || '-'}</td>
    <td>Rs ${(i.total || 0).toLocaleString()}</td>
    <td>Rs ${(i.paid || 0).toLocaleString()}</td>
    <td>Rs ${(i.balance || 0).toLocaleString()}</td>
    <td style="color:var(--gold)">Rs ${(i.profit || 0).toLocaleString()}</td>
    <td><span class="badge badge-${i.status}">${i.status}</span></td>
    <td>
      <a href="/invoice.html?id=${i._id}" target="_blank" class="btn btn-sm btn-gold">View</a>
      ${i.balance > 0 ? `<button class="btn btn-sm" onclick="settlePayment('${i._id}', ${i.balance})">Pay</button>` : ''}
    </td></tr>`).join('');
}

async function settlePayment(id, balance) {
  const amt = prompt('Amount received? (Balance: Rs ' + balance + ')', balance);
  if (!amt) return;
  const r = await fetch(API + '/invoices/' + id + '/payment', {
    method: 'PUT', headers: H, body: JSON.stringify({ paid: parseFloat(amt) })
  });
  if ((await r.json()).ok) { alert('✅ Payment recorded'); loadInvoices(); }
}

// ============ DELIVERY ============
async function loadDelivery() {
  const inv = await fetch(API + '/invoices', { headers: H }).then(r => r.json());
  document.getElementById('delTable').innerHTML = inv.map(i => `
    <tr><td>${i.invoice_no}</td><td>${i.customer_name || '-'}</td>
    <td>${i.delivery_address || '-'}</td>
    <td>${i.payment_type || '-'}</td>
    <td><span class="badge badge-${i.delivery_status === 'delivered' ? 'delivered' : 'pending'}">${i.delivery_status}</span></td>
    <td><select onchange="updateDelivery('${i._id}', this.value)" style="padding:6px;background:var(--black);color:#fff;border:1px solid #333;border-radius:6px">
      <option ${i.delivery_status === 'pending' ? 'selected' : ''}>pending</option>
      <option ${i.delivery_status === 'delivered' ? 'selected' : ''}>delivered</option>
    </select></td></tr>`).join('');
}

async function updateDelivery(id, val) {
  await fetch(API + '/invoices/' + id + '/delivery', { method: 'PUT', headers: H, body: JSON.stringify({ delivery_status: val }) });
  loadDelivery();
}

// ============ JOURNAL ============
async function loadJournal() {
  const list = await fetch(API + '/journal', { headers: H }).then(r => r.json());
  document.getElementById('journalTable').innerHTML = list.map(j => {
    const debit = j.lines.reduce((s, l) => s + (l.debit || 0), 0);
    const credit = j.lines.reduce((s, l) => s + (l.credit || 0), 0);
    return `<tr><td>${new Date(j.date).toLocaleDateString()}</td>
      <td>${j.description || '-'}</td><td>${j.refType || '-'}</td>
      <td>Rs ${debit.toLocaleString()}</td><td>Rs ${credit.toLocaleString()}</td></tr>`;
  }).join('');
}

function openJournalModal() {
  document.getElementById('j_desc').value = '';
  document.getElementById('journalRows').innerHTML = '';
  addJournalRow(); addJournalRow();
  openModal('journalModal');
}

function addJournalRow() {
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;margin-bottom:6px';
  row.innerHTML = `
    <input placeholder="Account" class="j-acc" style="flex:2;padding:8px;background:var(--black);border:1px solid #333;color:#fff;border-radius:6px">
    <input placeholder="Debit" type="number" class="j-debit" style="width:100px;padding:8px;background:var(--black);border:1px solid #333;color:#fff;border-radius:6px">
    <input placeholder="Credit" type="number" class="j-credit" style="width:100px;padding:8px;background:var(--black);border:1px solid #333;color:#fff;border-radius:6px">
    <button class="btn btn-sm btn-danger" onclick="this.parentElement.remove()">✕</button>
  `;
  document.getElementById('journalRows').appendChild(row);
}

async function saveJournal() {
  const lines = [];
  document.querySelectorAll('#journalRows > div').forEach(row => {
    const account = row.querySelector('.j-acc').value;
    const debit = parseFloat(row.querySelector('.j-debit').value) || 0;
    const credit = parseFloat(row.querySelector('.j-credit').value) || 0;
    if (account) lines.push({ account, debit, credit });
  });
  if (!lines.length) return alert('Add lines');
  const r = await fetch(API + '/journal', {
    method: 'POST', headers: H,
    body: JSON.stringify({ description: document.getElementById('j_desc').value, lines })
  });
  if ((await r.json()).id) { alert('✅ Entry saved'); closeModal('journalModal'); loadJournal(); }
}

// ============ EXPENSES ============
async function loadExpenses() {
  const list = await fetch(API + '/expenses', { headers: H }).then(r => r.json());
  document.getElementById('expTable').innerHTML = list.map(e => `
    <tr><td>${e.title}</td><td>Rs ${(e.amount || 0).toLocaleString()}</td>
    <td>${e.category || '-'}</td><td>${new Date(e.createdAt).toLocaleDateString()}</td></tr>`).join('');
}

async function saveExpense() {
  const data = {
    title: document.getElementById('ex_title').value,
    amount: parseFloat(document.getElementById('ex_amount').value) || 0,
    category: document.getElementById('ex_cat').value
  };
  await fetch(API + '/expenses', { method: 'POST', headers: H, body: JSON.stringify(data) });
  document.getElementById('ex_title').value = '';
  document.getElementById('ex_amount').value = '';
  document.getElementById('ex_cat').value = '';
  loadExpenses();
}

// ============ SETTINGS ============
async function loadSettings() {
  const s = await fetch(API + '/settings').then(r => r.json());
  document.getElementById('st_brand').value = s.brand_name || '';
  document.getElementById('st_wa').value = s.whatsapp || '';
  document.getElementById('logoUrlText').textContent =
    (s.logo_url || '').startsWith('data:') ? 'Current logo: Base64 (safe)' : 'Logo: ' + (s.logo_url || 'none');
}

async function uploadLogo() {
  const f = document.getElementById('logoFile').files[0];
  if (!f) return alert('Choose file');
  const fd = new FormData();
  fd.append('logo', f);
  const r = await fetch(API + '/upload-logo', { method: 'POST', headers: HA, body: fd });
  alert('✅ Logo uploaded');
  location.reload();
}

async function saveSettings() {
  await fetch(API + '/settings', {
    method: 'PUT', headers: H,
    body: JSON.stringify({
      brand_name: document.getElementById('st_brand').value,
      whatsapp: document.getElementById('st_wa').value
    })
  });
  alert('Saved');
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
  if (res.ok) { alert('✅ Password changed'); document.getElementById('pw_old').value = ''; document.getElementById('pw_new').value = ''; }
  else alert('❌ ' + (res.error || 'Failed'));
}

// boot
loadDashboard();
