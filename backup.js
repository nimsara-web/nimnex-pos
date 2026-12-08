require('dotenv').config();
const mongoose = require('mongoose');
const fs = require('fs');
const { Item, Customer, Invoice, Expense, Setting } = require('./models');

async function backup() {
  await mongoose.connect(process.env.MONGODB_URI);
  const data = {
    items: await Item.find().lean(),
    customers: await Customer.find().lean(),
    invoices: await Invoice.find().lean(),
    expenses: await Expense.find().lean(),
    settings: await Setting.find().lean(),
    exported_at: new Date().toISOString()
  };
  const filename = `backup-${new Date().toISOString().split('T')[0]}.json`;
  fs.writeFileSync(filename, JSON.stringify(data, null, 2));
  console.log('✅ Backup:', filename, '—', 
    data.items.length, 'items,', 
    data.invoices.length, 'invoices');
  process.exit(0);
}
backup();
