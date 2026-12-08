require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

const {
  User, Item, Customer, Supplier, Purchase, Invoice, Journal, Expense, Setting, Counter
} = require('./models');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));
if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

// ============================================================
// DB CONNECT + MIGRATIONS
// ============================================================
async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB connected:', mongoose.connection.name);

    const adminUsername = process.env.ADMIN_USER || 'admin';
    const adminPassword = process.env.ADMIN_PASS || 'nimnex123';
    const exists = await User.findOne({ username: adminUsername });

    if (!exists) {
      const hash = await bcrypt.hash(adminPassword, 10);
      await User.create({ username: adminUsername, password: hash, role: 'admin' });
      console.log('✅ Default admin created:', adminUsername);
    } else {
      const ok = await bcrypt.compare(adminPassword, exists.password);
      console.log('   Admin password match:', ok ? '✅ YES' : '❌ NO');
    }

    const settings = [
      { key: 'logo_url', value: '' },
      { key: 'brand_name', value: 'NIMNEX BRAND' },
      { key: 'whatsapp', value: '0784280074' }
    ];
    for (const s of settings) {
      await Setting.updateOne({ key: s.key }, { $setOnInsert: s }, { upsert: true });
    }

    const migResult = await Invoice.updateMany(
      { needsDelivery: { $exists: false } },
      { $set: { needsDelivery: false, delivery_status: 'not_required' } }
    );
    if (migResult.modifiedCount > 0) console.log('✅ Migrated', migResult.modifiedCount, 'invoices');

    const oldJournal = await Journal.find({});
    let jMig = 0;
    for (const j of oldJournal) {
      let changed = false;
      j.lines.forEach(line => {
        if (!line.accountType) {
          const a = (line.account || '').toLowerCase();
          if (a.includes('cash')) line.accountType = 'cash';
          else if (a.includes('bank')) line.accountType = 'bank';
          else if (a.includes('receivable')) line.accountType = 'receivable';
          else if (a.includes('payable')) line.accountType = 'payable';
          else if (a.includes('sales')) line.accountType = 'sales';
          else if (a.includes('cogs')) line.accountType = 'cogs';
          else if (a.includes('inventory')) line.accountType = 'inventory';
          else if (a.includes('expense')) line.accountType = 'expense';
          else if (a.includes('capital')) line.accountType = 'capital';
          else line.accountType = 'other';
          changed = true;
        }
      });
      if (changed) {
        j.markModified('lines');
        await j.save();
        jMig++;
      }
    }
    if (jMig > 0) console.log('✅ Migrated', jMig, 'journals');

    console.log('✅ System ready');
  } catch (err) {
    console.error('❌ MongoDB failed:', err);
    process.exit(1);
  }
}

// ============================================================
// HELPERS
// ============================================================
function auth(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Invalid token' }); }
}

