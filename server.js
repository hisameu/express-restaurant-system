const express = require('express');
const path = require('path');
const { nanoid } = require('nanoid');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

const dbFile = path.join(__dirname, 'restaurant.db');
const db = new sqlite3.Database(dbFile, (err) => {
  if (err) {
    console.error('Failed to open database:', err);
    process.exit(1);
  }
});

db.serialize(() => {
  // Menu items
  db.run(`CREATE TABLE IF NOT EXISTS menu (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price REAL NOT NULL,
    stock INTEGER DEFAULT 0,
    category TEXT,
    created_at INTEGER NOT NULL
  );`);

  // Tables
  db.run(`CREATE TABLE IF NOT EXISTS tables (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    seats INTEGER DEFAULT 4,
    status TEXT DEFAULT 'free' -- free, reserved, occupied
  );`);

  // Reservations
  db.run(`CREATE TABLE IF NOT EXISTS reservations (
    id TEXT PRIMARY KEY,
    name TEXT,
    table_id INTEGER,
    datetime INTEGER,
    party_size INTEGER,
    status TEXT DEFAULT 'active',
    created_at INTEGER
  );`);

  // Orders
  db.run(`CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    table_id INTEGER,
    total REAL,
    status TEXT DEFAULT 'placed', -- placed, preparing, served, paid, cancelled
    created_at INTEGER
  );`);

  // Order items
  db.run(`CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT,
    menu_code TEXT,
    qty INTEGER,
    price_at_order REAL
  );`);

  // Inventory (mirrors menu stock but kept for example)
  db.run(`CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    menu_code TEXT,
    quantity INTEGER,
    updated_at INTEGER
  );`);

  // Sales (simple ledger)
  db.run(`CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id TEXT,
    amount REAL,
    created_at INTEGER
  );`);

  // Seed a few tables if none exist
  db.get('SELECT COUNT(*) as cnt FROM tables', (err, row) => {
    if (!err && row && row.cnt === 0) {
      const stmt = db.prepare('INSERT INTO tables(name,seats,status) VALUES(?,?,?)');
      for (let i=1;i<=6;i++) stmt.run('T' + i, 4, 'free');
      stmt.finalize();
    }
  });
});

// Helpers
function now() { return Date.now(); }

// --- Menu APIs ---
app.get('/api/menu', (req, res) => {
  db.all('SELECT * FROM menu', (err, rows) => {
    if (err) return res.status(500).json({ error: 'DB error' });
    res.json(rows);
  });
});

app.post('/api/menu', (req, res) => {
  const { name, price, stock=0, category='' } = req.body;
  if (!name || typeof price !== 'number') return res.status(400).json({ error: 'Invalid data' });
  const code = nanoid(6);
  const created_at = now();
  const stmt = db.prepare('INSERT INTO menu(code,name,price,stock,category,created_at) VALUES(?,?,?,?,?,?)');
  stmt.run(code, name, price, stock, category, created_at, function(err) {
    if (err) return res.status(500).json({ error: 'DB insert error' });
    // mirror to inventory
    const q = db.prepare('INSERT INTO inventory(menu_code,quantity,updated_at) VALUES(?,?,?)');
    q.run(code, stock, created_at);
    q.finalize();
    res.json({ code, name, price, stock, category });
  });
  stmt.finalize();
});

app.put('/api/menu/:code', (req, res) => {
  const code = req.params.code;
  const { name, price, stock, category } = req.body;
  db.get('SELECT * FROM menu WHERE code = ?', [code], (err, row) => {
    if (err) return res.status(500).json({ error: 'DB error' });
    if (!row) return res.status(404).json({ error: 'Not found' });
    const newName = name || row.name;
    const newPrice = (typeof price === 'number') ? price : row.price;
    const newStock = (typeof stock === 'number') ? stock : row.stock;
    const newCategory = category || row.category;
    db.run('UPDATE menu SET name=?,price=?,stock=?,category=? WHERE code=?',
      [newName,newPrice,newStock,newCategory,code], function(err2){
        if (err2) return res.status(500).json({ error: 'DB update error' });
        // update inventory mirror
        db.run('INSERT INTO inventory(menu_code,quantity,updated_at) VALUES(?,?,?)',
          [code,newStock, now()]);
        res.json({ code:newName, price:newPrice, stock:newStock, category:newCategory });
    });
  });
});

app.delete('/api/menu/:code', (req,res) => {
  const code = req.params.code;
  db.run('DELETE FROM menu WHERE code = ?', [code], function(err){
    if (err) return res.status(500).json({ error: 'DB delete error' });
    res.json({ deleted: true });
  });
});

// --- Tables APIs ---
app.get('/api/tables', (req,res)=>{
  db.all('SELECT * FROM tables', (err,rows)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json(rows);
  });
});

app.put('/api/tables/:id/status', (req,res)=>{
  const id = req.params.id;
  const { status } = req.body;
  if (!['free','reserved','occupied'].includes(status)) return res.status(400).json({error:'Invalid status'});
  db.run('UPDATE tables SET status=? WHERE id=?',[status,id], function(err){
    if (err) return res.status(500).json({error:'DB error'});
    res.json({ id, status });
  });
});

