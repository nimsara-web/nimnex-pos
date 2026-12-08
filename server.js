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
  User, Item, Customer, Invoice, Expense, Setting, Counter
} = require('./models');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

// ============ DB CONNECT ============
async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB connected');

    // seed admin
    const exists = await User.findOne({ username: process.env.ADMIN_USER || 'admin' });
    if (!exists) {
      const hash = await bcrypt.hash(process.env.ADMIN_PASS || 'nimnex123', 10);
      await User.create({ username: process.env.ADMIN_USER || 'admin', password: hash, role: 'admin' });
      console.log('✅ Default admin created');
    }

    // seed settings
    const settings = [
      { key: 'logo_url', value: '/uploads/logo.jpg' },
      { key: 'brand_name', value: 'NIMNEX BRAND' },
      { key: 'whatsapp', value: '0784280074' },
      { key: 'logo_external_url', value: '' }
    ];
    for (const s of settings) {
      await Setting.updateOne({ key: s.key }, { $setOnInsert: s }, { upsert: true });
    }
  } catch (err) {
    console.error('❌ MongoDB connection failed:', err);
    process.exit(1);
  }
}

// ============ AUTH MIDDLEWARE ============
function auth(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// ============ HELPER: Invoice Number ============
async function getNextInvoiceNo() {
  const counter = await Counter.findByIdAndUpdate(
    'invoice',
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return 'NIM-' + String(counter.seq).padStart(6, '0');
}

// ============ LOGIN ============
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username });
    if (!user) return res.status(401).json({ error: 'Invalid login' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid login' });
    const token = jwt.sign(
      { id: user._id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ token, username: user.username });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============ ITEMS ============
app.get('/api/items', auth, async (req, res) => {
  try {
    const items = await Item.find().sort({ createdAt: -1 });
    res.json(items);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/items', auth, async (req, res) => {
  try {
    const item = await Item.create(req.body);
    res.json({ id: item._id });
  } catch (e) {
    if (e.code === 11000) return res.status(400).json({ error: 'Code already exists' });
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/items/:id', auth, async (req, res) => {
  try {
    await Item.findByIdAndUpdate(req.params.id, req.body);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.delete('/api/items/:id', auth, async (req, res) => {
  try {
    await Item.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============ CUSTOMERS ============
app.get('/api/customers', auth, async (req, res) => {
  const list = await Customer.find().sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/customers', auth, async (req, res) => {
  const c = await Customer.create(req.body);
  res.json({ id: c._id });
});

// ============ INVOICES ============
app.get('/api/invoices', auth, async (req, res) => {
  const list = await Invoice.find().sort({ createdAt: -1 }).limit(200);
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
      customer_name, customer_phone, customer_address,
      items, discount, paid, payment_method,
      delivery_address, notes
    } = req.body;

    if (!items || !items.length) return res.status(400).json({ error: 'No items' });

    const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
    const total = subtotal - (discount || 0);
    const balance = total - (paid || 0);
    const invoice_no = await getNextInvoiceNo();

    const invoice = await Invoice.create({
      invoice_no,
      customer_name,
      customer_phone,
      customer_address,
      items: items.map(it => ({
        item_id: it.id,
        item_name: it.name,
        qty: it.qty,
        price: it.price,
        total: it.price * it.qty
      })),
      subtotal, discount: discount || 0, total,
      paid: paid || 0, balance,
      payment_method: payment_method || 'cash',
      status: balance <= 0 ? 'paid' : 'pending',
      delivery_status: 'pending',
      delivery_address: delivery_address || customer_address,
      notes: notes || ''
    });

    // update stock
    for (const it of items) {
      await Item.findByIdAndUpdate(it.id, { $inc: { stock: -it.qty } });
    }

    res.json({ id: invoice._id, invoice_no: invoice.invoice_no });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/invoices/:id/delivery', auth, async (req, res) => {
  await Invoice.findByIdAndUpdate(req.params.id, { delivery_status: req.body.delivery_status });
  res.json({ ok: true });
});

app.put('/api/invoices/:id/payment', auth, async (req, res) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    const newPaid = (inv.paid || 0) + (req.body.paid || 0);
    const balance = inv.total - newPaid;
    inv.paid = newPaid;
    inv.balance = balance;
    inv.status = balance <= 0 ? 'paid' : 'pending';
    await inv.save();
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ============ EXPENSES ============
app.get('/api/expenses', auth, async (req, res) => {
  const list = await Expense.find().sort({ createdAt: -1 });
  res.json(list);
});

app.post('/api/expenses', auth, async (req, res) => {
  const e = await Expense.create(req.body);
  res.json({ id: e._id });
});

// ============ STATS ============
app.get('/api/stats', auth, async (req, res) => {
  try {
    const [
      invCount, salesAgg, balAgg, lowStock, expAgg, pendingDelivery
    ] = await Promise.all([
      Invoice.countDocuments(),
      Invoice.aggregate([{ $group: { _id: null, t: { $sum: '$total' } } }]),
      Invoice.aggregate([{ $group: { _id: null, b: { $sum: '$balance' } } }]),
      Item.countDocuments({ stock: { $lte: 5 } }),
      Expense.aggregate([{ $group: { _id: null, e: { $sum: '$amount' } } }]),
      Invoice.countDocuments({ delivery_status: 'pending' })
    ]);

    const total_sales = salesAgg[0]?.t || 0;
    const total_expenses = expAgg[0]?.e || 0;

    res.json({
      total_invoices: invCount,
      total_sales,
      total_balance: balAgg[0]?.b || 0,
      low_stock: lowStock,
      total_expenses,
      pending_delivery: pendingDelivery,
      profit: total_sales - total_expenses
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ============ SETTINGS / LOGO ============
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, 'logo' + path.extname(file.originalname))
});
const upload = multer({ storage });

// Logo upload — converts to Base64 and saves IN DB (safe on Render!)
app.post('/api/upload-logo', auth, upload.single('logo'), async (req, res) => {
  try {
    const filePath = req.file.path;
    const ext = path.extname(req.file.filename).toLowerCase().replace('.', '') || 'jpeg';
    const data = fs.readFileSync(filePath);
    const base64 = `data:image/${ext};base64,${data.toString('base64')}`;

    // save base64 in settings (survives Render restarts!)
    await Setting.findOneAndUpdate(
      { key: 'logo_url' },
      { value: base64 },
      { upsert: true }
    );

    // delete temp file
    fs.unlinkSync(filePath);

    res.json({ url: 'saved-to-db', message: 'Logo saved as Base64 in MongoDB' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Set external logo URL (Imgur, Cloudinary, etc.)
app.put('/api/logo-url', auth, async (req, res) => {
  await Setting.findOneAndUpdate(
    { key: 'logo_url' },
    { value: req.body.url },
    { upsert: true }
  );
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

// ============ START ============
connectDB().then(() => {
  app.listen(PORT, () => console.log(`✅ NIMNEX POS (MongoDB) running on port ${PORT}`));
});
