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
  User, Item, Customer, Supplier, Area, CustomOrder,
  Purchase, Invoice, Journal, Expense, Setting, Counter
} = require('./models');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));
if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

// ============================================================
// DB CONNECT
// ============================================================
async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB:', mongoose.connection.name);

    const adminUsername = process.env.ADMIN_USER || 'admin';
    const adminPassword = process.env.ADMIN_PASS || 'nimnex123';
    const exists = await User.findOne({ username: adminUsername });
    if (!exists) {
      const hash = await bcrypt.hash(adminPassword, 10);
      await User.create({ username: adminUsername, password: hash, role: 'admin' });
      console.log('✅ Admin created');
    }

        const settings = [
      { key: 'logo_url', value: '' },
      { key: 'brand_name', value: 'NIMNEX BRAND' },
      { key: 'whatsapp', value: '0784280074' },
      { key: 'facebook', value: 'NIMNEX BRAND' },
      { key: 'tiktok', value: 'NIMNEX BRAND' },
      { key: 'instagram', value: 'NIMNEX BRAND' },
      { key: 'website', value: '' },
      { key: 'address', value: '' },
      { key: 'receipt_footer', value: 'Thank you! Come again.' },
      { key: 'pickup_location', value: 'NIMNEX Store' }
    ];
    for (const s of settings) {
      await Setting.updateOne({ key: s.key }, { $setOnInsert: s }, { upsert: true });
    }

    const defaultAreas = ['Colombo', 'Kandy', 'Galle', 'Negombo', 'Other'];
    for (const name of defaultAreas) {
      await Area.updateOne(
        { name },
        { $setOnInsert: { name, deliveryFee: name === 'Colombo' ? 300 : 500 } },
        { upsert: true }
      );
    }

    await Invoice.updateMany(
      { needsDelivery: { $exists: false } },
      { $set: { needsDelivery: false, delivery_status: null, delivery_fee: 0 } }
    );

    console.log('✅ Ready');
  } catch (err) {
    console.error('❌ DB fail:', err);
    process.exit(1);
  }
}

