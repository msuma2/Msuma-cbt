let notesData = [];
let articlesData = [];
let drugsData = [];
let studentsData = [];
let requestsData = [];

async function loadPortalData() {
  const [nRes, aRes, dRes] = await Promise.all([
    sb.from('cbt_notes').select('*').order('created_at', { ascending: false }),
    sb.from('cbt_articles').select('*').order('created_at', { ascending: false }),
    sb.from('cbt_drugs').select('*').order('name', { ascending: true })
  ]);
  notesData = nRes.data || [];
  articlesData = aRes.data || [];
  drugsData = dRes.data || [];
  renderNotes();
  renderArticles();
  renderDrugs();
}

// NOTES ZA AFYA
function renderNotes() {
  const q = document.getElementById('notesSearch').value.trim().toLowerCase();
  const cFilter = document.getElementById('notesCourseFilter').value;
  const list = notesData.filter(n =>
    (!cFilter || n.course === cFilter) &&
    (!q || n.title.toLowerCase().includes(q) || n.description.toLowerCase().includes(q))
  );
  document.getElementById('notesGrid').innerHTML = list.map(n => `
    <div class="card">
      <div class="row between"><span class="badge b-amber">${esc(n.file_type)}</span><span class="badge b-green">${esc(n.level)}</span></div>
      <h3 style="margin:8px 0 4px;">${esc(n.title)}</h3>
      <div class="small-note mb10">${esc(n.course)} | ${esc(n.file_size || 'Link')} | Downloads: <b>${n.downloads || 0}</b></div>
      <p style="font-size:13px;color:#475569;margin:0 0 10px;">${esc(n.description || 'Nyaraka ya kusomea.')}</p>
      <button class="btn btn-success btn-block" style="margin-top:0;" onclick="downloadNote(${n.id})">⬇️ Pakua Notes</button>
    </div>`).join('') || '<div class="card">Bado hakuna notes kwenye kipengele hiki.</div>';
}

async function downloadNote(id) {
  const n = notesData.find(x => x.id === id);
  if (!n) return;
  await sb.rpc('increment_cbt_note_dl', { row_id: id });
  n.downloads = (n.downloads || 0) + 1;
  renderNotes();
  window.open(n.file_url, '_blank');
}

// MAJARIDA / MAKALA
function renderArticles() {
  const q = document.getElementById('articlesSearch').value.trim().toLowerCase();
  const list = articlesData.filter(a => !q || a.title.toLowerCase().includes(q) || a.content.toLowerCase().includes(q));
  document.getElementById('articlesGrid').innerHTML = list.map(a => `
    <div class="card">
      <span class="badge b-green">${esc(a.category)}</span>
      <h3 style="margin:8px 0 4px;">${esc(a.title)}</h3>
      <p style="font-size:13px;color:#475569;">${esc(a.summary || a.content.slice(0, 120))}</p>
      <button class="btn btn-info btn-sm" onclick="openArticleModal(${a.id})">Soma Jarida Kamili</button>
    </div>`).join('') || '<div class="card">Hakuna majarida bado. Admin anaweza kupakia kupitia Admin Panel.</div>';
}

function openArticleModal(id) {
  const a = articlesData.find(x => x.id === id);
  if (!a) return;
  openModal(a.title, `<span class="badge b-green">${esc(a.category)}</span><div style="margin-top:10px;line-height:1.7;white-space:pre-line;">${esc(a.content)}</div>`);
}

// TAARIFA ZA DAWA
function renderDrugs() {
  const q = document.getElementById('drugsSearch').value.trim().toLowerCase();
  const list = drugsData.filter(d => !q || d.name.toLowerCase().includes(q) || d.drug_class.toLowerCase().includes(q) || d.uses.toLowerCase().includes(q));
  document.getElementById('drugsGrid').innerHTML = list.map(d => `
    <div class="card">
      <span class="badge b-blue">${esc(d.drug_class || 'Dawa')}</span>
      <h3 style="margin:8px 0 4px;">${esc(d.name)}</h3>
      <div class="small-note mb10">Brands: ${esc(d.brands || '-')}</div>
      <p style="font-size:13px;color:#334155;">${esc(d.uses).slice(0, 110)}...</p>
      <button class="btn btn-primary btn-sm" onclick="openDrugModal(${d.id})">Soma Maelezo Kamili</button>
    </div>`).join('') || '<div class="card">Hakuna taarifa za dawa bado.</div>';
}

