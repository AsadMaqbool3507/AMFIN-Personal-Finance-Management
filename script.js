/* =====================================================
   AMFIN – Personal Finance Management System (UON ICT Project)
   All data lives in LocalStorage under the key "amfin":
   { users:[...], session:userId, data:{ userId:{tx:[], budget:{}, goals:[]} } }
   NOTE: LocalStorage login is for local demonstration only, not real security.
   ===================================================== */

const CATS = ['Food','Transport','Education','Shopping','Bills','Entertainment','Health','Salary','Freelancing','Other'];
const EXP_CATS = ['Food','Transport','Education','Shopping','Bills','Entertainment','Health','Other'];

let db = JSON.parse(localStorage.getItem('amfin') || '{"users":[],"session":null,"data":{}}');
let me = null;        // the logged-in user
let editId = null;    // id of the transaction being edited
let charts = {};      // Chart.js objects (so we can destroy and redraw)
let pending = [];     // rows read from an import file, waiting for confirmation

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
const save = () => localStorage.setItem('amfin', JSON.stringify(db));
const mine = () => db.data[me.id];                       // current user's records only
const rs = n => 'Rs. ' + Number(n).toLocaleString('en-PK', {maximumFractionDigits: 2});
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today = () => isoDate(new Date());
const thisMonth = () => today().slice(0, 7);
const sum = list => list.reduce((t, x) => t + x.amount, 0);

function isoDate(d) {  // Date -> "YYYY-MM-DD" in local time
  if (d instanceof Date) return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return String(d).slice(0, 10);
}
function toast(msg, bad) {
  const t = $('toast');
  t.textContent = msg; t.className = bad ? 'err' : ''; t.style.display = 'block';
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.style.display = 'none', 3500);
}
function fillSelect(id, items, first) {
  $(id).innerHTML = (first ? `<option value="">${first}</option>` : '') + items.map(c => `<option>${c}</option>`).join('');
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
}

/* ---------- login / register ---------- */
function showAuth(which) {
  $('loginForm').classList.toggle('hide', which !== 'login');
  $('regForm').classList.toggle('hide', which === 'login');
  $('tabLogin').className = which === 'login' ? 'on' : '';
  $('tabReg').className = which === 'login' ? '' : 'on';
}
function register() {
  const name = $('rName').value.trim(), user = $('rUser').value.trim().toLowerCase();
  const p1 = $('rPass').value, p2 = $('rPass2').value;
  if (!name || !user || !p1) return toast('Please fill in every field.', true);
  if (p1.length < 4) return toast('Password must be at least 4 characters.', true);
  if (p1 !== p2) return toast('Passwords do not match.', true);
  if (db.users.some(u => u.username === user)) return toast('That username is already taken.', true);
  // Unique ID: AMF + (1001 + highest number used so far)
  const next = db.users.reduce((m, u) => Math.max(m, parseInt(u.id.slice(3))), 1000) + 1;
  const u = {id: 'AMF' + next, name, username: user, password: p1};
  db.users.push(u);
  db.data[u.id] = {tx: [], budget: {total: 0, cats: {}}, goals: []};
  db.session = u.id; save();
  toast('Account created. Your User ID is ' + u.id);
  startApp();
}
function login() {
  const user = $('lUser').value.trim().toLowerCase(), pass = $('lPass').value;
  if (!user || !pass) return toast('Enter your username and password.', true);
  const u = db.users.find(x => x.username === user);
  if (!u) return toast('No account with that username. Register first.', true);
  if (u.password !== pass) return toast('Wrong password.', true);
  db.session = u.id; save(); startApp();
}
function logout() {
  db.session = null; save(); me = null;
  $('app').classList.add('hide'); $('auth').classList.remove('hide');
  showAuth('login'); $('lUser').value = $('lPass').value = ''; document.body.classList.remove('menu');
}
function startApp() {
  me = db.users.find(u => u.id === db.session);
  if (!me) return logout();
  $('auth').classList.add('hide'); $('app').classList.remove('hide');
  $('uName').textContent = me.name; $('uId').textContent = 'User ID: ' + me.id;
  resetTxForm(); go('dashboard');
}

