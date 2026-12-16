const SUPABASE_URL = 'https://slatzorgcldwmreyyktp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_D2hPTrCqssTMDM1jiKuyKg_yWGmxIkL';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let currentStudent = null;
let isAdminLoggedIn = false;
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
let lastResultObj = null;
let boardRowsCache = [];

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._tm); t._tm = setTimeout(() => t.classList.add('hidden'), 3200);
}

function updateLiveClock() {
  const days = ['Jumapili','Jumatatu','Jumanne','Jumatano','Alhamisi','Ijumaa','Jumamosi'];
  const months = ['Januari','Februari','Machi','Aprili','Mei','Juni','Julai','Agosti','Septemba','Oktoba','Novemba','Desemba'];
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  const el = document.getElementById('liveClock');
  if (el) el.textContent = `🕒 ${days[d.getDay()]}, ${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} | ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

window.addEventListener('DOMContentLoaded', async () => {
  updateLiveClock();
  setInterval(updateLiveClock, 1000);

  const savedStu = localStorage.getItem('msuma_cbt_student');
  if (savedStu) {
    try { currentStudent = JSON.parse(savedStu); } catch (_) {}
  }
  renderStudentAuthState();

  const { data } = await sb.auth.getSession();
  isAdminLoggedIn = !!data.session;
  updateAdminActionVisibility();

  await Promise.all([loadTicker(), loadExams(), loadPortalData()]);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !document.getElementById('studentLoginCard').classList.contains('hidden')) {
    if (document.activeElement && (document.activeElement.id === 'stuUser' || document.activeElement.id === 'stuPass')) {
      e.preventDefault(); studentLogin();
    }
  }
});

async function loadTicker() {
  const { data } = await sb.from('cbt_settings').select('ticker_notice').eq('id', 1).maybeSingle();
  if (data && data.ticker_notice) {
    document.getElementById('tickerText').textContent = data.ticker_notice;
  }
}

function updateAdminActionVisibility() {
  const resAct = document.getElementById('resultAdminActions');
  const brdAct = document.getElementById('boardAdminActions');
  if (resAct) resAct.classList.toggle('hidden', !isAdminLoggedIn);
  if (brdAct) brdAct.classList.toggle('hidden', !isAdminLoggedIn);
}

function renderStudentAuthState() {
  const loginCard = document.getElementById('studentLoginCard');
  const examsBox = document.getElementById('studentExamsBox');
  if (currentStudent) {
    loginCard.classList.add('hidden');
    examsBox.classList.remove('hidden');
    document.getElementById('stuNameBadge').textContent = currentStudent.full_name;
    document.getElementById('stuCatBadge').textContent = `Kada: ${currentStudent.category} (@${currentStudent.username})`;
  } else {
    loginCard.classList.remove('hidden');
    examsBox.classList.add('hidden');
  }
}

async function studentLogin() {
  const username = document.getElementById('stuUser').value.trim();
  const password = document.getElementById('stuPass').value;
  if (!username || !password) return showToast('Jaza Username na Password');

  const { data, error } = await sb.rpc('verify_cbt_student', { p_username: username, p_password: password });
  if (error) return showToast('Hitilafu: ' + error.message);
  if (!data || !data.length) return showToast('Username au Password sio sahihi, au akaunti imefungwa.');

  currentStudent = data[0];
  localStorage.setItem('msuma_cbt_student', JSON.stringify(currentStudent));
  document.getElementById('stuPass').value = '';
  renderStudentAuthState();
  showToast(`Karibu, ${currentStudent.full_name}!`);
}

function studentLogout() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  currentStudent = null;
  localStorage.removeItem('msuma_cbt_student');
  renderStudentAuthState();
  goPage('home');
  showToast('Umetoka kwenye akaunti!');
}

async function goPage(page) {
  if (page !== 'exam' && timerInterval) {
    clearInterval(timerInterval); timerInterval = null;
  }
  ['home', 'exam', 'result', 'notes', 'articles', 'drugs', 'request', 'board', 'admin'].forEach(p => {
    document.getElementById('page-' + p).classList.add('hidden');
    const nb = document.getElementById('nav-' + p);
    if (nb) nb.classList.remove('active');
  });
  document.getElementById('page-' + page).classList.remove('hidden');
  const activeNav = document.getElementById('nav-' + page);
  if (activeNav) activeNav.classList.add('active');

  const { data } = await sb.auth.getSession();
  isAdminLoggedIn = !!data.session;
  updateAdminActionVisibility();

  if (page === 'home') renderStudentAuthState();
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
  (qRes.data || []).forEach(q => { questionCounts[q.exam_id] = (questionCounts[q.exam_id] || 0) + 1; });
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
          <b>Benki ya Maswali:</b> ${qCount} | <b>Muda:</b> ${e.duration_minutes} Dakika | <b>Pass Mark:</b> ${e.pass_mark}%
        </div>
        <div class="row">
          <button class="btn btn-primary" style="flex:1;" onclick="startExam(${e.id}, 'EXAM')">🖥️ Exam Mode</button>
          <button class="btn btn-info" style="flex:1;" onclick="startExam(${e.id}, 'PRACTICE')">📖 Practice</button>
        </div>
      </div>`;
  }).join('');
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function startExam(examId, mode) {
  if (!currentStudent) return showToast('Tafadhali ingia (Login) kwanza!');
  const ex = examsList.find(x => x.id === examId);
  if (!ex) return;

  const { data: qs, error } = await sb.from('cbt_questions').select('*').eq('exam_id', examId);
  if (error || !qs || !qs.length) return showToast('Mtihani huu bado hauna maswali!');

  const countChoice = document.getElementById('qCountSelect').value;
  const shuffled = shuffleArray(qs);
  activeQuestions = countChoice === 'ALL'
    ? shuffled
    : shuffled.slice(0, Math.min(shuffled.length, parseInt(countChoice, 10) || 10));

  activeExam = ex;
  examMode = mode;
  currentIdx = 0;
  userAnswers = {};
  flaggedSet = new Set();

  const randNo = String(Math.floor(1000 + Math.random() * 9000));
  candidateInfo = {
    name: currentStudent.full_name.toUpperCase(),
    interviewNo: `PSRS/26/MSUMA/${randNo}`
  };

  document.getElementById('exHeaderTitle').textContent = `${ex.title} (${mode === 'EXAM' ? 'EXAM MODE' : 'PRACTICE'})`;
  document.getElementById('exHeaderCand').textContent = `Mtahiniwa: ${candidateInfo.name} | Namba: ${candidateInfo.interviewNo} | Maswali: ${activeQuestions.length}`;

  goPage('exam');
  renderQuestion();
  renderPalette();

  const timerEl = document.getElementById('exTimer');
  timerEl.classList.remove('danger');
  if (mode === 'EXAM') {
    totalDurationSec = (ex.duration_minutes || 30) * 60;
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
  document.getElementById('btnFlagQ').textContent = flaggedSet.has(q.id) ? '🚩 Ondoa Alama' : '🚩 Weka Alama';

  const chosen = userAnswers[q.id];
  const opts = [{ k: 'A', v: q.option_a }, { k: 'B', v: q.option_b }, { k: 'C', v: q.option_c }, { k: 'D', v: q.option_d }];

  document.getElementById('exOptionsBox').innerHTML = opts.map(o => {
    let cls = 'opt-item';
    if (examMode === 'PRACTICE' && chosen) {
      if (o.k === q.correct_option) cls += ' correct';
      else if (o.k === chosen) cls += ' wrong';
    } else if (chosen === o.k) cls += ' selected';
    return `<div class="${cls}" onclick="pickOption('${o.k}')"><span class="opt-key">${o.k}.</span><span>${esc(o.v)}</span></div>`;
  }).join('');

  const fb = document.getElementById('exPracticeFeedback');
  if (examMode === 'PRACTICE' && chosen) {
    const isOk = chosen === q.correct_option;
    fb.innerHTML = `<b style="color:${isOk ? '#16A34A' : '#DC2626'};">${isOk ? '✅ Sahihi!' : `❌ Si sahihi! Jibu sahihi ni ${q.correct_option}.`}</b><br/>${esc(q.explanation || '')}`;
    fb.classList.remove('hidden');
  } else fb.classList.add('hidden');
}

function pickOption(optKey) { userAnswers[activeQuestions[currentIdx].id] = optKey; renderQuestion(); renderPalette(); }
function toggleFlagCurrent() {
  const q = activeQuestions[currentIdx];
  if (flaggedSet.has(q.id)) flaggedSet.delete(q.id); else flaggedSet.add(q.id);
  renderQuestion(); renderPalette();
}
function stepQuestion(delta) {
  const next = currentIdx + delta;
  if (next >= 0 && next < activeQuestions.length) { currentIdx = next; renderQuestion(); renderPalette(); }
}
function jumpQuestion(idx) { currentIdx = idx; renderQuestion(); renderPalette(); }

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
  activeQuestions.forEach(q => { if (userAnswers[q.id] === q.correct_option) correct++; });
  const total = activeQuestions.length;
  const pct = total > 0 ? Math.round((correct / total) * 10000) / 100 : 0;
  const passed = pct >= (activeExam.pass_mark || 70);
  const remarks = passed ? 'SELECTED' : 'NOT SELECTED';

  lastResultObj = {
    candidate_name: candidateInfo.name,
    interview_no: candidateInfo.interviewNo,
    exam_title: activeExam.title,
    score_percent: pct,
    correct_count: correct,
    total_questions: total,
    remarks
  };

  if (examMode === 'EXAM') {
    await sb.from('cbt_results').insert([{
      exam_id: activeExam.id, exam_title: activeExam.title,
      candidate_name: candidateInfo.name, interview_no: candidateInfo.interviewNo,
      score_percent: pct, correct_count: correct, total_questions: total,
      remarks, time_taken_sec: timeTaken
    }]);
  }

  renderResultCardHtml(lastResultObj, passed);

  document.getElementById('resultReviewList').innerHTML = activeQuestions.map((q, i) => {
    const ch = userAnswers[q.id] || 'Hukujibu', isOk = ch === q.correct_option;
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

function renderResultCardHtml(r, passed) {
  document.getElementById('resultSummaryCard').className = `result-banner ${passed ? 'result-pass' : 'result-fail'}`;
  document.getElementById('resultSummaryCard').innerHTML = `
    <img src="logo.png" style="max-height:66px;display:block;margin:0 auto 8px;" alt="MSUMA Logo" />
    <div style="font-size:13px;font-weight:800;color:#1E3A8A;">MSUMA CBT — TAARIFA YA MATOKEO YA USAILI</div>
    <h2 style="margin:6px 0;">${esc(r.candidate_name)} (${esc(r.interview_no)})</h2>
    <div>${esc(r.exam_title)}</div>
    <div style="font-size:34px;font-weight:800;margin:10px 0;color:${passed ? '#16A34A' : '#DC2626'};">${Number(r.score_percent).toFixed(2)}%</div>
    <div style="font-size:16px;font-weight:800;">Maswali Sahihi: ${r.correct_count} / ${r.total_questions} | REMARKS: <span class="badge ${passed ? 'b-green' : 'b-red'}" style="font-size:14px;">${esc(r.remarks)}</span></div>
  `;
}

async function loadBoard() {
  const { data } = await sb.from('cbt_results').select('*').order('created_at', { ascending: false }).limit(100);
  boardRowsCache = data || [];
  document.getElementById('boardTableBody').innerHTML = boardRowsCache.map((r, i) => `
    <tr>
      <td>${i + 1}</td>
      <td><b>${esc(r.interview_no)}</b></td>
      <td>${esc(r.candidate_name)}</td>
      <td>${esc(r.exam_title)}</td>
      <td><b>${Number(r.score_percent).toFixed(1)}%</b> (${r.correct_count}/${r.total_questions})</td>
      <td><span class="badge ${r.remarks === 'SELECTED' ? 'b-green' : 'b-red'}">${esc(r.remarks)}</span></td>
      <td>${esc(String(r.created_at || '').slice(0, 10))}</td>
      <td class="no-print">
        ${isAdminLoggedIn
          ? `<div class="row"><button class="btn btn-info btn-sm" onclick="printCandidateRow(${i})">Print</button><button class="btn btn-success btn-sm" onclick="shareCandidateRow(${i})">Share</button></div>`
          : '<span class="muted">-</span>'}
      </td>
    </tr>`).join('') || '<tr><td colspan="8" style="text-align:center;">Hakuna matokeo bado.</td></tr>';
}

function printCandidateRow(idx) {
  if (!isAdminLoggedIn) return showToast('Admin pekee ndiye anayeweza ku-print matokeo!');
  const r = boardRowsCache[idx];
  if (!r) return;
  lastResultObj = r;
  renderResultCardHtml(r, r.remarks === 'SELECTED');
  document.getElementById('resultReviewList').innerHTML = '<p class="muted">Slip ya Matokeo ya Mtahiniwa.</p>';
  goPage('result').then(() => setTimeout(() => window.print(), 250));
}

function shareText(title, text) {
  if (navigator.share) {
    navigator.share({ title, text }).catch(() => {});
  } else {
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  }
}

function shareSingleResult() {
  if (!isAdminLoggedIn || !lastResultObj) return;
  const r = lastResultObj;
  const msg = `MSUMA CBT MATOKEO\nMtahiniwa: ${r.candidate_name}\nNamba: ${r.interview_no}\nMtihani: ${r.exam_title}\nAlama: ${Number(r.score_percent).toFixed(2)}% (${r.correct_count}/${r.total_questions})\nRemarks: ${r.remarks}`;
  shareText('Matokeo ya Msuma CBT', msg);
}

function shareCandidateRow(idx) {
  if (!isAdminLoggedIn) return;
  lastResultObj = boardRowsCache[idx];
  shareSingleResult();
}

function printAllResultsReport() {
  if (!isAdminLoggedIn) return showToast('Admin pekee!');
  window.print();
}

function shareAllResults() {
  if (!isAdminLoggedIn) return showToast('Admin pekee!');
  if (!boardRowsCache.length) return showToast('Hakuna matokeo');
  const lines = boardRowsCache.slice(0, 30).map((r, i) => `${i + 1}. ${r.candidate_name} (${r.interview_no}) - ${Number(r.score_percent).toFixed(1)}% [${r.remarks}]`).join('\n');
  shareText('Ripoti ya Matokeo - MSUMA CBT', `MSUMA CBT - MATOKEO YA WATAHINIWA:\n\n${lines}`);
}
