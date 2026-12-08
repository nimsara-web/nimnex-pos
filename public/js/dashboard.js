// ============ dashboard.js (MongoDB version) ============
const token = localStorage.getItem('token');
if(!token) location.href='/';
const API = '/api';
const H = {'Content-Type':'application/json','Authorization':'Bearer '+token};

function logout(){ localStorage.removeItem('token'); location.href='/'; }
function closeModal(id){ document.getElementById(id).classList.remove('show'); }
function openModal(id){ document.getElementById(id).classList.add('show'); }

document.getElementById('whoami').textContent = '👤 admin';

function showPage(page, el){
  document.querySelectorAll('[id^="page-"]').forEach(p=>p.style.display='none');
  document.getElementById('page-'+page).style.display='block';
  document.querySelectorAll('.nav a').forEach(a=>a.classList.remove('active'));
  if(el) el.classList.add('active');
  document.getElementById('sidebar').classList.remove('open');
  if(page==='dash') loadDashboard();
  if(page==='invoices') loadInvoices();
  if(page==='items') loadItems();
  if(page==='customers') loadCustomers();
  if(page==='delivery') loadDelivery();
  if(page==='expenses') loadExpenses();
  if(page==='newbill') loadItemSelect();
  if(page==='settings') loadSettings();
}