// --- Reservations ---
app.post('/api/reservations', (req,res)=>{
  const { name, table_id, datetime, party_size } = req.body;
  if (!name || !table_id || !datetime) return res.status(400).json({error:'Missing fields'});
  const id = nanoid(8);
  const created_at = now();
  db.run('INSERT INTO reservations(id,name,table_id,datetime,party_size,status,created_at) VALUES(?,?,?,?,?,?,?)',
    [id,name,table_id,datetime,party_size||1,'active',created_at], function(err){
      if (err) return res.status(500).json({error:'DB insert error'});
      // mark table reserved
      db.run('UPDATE tables SET status=? WHERE id=?',['reserved', table_id]);
      res.json({ id, name, table_id, datetime, party_size });
  });
});

app.get('/api/reservations', (req,res)=>{
  db.all('SELECT * FROM reservations', (err,rows)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json(rows);
  });
});

app.delete('/api/reservations/:id', (req,res)=>{
  const id = req.params.id;
  db.get('SELECT * FROM reservations WHERE id = ?', [id], (err,row)=>{
    if (err) return res.status(500).json({error:'DB error'});
    if (!row) return res.status(404).json({error:'Not found'});
    db.run('DELETE FROM reservations WHERE id = ?', [id], function(err2){
      if (err2) return res.status(500).json({error:'DB delete error'});
      // free the table
      db.run('UPDATE tables SET status=? WHERE id=?',['free', row.table_id]);
      res.json({ deleted:true });
    });
  });
});

// --- Orders ---
app.post('/api/orders', (req,res)=>{
  const { tableId, items } = req.body; // items: [{ code, qty }]
  if (!tableId || !Array.isArray(items) || items.length === 0) return res.status(400).json({ error:'Invalid order' });
  const orderId = nanoid(8);
  const created_at = now();

  // compute total and check stock
  const placeholders = items.map(i=>'?').join(',');
  const codes = items.map(i=>i.code);
  db.all(`SELECT code,price,stock FROM menu WHERE code IN (${placeholders})`, codes, (err, rows)=>{
    if (err) return res.status(500).json({ error:'DB error' });
    // map rows by code
    const map = {};
    rows.forEach(r=> map[r.code] = r);
    let total = 0;
    for (let it of items) {
      const m = map[it.code];
      if (!m) return res.status(400).json({ error:'Menu item not found: ' + it.code });
      if (m.stock < it.qty) return res.status(400).json({ error:'Insufficient stock for ' + m.code });
      total += m.price * it.qty;
    }

    // insert order
    db.run('INSERT INTO orders(id,table_id,total,status,created_at) VALUES(?,?,?,?,?)',
      [orderId, tableId, total, 'placed', created_at], function(err2){
        if (err2) return res.status(500).json({ error:'DB insert error' });
        // insert order items and decrement stock
        const stmt = db.prepare('INSERT INTO order_items(order_id,menu_code,qty,price_at_order) VALUES(?,?,?,?)');
        const updateStock = db.prepare('UPDATE menu SET stock = stock - ? WHERE code = ?');
        items.forEach(it => {
          const priceNow = map[it.code].price;
          stmt.run(orderId, it.code, it.qty, priceNow);
          updateStock.run(it.qty, it.code);
          // add inventory log
          db.run('INSERT INTO inventory(menu_code,quantity,updated_at) VALUES(?,?,?)', [it.code, -it.qty, now()]);
        });
        stmt.finalize();
        updateStock.finalize();
        // add to sales
        db.run('INSERT INTO sales(order_id,amount,created_at) VALUES(?,?,?)', [orderId, total, now()]);
        res.json({ orderId, total, status:'placed' });
    });
  });
});

app.get('/api/orders', (req,res)=>{
  db.all('SELECT * FROM orders ORDER BY created_at DESC', (err,rows)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json(rows);
  });
});

app.get('/api/orders/:id/items', (req,res)=>{
  const id = req.params.id;
  db.all('SELECT * FROM order_items WHERE order_id = ?', [id], (err,rows)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json(rows);
  });
});

// --- Inventory ---
app.get('/api/inventory', (req,res)=>{
  db.all('SELECT * FROM inventory ORDER BY updated_at DESC LIMIT 100', (err,rows)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json(rows);
  });
});

app.get('/api/reports/daily-sales', (req,res)=>{
  const date = req.query.date; // YYYY-MM-DD
  if (!date) return res.status(400).json({error:'date required'});
  // compute timestamps
  const start = new Date(date + 'T00:00:00').getTime();
  const end = new Date(date + 'T23:59:59').getTime();
  db.get('SELECT SUM(amount) as total FROM sales WHERE created_at BETWEEN ? AND ?', [start,end], (err,row)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json({ date, total: row && row.total ? row.total : 0 });
  });
});

app.get('/api/reports/low-stock', (req,res)=>{
  const threshold = parseInt(req.query.threshold || '5', 10);
  db.all('SELECT code,name,stock FROM menu WHERE stock <= ? ORDER BY stock ASC', [threshold], (err, rows)=>{
    if (err) return res.status(500).json({error:'DB error'});
    res.json(rows);
  });
});

// Admin simple routes served by static files
app.get('/admin', (req,res)=>{
  res.sendFile(path.join(__dirname,'public','admin.html'));
});

// Start server
app.listen(PORT, ()=>{
  console.log(`Restaurant system running on http://localhost:${PORT}`);
});