async function nextNo(key, prefix) {
  const c = await Counter.findByIdAndUpdate(key, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return prefix + String(c.seq).padStart(6, '0');
}

function detectAccountType(accountName) {
  const a = (accountName || '').toLowerCase();
  if (a.includes('cash')) return 'cash';
  if (a.includes('bank')) return 'bank';
  if (a.includes('receivable')) return 'receivable';
  if (a.includes('payable')) return 'payable';
  if (a.includes('sales')) return 'sales';
  if (a.includes('cogs')) return 'cogs';
  if (a.includes('inventory')) return 'inventory';
  if (a.includes('expense')) return 'expense';
  if (a.includes('capital')) return 'capital';
  return 'other';
}

async function postJournal({ date, ref, refType, description, lines, createdBy }) {
  lines = lines.map(l => ({
    ...l,
    accountType: l.accountType || detectAccountType(l.account)
  }));
  const td = lines.reduce((s, l) => s + (l.debit || 0), 0);
  const tc = lines.reduce((s, l) => s + (l.credit || 0), 0);
  if (Math.abs(td - tc) > 0.01) console.warn('⚠️ Journal unbalanced:', td, 'vs', tc);
  return Journal.create({ date, ref, refType, description, lines, createdBy });
}

async function restoreInvoiceStock(invoice) {
  for (const it of invoice.items || []) {
    const item = await Item.findById(it.item_id);
    if (!item) continue;
    if (it.variantId && item.variants?.id(it.variantId)) {
      const v = item.variants.id(it.variantId);
      v.stock = (v.stock || 0) + it.qty;
      item.stock = (item.stock || 0) + it.qty;
      await item.save();
    } else {
      await Item.findByIdAndUpdate(it.item_id, { $inc: { stock: it.qty } });
    }
  }
}

async function removePurchaseStock(purchase) {
  for (const it of purchase.items || []) {
    const item = await Item.findById(it.item_id);
    if (!item) continue;
    if (it.variantId && item.variants?.id(it.variantId)) {
      const v = item.variants.id(it.variantId);
      v.stock = Math.max(0, (v.stock || 0) - it.qty);
      item.stock = Math.max(0, (item.stock || 0) - it.qty);
      await item.save();
    } else {
      await Item.findByIdAndUpdate(it.item_id, { $inc: { stock: -it.qty } });
    }
  }
}

async function applyInvoiceStock(items) {
  for (const it of items) {
    const item = await Item.findById(it.id);
    if (!item) continue;
    if (it.variantId && item.variants?.id(it.variantId)) {
      const v = item.variants.id(it.variantId);
      v.stock = Math.max(0, (v.stock || 0) - it.qty);
      item.stock = Math.max(0, (item.stock || 0) - it.qty);
      await item.save();
    } else {
      await Item.findByIdAndUpdate(it.id, { $inc: { stock: -it.qty } });
    }
  }
}

async function getAccountBalances() {
  const result = await Journal.aggregate([
    { $unwind: '$lines' },
    {
      $group: {
        _id: { $ifNull: ['$lines.account', 'Unknown'] },
        type: { $first: { $ifNull: ['$lines.accountType', 'other'] } },
        debit: { $sum: '$lines.debit' },
        credit: { $sum: '$lines.credit' }
      }
    }
  ]);

  const balances = {};
  result.forEach(r => {
    const type = r.type || 'other';
    const isDebitNormal = ['cash', 'bank', 'receivable', 'expense', 'cogs', 'inventory'].includes(type);
    const balance = isDebitNormal ? (r.debit - r.credit) : (r.credit - r.debit);
    balances[r._id] = {
      account: r._id, type,
      debit: r.debit || 0, credit: r.credit || 0,
      balance: Math.round(balance * 100) / 100,
      normal: isDebitNormal ? 'debit' : 'credit'
    };
  });
  return balances;
}

// ============================================================
// AUTH
// ============================================================
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    console.log('🔐 Login attempt:', username);
    if (!username || !password) return res.status(400).json({ error: 'Missing fields' });

    const user = await User.findOne({ username: String(username).trim() });
    if (!user) {
      console.log('   ❌ User not found');
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const ok = await bcrypt.compare(password, user.password);
    console.log('   Password match:', ok ? '✅' : '❌');
    if (!ok) return res.status(401).json({ error: 'Invalid username or password' });

    const token = jwt.sign({ id: user._id, username: user.username, role: user.role },
      process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, username: user.username, role: user.role });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/emergency-reset', async (req, res) => {
  try {
    const { secret, newPassword } = req.body;
    if (secret !== 'nimnex-reset-2024') return res.status(403).json({ error: 'Forbidden' });
    if (!newPassword || newPassword.length < 4) return res.status(400).json({ error: 'Too short' });
    const hash = await bcrypt.hash(newPassword, 10);
    const result = await User.findOneAndUpdate(
      { username: process.env.ADMIN_USER || 'admin' },
      { password: hash }, { upsert: true, new: true });
    console.log('🔐 Emergency reset:', result.username);
    res.json({ ok: true, message: 'Password reset for ' + result.username });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/change-password', auth, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const user = await User.findOne({ username: req.user.username });
    if (!user) return res.status(404).json({ error: 'User not found' });
    const ok = await bcrypt.compare(oldPassword, user.password);
    if (!ok) return res.status(401).json({ error: 'Old password wrong' });
    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// ITEMS
// ============================================================
app.get('/api/items', auth, async (req, res) => {
  const items = await Item.find().sort({ createdAt: -1 }).populate('supplier', 'name phone');
  res.json(items);
});

app.post('/api/items', auth, async (req, res) => {
  try {
    const data = { ...req.body };
    if (data.hasVariants && Array.isArray(data.variants)) {
      data.stock = data.variants.reduce((s, v) => s + (v.stock || 0), 0);
    }
    const item = await Item.create(data);
    res.json({ id: item._id });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Code exists' });
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/items/:id', auth, async (req, res) => {
  try {
    const data = { ...req.body };
    if (data.hasVariants && Array.isArray(data.variants)) {
      data.stock = data.variants.reduce((s, v) => s + (v.stock || 0), 0);
    }
    await Item.findByIdAndUpdate(req.params.id, data);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/items/:id', auth, async (req, res) => {
  try {
    await Item.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// CUSTOMERS
// ============================================================
app.get('/api/customers', auth, async (req, res) => {
  const list = await Customer.find().sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/customers', auth, async (req, res) => {
  const c = await Customer.create(req.body);
  res.json({ id: c._id });
});

app.put('/api/customers/:id', auth, async (req, res) => {
  await Customer.findByIdAndUpdate(req.params.id, req.body);
  res.json({ ok: true });
});

app.delete('/api/customers/:id', auth, async (req, res) => {
  try {
    await Customer.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// SUPPLIERS
// ============================================================
app.get('/api/suppliers', auth, async (req, res) => {
  const list = await Supplier.find().sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/suppliers', auth, async (req, res) => {
  const s = await Supplier.create(req.body);
  res.json({ id: s._id });
});

app.put('/api/suppliers/:id', auth, async (req, res) => {
  await Supplier.findByIdAndUpdate(req.params.id, req.body);
  res.json({ ok: true });
});

app.delete('/api/suppliers/:id', auth, async (req, res) => {
  try {
    await Supplier.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// PURCHASES
// ============================================================
app.get('/api/purchases', auth, async (req, res) => {
  const list = await Purchase.find().sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/purchases', auth, async (req, res) => {
  try {
    const { supplier_id, supplier_name, items, paid, payment_method, invoice_ref, notes } = req.body;
    if (!items || !items.length) return res.status(400).json({ error: 'No items' });

    const total = items.reduce((s, i) => s + (i.qty * i.cost), 0);
    const purchase_no = await nextNo('purchase', 'PUR-');

    const purchase = await Purchase.create({
      purchase_no, supplier_id, supplier_name,
      items: items.map(i => ({
        item_id: i.item_id, item_name: i.item_name,
        variantId: i.variantId, size: i.size, color: i.color,
        qty: i.qty, cost: i.cost, total: i.qty * i.cost
      })),
      subtotal: total, total, paid: paid || 0, balance: total - (paid || 0),
      payment_method: payment_method || 'cash', invoice_ref, notes
    });

    for (const it of items) {
      const item = await Item.findById(it.item_id);
      if (!item) continue;
      if (it.variantId && item.variants?.id(it.variantId)) {
        const v = item.variants.id(it.variantId);
        v.stock = (v.stock || 0) + it.qty;
        item.stock = (item.stock || 0) + it.qty;
        await item.save();
      } else {
        await Item.findByIdAndUpdate(it.item_id, { $inc: { stock: it.qty } });
      }
    }

    if (supplier_id) {
      await Supplier.findByIdAndUpdate(supplier_id, {
        $inc: { totalPaid: paid || 0, totalOwed: total - (paid || 0) }
      });
    }

    await postJournal({
      ref: purchase._id.toString(), refType: 'purchase',
      description: 'Stock purchase ' + purchase_no,
      lines: [
        { account: 'Inventory', accountType: 'inventory', debit: total, credit: 0 },
        { account: 'Cash', accountType: 'cash', debit: 0, credit: paid || 0 },
        { account: 'Payable - ' + (supplier_name || 'Supplier'), accountType: 'payable', debit: 0, credit: total - (paid || 0) }
      ],
      createdBy: req.user.username
    });

    res.json({ id: purchase._id, purchase_no });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/purchases/:id', auth, async (req, res) => {
  try {
    const pur = await Purchase.findById(req.params.id);
    if (!pur) return res.status(404).json({ error: 'Not found' });

    await removePurchaseStock(pur);
    if (pur.supplier_id) {
      await Supplier.findByIdAndUpdate(pur.supplier_id, {
        $inc: { totalPaid: -(pur.paid || 0), totalOwed: -(pur.balance || 0) }
      });
    }
    await Journal.deleteMany({ ref: pur._id.toString() });

    const { supplier_id, supplier_name, items, paid, payment_method, invoice_ref, notes } = req.body;
    const total = items.reduce((s, i) => s + (i.qty * i.cost), 0);

    pur.supplier_id = supplier_id;
    pur.supplier_name = supplier_name;
    pur.items = items.map(i => ({
      item_id: i.item_id, item_name: i.item_name,
      variantId: i.variantId, size: i.size, color: i.color,
      qty: i.qty, cost: i.cost, total: i.qty * i.cost
    }));
    pur.subtotal = total;
    pur.total = total;
    pur.paid = paid || 0;
    pur.balance = total - (paid || 0);
    pur.payment_method = payment_method || 'cash';
    pur.invoice_ref = invoice_ref;
    pur.notes = notes;
    await pur.save();

    for (const it of items) {
      const item = await Item.findById(it.item_id);
      if (!item) continue;
      if (it.variantId && item.variants?.id(it.variantId)) {
        const v = item.variants.id(it.variantId);
        v.stock = (v.stock || 0) + it.qty;
        item.stock = (item.stock || 0) + it.qty;
        await item.save();
      } else {
        await Item.findByIdAndUpdate(it.item_id, { $inc: { stock: it.qty } });
      }
    }

    if (supplier_id) {
      await Supplier.findByIdAndUpdate(supplier_id, {
        $inc: { totalPaid: paid || 0, totalOwed: total - (paid || 0) }
      });
    }

    await postJournal({
      ref: pur._id.toString(), refType: 'purchase',
      description: 'Purchase (edited) ' + pur.purchase_no,
      lines: [
        { account: 'Inventory', accountType: 'inventory', debit: total, credit: 0 },
        { account: 'Cash', accountType: 'cash', debit: 0, credit: paid || 0 },
        { account: 'Payable - ' + (supplier_name || 'Supplier'), accountType: 'payable', debit: 0, credit: total - (paid || 0) }
      ],
      createdBy: req.user.username
    });

    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/purchases/:id', auth, async (req, res) => {
  try {
    const pur = await Purchase.findById(req.params.id);
    if (!pur) return res.status(404).json({ error: 'Not found' });

    await removePurchaseStock(pur);
    if (pur.supplier_id) {
      await Supplier.findByIdAndUpdate(pur.supplier_id, {
        $inc: { totalPaid: -(pur.paid || 0), totalOwed: -(pur.balance || 0) }
      });
    }
    await Journal.deleteMany({ ref: pur._id.toString() });
    await Purchase.findByIdAndDelete(req.params.id);
    res.json({ ok: true, message: 'Purchase deleted + stock reduced' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// INVOICES
// ============================================================
app.get('/api/invoices', auth, async (req, res) => {
  const list = await Invoice.find().sort({ createdAt: -1 }).limit(500);
  res.json(list);
});

app.get('/api/invoices/:id', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    res.json(inv);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/invoices', auth, async (req, res) => {
  try {
    const {
      customer_id, customer_name, customer_phone, customer_address,
      items, discount, paid, payment_method, payment_type,
      needsDelivery, delivery_address, delivery_date, notes
    } = req.body;

    if (!items || !items.length) return res.status(400).json({ error: 'No items' });

    const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
    const totalCost = items.reduce((s, i) => s + ((i.cost || 0) * i.qty), 0);
    const total = subtotal - (discount || 0);
    const balance = total - (paid || 0);
    const profit = total - totalCost;
    const invoice_no = await nextNo('invoice', 'NIM-');

    const hasDeliveryItem = items.some(it => it.needsDelivery === true);
    const invoiceNeedsDelivery = needsDelivery === true || hasDeliveryItem;

    const invoice = await Invoice.create({
      invoice_no, customer_id, customer_name, customer_phone, customer_address,
      items: items.map(it => ({
        item_id: it.id, item_name: it.name,
        variantId: it.variantId, size: it.size, color: it.color,
        qty: it.qty, price: it.price, cost: it.cost || 0,
        total: it.price * it.qty,
        needsDelivery: it.needsDelivery === true
      })),
      subtotal, discount: discount || 0, total,
      paid: paid || 0, balance, totalCost, profit,
      payment_method: payment_method || 'cash',
      payment_type: payment_type || 'pay_now',
      status: balance <= 0 ? 'paid' : 'pending',
      needsDelivery: invoiceNeedsDelivery,
      delivery_status: invoiceNeedsDelivery ? 'pending' : 'not_required',
      delivery_address: invoiceNeedsDelivery ? (delivery_address || customer_address) : '',
      delivery_date, notes
    });

    await applyInvoiceStock(items);

    await postJournal({
      ref: invoice._id.toString(), refType: 'invoice',
      description: 'Sale ' + invoice_no + ' to ' + (customer_name || 'Walk-in'),
      lines: [
        { account: 'Cash', accountType: 'cash', debit: paid || 0, credit: 0 },
        { account: 'Receivable', accountType: 'receivable', debit: total - (paid || 0), credit: 0 },
        { account: 'Sales', accountType: 'sales', debit: 0, credit: total },
        { account: 'COGS', accountType: 'cogs', debit: totalCost, credit: 0 },
        { account: 'Inventory', accountType: 'inventory', debit: 0, credit: totalCost }
      ],
      createdBy: req.user.username
    });

    res.json({ id: invoice._id, invoice_no, profit, needsDelivery: invoiceNeedsDelivery });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/invoices/:id', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    await restoreInvoiceStock(inv);
    await Journal.deleteMany({ ref: inv._id.toString() });

    const {
      customer_id, customer_name, customer_phone, customer_address,
      items, discount, paid, payment_method, payment_type,
      needsDelivery, delivery_address, delivery_status, notes
    } = req.body;

    if (!items || !items.length) return res.status(400).json({ error: 'No items' });

    const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
    const totalCost = items.reduce((s, i) => s + ((i.cost || 0) * i.qty), 0);
    const total = subtotal - (discount || 0);
    const balance = total - (paid || 0);
    const profit = total - totalCost;

    const hasDeliveryItem = items.some(it => it.needsDelivery === true);
    const invoiceNeedsDelivery = needsDelivery === true || hasDeliveryItem;

    inv.customer_id = customer_id || null;
    inv.customer_name = customer_name;
    inv.customer_phone = customer_phone;
    inv.customer_address = customer_address;
    inv.items = items.map(it => ({
      item_id: it.id, item_name: it.name,
      variantId: it.variantId, size: it.size, color: it.color,
      qty: it.qty, price: it.price, cost: it.cost || 0,
      total: it.price * it.qty,
      needsDelivery: it.needsDelivery === true
    }));
    inv.subtotal = subtotal;
    inv.discount = discount || 0;
    inv.total = total;
    inv.totalCost = totalCost;
    inv.profit = profit;
    inv.paid = paid || 0;
    inv.balance = balance;
    inv.payment_method = payment_method || 'cash';
    inv.payment_type = payment_type || 'pay_now';
    inv.status = balance <= 0 ? 'paid' : 'pending';
    inv.needsDelivery = invoiceNeedsDelivery;
    inv.delivery_status = invoiceNeedsDelivery
      ? (delivery_status || inv.delivery_status || 'pending')
      : 'not_required';
    inv.delivery_address = invoiceNeedsDelivery ? (delivery_address || customer_address) : '';
    inv.notes = notes || '';
    await inv.save();

    await applyInvoiceStock(items);

    await postJournal({
      ref: inv._id.toString(), refType: 'invoice',
      description: 'Sale (edited) ' + inv.invoice_no + ' to ' + (customer_name || 'Walk-in'),
      lines: [
        { account: 'Cash', accountType: 'cash', debit: paid || 0, credit: 0 },
        { account: 'Receivable', accountType: 'receivable', debit: total - (paid || 0), credit: 0 },
        { account: 'Sales', accountType: 'sales', debit: 0, credit: total },
        { account: 'COGS', accountType: 'cogs', debit: totalCost, credit: 0 },
        { account: 'Inventory', accountType: 'inventory', debit: 0, credit: totalCost }
      ],
      createdBy: req.user.username
    });

    res.json({ ok: true, profit, needsDelivery: invoiceNeedsDelivery });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/invoices/:id', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    await restoreInvoiceStock(inv);
    await Journal.deleteMany({ ref: inv._id.toString() });
    await Invoice.findByIdAndDelete(req.params.id);
    res.json({ ok: true, message: 'Invoice deleted + stock restored' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/invoices/:id/delivery', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    if (!inv.needsDelivery) {
      return res.status(400).json({ error: 'This invoice has no delivery' });
    }
    await Invoice.findByIdAndUpdate(req.params.id, { delivery_status: req.body.delivery_status });
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/invoices/:id/payment', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    const amount = Number(req.body.paid) || 0;
    const newPaid = (inv.paid || 0) + amount;
    const balance = inv.total - newPaid;
    inv.paid = newPaid;
    inv.balance = balance;
    inv.status = balance <= 0 ? 'paid' : 'pending';
    await inv.save();

    await postJournal({
      ref: inv._id.toString(), refType: 'invoice',
      description: 'Payment received for ' + inv.invoice_no,
      lines: [
        { account: 'Cash', accountType: 'cash', debit: amount, credit: 0 },
        { account: 'Receivable', accountType: 'receivable', debit: 0, credit: amount }
      ],
      createdBy: req.user.username
    });

    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// EXPENSES
// ============================================================
app.get('/api/expenses', auth, async (req, res) => {
  const list = await Expense.find().sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/expenses', auth, async (req, res) => {
  try {
    const e = await Expense.create(req.body);
    await postJournal({
      ref: e._id.toString(), refType: 'expense',
      description: 'Expense: ' + e.title,
      lines: [
        { account: 'Expense - ' + (e.category || 'Other'), accountType: 'expense', debit: e.amount, credit: 0 },
        { account: 'Cash', accountType: 'cash', debit: 0, credit: e.amount }
      ],
      createdBy: req.user.username
    });
    res.json({ id: e._id });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/expenses/:id', auth, async (req, res) => {
  try {
    const exp = await Expense.findById(req.params.id);
    if (!exp) return res.status(404).json({ error: 'Not found' });

    Object.assign(exp, req.body);
    await exp.save();

    await Journal.deleteMany({ ref: exp._id.toString() });
    await postJournal({
      ref: exp._id.toString(), refType: 'expense',
      description: 'Expense (edited): ' + exp.title,
      lines: [
        { account: 'Expense - ' + (exp.category || 'Other'), accountType: 'expense', debit: exp.amount, credit: 0 },
        { account: 'Cash', accountType: 'cash', debit: 0, credit: exp.amount }
      ],
      createdBy: req.user.username
    });

    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/expenses/:id', auth, async (req, res) => {
  try {
    const exp = await Expense.findById(req.params.id);
    if (!exp) return res.status(404).json({ error: 'Not found' });

    await Journal.deleteMany({ ref: exp._id.toString() });
    await Expense.findByIdAndDelete(req.params.id);
    res.json({ ok: true, message: 'Expense deleted + journal removed' });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// JOURNAL — with Edit & Delete
// ============================================================
app.get('/api/journal', auth, async (req, res) => {
  const list = await Journal.find().sort({ createdAt: -1 }).limit(500);
  res.json(list);
});

app.post('/api/journal', auth, async (req, res) => {
  try {
    const { date, description, lines } = req.body;
    if (!lines || !lines.length) return res.status(400).json({ error: 'No lines' });

    const td = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const tc = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
    if (Math.abs(td - tc) > 0.01) {
      return res.status(400).json({ error: `Not balanced: Debit ${td} vs Credit ${tc}` });
    }

    const j = await postJournal({
      date: date || new Date(), refType: 'manual',
      description, lines, createdBy: req.user.username
    });
    res.json({ id: j._id });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ✏️ EDIT
app.put('/api/journal/:id', auth, async (req, res) => {
  try {
    const j = await Journal.findById(req.params.id);
    if (!j) return res.status(404).json({ error: 'Entry not found' });

    const { description, lines, date } = req.body;

    if (lines && lines.length) {
      const td = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const tc = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
      if (Math.abs(td - tc) > 0.01) {
        return res.status(400).json({ error: `Not balanced: Debit ${td} vs Credit ${tc}` });
      }

      j.lines = lines.map(l => ({
        account: l.account || 'Unknown',
        accountType: l.accountType || detectAccountType(l.account),
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0
      }));
    }

    if (description !== undefined) j.description = description;
    if (date) j.date = new Date(date);
    j.markModified('lines');
    await j.save();

    console.log('✏️ Journal edited:', j._id);
    res.json({ ok: true, id: j._id });
  } catch (e) {
    console.error('Journal edit error:', e);
    res.status(500).json({ error: e.message });
  }
});

// 🗑️ DELETE
app.delete('/api/journal/:id', auth, async (req, res) => {
  try {
    const j = await Journal.findById(req.params.id);
    if (!j) return res.status(404).json({ error: 'Entry not found' });

    await Journal.findByIdAndDelete(req.params.id);
    console.log('🗑️ Journal deleted:', j._id, '| type:', j.refType);
    res.json({ ok: true, message: 'Entry deleted', refType: j.refType, id: j._id });
  } catch (e) {
    console.error('Journal delete error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// MONEY MANAGEMENT
// ============================================================
app.get('/api/money/balances', auth, async (req, res) => {
  try {
    const balances = await getAccountBalances();
    const grouped = {
      cash: { total: 0, accounts: [] },
      bank: { total: 0, accounts: [] },
      receivable: { total: 0, accounts: [] },
      payable: { total: 0, accounts: [] },
      sales: { total: 0, accounts: [] },
      expense: { total: 0, accounts: [] },
      cogs: { total: 0, accounts: [] },
      inventory: { total: 0, accounts: [] },
      capital: { total: 0, accounts: [] },
      other: { total: 0, accounts: [] }
    };
    Object.values(balances).forEach(b => {
      const type = b.type || 'other';
      if (grouped[type]) {
        grouped[type].accounts.push(b);
        grouped[type].total += b.balance;
      } else {
        grouped.other.accounts.push(b);
        grouped.other.total += b.balance;
      }
    });
    Object.keys(grouped).forEach(k => {
      grouped[k].total = Math.round(grouped[k].total * 100) / 100;
    });
    res.json(grouped);
  } catch (e) {
    console.error('Balances error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/money/summary', auth, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const since = new Date();
    since.setDate(since.getDate() - days);

    const entries = await Journal.find({ date: { $gte: since } }).sort({ date: -1 });
    let totalIn = 0, totalOut = 0;
    const cashTransactions = [];

    entries.forEach(j => {
      j.lines.forEach(line => {
        const isCash = ['cash', 'bank'].includes(line.accountType);
        if (isCash) {
          totalIn += line.debit || 0;
          totalOut += line.credit || 0;
          if (line.debit > 0 || line.credit > 0) {
            cashTransactions.push({
              journalId: j._id.toString(),
              date: j.date,
              description: j.description,
              refType: j.refType,
              account: line.account,
              in: line.debit || 0,
              out: line.credit || 0
            });
          }
        }
      });
    });

    res.json({
      totalIn: Math.round(totalIn * 100) / 100,
      totalOut: Math.round(totalOut * 100) / 100,
      netFlow: Math.round((totalIn - totalOut) * 100) / 100,
      transactions: cashTransactions.slice(0, 100)
    });
  } catch (e) {
    console.error('Summary error:', e);
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/money/transfer', auth, async (req, res) => {
  try {
    const { fromAccount, toAccount, amount, description } = req.body;
    if (!fromAccount || !toAccount || !amount || amount <= 0) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    if (fromAccount === toAccount) {
      return res.status(400).json({ error: 'From and To accounts must be different' });
    }
    const fromType = fromAccount.toLowerCase().includes('bank') ? 'bank' : 'cash';
    const toType = toAccount.toLowerCase().includes('bank') ? 'bank' : 'cash';

    const journal = await Journal.create({
      date: new Date(),
      refType: 'transfer',
      description: description || `Transfer from ${fromAccount} to ${toAccount}`,
      lines: [
        { account: toAccount, accountType: toType, debit: amount, credit: 0 },
        { account: fromAccount, accountType: fromType, debit: 0, credit: amount }
      ],
      createdBy: req.user.username
    });
    res.json({ ok: true, id: journal._id });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/money/capital', auth, async (req, res) => {
  try {
    const { type, amount, description } = req.body;
    if (!type || !amount) return res.status(400).json({ error: 'Missing fields' });

    let lines;
    if (type === 'capital') {
      lines = [
        { account: 'Cash', accountType: 'cash', debit: amount, credit: 0 },
        { account: 'Owner Capital', accountType: 'capital', debit: 0, credit: amount }
      ];
    } else if (type === 'drawing') {
      lines = [
        { account: 'Owner Drawings', accountType: 'other', debit: amount, credit: 0 },
        { account: 'Cash', accountType: 'cash', debit: 0, credit: amount }
      ];
    } else {
      return res.status(400).json({ error: 'Type must be capital or drawing' });
    }

    const journal = await Journal.create({
      date: new Date(),
      refType: type,
      description: description || (type === 'capital' ? 'Owner capital injection' : 'Owner withdrawal'),
      lines,
      createdBy: req.user.username
    });
    res.json({ ok: true, id: journal._id });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.get('/api/money/trial-balance', auth, async (req, res) => {
  try {
    const balances = await getAccountBalances();
    const accounts = Object.values(balances).map(b => ({
      account: b.account,
      type: b.type,
      debit: b.normal === 'debit' ? b.balance : 0,
      credit: b.normal === 'credit' ? b.balance : 0
    }));

    const totalDebit = accounts.reduce((s, a) => s + a.debit, 0);
    const totalCredit = accounts.reduce((s, a) => s + a.credit, 0);

    res.json({
      accounts,
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
      balanced: Math.abs(totalDebit - totalCredit) < 0.01
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/money/pnl', auth, async (req, res) => {
  try {
    const balances = await getAccountBalances();
    const sales = balances['Sales']?.balance || 0;
    const cogs = balances['COGS']?.balance || 0;
    const inventory = balances['Inventory']?.balance || 0;

    let expenses = 0;
    Object.values(balances).forEach(b => {
      if (b.type === 'expense') expenses += b.balance;
    });

    const grossProfit = sales - cogs;
    const netProfit = grossProfit - expenses;

    res.json({
      sales: Math.round(sales * 100) / 100,
      cogs: Math.round(cogs * 100) / 100,
      grossProfit: Math.round(grossProfit * 100) / 100,
      expenses: Math.round(expenses * 100) / 100,
      netProfit: Math.round(netProfit * 100) / 100,
      inventory: Math.round(inventory * 100) / 100
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/money/daily-flow', auth, async (req, res) => {
  try {
    const days = parseInt(req.query.days) || 30;
    const since = new Date();
    since.setDate(since.getDate() - days);

    const data = await Journal.aggregate([
      { $match: { date: { $gte: since } } },
      { $unwind: '$lines' },
      { $match: { 'lines.accountType': { $in: ['cash', 'bank'] } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
          in: { $sum: '$lines.debit' },
          out: { $sum: '$lines.credit' }
        }
      },
      { $sort: { _id: 1 } }
    ]);

    res.json(data.map(d => ({
      date: d._id,
      in: Math.round(d.in * 100) / 100,
      out: Math.round(d.out * 100) / 100,
      net: Math.round((d.in - d.out) * 100) / 100
    })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/money/migrate-accounts', auth, async (req, res) => {
  try {
    const all = await Journal.find({});
    let updated = 0;
    for (const j of all) {
      let changed = false;
      j.lines.forEach(line => {
        if (!line.accountType) {
          line.accountType = detectAccountType(line.account);
          changed = true;
        }
      });
      if (changed) {
        j.markModified('lines');
        await j.save();
        updated++;
      }
    }
    res.json({ ok: true, updated });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// STATS + REPORTS
// ============================================================
app.get('/api/stats', auth, async (req, res) => {
  try {
    const [
      invCount, salesAgg, balAgg, lowStock,
      cogsAgg, profitAgg, expAgg, pendingDelivery,
      supplierCount, customerCount
    ] = await Promise.all([
      Invoice.countDocuments(),
      Invoice.aggregate([{ $group: { _id: null, t: { $sum: '$total' } } }]),
      Invoice.aggregate([{ $group: { _id: null, b: { $sum: '$balance' } } }]),
      Item.countDocuments({ stock: { $lte: 5 } }),
      Invoice.aggregate([{ $group: { _id: null, c: { $sum: '$totalCost' } } }]),
      Invoice.aggregate([{ $group: { _id: null, p: { $sum: '$profit' } } }]),
      Expense.aggregate([{ $group: { _id: null, e: { $sum: '$amount' } } }]),
      Invoice.countDocuments({
        needsDelivery: true,
        delivery_status: { $in: ['pending', 'out_for_delivery'] }
      }),
      Supplier.countDocuments(),
      Customer.countDocuments()
    ]);

    const total_sales = salesAgg[0]?.t || 0;
    const total_cogs = cogsAgg[0]?.c || 0;
    const gross_profit = profitAgg[0]?.p || 0;
    const total_expenses = expAgg[0]?.e || 0;
    const net_profit = gross_profit - total_expenses;

    res.json({
      total_invoices: invCount,
      total_sales,
      total_balance: balAgg[0]?.b || 0,
      low_stock: lowStock,
      total_cogs,
      gross_profit,
      total_expenses,
      net_profit,
      pending_delivery: pendingDelivery,
      supplier_count: supplierCount,
      customer_count: customerCount
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/daily-profit', auth, async (req, res) => {
  try {
    const since = new Date();
    since.setDate(since.getDate() - 30);
    const data = await Invoice.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: {
        _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
        sales: { $sum: '$total' },
        cogs: { $sum: '$totalCost' },
        profit: { $sum: '$profit' }
      }},
      { $sort: { _id: 1 } }
    ]);
    res.json(data);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// GLOBAL REFRESH
// ============================================================
app.get('/api/refresh-all', auth, async (req, res) => {
  try {
    const [stats, invoices, items, customers, suppliers, purchases, expenses, journal] =
      await Promise.all([
        (async () => {
          const [invCount, salesAgg, balAgg, lowStock, cogsAgg, profitAgg, expAgg, pendingDel] =
            await Promise.all([
              Invoice.countDocuments(),
              Invoice.aggregate([{ $group: { _id: null, t: { $sum: '$total' } } }]),
              Invoice.aggregate([{ $group: { _id: null, b: { $sum: '$balance' } } }]),
              Item.countDocuments({ stock: { $lte: 5 } }),
              Invoice.aggregate([{ $group: { _id: null, c: { $sum: '$totalCost' } } }]),
              Invoice.aggregate([{ $group: { _id: null, p: { $sum: '$profit' } } }]),
              Expense.aggregate([{ $group: { _id: null, e: { $sum: '$amount' } } }]),
              Invoice.countDocuments({
                needsDelivery: true,
                delivery_status: { $in: ['pending', 'out_for_delivery'] }
              })
            ]);
          const ts = salesAgg[0]?.t || 0;
          const gp = profitAgg[0]?.p || 0;
          const te = expAgg[0]?.e || 0;
          return {
            total_invoices: invCount,
            total_sales: ts,
            total_balance: balAgg[0]?.b || 0,
            low_stock: lowStock,
            total_cogs: cogsAgg[0]?.c || 0,
            gross_profit: gp,
            total_expenses: te,
            net_profit: gp - te,
            pending_delivery: pendingDel,
            supplier_count: await Supplier.countDocuments(),
            customer_count: await Customer.countDocuments()
          };
        })(),
        Invoice.find().sort({ createdAt: -1 }).limit(500),
        Item.find().sort({ createdAt: -1 }).populate('supplier', 'name phone'),
        Customer.find().sort({ createdAt: -1 }),
        Supplier.find().sort({ createdAt: -1 }),
        Purchase.find().sort({ createdAt: -1 }),
        Expense.find().sort({ createdAt: -1 }),
        Journal.find().sort({ createdAt: -1 }).limit(500)
      ]);

    res.json({ stats, invoices, items, customers, suppliers, purchases, expenses, journal });
  } catch (e) {
    console.error('Refresh error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// SETTINGS / LOGO
// ============================================================
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, 'logo' + path.extname(file.originalname))
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/jpg', 'image/webp', 'image/gif'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Only images allowed'));
  }
});

app.post('/api/upload-logo', auth, upload.single('logo'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file' });

    const filePath = req.file.path;
    let ext = path.extname(req.file.filename).toLowerCase().replace('.', '') || 'jpeg';
    if (ext === 'jpg') ext = 'jpeg';

    const data = fs.readFileSync(filePath);
    if (data.length < 100) {
      fs.unlinkSync(filePath);
      return res.status(400).json({ error: 'File too small' });
    }

    const base64 = `data:image/${ext};base64,${data.toString('base64')}`;
    await Setting.findOneAndUpdate({ key: 'logo_url' }, { value: base64 }, { upsert: true });
    fs.unlinkSync(filePath);

    console.log('✅ Logo uploaded:', (data.length / 1024).toFixed(1), 'KB');
    res.json({ ok: true, size: data.length, type: ext });
  } catch (e) {
    console.error('Logo upload error:', e);
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch {}
    }
    res.status(500).json({ error: e.message });
  }
});

app.put('/api/logo-url', auth, async (req, res) => {
  const url = (req.body.url || '').trim();
  if (!url) return res.status(400).json({ error: 'URL required' });
  await Setting.findOneAndUpdate({ key: 'logo_url' }, { value: url }, { upsert: true });
  res.json({ ok: true });
});

app.delete('/api/logo', auth, async (req, res) => {
  await Setting.findOneAndUpdate({ key: 'logo_url' }, { value: '' }, { upsert: true });
  res.json({ ok: true });
});

app.get('/api/settings', async (req, res) => {
  const list = await Setting.find();
  const s = {};
  list.forEach(r => s[r.key] = r.value);
  res.json(s);
});

app.put('/api/settings', auth, async (req, res) => {
  for (const [k, v] of Object.entries(req.body)) {
    await Setting.findOneAndUpdate({ key: k }, { value: v }, { upsert: true });
  }
  res.json({ ok: true });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true, time: new Date().toISOString(),
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
  });
});

// ============================================================
// START
// ============================================================
connectDB().then(() => {
  app.listen(PORT, () => {
    console.log('==========================================');
    console.log(`✅ NIMNEX POS v3.6 running on port ${PORT}`);
    console.log('==========================================');
  });
});
