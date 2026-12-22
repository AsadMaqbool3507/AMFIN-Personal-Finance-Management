/* =====================================================
   AMFIN – Personal Finance Management System (UON ICT Project)
   All data lives in LocalStorage under the key "amfin":
   { users:[...], session:userId, data:{ userId:{tx:[], budget:{}, goals:[]} } }
   NOTE: LocalStorage login is for local demonstration only, not real security.
   ===================================================== */

const INC_CATS = ['Salary','Pocket Money','Scholarship','Freelancing / Part-time Income','Other Income'];
const EXP_CATS = ['University Fees','Books & Stationery','Food','Transport','Hostel & Accommodation','Mobile & Internet','Shopping','Entertainment','Healthcare','Education','Bills','Other Expenses'];
const CATS = [...EXP_CATS, ...INC_CATS];
// Old category names are renamed so earlier records keep working
const RENAMED = {Health: 'Healthcare', Freelancing: 'Freelancing / Part-time Income', Other: 'Other Expenses'};
const newCat = (c, type) => c === 'Other' && type === 'Income' ? 'Other Income' : RENAMED[c] || c;
function upgrade(d) {
  d.tx.forEach(t => t.category = newCat(t.category, t.type));
  const c = d.budget.cats = d.budget.cats || {};
  for (const k in RENAMED) if (c[k]) { c[RENAMED[k]] = c[k]; delete c[k]; }
}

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

Object.values(db.data).forEach(upgrade); save();
function typeCats() { fillSelect('tCat', $('tType').value === 'Income' ? INC_CATS : EXP_CATS); }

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
  $('spinResult').innerHTML = ''; document.querySelector('#dashboard h2').textContent = 'Welcome back, ' + me.name;
  $('topDate').textContent = new Date().toLocaleDateString('en-GB', {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'});
  resetTxForm(); go('dashboard');
}

/* ---------- navigation ---------- */
function setTitle(id) {
  $('pageTitle').textContent = id === 'dashboard' ? 'Dashboard' : document.querySelector('#' + id + ' h2').textContent;
}
function go(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('show', p.id === page));
  document.querySelectorAll('nav button[data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === page));
  document.body.classList.remove('menu');
  if (page !== 'add') resetTxForm(true);
  setTitle(page); renderAll();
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
    const t = mine().tx.find(x => x.id === editId), had = t.auto && t.auto.length;
    undoAuto(t); Object.assign(t, rec);
    toast((had && applyAuto(t)) || 'Transaction updated.');
    if (!had) t.auto = [];
  } else {
    const t = {id: 'T' + Date.now() + Math.floor(Math.random() * 100), userId: me.id, ...rec};
    mine().tx.push(t);
    toast(applyAuto(t) || 'Transaction added.');
  }
  save(); go('transactions');
}
function resetTxForm(silent) {
  editId = null; $('addTitle').textContent = 'Add Transaction';
  ['tDesc', 'tAmt', 'tNotes'].forEach(i => $(i).value = '');
  $('tDate').value = today(); $('tType').value = 'Expense'; typeCats();
  if (!silent) go('transactions');
}
function editTx(id) {
  const t = mine().tx.find(x => x.id === id);
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('show', p.id === 'add'));
  editId = id; $('addTitle').textContent = 'Edit Transaction'; setTitle('add');
  $('tDesc').value = t.description; $('tAmt').value = t.amount; $('tType').value = t.type; typeCats();
  if (![...$('tCat').options].some(o => o.value === t.category)) $('tCat').add(new Option(t.category));
  $('tCat').value = t.category; $('tDate').value = t.date; $('tNotes').value = t.notes;
}
function deleteTx(id) {
  if (!confirm('Delete this transaction?')) return;
  undoAuto(mine().tx.find(t => t.id === id));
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
      list.map(t => `<tr><td>${t.date}</td><td>${esc(t.description)}</td><td>${t.category}</td><td>${badge(t.type)}</td>
        <td class="${t.type === 'Income' ? 'inc' : 'exp'}">${t.type === 'Income' ? '+' : '-'}${rs(t.amount)}</td><td>${esc(t.notes)}</td>
        <td><button class="btn small" onclick="editTx('${t.id}')">Edit</button><button class="btn small red" onclick="deleteTx('${t.id}')">Delete</button></td></tr>`).join('')
    : '<tr><td>No transactions found. Use "Add Transaction" to create your first one.</td></tr>';
}