/* ---------- navigation ---------- */
function go(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('show', p.id === page));
  document.querySelectorAll('nav button[data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  document.body.classList.remove('menu');
  if (page !== 'add') resetTxForm(true);
  renderAll();
}
document.querySelectorAll('nav button[data-page]').forEach(b => b.onclick = () => go(b.dataset.page));

/* ---------- transactions ---------- */
function saveTx() {
  const desc = $('tDesc').value.trim(), amt = parseFloat($('tAmt').value), date = $('tDate').value;
  if (!desc) return toast('Description is required.', true);
  if (!(amt > 0)) return toast('Amount must be greater than 0.', true);
  if (!date) return toast('Please choose a date.', true);
  const rec = {description: desc, amount: amt, type: $('tType').value, category: $('tCat').value, date, notes: $('tNotes').value.trim()};
  if (editId) {
    Object.assign(mine().tx.find(t => t.id === editId), rec);
    toast('Transaction updated.');
  } else {
    mine().tx.push({id: 'T' + Date.now() + Math.floor(Math.random() * 100), userId: me.id, ...rec});
    toast('Transaction added.');
  }
  save(); go('transactions');
}
function resetTxForm(silent) {
  editId = null; $('addTitle').textContent = 'Add Transaction';
  ['tDesc', 'tAmt', 'tNotes'].forEach(i => $(i).value = '');
  $('tDate').value = today(); $('tType').value = 'Expense';
  if (!silent) go('transactions');
}
function editTx(id) {
  const t = mine().tx.find(x => x.id === id);
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('show', p.id === 'add'));
  editId = id; $('addTitle').textContent = 'Edit Transaction';
  $('tDesc').value = t.description; $('tAmt').value = t.amount; $('tType').value = t.type;
  $('tCat').value = t.category; $('tDate').value = t.date; $('tNotes').value = t.notes;
}
function deleteTx(id) {
  if (!confirm('Delete this transaction?')) return;
  mine().tx = mine().tx.filter(t => t.id !== id);
  save(); renderAll(); toast('Transaction deleted.');
}
function clearFilters() {
  ['fSearch', 'fCat', 'fType', 'fDate', 'fMonth'].forEach(i => $(i).value = ''); renderTx();
}
function renderTx() {
  const q = $('fSearch').value.toLowerCase(), c = $('fCat').value, ty = $('fType').value, d = $('fDate').value, m = $('fMonth').value;
  const list = mine().tx.filter(t =>
    t.description.toLowerCase().includes(q) && (!c || t.category === c) && (!ty || t.type === ty) &&
    (!d || t.date === d) && (!m || t.date.startsWith(m))
  ).sort((a, b) => b.date.localeCompare(a.date));
  $('txTable').innerHTML = list.length
    ? '<tr><th>Date</th><th>Description</th><th>Category</th><th>Type</th><th>Amount</th><th>Notes</th><th>Actions</th></tr>' +
      list.map(t => `<tr><td>${t.date}</td><td>${esc(t.description)}</td><td>${t.category}</td><td>${t.type}</td>
        <td class="${t.type === 'Income' ? 'inc' : 'exp'}">${t.type === 'Income' ? '+' : '-'}${rs(t.amount)}</td><td>${esc(t.notes)}</td>
        <td><button class="btn small" onclick="editTx('${t.id}')">Edit</button><button class="btn small red" onclick="deleteTx('${t.id}')">Delete</button></td></tr>`).join('')
    : '<tr><td>No transactions found. Use "Add Transaction" to create your first one.</td></tr>';
}

