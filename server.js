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

// ============================================================
// ============ DB CONNECT (with diagnostics) ============
// ============================================================
async function connectDB() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log('✅ MongoDB connected');
    console.log('   Database:', mongoose.connection.name);
    console.log('   Host:', mongoose.connection.host);

    // ---------- ADMIN USER CHECK ----------
    const adminUsername = process.env.ADMIN_USER || 'admin';
    const adminPassword = process.env.ADMIN_PASS || 'nimnex123';

    console.log('\n🔍 === ADMIN USER CHECK ===');
    console.log('   Expected username:', adminUsername);
    console.log('   Expected password:', adminPassword);

    const userCount = await User.countDocuments();
    console.log('   Total users in DB:', userCount);

    const exists = await User.findOne({ username: adminUsername });

    if (!exists) {
      console.log('   ⚠️ No admin found — creating...');
      const hash = await bcrypt.hash(adminPassword, 10);
      const newUser = await User.create({
        username: adminUsername,
        password: hash,
        role: 'admin'
      });
      console.log('   ✅ Default admin created:', newUser.username);
    } else {
      console.log('   ✅ Admin exists:', exists.username);
      console.log('   Password hash:', exists.password.substring(0, 25) + '...');

      // Test if env password matches DB hash
      const testOk = await bcrypt.compare(adminPassword, exists.password);
      console.log('   Test login with ADMIN_PASS:', testOk ? '✅ MATCH' : '❌ NO MATCH');

      if (!testOk) {
        console.log('   ⚠️ ADMIN_PASS env var does NOT match DB password!');
        console.log('   ⚠️ Use /api/emergency-reset to fix, OR change ADMIN_PASS env var');
      }
    }
    console.log('🔍 === END ADMIN CHECK ===\n');

    // ---------- SETTINGS ----------
    const settings = [
      { key: 'logo_url', value: '/uploads/logo.jpg' },
      { key: 'brand_name', value: 'NIMNEX BRAND' },
      { key: 'whatsapp', value: '0784280074' },
      { key: 'logo_external_url', value: '' }
    ];
    for (const s of settings) {
      await Setting.updateOne({ key: s.key }, { $setOnInsert: s }, { upsert: true });
    }
    console.log('✅ Settings ready\n');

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

// ============================================================
// ============ LOGIN (with detailed logging) ============
// ============================================================
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    console.log('\n🔐 === LOGIN ATTEMPT ===');
    console.log('   Username received:', JSON.stringify(username));
    console.log('   Password received:', password ? '(hidden, length ' + password.length + ')' : 'MISSING');

    if (!username || !password) {
      console.log('   ❌ Missing username or password');
      return res.status(400).json({ error: 'Username and password required' });
    }

    const user = await User.findOne({ username: String(username).trim() });
    console.log('   User found in DB:', user ? 'YES' : 'NO');

    if (!user) {
      console.log('   ❌ No user with username:', username);
      const all = await User.find().select('username');
      console.log('   Available usernames:', all.map(u => u.username));
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const ok = await bcrypt.compare(password, user.password);
    console.log('   Password match:', ok ? '✅ YES' : '❌ NO');

    if (!ok) {
      console.log('   ❌ Wrong password for:', username);
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = jwt.sign(
      { id: user._id, username: user.username },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    console.log('   ✅ LOGIN SUCCESS:', username);
    console.log('🔐 === END LOGIN ===\n');

    res.json({ token, username: user.username });

  } catch (e) {
    console.error('   ❌ Login error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// ============ EMERGENCY PASSWORD RESET ============
// ⚠️ TEMPORARY — remove after first successful login!
// ============================================================
app.post('/api/emergency-reset', async (req, res) => {
  try {
    const { secret, newPassword } = req.body;

    if (secret !== 'nimnex-reset-2024') {
      console.log('❌ Emergency reset: wrong secret');
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (!newPassword || newPassword.length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    const adminUsername = process.env.ADMIN_USER || 'admin';
    const hash = await bcrypt.hash(newPassword, 10);

    const result = await User.findOneAndUpdate(
      { username: adminUsername },
      { password: hash },
      { upsert: true, new: true }
    );

    console.log('🔐 EMERGENCY RESET — password changed for:', result.username);
    res.json({
      ok: true,
      message: 'Password reset for ' + result.username,
      hint: 'Now login with username: ' + result.username + ' and your new password'
    });
  } catch (e) {
    console.error('Emergency reset error:', e);
    res.status(500).json({ error: e.message });
  }
});

// ============================================================
// ============ CHANGE PASSWORD (logged-in users) ============
// ============================================================
app.post('/api/change-password', auth, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 4) {
      return res.status(400).json({ error: 'New password must be at least 4 chars' });
    }

    const user = await User.findOne({ username: req.user.username });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const ok = await bcrypt.compare(oldPassword, user.password);
    if (!ok) return res.status(401).json({ error: 'Old password wrong' });

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    console.log('🔐 Password changed for:', user.username);
    res.json({ ok: true });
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

    await Setting.findOneAndUpdate(
      { key: 'logo_url' },
      { value: base64 },
      { upsert: true }
    );

    fs.unlinkSync(filePath);
    res.json({ url: 'saved-to-db', message: 'Logo saved as Base64 in MongoDB' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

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

// ============================================================
// ============ HEALTH / DEBUG ENDPOINTS ============
// ============================================================
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    time: new Date().toISOString(),
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    dbName: mongoose.connection.name
  });
});

// Debug: list users (REMOVE after deploy!)
app.get('/api/debug/users', async (req, res) => {
  const users = await User.find().select('username role createdAt');
  res.json({ count: users.length, users });
});

// ============ START ============
connectDB().then(() => {
  app.listen(PORT, () => {
    console.log('==========================================');
    console.log(`✅ NIMNEX POS (MongoDB) running on port ${PORT}`);
    console.log('==========================================');
    console.log('⚠️  REMEMBER: Remove /api/emergency-reset and');
    console.log('   /api/debug/users routes after first login!');
    console.log('==========================================\n');
  });
});