// ============================================================
// HELPERS
// ============================================================
function auth(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try { req.user = jwt.verify(token, process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Invalid token' }); }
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
  lines = lines.map(l => ({ ...l, accountType: l.accountType || detectAccountType(l.account) }));
  return Journal.create({ date, ref, refType, description, lines, createdBy });
}

async function restoreInvoiceStock(inv) {
  for (const it of inv.items || []) {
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
    { $group: {
      _id: { $ifNull: ['$lines.account', 'Unknown'] },
      type: { $first: { $ifNull: ['$lines.accountType', 'other'] } },
      debit: { $sum: '$lines.debit' }, credit: { $sum: '$lines.credit' }
    }}
  ]);
  const balances = {};
  result.forEach(r => {
    const type = r.type || 'other';
    const isDebitNormal = ['cash', 'bank', 'receivable', 'expense', 'cogs', 'inventory'].includes(type);
    const balance = isDebitNormal ? (r.debit - r.credit) : (r.credit - r.debit);
    balances[r._id] = {
      account: r._id, type, debit: r.debit || 0, credit: r.credit || 0,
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
    console.log('🔐 Login:', username);
    if (!username || !password) return res.status(400).json({ error: 'Missing fields' });
    const user = await User.findOne({ username: String(username).trim() });
    if (!user) return res.status(401).json({ error: 'Invalid username or password' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid username or password' });
    const token = jwt.sign({ id: user._id, username: user.username, role: user.role },
      process.env.JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, username: user.username, role: user.role });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/emergency-reset', async (req, res) => {
  try {
    const { secret, newPassword } = req.body;
    if (secret !== 'nimnex-reset-2024') return res.status(403).json({ error: 'Forbidden' });
    const hash = await bcrypt.hash(newPassword, 10);
    const result = await User.findOneAndUpdate(
      { username: process.env.ADMIN_USER || 'admin' },
      { password: hash }, { upsert: true, new: true });
    res.json({ ok: true, message: 'Reset for ' + result.username });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/change-password', auth, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const user = await User.findOne({ username: req.user.username });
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
    if (!data.barcode && data.code) data.barcode = data.code;
    const item = await Item.create(data);
    res.json({ id: item._id });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Code/Barcode exists' });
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
  await Item.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

app.get('/api/items/barcode/:code', auth, async (req, res) => {
  try {
    const item = await Item.findOne({ $or: [{ barcode: req.params.code }, { code: req.params.code }] });
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// CUSTOMERS
// ============================================================
app.get('/api/customers', auth, async (req, res) => {
  res.json(await Customer.find().sort({ createdAt: -1 }));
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
  await Customer.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

app.get('/api/customers/:id/history', auth, async (req, res) => {
  try {
    const invoices = await Invoice.find({ customer_id: req.params.id }).sort({ createdAt: -1 });
    const customOrders = await CustomOrder.find({ customer_id: req.params.id }).sort({ createdAt: -1 });
    const totalSpent = invoices.reduce((s, i) => s + (i.paid || 0), 0);
    const totalDue = invoices.reduce((s, i) => s + (i.balance || 0), 0);
    res.json({
      invoices, customOrders,
      stats: { totalOrders: invoices.length, totalSpent, totalDue, lastOrder: invoices[0]?.createdAt || null }
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// SUPPLIERS
// ============================================================
app.get('/api/suppliers', auth, async (req, res) => {
  res.json(await Supplier.find().sort({ createdAt: -1 }));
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
  await Supplier.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// ============================================================
// AREAS
// ============================================================
app.get('/api/areas', auth, async (req, res) => {
  res.json(await Area.find().sort({ name: 1 }));
});

app.post('/api/areas', auth, async (req, res) => {
  try {
    const area = await Area.create(req.body);
    res.json({ ok: true, id: area._id, area });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Area already exists' });
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/areas/:id', auth, async (req, res) => {
  try {
    const area = await Area.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!area) return res.status(404).json({ error: 'Area not found' });
    res.json({ ok: true, area });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Area name exists' });
    res.status(400).json({ error: e.message });
  }
});

app.patch('/api/areas/:id', auth, async (req, res) => {
  try {
    const updates = {};
    if (req.body.deliveryFee !== undefined) updates.deliveryFee = Number(req.body.deliveryFee) || 0;
    if (req.body.active !== undefined) updates.active = req.body.active === true;
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (!Object.keys(updates).length) return res.status(400).json({ error: 'No fields' });
    const area = await Area.findByIdAndUpdate(req.params.id, updates, { new: true });
    if (!area) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true, area });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/areas/:id', auth, async (req, res) => {
  await Area.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// ============================================================
// CUSTOM ORDERS
// ============================================================
app.get('/api/custom-orders', auth, async (req, res) => {
  res.json(await CustomOrder.find().sort({ createdAt: -1 }));
});
app.post('/api/custom-orders', auth, async (req, res) => {
  try {
    const data = { ...req.body };
    data.order_no = await nextNo('custom_order', 'CUS-');
    const total = (data.qty || 1) * (data.unit_price || 0);
    data.total = total;
    data.balance = total - (data.advance || 0);
    const order = await CustomOrder.create(data);
    res.json({ id: order._id, order_no: order.order_no });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/custom-orders/:id', auth, async (req, res) => {
  try {
    const data = { ...req.body };
    const total = (data.qty || 1) * (data.unit_price || 0);
    data.total = total;
    data.balance = total - (data.advance || 0);
    await CustomOrder.findByIdAndUpdate(req.params.id, data);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/custom-orders/:id', auth, async (req, res) => {
  await CustomOrder.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

const designStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, 'design_' + Date.now() + path.extname(file.originalname))
});
const designUpload = multer({ storage: designStorage, limits: { fileSize: 8 * 1024 * 1024 } });

app.post('/api/custom-orders/:id/design', auth, designUpload.single('design'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file' });
    const data = fs.readFileSync(req.file.path);
    let ext = path.extname(req.file.filename).toLowerCase().replace('.', '') || 'jpeg';
    if (ext === 'jpg') ext = 'jpeg';
    const base64 = `data:image/${ext};base64,${data.toString('base64')}`;
    await CustomOrder.findByIdAndUpdate(req.params.id, { design_url: base64 });
    fs.unlinkSync(req.file.path);
    res.json({ ok: true, size: data.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// PURCHASES
// ============================================================
app.get('/api/purchases', auth, async (req, res) => {
  res.json(await Purchase.find().sort({ createdAt: -1 }));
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
      description: 'Purchase ' + purchase_no,
      lines: [
        { account: 'Inventory', accountType: 'inventory', debit: total, credit: 0 },
        { account: 'Cash', accountType: 'cash', debit: 0, credit: paid || 0 },
        { account: 'Payable - ' + (supplier_name || 'Supplier'), accountType: 'payable', debit: 0, credit: total - (paid || 0) }
      ],
      createdBy: req.user.username
    });

    res.json({ id: purchase._id, purchase_no });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/purchases/:id', auth, async (req, res) => {
  try {
    const pur = await Purchase.findById(req.params.id);
    if (!pur) return res.status(404).json({ error: 'Not found' });
    for (const it of pur.items || []) {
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
    if (pur.supplier_id) {
      await Supplier.findByIdAndUpdate(pur.supplier_id, {
        $inc: { totalPaid: -(pur.paid || 0), totalOwed: -(pur.balance || 0) }
      });
    }
    await Journal.deleteMany({ ref: pur._id.toString() });
    await Purchase.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// INVOICES
// ============================================================
app.get('/api/invoices', auth, async (req, res) => {
  res.json(await Invoice.find().sort({ createdAt: -1 }).limit(500));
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
      items, discount, delivery_fee, delivery_area, paid,
      payment_method, payment_type, needsDelivery,
      delivery_address, delivery_date,
      recipient_name, recipient_phone, recipient_address, recipient_notes,
      pickup_location, pickup_notes,
      notes
    } = req.body;

    if (!items || !items.length) return res.status(400).json({ error: 'No items' });

    const invoiceNeedsDelivery = needsDelivery === true;
    const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
    const totalCost = items.reduce((s, i) => s + ((i.cost || 0) * i.qty), 0);
    const delFee = invoiceNeedsDelivery ? (Number(delivery_fee) || 0) : 0;
    const total = subtotal - (discount || 0) + delFee;
    const balance = total - (paid || 0);
    const profit = total - totalCost - delFee;
    const invoice_no = await nextNo('invoice', 'NIM-');

    const invoice = await Invoice.create({
      invoice_no, customer_id, customer_name, customer_phone, customer_address,
      items: items.map(it => ({
        item_id: it.id, item_name: it.name,
        variantId: it.variantId, size: it.size, color: it.color,
        qty: it.qty, price: it.price, cost: it.cost || 0,
        total: it.price * it.qty,
        needsDelivery: invoiceNeedsDelivery
      })),
      subtotal, discount: discount || 0,
      delivery_fee: delFee,
      delivery_area: invoiceNeedsDelivery ? (delivery_area || '') : '',
      total, paid: paid || 0, balance, totalCost, profit,
      payment_method: payment_method || 'cash',
      payment_type: payment_type || 'pay_now',
      status: balance <= 0 ? 'paid' : 'pending',
      needsDelivery: invoiceNeedsDelivery,
      delivery_status: invoiceNeedsDelivery ? 'pending' : null,
      delivery_address: invoiceNeedsDelivery ? (delivery_address || customer_address) : '',
      delivery_date: invoiceNeedsDelivery ? delivery_date : null,
      recipient_name: invoiceNeedsDelivery ? (recipient_name || customer_name) : '',
      recipient_phone: invoiceNeedsDelivery ? (recipient_phone || customer_phone) : '',
      recipient_address: invoiceNeedsDelivery ? (recipient_address || delivery_address || customer_address) : '',
      recipient_notes: recipient_notes || '',
      pickup_location: !invoiceNeedsDelivery ? (pickup_location || '') : '',
      pickup_notes: !invoiceNeedsDelivery ? (pickup_notes || '') : '',
      notes
    });

    await applyInvoiceStock(items);

    if (customer_id) {
      await Customer.findByIdAndUpdate(customer_id, {
        $inc: { totalSpent: paid || 0, totalOrders: 1 }
      });
    }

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
      items, discount, delivery_fee, delivery_area, paid,
      payment_method, payment_type, needsDelivery,
      delivery_address, delivery_status,
      recipient_name, recipient_phone, recipient_address, recipient_notes,
      pickup_location, pickup_notes,
      notes
    } = req.body;

    if (!items || !items.length) return res.status(400).json({ error: 'No items' });

    const invoiceNeedsDelivery = needsDelivery === true;
    const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
    const totalCost = items.reduce((s, i) => s + ((i.cost || 0) * i.qty), 0);
    const delFee = invoiceNeedsDelivery ? (Number(delivery_fee) || 0) : 0;
    const total = subtotal - (discount || 0) + delFee;
    const balance = total - (paid || 0);
    const profit = total - totalCost - delFee;

    inv.customer_id = customer_id || null;
    inv.customer_name = customer_name;
    inv.customer_phone = customer_phone;
    inv.customer_address = customer_address;
    inv.items = items.map(it => ({
      item_id: it.id, item_name: it.name,
      variantId: it.variantId, size: it.size, color: it.color,
      qty: it.qty, price: it.price, cost: it.cost || 0,
      total: it.price * it.qty,
      needsDelivery: invoiceNeedsDelivery
    }));
    inv.subtotal = subtotal;
    inv.discount = discount || 0;
    inv.delivery_fee = delFee;
    inv.delivery_area = invoiceNeedsDelivery ? (delivery_area || '') : '';
    inv.total = total;
    inv.totalCost = totalCost;
    inv.profit = profit;
    inv.paid = paid || 0;
    inv.balance = balance;
    inv.payment_method = payment_method || 'cash';
    inv.payment_type = payment_type || 'pay_now';
    inv.status = balance <= 0 ? 'paid' : 'pending';
    inv.needsDelivery = invoiceNeedsDelivery;
    inv.delivery_status = invoiceNeedsDelivery ? (delivery_status || 'pending') : null;
    inv.delivery_address = invoiceNeedsDelivery ? (delivery_address || customer_address) : '';
    inv.recipient_name = invoiceNeedsDelivery ? (recipient_name || customer_name) : '';
    inv.recipient_phone = invoiceNeedsDelivery ? (recipient_phone || customer_phone) : '';
    inv.recipient_address = invoiceNeedsDelivery ? (recipient_address || delivery_address || customer_address) : '';
    inv.recipient_notes = recipient_notes || '';
    inv.pickup_location = !invoiceNeedsDelivery ? (pickup_location || '') : '';
    inv.pickup_notes = !invoiceNeedsDelivery ? (pickup_notes || '') : '';
    inv.notes = notes || '';
    await inv.save();

    await applyInvoiceStock(items);

    await postJournal({
      ref: inv._id.toString(), refType: 'invoice',
      description: 'Sale (edited) ' + inv.invoice_no,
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
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/invoices/:id', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    await restoreInvoiceStock(inv);
    await Journal.deleteMany({ ref: inv._id.toString() });
    if (inv.customer_id) {
      await Customer.findByIdAndUpdate(inv.customer_id, {
        $inc: { totalSpent: -(inv.paid || 0), totalOrders: -1 }
      });
    }
    await Invoice.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/invoices/:id/delivery', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    if (!inv.needsDelivery) return res.status(400).json({ error: 'No delivery' });
    await Invoice.findByIdAndUpdate(req.params.id, {
      delivery_status: req.body.delivery_status,
      recipient_name: req.body.recipient_name || inv.recipient_name,
      recipient_phone: req.body.recipient_phone || inv.recipient_phone,
      recipient_address: req.body.recipient_address || inv.recipient_address,
      recipient_notes: req.body.recipient_notes || inv.recipient_notes
    });
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/invoices/:id/delivery-full', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    if (!inv.needsDelivery) return res.status(400).json({ error: 'No delivery' });

    const {
      delivery_status, delivery_area, delivery_fee, delivery_address,
      recipient_name, recipient_phone, recipient_address, recipient_notes
    } = req.body;

    if (delivery_status !== undefined) inv.delivery_status = delivery_status;
    if (delivery_area !== undefined) inv.delivery_area = delivery_area;
    if (delivery_address !== undefined) inv.delivery_address = delivery_address;
    if (recipient_name !== undefined) inv.recipient_name = recipient_name;
    if (recipient_phone !== undefined) inv.recipient_phone = recipient_phone;
    if (recipient_address !== undefined) inv.recipient_address = recipient_address;
    if (recipient_notes !== undefined) inv.recipient_notes = recipient_notes;

    if (delivery_fee !== undefined) {
      const oldFee = inv.delivery_fee || 0;
      const newFee = Number(delivery_fee) || 0;
      const diff = newFee - oldFee;

      inv.delivery_fee = newFee;
      inv.total = (inv.total || 0) + diff;
      inv.balance = (inv.balance || 0) + diff;
      inv.profit = (inv.profit || 0) - diff;
      inv.status = inv.balance <= 0 ? 'paid' : 'pending';

      await Journal.deleteMany({ ref: inv._id.toString() });
      const totalCost = inv.totalCost || 0;
      await postJournal({
        ref: inv._id.toString(), refType: 'invoice',
        description: 'Sale (delivery updated) ' + inv.invoice_no,
        lines: [
          { account: 'Cash', accountType: 'cash', debit: inv.paid || 0, credit: 0 },
          { account: 'Receivable', accountType: 'receivable', debit: inv.total - (inv.paid || 0), credit: 0 },
          { account: 'Sales', accountType: 'sales', debit: 0, credit: inv.total },
          { account: 'COGS', accountType: 'cogs', debit: totalCost, credit: 0 },
          { account: 'Inventory', accountType: 'inventory', debit: 0, credit: totalCost }
        ],
        createdBy: req.user.username
      });
    }

    await inv.save();
    res.json({ ok: true, invoice: inv });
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

    if (inv.customer_id) {
      await Customer.findByIdAndUpdate(inv.customer_id, { $inc: { totalSpent: amount } });
    }

    await postJournal({
      ref: inv._id.toString(), refType: 'invoice',
      description: 'Payment for ' + inv.invoice_no,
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
  res.json(await Expense.find().sort({ createdAt: -1 }));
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
    Object.assign(exp, req.body);
    await exp.save();
    await Journal.deleteMany({ ref: exp._id.toString() });
    await postJournal({
      ref: exp._id.toString(), refType: 'expense',
      description: 'Expense: ' + exp.title,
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
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// JOURNAL
// ============================================================
app.get('/api/journal', auth, async (req, res) => {
  res.json(await Journal.find().sort({ createdAt: -1 }).limit(500));
});

app.post('/api/journal', auth, async (req, res) => {
  try {
    const { date, description, lines } = req.body;
    const td = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const tc = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
    if (Math.abs(td - tc) > 0.01) return res.status(400).json({ error: 'Not balanced' });
    const j = await postJournal({ date: date || new Date(), refType: 'manual', description, lines, createdBy: req.user.username });
    res.json({ id: j._id });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.put('/api/journal/:id', auth, async (req, res) => {
  try {
    const j = await Journal.findById(req.params.id);
    if (!j) return res.status(404).json({ error: 'Not found' });
    const { description, lines } = req.body;
    if (lines && lines.length) {
      const td = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
      const tc = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
      if (Math.abs(td - tc) > 0.01) return res.status(400).json({ error: 'Not balanced' });
      j.lines = lines.map(l => ({
        account: l.account, accountType: l.accountType || detectAccountType(l.account),
        debit: Number(l.debit) || 0, credit: Number(l.credit) || 0
      }));
    }
    if (description !== undefined) j.description = description;
    j.markModified('lines');
    await j.save();
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/journal/:id', auth, async (req, res) => {
  await Journal.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
});

// ============================================================
// MONEY
// ============================================================
app.get('/api/money/balances', auth, async (req, res) => {
  const balances = await getAccountBalances();
  const grouped = {
    cash: { total: 0, accounts: [] }, bank: { total: 0, accounts: [] },
    receivable: { total: 0, accounts: [] }, payable: { total: 0, accounts: [] },
    sales: { total: 0, accounts: [] }, expense: { total: 0, accounts: [] },
    cogs: { total: 0, accounts: [] }, inventory: { total: 0, accounts: [] },
    capital: { total: 0, accounts: [] }, other: { total: 0, accounts: [] }
  };
  Object.values(balances).forEach(b => {
    const type = b.type || 'other';
    if (grouped[type]) { grouped[type].accounts.push(b); grouped[type].total += b.balance; }
    else { grouped.other.accounts.push(b); grouped.other.total += b.balance; }
  });
  Object.keys(grouped).forEach(k => grouped[k].total = Math.round(grouped[k].total * 100) / 100);
  res.json(grouped);
});

app.get('/api/money/summary', auth, async (req, res) => {
  const days = parseInt(req.query.days) || 30;
  const since = new Date(); since.setDate(since.getDate() - days);
  const entries = await Journal.find({ date: { $gte: since } }).sort({ date: -1 });
  let totalIn = 0, totalOut = 0;
  const tx = [];
  entries.forEach(j => {
    j.lines.forEach(line => {
      if (['cash', 'bank'].includes(line.accountType)) {
        totalIn += line.debit || 0;
        totalOut += line.credit || 0;
        if (line.debit > 0 || line.credit > 0) {
          tx.push({
            journalId: j._id.toString(), date: j.date, description: j.description,
            refType: j.refType, account: line.account,
            in: line.debit || 0, out: line.credit || 0
          });
        }
      }
    });
  });
  res.json({
    totalIn: Math.round(totalIn * 100) / 100,
    totalOut: Math.round(totalOut * 100) / 100,
    netFlow: Math.round((totalIn - totalOut) * 100) / 100,
    transactions: tx.slice(0, 100)
  });
});

app.post('/api/money/transfer', auth, async (req, res) => {
  const { fromAccount, toAccount, amount, description } = req.body;
  if (!fromAccount || !toAccount || !amount || amount <= 0) return res.status(400).json({ error: 'Missing' });
  if (fromAccount === toAccount) return res.status(400).json({ error: 'Same' });
  const fromType = fromAccount.toLowerCase().includes('bank') ? 'bank' : 'cash';
  const toType = toAccount.toLowerCase().includes('bank') ? 'bank' : 'cash';
  const journal = await Journal.create({
    date: new Date(), refType: 'transfer',
    description: description || `Transfer ${fromAccount} → ${toAccount}`,
    lines: [
      { account: toAccount, accountType: toType, debit: amount, credit: 0 },
      { account: fromAccount, accountType: fromType, debit: 0, credit: amount }
    ],
    createdBy: req.user.username
  });
  res.json({ ok: true, id: journal._id });
});

app.post('/api/money/capital', auth, async (req, res) => {
  const { type, amount, description } = req.body;
  let lines;
  if (type === 'capital') {
    lines = [
      { account: 'Cash', accountType: 'cash', debit: amount, credit: 0 },
      { account: 'Owner Capital', accountType: 'capital', debit: 0, credit: amount }
    ];
  } else {
    lines = [
      { account: 'Owner Drawings', accountType: 'other', debit: amount, credit: 0 },
      { account: 'Cash', accountType: 'cash', debit: 0, credit: amount }
    ];
  }
  const journal = await Journal.create({
    date: new Date(), refType: type, description: description || type, lines,
    createdBy: req.user.username
  });
  res.json({ ok: true, id: journal._id });
});

app.get('/api/money/trial-balance', auth, async (req, res) => {
  const b = await getAccountBalances();
  const accounts = Object.values(b).map(x => ({
    account: x.account, type: x.type,
    debit: x.normal === 'debit' ? x.balance : 0,
    credit: x.normal === 'credit' ? x.balance : 0
  }));
  const td = accounts.reduce((s, a) => s + a.debit, 0);
  const tc = accounts.reduce((s, a) => s + a.credit, 0);
  res.json({
    accounts, totalDebit: Math.round(td * 100) / 100,
    totalCredit: Math.round(tc * 100) / 100,
    balanced: Math.abs(td - tc) < 0.01
  });
});

app.get('/api/money/pnl', auth, async (req, res) => {
  const b = await getAccountBalances();
  const sales = b['Sales']?.balance || 0;
  const cogs = b['COGS']?.balance || 0;
  const inventory = b['Inventory']?.balance || 0;
  let expenses = 0;
  Object.values(b).forEach(x => { if (x.type === 'expense') expenses += x.balance; });
  const grossProfit = sales - cogs;
  res.json({
    sales: Math.round(sales * 100) / 100,
    cogs: Math.round(cogs * 100) / 100,
    grossProfit: Math.round(grossProfit * 100) / 100,
    expenses: Math.round(expenses * 100) / 100,
    netProfit: Math.round((grossProfit - expenses) * 100) / 100,
    inventory: Math.round(inventory * 100) / 100
  });
});

app.get('/api/money/daily-flow', auth, async (req, res) => {
  const days = parseInt(req.query.days) || 30;
  const since = new Date(); since.setDate(since.getDate() - days);
  const data = await Journal.aggregate([
    { $match: { date: { $gte: since } } },
    { $unwind: '$lines' },
    { $match: { 'lines.accountType': { $in: ['cash', 'bank'] } } },
    { $group: {
      _id: { $dateToString: { format: '%Y-%m-%d', date: '$date' } },
      in: { $sum: '$lines.debit' }, out: { $sum: '$lines.credit' }
    }},
    { $sort: { _id: 1 } }
  ]);
  res.json(data.map(d => ({
    date: d._id,
    in: Math.round(d.in * 100) / 100,
    out: Math.round(d.out * 100) / 100,
    net: Math.round((d.in - d.out) * 100) / 100
  })));
});

app.post('/api/money/migrate-accounts', auth, async (req, res) => {
  const all = await Journal.find({});
  let updated = 0;
  for (const j of all) {
    let changed = false;
    j.lines.forEach(line => {
      if (!line.accountType) { line.accountType = detectAccountType(line.account); changed = true; }
    });
    if (changed) { j.markModified('lines'); await j.save(); updated++; }
  }
  res.json({ ok: true, updated });
});

// ============================================================
// REPORTS
// ============================================================
app.get('/api/reports/sales', auth, async (req, res) => {
  const { from, to, groupBy } = req.query;
  const match = {};
  if (from || to) {
    match.createdAt = {};
    if (from) match.createdAt.$gte = new Date(from);
    if (to) match.createdAt.$lte = new Date(to + 'T23:59:59');
  }
  const fmt = groupBy === 'month' ? '%Y-%m' : '%Y-%m-%d';
  const data = await Invoice.aggregate([
    { $match: match },
    { $group: {
      _id: { $dateToString: { format: fmt, date: '$createdAt' } },
      count: { $sum: 1 }, sales: { $sum: '$total' },
      cogs: { $sum: '$totalCost' }, profit: { $sum: '$profit' },
      paid: { $sum: '$paid' }, balance: { $sum: '$balance' }
    }},
    { $sort: { _id: 1 } }
  ]);
  const totals = data.reduce((acc, d) => ({
    count: acc.count + d.count, sales: acc.sales + d.sales,
    profit: acc.profit + d.profit, paid: acc.paid + d.paid, balance: acc.balance + d.balance
  }), { count: 0, sales: 0, profit: 0, paid: 0, balance: 0 });
  res.json({ data, totals });
});

app.get('/api/reports/items', auth, async (req, res) => {
  const data = await Invoice.aggregate([
    { $unwind: '$items' },
    { $group: {
      _id: '$items.item_name', qty: { $sum: '$items.qty' },
      revenue: { $sum: '$items.total' },
      cost: { $sum: { $multiply: ['$items.cost', '$items.qty'] } }
    }},
    { $addFields: { profit: { $subtract: ['$revenue', '$cost'] } } },
    { $sort: { revenue: -1 } }
  ]);
  res.json(data);
});

app.get('/api/reports/customers', auth, async (req, res) => {
  const data = await Invoice.aggregate([
    { $match: { customer_id: { $exists: true, $ne: null } } },
    { $group: {
      _id: '$customer_id', customer_name: { $first: '$customer_name' },
      orders: { $sum: 1 }, total: { $sum: '$total' },
      paid: { $sum: '$paid' }, balance: { $sum: '$balance' }
    }},
    { $sort: { total: -1 } }, { $limit: 100 }
  ]);
  res.json(data);
});

app.get('/api/reports/categories', auth, async (req, res) => {
  const items = await Item.find();
  const itemMap = {};
  items.forEach(i => itemMap[i.name] = i.category || 'Uncategorized');
  const data = await Invoice.aggregate([
    { $unwind: '$items' },
    { $group: { _id: '$items.item_name', qty: { $sum: '$items.qty' }, revenue: { $sum: '$items.total' } } }
  ]);
  const byCat = {};
  data.forEach(d => {
    const cat = itemMap[d._id] || 'Uncategorized';
    if (!byCat[cat]) byCat[cat] = { category: cat, qty: 0, revenue: 0 };
    byCat[cat].qty += d.qty;
    byCat[cat].revenue += d.revenue;
  });
  res.json(Object.values(byCat).sort((a, b) => b.revenue - a.revenue));
});

app.get('/api/reports/stock', auth, async (req, res) => {
  const items = await Item.find().sort({ stock: 1 });
  const totalValue = items.reduce((s, i) => s + (i.stock * (i.cost || 0)), 0);
  const lowStock = items.filter(i => i.stock <= (i.lowStockThreshold || 5));
  res.json({ items, totalValue, lowStockCount: lowStock.length, totalItems: items.length });
});

// ============================================================
// BACKUP
// ============================================================
app.get('/api/backup/export', auth, async (req, res) => {
  const data = {
    exported_at: new Date().toISOString(),
    version: '4.4',
    data: {
      items: await Item.find().lean(),
      customers: await Customer.find().lean(),
      suppliers: await Supplier.find().lean(),
      areas: await Area.find().lean(),
      customOrders: await CustomOrder.find().lean(),
      purchases: await Purchase.find().lean(),
      invoices: await Invoice.find().lean(),
      expenses: await Expense.find().lean(),
      journal: await Journal.find().lean(),
      settings: await Setting.find().lean(),
      counters: await Counter.find().lean()
    }
  };
  res.setHeader('Content-Disposition', `attachment; filename="nimnex-backup-${new Date().toISOString().split('T')[0]}.json"`);
  res.json(data);
});

app.post('/api/backup/restore', auth, async (req, res) => {
  try {
    const { data, mode } = req.body;
    if (!data) return res.status(400).json({ error: 'No data' });
    if (mode === 'replace') {
      await Promise.all([
        Item.deleteMany({}), Customer.deleteMany({}), Supplier.deleteMany({}),
        Area.deleteMany({}), CustomOrder.deleteMany({}), Purchase.deleteMany({}),
        Invoice.deleteMany({}), Expense.deleteMany({}), Journal.deleteMany({}),
        Setting.deleteMany({}), Counter.deleteMany({})
      ]);
    }
    const counts = {};
    const colls = {
      items: Item, customers: Customer, suppliers: Supplier, areas: Area,
      customOrders: CustomOrder, purchases: Purchase, invoices: Invoice,
      expenses: Expense, journal: Journal, settings: Setting, counters: Counter
    };
    for (const [key, Model] of Object.entries(colls)) {
      if (!data[key]?.length) { counts[key] = 0; continue; }
      try {
        await Model.insertMany(data[key], { ordered: false });
        counts[key] = data[key].length;
      } catch (e) { counts[key] = 'partial'; }
    }
    res.json({ ok: true, counts });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// STATS + REFRESH
// ============================================================
app.get('/api/stats', auth, async (req, res) => {
  const [invCount, salesAgg, balAgg, lowStock, cogsAgg, profitAgg, expAgg, pendingDel, supCount, custCount] =
    await Promise.all([
      Invoice.countDocuments(),
      Invoice.aggregate([{ $group: { _id: null, t: { $sum: '$total' } } }]),
      Invoice.aggregate([{ $group: { _id: null, b: { $sum: '$balance' } } }]),
      Item.countDocuments({ stock: { $lte: 5 } }),
      Invoice.aggregate([{ $group: { _id: null, c: { $sum: '$totalCost' } } }]),
      Invoice.aggregate([{ $group: { _id: null, p: { $sum: '$profit' } } }]),
      Expense.aggregate([{ $group: { _id: null, e: { $sum: '$amount' } } }]),
      Invoice.countDocuments({ needsDelivery: true, delivery_status: { $in: ['pending', 'out_for_delivery'] } }),
      Supplier.countDocuments(),
      Customer.countDocuments()
    ]);
  const ts = salesAgg[0]?.t || 0;
  const gp = profitAgg[0]?.p || 0;
  const te = expAgg[0]?.e || 0;
  res.json({
    total_invoices: invCount, total_sales: ts,
    total_balance: balAgg[0]?.b || 0, low_stock: lowStock,
    total_cogs: cogsAgg[0]?.c || 0, gross_profit: gp,
    total_expenses: te, net_profit: gp - te,
    pending_delivery: pendingDel,
    supplier_count: supCount, customer_count: custCount
  });
});

app.get('/api/reports/daily-profit', auth, async (req, res) => {
  const since = new Date(); since.setDate(since.getDate() - 30);
  const data = await Invoice.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: {
      _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
      sales: { $sum: '$total' }, cogs: { $sum: '$totalCost' }, profit: { $sum: '$profit' }
    }},
    { $sort: { _id: 1 } }
  ]);
  res.json(data);
});

app.get('/api/refresh-all', auth, async (req, res) => {
  const [stats, invoices, items, customers, suppliers, areas, customOrders, purchases, expenses, journal] =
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
            Invoice.countDocuments({ needsDelivery: true, delivery_status: { $in: ['pending', 'out_for_delivery'] } })
          ]);
        const ts = salesAgg[0]?.t || 0;
        const gp = profitAgg[0]?.p || 0;
        const te = expAgg[0]?.e || 0;
        return {
          total_invoices: invCount, total_sales: ts,
          total_balance: balAgg[0]?.b || 0, low_stock: lowStock,
          total_cogs: cogsAgg[0]?.c || 0, gross_profit: gp,
          total_expenses: te, net_profit: gp - te,
          pending_delivery: pendingDel,
          supplier_count: await Supplier.countDocuments(),
          customer_count: await Customer.countDocuments()
        };
      })(),
      Invoice.find().sort({ createdAt: -1 }).limit(500),
      Item.find().sort({ createdAt: -1 }).populate('supplier', 'name phone'),
      Customer.find().sort({ createdAt: -1 }),
      Supplier.find().sort({ createdAt: -1 }),
      Area.find().sort({ name: 1 }),
      CustomOrder.find().sort({ createdAt: -1 }),
      Purchase.find().sort({ createdAt: -1 }),
      Expense.find().sort({ createdAt: -1 }),
      Journal.find().sort({ createdAt: -1 }).limit(500)
    ]);
  res.json({ stats, invoices, items, customers, suppliers, areas, customOrders, purchases, expenses, journal });
});

// ============================================================
// SETTINGS
// ============================================================
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, 'logo' + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

app.post('/api/upload-logo', auth, upload.single('logo'), async (req, res) => {
  try {
    const filePath = req.file.path;
    let ext = path.extname(req.file.filename).toLowerCase().replace('.', '') || 'jpeg';
    if (ext === 'jpg') ext = 'jpeg';
    const data = fs.readFileSync(filePath);
    const base64 = `data:image/${ext};base64,${data.toString('base64')}`;
    await Setting.findOneAndUpdate({ key: 'logo_url' }, { value: base64 }, { upsert: true });
    fs.unlinkSync(filePath);
    res.json({ ok: true, size: data.length });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/logo-url', auth, async (req, res) => {
  await Setting.findOneAndUpdate({ key: 'logo_url' }, { value: req.body.url }, { upsert: true });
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
  res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
});

// ============================================================
// START
// ============================================================
connectDB().then(() => {
  app.listen(PORT, () => {
    console.log('==========================================');
    console.log(`✅ NIMNEX POS v4.4 running on port ${PORT}`);
    console.log('==========================================');
  });
});
