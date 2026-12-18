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
let instInterval = null;
let instSecLeft = 90;
let secondsLeft = 0;
let totalDurationSec = 0;
let candidateInfo = { name: '', interviewNo: '' };
let lastResultObj = null;
let boardRowsCache = [];
let totalSiteVisits = 0;

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtNum(n) { return Number(n || 0).toLocaleString('en-US'); }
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
  if (savedStu) { try { currentStudent = JSON.parse(savedStu); } catch (_) {} }
  renderStudentAuthState();

  const { data } = await sb.auth.getSession();
  isAdminLoggedIn = !!data.session;
  updateAdminActionVisibility();

  await Promise.all([trackAndLoadVisits(), loadTicker(), loadExams(), loadPortalData()]);

  sendHeartbeat('Nyumbani');
  setInterval(() => sendHeartbeat(document.body.dataset.curPage || 'Online'), 25000);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !document.getElementById('studentLoginCard').classList.contains('hidden')) {
    if (document.activeElement && (document.activeElement.id === 'stuUser' || document.activeElement.id === 'stuPass')) {
      e.preventDefault(); studentLogin();
    }
  }
});

async function trackAndLoadVisits() {
  try {
    if (!sessionStorage.getItem('msuma_cbt_visited')) {
      const { data } = await sb.rpc('increment_cbt_visit');
      if (data) totalSiteVisits = data;
      sessionStorage.setItem('msuma_cbt_visited', '1');
    } else {
      const { data } = await sb.from('cbt_site_stats').select('total_visits').eq('id', 1).maybeSingle();
      if (data) totalSiteVisits = data.total_visits;
    }
    const el = document.getElementById('visitCounterPill');
    if (el) el.textContent = `👁️ Waliotembelea: ${fmtNum(totalSiteVisits)}`;
  } catch (_) {}
}

async function sendHeartbeat(pageLabel) {
  if (!currentStudent || !currentStudent.id) return;
  try { await sb.rpc('heartbeat_cbt_student', { p_id: currentStudent.id, p_page: pageLabel }); } catch (_) {}
}

async function loadTicker() {
  const { data } = await sb.from('cbt_settings').select('ticker_notice').eq('id', 1).maybeSingle();
  if (data && data.ticker_notice) document.getElementById('tickerText').textContent = data.ticker_notice;
}

function updateAdminActionVisibility() {
  const resAct = document.getElementById('resultAdminActions');
  const brdSec = document.getElementById('boardAdminSection');
  if (resAct) resAct.classList.toggle('hidden', !isAdminLoggedIn);
  if (brdSec) brdSec.classList.toggle('hidden', !isAdminLoggedIn);
}

function renderStudentAuthState() {
  const loginCard = document.getElementById('studentLoginCard');
  const examsBox = document.getElementById('studentExamsBox');
  if (currentStudent) {
    loginCard.classList.add('hidden');
    examsBox.classList.remove('hidden');
    document.getElementById('stuNameBadge').textContent = currentStudent.full_name;
    document.getElementById('stuCatBadge').textContent = `Kada: ${currentStudent.category} (@${currentStudent.username})`;
    document.getElementById('stuLockedCategory').value = currentStudent.category;
    renderExamsList();
  } else {
    loginCard.classList.remove('hidden');
    examsBox.classList.add('hidden');
  }
}

async function studentLogin() {
  const username = document.getElementById('stuUser').value.trim(), password = document.getElementById('stuPass').value;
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

async function studentLogout() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (instInterval) { clearInterval(instInterval); instInterval = null; }
  if (currentStudent && currentStudent.id) {
    try { await sb.rpc('logout_cbt_student', { p_id: currentStudent.id }); } catch (_) {}
  }
  currentStudent = null;
  localStorage.removeItem('msuma_cbt_student');
  renderStudentAuthState();
  goPage('home');
  showToast('Umetoka kwenye akaunti!');
}