// ============ DASHBOARD ============
async function loadDashboard(){
  const r = await fetch(API+'/stats',{headers:H});
  const s = await r.json();
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><h4>Total Invoices</h4><div class="val">${s.total_invoices}</div></div>
    <div class="stat-card red"><h4>Total Sales</h4><div class="val red">Rs ${Number(s.total_sales).toLocaleString()}</div></div>
    <div class="stat-card"><h4>Pending Balance</h4><div class="val gold">Rs ${Number(s.total_balance).toLocaleString()}</div></div>
    <div class="stat-card red"><h4>Expenses</h4><div class="val red">Rs ${Number(s.total_expenses).toLocaleString()}</div></div>
    <div class="stat-card"><h4>Net Profit</h4><div class="val gold">Rs ${Number(s.profit).toLocaleString()}</div></div>
    <div class="stat-card"><h4>Low Stock</h4><div class="val red">${s.low_stock}</div></div>
    <div class="stat-card"><h4>Pending Delivery</h4><div class="val gold">${s.pending_delivery}</div></div>
  `;
  const ri = await fetch(API+'/invoices',{headers:H});
  const inv = await ri.json();
  document.getElementById('recentInv').innerHTML = inv.slice(0,5).map(i=>`
    <tr><td>${i.invoice_no}</td><td>${i.customer_name||'-'}</td>
    <td>Rs ${Number(i.total).toLocaleString()}</td>
    <td>Rs ${Number(i.balance).toLocaleString()}</td>
    <td><span class="badge badge-${i.status}">${i.status}</span></td></tr>
  `).join('');
}

// ============ ITEMS ============
let itemsCache = [];
async function loadItems(){
  const r = await fetch(API+'/items',{headers:H});
  itemsCache = await r.json();
  document.getElementById('itemsTable').innerHTML = itemsCache.map(i=>`
    <tr><td>${i.code||'-'}</td><td>${i.name}</td><td>${i.category||'-'}</td>
    <td>Rs ${Number(i.price).toLocaleString()}</td>
    <td style="color:${i.stock<=5?'var(--red)':'#fff'}">${i.stock}</td>
    <td>
      <button class="btn btn-sm btn-gold" onclick='editItem(${JSON.stringify(i).replace(/'/g,"\\'")})'>Edit</button>
      <button class="btn btn-sm btn-danger" onclick="delItem('${i._id}')">Del</button>
    </td></tr>`).join('');
}
function openItemModal(){
  ['itemId','i_code','i_name','i_cat','i_price','i_cost','i_stock'].forEach(id=>document.getElementById(id).value='');
  openModal('itemModal');
}
function editItem(it){
  document.getElementById('itemId').value = it._id;
  document.getElementById('i_code').value = it.code||'';
  document.getElementById('i_name').value = it.name;
  document.getElementById('i_cat').value = it.category||'';
  document.getElementById('i_price').value = it.price;
  document.getElementById('i_cost').value = it.cost||0;
  document.getElementById('i_stock').value = it.stock;
  openModal('itemModal');
}
async function saveItem(){
  const id = document.getElementById('itemId').value;
  const data = {
    code: document.getElementById('i_code').value,
    name: document.getElementById('i_name').value,
    category: document.getElementById('i_cat').value,
    price: parseFloat(document.getElementById('i_price').value)||0,
    cost: parseFloat(document.getElementById('i_cost').value)||0,
    stock: parseInt(document.getElementById('i_stock').value)||0
  };
  const url = id ? API+'/items/'+id : API+'/items';
  const method = id ? 'PUT' : 'POST';
  await fetch(url,{method,headers:H,body:JSON.stringify(data)});
  closeModal('itemModal'); loadItems();
}
async function delItem(id){
  if(!confirm('Delete this item?')) return;
  await fetch(API+'/items/'+id,{method:'DELETE',headers:H});
  loadItems();
}

// ============ CUSTOMERS ============
async function loadCustomers(){
  const r = await fetch(API+'/customers',{headers:H});
  const c = await r.json();
  document.getElementById('custTable').innerHTML = c.map(x=>`
    <tr><td>${x.name}</td><td>${x.phone||'-'}</td><td>${x.address||'-'}</td></tr>`).join('');
}
function openCustModal(){
  ['c_name','c_phone','c_addr'].forEach(id=>document.getElementById(id).value='');
  openModal('custModal');
}
async function saveCustomer(){
  await fetch(API+'/customers',{method:'POST',headers:H,body:JSON.stringify({
    name: document.getElementById('c_name').value,
    phone: document.getElementById('c_phone').value,
    address: document.getElementById('c_addr').value
  })});
  closeModal('custModal'); loadCustomers();
}

// ============ INVOICES ============
async function loadInvoices(){
  const r = await fetch(API+'/invoices',{headers:H});
  const inv = await r.json();
  document.getElementById('invTable').innerHTML = inv.map(i=>`
    <tr><td>${i.invoice_no}</td><td>${i.customer_name||'-'}</td>
    <td>Rs ${Number(i.total).toLocaleString()}</td>
    <td>Rs ${Number(i.paid).toLocaleString()}</td>
    <td>Rs ${Number(i.balance).toLocaleString()}</td>
    <td><span class="badge badge-${i.status}">${i.status}</span></td>
    <td><a href="/invoice.html?id=${i._id}" class="btn btn-sm btn-gold" target="_blank">View</a></td></tr>`).join('');
}

// ============ NEW BILL ============
let billItems = [];
async function loadItemSelect(){
  const r = await fetch(API+'/items',{headers:H});
  const items = await r.json();
  itemsCache = items;
  document.getElementById('itemSelect').innerHTML = items.map(i=>
    `<option value="${i._id}">${i.name} - Rs ${i.price} (stock: ${i.stock})</option>`).join('');
  billItems = [];
  renderBillItems();
}
function addItem(){
  const id = document.getElementById('itemSelect').value;
  const qty = parseInt(document.getElementById('itemQty').value)||1;
  const item = itemsCache.find(i=>i._id===id);
  if(!item) return;
  if(item.stock < qty){ alert('Not enough stock!'); return; }
  const ex = billItems.find(b=>b.id===id);
  if(ex) ex.qty += qty;
  else billItems.push({id:item._id, name:item.name, price:item.price, qty});
  renderBillItems();
}
function removeBillItem(idx){ billItems.splice(idx,1); renderBillItems(); }
function renderBillItems(){
  document.getElementById('billItems').innerHTML = billItems.map((b,i)=>`
    <tr><td>${b.name}</td><td>${b.qty}</td><td>Rs ${b.price}</td>
    <td>Rs ${b.price*b.qty}</td>
    <td><button class="btn btn-sm btn-danger" onclick="removeBillItem(${i})">✕</button></td></tr>`).join('');
  updateTotals();
}
function updateTotals(){
  const sub = billItems.reduce((s,b)=>s+b.price*b.qty,0);
  const disc = parseFloat(document.getElementById('b_discount').value)||0;
  const paid = parseFloat(document.getElementById('b_paid').value)||0;
  const total = sub - disc;
  document.getElementById('sSub').textContent = sub.toFixed(2);
  document.getElementById('sDisc').textContent = disc.toFixed(2);
  document.getElementById('sTotal').textContent = total.toFixed(2);
  document.getElementById('sBal').textContent = (total-paid).toFixed(2);
}
document.addEventListener('input', e=>{
  if(['b_discount','b_paid'].includes(e.target.id)) updateTotals();
});

async function saveInvoice(){
  if(!billItems.length) return alert('Add items first');
  const data = {
    customer_name: document.getElementById('b_cname').value || 'Walk-in Customer',
    customer_phone: document.getElementById('b_cphone').value,
    customer_address: document.getElementById('b_caddr').value,
    delivery_address: document.getElementById('b_daddr').value,
    items: billItems,
    discount: parseFloat(document.getElementById('b_discount').value)||0,
    paid: parseFloat(document.getElementById('b_paid').value)||0,
    payment_method: document.getElementById('b_pmethod').value,
    notes: document.getElementById('b_notes').value
  };
  const r = await fetch(API+'/invoices',{method:'POST',headers:H,body:JSON.stringify(data)});
  const res = await r.json();
  if(res.id){
    alert('✅ Invoice saved: '+res.invoice_no);
    if(confirm('Open invoice for printing?')) window.open('/invoice.html?id='+res.id,'_blank');
    location.reload();
  } else alert('Error: '+res.error);
}

// ============ DELIVERY ============
async function loadDelivery(){
  const r = await fetch(API+'/invoices',{headers:H});
  const inv = await r.json();
  document.getElementById('delTable').innerHTML = inv.map(i=>`
    <tr><td>${i.invoice_no}</td><td>${i.customer_name||'-'}</td>
    <td>${i.delivery_address||'-'}</td>
    <td><span class="badge badge-${i.delivery_status==='delivered'?'delivered':'pending'}">${i.delivery_status}</span></td>
    <td>
      <select onchange="updateDelivery('${i._id}',this.value)" style="padding:6px;background:var(--black);color:#fff;border:1px solid #333;border-radius:6px">
        <option ${i.delivery_status==='pending'?'selected':''}>pending</option>
        <option ${i.delivery_status==='delivered'?'selected':''}>delivered</option>
      </select>
    </td></tr>`).join('');
}
async function updateDelivery(id, val){
  await fetch(API+'/invoices/'+id+'/delivery',{method:'PUT',headers:H,body:JSON.stringify({delivery_status:val})});
  alert('Updated'); loadDelivery();
}

// ============ EXPENSES ============
async function loadExpenses(){
  const r = await fetch(API+'/expenses',{headers:H});
  const ex = await r.json();
  document.getElementById('expTable').innerHTML = ex.map(e=>`
    <tr><td>${e.title}</td><td>Rs ${Number(e.amount).toLocaleString()}</td>
    <td>${e.category||'-'}</td><td>${new Date(e.createdAt).toLocaleDateString()}</td></tr>`).join('');
}
async function saveExpense(){
  await fetch(API+'/expenses',{method:'POST',headers:H,body:JSON.stringify({
    title: document.getElementById('ex_title').value,
    amount: parseFloat(document.getElementById('ex_amount').value)||0,
    category: document.getElementById('ex_cat').value
  })});
  document.getElementById('ex_title').value='';
  document.getElementById('ex_amount').value='';
  document.getElementById('ex_cat').value='';
  loadExpenses();
}

// ============ SETTINGS ============
async function loadSettings(){
  const r = await fetch(API+'/settings');
  const s = await r.json();
  document.getElementById('st_brand').value = s.brand_name||'';
  document.getElementById('st_wa').value = s.whatsapp||'';
  const logo = s.logo_url || '';
  document.getElementById('logoUrlText').textContent =
    logo.startsWith('data:') ? 'Current Logo: Base64 in DB (safe!)' : 'Current Logo URL: '+(logo||'None');
  // logo preview
  const img = document.getElementById('logo');
  if(img && logo) img.src = logo;
}
async function uploadLogo(){
  const f = document.getElementById('logoFile').files[0];
  if(!f) return alert('Choose file');
  const fd = new FormData(); fd.append('logo', f);
  const r = await fetch(API+'/upload-logo',{method:'POST',headers:{'Authorization':'Bearer '+token},body:fd});
  const d = await r.json();
  alert('✅ Logo saved to MongoDB as Base64 — safe from Render restarts!');
  location.reload();
}
async function saveSettings(){
  await fetch(API+'/settings',{method:'PUT',headers:H,body:JSON.stringify({
    brand_name: document.getElementById('st_brand').value,
    whatsapp: document.getElementById('st_wa').value
  })});
  alert('Saved');
}

// boot
loadDashboard();
