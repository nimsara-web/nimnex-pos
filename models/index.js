const mongoose = require('mongoose');

// ============ USER ============
const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  password: { type: String, required: true },
  role: { type: String, default: 'admin' }
}, { timestamps: true });

// ============ ITEM ============
const itemSchema = new mongoose.Schema({
  code: { type: String, unique: true, sparse: true },
  name: { type: String, required: true },
  category: String,
  price: { type: Number, default: 0 },
  cost: { type: Number, default: 0 },
  stock: { type: Number, default: 0 }
}, { timestamps: true });

// ============ CUSTOMER ============
const customerSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: String,
  address: String,
  shop: { type: String, default: 'main' } // multi-shop support
}, { timestamps: true });

// ============ INVOICE (items embedded) ============
const invoiceItemSchema = new mongoose.Schema({
  item_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
  item_name: String,
  qty: Number,
  price: Number,
  total: Number
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  invoice_no: { type: String, unique: true, required: true },
  customer_name: String,
  customer_phone: String,
  customer_address: String,
  items: [invoiceItemSchema],
  subtotal: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  paid: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },
  payment_method: { type: String, default: 'cash' },
  status: { type: String, default: 'pending' },
  delivery_status: { type: String, default: 'pending' },
  delivery_address: String,
  notes: String,
  shop: { type: String, default: 'main' }
}, { timestamps: true });

// ============ EXPENSE ============
const expenseSchema = new mongoose.Schema({
  title: String,
  amount: { type: Number, default: 0 },
  category: String,
  shop: { type: String, default: 'main' }
}, { timestamps: true });

// ============ SETTINGS (key-value) ============
const settingSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  value: String
});

// ============ COUNTER (for invoice numbers) ============
const counterSchema = new mongoose.Schema({
  _id: String,
  seq: { type: Number, default: 0 }
});

module.exports = {
  User: mongoose.model('User', userSchema),
  Item: mongoose.model('Item', itemSchema),
  Customer: mongoose.model('Customer', customerSchema),
  Invoice: mongoose.model('Invoice', invoiceSchema),
  Expense: mongoose.model('Expense', expenseSchema),
  Setting: mongoose.model('Setting', settingSchema),
  Counter: mongoose.model('Counter', counterSchema)
};