/* ---------- charts ---------- */
function draw(id, type, labels, datasets, extra) {
  if (typeof Chart === 'undefined') return toast('Charts could not load. Check your internet connection and refresh.', true);
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart($(id), {type, data: {labels, datasets}, options: Object.assign({responsive: true}, extra || {})});
}
const COLORS = ['#1b7a43', '#2e9e5b', '#6cc08b', '#a7dbb9', '#d98e04', '#c0392b', '#3b7ea1', '#7d5ba6'];
function byCategory(list) {  // {category: total}
  const o = {}; list.forEach(t => o[t.category] = (o[t.category] || 0) + t.amount); return o;
}

/* ---------- dashboard ---------- */
function renderDashboard() {
  const tx = mine().tx, b = mine().budget;
  const inc = sum(tx.filter(t => t.type === 'Income')), exp = sum(tx.filter(t => t.type === 'Expense'));
  const monthExp = sum(tx.filter(t => t.type === 'Expense' && t.date.startsWith(thisMonth())));
  const monthInc = sum(tx.filter(t => t.type === 'Income' && t.date.startsWith(thisMonth())));
  const remain = b.total - monthExp, bal = inc - exp;
  const card = (l, v, cls) => `<div class="card ${cls || ''}"><small>${l}</small><b>${rs(v)}</b></div>`;
  $('cards').innerHTML = card('Total Balance', bal, bal < 0 ? 'neg' : 'green') + card('Total Income', inc, 'green') +
    card('Total Expenses', exp) + card('Monthly Budget', b.total) + card('Remaining Budget', remain, b.total && remain < 0 ? 'neg' : '');
  const cats = byCategory(tx.filter(t => t.type === 'Expense'));
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  const goals = mine().goals, tgt = sum(goals.map(g => ({amount: g.target}))), sv = sum(goals.map(g => ({amount: g.saved})));
  $('monthInfo').innerHTML = `<p>Income this month: <b class="inc">${rs(monthInc)}</b></p><p>Expenses this month: <b class="exp">${rs(monthExp)}</b></p>
    <p>Highest spending category: <b>${top ? top[0] + ' (' + rs(top[1]) + ')' : 'No expenses yet'}</b></p>
    <p>Savings progress: <b>${goals.length ? rs(sv) + ' of ' + rs(tgt) + ' (' + Math.round(sv / tgt * 100 || 0) + '%)' : 'No goals yet'}</b></p>`;
  $('dashAlert').innerHTML = budgetAlert(b.total, monthExp, 'Monthly budget');
  const recent = [...tx].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  $('recent').innerHTML = recent.length ? '<table>' + recent.map(t => `<tr><td>${t.date}</td><td>${esc(t.description)}</td>
    <td class="${t.type === 'Income' ? 'inc' : 'exp'}">${rs(t.amount)}</td></tr>`).join('') + '</table>' : '<p class="muted">No transactions yet.</p>';
  draw('chExp', 'doughnut', Object.keys(cats), [{data: Object.values(cats), backgroundColor: COLORS}]);
  draw('chInc', 'bar', ['Income', 'Expenses'], [{label: 'Rs.', data: [inc, exp], backgroundColor: ['#1b7a43', '#c0392b']}], {plugins: {legend: {display: false}}});
}
function budgetAlert(limit, spent, label) {
  if (!limit) return '';
  const p = spent / limit * 100;
  if (p > 100) return `<div class="alert over">${label} exceeded by ${rs(spent - limit)}.</div>`;
  if (p >= 80) return `<div class="alert warn">${label}: ${Math.round(p)}% used. Only ${rs(limit - spent)} left.</div>`;
  return '';
}