function openDrugModal(id) {
  const d = drugsData.find(x => x.id === id);
  if (!d) return;
  openModal(d.name, `
    <span class="badge b-blue">${esc(d.drug_class)}</span>
    <p><b>Brands:</b> ${esc(d.brands || '-')}</p>
    <p><b>Matumizi:</b><br/>${esc(d.uses)}</p>
    <p><b>Kipimo:</b><br/>${esc(d.dosage)}</p>
    <p><b>Madhara:</b><br/>${esc(d.side_effects)}</p>
    <p style="color:#DC2626;"><b>Tahadhari:</b><br/>${esc(d.warnings)}</p>
  `);
}

// OMBA NOTES
async function submitNoteRequest() {
  const sender_name = document.getElementById('reqName').value.trim();
  const contact = document.getElementById('reqContact').value.trim();
  const course = document.getElementById('reqCourse').value;
  const message = document.getElementById('reqMsg').value.trim();
  if (!sender_name || !message) return showToast('Jaza Jina na Unachoomba');
  const { error } = await sb.from('cbt_requests').insert([{ sender_name, contact, course, message }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  ['reqName', 'reqContact', 'reqMsg'].forEach(id => document.getElementById(id).value = '');
  showToast('Ombi lako limetumwa kwa Admin!');
}

// ADMIN AUTH & TABS
async function checkAdminSession() {
  const { data } = await sb.auth.getSession();
  isAdminLoggedIn = !!data.session;
  updateAdminActionVisibility();
  document.getElementById('adminLoginCard').classList.toggle('hidden', isAdminLoggedIn);
  document.getElementById('adminWorkCard').classList.toggle('hidden', !isAdminLoggedIn);
  if (isAdminLoggedIn) refreshAdminData();
}

async function adminLogin() {
  const email = document.getElementById('admEmail').value.trim(), password = document.getElementById('admPass').value;
  if (!email || !password) return showToast('Jaza Email na Password');
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return showToast('Imeshindikana: ' + error.message);
  document.getElementById('admPass').value = '';
  showToast('Karibu Admin!');
  checkAdminSession();
}

async function adminLogout() {
  await sb.auth.signOut();
  isAdminLoggedIn = false;
  checkAdminSession();
}

function showAdmTab(tab, btn) {
  ['exams', 'users', 'notes', 'content', 'ticker'].forEach(t => document.getElementById('admTab-' + t).classList.add('hidden'));
  document.querySelectorAll('#adminWorkCard .pill-tab').forEach(b => b.classList.remove('active'));
  document.getElementById('admTab-' + tab).classList.remove('hidden');
  btn.classList.add('active');
}

async function refreshAdminData() {
  await Promise.all([loadExams(), loadPortalData(), loadTicker()]);

  document.getElementById('admExamsList').innerHTML = examsList.map(e => `
    <div class="row between" style="padding:8px 0;border-bottom:1px solid #E2E8F0;">
      <div><b>${esc(e.title)}</b> <small class="muted">(${questionCounts[e.id] || 0} maswali)</small></div>
      <button class="btn btn-danger btn-sm" onclick="deleteExam(${e.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Hakuna mitihani.</p>';

  const sel = document.getElementById('admQExamSelect');
  sel.innerHTML = examsList.map(e => `<option value="${e.id}">${esc(e.title)}</option>`).join('');
  if (examsList.length) loadAdminQuestions();

  const [stRes, rqRes, tkRes] = await Promise.all([
    sb.from('cbt_students').select('*').order('id', { ascending: false }),
    sb.from('cbt_requests').select('*').order('created_at', { ascending: false }),
    sb.from('cbt_settings').select('ticker_notice').eq('id', 1).maybeSingle()
  ]);

  studentsData = stRes.data || [];
  requestsData = rqRes.data || [];
  if (tkRes.data) document.getElementById('setTickerInput').value = tkRes.data.ticker_notice || '';

  document.getElementById('admStudentsList').innerHTML = studentsData.map(s => `
    <div class="row between" style="padding:8px 0;border-bottom:1px solid #E2E8F0;">
      <div><b>${esc(s.full_name)}</b> (@${esc(s.username)})<br/><small class="muted">${esc(s.category)} | ${esc(s.phone || '-')}</small></div>
      <div class="row">
        <button class="btn ${s.is_active ? 'btn-warning' : 'btn-success'} btn-sm" onclick="toggleStudentActive(${s.id}, ${s.is_active})">${s.is_active ? 'Funga' : 'Fungua'}</button>
        <button class="btn btn-danger btn-sm" onclick="deleteStudent(${s.id})">Futa</button>
      </div>
    </div>`).join('') || '<p class="muted">Hakuna mtumiaji aliyesajiliwa bado.</p>';

  document.getElementById('admNotesList').innerHTML = notesData.map(n => `
    <div class="row between" style="padding:8px 0;border-bottom:1px solid #E2E8F0;">
      <div><b>${esc(n.title)}</b> <small class="muted">(${esc(n.course)})</small></div>
      <button class="btn btn-danger btn-sm" onclick="deleteNoteFile(${n.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Hakuna notes.</p>';

  document.getElementById('admArticlesList').innerHTML = articlesData.map(a => `
    <div class="row between" style="padding:6px 0;border-bottom:1px solid #E2E8F0;">
      <span><b>${esc(a.title)}</b></span>
      <button class="btn btn-danger btn-sm" onclick="deleteArticle(${a.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Hakuna majarida.</p>';

  document.getElementById('admDrugsList').innerHTML = drugsData.map(d => `
    <div class="row between" style="padding:6px 0;border-bottom:1px solid #E2E8F0;">
      <span><b>${esc(d.name)}</b></span>
      <button class="btn btn-danger btn-sm" onclick="deleteDrug(${d.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Hakuna dawa.</p>';

  document.getElementById('admRequestsList').innerHTML = requestsData.map(r => `
    <div class="card" style="margin-bottom:8px;padding:12px;">
      <div class="row between"><b>${esc(r.sender_name)} (${esc(r.course)})</b><button class="btn btn-danger btn-sm" onclick="deleteNoteRequest(${r.id})">Futa</button></div>
      <div class="small-note">Simu/Email: ${esc(r.contact || '-')}</div>
      <p style="margin:6px 0 0;font-size:13px;">${esc(r.message)}</p>
    </div>`).join('') || '<p class="muted">Hakuna maombi mapya.</p>';
}

// EXAMS & QUESTIONS CRUD
async function createExam() {
  const title = document.getElementById('newExTitle').value.trim(), category = document.getElementById('newExCat').value;
  const duration_minutes = parseInt(document.getElementById('newExDur').value, 10) || 30, pass_mark = parseInt(document.getElementById('newExPass').value, 10) || 70;
  const description = document.getElementById('newExDesc').value.trim();
  if (!title) return showToast('Weka jina la mtihani');
  const { error } = await sb.from('cbt_exams').insert([{ title, category, duration_minutes, pass_mark, description }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  document.getElementById('newExTitle').value = ''; document.getElementById('newExDesc').value = '';
  showToast('Mtihani umeundwa!'); refreshAdminData();
}

async function deleteExam(id) {
  if (!confirm('Futa mtihani huu na maswali yake yote?')) return;
  await sb.from('cbt_exams').delete().eq('id', id);
  showToast('Mtihani umefutwa'); refreshAdminData();
}

async function loadAdminQuestions() {
  const examId = parseInt(document.getElementById('admQExamSelect').value, 10);
  if (!examId) return;
  const { data } = await sb.from('cbt_questions').select('*').eq('exam_id', examId).order('id', { ascending: false });
  document.getElementById('admQuestionsList').innerHTML = (data || []).map(q => `
    <div class="row between" style="padding:7px 0;border-bottom:1px solid #E2E8F0;">
      <div style="flex:1;font-size:12.5px;"><b>${esc(q.question_text)}</b> <span class="badge b-green">${q.correct_option}</span></div>
      <button class="btn btn-danger btn-sm" onclick="deleteQuestion(${q.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Mtihani huu hauna maswali bado.</p>';
}

async function addSingleQuestion() {
  const exam_id = parseInt(document.getElementById('admQExamSelect').value, 10);
  const question_text = document.getElementById('qText').value.trim();
  const option_a = document.getElementById('qA').value.trim(), option_b = document.getElementById('qB').value.trim();
  const option_c = document.getElementById('qC').value.trim(), option_d = document.getElementById('qD').value.trim();
  const correct_option = document.getElementById('qCorrect').value, explanation = document.getElementById('qExp').value.trim();
  if (!exam_id || !question_text || !option_a || !option_b || !option_c || !option_d) return showToast('Jaza swali na chaguo A, B, C, D');
  const { error } = await sb.from('cbt_questions').insert([{ exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  ['qText', 'qA', 'qB', 'qC', 'qD', 'qExp'].forEach(id => document.getElementById(id).value = '');
  showToast('Swali limeongezwa!'); refreshAdminData();
}

async function importBulkQuestions() {
  const exam_id = parseInt(document.getElementById('admQExamSelect').value, 10), raw = document.getElementById('qBulkText').value.trim();
  if (!exam_id || !raw) return showToast('Chagua mtihani na weka maswali');
  const rows = [];
  for (const line of raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean)) {
    const parts = line.split('|').map(p => p.trim());
    if (parts.length < 6) continue;
    const ans = parts[5].toUpperCase();
    if (!['A', 'B', 'C', 'D'].includes(ans)) continue;
    rows.push({ exam_id, question_text: parts[0], option_a: parts[1], option_b: parts[2], option_c: parts[3], option_d: parts[4], correct_option: ans, explanation: parts[6] || '' });
  }
  if (!rows.length) return showToast('Hakuna swali lililosomwa (tumia |)');
  const { error } = await sb.from('cbt_questions').insert(rows);
  if (error) return showToast('Hitilafu: ' + error.message);
  document.getElementById('qBulkText').value = '';
  showToast(`Maswali ${rows.length} yamepakiwa!`); refreshAdminData();
}

async function deleteQuestion(id) { await sb.from('cbt_questions').delete().eq('id', id); showToast('Swali limefutwa'); refreshAdminData(); }

// ADMIN-ONLY STUDENT CRUD
async function adminCreateStudent() {
  const full_name = document.getElementById('stFullName').value.trim(), username = document.getElementById('stUsername').value.trim();
  const category = document.getElementById('stCat').value, phone = document.getElementById('stPhone').value.trim(), password = document.getElementById('stPass').value;
  if (!full_name || !username || !password) return showToast('Jaza Jina, Username na Password');
  const { error } = await sb.from('cbt_students').insert([{ full_name, username, category, phone, password, is_active: true }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  ['stFullName', 'stUsername', 'stPhone', 'stPass'].forEach(id => document.getElementById(id).value = '');
  showToast('Mtumiaji amesajiliwa!'); refreshAdminData();
}

async function toggleStudentActive(id, cur) {
  await sb.from('cbt_students').update({ is_active: !cur }).eq('id', id);
  showToast(!cur ? 'Akaunti imefunguliwa' : 'Akaunti imefungwa'); refreshAdminData();
}

async function deleteStudent(id) {
  if (!confirm('Futa mtumiaji huyu?')) return;
  await sb.from('cbt_students').delete().eq('id', id);
  showToast('Mtumiaji amefutwa'); refreshAdminData();
}

// NOTES UPLOAD
async function uploadNoteFile() {
  const course = document.getElementById('ntCourse').value, level = document.getElementById('ntLevel').value;
  const title = document.getElementById('ntTitle').value.trim(), description = document.getElementById('ntDesc').value.trim();
  const file = document.getElementById('ntFile').files[0], extUrl = document.getElementById('ntExtUrl').value.trim();
  if (!title) return showToast('Weka kichwa cha notes');
  if (!file && !extUrl) return showToast('Chagua faili au weka link');

  const btn = document.getElementById('btnUploadNote');
  btn.disabled = true; btn.textContent = 'Inapakia...';
  try {
    let file_url = extUrl, storage_path = '', file_type = 'LINK', file_size = 'External';
    if (file) {
      storage_path = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      const { error: upErr } = await sb.storage.from('cbt-files').upload(storage_path, file);
      if (upErr) throw upErr;
      file_url = sb.storage.from('cbt-files').getPublicUrl(storage_path).data.publicUrl;
      file_type = (file.name.split('.').pop() || 'FILE').toUpperCase();
      file_size = file.size >= 1048576 ? (file.size / 1048576).toFixed(2) + ' MB' : Math.max(1, Math.round(file.size / 1024)) + ' KB';
    }
    const { error: dbErr } = await sb.from('cbt_notes').insert([{ course, level, title, description, file_type, file_size, file_url, storage_path }]);
    if (dbErr) throw dbErr;
    document.getElementById('ntTitle').value = ''; document.getElementById('ntDesc').value = '';
    document.getElementById('ntFile').value = ''; document.getElementById('ntExtUrl').value = '';
    showToast('Notes zimepakiwa!'); refreshAdminData();
  } catch (e) { showToast('Hitilafu: ' + (e.message || e)); }
  finally { btn.disabled = false; btn.textContent = '⬆️ Pakia Notes Sasa'; }
}

async function deleteNoteFile(id) {
  const n = notesData.find(x => x.id === id);
  if (n && n.storage_path) await sb.storage.from('cbt-files').remove([n.storage_path]);
  await sb.from('cbt_notes').delete().eq('id', id);
  showToast('Notes zimefutwa'); refreshAdminData();
}

// ARTICLES, DRUGS, TICKER & REQUESTS
async function saveArticle() {
  const title = document.getElementById('artTitle').value.trim(), category = document.getElementById('artCat').value.trim() || 'Jarida';
  const summary = document.getElementById('artSum').value.trim(), content = document.getElementById('artBody').value.trim();
  if (!title || !content) return showToast('Jaza kichwa na maudhui');
  const { error } = await sb.from('cbt_articles').insert([{ title, category, summary, content }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  ['artTitle', 'artSum', 'artBody'].forEach(id => document.getElementById(id).value = '');
  showToast('Jarida limechapishwa!'); refreshAdminData();
}
async function deleteArticle(id) { await sb.from('cbt_articles').delete().eq('id', id); showToast('Limefutwa'); refreshAdminData(); }

async function saveDrug() {
  const payload = {
    name: document.getElementById('drName').value.trim(), brands: document.getElementById('drBrands').value.trim(),
    drug_class: document.getElementById('drClass').value.trim(), uses: document.getElementById('drUses').value.trim(),
    dosage: document.getElementById('drDose').value.trim(), side_effects: document.getElementById('drSide').value.trim(),
    warnings: document.getElementById('drWarn').value.trim()
  };
  if (!payload.name) return showToast('Weka jina la dawa');
  const { error } = await sb.from('cbt_drugs').insert([payload]);
  if (error) return showToast('Hitilafu: ' + error.message);
  ['drName', 'drBrands', 'drClass', 'drUses', 'drDose', 'drSide', 'drWarn'].forEach(id => document.getElementById(id).value = '');
  showToast('Dawa imehifadhiwa!'); refreshAdminData();
}
async function deleteDrug(id) { await sb.from('cbt_drugs').delete().eq('id', id); showToast('Imefutwa'); refreshAdminData(); }

async function saveTickerNotice() {
  const msg = document.getElementById('setTickerInput').value.trim();
  if (!msg) return showToast('Andika tangazo kwanza');
  const { error } = await sb.from('cbt_settings').upsert([{ id: 1, ticker_notice: msg }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  document.getElementById('tickerText').textContent = msg;
  showToast('Tangazo limehifadhiwa!');
}

async function deleteNoteRequest(id) { await sb.from('cbt_requests').delete().eq('id', id); showToast('Ombi limefutwa'); refreshAdminData(); }

function openModal(title, html) {
  document.getElementById('modalTitle').textContent = title;
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalBg').classList.remove('hidden');
}
function closeModal() { document.getElementById('modalBg').classList.add('hidden'); }
