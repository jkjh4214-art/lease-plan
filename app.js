/* ==========================================================================
   전세플랜 — 화면 동작 (app.js)
   날짜 계산은 engine.js(LeasePlan)가 전담. 여기서는 입력·표시·저장만 다룬다.
   ========================================================================== */
(function () {
  'use strict';

  var E = window.LeasePlan;
  if (!E) return;

  var $ = function (id) { return document.getElementById(id); };
  var CHECK_KEY = 'leaseplan.check.v1';
  var lastResult = null;

  function val(id) { var el = $(id); return el ? el.value : ''; }
  function setVal(id, v) { var el = $(id); if (el) el.value = v || ''; }
  function setText(id, v) { var el = $(id); if (el) el.textContent = v; }
  function setHTML(id, v) { var el = $(id); if (el) el.innerHTML = v; }
  function show(id, on) { var el = $(id); if (el) el.classList[on ? 'remove' : 'add']('hidden'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function digits(s) { return String(s == null ? '' : s).replace(/[^\d]/g, ''); }
  function comma(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  /* ── 기준일 ───────────────────────────────────────────── */
  function initToday() {
    var t = E.todayISO();
    setVal('today', t);
    setText('today-badge', '오늘 ' + E.formatKR(t).replace(/\(.\)$/, ''));
  }

  /* ── 예시값 ───────────────────────────────────────────── */
  function fillExample() {
    var today = E.parseDate(E.todayISO());
    var contract = E.fmt(E.addDays(today, -10));
    var balance = E.fmt(E.addDays(today, 20));
    var end = E.endDateFromTerm(balance, 2);
    setVal('contract', contract);
    setVal('balance', balance);
    setVal('movein', '');
    setVal('fixed', balance);
    setVal('end-mode', 'date');
    setVal('term-years', '2');
    setVal('end-date', end);
    setVal('deposit', '30000');
    setVal('guarantee', 'planned');
    setVal('notice', '');
    syncEndMode();
  }

  function clearAll() {
    ['contract', 'balance', 'movein', 'fixed', 'end-date', 'deposit', 'notice'].forEach(function (id) { setVal(id, ''); });
    setVal('guarantee', 'none');
  }

  function syncEndMode() {
    var mode = val('end-mode') === 'term' ? 'term' : 'date';
    show('end-date-field', mode === 'date');
    show('term-field', mode === 'term');
    setText('end-tag', mode === 'term' ? '계약기간으로 계산' : '직접 입력');
  }

  /* ── URL 파라미터 ─────────────────────────────────────── */
  function readParams() {
    var q = new URLSearchParams(location.search);
    var got = false;
    if (q.get('c') && E.isValidDate(q.get('c'))) { setVal('contract', q.get('c')); got = true; }
    if (q.get('b') && E.isValidDate(q.get('b'))) { setVal('balance', q.get('b')); got = true; }
    if (q.get('m') && E.isValidDate(q.get('m'))) setVal('movein', q.get('m'));
    if (q.get('f') && E.isValidDate(q.get('f'))) setVal('fixed', q.get('f'));
    if (q.get('e') && E.isValidDate(q.get('e'))) { setVal('end-date', q.get('e')); setVal('end-mode', 'date'); got = true; }
    if (q.get('t')) { setVal('end-mode', 'term'); setVal('term-years', q.get('t')); got = true; }
    if (q.get('g')) setVal('guarantee', q.get('g'));
    if (q.get('d')) setVal('deposit', q.get('d'));
    if (q.get('n') && E.isValidDate(q.get('n'))) setVal('notice', q.get('n'));
    syncEndMode();
    return got;
  }

  function readInputs() {
    syncEndMode();
    var dep = digits(val('deposit'));
    return {
      contractDate: val('contract'),
      balanceDate: val('balance'),
      moveInDate: val('movein') || val('balance'),
      fixedDate: val('fixed'),
      endMode: val('end-mode') === 'term' ? 'term' : 'date',
      endDate: val('end-date'),
      termYears: Number(val('term-years') || 2),
      guarantee: val('guarantee') || 'none',
      deposit: dep ? Number(dep) * 10000 : 0,
      noticeDate: val('notice'),
      today: val('today') || E.todayISO()
    };
  }

  /* ── 결과 렌더 ────────────────────────────────────────── */
  function render() {
    var input = readInputs();
    var res = E.buildTimeline(input);
    lastResult = res;

    var err = $('input-error');
    if (!res.ok) {
      if (err) {
        err.classList.remove('hidden');
        err.innerHTML = '<b>날짜를 확인해 주세요.</b><br>' + res.errors.map(esc).join('<br>');
      }
      setText('result-asof', '-');
      setText('kpi-possession', '-');
      setText('kpi-priority', '-');
      setText('kpi-notice', '-');
      setText('kpi-guarantee', '-');
      var nb = $('next-box');
      if (nb) nb.className = 'rec';
      setText('next-tag', '입력 대기');
      setText('next-title', '계약일·잔금일·만기일을 넣어 주세요');
      setText('next-text', '날짜를 넣으면 가장 가까운 마감과 남은 일수를 계산합니다.');
      setText('next-foot', '');
      setHTML('timeline', '');
      setHTML('warn-list', '');
      return;
    }
    if (err) { err.classList.add('hidden'); err.innerHTML = ''; }

    setText('result-asof', '기준일 ' + E.formatKR(res.today));

    // KPI
    setText('kpi-possession', E.formatKR(res.possession).replace(/\(.\)$/, ''));
    setText('kpi-possession-foot', '입주·전입 다음 날 0시' + ddaySuffix(res.today, res.possession));
    if (res.priority && res.priority.date) {
      setText('kpi-priority', E.formatKR(res.priority.date).replace(/\(.\)$/, ''));
      setText('kpi-priority-foot', res.priority.fixedAfter ? '확정일자 받은 날부터' : '익일 0시 (확정일자 선취)');
    } else {
      setText('kpi-priority', '없음');
      setText('kpi-priority-foot', '확정일자를 받아야 생깁니다');
    }
    setText('kpi-notice', E.formatKR(res.noticeDeadline).replace(/\(.\)$/, ''));
    if (res.guaranteeDeadline && res.guarantee !== 'none') {
      setText('kpi-guarantee', E.formatKR(res.guaranteeDeadline.deadline).replace(/\(.\)$/, ''));
      setText('kpi-guarantee-foot', '권장 ' + E.formatKR(res.guaranteeDeadline.recommendedBy).replace(/\(.\)$/, ''));
    } else {
      setText('kpi-guarantee', '—');
      setText('kpi-guarantee-foot', '보증보험 미가입이면 표시하지 않음');
    }

    renderNext(res);
    renderWarnings(res);
    renderTimeline(res);
  }

  function ddaySuffix(today, date) {
    var d = E.dday(today, date);
    if (d === null) return '';
    if (d === 0) return ' · 오늘';
    return d > 0 ? ' · D-' + d : ' · 지남';
  }

  function renderNext(res) {
    var box = $('next-box');
    var next = null;
    for (var i = 0; i < res.events.length; i++) {
      var ev = res.events[i];
      if (ev.kind === 'start') continue;
      var d = E.dday(res.today, ev.date);
      if (d !== null && d >= 0) { next = { ev: ev, d: d }; break; }
    }
    if (box) box.className = 'rec';
    if (next) {
      var tag = next.d === 0 ? '오늘 마감' : (next.d <= 14 ? '임박 · D-' + next.d : '다음 일정 · D-' + next.d);
      setText('next-tag', tag);
      setHTML('next-title', esc(next.ev.title) + ' — <b>' + E.formatKR(next.ev.date) + '</b>');
      setText('next-text', next.ev.desc);
      var foot = [];
      if (next.ev.key === 'notice-deadline') foot.push('통지는 이 날까지 상대방에게 도달해야 합니다.');
      if (next.ev.key === 'guarantee') foot.push('마감 2주 전 신청을 권장합니다.');
      if (next.ev.key === 'balance') foot.push('잔금 직전 등기부등본을 다시 확인하세요.');
      setText('next-foot', foot.join(' '));
    } else {
      // 모든 마감이 지난 경우
      var last = res.events[res.events.length - 1];
      if (box) box.className = 'rec done';
      setText('next-tag', '일정 종료');
      setHTML('next-title', '남은 마감이 없습니다 — 마지막 일정 <b>' + E.formatKR(last.date) + '</b>');
      setText('next-text', '새 계약이나 갱신 계약 날짜를 넣으면 다음 생애주기를 다시 계산합니다.');
      setText('next-foot', '');
    }
  }

  function renderWarnings(res) {
    var host = $('warn-list');
    if (!host) return;
    host.innerHTML = res.warnings.map(function (w) {
      return '<div class="warn ' + esc(w.level) + '"><b>' + esc(w.title) + '</b><p>' + esc(w.text) + '</p></div>';
    }).join('');
  }

  function renderTimeline(res) {
    var host = $('timeline');
    if (!host) return;
    var html = res.events.map(function (ev) {
      var d = E.dday(res.today, ev.date);
      var st = E.statusOf(d);
      var badgeText = d === null ? '' : (st === 'past' ? '지남' : st === 'today' ? '오늘' : st === 'soon' ? '임박' : '예정');
      var dateMain = E.formatKR(ev.date).replace(/\(.\)$/, '');
      var wd = (E.formatKR(ev.date).match(/\((.)\)/) || ['', ''])[1];
      return '<li class="tl-item ' + st + ' kind-' + esc(ev.kind) + '">' +
        '<span class="tl-date">' + esc(dateMain) + '<small>' + esc(wd) + ' · ' + esc(E.ddayLabel(d)) + '</small></span>' +
        '<span class="tl-rail"><span class="tl-dot"></span></span>' +
        '<div class="tl-body">' +
          '<div class="tl-head">' +
            '<span class="tl-cat">' + esc(ev.category) + '</span>' +
            '<b>' + esc(ev.title) + '</b>' +
            (badgeText ? '<span class="badge ' + st + '">' + badgeText + '</span>' : '') +
          '</div>' +
          '<p class="tl-desc">' + esc(ev.desc) + '</p>' +
        '</div>' +
      '</li>';
    }).join('');
    host.innerHTML = html;
  }

  /* ── .ics 내보내기 ────────────────────────────────────── */
  function downloadICS() {
    if (!lastResult || !lastResult.ok) { setText('ics-msg', '날짜를 먼저 입력해 주세요.'); return; }
    var ics = E.toICS(lastResult.events, { calName: '전세 계약 D-day (전세플랜)' });
    var input = readInputs();
    var name = E.icsFilename({ endDate: lastResult.end });
    try {
      var blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 1500);
      var count = (ics.match(/BEGIN:VEVENT/g) || []).length;
      setText('ics-msg', name + ' — 일정 ' + count + '개를 내려받았습니다. 파일을 열어 캘린더에 추가하세요. (종일 일정 · 날짜만 저장)');
    } catch (e) {
      setText('ics-msg', '이 브라우저에서는 파일 저장이 막혔습니다. 다른 브라우저에서 다시 시도해 주세요.');
    }
  }

  /* ── 복사 ─────────────────────────────────────────────── */
  function copyText(text, okMsg) {
    var done = function () { setText('ics-msg', okMsg); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text, done); });
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); }
    catch (e) { setText('ics-msg', '복사가 막혔습니다. 화면의 내용을 직접 선택해 복사해 주세요.'); }
    document.body.removeChild(ta);
  }

  function copySummary() {
    if (!lastResult || !lastResult.ok) { setText('ics-msg', '날짜를 먼저 입력해 주세요.'); return; }
    copyText(E.summaryText(lastResult), '요약을 복사했습니다. 메모·메시지에 붙여 넣으세요.');
  }

  function copyLink() {
    if (!lastResult || !lastResult.ok) { setText('ics-msg', '날짜를 먼저 입력해 주세요.'); return; }
    var q = E.conditionQuery(readInputs());
    var url = location.origin + location.pathname + (q ? '?' + q : '');
    copyText(url, '조건 링크를 복사했습니다. 날짜와 숫자만 담깁니다.');
  }

  /* ── 체크리스트 저장 ──────────────────────────────────── */
  function loadChecks() {
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem(CHECK_KEY) || '{}') || {}; } catch (e) { saved = {}; }
    document.querySelectorAll('.checks input[type="checkbox"]').forEach(function (cb) {
      if (saved[cb.getAttribute('data-key')]) cb.checked = true;
    });
  }

  function saveChecks() {
    var out = {};
    document.querySelectorAll('.checks input[type="checkbox"]').forEach(function (cb) {
      if (cb.checked) out[cb.getAttribute('data-key')] = 1;
    });
    try { localStorage.setItem(CHECK_KEY, JSON.stringify(out)); } catch (e) { /* 저장 불가 시 무시 */ }
  }

  function resetChecks() {
    document.querySelectorAll('.checks input[type="checkbox"]').forEach(function (cb) { cb.checked = false; });
    try { localStorage.removeItem(CHECK_KEY); } catch (e) { /* 무시 */ }
  }

  /* ── 이벤트 연결 ──────────────────────────────────────── */
  function bind() {
    ['contract', 'balance', 'movein', 'fixed', 'end-date', 'term-years', 'end-mode',
      'guarantee', 'deposit', 'notice', 'today'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', render);
      el.addEventListener('change', render);
    });

    var same = $('fixed-same');
    if (same) same.addEventListener('click', function () {
      setVal('fixed', val('balance'));
      render();
    });
    var none = $('fixed-none');
    if (none) none.addEventListener('click', function () {
      setVal('fixed', '');
      render();
    });

    if ($('btn-ics')) $('btn-ics').addEventListener('click', downloadICS);
    if ($('btn-copy')) $('btn-copy').addEventListener('click', copySummary);
    if ($('btn-link')) $('btn-link').addEventListener('click', copyLink);
    if ($('btn-reset-check')) $('btn-reset-check').addEventListener('click', resetChecks);

    document.querySelectorAll('.checks input[type="checkbox"]').forEach(function (cb) {
      cb.addEventListener('change', saveChecks);
    });

    var ex = $('btn-example');
    if (ex) ex.addEventListener('click', function () { fillExample(); render(); });
    var cl = $('btn-clear');
    if (cl) cl.addEventListener('click', function () { clearAll(); render(); });
  }

  /* ── 시작 ─────────────────────────────────────────────── */
  document.addEventListener('DOMContentLoaded', function () {
    initToday();
    var fromUrl = readParams();
    if (!fromUrl) fillExample();
    syncEndMode();
    bind();
    loadChecks();
    render();
  });

  // DOMContentLoaded가 이미 지난 경우(스크립트 지연 로드) 대비
  if (document.readyState !== 'loading') {
    initToday();
    var fromUrl2 = readParams();
    if (!fromUrl2) fillExample();
    syncEndMode();
    bind();
    loadChecks();
    render();
  }
})();
