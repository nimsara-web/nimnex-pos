require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));
app.use('/uploads', express.static('uploads'));

if (!fs.existsSync('uploads')) fs.mkdirSync('uploads');

// ================= DB =================
const db = new sqlite3.Database('./database.sqlite');

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    role TEXT DEFAULT 'admin'
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE,
    name TEXT,
    category TEXT,
    price REAL,
    cost REAL,
    stock INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    phone TEXT,
    address TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no TEXT UNIQUE,
    customer_id INTEGER,
    customer_name TEXT,
    customer_phone TEXT,
    customer_address TEXT,
    subtotal REAL,
    discount REAL DEFAULT 0,
    total REAL,
    paid REAL DEFAULT 0,
    balance REAL DEFAULT 0,
    payment_method TEXT,
    status TEXT DEFAULT 'pending',
    delivery_status TEXT DEFAULT 'pending',
    delivery_address TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS invoice_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER,
    item_id INTEGER,
    item_name TEXT,
    qty INTEGER,
    price REAL,
    total REAL
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    amount REAL,
    category TEXT,
    date DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )`);

  // default admin
  bcrypt.hash(process.env.ADMIN_PASS || 'nimnex123', 10, (err, hash) => {
    if (!err) {
      db.run(`INSERT OR IGNORE INTO users (username, password, role) VALUES (?, ?, 'admin')`,
        [process.env.ADMIN_USER || 'admin', hash]);
    }
  });

  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('logo_url', '/uploads/logo.jpg')`);
  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('brand_name', 'NIMNEX BRAND')`);
  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('whatsapp', '0784280074')`);
});

// ================= AUTH =================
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

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  db.get('SELECT * FROM users WHERE username = ?', [username], (err, user) => {
    if (err || !user) return res.status(401).json({ error: 'Invalid login' });
    bcrypt.compare(password, user.password, (err, ok) => {
      if (!ok) return res.status(401).json({ error: 'Invalid login' });
      const token = jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, { expiresIn: '7d' });
      res.json({ token, username: user.username });
    });
  });
});

// ================= ITEMS =================
app.get('/api/items', auth, (req, res) => {
  db.all('SELECT * FROM items ORDER BY id DESC', [], (e, rows) => res.json(rows));
});

app.post('/api/items', auth, (req, res) => {
  const { code, name, category, price, cost, stock } = req.body;
  db.run('INSERT INTO items (code, name, category, price, cost, stock) VALUES (?,?,?,?,?,?)',
    [code, name, category, price, cost, stock], function (e) {
      if (e) return res.status(400).json({ error: e.message });
      res.json({ id: this.lastID });
    });
});

app.put('/api/items/:id', auth, (req, res) => {
  const { code, name, category, price, cost, stock } = req.body;
  db.run('UPDATE items SET code=?, name=?, category=?, price=?, cost=?, stock=? WHERE id=?',
    [code, name, category, price, cost, stock, req.params.id], function (e) {
      if (e) return res.status(400).json({ error: e.message });
      res.json({ ok: true });
    });
});

app.delete('/api/items/:id', auth, (req, res) => {
  db.run('DELETE FROM items WHERE id=?', [req.params.id], () => res.json({ ok: true }));
});

// ================= CUSTOMERS =================
app.get('/api/customers', auth, (req, res) => {
  db.all('SELECT * FROM customers ORDER BY id DESC', [], (e, rows) => res.json(rows));
});

app.post('/api/customers', auth, (req, res) => {
  const { name, phone, address } = req.body;
  db.run('INSERT INTO customers (name, phone, address) VALUES (?,?,?)',
    [name, phone, address], function (e) {
      if (e) return res.status(400).json({ error: e.message });
      res.json({ id: this.lastID });
    });
});

// ================= INVOICES =================
app.get('/api/invoices', auth, (req, res) => {
  db.all('SELECT * FROM invoices ORDER BY id DESC', [], (e, rows) => res.json(rows));
});

app.get('/api/invoices/:id', auth, (req, res) => {
  db.get('SELECT * FROM invoices WHERE id=?', [req.params.id], (e, inv) => {
    if (!inv) return res.status(404).json({ error: 'Not found' });
    db.all('SELECT * FROM invoice_items WHERE invoice_id=?', [inv.id], (e2, items) => {
      res.json({ ...inv, items });
    });
  });
});