/* ---------- charts ---------- */
function draw(id, type, labels, datasets, extra) {
  if (typeof Chart === 'undefined') return toast('Charts could not load. Check your internet connection and refresh.', true);
  if (charts[id]) charts[id].destroy();
  if (Chart.defaults) Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
  charts[id] = new Chart($(id), {type, data: {labels, datasets}, options: Object.assign({responsive: true}, extra || {})});
}
const COLORS = ['#193A65', '#3978D8', '#20A67A', '#E8A23A', '#7C6BC4', '#2BA3B8', '#D9667A', '#8A99B0'];
function byCategory(list) {  // {category: total}
  const o = {}; list.forEach(t => o[t.category] = (o[t.category] || 0) + t.amount); return o;
}

const badge = type => `<span class="pill ${type === 'Income' ? 'inc' : 'exp'}">${type}</span>`;

function quickAdd(type) { go('add'); $('tType').value = type; typeCats(); }

/* ---------- dashboard ---------- */
function renderDashboard() {
  const tx = mine().tx, b = mine().budget;
  const inc = sum(tx.filter(t => t.type === 'Income')), exp = sum(tx.filter(t => t.type === 'Expense'));
  const monthExp = sum(tx.filter(t => t.type === 'Expense' && t.date.startsWith(thisMonth())));
  const monthInc = sum(tx.filter(t => t.type === 'Income' && t.date.startsWith(thisMonth())));
  const remain = b.total ? b.total - monthExp : 0, bal = inc - exp;
  const card = (l, v, cls, tip) => `<div class="card ${cls || ''}" title="${tip}"><small>${l}</small><b>${rs(v)}</b></div>`;
  const gs = mine().goals, gt = gs.reduce((s, g) => s + g.target, 0), gv = gs.reduce((s, g) => s + g.saved, 0);
  const pct = gt ? Math.round(gv / gt * 100) : 0;
  $('cards').innerHTML = card('Total Balance', bal, bal < 0 ? 'neg' : 'green', 'All income minus all expenses') +
    card('Total Income', inc, 'in', 'All money received') + card('Total Expenses', exp, 'out', 'All money spent') +
    card('Monthly Budget', b.total, '', 'Your spending limit per month') +
    card('Remaining Budget', remain, remain < 0 ? 'neg' : '', 'Budget minus this month’s expenses') +
    `<div class="card" title="Money saved across all goals"><small>Savings Progress</small><b>${pct}%</b><div class="bar"><div style="width:${Math.min(pct, 100)}%"></div></div></div>`;
  ['wallet', 'down', 'up', 'budget', 'left', 'goals'].forEach((k, i) => $('cards').querySelectorAll('small')[i].insertAdjacentHTML('beforebegin', `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[k]}"/></svg>`));
  const used = b.total ? Math.round(monthExp / b.total * 100) : 0;
  $('dashBudget').innerHTML = b.total ? `${rs(monthExp)} of ${rs(b.total)} used (${used}%)<div class="bar ${used > 100 ? 'over' : used >= 80 ? 'warn' : ''}"><div style="width:${Math.min(used, 100)}%"></div></div>`
    : '<p class="muted">No budget yet.</p><button class="btn small" onclick="go(\'budget\')">Set a budget</button>';
  const cats = byCategory(tx.filter(t => t.type === 'Expense'));
  const top = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
  const goals = mine().goals, tgt = sum(goals.map(g => ({amount: g.target}))), sv = sum(goals.map(g => ({amount: g.saved})));
  $('monthInfo').innerHTML = `<p>Income this month: <b class="inc">${rs(monthInc)}</b></p><p>Expenses this month: <b class="exp">${rs(monthExp)}</b></p>
    <p>Highest spending category: <b>${top ? top[0] + ' (' + rs(top[1]) + ')' : 'No expenses yet'}</b></p>
    <p>Remaining budget: <b>${b.total ? rs(remain) : 'No budget set'}</b></p>
    <p>Savings progress: <b>${goals.length ? rs(sv) + ' of ' + rs(tgt) + ' (' + Math.round(sv / tgt * 100 || 0) + '%)' : 'No goals yet'}</b></p>`;
  const tip = !tx.length ? 'Add your first income or expense to see your summary.'
    : monthExp > monthInc ? 'You have spent more than you received this month. Delay purchases that can wait.'
    : !gs.length ? 'Create a savings goal and put aside a small amount each week.'
    : top ? `Your biggest expense overall is ${top[0]}. A category limit can help control it.` : 'You are on track. Keep recording daily.';
  $('dashAlert').innerHTML = budgetAlert(b.total, monthExp, 'Monthly budget') + EXP_CATS.map(c => budgetAlert(b.cats[c], sum(tx.filter(t => t.type === 'Expense' && t.category === c && t.date.startsWith(thisMonth()))), c + ' budget')).join('') + `<div class="alert tip">${tip}</div>`;
  const recent = [...tx].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  $('recent').innerHTML = recent.length ? '<table><tr><th>Description</th><th>Category</th><th>Date</th><th>Amount</th><th>Type</th></tr>' + recent.map(t => `<tr><td>${esc(t.description)}</td><td>${esc(t.category)}</td><td>${t.date}</td><td>${rs(t.amount)}</td><td>${badge(t.type)}</td></tr>`).join('') + '</table>' : '<p class="muted">No transactions yet. Use Add Transaction to record your first one.</p>';
  const now = new Date(), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  $('safe').innerHTML = b.total ? `<small>Safe to spend per day</small><b>${rs(Math.max(Math.floor(remain / days), 0))}</b><small>${days} day(s) left this month</small>`
    : '<small>Safe to spend per day</small><b>Set a budget</b><small>to see your daily limit</small>';
  const ms = lastMonths(6), total = type => ms.map(m => sum(tx.filter(t => t.type === type && t.date.startsWith(m))));
  const names = ms.map(m => new Date(m + '-01T00:00').toLocaleString('en', {month: 'short'}));
  draw('chInc', 'bar', names, [{label: 'Income', data: total('Income'), backgroundColor: '#20A67A', borderRadius: 6, maxBarThickness: 22},
    {label: 'Expenses', data: total('Expense'), backgroundColor: '#3978D8', borderRadius: 6, maxBarThickness: 22}],
    {maintainAspectRatio: false, scales: {x: {grid: {display: false}}, y: {beginAtZero: true, border: {display: false}}}, plugins: {legend: {position: 'bottom', labels: {usePointStyle: true}}}});
  const has = Object.keys(cats).length;
  draw('chExp', 'doughnut', has ? Object.keys(cats) : ['No expenses yet'], [{data: has ? Object.values(cats) : [1], backgroundColor: has ? COLORS : ['#E6ECF5'], borderWidth: 2}],
    {maintainAspectRatio: false, cutout: '72%', plugins: {legend: {position: 'bottom', labels: {usePointStyle: true, boxWidth: 8}}}});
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
  $('bCats').innerHTML = EXP_CATS.map(c => `<div><label>${c}</label><input type="number" min="0" id="bc_${c}" placeholder="No limit" value="${b.cats[c] || ''}"></div>`).join('');
  const exp = mine().tx.filter(t => t.type === 'Expense' && t.date.startsWith(thisMonth()));
  const bar = (label, limit, spent) => {
    const p = spent / limit * 100, cls = p > 100 ? 'over' : p >= 80 ? 'warn' : p >= 50 ? 'mid' : '';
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

/* ---------- auto save: a chosen % of each income is recorded in a goal ---------- */
function applyAuto(t) {
  t.auto = [];
  if (t.type !== 'Income') return '';
  const done = [];
  mine().goals.forEach(g => {
    if (!g.auto || g.done) return;
    const amount = Math.min(Math.round(t.amount * g.auto) / 100, g.target - g.saved);
    if (!(amount > 0)) return;
    g.saved += amount; g.done = g.saved >= g.target;
    t.auto.push({goal: g.id, amount}); done.push(`${rs(amount)} to ${g.name}`);
  });
  return done.length ? 'Auto Save: ' + done.join(', ') : '';
}
function undoAuto(t) {
  (t.auto || []).forEach(a => {
    const g = goal(a.goal); if (!g) return;
    g.saved = Math.max(g.saved - a.amount, 0); g.done = g.saved >= g.target;
  });
}
function setAuto(id) {
  const g = goal(id), input = prompt('Save what % of every new income in this goal? (0 turns it off)', g.auto || 10);
  if (input === null) return;
  const v = Number(input), others = mine().goals.reduce((s, x) => s + (x.id === id ? 0 : x.auto || 0), 0);
  if (!(v >= 0 && v + others <= 100)) return toast(`Enter a number from 0 to ${100 - others}.`, true);
  g.auto = v; save(); renderAll(); toast(v ? `Auto Save on: ${v}% of each new income.` : 'Auto Save off.');
}

/* ---------- savings goals ---------- */
function renderGoals() {
  $('goalList').innerHTML = mine().goals.map(g => {
    const p = Math.min(g.saved / g.target * 100, 100);
    return `<div class="box"><h3>${esc(g.name)} ${g.done ? '<span class="ok">✔ Completed</span>' : ''}</h3>
      Saved ${rs(g.saved)} of ${rs(g.target)} – remaining ${rs(Math.max(g.target - g.saved, 0))} <b class="pct">${Math.round(p)}%</b>
      <div class="bar"><div style="width:${p}%"></div></div>
      <button class="btn small" onclick="addMoney('${g.id}')">Add money</button>
      <button class="btn small light" onclick="setAuto('${g.id}')">Auto Save: ${g.auto ? g.auto + '%' : 'off'}</button>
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
  const v = parseFloat(prompt('How much do you want to add (Rs.)? Use a minus sign to take money out.'));
  const g = goal(id);
  if (!v || g.saved + v < 0) return toast('Enter a valid amount.', true);
  g.saved += v; g.done = g.saved >= g.target;
  save(); renderAll(); toast('Savings updated.');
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
  $('repStats').innerHTML = c('Total income', rs(sum(inn))) + c('Total expenses', rs(sum(ex))) + c('Net savings', rs(sum(inn) - sum(ex))) + c('Highest spending', top ? top[0] : 'None');
  // last 6 weeks
  const weeks = [], d = new Date(); d.setDate(d.getDate() - 35);
  for (let i = 0; i < 6; i++) { weeks.push(weekStart(isoDate(d))); d.setDate(d.getDate() + 7); }
  draw('chWeek', 'bar', weeks.map(w => 'Wk ' + w.slice(5)), [
    {label: 'Income', backgroundColor: '#20A67A', data: weeks.map(w => sum(inn.filter(t => weekStart(t.date) === w)))},
    {label: 'Expenses', backgroundColor: '#D9534F', data: weeks.map(w => sum(ex.filter(t => weekStart(t.date) === w)))}]);
  const months = lastMonths(6);
  draw('chTrend', 'line', months, [
    {label: 'Income', borderColor: '#20A67A', data: months.map(m => sum(inn.filter(t => t.date.startsWith(m))))},
    {label: 'Expenses', borderColor: '#D9534F', data: months.map(m => sum(ex.filter(t => t.date.startsWith(m))))}]);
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
      upgrade(d); db.data[me.id] = d; save(); renderAll(); toast('Backup restored.');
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
  const catIn = newCat(Object.keys(RENAMED).find(k => k.toLowerCase() === String(row.category).trim().toLowerCase()) || String(row.category || '').trim(), type === 'income' ? 'Income' : 'Expense').toLowerCase();
  const rec = {description: String(row.description || '').trim(), amount: parseFloat(row.amount),
    type: type === 'income' ? 'Income' : type === 'expense' ? 'Expense' : '',
    category: CATS.find(c => c.toLowerCase() === catIn) || '', date: isoDate(row.date instanceof Date ? new Date(row.date.getTime() + 3600000) : row.date), notes: String(row.notes || '')};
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

/* ---------- savings wheel ---------- */
// [label on wheel, challenge, explanation, colour]
const WHEEL = [
  ['Save Rs. 50', 'Save Rs. 50 Today', 'Put Rs. 50 aside and record it in a savings goal.', '#101D38'],
  ['Save Rs. 100', 'Save Rs. 100 This Week', 'About Rs. 15 a day gets you there.', '#2864B8'],
  ['No extras', 'Avoid Unnecessary Spending', 'Buy only what you truly need today.', '#101D38'],
  ['Track all', 'Track All Expenses Today', 'Record every expense, however small.', '#2864B8'],
  ['Eat in', 'Avoid Outside Food', 'Eat at home or the hostel mess and keep the difference.', '#101D38'],
  ['Check budget', 'Review Your Monthly Budget', 'Open Budget Manager and see which limit is close.', '#2864B8'],
  ['Cheap travel', 'Reduce Transport Expenses', 'Walk short distances, share a ride or take the bus.', '#101D38'],
  ['Add savings', 'Add Money to Savings', 'Open Savings Goals and add any amount you can.', '#2864B8']];
let turn = 0;
function drawWheel() {
  const x = $('wheelCv').getContext && $('wheelCv').getContext('2d'); if (!x) return;
  WHEEL.forEach((w, i) => {
    const a = -Math.PI / 2 + i * Math.PI / 4;
    x.beginPath(); x.moveTo(300, 300); x.arc(300, 300, 296, a, a + Math.PI / 4); x.fillStyle = w[3]; x.fill();
    x.strokeStyle = '#D4AF5A'; x.lineWidth = 4; x.stroke();
    x.save(); x.translate(300, 300); x.rotate(a + Math.PI / 8); x.fillStyle = '#fff';
    x.font = 'bold 26px "Plus Jakarta Sans", sans-serif'; x.textAlign = 'right'; x.textBaseline = 'middle'; x.fillText(w[0], 275, 0); x.restore();
  });
  x.beginPath(); x.arc(300, 300, 46, 0, 7); x.fillStyle = '#fff'; x.fill();
}
function spin() {
  const i = Math.floor(Math.random() * WHEEL.length), user = me.id;
  turn += 1800 + (360 - (i * 45 + 22.5) - turn % 360 + 720) % 360;  // stop segment i under the pointer
  $('spinBtn').disabled = true; $('spinResult').innerHTML = '<p class="muted">Spinning…</p>';
  $('wheelCv').style.transform = `rotate(${turn}deg)`;
  setTimeout(() => {
    $('spinBtn').disabled = false; $('spinBtn').textContent = 'Spin again'; $('spinBtn').classList.add('again');
    $('spinResult').innerHTML = me && me.id === user ? `<h3>${WHEEL[i][1]}</h3><p>${WHEEL[i][2]}</p>` : '';
  }, 4200);
}

/* ---------- menu icons (inline SVG) ---------- */
const ICONS = {wallet: 'M3 7h18v13H3zM3 7l13-4v4M16 13.5h2', down: 'M12 4v15M6 13l6 6 6-6', up: 'M12 20V5M6 11l6-6 6 6', left: 'M5 12l5 5 9-11',
  dashboard: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', transactions: 'M7 7h13l-3-3M17 17H4l3 3',
  add: 'M12 5v14M5 12h14', budget: 'M12 3a9 9 0 1 0 9 9h-9z', goals: 'M5 21V4h13l-3 4 3 4H5', wheel: 'M12 3a9 9 0 1 0 .1 0M12 3v18M3 12h18',
  reports: 'M5 20V11M12 20V4M19 20v-6', excel: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7', profile: 'M12 4a4 4 0 1 0 .1 0M4 21c1-9 15-9 16 0',
  about: 'M12 3a9 9 0 1 0 .1 0M12 11v6M12 7v1', logout: 'M10 4H4v16h6M9 12h11l-4-4M20 12l-4 4'};
function decorate() {
  document.querySelectorAll('nav button').forEach(b => b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[b.dataset.page || b.dataset.icon]}"/></svg>`));
}

/* ---------- draw everything ---------- */
function renderAll() {
  if (!me) return;
  $('topName').textContent = me.name; $('avatar').textContent = me.name.charAt(0).toUpperCase();
  renderDashboard(); renderTx(); renderBudget(); renderGoals(); renderReports(); renderProfile();
}

/* ---------- demo account (created automatically if missing) ---------- */
function ensureDemo() {
  if (db.users.some(u => u.username === 'demo')) return;
  db.users.push({id: 'AMF1000', name: 'Demo User', username: 'demo', password: 'demo123'});
  const d = n => { const x = new Date(); x.setDate(x.getDate() - n); return isoDate(x); };
  const mk = (i, description, amount, type, category, ago) => ({id: 'TDEMO' + i, userId: 'AMF1000', description, amount, type, category, date: d(ago), notes: ''});
  db.data['AMF1000'] = {budget: {total: 40000, cats: {Food: 12000}}, goals: [{id: 'GDEMO1', name: 'New Laptop', target: 150000, saved: 45000, done: false}],
    tx: [mk(1, 'Monthly salary', 60000, 'Income', 'Salary', 10), mk(2, 'Freelance project', 15000, 'Income', 'Freelancing / Part-time Income', 6),
         mk(3, 'Groceries', 6500, 'Expense', 'Food', 8), mk(4, 'Bus card', 2000, 'Expense', 'Transport', 5),
         mk(5, 'Semester books', 8000, 'Expense', 'Books & Stationery', 4), mk(6, 'Electricity bill', 7500, 'Expense', 'Bills', 3), mk(7, 'Cinema', 1500, 'Expense', 'Entertainment', 1)]};
  save();
}

/* ---------- start ---------- */
ensureDemo();
$('lPass').addEventListener('keydown', e => { if (e.key === 'Enter') login(); });
$('rPass2').addEventListener('keydown', e => { if (e.key === 'Enter') register(); });
typeCats(); decorate(); drawWheel();
fillSelect('fCat', CATS, 'All categories');
$('tDate').value = today();
if (db.session) startApp();