/* ---------- budget ---------- */
function renderBudget() {
  const b = mine().budget;
  $('bTotal').value = b.total || '';
  $('bCats').innerHTML = EXP_CATS.map(c => `<label>${c} budget (Rs.)</label><input type="number" min="0" id="bc_${c}" value="${b.cats[c] || ''}">`).join('');
  const exp = mine().tx.filter(t => t.type === 'Expense' && t.date.startsWith(thisMonth()));
  const bar = (label, limit, spent) => {
    const p = spent / limit * 100, cls = p > 100 ? 'over' : p >= 80 ? 'warn' : '';
    return `<div class="item"><b>${label}</b>: ${rs(spent)} of ${rs(limit)} (${Math.round(p)}%) – remaining ${rs(Math.max(limit - spent, 0))}
      <div class="bar ${cls}"><div style="width:${Math.min(p, 100)}%"></div></div>${budgetAlert(limit, spent, label)}</div>`;
  };
  let html = b.total ? bar('Total budget', b.total, sum(exp)) : '';
  EXP_CATS.forEach(c => { if (b.cats[c]) html += bar(c, b.cats[c], sum(exp.filter(t => t.category === c))); });
  $('bProgress').innerHTML = html || '<p class="muted">Set a budget above to see your progress.</p>';
}
function saveBudget() {
  const total = parseFloat($('bTotal').value) || 0, cats = {};
  if (total < 0) return toast('Budget cannot be negative.', true);
  for (const c of EXP_CATS) {
    const v = parseFloat($('bc_' + c).value) || 0;
    if (v < 0) return toast('Budget cannot be negative.', true);
    if (v) cats[c] = v;
  }
  mine().budget = {total, cats}; save(); renderAll(); toast('Budgets saved.');
}

/* ---------- savings goals ---------- */
function renderGoals() {
  $('goalList').innerHTML = mine().goals.map(g => {
    const p = Math.min(g.saved / g.target * 100, 100);
    return `<div class="box"><h3>${esc(g.name)} ${g.done ? '<span class="ok">✔ Completed</span>' : ''}</h3>
      Saved ${rs(g.saved)} of ${rs(g.target)} – remaining ${rs(Math.max(g.target - g.saved, 0))}
      <div class="bar"><div style="width:${p}%"></div></div>
      <button class="btn small" onclick="addMoney('${g.id}')">Add money</button>
      <button class="btn small light" onclick="editGoal('${g.id}')">Edit</button>
      <button class="btn small light" onclick="toggleGoal('${g.id}')">${g.done ? 'Reopen' : 'Mark completed'}</button>
      <button class="btn small red" onclick="deleteGoal('${g.id}')">Delete</button></div>`;
  }).join('') || '<p class="muted">No goals yet. Create one above, for example "Emergency Fund".</p>';
}
const goal = id => mine().goals.find(g => g.id === id);
function addGoal() {
  const name = $('gName').value.trim(), target = parseFloat($('gTarget').value);
  if (!name || !(target > 0)) return toast('Enter a goal name and a target above 0.', true);
  mine().goals.push({id: 'G' + Date.now(), name, target, saved: 0, done: false});
  $('gName').value = $('gTarget').value = ''; save(); renderAll(); toast('Goal created.');
}
function addMoney(id) {
  const v = parseFloat(prompt('How much do you want to add (Rs.)?'));
  if (!(v > 0)) return toast('Enter a valid amount.', true);
  const g = goal(id); g.saved += v; if (g.saved >= g.target) g.done = true;
  save(); renderAll(); toast('Contribution added.');
}
function editGoal(id) {
  const g = goal(id), name = prompt('Goal name:', g.name), t = parseFloat(prompt('Target amount:', g.target));
  if (!name || !name.trim() || !(t > 0)) return toast('Edit cancelled: invalid values.', true);
  g.name = name.trim(); g.target = t; save(); renderAll(); toast('Goal updated.');
}
function toggleGoal(id) { const g = goal(id); g.done = !g.done; save(); renderAll(); }
function deleteGoal(id) {
  if (!confirm('Delete this goal?')) return;
  mine().goals = mine().goals.filter(g => g.id !== id); save(); renderAll();
}

