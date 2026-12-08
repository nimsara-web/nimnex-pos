const mongoose = require('mongoose');

// ============ USER ============
const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  password: { type: String, required: true },
  role: { type: String, default: 'admin' } // admin / cashier / manager
}, { timestamps: true });

// ============ ITEM (with variants) ============
const variantSchema = new mongoose.Schema({
  size: { type: String, default: '' },      // S, M, L, XL, XXL, or numeric
  color: { type: String, default: '' },     // Red, Blue, Black...
  stock: { type: Number, default: 0 },
  sku: { type: String, default: '' }        // optional per-variant code
}, { _id: true });

const itemSchema = new mongoose.Schema({
  code: { type: String, unique: true, sparse: true },
  name: { type: String, required: true },
  category: String,
  subCategory: String,                      // e.g. "Custom T-Shirt", "Normal T-Shirt"
  price: { type: Number, default: 0 },
  cost: { type: Number, default: 0 },       // buying cost (for profit calc)
  stock: { type: Number, default: 0 },      // total stock (sum of variants if any)
  hasVariants: { type: Boolean, default: false },
  variants: [variantSchema],
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  supplierName: String,                     // quick display
  lowStockThreshold: { type: Number, default: 5 },
  imageUrl: String,
  isCustomOrder: { type: Boolean, default: false }  // custom t-shirt / print
}, { timestamps: true });

// ============ CUSTOMER ============
const customerSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: String,
  address: String,
  email: String,
  notes: String
}, { timestamps: true });

// ============ SUPPLIER (NEW) ============
const supplierSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: String,
  address: String,
  company: String,
  notes: String,
  totalPaid: { type: Number, default: 0 },
  totalOwed: { type: Number, default: 0 }
}, { timestamps: true });

// ============ PURCHASE (stock in from supplier) ============
const purchaseItemSchema = new mongoose.Schema({
  item_id: mongoose.Schema.Types.ObjectId,
  item_name: String,
  variantId: mongoose.Schema.Types.ObjectId,
  size: String,
  color: String,
  qty: Number,
  cost: Number,
  total: Number
}, { _id: false });

const purchaseSchema = new mongoose.Schema({
  purchase_no: { type: String, unique: true },
  supplier_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  supplier_name: String,
  items: [purchaseItemSchema],
  subtotal: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  paid: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },
  payment_method: String,
  invoice_ref: String,                       // supplier invoice number
  notes: String,
  date: { type: Date, default: Date.now }
}, { timestamps: true });

// ============ INVOICE (variant + pay-now + credit) ============
const invoiceItemSchema = new mongoose.Schema({
  item_id: mongoose.Schema.Types.ObjectId,
  item_name: String,
  variantId: mongoose.Schema.Types.ObjectId,
  size: String,
  color: String,
  qty: Number,
  price: Number,
  cost: Number,                              // for profit calc at time of sale
  total: Number
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  invoice_no: { type: String, unique: true, required: true },
  customer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customer_name: String,
  customer_phone: String,
  customer_address: String,
  items: [invoiceItemSchema],
  subtotal: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  paid: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },
  totalCost: { type: Number, default: 0 },   // sum of cost of items (for profit)
  profit: { type: Number, default: 0 },      // total - totalCost - discount
  payment_method: { type: String, default: 'cash' }, // cash / card / online / credit
  payment_type: { type: String, default: 'pay_now' }, // pay_now / cod / credit
  status: { type: String, default: 'pending' },
  delivery_status: { type: String, default: 'pending' },
  delivery_address: String,
  delivery_date: Date,
  notes: String
}, { timestamps: true });

// ============ JOURNAL (double-entry accounting) ============
const journalEntrySchema = new mongoose.Schema({
  date: { type: Date, default: Date.now },
  ref: String,                               // invoice/purchase/expense id
  refType: String,                           // invoice / purchase / expense / manual
  description: String,
  // Each entry has debit & credit lines
  lines: [{
    account: String,                         // Cash, Bank, Sales, Purchase, Expense, Receivable, Payable, Capital, COGS, Inventory
    debit: { type: Number, default: 0 },
    credit: { type: Number, default: 0 }
  }],
  createdBy: String
}, { timestamps: true });

// ============ EXPENSE ============
const expenseSchema = new mongoose.Schema({
  title: String,
  amount: { type: Number, default: 0 },
  category: String,
  paidVia: { type: String, default: 'cash' }, // cash / bank
  date: { type: Date, default: Date.now },
  notes: String
}, { timestamps: true });

// ============ SETTINGS ============
const settingSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  value: String
});

// ============ COUNTER ============
const counterSchema = new mongoose.Schema({
  _id: String,
  seq: { type: Number, default: 0 }
});

module.exports = {
  User: mongoose.model('User', userSchema),
  Item: mongoose.model('Item', itemSchema),
  Customer: mongoose.model('Customer', customerSchema),
  Supplier: mongoose.model('Supplier', supplierSchema),
  Purchase: mongoose.model('Purchase', purchaseSchema),
  Invoice: mongoose.model('Invoice', invoiceSchema),
  Journal: mongoose.model('Journal', journalEntrySchema),
  Expense: mongoose.model('Expense', expenseSchema),
  Setting: mongoose.model('Setting', settingSchema),
  Counter: mongoose.model('Counter', counterSchema)
};
