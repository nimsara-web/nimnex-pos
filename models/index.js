const mongoose = require('mongoose');

// ============ USER ============
const userSchema = new mongoose.Schema({
  username: { type: String, unique: true, required: true },
  password: { type: String, required: true },
  role: { type: String, default: 'admin' }
}, { timestamps: true });

// ============ ITEM (with variants + barcode) ============
const variantSchema = new mongoose.Schema({
  size: { type: String, default: '' },
  color: { type: String, default: '' },
  stock: { type: Number, default: 0 },
  sku: { type: String, default: '' },
  barcode: { type: String, default: '' }
}, { _id: true });

const itemSchema = new mongoose.Schema({
  code: { type: String, unique: true, sparse: true },
  name: { type: String, required: true },
  category: String,
  subCategory: String,
  price: { type: Number, default: 0 },
  cost: { type: Number, default: 0 },
  stock: { type: Number, default: 0 },
  hasVariants: { type: Boolean, default: false },
  variants: [variantSchema],
  supplier: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  supplierName: String,
  lowStockThreshold: { type: Number, default: 5 },
  imageUrl: String,
  isCustomOrder: { type: Boolean, default: false },
  barcode: { type: String, unique: true, sparse: true }
}, { timestamps: true });

// ============ CUSTOMER ============
const customerSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: String,
  address: String,
  email: String,
  notes: String,
  area: String, // delivery area
  totalSpent: { type: Number, default: 0 },
  totalOrders: { type: Number, default: 0 }
}, { timestamps: true });

// ============ SUPPLIER ============
const supplierSchema = new mongoose.Schema({
  name: { type: String, required: true },
  phone: String,
  address: String,
  company: String,
  notes: String,
  totalPaid: { type: Number, default: 0 },
  totalOwed: { type: Number, default: 0 }
}, { timestamps: true });

// ============ AREA (delivery fee per area) ============
const areaSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true },
  deliveryFee: { type: Number, default: 0 },
  notes: String,
  active: { type: Boolean, default: true }
}, { timestamps: true });

// ============ CUSTOM ORDER (T-shirt custom designs) ============
const customOrderSchema = new mongoose.Schema({
  order_no: { type: String, unique: true, required: true },
  customer_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customer_name: String,
  customer_phone: String,
  customer_address: String,
  // Design details
  product_type: { type: String, default: 'T-Shirt' }, // T-Shirt, Hoodie, Polo
  size: String,        // S, M, L, XL
  color: String,
  qty: { type: Number, default: 1 },
  // Measurements
  chest: String,
  length: String,
  shoulder: String,
  sleeve: String,
  // Print details
  print_type: { type: String, default: 'DTF' }, // DTF, Screen, Sublimation, Vinyl
  print_position: String, // Front, Back, Both, Sleeve
  design_url: String,       // Base64 or external URL
  design_notes: String,
  // Pricing
  unit_price: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  advance: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },
  // Status
  status: { type: String, default: 'pending' }, // pending, design, approved, printing, ready, delivered
  deadline: Date,
  delivery_status: { type: String, default: 'pending' },
  delivery_address: String,
  delivery_area: String,
  delivery_fee: { type: Number, default: 0 },
  notes: String,
  invoice_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' }
}, { timestamps: true });

// ============ PURCHASE ============
const purchaseItemSchema = new mongoose.Schema({
  item_id: mongoose.Schema.Types.ObjectId,
  item_name: String,
  variantId: mongoose.Schema.Types.ObjectId,
  size: String, color: String,
  qty: Number, cost: Number, total: Number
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
  invoice_ref: String,
  notes: String,
  date: { type: Date, default: Date.now }
}, { timestamps: true });

// ============ INVOICE ============
const invoiceItemSchema = new mongoose.Schema({
  item_id: mongoose.Schema.Types.ObjectId,
  item_name: String,
  variantId: mongoose.Schema.Types.ObjectId,
  size: String, color: String,
  qty: Number, price: Number, cost: Number, total: Number,
  needsDelivery: { type: Boolean, default: false }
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
  delivery_fee: { type: Number, default: 0 },
  delivery_area: String,
  total: { type: Number, default: 0 },
  paid: { type: Number, default: 0 },
  balance: { type: Number, default: 0 },
  totalCost: { type: Number, default: 0 },
  profit: { type: Number, default: 0 },
  payment_method: { type: String, default: 'cash' },
  payment_type: { type: String, default: 'pay_now' },
  status: { type: String, default: 'pending' },
  needsDelivery: { type: Boolean, default: false },
  delivery_status: { type: String, default: 'not_required' },
  delivery_address: String,
  delivery_date: Date,
  notes: String
}, { timestamps: true });

// ============ JOURNAL ============
const journalEntrySchema = new mongoose.Schema({
  date: { type: Date, default: Date.now },
  ref: String, refType: String, description: String,
  lines: [{
    account: String, accountType: String,
    debit: { type: Number, default: 0 }, credit: { type: Number, default: 0 }
  }],
  createdBy: String
}, { timestamps: true });

// ============ EXPENSE ============
const expenseSchema = new mongoose.Schema({
  title: String, amount: { type: Number, default: 0 }, category: String,
  paidVia: { type: String, default: 'cash' }, date: { type: Date, default: Date.now }, notes: String
}, { timestamps: true });

// ============ SETTINGS ============
const settingSchema = new mongoose.Schema({
  key: { type: String, unique: true }, value: String
});

// ============ COUNTER ============
const counterSchema = new mongoose.Schema({
  _id: String, seq: { type: Number, default: 0 }
});

module.exports = {
  User: mongoose.model('User', userSchema),
  Item: mongoose.model('Item', itemSchema),
  Customer: mongoose.model('Customer', customerSchema),
  Supplier: mongoose.model('Supplier', supplierSchema),
  Area: mongoose.model('Area', areaSchema),
  CustomOrder: mongoose.model('CustomOrder', customOrderSchema),
  Purchase: mongoose.model('Purchase', purchaseSchema),
  Invoice: mongoose.model('Invoice', invoiceSchema),
  Journal: mongoose.model('Journal', journalEntrySchema),
  Expense: mongoose.model('Expense', expenseSchema),
  Setting: mongoose.model('Setting', settingSchema),
  Counter: mongoose.model('Counter', counterSchema)
};
