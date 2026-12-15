const SUPABASE_URL = 'https://slatzorgcldwmreyyktp.supabase.co/rest/v1/';
const SUPABASE_KEY = 'sb_publishable_D2hPTrCqssTMDM1jiKuyKg_yWGmxIkL';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let examsList = [];
let questionCounts = {};
let activeExam = null;
let activeQuestions = [];
let examMode = 'EXAM';
let currentIdx = 0;
let userAnswers = {};
let flaggedSet = new Set();
let timerInterval = null;
let secondsLeft = 0;
let totalDurationSec = 0;
let candidateInfo = { name: '', interviewNo: '' };

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.add('hidden'), 3200);
}

function goPage(page) {
  if (page !== 'exam' && timerInterval) {
    clearInterval(timerInterval); timerInterval = null;
  }
  ['home', 'exam', 'result', 'board', 'admin'].forEach(p => {
    document.getElementById('page-' + p).classList.add('hidden');
    const nb = document.getElementById('nav-' + p);
    if (nb) nb.classList.remove('active');
  });
  document.getElementById('page-' + page).classList.remove('hidden');
  const activeNav = document.getElementById('nav-' + page);
  if (activeNav) activeNav.classList.add('active');
  if (page === 'board') loadBoard();
  if (page === 'admin') checkAdminSession();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadExams() {
  const [exRes, qRes] = await Promise.all([
    sb.from('cbt_exams').select('*').eq('is_active', true).order('id', { ascending: false }),
    sb.from('cbt_questions').select('id, exam_id')
  ]);
  examsList = exRes.data || [];
  questionCounts = {};
  (qRes.data || []).forEach(q => {
    questionCounts[q.exam_id] = (questionCounts[q.exam_id] || 0) + 1;
  });
  renderExamsList();
}

function renderExamsList() {
  const cat = document.getElementById('catFilter').value;
  const list = examsList.filter(e => !cat || e.category === cat);
  const grid = document.getElementById('examsGrid');
  if (!list.length) {
    grid.innerHTML = '<div class="card">Hakuna mtihani kwenye kada hii bado.</div>';
    return;
  }
  grid.innerHTML = list.map(e => {
    const qCount = questionCounts[e.id] || 0;
    return `
      <div class="card">
        <span class="badge b-blue">${esc(e.category)}</span>
        <h3 style="margin:8px 0 6px;">${esc(e.title)}</h3>
        <p class="muted" style="font-size:13px;margin:0 0 10px;">${esc(e.description || 'Mtihani wa maandalizi ya usaili.')}</p>
        <div style="font-size:12.5px;margin-bottom:12px;">
          <b>Maswali:</b> ${qCount} | <b>Muda:</b> ${e.duration_minutes} Dakika | <b>Pass Mark:</b> ${e.pass_mark}%
        </div>
        <div class="row">
          <button class="btn btn-primary" style="flex:1;" onclick="startExam(${e.id}, 'EXAM')">🖥️ Exam Mode</button>
          <button class="btn btn-info" style="flex:1;" onclick="startExam(${e.id}, 'PRACTICE')">📖 Practice</button>
        </div>
      </div>`;
  }).join('');
}

async function startExam(examId, mode) {
  const name = document.getElementById('candName').value.trim();
  if (!name) {
    document.getElementById('candName').focus();
    return showToast('Tafadhali andika Jina Lako Kamili kwanza!');
  }
  const ex = examsList.find(x => x.id === examId);
  if (!ex) return;

  const { data: qs, error } = await sb.from('cbt_questions').select('*').eq('exam_id', examId).order('id', { ascending: true });
  if (error || !qs || !qs.length) return showToast('Mtihani huu bado hauna maswali!');

  activeExam = ex;
  activeQuestions = qs;
  examMode = mode;
  currentIdx = 0;
  userAnswers = {};
  flaggedSet = new Set();

  const randNo = String(Math.floor(1000 + Math.random() * 9000));
  candidateInfo = { name: name.toUpperCase(), interviewNo: `PSRS/26/MSUMA/${randNo}` };

  document.getElementById('exHeaderTitle').textContent = `${ex.title} (${mode === 'EXAM' ? 'EXAM MODE' : 'PRACTICE MODE'})`;
  document.getElementById('exHeaderCand').textContent = `Mtahiniwa: ${candidateInfo.name} | Namba: ${candidateInfo.interviewNo}`;

  goPage('exam');
  renderQuestion();
  renderPalette();

  const timerEl = document.getElementById('exTimer');
  timerEl.classList.remove('danger');
  if (mode === 'EXAM') {
    totalDurationSec = (ex.duration_minutes || 15) * 60;
    secondsLeft = totalDurationSec;
    updateTimerDisplay();
    timerInterval = setInterval(() => {
      secondsLeft--;
      updateTimerDisplay();
      if (secondsLeft <= 0) {
        clearInterval(timerInterval); timerInterval = null;
        showToast('Muda umeisha! Mtihani unatumwa...');
        finishAndGrade();
      }
    }, 1000);
  } else {
    totalDurationSec = 0;
    timerEl.textContent = 'Practice Mode';
  }
}

function updateTimerDisplay() {
  const m = Math.floor(secondsLeft / 60), s = secondsLeft % 60;
  const el = document.getElementById('exTimer');
  el.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  el.classList.toggle('danger', secondsLeft <= 120);
}

function renderQuestion() {
  const q = activeQuestions[currentIdx];
  document.getElementById('exQCounter').textContent = `Swali ${currentIdx + 1} / ${activeQuestions.length}`;
  document.getElementById('exQuestionText').textContent = `${currentIdx + 1}. ${q.question_text}`;
  document.getElementById('btnFlagQ').textContent = flaggedSet.has(q.id) ? '🚩 Ondoa Alama' : '🚩 Weka Alama (Flag)';

  const chosen = userAnswers[q.id];
  const opts = [
    { k: 'A', v: q.option_a }, { k: 'B', v: q.option_b },
    { k: 'C', v: q.option_c }, { k: 'D', v: q.option_d }
  ];

  document.getElementById('exOptionsBox').innerHTML = opts.map(o => {
    let cls = 'opt-item';
    if (examMode === 'PRACTICE' && chosen) {
      if (o.k === q.correct_option) cls += ' correct';
      else if (o.k === chosen) cls += ' wrong';
    } else if (chosen === o.k) {
      cls += ' selected';
    }
    return `<div class="${cls}" onclick="pickOption('${o.k}')"><span class="opt-key">${o.k}.</span><span>${esc(o.v)}</span></div>`;
  }).join('');

  const fb = document.getElementById('exPracticeFeedback');
  if (examMode === 'PRACTICE' && chosen) {
    const isOk = chosen === q.correct_option;
    fb.innerHTML = `<b style="color:${isOk ? '#16A34A' : '#DC2626'};">${isOk ? '✅ Sahihi!' : `❌ Si sahihi! Jibu sahihi ni ${q.correct_option}.`}</b><br/>${esc(q.explanation || '')}`;
    fb.classList.remove('hidden');
  } else {
    fb.classList.add('hidden');
  }
}

function pickOption(optKey) {
  const q = activeQuestions[currentIdx];
  userAnswers[q.id] = optKey;
  renderQuestion();
  renderPalette();
}

function toggleFlagCurrent() {
  const q = activeQuestions[currentIdx];
  if (flaggedSet.has(q.id)) flaggedSet.delete(q.id);
  else flaggedSet.add(q.id);
  renderQuestion();
  renderPalette();
}

function stepQuestion(delta) {
  const next = currentIdx + delta;
  if (next >= 0 && next < activeQuestions.length) {
    currentIdx = next;
    renderQuestion();
    renderPalette();
  }
}

function jumpQuestion(idx) {
  currentIdx = idx;
  renderQuestion();
  renderPalette();
}

function renderPalette() {
  document.getElementById('exPalette').innerHTML = activeQuestions.map((q, i) => {
    let cls = 'pal-btn';
    if (flaggedSet.has(q.id)) cls += ' flagged';
    else if (userAnswers[q.id]) cls += ' answered';
    if (i === currentIdx) cls += ' current';
    return `<button class="${cls}" onclick="jumpQuestion(${i})">${i + 1}</button>`;
  }).join('');
}

function confirmSubmitExam() {
  const unanswered = activeQuestions.filter(q => !userAnswers[q.id]).length;
  const msg = unanswered > 0
    ? `Bado kuna maswali ${unanswered} ambayo hujajibu. Una uhakika unataka ku-submit?`
    : 'Una uhakika unataka kumaliza na ku-submit mtihani wako?';
  if (confirm(msg)) finishAndGrade();
}

async function finishAndGrade() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  const timeTaken = examMode === 'EXAM' ? Math.max(1, totalDurationSec - secondsLeft) : 0;

  let correct = 0;
  activeQuestions.forEach(q => {
    if (userAnswers[q.id] === q.correct_option) correct++;
  });

  const total = activeQuestions.length;
  const pct = total > 0 ? Math.round((correct / total) * 10000) / 100 : 0;
  const passed = pct >= (activeExam.pass_mark || 70);
  const remarks = passed ? 'SELECTED' : 'NOT SELECTED';

  if (examMode === 'EXAM') {
    await sb.from('cbt_results').insert([{
      exam_id: activeExam.id,
      exam_title: activeExam.title,
      candidate_name: candidateInfo.name,
      interview_no: candidateInfo.interviewNo,
      score_percent: pct,
      correct_count: correct,
      total_questions: total,
      remarks,
      time_taken_sec: timeTaken
    }]);
  }

  document.getElementById('resultSummaryCard').className = `result-banner ${passed ? 'result-pass' : 'result-fail'}`;
  document.getElementById('resultSummaryCard').innerHTML = `
    <div style="font-size:13px;font-weight:700;color:#475569;">MSUMA CBT — TAARIFA YA MATOKEO</div>
    <h2 style="margin:6px 0;">${esc(candidateInfo.name)} (${esc(candidateInfo.interviewNo)})</h2>
    <div>${esc(activeExam.title)}</div>
    <div style="font-size:34px;font-weight:800;margin:10px 0;color:${passed ? '#16A34A' : '#DC2626'};">${pct.toFixed(2)}%</div>
    <div style="font-size:16px;font-weight:800;">Maswali Sahihi: ${correct} / ${total} | REMARKS: <span class="badge ${passed ? 'b-green' : 'b-red'}" style="font-size:14px;">${remarks}</span></div>
  `;

  document.getElementById('resultReviewList').innerHTML = activeQuestions.map((q, i) => {
    const ch = userAnswers[q.id] || 'Hukujibu';
    const isOk = ch === q.correct_option;
    const mapOpt = { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d };
    return `
      <div class="card" style="border-left:5px solid ${isOk ? '#16A34A' : '#DC2626'};">
        <div class="bold">${i + 1}. ${esc(q.question_text)}</div>
        <div style="margin-top:6px;font-size:13px;">
          Jibu Lako: <b style="color:${isOk ? '#16A34A' : '#DC2626'};">${esc(ch)} ${mapOpt[ch] ? '- ' + esc(mapOpt[ch]) : ''}</b><br/>
          Jibu Sahihi: <b style="color:#16A34A;">${q.correct_option} - ${esc(mapOpt[q.correct_option])}</b>
        </div>
        ${q.explanation ? `<div class="muted" style="margin-top:5px;font-size:12.5px;"><b>Maelezo:</b> ${esc(q.explanation)}</div>` : ''}
      </div>`;
  }).join('');

  goPage('result');
}