app.post('/api/invoices', auth, (req, res) => {
  const {
    customer_name, customer_phone, customer_address,
    items, discount, paid, payment_method,
    delivery_address, notes
  } = req.body;

  if (!items || !items.length) return res.status(400).json({ error: 'No items' });

  const subtotal = items.reduce((s, i) => s + (i.price * i.qty), 0);
  const total = subtotal - (discount || 0);
  const balance = total - (paid || 0);
  const invoice_no = 'NIM-' + Date.now().toString().slice(-8);

  db.run(`INSERT INTO invoices 
    (invoice_no, customer_name, customer_phone, customer_address, subtotal, discount, total, paid, balance, payment_method, status, delivery_status, delivery_address, notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [invoice_no, customer_name, customer_phone, customer_address, subtotal, discount || 0, total, paid || 0, balance,
      payment_method || 'cash', balance <= 0 ? 'paid' : 'pending', 'pending', delivery_address || customer_address, notes || ''],
    function (e) {
      if (e) return res.status(400).json({ error: e.message });
      const invId = this.lastID;

      const stmt = db.prepare('INSERT INTO invoice_items (invoice_id, item_id, item_name, qty, price, total) VALUES (?,?,?,?,?,?)');
      items.forEach(it => {
        stmt.run([invId, it.id, it.name, it.qty, it.price, it.price * it.qty]);
        db.run('UPDATE items SET stock = stock - ? WHERE id=?', [it.qty, it.id]);
      });
      stmt.finalize();

      res.json({ id: invId, invoice_no });
    });
});

// Delivery update
app.put('/api/invoices/:id/delivery', auth, (req, res) => {
  const { delivery_status } = req.body;
  db.run('UPDATE invoices SET delivery_status=? WHERE id=?', [delivery_status, req.params.id],
    () => res.json({ ok: true }));
});

// Payment update (balance settle)
app.put('/api/invoices/:id/payment', auth, (req, res) => {
  const { paid } = req.body;
  db.get('SELECT total, paid FROM invoices WHERE id=?', [req.params.id], (e, inv) => {
    if (!inv) return res.status(404).json({ error: 'Not found' });
    const newPaid = (inv.paid || 0) + (paid || 0);
    const balance = inv.total - newPaid;
    db.run('UPDATE invoices SET paid=?, balance=?, status=? WHERE id=?',
      [newPaid, balance, balance <= 0 ? 'paid' : 'pending', req.params.id],
      () => res.json({ ok: true }));
  });
});

// ================= EXPENSES =================
app.get('/api/expenses', auth, (req, res) => {
  db.all('SELECT * FROM expenses ORDER BY id DESC', [], (e, rows) => res.json(rows));
});
app.post('/api/expenses', auth, (req, res) => {
  const { title, amount, category } = req.body;
  db.run('INSERT INTO expenses (title, amount, category) VALUES (?,?,?)',
    [title, amount, category], function () { res.json({ id: this.lastID }); });
});

// ================= DASHBOARD STATS =================
app.get('/api/stats', auth, (req, res) => {
  db.get('SELECT COUNT(*) c FROM invoices', [], (e, r1) => {
    db.get('SELECT IFNULL(SUM(total),0) t FROM invoices', [], (e, r2) => {
      db.get('SELECT IFNULL(SUM(balance),0) b FROM invoices', [], (e, r3) => {
        db.get('SELECT COUNT(*) c FROM items WHERE stock <= 5', [], (e, r4) => {
          db.get('SELECT IFNULL(SUM(amount),0) ex FROM expenses', [], (e, r5) => {
            db.get('SELECT COUNT(*) c FROM invoices WHERE delivery_status="pending"', [], (e, r6) => {
              res.json({
                total_invoices: r1?.c || 0,
                total_sales: r2?.t || 0,
                total_balance: r3?.b || 0,
                low_stock: r4?.c || 0,
                total_expenses: r5?.ex || 0,
                pending_delivery: r6?.c || 0,
                profit: (r2?.t || 0) - (r5?.ex || 0)
              });
            });
          });
        });
      });
    });
  });
});

// ================= SETTINGS / LOGO =================
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, 'logo' + path.extname(file.originalname))
});
const upload = multer({ storage });

app.post('/api/upload-logo', auth, upload.single('logo'), (req, res) => {
  const url = '/uploads/' + req.file.filename;
  db.run('UPDATE settings SET value=? WHERE key="logo_url"', [url]);
  res.json({ url });
});

app.get('/api/settings', (req, res) => {
  db.all('SELECT * FROM settings', [], (e, rows) => {
    const s = {};
    rows.forEach(r => s[r.key] = r.value);
    res.json(s);
  });
});

app.put('/api/settings', auth, (req, res) => {
  Object.entries(req.body).forEach(([k, v]) => {
    db.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?,?)', [k, v]);
  });
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`✅ NIMNEX POS running on port ${PORT}`));
