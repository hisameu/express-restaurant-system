async function api(path, opts) {
  const res = await fetch('/api' + path, opts);
  return res.json();
}

async function loadMenu() {
  const list = await api('/menu');
  const target = document.getElementById('menuList');
  target.innerHTML = '';
  list.forEach(it => {
    const div = document.createElement('div');
    div.innerHTML = `<strong>${it.name}</strong> <span class="muted">(${it.category})</span> - ₹${it.price.toFixed(2)} - stock: ${it.stock} <button data-code="${it.code}" class="del">Delete</button>`;
    target.appendChild(div);
  });
  document.querySelectorAll('.del').forEach(b=> b.addEventListener('click', async (e)=>{
    const code = e.target.dataset.code;
    await fetch('/api/menu/' + code, { method:'DELETE' });
    loadMenu();
  }));
}

async function loadTables() {
  const tables = await api('/tables');
  const target = document.getElementById('tables');
  target.innerHTML = '';
  tables.forEach(t => {
    const div = document.createElement('div');
    div.innerHTML = `${t.name} - seats:${t.seats} - status: <strong>${t.status}</strong>
      <button data-id="${t.id}" data-status="free">Free</button>
      <button data-id="${t.id}" data-status="reserved">Reserve</button>
      <button data-id="${t.id}" data-status="occupied">Occupy</button>`;
    target.appendChild(div);
  });
  document.querySelectorAll('#tables button').forEach(btn => btn.addEventListener('click', async (e)=>{
    const id = e.target.dataset.id;
    const status = e.target.dataset.status;
    await fetch('/api/tables/' + id + '/status', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ status }) });
    loadTables();
  }));
}

document.getElementById('addItemForm').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const name = document.getElementById('itemName').value;
  const price = parseFloat(document.getElementById('itemPrice').value);
  const stock = parseInt(document.getElementById('itemStock').value,10);
  const category = document.getElementById('itemCategory').value;
  await fetch('/api/menu', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ name, price, stock, category }) });
  document.getElementById('addItemForm').reset();
  loadMenu();
});

document.getElementById('getSales').addEventListener('click', async ()=>{
  const date = document.getElementById('reportDate').value;
  if (!date) return alert('pick a date');
  const res = await api('/reports/daily-sales?date=' + date);
  document.getElementById('salesResult').textContent = 'Total sales: ₹' + (res.total || 0);
});

document.getElementById('getLowStock').addEventListener('click', async ()=>{
  const th = document.getElementById('lowStockThreshold').value || 5;
  const res = await api('/reports/low-stock?threshold=' + th);
  const out = document.getElementById('lowStockResult');
  out.innerHTML = '';
  if (res.length === 0) out.textContent = 'No low stock items.';
  res.forEach(it => {
    const d = document.createElement('div');
    d.textContent = `${it.name} (${it.code}) - stock: ${it.stock}`;
    out.appendChild(d);
  });
});

// init
loadMenu();
loadTables();