/* ---------- reports ---------- */
function weekStart(dateStr) {  // Monday of that week
  const d = new Date(dateStr + 'T00:00:00'); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return isoDate(d);
}
function renderReports() {
  const tx = mine().tx, ex = tx.filter(t => t.type === 'Expense'), inn = tx.filter(t => t.type === 'Income');
  const mi = sum(inn.filter(t => t.date.startsWith(thisMonth()))), me_ = sum(ex.filter(t => t.date.startsWith(thisMonth())));
  const wk = weekStart(today()), wi = sum(inn.filter(t => weekStart(t.date) === wk)), we = sum(ex.filter(t => weekStart(t.date) === wk));
  const cats = byCategory(ex), top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  const c = (l, v) => `<div class="card"><small>${l}</small><b>${v}</b></div>`;
  $('repStats').innerHTML = c('Weekly income', rs(wi)) + c('Weekly expenses', rs(we)) + c('Monthly income', rs(mi)) +
    c('Monthly expenses', rs(me_)) + c('Highest spending', top ? top[0] : 'None');
  // last 6 weeks
  const weeks = [], d = new Date(); d.setDate(d.getDate() - 35);
  for (let i = 0; i < 6; i++) { weeks.push(weekStart(isoDate(d))); d.setDate(d.getDate() + 7); }
  draw('chWeek', 'bar', weeks.map(w => 'Wk ' + w.slice(5)), [
    {label: 'Income', backgroundColor: '#1b7a43', data: weeks.map(w => sum(inn.filter(t => weekStart(t.date) === w)))},
    {label: 'Expenses', backgroundColor: '#c0392b', data: weeks.map(w => sum(ex.filter(t => weekStart(t.date) === w)))}]);
  const months = lastMonths(6);
  draw('chTrend', 'line', months, [
    {label: 'Income', borderColor: '#1b7a43', data: months.map(m => sum(inn.filter(t => t.date.startsWith(m))))},
    {label: 'Expenses', borderColor: '#c0392b', data: months.map(m => sum(ex.filter(t => t.date.startsWith(m))))}]);
  const total = sum(ex);
  $('catTable').innerHTML = total ? '<table><tr><th>Category</th><th>Spent</th><th>Share</th></tr>' +
    Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr><td>${k}</td><td>${rs(v)}</td><td>${Math.round(v / total * 100)}%</td></tr>`).join('') + '</table>'
    : '<p class="muted">No expenses recorded yet.</p>';
}
function lastMonths(n) {  // ["2026-07", ..., current month]
  const out = [], d = new Date(); d.setDate(1);
  for (let i = n - 1; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(isoDate(x).slice(0, 7)); }
  return out;
}

/* ---------- Excel / CSV / JSON ---------- */
function txRows(list) {  // rows exactly as the Excel file will show them
  return list.map(t => ({'User ID': t.userId, 'Transaction ID': t.id, 'Description': t.description, 'Amount': t.amount,
    'Transaction Type': t.type, 'Category': t.category, 'Date': t.date, 'Notes': t.notes}));
}
function saveSheets(sheets, name) {  // sheets = {SheetName: [rows]}
  const wb = XLSX.utils.book_new();
  for (const k in sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheets[k].length ? sheets[k] : [{Info: 'No data'}]), k);
  XLSX.writeFile(wb, name);
}
function exportTx(format, monthOnly) {
  let list = mine().tx, label = 'all';
  if (monthOnly) {
    label = $('xMonth').value;
    if (!label) return toast('Choose a month first.', true);
    list = list.filter(t => t.date.startsWith(label));
  }
  if (!list.length) return toast('There are no transactions to export.', true);
  const name = `AMFIN_${me.id}_${label}`;
  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(XLSX.utils.json_to_sheet(txRows(list)));
    download(new Blob([csv], {type: 'text/csv'}), name + '.csv');
  } else saveSheets({Transactions: txRows(list)}, name + '.xlsx');
  toast('Export complete.');
}
function summaryRows() {
  return lastMonths(12).map(m => {
    const l = mine().tx.filter(t => t.date.startsWith(m)), i = sum(l.filter(t => t.type === 'Income')), e = sum(l.filter(t => t.type === 'Expense'));
    return {Month: m, Income: i, Expenses: e, Savings: i - e};
  });
}
function categoryRows() {
  return Object.entries(byCategory(mine().tx.filter(t => t.type === 'Expense'))).map(([k, v]) => ({Category: k, 'Total Expense': v}));
}
function exportSummary() { saveSheets({'Monthly Summary': summaryRows(), 'By Category': categoryRows()}, `AMFIN_${me.id}_summary.xlsx`); toast('Summary exported.'); }
function exportReport() { saveSheets({'Monthly Report': summaryRows(), 'Category Report': categoryRows()}, `AMFIN_${me.id}_report.xlsx`); toast('Report exported.'); }

function backupJSON() {
  const copy = {app: 'AMFIN', userId: me.id, data: mine()};
  download(new Blob([JSON.stringify(copy, null, 2)], {type: 'application/json'}), `AMFIN_${me.id}_backup.json`);
  toast('Backup downloaded.');
}
function restoreJSON(input) {
  const f = input.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const o = JSON.parse(r.result), d = o.data;
      if (o.app !== 'AMFIN' || !Array.isArray(d.tx) || !Array.isArray(d.goals) || !d.budget) throw 0;
      if (!confirm('Replace your current data with this backup?')) return;
      d.tx.forEach(t => t.userId = me.id);  // records always belong to the logged-in user
      db.data[me.id] = d; save(); renderAll(); toast('Backup restored.');
    } catch (e) { toast('That file is not a valid AMFIN backup.', true); }
    input.value = '';
  };
  r.readAsText(f);
}

/* Import: read file -> validate each row -> preview -> confirm */
function readImport(input) {
  const f = input.files[0]; if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const wb = XLSX.read(r.result, {type: 'array', cellDates: true});
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {defval: ''});
      if (!rows.length) return toast('The file has no rows.', true);
      pending = rows.map(validateRow);
      showPreview();
    } catch (e) { toast('Could not read that file.', true); }
  };
  r.readAsArrayBuffer(f);
}
function validateRow(raw) {
  const row = {};  // make column names lowercase without spaces
  for (const k in raw) row[k.toLowerCase().replace(/[\s_]/g, '')] = raw[k];
  const type = String(row.transactiontype || row.type || '').trim().toLowerCase();
  const catIn = String(row.category || '').trim().toLowerCase();
  const rec = {description: String(row.description || '').trim(), amount: parseFloat(row.amount),
    type: type === 'income' ? 'Income' : type === 'expense' ? 'Expense' : '',
    category: CATS.find(c => c.toLowerCase() === catIn) || '', date: isoDate(row.date), notes: String(row.notes || '')};
  let err = '';
  if (!rec.description) err = 'Missing description';
  else if (!(rec.amount > 0)) err = 'Invalid amount';
  else if (!rec.type) err = 'Type must be Income or Expense';
  else if (!rec.category) err = 'Unknown category';
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.date) || isNaN(Date.parse(rec.date))) err = 'Date must be YYYY-MM-DD';
  else if (mine().tx.some(t => sameTx(t, rec))) err = 'Duplicate (already exists)';
  rec.error = err; return rec;
}
const sameTx = (a, b) => a.description === b.description && a.amount === b.amount && a.type === b.type && a.date === b.date;
function showPreview() {
  const ok = pending.filter(p => !p.error).length;
  $('impPreview').innerHTML = `<p><b class="ok">${ok} valid</b>, <b class="bad">${pending.length - ok} will be skipped</b></p><table>
    <tr><th>Description</th><th>Amount</th><th>Type</th><th>Category</th><th>Date</th><th>Status</th></tr>` +
    pending.map(p => `<tr><td>${esc(p.description)}</td><td>${isNaN(p.amount) ? '' : p.amount}</td><td>${p.type}</td><td>${p.category}</td><td>${p.date}</td>
      <td class="${p.error ? 'bad' : 'ok'}">${p.error || 'OK'}</td></tr>`).join('') + '</table>';
  $('impBtn').classList.toggle('hide', !ok);
}
function confirmImport() {
  let n = 0;
  pending.forEach((p, i) => {
    if (p.error || mine().tx.some(t => sameTx(t, p))) return;
    const {error, ...rec} = p;
    mine().tx.push({id: 'T' + Date.now() + i, userId: me.id, ...rec}); n++;  // always the current user's ID
  });
  pending = []; $('impPreview').innerHTML = ''; $('impBtn').classList.add('hide'); $('impFile').value = '';
  save(); renderAll(); toast(n + ' transactions imported.');
}

/* ---------- profile ---------- */
function renderProfile() {
  $('pId').value = me.id; $('pUser').value = me.username; $('pName').value = me.name; $('pPass').value = '';
  const others = db.users.filter(u => u.id !== me.id);
  $('switchList').innerHTML = others.length ? others.map(u => `<p>${esc(u.name)} (${u.id})
    <button class="btn small" onclick="switchTo('${u.id}')">Switch</button></p>`).join('') : '<p class="muted">No other accounts yet. Register one from the login page.</p>';
}
function saveProfile() {
  const name = $('pName').value.trim(), pass = $('pPass').value;
  if (!name) return toast('Name cannot be empty.', true);
  if (pass && pass.length < 4) return toast('Password must be at least 4 characters.', true);
  me.name = name; if (pass) me.password = pass;
  save(); $('uName').textContent = name; toast('Profile updated.');
}
function switchTo(id) {
  const u = db.users.find(x => x.id === id);
  if (prompt('Enter the password for ' + u.username + ':') !== u.password) return toast('Wrong password.', true);
  db.session = id; save(); startApp();
}
function deleteAccount() {
  if (!confirm('Delete your account and ALL its data? This cannot be undone.')) return;
  db.users = db.users.filter(u => u.id !== me.id); delete db.data[me.id];
  save(); logout(); toast('Account deleted.');
}

/* ---------- draw everything ---------- */
function renderAll() {
  if (!me) return;
  renderDashboard(); renderTx(); renderBudget(); renderGoals(); renderReports(); renderProfile();
}

/* ---------- demo account (created automatically if missing) ---------- */
function ensureDemo() {
  if (db.users.some(u => u.username === 'demo')) return;
  db.users.push({id: 'AMF1000', name: 'Demo User', username: 'demo', password: 'demo123'});
  const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return isoDate(x); };
  const mk = (i, description, amount, type, category, ago) => ({id: 'TDEMO' + i, userId: 'AMF1000', description, amount, type, category, date: d(ago), notes: ''});
  db.data['AMF1000'] = {budget: {total: 40000, cats: {Food: 12000}}, goals: [{id: 'GDEMO1', name: 'New Laptop', target: 150000, saved: 45000, done: false}],
    tx: [mk(1, 'Monthly salary', 60000, 'Income', 'Salary', 10), mk(2, 'Freelance project', 15000, 'Income', 'Freelancing', 6),
         mk(3, 'Groceries', 6500, 'Expense', 'Food', 8), mk(4, 'Bus card', 2000, 'Expense', 'Transport', 5),
         mk(5, 'Semester books', 8000, 'Expense', 'Education', 4), mk(6, 'Electricity bill', 7500, 'Expense', 'Bills', 3), mk(7, 'Cinema', 1500, 'Expense', 'Entertainment', 1)]};
  save();
}

/* ---------- start ---------- */
ensureDemo();
$('lPass').addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
$('rPass2').addEventListener('keydown', e => { if (e.key === 'Enter') register(); });
fillSelect('tCat', CATS);
fillSelect('fCat', CATS, 'All categories');
$('tDate').value = today();
if (db.session) startApp();