async function loadBoard() {
  const { data } = await sb.from('cbt_results').select('*').order('created_at', { ascending: false }).limit(50);
  const rows = data || [];
  document.getElementById('boardTableBody').innerHTML = rows.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><b>${esc(r.interview_no)}</b></td>
      <td>${esc(r.candidate_name)}</td>
      <td>${esc(r.exam_title)}</td>
      <td><b>${Number(r.score_percent).toFixed(1)}%</b> (${r.correct_count}/${r.total_questions})</td>
      <td><span class="badge ${r.remarks === 'SELECTED' ? 'b-green' : 'b-red'}">${esc(r.remarks)}</span></td>
      <td>${esc(String(r.created_at || '').slice(0, 10))}</td>
    </tr>`).join('') || '<tr><td colspan="7" style="text-align:center;">Hakuna matokeo bado.</td></tr>';
}

// ADMIN
async function checkAdminSession() {
  const { data } = await sb.auth.getSession();
  const ok = !!data.session;
  document.getElementById('adminLoginCard').classList.toggle('hidden', ok);
  document.getElementById('adminWorkCard').classList.toggle('hidden', !ok);
  if (ok) refreshAdminData();
}

async function adminLogin() {
  const email = document.getElementById('admEmail').value.trim();
  const password = document.getElementById('admPass').value;
  if (!email || !password) return showToast('Jaza Email na Password');
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return showToast('Imeshindikana: ' + error.message);
  document.getElementById('admPass').value = '';
  showToast('Karibu Admin!');
  checkAdminSession();
}

async function adminLogout() {
  await sb.auth.signOut();
  checkAdminSession();
}

async function refreshAdminData() {
  await loadExams();
  document.getElementById('admExamsList').innerHTML = examsList.map(e => `
    <div class="row between" style="padding:8px 0;border-bottom:1px solid #E2E8F0;">
      <div><b>${esc(e.title)}</b> <small class="muted">(${questionCounts[e.id] || 0} maswali)</small></div>
      <button class="btn btn-danger btn-sm" onclick="deleteExam(${e.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Hakuna mitihani.</p>';

  const sel = document.getElementById('admQExamSelect');
  sel.innerHTML = examsList.map(e => `<option value="${e.id}">${esc(e.title)}</option>`).join('');
  if (examsList.length) loadAdminQuestions();
}