async function goPage(page) {
  if (page !== 'exam' && timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  if (page !== 'instructions' && instInterval) { clearInterval(instInterval); instInterval = null; }

  document.body.dataset.curPage = page;
  ['home', 'instructions', 'exam', 'result', 'notes', 'articles', 'drugs', 'request', 'board', 'admin'].forEach(p => {
    document.getElementById('page-' + p).classList.add('hidden');
    const nb = document.getElementById('nav-' + p);
    if (nb) nb.classList.remove('active');
  });
  document.getElementById('page-' + page).classList.remove('hidden');
  const activeNav = document.getElementById('nav-' + page);
  if (activeNav) activeNav.classList.add('active');

  const ad = document.getElementById('misAdBanner');
  if (ad) ad.classList.toggle('hidden', page === 'exam' || page === 'instructions');

  const { data } = await sb.auth.getSession();
  isAdminLoggedIn = !!data.session;
  updateAdminActionVisibility();

  const pageNames = { home: 'Mitihani', instructions: 'Maelekezo ya Mtihani', exam: 'Ndani ya Mtihani', result: 'Matokeo', notes: 'Notes za Afya', articles: 'Majarida', drugs: 'Dawa', board: 'Matokeo', admin: 'Admin' };
  sendHeartbeat(pageNames[page] || page);

  if (page === 'home') renderStudentAuthState();
  if (page === 'board' && isAdminLoggedIn) loadBoard();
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

function matchesStudentCategory(examCat, studentCat) {
  if (!studentCat) return true;
  if (examCat === studentCat) return true;
  const pharmaGroup = ['Pharmaceutical Technician', 'Healthcare & Pharmaceutical'];
  return pharmaGroup.includes(examCat) && pharmaGroup.includes(studentCat);
}

function renderExamsList() {
  const stuCat = currentStudent ? currentStudent.category : '';
  const list = examsList.filter(e => matchesStudentCategory(e.category, stuCat));
  const grid = document.getElementById('examsGrid');
  if (!list.length) {
    grid.innerHTML = `<div class="card">Bado hakuna mtihani uliopakiwa kwa kada ya <b>${esc(stuCat)}</b>.</div>`;
    return;
  }
  grid.innerHTML = list.map(e => `
    <div class="card">
      <span class="badge b-blue">${esc(e.category)}</span>
      <h3 style="margin:8px 0 6px;">${esc(e.title)}</h3>
      <p class="muted" style="font-size:13px;margin:0 0 10px;">${esc(e.description || 'Mtihani wa maandalizi ya usaili.')}</p>
      <div style="font-size:12.5px;margin-bottom:12px;"><b>Benki ya Maswali:</b> ${questionCounts[e.id] || 0} | <b>Muda:</b> ${e.duration_minutes} Dakika | <b>Pass:</b> ${e.pass_mark}%</div>
      <div class="row">
        <button class="btn btn-primary" style="flex:1;" onclick="openInstructions(${e.id}, 'EXAM')">🖥️ Exam Mode</button>
        <button class="btn btn-info" style="flex:1;" onclick="openInstructions(${e.id}, 'PRACTICE')">📖 Practice</button>
      </div>
    </div>`).join('');
}

function shuffleArray(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function openInstructions(examId, mode) {
  if (!currentStudent) return showToast('Tafadhali ingia (Login) kwanza!');
  const ex = examsList.find(x => x.id === examId);
  if (!ex) return;

  const { data: qs, error } = await sb.from('cbt_questions').select('*').eq('exam_id', examId);
  if (error || !qs || !qs.length) return showToast('Mtihani huu bado hauna maswali!');

  const countChoice = document.getElementById('qCountSelect').value;
  const shuffled = shuffleArray(qs);
  activeQuestions = countChoice === 'ALL' ? shuffled : shuffled.slice(0, Math.min(shuffled.length, parseInt(countChoice, 10) || 10));
  activeExam = ex; examMode = mode; currentIdx = 0; userAnswers = {}; flaggedSet = new Set();

  const randNo = String(Math.floor(1000 + Math.random() * 9000));
  candidateInfo = { name: currentStudent.full_name.toUpperCase(), interviewNo: `PSRS/26/MSUMA/${randNo}` };

  document.getElementById('instMetaBox').innerHTML = `
    <div><b>Mtahiniwa:</b> ${esc(candidateInfo.name)} | <b>Kada:</b> ${esc(currentStudent.category)}</div>
    <div><b>Namba ya Mtihani (Interview No):</b> <span style="color:#1D4ED8;font-weight:800;">${esc(candidateInfo.interviewNo)}</span></div>
    <div><b>Mtihani:</b> ${esc(ex.title)} (${mode === 'EXAM' ? 'EXAM MODE' : 'PRACTICE'})</div>
    <div><b>Maswali:</b> ${activeQuestions.length} | <b>Muda:</b> ${ex.duration_minutes} Dakika | <b>Pass Mark:</b> ${ex.pass_mark}%</div>
  `;

  await goPage('instructions');
  instSecLeft = 90; updateInstTimer();
  instInterval = setInterval(() => {
    instSecLeft--; updateInstTimer();
    if (instSecLeft <= 0) { clearInterval(instInterval); instInterval = null; beginExamNow(); }
  }, 1000);
}

function updateInstTimer() {
  const m = Math.floor(instSecLeft / 60), s = instSecLeft % 60;
  document.getElementById('instTimer').textContent = `Mtihani utafunguka wenyewe baada ya: ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function cancelInstructions() { if (instInterval) { clearInterval(instInterval); instInterval = null; } goPage('home'); }
function confirmStartNow() { if (instInterval) { clearInterval(instInterval); instInterval = null; } beginExamNow(); }

async function beginExamNow() {
  document.getElementById('exHeaderTitle').textContent = `${activeExam.title} (${examMode === 'EXAM' ? 'EXAM MODE' : 'PRACTICE'})`;
  document.getElementById('exHeaderCand').textContent = `Mtahiniwa: ${candidateInfo.name} | Namba: ${candidateInfo.interviewNo} | Maswali: ${activeQuestions.length}`;
  await goPage('exam');
  renderQuestion(); renderPalette();
  const timerEl = document.getElementById('exTimer');
  timerEl.classList.remove('danger');
  if (examMode === 'EXAM') {
    totalDurationSec = (activeExam.duration_minutes || 30) * 60; secondsLeft = totalDurationSec; updateTimerDisplay();
    timerInterval = setInterval(() => {
      secondsLeft--; updateTimerDisplay();
      if (secondsLeft <= 0) { clearInterval(timerInterval); timerInterval = null; showToast('Muda umeisha! Mtihani unatumwa...'); finishAndGrade(); }
    }, 1000);
  } else { totalDurationSec = 0; timerEl.textContent = 'Practice Mode'; }
}

function updateTimerDisplay() {
  const m = Math.floor(secondsLeft / 60), s = secondsLeft % 60, el = document.getElementById('exTimer');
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
    if (examMode === 'PRACTICE' && chosen) { if (o.k === q.correct_option) cls += ' correct'; else if (o.k === chosen) cls += ' wrong'; }
    else if (chosen === o.k) cls += ' selected';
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
function stepQuestion(delta) { const next = currentIdx + delta; if (next >= 0 && next < activeQuestions.length) { currentIdx = next; renderQuestion(); renderPalette(); } }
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
  const msg = unanswered > 0 ? `Bado kuna maswali ${unanswered} ambayo hujajibu. Unataka ku-submit?` : 'Una uhakika unataka kumaliza na ku-submit mtihani wako?';
  if (confirm(msg)) finishAndGrade();
}

function renderReviewItemsHtml(reviewArr, filterMode = 'ALL') {
  const list = (reviewArr || []).map((item, idx) => ({ ...item, num: idx + 1 })).filter(it => {
    if (filterMode === 'RIGHT') return it.chosen === it.correct;
    if (filterMode === 'WRONG') return it.chosen !== it.correct;
    return true;
  });
  if (!list.length) return '<p class="muted">Hakuna maswali kwenye kundi hili.</p>';
  return list.map(it => {
    const isOk = it.chosen === it.correct, opts = it.opts || {};
    return `
      <div class="card" style="border-left:5px solid ${isOk ? '#16A34A' : '#DC2626'};">
        <div class="bold">${it.num}. ${esc(it.q)} <span class="badge ${isOk ? 'b-green' : 'b-red'}">${isOk ? 'ULIPATA ✅' : 'ULIKOSA ❌'}</span></div>
        <div style="margin-top:6px;font-size:13px;">
          Jibu Lako: <b style="color:${isOk ? '#16A34A' : '#DC2626'};">${esc(it.chosen)} ${opts[it.chosen] ? '- ' + esc(opts[it.chosen]) : ''}</b><br/>
          Jibu Sahihi (Correction): <b style="color:#16A34A;">${esc(it.correct)} - ${esc(opts[it.correct] || '')}</b>
        </div>
        ${it.explanation ? `<div class="muted" style="margin-top:5px;font-size:12.5px;"><b>Maelezo:</b> ${esc(it.explanation)}</div>` : ''}
      </div>`;
  }).join('');
}

async function finishAndGrade() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  const timeTaken = examMode === 'EXAM' ? Math.max(1, totalDurationSec - secondsLeft) : 0;

  let correct = 0;
  const reviewArr = activeQuestions.map(q => {
    const chosen = userAnswers[q.id] || 'Hukujibu';
    if (chosen === q.correct_option) correct++;
    return { q: q.question_text, chosen, correct: q.correct_option, opts: { A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d }, explanation: q.explanation || '' };
  });

  const total = activeQuestions.length;
  const pct = total > 0 ? Math.round((correct / total) * 10000) / 100 : 0;
  const passed = pct >= (activeExam.pass_mark || 70);
  const remarks = passed ? 'SELECTED' : 'NOT SELECTED';

  lastResultObj = { candidate_name: candidateInfo.name, interview_no: candidateInfo.interviewNo, exam_title: activeExam.title, score_percent: pct, correct_count: correct, total_questions: total, remarks, review_data: reviewArr };

  if (examMode === 'EXAM') {
    await sb.from('cbt_results').insert([{
      exam_id: activeExam.id, exam_title: activeExam.title, candidate_name: candidateInfo.name,
      interview_no: candidateInfo.interviewNo, score_percent: pct, correct_count: correct,
      total_questions: total, remarks, time_taken_sec: timeTaken, review_data: reviewArr
    }]);
  }

  renderResultCardHtml(lastResultObj, passed);
  document.getElementById('resultReviewList').innerHTML = renderReviewItemsHtml(reviewArr, 'ALL');
  goPage('result');
}

function renderResultCardHtml(r, passed) {
  document.getElementById('resultSummaryCard').className = `result-banner ${passed ? 'result-pass' : 'result-fail'}`;
  document.getElementById('resultSummaryCard').innerHTML = `
    <img src="logo.png" style="max-height:68px;display:block;margin:0 auto 8px;" alt="MSUMA Logo" />
    <div style="font-size:13px;font-weight:800;color:#1E3A8A;">MSUMA CBT — TAARIFA YA MATOKEO YA USAILI</div>
    <h2 style="margin:6px 0;">${esc(r.candidate_name)} (${esc(r.interview_no)})</h2>
    <div>${esc(r.exam_title)}</div>
    <div style="font-size:34px;font-weight:800;margin:10px 0;color:${passed ? '#16A34A' : '#DC2626'};">${Number(r.score_percent).toFixed(2)}%</div>
    <div style="font-size:16px;font-weight:800;">Maswali Sahihi: ${r.correct_count} / ${r.total_questions} | REMARKS: <span class="badge ${passed ? 'b-green' : 'b-red'}" style="font-size:14px;">${esc(r.remarks)}</span></div>
  `;
}

async function searchMyResult() {
  const q = document.getElementById('boardInvSearch').value.trim(), out = document.getElementById('myResultOutput');
  if (!q) return showToast('Andika Namba Yako ya Mtihani kwanza!');
  const { data, error } = await sb.rpc('get_result_by_interview_no', { p_no: q });
  if (error) return showToast('Hitilafu: ' + error.message);
  if (!data || !data.length) {
    out.innerHTML = '<div class="card" style="color:#DC2626;">Hakuna matokeo kwa Namba hiyo. Hakikisha umeandika kwa usahihi (mf. PSRS/26/MSUMA/4821).</div>';
    return;
  }
  window._searchedResults = data;
  out.innerHTML = data.map((r, idx) => {
    const ok = r.remarks === 'SELECTED', rev = Array.isArray(r.review_data) ? r.review_data : [];
    const wrongCnt = rev.filter(x => x.chosen !== x.correct).length;
    return `
      <div class="result-banner ${ok ? 'result-pass' : 'result-fail'}" style="margin-top:10px;">
        <img src="logo.png" style="max-height:58px;display:block;margin:0 auto 6px;" alt="Logo" />
        <div style="font-weight:800;color:#1E3A8A;">${esc(r.candidate_name)} — ${esc(r.interview_no)}</div>
        <div>${esc(r.exam_title)}</div>
        <div style="font-size:28px;font-weight:800;margin:8px 0;color:${ok ? '#16A34A' : '#DC2626'};">${Number(r.score_percent).toFixed(2)}% (${r.correct_count}/${r.total_questions})</div>
        <span class="badge ${ok ? 'b-green' : 'b-red'}" style="font-size:13px;">${esc(r.remarks)}</span>
      </div>
      <div class="pill-tabs">
        <button class="pill-tab active" onclick="filterSearchedRev(${idx},'ALL',this)">📋 Yote (${rev.length})</button>
        <button class="pill-tab" onclick="filterSearchedRev(${idx},'RIGHT',this)">✅ Niliyopata (${r.correct_count})</button>
        <button class="pill-tab" onclick="filterSearchedRev(${idx},'WRONG',this)">❌ Niliyokosa &amp; Masahihisho (${wrongCnt})</button>
      </div>
      <div id="myResultRev_${idx}">${renderReviewItemsHtml(rev, 'ALL')}</div>
    `;
  }).join('');
}

function filterSearchedRev(idx, mode, btn) {
  btn.parentElement.querySelectorAll('.pill-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const r = (window._searchedResults || [])[idx];
  if (r) document.getElementById(`myResultRev_${idx}`).innerHTML = renderReviewItemsHtml(r.review_data || [], mode);
}

async function loadBoard() {
  if (!isAdminLoggedIn) return;
  const { data } = await sb.from('cbt_results').select('*').order('created_at', { ascending: false }).limit(100);
  boardRowsCache = data || [];
  document.getElementById('boardTableBody').innerHTML = boardRowsCache.map((r, i) => `
    <tr>
      <td>${i + 1}</td><td><b>${esc(r.interview_no)}</b></td><td>${esc(r.candidate_name)}</td><td>${esc(r.exam_title)}</td>
      <td><b>${Number(r.score_percent).toFixed(1)}%</b> (${r.correct_count}/${r.total_questions})</td>
      <td><span class="badge ${r.remarks === 'SELECTED' ? 'b-green' : 'b-red'}">${esc(r.remarks)}</span></td>
      <td>${esc(String(r.created_at || '').slice(0, 10))}</td>
      <td class="no-print"><div class="row"><button class="btn btn-info btn-sm" onclick="printCandidateRow(${i})">Print</button><button class="btn btn-success btn-sm" onclick="shareCandidateRow(${i})">Share</button></div></td>
    </tr>`).join('') || '<tr><td colspan="8" style="text-align:center;">Hakuna matokeo bado.</td></tr>';
}

function printCandidateRow(idx) {
  if (!isAdminLoggedIn) return showToast('Admin pekee ndiye anayeweza ku-print matokeo!');
  const r = boardRowsCache[idx]; if (!r) return;
  lastResultObj = r;
  renderResultCardHtml(r, r.remarks === 'SELECTED');
  document.getElementById('resultReviewList').innerHTML = renderReviewItemsHtml(r.review_data || [], 'ALL');
  goPage('result').then(() => setTimeout(() => window.print(), 250));
}

function shareText(title, text) {
  if (navigator.share) navigator.share({ title, text }).catch(() => {});
  else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}
function shareSingleResult() {
  if (!isAdminLoggedIn || !lastResultObj) return;
  const r = lastResultObj;
  shareText('Matokeo ya Msuma CBT', `MSUMA CBT MATOKEO\nMtahiniwa: ${r.candidate_name}\nNamba: ${r.interview_no}\nMtihani: ${r.exam_title}\nAlama: ${Number(r.score_percent).toFixed(2)}% (${r.correct_count}/${r.total_questions})\nRemarks: ${r.remarks}`);
}
function shareCandidateRow(idx) { if (!isAdminLoggedIn) return; lastResultObj = boardRowsCache[idx]; shareSingleResult(); }
function printAllResultsReport() { if (!isAdminLoggedIn) return showToast('Admin pekee!'); window.print(); }
function shareAllResults() {
  if (!isAdminLoggedIn || !boardRowsCache.length) return showToast('Hakuna matokeo');
  const lines = boardRowsCache.slice(0, 30).map((r, i) => `${i + 1}. ${r.candidate_name} (${r.interview_no}) - ${Number(r.score_percent).toFixed(1)}% [${r.remarks}]`).join('\n');
  shareText('Ripoti ya Matokeo - MSUMA CBT', `MSUMA CBT - MATOKEO YA WATAHINIWA:\n\n${lines}`);
}