async function createExam() {
  const title = document.getElementById('newExTitle').value.trim();
  const category = document.getElementById('newExCat').value;
  const duration_minutes = parseInt(document.getElementById('newExDur').value, 10) || 30;
  const pass_mark = parseInt(document.getElementById('newExPass').value, 10) || 70;
  const description = document.getElementById('newExDesc').value.trim();
  if (!title) return showToast('Weka jina la mtihani');
  const { error } = await sb.from('cbt_exams').insert([{ title, category, duration_minutes, pass_mark, description }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  document.getElementById('newExTitle').value = '';
  document.getElementById('newExDesc').value = '';
  showToast('Mtihani umeundwa!');
  refreshAdminData();
}

async function deleteExam(id) {
  if (!confirm('Futa mtihani huu na maswali yake yote?')) return;
  await sb.from('cbt_exams').delete().eq('id', id);
  showToast('Mtihani umefutwa');
  refreshAdminData();
}

async function loadAdminQuestions() {
  const examId = parseInt(document.getElementById('admQExamSelect').value, 10);
  if (!examId) return;
  const { data } = await sb.from('cbt_questions').select('*').eq('exam_id', examId).order('id', { ascending: false });
  const list = data || [];
  document.getElementById('admQuestionsList').innerHTML = list.map((q, i) => `
    <div class="row between" style="padding:8px 0;border-bottom:1px solid #E2E8F0;">
      <div style="flex:1;font-size:13px;"><b>${esc(q.question_text)}</b><br/><small style="color:#16A34A;">Jibu: ${q.correct_option}</small></div>
      <button class="btn btn-danger btn-sm" onclick="deleteQuestion(${q.id})">Futa</button>
    </div>`).join('') || '<p class="muted">Mtihani huu hauna maswali bado.</p>';
}

async function addSingleQuestion() {
  const exam_id = parseInt(document.getElementById('admQExamSelect').value, 10);
  const question_text = document.getElementById('qText').value.trim();
  const option_a = document.getElementById('qA').value.trim();
  const option_b = document.getElementById('qB').value.trim();
  const option_c = document.getElementById('qC').value.trim();
  const option_d = document.getElementById('qD').value.trim();
  const correct_option = document.getElementById('qCorrect').value;
  const explanation = document.getElementById('qExp').value.trim();
  if (!exam_id || !question_text || !option_a || !option_b || !option_c || !option_d) {
    return showToast('Jaza swali na chaguo zote A, B, C, D');
  }
  const { error } = await sb.from('cbt_questions').insert([{ exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, explanation }]);
  if (error) return showToast('Hitilafu: ' + error.message);
  ['qText', 'qA', 'qB', 'qC', 'qD', 'qExp'].forEach(id => document.getElementById(id).value = '');
  showToast('Swali limeongezwa!');
  refreshAdminData();
}

async function importBulkQuestions() {
  const exam_id = parseInt(document.getElementById('admQExamSelect').value, 10);
  const raw = document.getElementById('qBulkText').value.trim();
  if (!exam_id || !raw) return showToast('Chagua mtihani na weka maswali');
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const rows = [];
  for (const line of lines) {
    const parts = line.split('|').map(p => p.trim());
    if (parts.length < 6) continue;
    const ans = parts[5].toUpperCase();
    if (!['A', 'B', 'C', 'D'].includes(ans)) continue;
    rows.push({
      exam_id, question_text: parts[0], option_a: parts[1], option_b: parts[2],
      option_c: parts[3], option_d: parts[4], correct_option: ans, explanation: parts[6] || ''
    });
  }
  if (!rows.length) return showToast('Hakuna swali lililosomwa. Hakikisha unatumia alama |');
  const { error } = await sb.from('cbt_questions').insert(rows);
  if (error) return showToast('Hitilafu: ' + error.message);
  document.getElementById('qBulkText').value = '';
  showToast(`Maswali ${rows.length} yamepakiwa kikamilifu!`);
  refreshAdminData();
}

async function deleteQuestion(id) {
  await sb.from('cbt_questions').delete().eq('id', id);
  showToast('Swali limefutwa');
  refreshAdminData();
}

loadExams();
